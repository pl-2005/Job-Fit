package dev.jobfit.jobs;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.api.Changes;
import jakarta.persistence.*;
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
    @org.hibernate.annotations.Formula("(select a.applied_on from application a where a.job_id=id order by a.applied_on desc,a.id limit 1)")
    LocalDate lastAppliedOn;
    @org.hibernate.annotations.Formula("(select a.channel from application a where a.job_id=id order by a.applied_on desc,a.id limit 1)")
    String lastChannel;

    @org.hibernate.annotations.Formula("(select count(*) from resume r where r.job_id=id)")
    long resumeCount;
    @org.hibernate.annotations.Formula("(select count(*) from application a where a.job_id=id)")
    long applicationCount;
    @org.hibernate.annotations.Formula("(select count(*) from interview_round r where r.job_id=id and r.position is not null)")
    long roundCount;
    @org.hibernate.annotations.Formula("""
        (select count(*) from application_task t where t.job_id=id and t.purpose='application_archive'
         and (t.state in ('queued','running') or exists
            (select 1 from file_job f where f.task_id=t.id and not f.released)))
        """)
    long archiveCount;

    record Dependencies(long resumes,long applications,long rounds,long archives) {
        boolean empty() { return resumes+applications+rounds+archives==0; }
    }

    Dependencies dependencies() {
        return new Dependencies(resumeCount,applicationCount,roundCount,archiveCount);
    }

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
                String notes, String jd, String status, UUID jdRevisionId, LocalDate lastAppliedOn, String lastChannel,
                Dependencies dependencies) {}

    View view(String jd) {
        return new View(id, version, companyId, title, location, url, notes, jd, status, currentJdRevisionId, lastAppliedOn, lastChannel, dependencies());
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
        url = input.httpUrl("url", url, "岗位链接");
        status = status(input.required("status", status));
        updatedAt = Instant.now();
        version++;
    }
}
