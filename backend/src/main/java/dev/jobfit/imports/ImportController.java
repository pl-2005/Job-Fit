package dev.jobfit.imports;

import static dev.jobfit.imports.ImportData.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 提供导入批次、材料预览、候选核对和应用接口。 */
@RestController
@RequestMapping("/api/v1")
class ImportController {
    private final ImportService service;
    private final Candidates candidates;

    ImportController(ImportService service, Candidates candidates) {
        this.service = service;
        this.candidates = candidates;
    }

    @PostMapping("/imports")
    @ResponseStatus(HttpStatus.CREATED)
    BatchView create(@RequestHeader("Idempotency-Key") UUID key, @RequestBody Create body) {
        return service.create(key,body);
    }

    @GetMapping("/imports/{id}")
    @Transactional(readOnly=true)
    BatchView batch(@PathVariable UUID id) { return service.batch(id); }

    @PatchMapping("/imports/{id}/sources")
    BatchView sources(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody Change body) {
        return service.change(key,id,body);
    }

    @PatchMapping("/imports/{id}/units/{unit}")
    BatchView edit(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@PathVariable UUID unit,
                   @RequestBody Edit body) {
        return service.edit(key,id,unit,body);
    }

    @GetMapping(value="/imports/{id}/units/{unit}/scan",produces=MediaType.IMAGE_PNG_VALUE)
    byte[] scan(@PathVariable UUID id,@PathVariable UUID unit) {
        return service.scan(id,unit);
    }

    @GetMapping("/import-text-revisions/{id}")
    TextView text(@PathVariable UUID id) {
        return service.text(id);
    }

    @GetMapping("/imports/{id}/candidates")
    Candidates.Page list(@PathVariable UUID id,@RequestParam(required=false) UUID cursor,
                         @RequestParam(defaultValue="25") int limit) {
        return candidates.list(id,cursor,limit);
    }

    @GetMapping("/imports/{id}/candidates/{candidate}")
    CandidateView get(@PathVariable UUID id,@PathVariable UUID candidate) {
        return candidates.get(id,candidate);
    }

    @PatchMapping("/imports/{id}/candidates/{candidate}")
    CandidateView edit(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
                       @PathVariable UUID candidate,@RequestBody Choice body) {
        return candidates.edit(key,id,candidate,body);
    }

    @PostMapping("/imports/{id}/apply")
    BatchView apply(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody Apply body) {
        return service.apply(key,id,body);
    }

    @PostMapping("/imports/{id}/discard")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void discard(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody Version body) {
        service.discard(key,id,body);
    }

    @PostMapping("/imports/{id}/local")
    BatchView local(@RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody Local input) {
        return service.local(key,id,input);
    }
}
