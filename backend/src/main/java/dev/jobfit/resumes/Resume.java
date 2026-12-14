package dev.jobfit.resumes;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.BatchSize;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
class Resume {
    @Id UUID id = UUID.randomUUID();
    UUID jobId;
    UUID currentAnalysisId;
    String title;
    UUID photoId;
    @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> displayOptions;
    Instant updatedAt;
    int version;

    @ElementCollection
    @CollectionTable(name="resume_item_selection",joinColumns=@JoinColumn(name="resume_id"))
    @Column(name="item_id")
    @OrderColumn(name="position")
    @BatchSize(size=100)
    List<UUID> itemIds = new ArrayList<>();

    @OneToMany(mappedBy="resume", cascade=CascadeType.ALL)
    @OrderBy("language DESC")
    @BatchSize(size=100)
    List<Language> languages = new ArrayList<>();

    @Entity(name="ResumeLanguage")
    @Table(name="resume_language")
    static class Language {
        @Id UUID id = UUID.randomUUID();
        @ManyToOne(fetch=FetchType.LAZY) Resume resume;
        String language;
        UUID currentRevisionId;
        @org.hibernate.annotations.Formula("(select count(*) from changed_draft_fact c where c.draft_revision_id=current_revision_id)")
        long changedFacts;
        @org.hibernate.annotations.Formula("(select cast(d.revision_no as integer) from draft_revision d where d.id=current_revision_id)")
        Integer revisionNo;
        @org.hibernate.annotations.Formula("""
            (select concat(cast(u.task_id as varchar),':',cast(u.id as varchar),':',u.state)
             from resume_unit u join resume_task t on t.id=u.task_id
             where u.language_id=id and t.purpose='resume_generate' order by t.updated_at desc limit 1)
            """)
        String latest;

        Branch view() {
            var parts = latest == null ? null : latest.split(":");
            return new Branch(id,language,currentRevisionId,revisionNo,changedFacts>0,parts == null ? null :
                Map.of("taskId",parts[0],"unitId",parts[1],"state",parts[2]));
        }
    }

    void addLanguage(String code) {
        var branch = new Language();
        branch.resume = this;
        branch.language = code;
        languages.add(branch);
    }

    record Branch(UUID id, String language, UUID revisionId, Integer revisionNo, boolean sourceChanged,
                  Map<String,Object> latestTaskUnit) {}
    record View(UUID id, int version, UUID jobId, String title, UUID photoId, List<UUID> itemIds,
                Map<String,Object> displayOptions, UUID analysisId, List<Branch> branches, Instant updatedAt) {}

    View view() {
        var branches = languages.stream().map(Language::view).toList();
        return new View(id,version,jobId,title,photoId,List.copyOf(itemIds),displayOptions,currentAnalysisId,branches,updatedAt);
    }
}
