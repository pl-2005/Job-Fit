package dev.jobfit.jobs;

import dev.jobfit.shared.agent.WorkspaceWrite;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
record JobWrites(JobService jobs,JobRepository repository,ObjectMapper json) implements WorkspaceWrite.Handler {
    public String module() { return "jobs"; }
    public WorkspaceWrite apply(UUID key,WorkspaceWrite w,List<UUID> tasks) {
        var id=w.id();
        return switch(w.name()) {
            case "create_company","update_company" -> {
                var old=id==null?null:repository.get(Company.class,id,true).view();
                var saved=jobs.company(key,id,w.changes());
                yield old==null?WorkspaceWrite.delete("delete_company",saved.id(),saved.version()):
                    w.restore(json,old,saved.version());
            }
            case "create_job","update_job" -> {
                if (id!=null) jobs.lock(id);
                var old=id==null?null:jobs.get(id);
                var saved=jobs.job(key,id,w.changes());
                yield old==null?WorkspaceWrite.delete("delete_job",saved.id(),saved.version()):
                    w.restore(json,old,saved.version());
            }
            case "delete_job","delete_company" -> {
                jobs.delete(key,id,w.changes(),"delete_company".equals(w.name()));
                yield null;
            }
            default -> throw new IllegalArgumentException();
        };
    }
}
