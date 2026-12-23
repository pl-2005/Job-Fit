package dev.jobfit.applications;

import dev.jobfit.shared.agent.WorkspaceWrite;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
record InterviewWrites(ApplicationService applications,InterviewService interviews,QuestionService questions,
                       Records records,ObjectMapper json) implements WorkspaceWrite.Handler {
    public String module() { return "interviews"; }

    public WorkspaceWrite apply(UUID key,WorkspaceWrite w,List<UUID> tasks) {
        var id=w.id();
        var c=w.changes();
        switch(w.name()) {
            case "create_application" -> tasks.add(applications.record(key,id,null,c).id());
            case "update_application" -> {
                var a=records.get(Application.class,id,true);
                var before=new Application.View(id,a.jobId,a.version,a.appliedOn,a.channel,a.notes,List.of());
                tasks.add(applications.record(key,null,id,c).id());
                return w.values().containsKey("files")?null:w.restore(json,before,a.version);
            }
            case "delete_application" -> applications.delete(key,id,c);
            case "create_round" -> {
                var r=interviews.save(key,id,null,c);
                return WorkspaceWrite.delete("delete_round",r.id(),r.version());
            }
            case "update_round" -> {
                var before=interviews.lockedView(id);
                return w.restore(json,before,interviews.save(key,null,id,c).version());
            }
            case "delete_round" -> interviews.delete(key,id,c);
            case "add_material" -> interviews.add(key,id,c);
            case "edit_material" -> {
                var m=interviews.material(id,true);
                boolean detached=m.unitId!=null;
                var previous=records.get(Interview.Revision.class,m.textRevisionId,false).body;
                var saved=interviews.edit(key,id,c);
                return detached?null:new WorkspaceWrite(w.name(),id,Map.of("expectedVersion",saved.version(),"text",previous));
            }
            case "remove_material" -> interviews.remove(key,id,c);
            case "create_question" -> {
                var q=questions.save(key,id,null,c);
                return WorkspaceWrite.delete("delete_question",q.id(),q.version());
            }
            case "update_question" -> {
                var before=records.get(Question.class,id,true).view();
                var saved=questions.save(key,null,id,c);
                return w.values().containsKey("followUps")?null:w.restore(json,before,saved.version());
            }
            case "delete_question" -> questions.delete(key,id,c);
            case "merge_questions" -> questions.merge(key,id,c);
            default -> throw new IllegalArgumentException();
        }
        return null;
    }
}
