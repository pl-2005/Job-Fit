package dev.jobfit.documents;

import dev.jobfit.files.FileService;
import dev.jobfit.profile.ResumeMaterials.Personal;
import java.io.*;
import java.util.*;
import javax.imageio.ImageIO;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

@Component
public class DocumentRenderer {
    public record Part(String title,String text) {}
    public record Source(String key,String language,String format,String resource,String sha256,
                         Personal personal,List<Part> sections,Map<String,Integer> layout,boolean gaps,String filename) {}
    public record Issue(Integer page,String area,String severity,String message) {}
    public record Result(UUID assetId,Integer pageCount,List<Issue> issues) {}
    private final FileService files;
    public DocumentRenderer(FileService files) { this.files=files; }

    private byte[] image(UUID id) throws IOException {
        if (id==null) return null;
        var image=ImageIO.read(new ByteArrayInputStream(files.verified(id)));
        if (image==null) throw new IOException("照片不可读");
        double scale=Math.min(1,640.0/Math.max(image.getWidth(),image.getHeight()));
        var target=new java.awt.image.BufferedImage(Math.max(1,(int)(image.getWidth()*scale)),
            Math.max(1,(int)(image.getHeight()*scale)),java.awt.image.BufferedImage.TYPE_INT_ARGB);
        var g=target.createGraphics();
        try {
            g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION,java.awt.RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.drawImage(image,0,0,target.getWidth(),target.getHeight(),null);
        } finally { g.dispose(); }
        var out=new ByteArrayOutputStream();
        ImageIO.write(target,"png",out);
        return out.toByteArray();
    }

    public record PageImage(int page,String png) {}
    public record Inspection(int pageCount,Object measurements,List<Issue> issues,List<PageImage> images) {}

    /** Rasterize the same print output as export, without persisting a draft or file asset. */
    public Inspection inspect(Source source,int focus) throws IOException {
        var template=new ClassPathResource("templates/"+source.resource).getContentAsByteArray();
        if (!"pdf".equals(source.format) || !FileService.digest(template).equals(source.sha256))
            throw new IOException("PDF 模板校验失败");
        var issues=new ArrayList<Issue>();
        var result=PdfRenderer.write(source,template,image(source.personal.photoAssetId()),issues);
        var images=new ArrayList<PageImage>();
        var pages=new TreeSet<>(List.of(1,Math.min(focus,result.pages()),result.pages()));
        try (var pdf=org.apache.pdfbox.Loader.loadPDF(result.bytes())) {
            var renderer=new org.apache.pdfbox.rendering.PDFRenderer(pdf);
            for (int page:pages) {
                var out=new ByteArrayOutputStream();
                ImageIO.write(renderer.renderImageWithDPI(page-1,96),"png",out);
                images.add(new PageImage(page,Base64.getEncoder().encodeToString(out.toByteArray())));
            }
        }
        return new Inspection(result.pages(),result.measurements(),issues,images);
    }

    public Result render(Source source) throws Exception {
        var template=new ClassPathResource("templates/"+source.resource).getContentAsByteArray();
        if (!FileService.digest(template).equals(source.sha256)) throw new IOException("模板校验失败");
        var photo=image(source.personal.photoAssetId());
        var issues=new ArrayList<Issue>();
        if (source.sections.stream().allMatch(p -> p.text.isBlank()))
            throw new IOException("正文为空");
        if (source.sections.stream().anyMatch(p -> p.text.isBlank()))
            issues.add(new Issue(null,"段落","warning","存在空白段落，请检查是否需要补充。"));
        if (source.gaps) issues.add(new Issue(null,"正文","warning","来源草稿有待补材料，请核对内容。"));
        if (source.personal.name().isBlank()) issues.add(new Issue(1,"个人信息","warning","当前展示选项未包含有效姓名。"));
        byte[] bytes;
        String mime;
        Integer pages=null;
        if (source.format.equals("docx")) {
            bytes=WordRenderer.write(source,template,photo);
            mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        } else {
            var result=PdfRenderer.write(source,template,photo,issues);
            bytes=result.bytes();
            pages=result.pages();
            mime="application/pdf";
        }
        return new Result(files.generated(source.filename,mime,bytes),pages,issues);
    }
}
