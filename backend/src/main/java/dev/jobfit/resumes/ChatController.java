package dev.jobfit.resumes;

import static dev.jobfit.resumes.Chat.*;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.api.Window;
import dev.jobfit.shared.command.CommandLog;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1")
@Transactional
class ChatController {
    private final EntityManager em;
    private final CommandLog commands;
    private final TurnService turns;
    private final RevisionService revisions;
    private final GenerationService generation;
    private final ObjectMapper json;
    private final PdfVision vision;
    private final WorkspacePlans plans;

    ChatController(EntityManager em,CommandLog commands,TurnService turns,RevisionService revisions,
                   GenerationService generation,ObjectMapper json,PdfVision vision,WorkspacePlans plans) {
        this.plans=plans;
        this.vision=vision;
        this.em=em;
        this.commands=commands;
        this.turns=turns;
        this.revisions=revisions;
        this.generation=generation;
        this.json=json;
    }

    record Target(String targetKind,UUID targetId,String title) {}
    record Read(Long throughSeq) {}
    record Title(String title) {}

    private UUID check(String kind,UUID id) {
        if ("global".equals(kind) && Session.GLOBAL.equals(id)) return null;
        if ("pdf_draft".equals(kind) && id!=null) {
            var pdf=em.find(Documents.Pdf.class,id);
            if (pdf==null) throw ApiError.missing();
            return em.find(ResumeResults.Draft.class,pdf.currentRevisionId).languageId;
        }
        if (!"resume_language".equals(kind) || id==null) throw ApiError.invalid("请选择简历语言");
        revisions.branch(id,false);
        return id;
    }

    private SessionView replay(String ref) { return turns.view(turns.session(json.readValue(ref,UUID.class),false)); }

    @PostMapping("/sessions")
    @ResponseStatus(HttpStatus.CREATED)
    SessionView create(@RequestHeader("Idempotency-Key") UUID key,@RequestBody Target target) {
        return commands.execute("createChatSession",key,target,201,() -> {
            var s = new Session();
            s.languageId=check(target.targetKind,target.targetId);
            if ("pdf_draft".equals(target.targetKind)) s.pdfDraftId=target.targetId;
            if (target.title!=null) {
                if (target.title.isBlank() || target.title.length()>160) throw ApiError.invalid("会话标题无效");
                s.title=target.title;
            }
            em.persist(s);
            return turns.view(s);
        },SessionView::id,this::replay);
    }

    @GetMapping("/sessions")
    Window<SessionView> list(@RequestParam String targetKind,@RequestParam UUID targetId,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="20") int limit) {
        check(targetKind,targetId);
        var q = em.createQuery("from ChatSession where "+
            ("global".equals(targetKind)?"languageId is null":"pdf_draft".equals(targetKind)?"pdfDraftId=:id":"pdfDraftId is null and languageId=:id")+
            (cursor==null?"":" and (updatedAt<:at or (updatedAt=:at and id<:cursor))")+
            " order by updatedAt desc,id desc",Session.class);
        if (!"global".equals(targetKind)) q.setParameter("id",targetId);
        if (cursor!=null) {
            var s=turns.session(cursor,false);
            if (!s.target().equals(targetId)) throw ApiError.missing();
            q.setParameter("at",s.updatedAt).setParameter("cursor",cursor);
        }
        return Window.read(q,limit,s -> s.id,turns::view);
    }

    @GetMapping("/sessions/{id}")
    SessionView get(@PathVariable UUID id) { return turns.view(turns.session(id,false)); }

    @PostMapping("/sessions/{id}/read-position")
    SessionView read(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody Read read) {
        return commands.execute("setSessionReadPosition",key,List.of(id,read),200,() -> {
            var s=turns.session(id,true);
            if (read.throughSeq!=null) {
                if (read.throughSeq<1 || read.throughSeq>s.lastSeq) throw ApiError.invalid("消息位置无效");
                s.readSeq=Math.max(s.readSeq,read.throughSeq);
            }
            return turns.view(s);
        },SessionView::id,this::replay);
    }

    @PutMapping("/sessions/{id}/title")
    SessionView title(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody Title title) {
        if (title.title==null || title.title.isBlank() || title.title.strip().length()>160)
            throw ApiError.invalid("会话标题无效");
        var value=title.title.strip();
        return commands.execute("renameChatSession",key,List.of(id,value),200,() -> {
            var s=turns.session(id,true);
            s.title=value;
            return turns.view(s);
        },SessionView::id,this::replay);
    }

    record HistoryLine(UUID id,UUID turnId,String seq,String role,String text,String modelName,TurnService.MessageEdit editStatus) {}
    record RoutedMessage(Message message,Map<String,Object> route,String intent,long position) {
        HistoryLine view(long protectedPosition) {
            var m=message;
            var name="assistant".equals(m.role) ? (String)route.get("modelName") : null;
            var editStatus=TurnService.MessageEdit.forMessage(m.role,intent,position,protectedPosition);
            return new HistoryLine(m.id,m.turnId,""+m.seq,m.role,m.content,name,editStatus);
        }
    }

    @GetMapping("/sessions/{id}/messages")
    Window<HistoryLine> messages(@PathVariable UUID id,@RequestParam(required=false) UUID cursor,
                          @RequestParam(defaultValue="30") int limit) {
        var session=turns.session(id,false);
        var row=cursor==null?null:em.find(Message.class,cursor);
        if (cursor!=null && (row==null || !row.sessionId.equals(id))) throw ApiError.missing();
        long protectedPosition=turns.protectedPosition(session);
        var q=em.createQuery("""
            select m,r.route,t.intent,t.position from ChatMessage m join ChatTurn t on t.id=m.turnId
            join ResumeTask r on r.id=t.taskId
            where m.sessionId=:id and m.seq<:seq order by m.seq desc""",RoutedMessage.class)
            .setParameter("id",id).setParameter("seq",row==null?Long.MAX_VALUE:row.seq);
        return Window.read(q,limit,rowData -> rowData.message.id,rowData -> rowData.view(protectedPosition));
    }

    @GetMapping("/sessions/{id}/turns")
    Window<View> history(@PathVariable UUID id,@RequestParam(required=false) UUID cursor,
                         @RequestParam(defaultValue="30") int limit) {
        turns.session(id,false);
        var row=cursor==null?null:em.find(Turn.class,cursor);
        if (cursor!=null && (row==null || !row.sessionId.equals(id))) throw ApiError.missing();
        var q=em.createQuery("from ChatTurn where sessionId=:id and position<:pos order by position desc",Turn.class)
            .setParameter("id",id).setParameter("pos",row==null?Long.MAX_VALUE:row.position);
        return Window.read(q,limit,t -> t.id,turns::view);
    }

    @PostMapping("/sessions/{id}/turns")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional(propagation=Propagation.NOT_SUPPORTED)
    View send(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody TurnService.Request request) {
        return turns.create(key,id,request);
    }

    record WorkspaceDecision(String action) {}

    @PostMapping("/sessions/{id}/turns/{turnId}/decision")
    View decideWorkspace(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@PathVariable UUID turnId,
                         @RequestBody WorkspaceDecision decision) {
        return commands.execute("workspaceDecision",key,List.of(id,turnId,decision),200,() -> {
            var session=turns.session(id,true);
            var turn=em.find(Turn.class,turnId,LockModeType.PESSIMISTIC_WRITE);
            if (!session.global() || turn==null || !id.equals(turn.sessionId)) throw ApiError.missing();
            plans.decide(turn,decision.action());
            var reply=em.createQuery("from ChatMessage where turnId=:id and role='assistant'",Message.class)
                .setParameter("id",turnId).getSingleResult();
            reply.content=WorkspacePlans.message(turn.workspacePlan);
            session.updatedAt=java.time.Instant.now();
            return turns.view(turn);
        },View::id,turns::replay);
    }

    @PutMapping("/resume-languages/{id}/draft")
    GenerationService.View edit(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
                                @RequestBody RevisionService.Edit edit) {
        return commands.execute("editDraft",key,List.of(id,edit),200,() -> {
            revisions.edit(id,edit);
            return generation.draft(id);
        },GenerationService.View::languageId,ref -> generation.draft(json.readValue(ref,UUID.class)));
    }

    @GetMapping("/suggestions/{id}/pdf-comparison")
    @Transactional(readOnly=true)
    org.springframework.http.ResponseEntity<PdfVision.Comparison> compare(@PathVariable UUID id,
            @RequestParam(defaultValue="2") int page) {
        var turn=em.createQuery("from ChatTurn where suggestionId=:id",Turn.class)
            .setParameter("id",id).getSingleResultOrNull();
        if (turn==null) throw ApiError.missing();
        var comparison=vision.compare(turn,turns.session(turn.sessionId,false).pdfDraftId,page);
        return org.springframework.http.ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
            .body(comparison);
    }

    @PostMapping("/suggestions/{id}/decision")
    View decide(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
                @RequestBody RevisionService.Decision decision) {
        return commands.execute("decideSuggestion",key,List.of(id,decision),200,() -> {
            var t=em.createQuery("from ChatTurn where suggestionId=:id",Turn.class).setParameter("id",id)
                .setLockMode(LockModeType.PESSIMISTIC_WRITE).getSingleResultOrNull();
            if (t==null) throw ApiError.missing();
            revisions.decide(t,turns.session(t.sessionId,false),decision);
            return turns.view(t);
        },View::id,turns::replay);
    }
}
