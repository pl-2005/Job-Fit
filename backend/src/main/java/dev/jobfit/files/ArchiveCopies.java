package dev.jobfit.files;

import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.io.*;
import java.security.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** 登记时固定目标键。重启或丢失复制应答时，先读回同一目标。 */
@Service
public class ArchiveCopies {
    private final EntityManager em;
    private final ObjectStore store;
    private final TransactionTemplate tx;

    ArchiveCopies(EntityManager em,ObjectStore store,TransactionTemplate tx) {
        this.em=em;
        this.store=store;
        this.tx=tx;
    }

    @Entity(name="FileJob")
    @Table(name="file_job")
    static class Copy {
        @Id UUID id=UUID.randomUUID();
        UUID taskId,sourceId,targetId;
        boolean verified,released;
    }

    public UUID reserve(UUID task,UUID source,String purpose) {
        var a=em.find(Asset.class,source,LockModeType.PESSIMISTIC_WRITE);
        if (a==null || !"ready".equals(a.state) || !purpose.equals(a.purpose) ||
            a.expiresAt!=null && !a.expiresAt.isAfter(java.time.Instant.now()))
            throw ApiError.invalid("文件用途不匹配或已失效");
        var target=new Asset();
        target.name=a.name;
        target.mimeType=a.mimeType;
        target.sha256=a.sha256;
        target.byteSize=a.byteSize;
        target.purpose="generated";
        em.persist(target);
        var copy=new Copy();
        copy.taskId=task;
        copy.sourceId=source;
        copy.targetId=target.id;
        em.persist(copy);
        return target.id;
    }

    private boolean valid(Asset target) {
        try (var in=new DigestInputStream(store.get(target.storageKey),MessageDigest.getInstance("SHA-256"))) {
            return in.transferTo(OutputStream.nullOutputStream())==target.byteSize &&
                HexFormat.of().formatHex(in.getMessageDigest().digest()).equals(target.sha256);
        } catch (IOException | NoSuchAlgorithmException | ApiError.Failure e) { return false; }
    }

    public void execute(UUID task) {
        for (var copy:em.createQuery("from FileJob where taskId=:id and not verified and not released",Copy.class)
                .setParameter("id",task).getResultList()) {
            var target=em.find(Asset.class,copy.targetId);
            if (!valid(target)) {
                store.copy(em.find(Asset.class,copy.sourceId).storageKey,target.storageKey);
                if (!valid(target)) throw new IllegalStateException("归档校验失败");
            }
            tx.executeWithoutResult(s -> em.find(Copy.class,copy.id).verified=true);
        }
    }

    public void finish(UUID task,boolean publish) {
        for (var copy:em.createQuery("from FileJob where taskId=:id and not released",Copy.class)
                .setParameter("id",task).getResultList()) {
            if (publish && !copy.verified) throw ApiError.invalid("文件尚未归档");
            var target=em.find(Asset.class,copy.targetId,LockModeType.PESSIMISTIC_WRITE);
            if (publish) target.state="ready";
            target.expiresAt=publish?null:java.time.Instant.now();
            copy.released=true;
        }
    }
}
