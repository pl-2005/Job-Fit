package dev.jobfit.profile;

import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.command.CommandLog;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** 管理照片与上传文件的关联，并在归档时维护资料头像引用。 */
@Service
@Transactional
class PhotoService {
    @Entity(name="ProfilePhoto")
    @Table(name="profile_photo")
    static class Photo {
        @Id UUID id = UUID.randomUUID();
        UUID profileId;
        UUID assetId;
        String label;
        Instant archivedAt;
    }

    record Create(UUID fileId, String label) {}
    record View(UUID id, FileService.Info asset, String label) {}
    record Page(List<View> items, String nextCursor, long total) {}

    private final EntityManager em;
    private final ProfileRepository profiles;
    private final FileService files;
    private final CommandLog commands;
    private final ObjectMapper json;

    PhotoService(EntityManager em, ProfileRepository profiles, FileService files, CommandLog commands, ObjectMapper json) {
        this.em = em;
        this.profiles = profiles;
        this.files = files;
        this.commands = commands;
        this.json = json;
    }

    Photo active(UUID id) {
        var photo = em.find(Photo.class,id);
        if (photo == null || photo.archivedAt != null) throw ApiError.missing();
        return photo;
    }

    View retained(UUID id) {
        return view(em.find(Photo.class,id));
    }

    View get(UUID id) {
        return view(active(id));
    }

    private View view(Photo photo) {
        return new View(photo.id,files.info(photo.assetId),photo.label);
    }

    Page list(UUID cursor, int limit) {
        if (limit < 1 || limit > 100) throw ApiError.invalid("分页大小无效");
        var q = em.createQuery("from ProfilePhoto where archivedAt is null " +
            (cursor == null ? "" : "and id > :after ") + "order by id", Photo.class);
        if (cursor != null) q.setParameter("after",cursor);
        var rows = q.setMaxResults(limit+1).getResultList();
        long total = em.createQuery("select count(p) from ProfilePhoto p where p.archivedAt is null", Long.class)
            .getSingleResult();
        return new Page(rows.stream().limit(limit).map(this::view).toList(),
            rows.size() > limit ? rows.get(limit-1).id.toString() : null, total);
    }

    View create(UUID key, Create input) {
        return commands.execute("createPhoto",key,input,201,() -> {
            if (input.label == null || input.label.isBlank() || input.label.length() > 120)
                throw ApiError.invalid("照片名称长度需为 1–120 个字符");
            Photo p = new Photo();
            p.profileId = profiles.profile(false).id;
            p.assetId = files.bind(input.fileId,"photo").id();
            p.label = input.label.strip();
            em.persist(p);
            return view(p);
        },View::id,ref -> view(active(json.readValue(ref,UUID.class))));
    }

    void archive(UUID key, UUID id) {
        commands.execute("archivePhoto",key,id,204,() -> {
            var profile = profiles.profile(true);
            active(id).archivedAt = Instant.now();
            if (id.equals(profile.avatarPhotoId)) {
                profile.avatarPhotoId = null;
                profile.version++;
            }
            return id;
        },result -> result,ref -> id);
    }
}
