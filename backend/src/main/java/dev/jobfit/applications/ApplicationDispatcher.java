package dev.jobfit.applications;

import dev.jobfit.files.ArchiveCopies;
import dev.jobfit.shared.agent.AgentGateway;
import dev.jobfit.shared.api.ApiError;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** 网络调用在事务外执行。重启后归档复查副本，在线任务只查询原尝试。 */
@Component
class ApplicationDispatcher {
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final ArchiveCopies copies;
    private final ApplicationService applications;
    private final ReviewTasks tasks;
    private final InterviewService interviews;
    private final QuestionService questions;
    private final AgentGateway agent;

    ApplicationDispatcher(JdbcClient db,TransactionTemplate tx,ArchiveCopies copies,ApplicationService applications,
                          ReviewTasks tasks,InterviewService interviews,QuestionService questions,AgentGateway agent) {
        this.db=db;
        this.tx=tx;
        this.copies=copies;
        this.applications=applications;
        this.tasks=tasks;
        this.interviews=interviews;
        this.questions=questions;
        this.agent=agent;
    }

    @Scheduled(fixedDelay=1000)
    void tick() {
        var attempts=db.sql("""
            select attempt_id from application_unit where state in ('queued','running')
            order by started_at nulls first
            """).query(UUID.class).list();
        for (var attempt:attempts) dispatch(attempt);
    }

    record Work(UUID archive,Map<String,Object> input) {}
    private Work claim(UUID attempt) {
        var u=tasks.unit("attemptId",attempt,true);
        boolean fresh=u.state.equals("queued");
        if (!fresh && !u.state.equals("running")) return null;
        if (fresh) u.transition("running",null);
        if (u.archive()) return new Work(u.task.id,null);
        return new Work(null,fresh?tasks.submit(u):null);
    }

    private void dispatch(UUID attempt) {
        String error="STALE";
        try {
            var work=tx.execute(s -> claim(attempt));
            if (work==null) return;
            if (work.archive!=null) {
                error="ARCHIVE_FAILED";
                copies.execute(work.archive);
                tx.executeWithoutResult(s -> {
                    var u=tasks.unit("attemptId",attempt,true);
                    if (u.state.equals("running")) applications.publish(u);
                });
            } else {
                error="UNKNOWN";
                var reply=work.input==null?agent.poll(attempt):agent.submit(work.input);
                error="INVALID_RESULT";
                tx.executeWithoutResult(s -> receive(attempt,reply));
            }
        } catch (RuntimeException e) {
            String code=error;
            try {
                tx.executeWithoutResult(s -> {
                    var u=tasks.unit("attemptId",attempt,true);
                    if (Set.of("queued","running").contains(u.state))
                        u.transition(code.equals("UNKNOWN")?"unknown":"failed",code);
                });
            } catch (ApiError.Failure removed) { /* 素材已移除或已更换尝试 */ }
        }
    }

    private void receive(UUID attempt,JsonNode reply) {
        var u=tasks.unit("attemptId",attempt,true);
        if (!u.state.equals("running")) return;
        if (!attempt.toString().equals(reply.path("attemptId").asString("")) ||
            !u.id.toString().equals(reply.path("unitId").asString("")) ||
            !u.task.id.toString().equals(reply.path("taskId").asString("")) ||
            !u.purpose.equals(reply.path("operation").asString("")) ||
            !u.inputHash.equals(reply.path("inputHash").asString(""))) throw ApiError.invalid("返回任务不匹配");
        switch (reply.path("phase").asString("")) {
            case "completed" -> {
                var m=interviews.material(u.targetId,true);
                var output=reply.path("output");
                if (!u.id.equals(m.unitId) || !Objects.equals(m.textRevisionId,u.revisionId) ||
                    !u.purpose.equals(output.path("kind").asString(""))) throw ApiError.invalid("素材已变化");
                u.resultIds=questions.accept(u,m,output.path("result"));
                u.transition("completed",null);
                db.sql("insert into resume_cleanup(attempt_id) values(?) on conflict do nothing").param(attempt).update();
            }
            case "failed" -> u.transition("failed","MODEL_FAILED");
            case "accepted","running" -> {
                if (u.startedAt.isBefore(Instant.now().minusSeconds(600))) u.transition("unknown","UNKNOWN");
            }
            default -> u.transition("unknown","UNKNOWN");
        }
    }
}
