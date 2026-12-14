package dev.jobfit.applications;

import dev.jobfit.shared.api.Changes;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class ApplicationController {
    private final ApplicationService applications;
    private final InterviewService interviews;
    private final QuestionService questions;

    ApplicationController(ApplicationService applications,InterviewService interviews,QuestionService questions) {
        this.applications=applications;
        this.interviews=interviews;
        this.questions=questions;
    }

    @GetMapping("/jobs/{id}/applications")
    Object getJobsApplications(@PathVariable UUID id,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="30") int limit) {
        return applications.list(id,cursor,limit);
    }

    @GetMapping("/jobs/{id}/archive-tasks")
    Object getJobsArchiveTasks(@PathVariable UUID id) {
        return applications.pending(id);
    }

    @PostMapping("/jobs/{id}/applications")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Object postJobsApplications(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return applications.record(key,id,null,new Changes(body));
    }

    @PatchMapping("/applications/{id}")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Object patchApplications(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return applications.record(key,null,id,new Changes(body));
    }

    @PostMapping("/applications/{id}/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void postApplicationsDelete(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        applications.delete(key,id,new Changes(body));
    }

    @GetMapping("/jobs/{id}/rounds")
    Object getJobsRounds(@PathVariable UUID id,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="30") int limit) {
        return interviews.list(id,cursor,limit);
    }

    @PostMapping("/jobs/{id}/rounds")
    @ResponseStatus(HttpStatus.CREATED)
    Object postJobsRounds(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return interviews.save(key,id,null,new Changes(body));
    }

    @GetMapping("/rounds/{id}")
    Object getRounds(@PathVariable UUID id) {
        return interviews.view(id);
    }

    @PatchMapping("/rounds/{id}")
    Object patchRounds(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return interviews.save(key,null,id,new Changes(body));
    }

    @PostMapping("/rounds/{id}/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void postRoundsDelete(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        interviews.delete(key,id,new Changes(body));
    }

    @GetMapping("/rounds/{id}/materials")
    Object getRoundsMaterials(@PathVariable UUID id,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="30") int limit) {
        return interviews.materials(id,cursor,limit);
    }

    @PostMapping("/rounds/{id}/materials")
    @ResponseStatus(HttpStatus.CREATED)
    Object postRoundsMaterials(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return interviews.add(key,id,new Changes(body));
    }

    @PutMapping("/materials/{id}/text")
    Object putMaterialsText(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return interviews.edit(key,id,new Changes(body));
    }

    @PostMapping("/materials/{id}/remove")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void postMaterialsRemove(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        interviews.remove(key,id,new Changes(body));
    }

    @GetMapping("/text-revisions/{id}")
    Object getTextRevisions(@PathVariable UUID id) {
        return interviews.text(id);
    }

    @GetMapping("/rounds/{id}/questions")
    Object getRoundsQuestions(@PathVariable UUID id,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="30") int limit) {
        return questions.list(null,id,cursor,limit);
    }

    @GetMapping("/jobs/{id}/questions")
    Object getJobsQuestions(@PathVariable UUID id,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="30") int limit) {
        return questions.list(id,null,cursor,limit);
    }

    @GetMapping("/jobs/{id}/question-groups")
    Object getJobsQuestionGroups(@PathVariable UUID id,
            @RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="30") int limit) {
        return questions.groups(id,cursor,limit);
    }

    @PostMapping("/rounds/{id}/questions")
    @ResponseStatus(HttpStatus.CREATED)
    Object postRoundsQuestions(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return questions.save(key,id,null,new Changes(body));
    }

    @PatchMapping("/questions/{id}")
    Object patchQuestions(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return questions.save(key,null,id,new Changes(body));
    }

    @PostMapping("/questions/{id}/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void postQuestionsDelete(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        questions.delete(key,id,new Changes(body));
    }

    @PostMapping("/rounds/{id}/question-merges")
    @ResponseStatus(HttpStatus.CREATED)
    Object postRoundsQuestionMerges(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,
            @RequestBody Map<String,Object> body) {
        return questions.merge(key,id,new Changes(body));
    }
}
