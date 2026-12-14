package dev.jobfit.jobs;

import dev.jobfit.shared.api.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class JobController {
    private final JobService service;

    JobController(JobService service) { this.service = service; }

    @GetMapping("/companies")
    Window<Company.View> companies(@RequestParam(required=false) String query,
            @RequestParam(required=false) UUID cursor, @RequestParam(defaultValue="30") int limit) {
        return service.companies(query,cursor,limit);
    }

    @PostMapping("/companies")
    @ResponseStatus(HttpStatus.CREATED)
    Company.View createCompany(@RequestHeader("Idempotency-Key") UUID key, @RequestBody Map<String,Object> body) {
        return service.company(key,null,new Changes(body));
    }

    @PatchMapping("/companies/{id}")
    Company.View updateCompany(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id,
            @RequestBody Map<String,Object> body) {
        return service.company(key,id,new Changes(body));
    }

    @PostMapping("/companies/{id}/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteCompany(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
            @RequestBody Map<String,Object> body) {
        service.delete(key,id,new Changes(body),true);
    }

    @PostMapping("/jobs/{id}/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteJob(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
            @RequestBody Map<String,Object> body) {
        service.delete(key,id,new Changes(body),false);
    }

    @GetMapping("/jobs")
    Window<Job.View> jobs(@RequestParam(required=false) UUID companyId, @RequestParam(required=false) String status,
            @RequestParam(required=false) UUID cursor, @RequestParam(defaultValue="30") int limit) {
        return service.jobs(companyId,status,cursor,limit);
    }

    @GetMapping("/jobs/{id}")
    Job.View get(@PathVariable UUID id) { return service.get(id); }

    @PostMapping("/jobs")
    @ResponseStatus(HttpStatus.CREATED)
    Job.View createJob(@RequestHeader("Idempotency-Key") UUID key, @RequestBody Map<String,Object> body) {
        return service.job(key,null,new Changes(body));
    }

    @PatchMapping("/jobs/{id}")
    Job.View updateJob(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id,
            @RequestBody Map<String,Object> body) {
        return service.job(key,id,new Changes(body));
    }
}
