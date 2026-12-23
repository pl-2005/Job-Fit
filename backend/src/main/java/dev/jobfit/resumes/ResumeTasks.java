package dev.jobfit.resumes;

import dev.jobfit.shared.agent.AgentGateway;
import dev.jobfit.shared.agent.Decision;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.agent.AgentReads;
import dev.jobfit.shared.command.CommandLog;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

@Service
public class ResumeTasks {
    public record Request(String purpose,UUID resumeId,UUID jdRevisionId,UUID expectedJdRevisionId,
                          UUID analysisId,List<String> languages,List<UUID> sessionIds,Integer expectedConfigRevision) {}
    public record Action(int expectedVersion,String action,List<EvidenceContinuation.Answer> answers,Integer expectedConfigRevision) {}
    record Preview(UUID id,UUID unitId,String purpose,Map<String,Object> route,List<ResumeScope.Material> materials,
                   String inputHash,String state,int version) {}

    private final AgentReads reads;
    private final ResumeTaskStore store;
    private final ResumeRepository resumes;
    private final ResumeScope scope;
    private final AgentGateway agent;
    private final CommandLog commands;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final EvidenceContinuation continuation;
    private final EvidenceTools tools;
    private final ChatTools chat;

    ResumeTasks(ResumeTaskStore store,ResumeRepository resumes,ResumeScope scope,AgentGateway agent,
                CommandLog commands,TransactionTemplate tx,ObjectMapper json,EvidenceContinuation continuation,EvidenceTools tools,ChatTools chat,AgentReads reads) {
        this.reads=reads;
        this.chat=chat;
        this.tools = tools;
        this.store = store;
        this.resumes = resumes;
        this.scope = scope;
        this.agent = agent;
        this.commands = commands;
        this.tx = tx;
        this.json = json;
        this.continuation = continuation;
    }

    record Log(String seq,java.time.Instant at,String phase,String summary,UUID unitId,UUID attemptId,
               String stage,Integer elapsedMs,String toolName,Integer callCount,String stopReason,String errorCode) {}

    @Transactional
    public Object log(UUID taskId) {
        var task = store.get(taskId,false);
        var logs = new ArrayList<Log>();
        for (var u : task.units) {
            int count = 0;
            if (task.chatInput!=null) for (var c:chat.calls(task.id)) {
                var label="write_tools".equals(c.name())?"可用写入工具":switch(c.source()) {
                    case "overview" -> "求职概览";
                    case "imports" -> "资料导入进度";
                    case "photos" -> "read_photo".equals(c.name())?"个人照片原图":"个人照片列表";
                    case "archives" -> "投递归档正文";
                    case "layouts" -> "PDF 排版诊断";
                    case "profile_history" -> "资料历史版本";
                    case "tasks" -> "任务状态";
                    case "settings" -> "偏好与模型设置";
                    case "identity" -> "个人基本信息";
                    case "profile" -> "我的资料";
                    case "pdf" -> "read_preview".equals(c.name())?"PDF 原稿页图":"PDF 候选页图";
                    case "companies","jobs","jd" -> "公司与职位";
                    case "analyses","requirements" -> "岗位分析";
                    case "resumes","resume_items","sections","versions" -> "简历与版本";
                    case "applications" -> "投递记录";
                    case "rounds","questions","interview_text","interview_materials" -> "面试复盘";
                    default -> switch(c.name()) {
                        case "read_draft" -> "稿件正文";
                        case "selected_facts" -> "已选资料";
                        default -> "会话历史";
                    };
                };
                logs.add(new Log(""+(logs.size()+1),c.at(),"tool",label+" · 返回 "+c.hits()+" 条",
                    u.id,c.attempt(),task.purpose,null,c.name(),++count,null,null));
            }
            UUID round = null;
            for (var c : tools.calls(task.id)) {
                if (!c.roundId.equals(round)) {
                    round = c.roundId;
                    count = 0;
                }
                var matched = c.response.get("data") instanceof Map<?,?> data && data.get("matches") instanceof List<?> rows
                    ? "命中 "+rows.size()+" 条" : "已读取授权字段";
                logs.add(new Log(""+(logs.size()+1),c.createdAt,"tool",
                    matched,
                    u.id,c.attemptId,task.purpose,null,c.toolName,++count,null,null));
            }
            logs.add(new Log(""+(logs.size()+1),task.updatedAt,u.state,u.language==null?"任务状态":u.language,
                u.id,u.attemptId,task.purpose,null,null,count,u.stopReason,u.errorCode));
        }
        return new dev.jobfit.shared.api.Window<>(logs,null);
    }

    public boolean owns(UUID id) { return store.find("task.id",id)!=null; }
    public boolean confirmation(UUID id) { return store.find("confirmationId",id)!=null; }
    public boolean attempt(UUID id) { return store.find("attemptId",id)!=null; }

    @Transactional
    public Object view(UUID id) { return store.get(id,false).view(); }

    public Object create(UUID key, Request request) {
        if (request.resumeId==null || request.purpose==null ||
            !Set.of("job_analyze","evidence_lookup","resume_generate").contains(request.purpose))
            throw ApiError.invalid("简历任务无效");
        boolean generate = request.purpose.equals("resume_generate");
        if (generate && (request.languages==null || request.languages.isEmpty() || request.languages.size()>2 ||
            request.languages.stream().anyMatch(l -> !"zh-CN".equals(l) && !"en".equals(l)) ||
            new HashSet<>(request.languages).size()!=request.languages.size() || request.jdRevisionId!=null ||
            request.sessionIds!=null && !request.sessionIds.isEmpty())) throw ApiError.invalid("请选择初稿语言");
        if (!generate && (request.jdRevisionId==null || request.languages!=null || request.expectedJdRevisionId!=null ||
            request.sessionIds!=null || request.purpose.equals("job_analyze")!=(request.analysisId==null)))
            throw ApiError.invalid("请核对岗位与分析版本");
        var route = agent.route(request.purpose);
        return tx.execute(s -> commands.execute("createTask",key,request,202,() -> {
            var resume = resumes.get(request.resumeId,true);
            var task = new ResumeTask();
            task.resumeId = resume.id;
            task.resumeVersion = resume.version;
            task.route = route;
            task.purpose = request.purpose;
            task.jdRevisionId = generate ? request.expectedJdRevisionId : request.jdRevisionId;
            task.analysisId = request.purpose.equals("job_analyze") ? resume.currentAnalysisId : request.analysisId;
            var snapshot = scope.snapshot(task,resume);
            if (generate) {
                for (String lang : request.languages) {
                    var branch = resume.languages.stream().filter(l -> l.language.equals(lang)).findFirst()
                        .orElseThrow(() -> ApiError.invalid("简历未启用该语言"));
                    if (branch.currentRevisionId!=null)
                        throw new ApiError.Failure(409,"DRAFT_EXISTS","该语言已有草稿，不能覆盖",Map.of());
                    task.add(branch);
                }
            } else task.add(null);
            AgentGateway.checkRevision(route,request.expectedConfigRevision);
            for (var unit : task.units) {
                unit.inputHash = snapshot.digest(unit);
                if (request.expectedConfigRevision!=null) unit.transition("queued");
            }
            store.add(task);
            return task.view();
        },ResumeTask.View::id,this::replay));
    }

    private ResumeTask.View replay(String ref) { return store.get(json.readValue(ref,UUID.class),false).view(); }

    @Transactional
    public Object preview(UUID id) {
        var u = store.byConfirmation(id,false);
        return new Preview(id,u.id,u.task.purpose,u.task.route,store.verified(u).materials(),u.inputHash,
            switch(u.state) {case "awaiting_confirmation" -> "pending"; case "skipped" -> "skipped"; default -> "confirmed";},
            u.attemptNo);
    }

    public Object decide(UUID key,UUID id,Decision decision) {
        boolean confirm = "confirm".equals(decision.action());
        if (!confirm && !"skip".equals(decision.action())) throw ApiError.invalid("请确认或跳过");
        if (confirm) {
            var unit = tx.execute(s -> store.byConfirmation(id,false));
            if ("awaiting_confirmation".equals(unit.state) && !unit.task.route.equals(agent.route(unit.task.purpose)))
                throw ResumeScope.stale();
        }
        return tx.execute(s -> commands.execute("decideConfirmation",key,List.of(id,decision),202,() -> {
            var u = store.byConfirmation(id,true);
            if (!u.state.equals("awaiting_confirmation") || u.attemptNo!=decision.expectedVersion() ||
                !u.inputHash.equals(decision.inputHash())) throw ResumeScope.stale();
            if (confirm) store.verified(u);
            u.transition(confirm ? "queued" : "skipped");
            return u.task.view();
        },ResumeTask.View::id,this::replay));
    }

    @Transactional
    public Object act(UUID key,UUID taskId,UUID unitId,Action action) {
        return commands.execute("taskUnitAction",key,List.of(taskId,unitId,action),202,() -> {
            var task = store.get(taskId,true);
            var unit = task.units.stream().filter(u -> u.id.equals(unitId)).findFirst().orElseThrow(ApiError::missing);
            if (task.version!=action.expectedVersion || !unit.step().allowedActions().contains(action.action))
                throw ResumeScope.stale();
            store.checkLatest(task);
            if (!unit.localRender) store.verified(unit);
            AgentGateway.checkRevision(task.route,action.expectedConfigRevision);
            if ("resume".equals(action.action)) {
                continuation.resume(unit,action.answers);
            } else if ("skip".equals(action.action)) {
                unit.stopReason = "skipped";
                unit.transition("completed");
            } else if ("reconcile".equals(action.action)) {
                unit.errorCode = null;
                unit.transition("running");
            } else unit.retry();
            if (action.expectedConfigRevision!=null && unit.state.equals("awaiting_confirmation"))
                unit.transition("queued");
            return task.view();
        },ResumeTask.View::id,this::replay);
    }

    @Transactional
    public byte[] material(UUID attempt,UUID confirmation,UUID ref) {
        var u = store.authorized(attempt,confirmation);
        var material=store.verified(u).materials().stream().filter(m -> m.id().equals(ref))
            .filter(m -> !u.task.purpose.equals("evidence_lookup") || !m.kind().equals("fact"))
            .findFirst().orElseThrow(ApiError::missing);
        var purpose=u.task.purpose;
        var tool=switch (material.kind()) {
            case "jd" -> "read_jd";
            case "draft" -> "read_resume";
            case "message" -> "read_chat";
            case "summary" -> u.task.chatInput==null?"read_analysis":"read_chat";
            case "user_input" -> "evidence_lookup".equals(purpose)?"read_analysis":"read_request";
            case "fact" -> "read_selection";
            default -> throw ApiError.missing();
        };
        reads.require(purpose,tool,"current");
        if ("draft".equals(material.kind()) && "pdf_adjust".equals(purpose)) reads.require(purpose,"read_layout","current");
        return material.bytes();
    }

    @Transactional
    public Map<String,Object> authorize(UUID attempt,UUID confirmation,String inputHash) {
        var u = store.authorized(attempt,confirmation);
        if (!u.inputHash.equals(inputHash)) throw ApiError.missing();
        store.verified(u);
        return Map.of("confirmationId",confirmation,"inputHash",inputHash,"route",u.task.route);
    }

}
