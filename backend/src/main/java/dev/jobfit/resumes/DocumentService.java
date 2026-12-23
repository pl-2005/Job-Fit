package dev.jobfit.resumes;

import static dev.jobfit.resumes.Documents.*;
import dev.jobfit.files.FileService;
import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.api.Window;
import dev.jobfit.shared.command.CommandLog;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.io.*;
import java.util.*;
import java.util.zip.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

@Service
class DocumentService {
    private final EntityManager em;
    private final RevisionService revisions;
    private final PdfRevisions pdfs;
    private final DocumentRenders renders;
    private final FileService files;
    private final ResumeMaterials materials;
    private final TransactionTemplate tx;
    private final CommandLog commands;
    private final ObjectMapper json;

    DocumentService(EntityManager em,RevisionService revisions,PdfRevisions pdfs,DocumentRenders renders,FileService files,
                    ResumeMaterials materials,TransactionTemplate tx,CommandLog commands,ObjectMapper json) {
        this.em=em;
        this.revisions=revisions;
        this.pdfs=pdfs;
        this.renders=renders;
        this.files=files;
        this.materials=materials;
        this.tx=tx;
        this.commands=commands;
        this.json=json;
    }

    record Word(UUID expectedRevisionId,UUID templateId) {}
    record Create(UUID wordFinalId,UUID templateId) {}
    record Edit(UUID expectedRevisionId,UUID templateId,ResumeResults.Document body,Map<String,Object> layout,Header header) {}
    record Confirm(UUID expectedRevisionId,UUID previewId) {}

    private <T> T get(Class<T> type,UUID id) {
        var row=id==null?null:em.find(type,id);
        if (row==null) throw ApiError.missing();
        return row;
    }

    private String state(UUID task,UUID asset) {
        return asset!=null?"ready":get(ResumeTask.class,task).state;
    }

    private Version view(Final f) {
        return new Version(f.id,f.languageId,f.language,f.format,f.versionNo,state(f.renderTaskId,f.assetId),
            f.assetId==null?null:files.info(f.assetId),f.confirmedAt,f.resumeId,f.resumeTitle,f.renderTaskId);
    }

    Version version(UUID id) { return view(get(Final.class,id)); }
    private Version replay(String ref) { return version(json.readValue(ref,UUID.class)); }
    Sheet sheet(UUID id) { return pdfs.view(pdfs.get(id,false)); }
    private Sheet restore(String ref) { return sheet(json.readValue(ref,UUID.class)); }

    Window<TemplateView> templates(String language,String format,UUID cursor,int limit) {
        var q=em.createQuery("from DocumentTemplate where 1=1"+
            (language==null?"":" and language=:lang")+(format==null?"":" and format=:format")+
            (cursor==null?"":" and id>:cursor")+" order by id",Template.class);
        if (language!=null) q.setParameter("lang",language);
        if (format!=null) q.setParameter("format",format);
        if (cursor!=null) q.setParameter("cursor",cursor);
        return Window.read(q,limit,t -> t.id,Template::view);
    }

    Window<Version> list(UUID branch,String format,String language,UUID job,UUID cursor,int limit) {
        if (branch!=null) revisions.branch(branch,false);
        var q=em.createQuery("select f from DocumentFinal f join Resume r on r.id=f.resumeId where "+
            (branch==null?"f.assetId is not null":"f.languageId=:branch")+
            (format==null?"":" and f.format=:format")+(language==null?"":" and f.language=:lang")+
            (job==null?"":" and r.jobId=:job")+
            (cursor==null?"":" and (f.confirmedAt<:at or (f.confirmedAt=:at and f.id<:cursor))")+
            " order by f.confirmedAt desc,f.id desc",Final.class);
        if (cursor!=null) q.setParameter("at",get(Final.class,cursor).confirmedAt).setParameter("cursor",cursor);
        if (branch!=null) q.setParameter("branch",branch);
        if (format!=null) q.setParameter("format",format);
        if (language!=null) q.setParameter("lang",language);
        if (job!=null) q.setParameter("job",job);
        return Window.read(q,limit,f -> f.id,this::view);
    }

    private Final allocate(Resume.Language branch,String format,UUID revision,UUID template) {
        var resume=org.hibernate.Hibernate.unproxy(branch.resume,Resume.class);
        var f=new Final();
        f.languageId=branch.id;
        f.language=branch.language;
        f.resumeId=resume.id;
        f.resumeTitle=resume.title;
        f.format=format;
        f.templateId=template;
        f.revisionId=revision;
        f.versionNo=em.createQuery("select coalesce(max(versionNo),0) from DocumentFinal where languageId=:id and format=:fmt",
            Integer.class).setParameter("id",branch.id).setParameter("fmt",format).getSingleResult()+1;
        return f;
    }

    @Transactional
    Version word(UUID key,UUID id,Word input) {
        return commands.execute("confirmWord",key,List.of(id,input),201,() -> {
            var branch=revisions.branch(id,true);
            if (!branch.currentRevisionId.equals(input.expectedRevisionId)) throw RevisionService.conflict();
            pdfs.template(input.templateId,branch.language,"docx");
            var f=allocate(branch,"docx",branch.currentRevisionId,input.templateId);
            var resume=org.hibernate.Hibernate.unproxy(branch.resume,Resume.class);
            em.lock(resume,LockModeType.PESSIMISTIC_WRITE);
            f.personalFields=materials.personal(resume.displayOptions,resume.photoId);
            f.photoAssetId=f.personalFields.photoAssetId();
            f.renderTaskId=renders.queue(f,null);
            em.persist(f);
            return view(f);
        },Version::id,this::replay);
    }

    @Transactional
    Sheet create(UUID key,Create input) {
        return commands.execute("createPdfDraft",key,input,201,() -> {
            var source=get(Final.class,input.wordFinalId);
            if (!"docx".equals(source.format) || source.assetId==null) throw ApiError.invalid("请选择可用的 Word 定稿");
            var pdf=new Pdf();
            pdf.wordFinalId=source.id;
            pdf.currentRevisionId=source.revisionId;
            em.persist(pdf);
            pdfs.save(pdf,get(ResumeResults.Draft.class,source.revisionId),null,input.templateId,null,null);
            return pdfs.view(pdf);
        },Sheet::id,this::restore);
    }

    @Transactional
    Sheet edit(UUID key,UUID id,Edit input) {
        return commands.execute("editPdfDraft",key,List.of(id,input),200,() -> {
            var pdf=pdfs.get(id,true);
            if (!pdf.currentRevisionId.equals(input.expectedRevisionId)) throw RevisionService.conflict();
            pdfs.save(pdf,get(ResumeResults.Draft.class,pdf.currentRevisionId),input.body,input.templateId,input.layout,input.header);
            return pdfs.view(pdf);
        },Sheet::id,this::restore);
    }

    Window<Sheet> drafts(UUID word,UUID cursor,int limit) {
        var q=em.createQuery("from PdfDraft where wordFinalId=:word"+
            (cursor==null?"":" and (createdAt<:at or (createdAt=:at and id<:cursor))")+
            " order by createdAt desc,id desc",Pdf.class).setParameter("word",word);
        if (cursor!=null) q.setParameter("at",get(Pdf.class,cursor).createdAt).setParameter("cursor",cursor);
        return Window.read(q,limit,p -> p.id,pdfs::view);
    }

    Window<Proof> previews(UUID id,UUID cursor,int limit) {
        pdfs.get(id,false);
        var q=em.createQuery("from PdfPreview where pdfDraftId=:id"+
            (cursor==null?"":" and (createdAt<:at or (createdAt=:at and id<:cursor))")+
            " order by createdAt desc,id desc",Preview.class).setParameter("id",id);
        if (cursor!=null) q.setParameter("at",get(Preview.class,cursor).createdAt).setParameter("cursor",cursor);
        return Window.read(q,limit,p -> p.id,p -> new Proof(p.id,p.revisionId,state(p.taskId,p.assetId),p.pageCount,
            p.assetId==null?null:files.info(p.assetId),p.issues,p.taskId));
    }

    private Preview checked(Pdf pdf,Confirm input) {
        var p=get(Preview.class,input.previewId);
        if (!pdf.currentRevisionId.equals(input.expectedRevisionId) || !p.pdfDraftId.equals(pdf.id) ||
            !p.revisionId.equals(pdf.currentRevisionId) || p.assetId==null ||
            p.issues.stream().anyMatch(i -> "blocking".equals(i.severity())))
            throw new ApiError.Failure(409,"PREVIEW_STALE","请选择当前修订可交付的预览",Map.of());
        return p;
    }

    Version confirm(UUID key,UUID id,Confirm input) {
        var asset=tx.execute(s -> checked(pdfs.get(id,false),input).assetId);
        files.verified(asset);
        return tx.execute(s -> commands.execute("confirmPdf",key,List.of(id,input),201,() -> {
            var pdf=pdfs.get(id,true);
            var p=checked(pdf,input);
            var existing=em.createQuery("from DocumentFinal where previewId=:id",Final.class)
                .setParameter("id",p.id).getSingleResultOrNull();
            if (existing!=null) return view(existing);
            var source=get(Final.class,pdf.wordFinalId);
            var revision=get(ResumeResults.Draft.class,p.revisionId);
            var f=allocate(revisions.branch(source.languageId,true),"pdf",revision.id,revision.templateId);
            f.personalFields=revision.pdfHeader.render(source.personalFields,em);
            f.photoAssetId=f.personalFields.photoAssetId();
            f.previewId=p.id;
            f.assetId=p.assetId;
            em.persist(f);
            return view(f);
        },Version::id,this::replay));
    }

    byte[] zip(List<UUID> ids) throws IOException {
        if (ids==null || ids.size()!=2) throw ApiError.invalid("请选择两份定稿");
        var a=get(Final.class,ids.getFirst());
        var b=get(Final.class,ids.getLast());
        if (!a.resumeId.equals(b.resumeId) || a.language.equals(b.language) || !a.format.equals(b.format)
                || a.assetId==null || b.assetId==null) throw ApiError.invalid("请选择同一简历、同一格式的中英文定稿");
        var out=new ByteArrayOutputStream();
        try (var zip=new ZipOutputStream(out)) {
            for (var f:List.of(a,b)) {
                zip.putNextEntry(new ZipEntry("Resume-"+f.language+"-v"+f.versionNo+"."+f.format));
                zip.write(files.verified(f.assetId));
                zip.closeEntry();
            }
        }
        return out.toByteArray();
    }
}
