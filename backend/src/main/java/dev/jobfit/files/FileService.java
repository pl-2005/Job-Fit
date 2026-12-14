package dev.jobfit.files;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.command.CommandLog;
import jakarta.persistence.*;
import java.io.*;
import java.security.*;
import java.time.Instant;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

/** 协调文件元数据、对象存储写入和过期清理。 */
@Service
public class FileService {
    public record Info(UUID id, String name, String mimeType, long byteSize, String sha256,
                       String state, String purpose, Instant expiresAt) {}
    private final ObjectStore store;
    private final EntityManager em;
    private final CommandLog commands;
    private final TransactionTemplate tx;
    private final ObjectMapper json;

    FileService(ObjectStore store, EntityManager em, CommandLog commands, TransactionTemplate tx, ObjectMapper json) {
        this.store = store;
        this.em = em;
        this.commands = commands;
        this.tx = tx;
        this.json = json;
    }

    /** 以用途和内容摘要识别幂等上传，允许重试上次写入失败的对象。 */
    public Info upload(UUID key, String purpose, MultipartFile file) throws IOException {
        var asset = new Asset();
        asset.name = Objects.toString(file.getOriginalFilename(), "");
        asset.mimeType = UploadPolicy.inspect(file, purpose, asset.name);
        asset.purpose = purpose;
        asset.byteSize = file.getSize();
        try (var in = new DigestInputStream(file.getInputStream(), MessageDigest.getInstance("SHA-256"))) {
            in.transferTo(OutputStream.nullOutputStream());
            asset.sha256 = HexFormat.of().formatHex(in.getMessageDigest().digest());
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }

        var reserved = tx.execute(status -> commands.execute("uploadFile", key, List.of(purpose,asset.sha256),
            201, () -> { em.persist(asset); return asset; }, a -> a.id,
            ref -> em.find(Asset.class, json.readValue(ref, UUID.class), LockModeType.PESSIMISTIC_WRITE)));
        if (!reserved.id.equals(asset.id)) {
            if ("ready".equals(reserved.state)) return info(reserved.id);
            if (!"failed".equals(reserved.state)) throw new ApiError.Failure(409, "FILE_IN_PROGRESS",
                "文件已过期或正在上传，请刷新后重试", Map.of());
            tx.executeWithoutResult(s -> {
                var retry = em.find(Asset.class, reserved.id, LockModeType.PESSIMISTIC_WRITE);
                if (!retry.state.equals("failed")) throw ApiError.invalid("请勿重复上传");
                retry.state = "staging";
            });
        }
        try (var input = file.getInputStream()) {
            store.put(reserved, input);
        } catch (IOException | RuntimeException error) {
            tx.executeWithoutResult(s -> em.find(Asset.class, reserved.id).state = "failed");
            throw error;
        }
        return tx.execute(s -> {
            var saved = em.find(Asset.class, reserved.id, LockModeType.PESSIMISTIC_WRITE);
            saved.state = "ready";
            return saved.info();
        });
    }

    private Asset ready(UUID id, boolean lock) {
        if (id == null) throw ApiError.invalid("缺少文件标识");
        var a = lock ? em.find(Asset.class, id, LockModeType.PESSIMISTIC_WRITE) : em.find(Asset.class, id);
        if (a == null || !"ready".equals(a.state) || a.expiresAt != null && !a.expiresAt.isAfter(Instant.now()))
            throw ApiError.missing();
        return a;
    }

    public Info info(UUID id) { return ready(id,false).info(); }

    public static String digest(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    public byte[] verified(UUID id) {
        var a = ready(id,false);
        try (var in=store.get(a.storageKey)) {
            var bytes=in.readAllBytes();
            if (a.byteSize==bytes.length && digest(bytes).equals(a.sha256)) return bytes;
        } catch (IOException e) {
            throw new ApiError.Failure(503,"FILE_UNREADABLE","无法读取存储文件",Map.of());
        }
        throw new ApiError.Failure(409,"FILE_CHANGED","文件完整性校验失败，请重新生成",Map.of());
    }

    /** 渲染产物先暂存并回读校验，业务发布时再绑定。未发布资产沿用过期清理。 */
    public UUID generated(String name,String mime,byte[] bytes) {
        var a = new Asset();
        a.name=name;
        a.mimeType=mime;
        a.purpose="generated";
        a.byteSize=bytes.length;
        a.sha256=digest(bytes);
        tx.executeWithoutResult(s -> em.persist(a));
        store.put(a,new ByteArrayInputStream(bytes));
        try (var in=store.get(a.storageKey)) {
            if (!digest(in.readAllBytes()).equals(a.sha256)) throw new IOException();
        } catch (IOException e) { throw new IllegalStateException("文件回读校验失败",e); }
        tx.executeWithoutResult(s -> em.find(Asset.class,a.id).state="ready");
        return a.id;
    }

    /** 锁定尚未绑定且用途匹配的文件，清除过期时间以供业务记录长期引用。 */
    public Info bind(UUID id, String purpose) {
        var a = ready(id,true);
        if (!purpose.equals(a.purpose) || a.expiresAt == null) throw ApiError.invalid("用途不符或文件已绑定");
        a.expiresAt = null;
        return a.info();
    }

    public InputStream open(UUID id) {
        return store.get(ready(id,false).storageKey);
    }

    public InputStream range(UUID id,long start,long size) {
        return store.range(ready(id,false).storageKey,start,size);
    }

    public void release(UUID id) {
        ready(id,true).expiresAt = Instant.now();
    }

    /** 先标记过期文件为待删除，再清理对象。对象存储删除失败时留待下轮重试。 */
    @Scheduled(fixedDelay = 3600000, initialDelay = 60000)
    void cleanup() {
        var ids = em.createQuery("select a.id from Asset a where a.expiresAt < :now", UUID.class)
            .setParameter("now",Instant.now()).setMaxResults(100).getResultList();
        for (UUID id : ids) {
            var key = tx.execute(s -> {
                var a = em.find(Asset.class,id,LockModeType.PESSIMISTIC_WRITE);
                if (a.expiresAt == null || a.expiresAt.isAfter(Instant.now())) return null;
                if (!em.createNativeQuery("select 1 from file_job where not released and (source_id=?1 or target_id=?1)")
                        .setParameter(1,id).getResultList().isEmpty()) return null;
                a.state = "pending_delete";
                return a.storageKey;
            });
            if (key == null) continue;
            try { store.remove(key); } catch (ApiError.Failure e) { continue; }
            tx.executeWithoutResult(s -> {
                var a = em.find(Asset.class,id);
                a.state = "deleted";
                a.expiresAt = null;
            });
        }
    }
}
