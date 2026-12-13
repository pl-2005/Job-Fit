package dev.jobfit.profile;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 以稳定的条目 ID 组织追加式修订，并记录当前修订和归档状态。 */
@Entity
class ProfileItem {
    @Id UUID id;
    UUID profileId;
    String kind;
    UUID currentRevisionId;
    Instant archivedAt;

    protected ProfileItem() {}

    ProfileItem(UUID profileId, String kind) {
        id = UUID.randomUUID();
        this.profileId = profileId;
        this.kind = kind;
    }

    record Snapshot(UUID id, String kind, UUID revisionId, int revisionNo,
                    int schemaVersion, Map<String, Object> data) {}

    @Entity(name = "ProfileItemRevision")
    @Table(name = "profile_item_revision")
    static class Revision {
        @Id UUID id;
        UUID itemId;
        int revisionNo;
        int schemaVersion;
        @JdbcTypeCode(SqlTypes.JSON) Map<String, Object> data;
        String searchText;
        String sourceKind;

        Snapshot snapshot(String kind) {
            return new Snapshot(itemId, kind, id, revisionNo, schemaVersion, data);
        }
    }

    Revision append(Map<String, Object> data, int number) {
        Revision revision = new Revision();
        currentRevisionId = revision.id = UUID.randomUUID();
        revision.itemId = id;
        revision.revisionNo = number;
        revision.schemaVersion = 1;
        revision.data = data;
        revision.searchText = ProfileFields.searchText(data);
        revision.sourceKind = "manual";
        return revision;
    }
}
