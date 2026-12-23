package dev.jobfit.imports;

import static dev.jobfit.imports.ImportData.*;
import dev.jobfit.shared.agent.WorkspaceWrite;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
record ImportWrites(ImportService service,Candidates candidates,ObjectMapper json) implements WorkspaceWrite.Handler {
    public String module() { return "imports"; }

    public WorkspaceWrite apply(UUID key,WorkspaceWrite w,List<UUID> tasks) {
        var id=w.id();
        var v=new LinkedHashMap<>(w.values());
        switch(w.name()) {
            case "create_import" -> service.create(key,json.convertValue(v,Create.class));
            case "change_sources" -> service.change(key,id,json.convertValue(v,Change.class));
            case "edit_unit" -> {
                v.remove("unitId");
                service.edit(key,id,w.changes().id("unitId",null),json.convertValue(v,Edit.class));
            }
            case "edit_candidate" -> candidates.edit(key,id,w.changes().id("candidateId",null),json.convertValue(v,Choice.class));
            case "apply_import" -> service.apply(key,id,json.convertValue(v,Apply.class));
            case "local_import" -> service.local(key,id,json.convertValue(v,Local.class));
            case "discard_import" -> service.discard(key,id,json.convertValue(v,Version.class));
            default -> throw new IllegalArgumentException();
        }
        return null;
    }
}
