package dev.jobfit.resumes;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
class ResumeWorkController {
    private final ResumeTasks tasks;
    private final ResumeTaskStore store;
    private final AnalysisService analyses;
    private final GenerationService generation;
    private final EvidenceTools tools;

    ResumeWorkController(ResumeTasks tasks,ResumeTaskStore store,AnalysisService analyses,
                         GenerationService generation,EvidenceTools tools) {
        this.tasks = tasks;
        this.store = store;
        this.analyses = analyses;
        this.generation = generation;
        this.tools = tools;
    }

    @PostMapping("/api/v1/tasks/{taskId}/units/{unitId}/actions")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Object act(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID taskId,@PathVariable UUID unitId,
               @RequestBody ResumeTasks.Action action) {
        return tasks.act(key,taskId,unitId,action);
    }

    @GetMapping("/api/v1/analyses/{id}")
    AnalysisService.View analysis(@PathVariable UUID id) { return analyses.view(id); }

    @GetMapping("/api/v1/resume-languages/{id}/draft")
    GenerationService.View draft(@PathVariable UUID id) { return generation.draft(id); }

    record Log(String seq,java.time.Instant at,String phase,String summary,UUID unitId,UUID attemptId,
               String stage,Integer elapsedMs,String toolName,Integer callCount,String stopReason,String errorCode) {}

    @GetMapping("/api/v1/tasks/{taskId}/run-log")
    @Transactional
    Object log(@PathVariable UUID taskId) {
        var task = store.get(taskId,false);
        var logs = new ArrayList<Log>();
        for (var u : task.units) {
            int count = 0;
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
}
