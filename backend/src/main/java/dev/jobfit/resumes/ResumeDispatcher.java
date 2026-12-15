package dev.jobfit.resumes;

import dev.jobfit.shared.agent.AgentGateway;
import dev.jobfit.shared.api.ApiError;
import java.time.Instant;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** 在短事务中领取单元和接纳结果。网络等待期间不持有业务锁。 */
@Component
class ResumeDispatcher {
    private final ResumeTaskStore store;
    private final ResumeRepository resumes;
    private final TransactionTemplate tx;
    private final AgentGateway agent;
    private final AnalysisService analyses;
    private final GenerationService generation;
    private final EvidenceTools tools;
    private final TurnService turns;
    private final JdbcClient db;

    ResumeDispatcher(ResumeTaskStore store,ResumeRepository resumes,TransactionTemplate tx,AgentGateway agent,
                     AnalysisService analyses,GenerationService generation,EvidenceTools tools,JdbcClient db,TurnService turns) {
        this.turns = turns;
        this.store = store;
        this.resumes = resumes;
        this.tx = tx;
        this.agent = agent;
        this.analyses = analyses;
        this.generation = generation;
        this.tools = tools;
        this.db = db;
    }

    private void accept(ResumeTask.Unit u,JsonNode result,JsonNode pause) {
        var t = u.task;
        var snapshot = store.verified(u);
        var resume = t.resumeId==null?null:resumes.get(t.resumeId,true);
        switch (t.purpose) {
            case "global_chat","resume_revise","chat_compress","pdf_adjust" -> u.resultId = turns.finish(t,result);
            case "job_analyze" -> u.resultId = analyses.analyze(resume,t.jdRevisionId,
                snapshot.materials().getFirst().previewText(),result);
            case "evidence_lookup" -> {
                var analysis = analyses.get(t.analysisId);
                u.stopReason = analyses.match(analysis,snapshot.facts(),snapshot.requirements(),result,tools.disclosed(u));
                t.evidenceVersion = ++analysis.evidenceVersion;
                u.questions = analysis.requirements.stream().filter(r -> r.gap!=null)
                    .map(r -> new ResumeTask.Question(UUID.randomUUID(),r.gap,List.of(r.id))).toList();
                u.resultId = t.analysisId;
            }
            case "resume_generate" -> u.resultId = generation.publish(u,snapshot.facts(),
                t.analysisId==null?null:analyses.get(t.analysisId),result);
            default -> throw ApiError.invalid("未知任务");
        }
        if (resume!=null) resume.updatedAt = Instant.now();
        if (!u.questions.isEmpty()) {
            u.checkpointId = UUID.fromString(pause.get("checkpointId").asString());
            u.finishedAt = Instant.now();
            u.transition("awaiting_input");
        } else u.transition("completed");
    }

    private void receive(UUID attempt,JsonNode reply) {
        var u = store.byAttempt(attempt);
        if (!u.state.equals("running")) return;
        if (!attempt.toString().equals(reply.path("attemptId").asString()) ||
            !u.id.toString().equals(reply.path("unitId").asString()) ||
            !u.task.id.toString().equals(reply.path("taskId").asString()) ||
            !u.task.purpose.equals(reply.path("operation").asString()) ||
            !u.inputHash.equals(reply.path("inputHash").asString())) throw ResumeScope.stale();
        switch(reply.path("phase").asString()) {
            case "completed","awaiting_input" -> {
                var output = reply.get("output");
                if (!u.task.purpose.equals(output.path("kind").asString())) throw ResumeScope.stale();
                accept(u,output.get("result"),reply.get("pause"));
            }
            case "failed" -> {
                String code = reply.path("error").path("code").asString("");
                fail(u,Set.of("INPUT_TOO_LARGE","MODEL_CONNECTION_FAILED","MODEL_GATEWAY_UNAVAILABLE")
                    .contains(code) ? code : "MODEL_FAILED");
            }
            case "accepted","running" -> {
                if (u.startedAt.isBefore(Instant.now().minusSeconds(600))) fail(u,"UNKNOWN");
            }
            default -> fail(u,"UNKNOWN");
        }
    }

    private void fail(ResumeTask.Unit u,String code) {
        if (!Set.of("queued","running").contains(u.state)) return;
        u.errorCode = code;
        u.transition(code.equals("UNKNOWN")?"unknown":"failed");
    }

    private void dispatch(UUID attempt) {
        String error = "STALE";
        try {
            var input = tx.execute(s -> {
                var u = store.byAttempt(attempt);
                if (!u.state.equals("queued")) return null;
                var submission = store.verified(u).submit(u);
                u.transition("running");
                return submission;
            });
            error = "UNKNOWN";
            var reply = input == null ? agent.poll(attempt) : agent.submit(input);
            error = "INVALID_RESULT";
            tx.executeWithoutResult(s -> receive(attempt,reply));
            if (Set.of("completed","awaiting_input").contains(reply.path("phase").asString()))
                db.sql("insert into resume_cleanup(attempt_id) values(?) on conflict do nothing").param(attempt).update();
        } catch (RuntimeException e) {
            if ("INVALID_RESULT".equals(error)) {
                var validator = Arrays.stream(e.getStackTrace())
                    .filter(frame -> frame.getClassName().startsWith("dev.jobfit.resumes."))
                    .limit(3).map(frame -> frame.getClassName()+"."+frame.getMethodName()+":"+frame.getLineNumber())
                    .toList();
                LoggerFactory.getLogger(ResumeDispatcher.class).warn("Rejected Agent result for attempt {} ({}) at {}",
                    attempt,e.getClass().getSimpleName(),validator);
            }
            String code = e instanceof ApiError.Failure failure && failure.isConflict() ? "STALE" : error;
            try { tx.executeWithoutResult(s -> fail(store.byAttempt(attempt),code)); }
            catch (ApiError.Failure removed) { /* 已删除或已更换尝试 */ }
        }
    }

    @Scheduled(fixedDelay=1000)
    void tick() {
        for (var attempt : store.active()) dispatch(attempt);
        for (var id : db.sql("select attempt_id from resume_cleanup where due_at<=now() limit 10").query(UUID.class).list()) {
            try {
                agent.cleanup(id);
                db.sql("delete from resume_cleanup where attempt_id=?").param(id).update();
            } catch (RuntimeException unavailable) {
                db.sql("update resume_cleanup set due_at=now()+interval '1 minute' where attempt_id=?").param(id).update();
            }
        }
    }
}
