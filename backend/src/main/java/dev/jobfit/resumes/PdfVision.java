package dev.jobfit.resumes;

import dev.jobfit.documents.DocumentRenderer;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.EntityManager;
import java.io.IOException;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class PdfVision {
    private final EntityManager em;
    private final DocumentRenderer renderer;
    private final ObjectMapper json;

    PdfVision(EntityManager em,DocumentRenderer renderer,ObjectMapper json) {
        this.em=em;
        this.renderer=renderer;
        this.json=json;
    }

    DocumentRenderer.Inspection run(ResumeTask task,String name,Map<String,Object> args) {
        var input=task.chatInput;
        if (!"pdf_adjust".equals(task.purpose) || !Boolean.TRUE.equals(task.route.get("pdfVision")) ||
            input.pdfDraftId()==null || !input.sectionIds().isEmpty() ||
            input.materials().stream().noneMatch(m -> "draft".equals(m.kind()) &&
                m.id().equals(input.baseRevisionId()) && json.readTree(m.previewText()).path("visualCheck").asBoolean(false)))
            throw ApiError.invalid("本轮未授权发送 PDF 页图");
        boolean candidate="render_preview".equals(name);
        var keys=candidate?Set.of("page","layout","patches","headerAfter","templateAfter"):Set.of("page");
        if (args==null || !keys.containsAll(args.keySet()) || !(args.get("page") instanceof Integer page) ||
            page<1 || page>100) throw ApiError.invalid("PDF 预览参数无效");
        var pdf=em.find(Documents.Pdf.class,input.pdfDraftId());
        if (pdf==null || !input.baseRevisionId().equals(pdf.currentRevisionId)) throw RevisionService.conflict();
        var draft=em.find(ResumeResults.Draft.class,input.baseRevisionId());
        if (!pdf.id.equals(draft.pdfDraftId)) throw RevisionService.conflict();
        var body=draft.body;
        var layout=draft.layout;
        if (candidate) {
            if (!(args.get("layout") instanceof Map<?,?> values) || !values.keySet().containsAll(Set.of("font","gap","margin")) ||
                !(args.get("patches") instanceof List<?> changes) || changes.size()>100)
                throw ApiError.invalid("排版候选无效");
            layout=PdfRevisions.layout(json.convertValue(values,new tools.jackson.core.type.TypeReference<Map<String,Object>>() {}));
            if (!changes.isEmpty())
                body=RevisionService.apply(body,Arrays.asList(json.convertValue(changes,Chat.Patch[].class)));
        }
        var header=args.containsKey("headerAfter")?json.convertValue(args.get("headerAfter"),Documents.Header.class):draft.pdfHeader;
        var template=args.containsKey("templateAfter")?UUID.fromString((String)args.get("templateAfter")):draft.templateId;
        return inspect(pdf,draft,body,layout,header,template,page);
    }

    record Comparison(DocumentRenderer.Inspection before,DocumentRenderer.Inspection after) {}

    Comparison compare(Chat.Turn turn,UUID pdfId,int page) {
        if (pdfId==null || page<1 || page>100) throw ApiError.invalid("请选择有效的 PDF 页码");
        var pdf=em.find(Documents.Pdf.class,pdfId);
        if (pdf==null || !"pending".equals(turn.decision) || !turn.baseRevisionId.equals(pdf.currentRevisionId))
            throw RevisionService.conflict();
        var draft=em.find(ResumeResults.Draft.class,pdf.currentRevisionId);
        var body=turn.patches.isEmpty()?draft.body:RevisionService.apply(draft.body,turn.patches);
        var layout=turn.layoutChange==null?draft.layout:turn.layoutChange.after();
        var change=turn.layoutChange;
        var header=change==null || change.headerAfter()==null?draft.pdfHeader:change.headerAfter();
        var template=change==null || change.templateAfter()==null?draft.templateId:change.templateAfter();
        return new Comparison(inspect(pdf,draft,draft.body,draft.layout,draft.pdfHeader,draft.templateId,page),
            inspect(pdf,draft,body,layout,header,template,page));
    }

    private DocumentRenderer.Inspection inspect(Documents.Pdf pdf,ResumeResults.Draft draft,
            ResumeResults.Document body,Map<String,Integer> layout,Documents.Header header,UUID templateId,int page) {
        var source=em.find(Documents.Final.class,pdf.wordFinalId);
        var template=em.find(Documents.Template.class,templateId);
        if (template==null || !"pdf".equals(template.format) || !source.language.equals(template.language) || header==null)
            throw ApiError.invalid("PDF 模板或顶栏无效");
        var parts=body.sections().stream().map(p -> new DocumentRenderer.Part(p.title(),p.text())).toList();
        var preview=new DocumentRenderer.Source(template.templateKey,source.language,template.format,template.resourceKey,
            template.sha256,header.checked(source.personalFields).checkSelection(draft.pdfHeader,em).render(source.personalFields,em),parts,layout,!draft.gaps.isEmpty(),"preview.pdf");
        try {
            return renderer.inspect(preview,page);
        } catch (IOException | com.microsoft.playwright.PlaywrightException error) {
            throw ApiError.invalid("临时排版渲染失败，请检查模板、图片及内容");
        }
    }
}
