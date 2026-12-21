package dev.jobfit.resumes;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 岗位分析、证据和初稿的持久化模型。 */
final class ResumeResults {
    @Entity(name="JobAnalysis") @Table(name="job_analysis")
    static class Analysis {
        @Id UUID id = UUID.randomUUID();
        UUID resumeId;
        UUID jdRevisionId;
        int analysisNo;
        String languageHint;
        int evidenceVersion;
        @JdbcTypeCode(SqlTypes.JSON) List<String> scope;
        Instant createdAt = Instant.now();
        @OneToMany(mappedBy="analysis",cascade=CascadeType.ALL) @OrderBy("position")
        List<Requirement> requirements = new ArrayList<>();
    }

    @Entity(name="JobRequirement") @Table(name="job_requirement")
    static class Requirement {
        @Id UUID id = UUID.randomUUID();
        @ManyToOne Analysis analysis;
        int position;
        String category;
        String quote;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Integer> locator;
        boolean needsReview;
        String gap;
        @ElementCollection
        @CollectionTable(name="requirement_evidence",joinColumns=@JoinColumn(name="requirement_id"))
        @MapKeyColumn(name="fact_revision_id")
        @org.hibernate.annotations.BatchSize(size=100)
        Map<UUID,Evidence> evidence = new LinkedHashMap<>();
    }

    @Embeddable
    static class Evidence {
        @JdbcTypeCode(SqlTypes.JSON) List<String> fieldPaths;
        String explanation;
    }

    record Section(UUID id,String title,String text) {}
    record Document(List<Section> sections) {}
    record Gap(UUID sectionId,UUID requirementId,String reason) {}
    record Reference(UUID sectionId,UUID factRevisionId,List<String> fieldPaths) {}

    @Entity(name="DraftRevision") @Table(name="draft_revision")
    static class Draft {
        @Id UUID id = UUID.randomUUID();
        UUID languageId;
        int revisionNo = 1;
        String origin = "initial";
        UUID pdfDraftId,templateId;
        @JdbcTypeCode(SqlTypes.JSON) Documents.Header pdfHeader;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Integer> layout;
        @JdbcTypeCode(SqlTypes.JSON) Document body;
        @JdbcTypeCode(SqlTypes.JSON) List<Gap> gaps;
        Instant createdAt = Instant.now();
        @ElementCollection
        @CollectionTable(name="draft_fact_ref",joinColumns=@JoinColumn(name="draft_revision_id"))
        @MapKeyColumn(name="fact_revision_id")
        Map<UUID,References> refs = new LinkedHashMap<>();
    }

    @Embeddable
    static class References {
        @JdbcTypeCode(SqlTypes.JSON) List<Reference> sectionRefs = new ArrayList<>();
    }
}
