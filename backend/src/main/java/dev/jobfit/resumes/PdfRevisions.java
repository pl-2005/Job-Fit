package dev.jobfit.resumes;

import static dev.jobfit.resumes.Documents.*;
import static dev.jobfit.resumes.ResumeResults.*;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Component;

@Component
class PdfRevisions {
    static final Map<String,Integer> DEFAULTS=Map.of("font",11,"gap",10,"margin",17);
    private final EntityManager em;
    private final DocumentRenders renders;

    PdfRevisions(EntityManager em,DocumentRenders renders) {
        this.em=em;
        this.renders=renders;
    }

    Template template(UUID id,String language,String format) {
        var t=id==null?null:em.find(Template.class,id);
        if (t==null || !t.language.equals(language) || !t.format.equals(format)) throw ApiError.invalid("模板与语言或格式不匹配");
        return t;
    }

    Pdf get(UUID id,boolean lock) {
        var pdf=id==null?null:em.find(Pdf.class,id,lock?LockModeType.PESSIMISTIC_WRITE:LockModeType.NONE);
        if (pdf==null) throw ApiError.missing();
        return pdf;
    }

    Sheet view(Pdf pdf) {
        var draft=em.find(Draft.class,pdf.currentRevisionId);
        return new Sheet(pdf.id,pdf.wordFinalId,draft.id,draft.revisionNo,draft.templateId,draft.body,draft.layout);
    }

    static Map<String,Integer> layout(Map<String,?> values) {
        var result=new HashMap<>(DEFAULTS);
        for (var entry:values.entrySet()) {
            if (!(entry.getValue() instanceof Integer n) || !switch(entry.getKey()) {
                case "font" -> n>=9 && n<=16;
                case "gap" -> n>=0 && n<=32;
                case "margin" -> n>=10 && n<=32;
                default -> false;
            }) throw ApiError.invalid("仅支持字号 9–16 pt、段距 0–32 pt、页边距 10–32 mm 的整数值");
            result.put(entry.getKey(),n);
        }
        return result;
    }

    void publish(Pdf pdf,Draft next) {
        var source=em.find(Final.class,pdf.wordFinalId);
        template(next.templateId,source.language,"pdf");
        if (!source.languageId.equals(next.languageId)) throw RevisionService.conflict();
        next.pdfDraftId=pdf.id;
        pdf.currentRevisionId=next.id;
        em.persist(next);
        var p=new Preview();
        p.revisionId=next.id;
        p.pdfDraftId=pdf.id;
        p.taskId=renders.queue(source,p.id);
        em.persist(p);
    }

    void save(Pdf pdf,Draft prior,Document body,UUID templateId,Map<String,?> options) {
        var draft=new Draft();
        draft.languageId=prior.languageId;
        draft.body=body==null?prior.body:body;
        RevisionService.validate(draft.body);
        draft.origin=prior.pdfDraftId==null?"initial":"manual";
        draft.revisionNo=prior.pdfDraftId==null?1:prior.revisionNo+1;
        draft.gaps=prior.gaps;
        draft.templateId=templateId==null?prior.templateId:templateId;
        var merged=new HashMap<String,Object>();
        if (prior.layout!=null) merged.putAll(prior.layout);
        if (options!=null) merged.putAll(options);
        draft.layout=layout(merged);
        var keep=new HashSet<UUID>();
        for (var part:draft.body.sections())
            if (prior.body.sections().stream().anyMatch(s -> s.id().equals(part.id()) && s.text().equals(part.text())))
                keep.add(part.id());
        prior.refs.forEach((id,refs) -> {
            var copy=new References();
            for (var r:refs.sectionRefs) if (keep.contains(r.sectionId())) copy.sectionRefs.add(r);
            if (!copy.sectionRefs.isEmpty()) draft.refs.put(id,copy);
        });
        publish(pdf,draft);
    }
}
