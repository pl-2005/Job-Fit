package dev.jobfit.resumes;

import dev.jobfit.shared.agent.WorkspaceWrite;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
record ResumeWrites(ResumeService resumes,RevisionService revisions,DocumentService documents,
                    ResumeRepository repository,PdfRevisions pdfs,EntityManager em,ObjectMapper json) implements WorkspaceWrite.Handler {
    public String module() { return "resumes"; }

    public WorkspaceWrite apply(UUID key,WorkspaceWrite w,List<UUID> tasks) {
        var id=w.id();
        var v=w.values();
        switch(w.name()) {
            case "create_resume","update_resume" -> {
                var old=id==null?null:repository.get(id,true).view();
                var saved=resumes.save(key,id,w.changes());
                return old==null?WorkspaceWrite.delete("delete_resume",saved.id(),saved.version()):
                    w.restore(json,old,saved.version());
            }
            case "delete_resume" -> resumes.delete(key,id,w.changes());
            case "edit_draft" -> {
                var branch=revisions.branch(id,true);
                var old=em.find(ResumeResults.Draft.class,branch.currentRevisionId).body;
                var edit=json.convertValue(v,RevisionService.Edit.class);
                RevisionService.validate(edit.body());
                revisions.edit(id,edit);
                return new WorkspaceWrite(w.name(),id,Map.of("expectedRevisionId",branch.currentRevisionId.toString(),"body",old));
            }
            case "finalize_word" -> documents.word(key,id,json.convertValue(v,DocumentService.Word.class));
            case "create_pdf" -> documents.create(key,json.convertValue(v,DocumentService.Create.class));
            case "edit_pdf" -> {
                var old=pdfs.view(pdfs.get(id,true));
                var saved=documents.edit(key,id,json.convertValue(v,DocumentService.Edit.class));
                return new WorkspaceWrite(w.name(),id,Map.of("expectedRevisionId",saved.revisionId().toString(),
                    "body",old.body(),"header",old.header(),"layout",old.layout(),"templateId",old.templateId().toString()));
            }
            case "finalize_pdf" -> documents.confirm(key,id,json.convertValue(v,DocumentService.Confirm.class));
            default -> throw new IllegalArgumentException();
        }
        return null;
    }
}
