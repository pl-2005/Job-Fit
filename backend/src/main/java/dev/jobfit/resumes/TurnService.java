package dev.jobfit.resumes;

import static dev.jobfit.resumes.Chat.*;
import static dev.jobfit.resumes.ResumeResults.*;
import static dev.jobfit.resumes.AnalysisService.require;
import dev.jobfit.shared.agent.AgentGateway;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.command.CommandLog;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
class TurnService {
    private final EntityManager em;
    private final ResumeTaskStore tasks;
    private final AgentGateway agent;
    private final ChatContext context;
    private final RevisionService revisions;
    private final CommandLog commands;
    private final TransactionTemplate tx;
    private final ObjectMapper json;

    TurnService(EntityManager em,ResumeTaskStore tasks,AgentGateway agent,ChatContext context,RevisionService revisions,
                CommandLog commands,TransactionTemplate tx,ObjectMapper json) {
        this.em=em;
        this.tasks=tasks;
        this.agent=agent;
        this.context=context;
        this.revisions=revisions;
        this.commands=commands;
        this.tx=tx;
        this.json=json;
    }

    record Request(UUID baseRevisionId,String intent,String message,List<UUID> sectionIds,List<UUID> quotedMessageIds,String recallQuery,Boolean directSend,Integer expectedConfigRevision) {}
    record Output(List<Patch> patches,String note,List<Reference> factRefs,List<Gap> missing,
                  Map<String,Object> layoutBefore,Map<String,Object> layoutAfter) {}

    Session session(UUID id,boolean lock) {
        var s = em.find(Session.class,id,lock?LockModeType.PESSIMISTIC_WRITE:LockModeType.NONE);
        if (s==null) throw ApiError.missing();
        return s;
    }

    SessionView view(Session s) {
        Latest latest = s.latestTaskId==null ? null : em.createQuery("""
            select t.id,t.taskId,r.state from ChatTurn t join ResumeTask r on r.id=t.taskId
            where t.taskId=:id""",Latest.class).setParameter("id",s.latestTaskId).getSingleResult();
        return new SessionView(s.id,s.pdfDraftId==null?"resume_language":"pdf_draft",s.target(),s.title,s.updatedAt,latest,
            s.readSeq==0?null:""+s.readSeq,s.replySeq>s.readSeq);
    }

    View view(Turn turn) {
        if (turn==null) throw ApiError.missing();
        var s = session(turn.sessionId,false);
        var state = em.createQuery("select state from ResumeTask where id=:id",String.class)
            .setParameter("id",turn.taskId).getSingleResult();
        return turn.view(state,revisions.current(s,false));
    }

    View replay(String ref) { return view(em.find(Turn.class,json.readValue(ref,UUID.class))); }

    private void append(Session s,Turn t,String role,String text) {
        var line = new Message();
        line.sessionId=s.id;
        line.turnId=t.id;
        line.role=role;
        line.content=text;
        line.seq=++s.lastSeq;
        if (role.equals("assistant")) s.replySeq=line.seq;
        s.updatedAt=Instant.now();
        em.persist(line);
    }

    View create(UUID key,UUID id,Request request) {
        if (request.intent==null || !Set.of("revise","regenerate","compress").contains(request.intent))
            throw ApiError.invalid("请选择改稿操作");
        boolean compress = request.intent.equals("compress");
        String purpose = compress?"chat_compress":session(id,false).pdfDraftId==null?"resume_revise":"pdf_adjust";
        var route = agent.route(purpose);
        return tx.execute(status -> commands.execute("createTurn",key,List.of(id,request),201,() -> {
            var s = session(id,true);
            var latest = view(s).latestTurn();
            if (latest!=null && !Set.of("completed","skipped","failed","cancelled").contains(latest.state()))
                throw new ApiError.Failure(409,"TURN_BUSY","请先完成本会话上一轮操作",Map.of());
            var current=revisions.current(s,true);
            var b = revisions.branch(s.languageId,false);
            if (!current.equals(request.baseRevisionId)) throw RevisionService.conflict();
            var t = new Turn();
            t.sessionId=id;
            t.intent=request.intent;
            t.baseRevisionId=current;
            t.position=s.lastSeq+1;
            t.requestText=compress?"压缩上下文":request.message;
            if ("regenerate".equals(t.intent) && t.requestText==null) t.requestText="根据所选资料重新起草当前稿";
            if (t.requestText==null || t.requestText.isBlank() || t.requestText.length()>30000)
                throw ApiError.invalid("请输入不超过 30000 字的要求");
            var task = new ResumeTask();
            var resume = org.hibernate.Hibernate.unproxy(b.resume,Resume.class);
            task.resumeId=resume.id;
            task.resumeVersion=resume.version;
            task.route=route;
            task.purpose=purpose;
            t.taskId=task.id;
            task.chatInput=context.freeze(s,t,b,request,((Number)route.get("maxInputTokens")).intValue());
            t.contextMeta=task.chatInput.context();
            var unit=task.add(b);
            unit.inputHash=task.chatInput.snapshot().digest(unit);
            AgentGateway.checkRevision(route,request.expectedConfigRevision);
            if (request.expectedConfigRevision!=null || Boolean.TRUE.equals(request.directSend)) {
                if (s.pdfDraftId!=null && request.expectedConfigRevision==null) throw ApiError.invalid("PDF 排版请先核对发送范围");
                tasks.verified(unit);
                unit.transition("queued");
            }
            tasks.add(task);
            s.latestTaskId=task.id;
            if (s.lastSeq==0 && s.title.equals("新对话"))
                s.title=t.requestText.strip().codePoints().limit(30).collect(StringBuilder::new,
                    StringBuilder::appendCodePoint,StringBuilder::append).toString();
            em.persist(t);
            append(s,t,"user",t.requestText);
            return t.view(task.state,current);
        },View::id,this::replay));
    }

    UUID finish(ResumeTask task,JsonNode result) {
        var input = task.chatInput;
        var s = session(input.sessionId(),true);
        var t = em.find(Turn.class,input.turnId());
        require(task.id.equals(s.latestTaskId) && task.id.equals(t.taskId) && s.id.equals(t.sessionId));
        if ("chat_compress".equals(task.purpose)) {
            var summary=result.path("summary").asString("");
            require(!summary.isBlank() && summary.length()<=30000 && input.fromSeq()>s.throughSeq &&
                result.path("fromSeq").asString().equals(""+input.fromSeq()) &&
                result.path("toSeq").asString().equals(""+input.toSeq()));
            s.summary=summary;
            s.throughSeq=input.toSeq();
            append(s,t,"assistant","上下文已压缩，原始消息仍可查看和引用。");
        } else {
            var output=json.treeToValue(result,Output.class);
            require(output.patches.size()<=100 && output.note.length()<=10000 && output.missing.size()<=100);
            var base=em.find(Draft.class,t.baseRevisionId);
            require(Objects.equals(input.pdfDraftId(),s.pdfDraftId) && Objects.equals(base.pdfDraftId,s.pdfDraftId));
            if (s.pdfDraftId!=null) require(output.layoutBefore!=null && output.layoutAfter!=null &&
                output.layoutAfter.keySet().equals(base.layout.keySet()));
            if (output.layoutAfter!=null) {
                require(s.pdfDraftId!=null && s.pdfDraftId.equals(base.pdfDraftId) && base.layout.equals(output.layoutBefore));
                var after=PdfRevisions.layout(output.layoutAfter);
                if (!base.layout.equals(after)) t.layoutChange=new LayoutChange(base.layout,after);
            }
            if (!output.patches.isEmpty() || t.layoutChange!=null) {
                if (!output.patches.isEmpty()) RevisionService.apply(base.body,output.patches);
                var targets=new HashSet<UUID>();
                for (var p : output.patches) {
                    if (!input.sectionIds().isEmpty()) require(input.sectionIds().contains(p.sectionId()) &&
                        p.before()!=null && p.after()!=null && p.beforePosition()==null && p.afterPosition()==null);
                    if (p.after()!=null) targets.add(p.sectionId());
                }
                for (var ref : output.factRefs) {
                    require(targets.contains(ref.sectionId()) && !ref.fieldPaths().isEmpty());
                    var f=input.facts().stream().filter(fact -> fact.revisionId().equals(ref.factRevisionId())).findFirst().orElseThrow();
                    require(ResumeScope.fields(f).keySet().containsAll(ref.fieldPaths()));
                }
                t.suggestionId=UUID.randomUUID();
                t.decision="pending";
                t.patches=output.patches;
                t.refs=output.factRefs;
            }
            t.gaps=output.missing;
            require(!output.note.isBlank());
            append(s,t,"assistant",output.note);
        }
        return t.id;
    }
}
