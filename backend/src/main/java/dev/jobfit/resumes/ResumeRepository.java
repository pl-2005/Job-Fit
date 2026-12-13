package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.api.Window;
import jakarta.persistence.*;
import java.util.UUID;
import org.springframework.stereotype.Repository;

@Repository
class ResumeRepository {
    private final EntityManager em;

    ResumeRepository(EntityManager em) { this.em = em; }

    Resume get(UUID id, boolean lock) {
        var resume = em.find(Resume.class,id,lock ? LockModeType.PESSIMISTIC_WRITE : LockModeType.NONE);
        if (resume == null) throw ApiError.missing();
        return resume;
    }

    Window<Resume.View> list(UUID jobId, UUID cursor, int limit) {
        var query = em.createQuery("from Resume where 1=1" +
            (jobId == null ? "" : " and jobId=:job") +
            (cursor == null ? "" : " and (updatedAt<:time or (updatedAt=:time and id>:cursor))") +
            " order by updatedAt desc, id", Resume.class);
        if (jobId != null) query.setParameter("job",jobId);
        if (cursor != null) query.setParameter("time",get(cursor,false).updatedAt).setParameter("cursor",cursor);
        return Window.read(query,limit,row -> row.id,Resume::view);
    }

    void create(Resume resume) { em.persist(resume); }

    void delete(Resume resume) { em.remove(resume); }
}
