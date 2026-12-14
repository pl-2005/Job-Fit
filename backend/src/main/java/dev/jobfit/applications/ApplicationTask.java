package dev.jobfit.applications;

import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
class ApplicationTask {
    @Id UUID id=UUID.randomUUID();
    UUID jobId;
    String purpose,state;
    int version;
    Instant updatedAt;
    @JdbcTypeCode(SqlTypes.JSON) Application.Plan submission;
    @OneToMany(mappedBy="task",cascade=CascadeType.ALL)
    @OrderBy("id")
    List<Unit> units=new ArrayList<>();

    Unit add(String purpose,UUID target) {
        var u=new Unit();
        u.task=this;
        u.purpose=purpose;
        u.targetId=target;
        units.add(u);
        return u;
    }

    @Entity(name="ApplicationUnit")
    @Table(name="application_unit")
    static class Unit {
        @Id UUID id=UUID.randomUUID();
        @ManyToOne ApplicationTask task;
        UUID targetId,confirmationId,revisionId;
        UUID attemptId=UUID.randomUUID();
        int attemptNo=1;
        String purpose,state,inputHash,errorCode;
        Instant startedAt,finishedAt;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> route;
        @JdbcTypeCode(SqlTypes.JSON) List<UUID> resultIds=List.of();

        boolean archive() { return purpose.equals("application_archive"); }

        void transition(String next,String error) {
            state=next;
            errorCode=error;
            if (next.equals("running") && startedAt==null) startedAt=Instant.now();
            if (Set.of("failed","completed","skipped","cancelled").contains(next)) finishedAt=Instant.now();
            task.refresh();
        }

        List<String> actions() {
            if ("failed".equals(state) && !"STALE".equals(errorCode))
                return archive()?List.of("retry","cancel"):List.of("retry");
            if ("unknown".equals(state)) return List.of("reconcile","retry_unknown");
            return List.of();
        }

        ApiError error() {
            return errorCode==null?null:new ApiError(errorCode,switch(errorCode) {
                case "STALE" -> "记录或素材已变更，请重新打开。";
                case "ARCHIVE_FAILED" -> "归档失败，原投递未变更。请检查存储后重试。";
                case "UNKNOWN" -> "调用结果未知，重新发送可能重复计费。";
                default -> "整理失败，请检查模型能力、文件大小或改用文字记录。";
            },Map.of());
        }

        record Step(UUID id,String kind,String purpose,Map<String,Object> target,String state,
                    List<?> resultRefs,List<String> allowedActions,ApiError error,Object latestAttempt,
                    Object waitingFor,List<?> dependencies) {}
        record Attempt(UUID id,int number,Instant startedAt,Instant finishedAt) {}
        Step view() {
            return new Step(id,purpose,purpose,Map.of("kind",archive()?"application":"interview_material","id",targetId),
                state,resultIds.stream().map(r -> Map.of("kind",archive()?"application":"question","id",r)).toList(),
                actions(),error(),startedAt==null?null:new Attempt(attemptId,attemptNo,startedAt,finishedAt),null,List.of());
        }
    }

    void refresh() {
        version++;
        updatedAt=Instant.now();
        state=List.of("running","queued","awaiting_confirmation","unknown","failed","completed","skipped","cancelled")
            .stream().filter(s -> units.stream().anyMatch(u -> s.equals(u.state))).findFirst().orElseThrow();
    }

    record View(UUID id,String purpose,int version,String state,String outcome,Instant updatedAt,String lastEventId,
                List<Unit.Step> units,List<UUID> pendingConfirmationIds) {}
    View view() {
        boolean mixed=units.stream().anyMatch(u -> !u.state.equals(state));
        String outcome=switch(state) {
            case "completed" -> mixed?"partial_success":"succeeded";
            case "failed" -> units.stream().anyMatch(u -> u.state.equals("completed"))?"partial_success":"failed";
            case "skipped","cancelled" -> state;
            default -> null;
        };
        return new View(id,purpose,version,state,outcome,updatedAt,""+version,units.stream().map(Unit::view).toList(),
            units.stream().filter(u -> u.state.equals("awaiting_confirmation")).map(u -> u.confirmationId).toList());
    }
}
