package dev.jobfit.resumes;

import static dev.jobfit.resumes.Documents.*;
import dev.jobfit.documents.DocumentRenderer;
import dev.jobfit.files.FileService;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** 本地渲染复用工作台任务、重试和事件。领取与发布分属短事务。 */
@Component
class DocumentRenders {
    private final EntityManager em;
    private final ResumeTaskStore store;
    private final FileService files;
    private final DocumentRenderer renderer;
    private final TransactionTemplate tx;
    private final AtomicBoolean busy=new AtomicBoolean();

    DocumentRenders(EntityManager em,ResumeTaskStore store,FileService files,DocumentRenderer renderer,TransactionTemplate tx) {
        this.em=em;
        this.store=store;
        this.files=files;
        this.renderer=renderer;
        this.tx=tx;
    }

    UUID queue(Final word,UUID previewId) {
        var task=new ResumeTask();
        task.resumeId=word.resumeId;
        task.purpose=previewId==null?"word_render":"pdf_render";
        task.route=Map.of();
        var unit=task.add(em.find(Resume.Language.class,word.languageId));
        unit.localRender=true;
        unit.inputHash=ResumeScope.hash(previewId==null?word.id:previewId);
        unit.transition("queued");
        store.add(task);
        return task.id;
    }

    private Preview preview(UUID task) {
        return em.createQuery("from PdfPreview where taskId=:task",Preview.class).setParameter("task",task).getSingleResult();
    }

    private Final word(UUID task) {
        return em.createQuery("from DocumentFinal where renderTaskId=:task",Final.class).setParameter("task",task).getSingleResult();
    }

    private DocumentRenderer.Source claim(UUID attempt) {
        var u=store.byAttempt(attempt);
        if (!u.localRender) return null;
        if ("running".equals(u.state)) {
            if (u.startedAt.isBefore(Instant.now().minusSeconds(300))) fail(u);
            return null;
        }
        if (!"queued".equals(u.state)) return null;
        var proof="pdf_render".equals(u.task.purpose)?preview(u.task.id):null;
        var w=proof==null?word(u.task.id):em.find(Final.class,em.find(Pdf.class,proof.pdfDraftId).wordFinalId);
        var draft=em.find(ResumeResults.Draft.class,proof==null?w.revisionId:proof.revisionId);
        var template=em.find(Template.class,proof==null?w.templateId:draft.templateId);
        var parts=draft.body.sections().stream().map(p -> new DocumentRenderer.Part(p.title(),p.text())).toList();
        String name="Resume-"+w.language+"-v"+w.versionNo+(proof==null?"":"-r"+draft.revisionNo)+"."+template.format;
        u.transition("running");
        return new DocumentRenderer.Source(template.templateKey,w.language,template.format,template.resourceKey,
            template.sha256,proof==null?w.personalFields:draft.pdfHeader.render(w.personalFields,em),parts,draft.layout,!draft.gaps.isEmpty(),name);
    }

    private void publish(UUID attempt,DocumentRenderer.Result result) {
        var u=store.byAttempt(attempt);
        if (!"running".equals(u.state)) return;
        files.bind(result.assetId(),"generated");
        if (u.task.purpose.equals("word_render")) {
            var w=word(u.task.id);
            w.assetId=result.assetId();
            u.resultId=w.id;
        } else {
            var p=preview(u.task.id);
            p.assetId=result.assetId();
            p.pageCount=result.pageCount();
            p.issues=result.issues();
            u.resultId=p.id;
        }
        u.transition("completed");
    }

    private void fail(ResumeTask.Unit u) {
        if (!Set.of("queued","running").contains(u.state)) return;
        u.errorCode="RENDER_FAILED";
        u.transition("failed");
    }

    @Scheduled(fixedDelay=750)
    void tick() {
        if (!busy.compareAndSet(false,true)) return;
        Thread.startVirtualThread(() -> {
            try {
                var attempts=em.createQuery("""
                    select u.attemptId from ResumeUnit u where u.localRender=true and u.state in ('queued','running')
                    order by u.task.updatedAt""",UUID.class).setMaxResults(10).getResultList();
                for (var attempt:attempts) {
                    try {
                        var source=tx.execute(s -> claim(attempt));
                        if (source==null) continue;
                        var result=renderer.render(source);
                        tx.executeWithoutResult(s -> publish(attempt,result));
                    } catch (Exception e) {
                        LoggerFactory.getLogger(getClass()).warn("Render {} failed: {} at {}",attempt,
                            e.getClass().getSimpleName(),e.getStackTrace()[0]);
                        tx.executeWithoutResult(s -> {
                            if (store.find("attemptId",attempt)!=null) fail(store.byAttempt(attempt));
                        });
                    }
                }
            } finally { busy.set(false); }
        });
    }
}
