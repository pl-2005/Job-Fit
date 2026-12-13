package dev.jobfit.profile;

import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Repository;

/** 提供资料快照、历史修订和写入锁等持久化操作。 */
@Repository
class ProfileRepository {
    private final EntityManager em;

    ProfileRepository(EntityManager em) {
        this.em = em;
    }

    Profile profile(boolean lock) {
        var query = em.createQuery("from Profile", Profile.class);
        if (lock) query.setLockMode(LockModeType.PESSIMISTIC_WRITE);
        return query.getSingleResult();
    }

    ProfileItem active(UUID id, boolean lock) {
        var item = em.find(ProfileItem.class, id, lock ? LockModeType.PESSIMISTIC_WRITE : LockModeType.NONE);
        if (item == null || item.archivedAt != null) throw ApiError.missing();
        return item;
    }

    ProfileItem.Snapshot history(UUID id) {
        var revision = em.find(ProfileItem.Revision.class,id);
        if (revision == null) throw ApiError.missing();
        return revision.snapshot(em.find(ProfileItem.class,revision.itemId).kind);
    }

    ProfileItem.Snapshot revision(UUID id) {
        var revision = em.find(ProfileItem.Revision.class, id);
        return revision.snapshot(active(revision.itemId, false).kind);
    }

    List<ProfileItem.Snapshot> list(String kind, UUID after, int limit) {
        String query = """
            select i.kind, r from ProfileItem i join ProfileItemRevision r on r.id=i.currentRevisionId
            where i.archivedAt is null
            """ + (kind == null ? "" : " and i.kind=:kind")
                + (after == null ? "" : " and i.id>:after") + " order by i.id";
        var rows = em.createQuery(query, Object[].class);
        if (kind != null) rows.setParameter("kind", kind);
        if (after != null) rows.setParameter("after", after);
        return rows.setMaxResults(limit).getResultList().stream()
            .map(row -> ((ProfileItem.Revision) row[1]).snapshot((String) row[0])).toList();
    }

    UUID match(String kind,String field,String value) {
        var ids = em.createNativeQuery("""
            select r.id from profile_item i join profile_item_revision r on r.id=i.current_revision_id
            where i.kind=:kind and i.archived_at is null
            and (:field='' or lower(trim(jsonb_extract_path_text(r.data, :field))) = lower(:value))
            order by i.id limit 1
            """,UUID.class).setParameter("kind",kind).setParameter("field",field).setParameter("value",value)
            .getResultList();
        return ids.isEmpty() ? null : (UUID)ids.getFirst();
    }

    ProfileItem.Snapshot save(ProfileItem item, ProfileItem.Revision revision) {
        if (!em.contains(item)) em.persist(item);
        em.persist(revision);
        return revision.snapshot(item.kind);
    }
}
