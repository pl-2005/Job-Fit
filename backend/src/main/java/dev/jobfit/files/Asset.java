package dev.jobfit.files;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

/** 记录对象存储文件的元数据、用途和生命周期状态。 */
@Entity
@Table(name = "file_asset")
class Asset {
    @Id UUID id = UUID.randomUUID();
    String storageKey = "private/" + id;
    String name;
    String mimeType;
    long byteSize;
    @org.hibernate.annotations.JdbcTypeCode(java.sql.Types.CHAR)
    @Column(length=64) String sha256;
    String state = "staging";
    String purpose;
    Instant expiresAt = Instant.now().plusSeconds(86400);

    FileService.Info info() {
        return new FileService.Info(id, name, mimeType, byteSize, sha256, state, purpose, expiresAt);
    }
}
