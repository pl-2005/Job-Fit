package dev.jobfit.jobs;

import jakarta.persistence.*;
import java.util.UUID;
import org.hibernate.annotations.Formula;

@Entity
class Company {
    @Id UUID id = UUID.randomUUID();
    String name;
    String website;
    String notes;
    int version;
    @Formula("(select count(*) from job j where j.company_id = id)")
    long jobCount;

    record View(UUID id, int version, String name, String website, String notes, long jobCount) {}

    View view() {
        return new View(id, version, name, website, notes, jobCount);
    }
}
