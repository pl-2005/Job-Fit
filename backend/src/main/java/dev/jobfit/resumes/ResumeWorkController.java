package dev.jobfit.resumes;

import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
class ResumeWorkController {
    private final AnalysisService analyses;
    private final GenerationService generation;

    ResumeWorkController(AnalysisService analyses,GenerationService generation) {
        this.analyses = analyses;
        this.generation = generation;
    }

    @GetMapping("/api/v1/analyses/{id}")
    AnalysisService.View analysis(@PathVariable UUID id) { return analyses.view(id); }

    @GetMapping("/api/v1/resume-languages/{id}/draft")
    GenerationService.View draft(@PathVariable UUID id) { return generation.draft(id); }
}
