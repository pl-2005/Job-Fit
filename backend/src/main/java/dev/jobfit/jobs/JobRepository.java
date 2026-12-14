package dev.jobfit.jobs;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.api.Window;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
class JobRepository {
    private final EntityManager em;

    JobRepository(EntityManager em) { this.em = em; }

    <T> T get(Class<T> type, UUID id, boolean lock) {
        T row = em.find(type, id, lock ? LockModeType.PESSIMISTIC_WRITE : LockModeType.NONE);
        if (row == null) throw ApiError.missing();
        return row;
    }

    Window<Company.View> companies(String query, UUID cursor, int limit) {
        if (query != null && (query.isBlank() || query.length() > 160)) throw ApiError.invalid("公司查询条件无效");
        var rows = em.createQuery("from Company where locate(lower(:q), lower(name)) > 0" +
            (cursor == null ? "" : " and id > :cursor") + " order by id", Company.class)
            .setParameter("q", query == null ? "" : query.strip());
        if (cursor != null) rows.setParameter("cursor", cursor);
        return Window.read(rows, limit, c -> c.id, Company::view);
    }

    // 等待并发子项写入释放父行锁后，使用新语句快照重新统计。
    <T> T forDeletion(Class<T> type,UUID id) {
        var row=get(type,id,true);
        em.refresh(row);
        return row;
    }

    void delete(Company company) { em.remove(company); }

    void delete(Job job) {
        job.currentJdRevisionId=null;
        em.flush();
        em.createQuery("delete from JobJdRevision where jobId=:job").setParameter("job",job.id).executeUpdate();
        em.remove(job);
    }

    void save(Company company) {
        if (!em.contains(company)) em.persist(company);
        em.flush();
    }

    Window<Job.View> jobs(UUID companyId, String status, UUID cursor, int limit) {
        var rows = em.createQuery("""
            select j, r.body from Job j left join JobJdRevision r on r.id=j.currentJdRevisionId where 1=1
            """ + (companyId == null ? "" : " and j.companyId=:company") +
            (status == null ? "" : " and j.status=:status") +
            (cursor == null ? "" : " and (j.updatedAt<:time or (j.updatedAt=:time and j.id>:cursor))") +
            " order by j.updatedAt desc, j.id", Object[].class);
        if (companyId != null) rows.setParameter("company",companyId);
        if (status != null) rows.setParameter("status",Job.status(status));
        if (cursor != null) rows.setParameter("time",get(Job.class,cursor,false).updatedAt).setParameter("cursor",cursor);
        return Window.read(rows,limit,row -> ((Job)row[0]).id,row -> ((Job)row[0]).view((String)row[1]));
    }

    String jd(Job job) {
        return job.currentJdRevisionId == null ? null : get(Job.Revision.class,job.currentJdRevisionId,false).body;
    }

    // 职位写锁串行化修订号分配。清空 JD 只解除当前指针，历史版本仍可追溯。
    void save(Job job, String body) {
        if (!em.contains(job)) em.persist(job);
        if (Objects.equals(body, jd(job))) return;
        if (body == null) {
            job.currentJdRevisionId = null;
            return;
        }
        var revision = new Job.Revision();
        revision.jobId = job.id;
        revision.body = body;
        revision.revisionNo = em.createQuery(
            "select coalesce(max(revisionNo),0)+1 from JobJdRevision where jobId=:job",Integer.class)
            .setParameter("job",job.id).getSingleResult();
        em.persist(revision);
        job.currentJdRevisionId = revision.id;
    }
}
