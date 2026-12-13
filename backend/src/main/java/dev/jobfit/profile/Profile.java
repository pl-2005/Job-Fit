package dev.jobfit.profile;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
class Profile {
    @Id UUID id;
    int version;
    UUID avatarPhotoId;
    @JdbcTypeCode(SqlTypes.JSON) Map<String, Object> displayDefaults;

    record Snapshot(UUID id, int version, UUID avatarPhotoId, Map<String, Object> displayDefaults) {}

    Snapshot snapshot() {
        return new Snapshot(id, version, avatarPhotoId, displayDefaults);
    }
}
