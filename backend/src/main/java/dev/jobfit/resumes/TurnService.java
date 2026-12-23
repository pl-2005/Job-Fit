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
    private final WorkspacePlans plans;

    TurnService(EntityManager em,ResumeTaskStore tasks,AgentGateway agent,ChatContext context,RevisionService revisions,
                CommandLog commands,TransactionTemplate tx,ObjectMapper json,WorkspacePlans plans) {
        this.plans=plans;
        this.em=em;
        this.tasks=tasks;
        this.agent=agent;
        this.context=context;
        this.revisions=revisions;
        this.commands=commands;
        this.tx=tx;
        this.json=json;
    }

    record Request(UUID baseRevisionId,String intent,String message,List<UUID> sectionIds,List<UUID> quotedMessageIds,String recallQuery,Boolean directSend,Integer expectedConfigRevision,UUID editMessageId) {}
    record Output(List<Patch> patches,String note,List<Reference> factRefs,List<Gap> missing,
                  Map<String,Object> layoutBefore,Map<String,Object> layoutAfter,
                  Documents.Header headerAfter,UUID templateAfter) {}

    Session session(UUID id,boolean lock) {
        var s = em.find(Session.class,id,lock?LockModeType.PESSIMISTIC_WRITE:LockModeType.NONE);
        if (s==null) throw ApiError.missing();
        return s;
    }

    SessionView view(Session s) {
        Latest latest = s.latestTaskId==null ? null : em.createQuery("""
            select t.id,t.taskId,r.state from ChatTurn t join ResumeTask r on r.id=t.taskId
            where t.taskId=:id""",Latest.class).setParameter("id",s.latestTaskId).getSingleResult();
        return new SessionView(s.id,s.global()?"global":s.pdfDraftId==null?"resume_language":"pdf_draft",s.target(),s.title,s.updatedAt,latest,
            s.readSeq==0?null:""+s.readSeq,s.replySeq>s.readSeq);
    }

    View view(Turn turn) {
        if (turn==null) throw ApiError.missing();
        var s = session(turn.sessionId,false);
        var state = em.createQuery("select state from ResumeTask where id=:id",String.class)
            .setParameter("id",turn.taskId).getSingleResult();
        return turn.view(state,s.global()?null:revisions.current(s,false));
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

    private static String titleFor(String text) {
        return text.strip().codePoints().limit(30).collect(StringBuilder::new,
            StringBuilder::appendCodePoint,StringBuilder::append).toString();
    }

    enum MessageEdit {
        AVAILABLE, UNAVAILABLE, WORKSPACE_HISTORY;

        static MessageEdit forMessage(String role,String intent,long position,long protectedPosition) {
            if (!"user".equals(role) || "compress".equals(intent)) return UNAVAILABLE;
            return position<=protectedPosition ? WORKSPACE_HISTORY : AVAILABLE;
        }
    }

    long protectedPosition(Session s) {
        if (!s.global()) return 0;
        var position=(Number)em.createNativeQuery("""
            select coalesce(max(position),0) from chat_turn where session_id=:session
            and workspace_plan is not null
            and coalesce(workspace_plan->>'state','') not in ('pending','rejected')
            """).setParameter("session",s.id).getSingleResult();
        return position.longValue();
    }

    private void discardFrom(Session s,UUID messageId,String newText) {
        var message=em.find(Message.class,messageId);
        if (message==null || !s.id.equals(message.sessionId)) throw ApiError.missing();
        if (!"user".equals(message.role)) throw ApiError.invalid("只能编辑用户消息");
        var turn=em.find(Turn.class,message.turnId);
        if (turn==null || !s.id.equals(turn.sessionId)) throw ApiError.missing();
        switch (MessageEdit.forMessage(message.role,turn.intent,turn.position,protectedPosition(s))) {
            case UNAVAILABLE -> throw ApiError.invalid("压缩消息不可编辑");
            case WORKSPACE_HISTORY -> throw ApiError.invalid("从此消息开始的对话包含已执行的工作区操作，请发送新消息以保留记录");
            case AVAILABLE -> { }
        }
        long earlier=em.createQuery("select count(t) from ChatTurn t where t.sessionId=:s and t.position<:pos",Long.class)
            .setParameter("s",s.id).setParameter("pos",turn.position).getSingleResult();
        if (earlier==0 && turn.requestText!=null && s.title.equals(titleFor(turn.requestText)))
            s.title=titleFor(newText);
        var taskIds=em.createQuery("select t.taskId from ChatTurn t where t.sessionId=:s and t.position>=:pos",UUID.class)
            .setParameter("s",s.id).setParameter("pos",turn.position).getResultList();
        // Clear the session reference first so deleting the latest task does not cascade into the session.
        s.latestTaskId=null;
        em.flush();
        em.createQuery("delete from ResumeTask where id in :ids").setParameter("ids",taskIds).executeUpdate();
        if (message.seq<=s.throughSeq) {
            s.summary=null;
            s.throughSeq=0;
        }
        s.replySeq=Math.min(s.replySeq,message.seq-1);
        s.readSeq=Math.min(s.readSeq,message.seq-1);
    }

    View create(UUID key,UUID id,Request request) {
        if (request.intent==null || !Set.of("revise","regenerate","compress").contains(request.intent))
            throw ApiError.invalid("请选择改稿操作");
        if (request.editMessageId!=null && !"revise".equals(request.intent))
            throw ApiError.invalid("只能编辑后重新发送消息");
        boolean compress = request.intent.equals("compress");
        var target=session(id,false);
        if (target.global() && ("regenerate".equals(request.intent) || request.sectionIds!=null && !request.sectionIds.isEmpty()))
            throw ApiError.invalid("全局对话没有当前稿");
        String purpose = compress?"chat_compress":target.global()?"global_chat":target.pdfDraftId==null?"resume_revise":"pdf_adjust";
        var route = agent.route(purpose);
        return tx.execute(status -> commands.execute("createTurn",key,List.of(id,request),201,() -> {
            var s = session(id,true);
            var latest = view(s).latestTurn();
            if (latest!=null && !Set.of("completed","skipped","failed","cancelled").contains(latest.state()))
                throw new ApiError.Failure(409,"TURN_BUSY","请先完成本会话上一轮操作",Map.of());
            var current=s.global()?null:revisions.current(s,true);
            var b = s.global()?null:revisions.branch(s.languageId,false);
            if (!Objects.equals(current,request.baseRevisionId)) throw RevisionService.conflict();
            var requestText=compress?"压缩上下文":request.message;
            if ("regenerate".equals(request.intent) && requestText==null)
                requestText=s.pdfDraftId==null?"根据所选资料重新起草当前稿":"根据当前 PDF 稿件重新起草全文";
            if (requestText==null || requestText.isBlank() || requestText.length()>30000)
                throw ApiError.invalid("请输入不超过 30000 字的要求");
            if (request.editMessageId!=null) discardFrom(s,request.editMessageId,requestText);
            var t = new Turn();
            t.sessionId=id;
            t.intent=request.intent;
            t.baseRevisionId=current;
            t.position=s.lastSeq+1;
            t.requestText=requestText;
            var task = new ResumeTask();
            if (b!=null) {
                var resume = org.hibernate.Hibernate.unproxy(b.resume,Resume.class);
                task.resumeId=resume.id;
                task.resumeVersion=resume.version;
            }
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
            if (s.lastSeq==0 && s.title.equals("新对话")) s.title=titleFor(t.requestText);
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
            if (s.global()) {
                var note=result.path("note").asString("");
                require(task.purpose.equals("global_chat") && !note.isBlank() && note.length()<=10000);
                if (result.hasNonNull("writes"))
                    note=plans.submit(t,task.units.getFirst().attemptId,result.get("writes"));
                append(s,t,"assistant",note);
                return t.id;
            }
            var output=json.treeToValue(result,Output.class);
            require(output.patches.size()<=100 && output.note.length()<=10000 && output.missing.size()<=100);
            var base=em.find(Draft.class,t.baseRevisionId);
            require(Objects.equals(input.pdfDraftId(),s.pdfDraftId) && Objects.equals(base.pdfDraftId,s.pdfDraftId));
            if (s.pdfDraftId!=null) require(output.layoutBefore!=null && output.layoutAfter!=null &&
                output.layoutAfter.keySet().equals(output.layoutBefore.keySet()));
            if (output.headerAfter!=null || output.templateAfter!=null)
                require(s.pdfDraftId!=null && input.sectionIds().isEmpty() && "revise".equals(t.intent));
            if (output.layoutAfter!=null) {
                require(s.pdfDraftId!=null && s.pdfDraftId.equals(base.pdfDraftId) && base.layout.equals(PdfRevisions.layout(output.layoutBefore)));
                var after=PdfRevisions.layout(output.layoutAfter);
                var header=Objects.equals(output.headerAfter,base.pdfHeader)?null:output.headerAfter;
                var template=Objects.equals(output.templateAfter,base.templateId)?null:output.templateAfter;
                if (header!=null || template!=null || !base.layout.equals(after)) {
                    require(input.sectionIds().isEmpty() && "revise".equals(t.intent));
                    var source=em.find(Documents.Final.class,em.find(Documents.Pdf.class,s.pdfDraftId).wordFinalId);
                    if (header!=null) header.checked(source.personalFields).checkSelection(base.pdfHeader,em);
                    if (template!=null) {
                        var target=em.find(Documents.Template.class,template);
                        require(target!=null && target.language.equals(source.language) && "pdf".equals(target.format));
                    }
                    t.layoutChange=new LayoutChange(base.layout,after,header==null?null:base.pdfHeader,header,
                        template==null?null:base.templateId,template);
                }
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
