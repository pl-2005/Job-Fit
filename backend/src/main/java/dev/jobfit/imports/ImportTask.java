package dev.jobfit.imports;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
class ImportTask {
    @Id UUID id = UUID.randomUUID();
    UUID batchId;
    int batchVersion;
    String purpose;
    String state = "awaiting_confirmation";
    int version = 1;
    UUID confirmationId = UUID.randomUUID();
    @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> route;
    @JdbcTypeCode(java.sql.Types.CHAR) @Column(length=64) String inputHash;
    @JdbcTypeCode(SqlTypes.JSON) List<String> unitIds;
    String errorCode;
    Instant updatedAt = Instant.now();

    void transition(String value) {
        version++;
        updatedAt = Instant.now();
        state = value;
    }
}
