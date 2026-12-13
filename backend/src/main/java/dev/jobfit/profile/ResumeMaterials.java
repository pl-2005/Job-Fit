package dev.jobfit.profile;

import dev.jobfit.shared.api.ApiError;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 简历只持有资料引用。写入时核对可选范围，不修改个人设置。 */
@Service
@Transactional
public class ResumeMaterials {
    private final ProfileRepository profiles;
    private final PhotoService photos;

    ResumeMaterials(ProfileRepository profiles, PhotoService photos) {
        this.profiles = profiles;
        this.photos = photos;
    }

    public void checkItems(List<UUID> ids) {
        if (ids.size() > 100 || ids.stream().anyMatch(Objects::isNull) || new HashSet<>(ids).size() != ids.size())
            throw ApiError.invalid("最多选择 100 条不重复的资料");
        ids.stream().sorted().forEach(id -> profiles.active(id,true));
    }

    public Map<String,Object> display(Map<String,Object> options) {
        var defaults = new HashMap<>(profiles.profile(true).displayDefaults);
        if (options != null) defaults.putAll(options);
        var identity = profiles.list("identity",null,1).stream().findFirst()
            .map(ProfileItem.Snapshot::data).orElse(Map.of());
        ProfileFields.defaults(defaults,identity);
        return defaults;
    }

    public void checkPhoto(UUID id) {
        profiles.profile(true);
        photos.active(id);
    }

    public record PhotoOptions(UUID recommendedPhotoId, UUID selectedPhotoId, List<PhotoService.View> items) {}

    public PhotoOptions options(UUID selected) {
        var items = new ArrayList<>(photos.list(null,100).items());
        if (selected != null && items.stream().noneMatch(p -> p.id().equals(selected))) {
            if (items.size() == 100) items.removeLast();
            items.addFirst(photos.retained(selected));
        }
        return new PhotoOptions(null,selected,items);
    }
}
