package dev.jobfit.resumes;

import java.io.IOException;
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class DocumentController {
    private final DocumentService documents;
    DocumentController(DocumentService documents) { this.documents=documents; }

    @GetMapping("/templates")
    Object templates(@RequestParam(required=false) String language,@RequestParam(required=false) String format,@RequestParam(required=false) UUID cursor,
                     @RequestParam(defaultValue="20") int limit) {
        return documents.templates(language,format,cursor,limit);
    }

    @GetMapping("/resume-languages/{id}/finals")
    Object history(@PathVariable UUID id,@RequestParam(required=false) String format,@RequestParam(required=false) UUID cursor,
                   @RequestParam(defaultValue="20") int limit) {
        return documents.list(id,format,null,null,cursor,limit);
    }

    @GetMapping("/finals")
    Object available(@RequestParam(required=false) String format,@RequestParam(required=false) String language,
                     @RequestParam(required=false) UUID jobId,@RequestParam(required=false) UUID cursor,
                     @RequestParam(defaultValue="20") int limit) {
        return documents.list(null,format,language,jobId,cursor,limit);
    }

    @GetMapping("/finals/{id}")
    Object version(@PathVariable UUID id) { return documents.version(id); }

    @PostMapping("/resume-languages/{id}/word-finals")
    @ResponseStatus(HttpStatus.CREATED)
    Object word(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody DocumentService.Word request) {
        return documents.word(key,id,request);
    }

    record Download(List<UUID> finalIds) {}
    @PostMapping("/final-downloads")
    ResponseEntity<byte[]> download(@RequestBody Download request) throws IOException {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/zip"))
            .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=resumes.zip").body(documents.zip(request.finalIds));
    }

    @PostMapping("/pdf-drafts")
    @ResponseStatus(HttpStatus.CREATED)
    Object create(@RequestHeader("Idempotency-Key") UUID key,@RequestBody DocumentService.Create request) {
        return documents.create(key,request);
    }

    @GetMapping("/pdf-drafts")
    Object drafts(@RequestParam UUID wordFinalId,@RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="20") int limit) {
        return documents.drafts(wordFinalId,cursor,limit);
    }

    @GetMapping("/pdf-drafts/{id}")
    Object get(@PathVariable UUID id) { return documents.sheet(id); }

    @PatchMapping("/pdf-drafts/{id}")
    Object edit(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody DocumentService.Edit request) {
        return documents.edit(key,id,request);
    }

    @GetMapping("/pdf-drafts/{id}/previews")
    Object previews(@PathVariable UUID id,@RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="20") int limit) {
        return documents.previews(id,cursor,limit);
    }

    @PostMapping("/pdf-drafts/{id}/finals")
    @ResponseStatus(HttpStatus.CREATED)
    Object confirm(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody DocumentService.Confirm request) {
        return documents.confirm(key,id,request);
    }
}
