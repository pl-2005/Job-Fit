package dev.jobfit.tasks;

import dev.jobfit.applications.ReviewTasks;
import dev.jobfit.imports.ImportTasks;
import dev.jobfit.resumes.ResumeTasks;
import dev.jobfit.shared.agent.WorkspaceWrite;
import dev.jobfit.shared.api.ApiError;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** New model tasks retain their own material preview and send confirmation. */
@Component
record TaskWrites(ResumeTasks resumes,ImportTasks imports,ReviewTasks reviews,ObjectMapper json)
        implements WorkspaceWrite.Handler {
    public String module() { return "tasks"; }
    public WorkspaceWrite apply(UUID key,WorkspaceWrite w,List<UUID> tasks) {
        var v=new LinkedHashMap<>(w.values());
        if (w.name().equals("create_task")) {
            Object created=switch(w.changes().required("purpose",null)) {
                case "job_analyze","evidence_lookup","resume_generate" ->
                    resumes.create(key,json.convertValue(v,ResumeTasks.Request.class));
                case "interview_review","interview_text","interview_media" ->
                    reviews.create(key,json.convertValue(v,ReviewTasks.Request.class));
                case "ocr","import_extract","import_parse" ->
                    imports.create(key,json.convertValue(v,ImportTasks.Request.class));
                default -> throw ApiError.invalid("请选择业务任务");
            };
            tasks.add(UUID.fromString(json.valueToTree(created).path("id").asString()));
        } else {
            tasks.add(w.id());
            var unit=w.changes().id("unitId",null);
            v.remove("unitId");
            var action=json.convertValue(v,ResumeTasks.Action.class);
            if (reviews.owns(w.id())) reviews.act(key,w.id(),unit,action.expectedVersion(),action.action(),null);
            else resumes.act(key,w.id(),unit,action);
        }
        return null;
    }
}
