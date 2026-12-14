package dev.jobfit.tasks;

import dev.jobfit.imports.ImportTasks;
import dev.jobfit.shared.agent.Decision;

import java.util.*;
import dev.jobfit.resumes.ResumeTasks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import dev.jobfit.shared.api.ApiError;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** 提供浏览器任务确认接口，以及 Agent 读取材料和复核发送授权的内部接口。 */
@RestController
class TaskController {
    private final ImportTasks tasks;
    private final ResumeTasks resumes;
    private final ObjectMapper json;
    TaskController(ImportTasks tasks,ResumeTasks resumes,ObjectMapper json) {
        this.tasks = tasks;
        this.resumes = resumes;
        this.json = json;
    }

    @PostMapping("/api/v1/tasks")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Object create(@RequestHeader("Idempotency-Key") UUID key,@RequestBody JsonNode request) {
        try {
            if (Set.of("job_analyze","evidence_lookup","resume_generate").contains(request.path("purpose").asString("")))
                return resumes.create(key,json.treeToValue(request,ResumeTasks.Request.class));
            return tasks.create(key,json.treeToValue(request,ImportTasks.Request.class));
        } catch (tools.jackson.core.JacksonException e) { throw ApiError.invalid("请检查任务参数"); }
    }

    @GetMapping("/api/v1/tasks/{id}")
    Object get(@PathVariable UUID id) { return resumes.owns(id) ? resumes.view(id) : tasks.get(id); }

    @GetMapping("/api/v1/confirmations/{id}")
    Object preview(@PathVariable UUID id) { return resumes.confirmation(id) ? resumes.preview(id) : tasks.preview(id); }

    @PostMapping("/api/v1/confirmations/{id}/decision")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Object decide(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
                            @RequestBody Decision decision) {
        if (resumes.confirmation(id)) return resumes.decide(key,id,decision);
        return tasks.decide(key,id,decision);
    }

    @GetMapping("/internal/v1/business/executions/{id}/materials/{ref}")
    byte[] material(@PathVariable UUID id,@PathVariable UUID ref,@RequestParam UUID confirmationId) {
        if (resumes.attempt(id)) return resumes.material(id,confirmationId,ref);
        return tasks.material(id,confirmationId,ref);
    }

    @GetMapping("/internal/v1/business/executions/{id}/send-authorization")
    Map<String,Object> authorize(@PathVariable UUID id,@RequestParam UUID confirmationId,@RequestParam String inputHash) {
        if (resumes.attempt(id)) return resumes.authorize(id,confirmationId,inputHash);
        return tasks.authorize(id,confirmationId,inputHash);
    }
}
