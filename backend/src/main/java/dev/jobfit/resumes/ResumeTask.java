package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
class ResumeTask {
    @Id UUID id = UUID.randomUUID();
    UUID resumeId;
    String purpose;
    int resumeVersion;
    int evidenceVersion;
    UUID analysisId;
    UUID jdRevisionId;
    @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> route;
    @JdbcTypeCode(SqlTypes.JSON) ChatInput chatInput;
    int version = 1;
    Instant updatedAt = Instant.now();
    String state = "awaiting_confirmation";
    @OneToMany(mappedBy="task",cascade=CascadeType.ALL)
    @OrderBy("language DESC")
    List<Unit> units = new ArrayList<>();

    record Question(UUID id,String prompt,List<UUID> requirementIds) {}
    record Supplement(UUID id,UUID requirementId,String text) {}

    @Entity(name="ResumeUnit")
    @Table(name="resume_unit")
    static class Unit {
        @Id UUID id = UUID.randomUUID();
        @ManyToOne ResumeTask task;
        UUID languageId;
        boolean localRender;
        String language;
        UUID confirmationId = UUID.randomUUID();
        String inputHash;
        String state = "awaiting_confirmation";
        UUID attemptId = UUID.randomUUID();
        int attemptNo = 1;
        UUID roundId;
        int roundNo = 1;
        UUID priorAttemptId;
        UUID checkpointId;
        @JdbcTypeCode(SqlTypes.JSON) List<Question> questions = List.of();
        @JdbcTypeCode(SqlTypes.JSON) List<Supplement> supplements = List.of();
        Instant startedAt;
        Instant finishedAt;
        UUID resultId;
        String stopReason;
        String errorCode;

        void transition(String next) {
            state = next;
            if (next.equals("running") && startedAt == null) startedAt = Instant.now();
            if (Set.of("failed","completed","skipped").contains(next)) finishedAt = Instant.now();
            task.refresh();
        }

        void retry() {
            attemptId = UUID.randomUUID();
            attemptNo++;
            startedAt = finishedAt = null;
            errorCode = null;
            confirmationId = UUID.randomUUID();
            transition(localRender?"queued":"awaiting_confirmation");
        }

        Step step() {
            var target = task.resumeId==null ? Map.of("kind","global","id",task.chatInput.sessionId()) : language == null ? Map.of("kind","resume","id",task.resumeId) :
                Map.of("kind","resume_language","id",languageId,"language",language);
            var kind = switch(task.purpose) {
                case "word_render" -> "word_final";
                case "pdf_render" -> "pdf_preview";
                case "resume_generate" -> "draft";
                case "job_analyze","evidence_lookup" -> "analysis";
                default -> "turn";
            };
            var refs = resultId == null ? List.of() : List.of(Map.of("kind",kind,"id",resultId));
            var actions = switch(state) {
                case "awaiting_input" -> List.of("skip","resume");
                case "failed" -> List.of("retry");
                case "unknown" -> List.of("reconcile","retry_unknown");
                default -> List.<String>of();
            };
            var error = errorCode == null ? null : new ApiError(errorCode,switch(errorCode) {
                case "RENDER_FAILED" -> "文档生成失败，请检查模板、浏览器或文件存储后重试。";
                case "UNKNOWN" -> "尚未确认原尝试的结果。查询只检查已有记录，重新发送可能重复计费。";
                case "MODEL_CONNECTION_FAILED" -> "未能连接模型服务，本次未发送模型请求。请检查网络、代理和模型服务地址后重试。";
                case "MODEL_GATEWAY_UNAVAILABLE" -> "模型服务网关暂时无法完成请求，请稍后重试。";
                case "STALE" -> "JD、资料、简历或分析已变化，请重新核对。";
                case "INPUT_TOO_LARGE" -> "输入可能超过当前模型容量，请缩小资料范围或更换模型。";
                case "INVALID_RESULT" -> "模型返回的原文定位、事实引用或格式未通过校验。";
                default -> "模型执行失败，请核对配置、输入容量和模型输出格式。";
            },Map.of());
            var waiting = "awaiting_input".equals(state) ? Map.of("reason",stopReason,"questions",questions) : null;
            return new Step(id,task.purpose,target,state,refs,error,task.purpose,
                startedAt == null ? null : new Attempt(attemptId,attemptNo,startedAt,finishedAt),actions,waiting,List.of(),localRender?null:task.route);
        }
    }

    Unit add(Resume.Language branch) {
        var u = new Unit();
        u.task = this;
        if ("evidence_lookup".equals(purpose)) u.roundId = UUID.randomUUID();
        if (branch != null) {
            u.languageId = branch.id;
            u.language = branch.language;
        }
        units.add(u);
        return u;
    }

    private boolean has(String value) { return units.stream().anyMatch(u -> u.state.equals(value)); }

    private void refresh() {
        version++;
        updatedAt = Instant.now();
        state = List.of("awaiting_confirmation","running","queued","unknown","failed","awaiting_input","completed","skipped")
            .stream().filter(this::has).findFirst().orElseThrow();
    }

    record Attempt(UUID id,int number,Instant startedAt,Instant finishedAt) {}
    record Step(UUID id,String kind,Map<String,?> target,String state,List<?> resultRefs,ApiError error,
                String purpose,Attempt latestAttempt,List<String> allowedActions,Object waitingFor,List<?> dependencies,Map<String,Object> route) {}
    public record View(UUID id,int version,String purpose,String state,List<Step> units,Instant updatedAt,
                       String lastEventId,List<UUID> pendingConfirmationIds,String outcome) {}

    View view() {
        var pending = units.stream().filter(u -> u.state.equals("awaiting_confirmation")).map(u -> u.confirmationId).toList();
        String outcome = switch(state) {
            case "completed" -> has("skipped") ? "partial_success" : "succeeded";
            case "failed" -> has("completed") ? "partial_success" : "failed";
            case "skipped" -> "skipped";
            default -> null;
        };
        return new View(id,version,purpose,state,units.stream().map(Unit::step).toList(),updatedAt,
            Integer.toString(version),pending,outcome);
    }
}
