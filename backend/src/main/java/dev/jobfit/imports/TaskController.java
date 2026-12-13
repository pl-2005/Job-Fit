package dev.jobfit.imports;

import java.util.*;
import dev.jobfit.shared.api.ApiError;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** 提供浏览器任务确认接口，以及 Agent 读取材料和复核发送授权的内部接口。 */
@RestController
class TaskController {
    private final ImportTasks tasks;
    TaskController(ImportTasks tasks) { this.tasks = tasks; }

    @PostMapping("/api/v1/tasks")
    @ResponseStatus(HttpStatus.ACCEPTED)
    ImportTasks.View create(@RequestHeader("Idempotency-Key") UUID key,@RequestBody ImportTasks.Request request) {
        return tasks.create(key,request);
    }

    @GetMapping("/api/v1/tasks/{id}")
    ImportTasks.View get(@PathVariable UUID id) { return tasks.view(tasks.task(id)); }

    @GetMapping("/api/v1/confirmations/{id}")
    ImportTasks.Preview preview(@PathVariable UUID id) { return tasks.preview(id); }

    @PostMapping("/api/v1/confirmations/{id}/decision")
    @ResponseStatus(HttpStatus.ACCEPTED)
    ImportTasks.View decide(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
                            @RequestBody ImportTasks.Decision decision) {
        return tasks.decide(key,id,decision);
    }

    private ImportTask authorized(UUID id, UUID confirmation) {
        var t = tasks.task(id);
        if (!confirmation.equals(t.confirmationId) || !t.state.equals("running")) throw ApiError.missing();
        tasks.check(t);
        return t;
    }

    @GetMapping("/internal/v1/business/executions/{id}/materials/{ref}")
    byte[] material(@PathVariable UUID id,@PathVariable UUID ref,@RequestParam UUID confirmationId) {
        return tasks.content(authorized(id,confirmationId),ref);
    }

    @GetMapping("/internal/v1/business/executions/{id}/send-authorization")
    Map<String,Object> authorize(@PathVariable UUID id,@RequestParam UUID confirmationId,@RequestParam String inputHash) {
        var t = authorized(id,confirmationId);
        if (!t.inputHash.equals(inputHash)) throw ApiError.missing();
        return Map.of("confirmationId",confirmationId,"inputHash",inputHash,"route",t.route);
    }
}
