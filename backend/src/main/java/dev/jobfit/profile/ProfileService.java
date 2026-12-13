package dev.jobfit.profile;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.command.CommandLog;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** 以资料版本和条目修订 ID 管理资料变更，并维护展示默认值。 */
@Service
@Transactional
class ProfileService {
    private final ProfileRepository repository;
    private final CommandLog commands;
    private final ObjectMapper json;

    private final PhotoService photos;

    ProfileService(ProfileRepository repository, CommandLog commands, ObjectMapper json, PhotoService photos) {
        this.photos = photos;
        this.repository = repository;
        this.commands = commands;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public Profile.Snapshot get() {
        return repository.profile(false).snapshot();
    }

    public Profile.Snapshot update(UUID key, ProfileController.Update request) {
        return commands.execute("updateProfile", key, request, 200, () -> {
            Profile profile = repository.profile(true);
            if (request.expectedVersion() < 1) throw ApiError.invalid("缺少资料版本");
            if (profile.version != request.expectedVersion())
                throw new ApiError.Failure(409, "VERSION_CONFLICT", "展示设置已更新，请核对后重试",
                    Map.of("version", profile.version));
            if (request.avatarProvided) {
                if (request.avatarPhotoId != null) photos.active(request.avatarPhotoId);
                profile.avatarPhotoId = request.avatarPhotoId;
            }
            if (request.displayDefaults() != null) {
                var identity = repository.list("identity", null, 1).stream().findFirst()
                    .map(ProfileItem.Snapshot::data).orElse(Map.of());
                ProfileFields.defaults(request.displayDefaults(), identity);
                profile.displayDefaults = request.displayDefaults();
            }
            profile.version++;
            return profile.snapshot();
        }, result -> result, ref -> json.readValue(ref, Profile.Snapshot.class));
    }

    @Transactional(readOnly = true)
    public ProfileController.Page list(String kind, String cursor, int limit) {
        if (kind != null) ProfileFields.kind(kind);
        if (limit < 1 || limit > 100) throw ApiError.invalid("每页需要 1 到 100 条");
        String prefix = (kind == null ? "all" : kind) + ":";
        UUID after = null;
        if (cursor != null) {
            if (!cursor.startsWith(prefix) || cursor.length() != prefix.length() + 36)
                throw ApiError.invalid("分页条件已变化");
            try {
                after = UUID.fromString(cursor.substring(prefix.length()));
            } catch (IllegalArgumentException ex) {
                throw ApiError.invalid("分页参数错误");
            }
        }
        var rows = repository.list(kind, after, limit + 1);
        if (rows.size() <= limit) return new ProfileController.Page(rows, null);
        return new ProfileController.Page(rows.subList(0, limit), prefix + rows.get(limit - 1).id());
    }

    ProfileItem.Snapshot history(UUID id, UUID revisionId) {
        var value = repository.history(revisionId);
        if (!value.id().equals(id)) throw ApiError.missing();
        return value;
    }

    private ProfileItem.Snapshot replay(String ref) {
        return repository.revision(json.readValue(ref, UUID.class));
    }

    public ProfileItem.Snapshot create(UUID key, ProfileController.Create request) {
        ProfileFields.validate(request.kind(), request.schemaVersion(), request.data());
        return commands.execute("createProfileItem", key, request, 201, () -> {
            var profile = repository.profile(true);
            String kind = request.kind();
            if (Set.of("identity","summary").contains(kind) && !repository.list(kind, null, 1).isEmpty())
                throw new ApiError.Failure(409, "SECTION_EXISTS", "此板块已有内容，请刷新后编辑", Map.of());
            var item = new ProfileItem(profile.id, kind);
            if (kind.equals("identity")) syncDefaults(profile, request.data(), true);
            return repository.save(item, item.append(request.data(), 1));
        }, ProfileItem.Snapshot::revisionId, this::replay);
    }

    // New identity starts with visible contacts. Removed IDs must never select replacement values.
    void syncDefaults(Profile profile, Map<String, Object> data, boolean first) {
        var defaults = new HashMap<>(profile.displayDefaults);
        for (String key : List.of("contact", "link")) {
            var ids = ProfileFields.references(data, key + "s");
            var selected = (List<?>) defaults.get(key + "Ids");
            defaults.put(key + "Ids", first && key.equals("contact")
                ? ids.stream().map(UUID::toString).toList()
                : selected.stream().filter(id -> ids.contains(UUID.fromString(id.toString()))).toList());
        }
        if (!defaults.equals(profile.displayDefaults)) {
            profile.displayDefaults = defaults;
            profile.version++;
        }
    }

    private ProfileItem checked(UUID id, UUID expected) {
        if (expected == null) throw ApiError.invalid("缺少修订标识");
        var item = repository.active(id, true);
        if (!expected.equals(item.currentRevisionId))
            throw new ApiError.Failure(409, "REVISION_CONFLICT", "资料已更新，请核对最新内容",
                Map.of("revisionId", item.currentRevisionId));
        return item;
    }

    public ProfileItem.Snapshot edit(UUID key, UUID id, ProfileController.Edit request) {
        return commands.execute("reviseProfileItem", key, List.of(id, request), 200, () -> {
            var item = checked(id, request.expectedRevisionId());
            ProfileFields.validate(item.kind, request.schemaVersion(), request.data());
            if (item.kind.equals("identity")) syncDefaults(repository.profile(true), request.data(), false);
            int next = repository.revision(item.currentRevisionId).revisionNo() + 1;
            return repository.save(item, item.append(request.data(), next));
        }, ProfileItem.Snapshot::revisionId, this::replay);
    }

    public void archive(UUID key, UUID id, ProfileController.Archive request) {
        commands.execute("archiveProfileItem", key, List.of(id, request), 204, () -> {
            var item = checked(id, request.expectedRevisionId());
            if (item.kind.equals("identity")) syncDefaults(repository.profile(true), Map.of(), false);
            item.archivedAt = Instant.now();
            return id;
        }, result -> result, ref -> id);
    }
}
