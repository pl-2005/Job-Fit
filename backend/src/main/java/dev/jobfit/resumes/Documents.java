package dev.jobfit.resumes;

import dev.jobfit.documents.DocumentRenderer.Issue;
import dev.jobfit.files.FileService;
import dev.jobfit.profile.ResumeMaterials.Personal;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

final class Documents {
    @Entity(name="DocumentTemplate") @Table(name="document_template")
    static class Template {
        @Id UUID id;
        String templateKey,format,language,resourceKey,sha256;
        int versionNo;
        TemplateView view() { return new TemplateView(id,templateKey,language,versionNo,format); }
    }
    record TemplateView(UUID id,String key,String language,int versionNo,String format) {}

    @Entity(name="DocumentFinal") @Table(name="document_final")
    static class Final {
        @Id UUID id=UUID.randomUUID();
        UUID languageId,revisionId,templateId,resumeId,photoAssetId,assetId,renderTaskId,previewId;
        int versionNo;
        String format,language,resumeTitle;
        Instant confirmedAt=Instant.now();
        @JdbcTypeCode(SqlTypes.JSON) Personal personalFields;
    }
    record Version(UUID id,UUID languageId,String language,String format,int versionNo,String state,
                   FileService.Info file,Instant confirmedAt,UUID resumeId,String resumeTitle,UUID renderTaskId) {}

    @Entity(name="PdfDraft") @Table(name="pdf_draft")
    static class Pdf {
        @Id UUID id=UUID.randomUUID();
        UUID wordFinalId,currentRevisionId;
        Instant createdAt=Instant.now();
    }
    record Header(String name,List<String> lines,boolean showPhoto) {
        static Header from(Personal p) {
            return new Header(p.name(),p.lines(),p.photoAssetId()!=null);
        }

        Personal render(Personal source) {
            return new Personal(name,lines,showPhoto?source.photoAssetId():null);
        }

        Header checked(Personal source) {
            if (name==null || name.length()>200 || name.contains("\n") || lines==null || lines.size()>50 ||
                lines.stream().anyMatch(line -> line==null || line.length()>2000 || line.contains("\n")) ||
                lines.stream().mapToInt(String::length).sum()>10000 || (showPhoto && source.photoAssetId()==null))
                throw dev.jobfit.shared.api.ApiError.invalid("请检查 PDF 顶栏文字、行数或照片来源");
            return this;
        }
    }

    record Sheet(UUID id,UUID wordFinalId,UUID revisionId,int revisionNo,UUID templateId,
                 ResumeResults.Document body,Map<String,Integer> layout,Header header,boolean hasPhoto) {}

    @Entity(name="PdfPreview") @Table(name="pdf_preview")
    static class Preview {
        @Id UUID id=UUID.randomUUID();
        UUID revisionId,pdfDraftId,taskId,assetId;
        Integer pageCount;
        @JdbcTypeCode(SqlTypes.JSON) List<Issue> issues=List.of();
        Instant createdAt=Instant.now();
    }
    record Proof(UUID id,UUID revisionId,String state,Integer pageCount,FileService.Info file,
                 List<Issue> issues,UUID taskId) {}
}
