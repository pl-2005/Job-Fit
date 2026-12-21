package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;

final class WorkspaceSources {
    // SQL column names are fixed here and never come from model arguments.
    record Source(String tool,String scope,String column) {}

    static Source source(String purpose,String name) {
        boolean global="global_chat".equals(purpose);
        var tool=switch (name) {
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
        if (global || name.equals("profile") || name.equals("identity")) return new Source(tool,"workspace",null);
        return switch (name) {
            case "versions","sections" -> new Source(tool,"related","resume_id");
            case "resumes" -> new Source(tool,"related","id");
            case "resume_items","analyses","requirements" -> new Source(tool,"current","resume_id");
            case "jobs" -> new Source(tool,"current","id");
            case "jd" -> new Source(tool,"current","job_id");
            case "applications","rounds","questions","interview_text" -> new Source(tool,"related","job_id");
            default -> new Source(tool,"unavailable",null);
        };
    }
}
