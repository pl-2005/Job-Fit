package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;

final class WorkspaceSources {
    // SQL column names are fixed here and never come from model arguments.
    record Source(String tool,String scope,String predicate) {}

    record Context(String purpose,java.util.UUID resume,java.util.UUID job,java.util.UUID batch,java.util.UUID round) {}

    static Source source(String purpose,String name) {
        boolean global="global_chat".equals(purpose);
        var tool=switch (name) {
            case "profile_history" -> "read_profile_history";
            case "import_text" -> "read_import";
            case "settings" -> "read_settings";
            case "tasks" -> "read_task";
            case "archives" -> "read_archive";
            case "layouts" -> "read_layout";
            case "company_jobs" -> "read_job";
            case "jd_history" -> "read_jd";
            case "current_round" -> "read_round";
            case "identity" -> "read_identity";
            case "profile" -> "read_profile";
            case "overview" -> "read_overview";
            case "imports" -> "read_candidates";
            case "companies","jobs" -> "read_job";
            case "jd" -> "read_jd";
            case "analyses","requirements" -> "read_analysis";
            case "resumes","versions","sections" -> "read_resume";
            case "resume_items" -> "read_selection";
            case "applications" -> "read_application";
            case "rounds","interview_materials" -> "read_round";
            case "questions" -> "read_questions";
            case "interview_text" -> "read_transcript";
            default -> throw ApiError.invalid("未知查询来源");
        };
        if (global || name.equals("profile") || name.equals("identity") || name.equals("settings"))
            return new Source(tool,"workspace",null);
        boolean interview=purpose.startsWith("interview_");
        boolean evidence="evidence_lookup".equals(purpose);
        var job="h.job_id=:job";
        var resume="h.resume_id=:resume";
        return switch (name) {
            case "imports","import_text" -> new Source(tool,"batch","h.batch_id=:batch");
            case "profile_history" -> new Source(tool,"related","import_extract".equals(purpose)?
                "h.item_id in (select v.item_id from import_candidate c join profile_item_revision v on v.id=c.conflict_revision_id where c.batch_id=:batch)":
                "h.item_id in (select item_id from resume_item_selection where resume_id=:resume)");
            case "versions","sections" -> new Source(tool,evidence?"current":"related",resume+(evidence?" and h.current and h.pdf_draft_id is null":""));
            case "resumes" -> new Source(tool,evidence?"current":"related","h.id=:resume");
            case "resume_items","layouts" -> new Source(tool,"current",resume);
            case "analyses","requirements" -> interview || "job_analyze".equals(purpose) ? new Source(tool,"related",job) :
                new Source(tool,"current",resume+" and h.current");
            case "jobs" -> new Source(tool,"current","h.id=:job");
            case "company_jobs" -> new Source(tool,"related","h.company_id=(select company_id from job where id=:job)");
            case "jd" -> new Source(tool,"current",job+" and h.current");
            case "jd_history" -> new Source(tool,"related",job);
            case "current_round" -> new Source(tool,"current","h.round_id=:round");
            case "archives" -> new Source(tool,interview?"current":"related",job);
            case "applications","rounds","questions","interview_text" -> new Source(tool,"related",job);
            default -> new Source(tool,"unavailable",null);
        };
    }
}
