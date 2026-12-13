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
        var branches = languages.stream().map(l -> new Branch(l.id,l.language,null,null,false,null)).toList();
        return new View(id,version,jobId,title,photoId,List.copyOf(itemIds),displayOptions,null,branches,updatedAt);
    }
}
