package dev.jobfit.resumes;

import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.shared.api.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/resumes")
class ResumeController {
    private final ResumeService service;

    ResumeController(ResumeService service) { this.service = service; }

    @GetMapping
    Window<Resume.View> list(@RequestParam(required=false) UUID jobId, @RequestParam(required=false) UUID cursor,
                            @RequestParam(defaultValue="30") int limit) {
        return service.list(jobId,cursor,limit);
    }

    @GetMapping("/{id}")
    Resume.View get(@PathVariable UUID id) { return service.get(id); }

    @GetMapping("/{id}/photo-options")
    ResumeMaterials.PhotoOptions options(@PathVariable UUID id) { return service.options(id); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Resume.View create(@RequestHeader("Idempotency-Key") UUID key, @RequestBody Map<String,Object> body) {
        return service.save(key,null,new Changes(body));
    }

    @PatchMapping("/{id}")
    Resume.View update(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id,
                       @RequestBody Map<String,Object> body) {
        return service.save(key,id,new Changes(body));
    }

    @PostMapping("/{id}/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id,
                @RequestBody Map<String,Object> body) {
        service.delete(key,id,new Changes(body));
    }
}
