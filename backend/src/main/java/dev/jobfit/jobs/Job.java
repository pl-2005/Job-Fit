package dev.jobfit.jobs;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.api.Changes;
import jakarta.persistence.*;
import java.net.URI;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Entity
class Job {
    @Id UUID id = UUID.randomUUID();
    UUID companyId;
    String title;
    String location;
    String url;
    String notes;
    String status = "not_applied";
    UUID currentJdRevisionId;
    Instant updatedAt;
    int version;

    @Entity(name="JobJdRevision")
    @Table(name="job_jd_revision")
    static class Revision {
        @Id UUID id = UUID.randomUUID();
        UUID jobId;
        int revisionNo;
        String body;
        Instant createdAt = Instant.now();
    }

    record View(UUID id, int version, UUID companyId, String title, String location, String url,
                String notes, String jd, String status, UUID jdRevisionId, LocalDate lastAppliedOn, String lastChannel) {}

    View view(String jd) {
        return new View(id, version, companyId, title, location, url, notes, jd, status, currentJdRevisionId, null, null);
    }

    static String status(String value) {
        if (!Set.of("not_applied","applied","interviewing","offer","rejected","withdrawn").contains(value))
            throw ApiError.invalid("职位进度无效");
        return value;
    }

    void apply(Changes input) {
        title = input.required("title", title);
        location = input.text("location", location, 160);
        notes = input.text("notes", notes, 50000);
        url = input.text("url", url, 2048);
        if (url != null) {
            try {
                URI uri = URI.create(url);
                if (uri.getHost() == null || !("https".equalsIgnoreCase(uri.getScheme()) ||
                        "http".equalsIgnoreCase(uri.getScheme()))) throw new IllegalArgumentException();
            } catch (IllegalArgumentException e) {
                throw ApiError.invalid("请填写完整的 HTTP 或 HTTPS 岗位链接");
            }
        }
        status = status(input.required("status", status));
        updatedAt = Instant.now();
        version++;
    }
}
