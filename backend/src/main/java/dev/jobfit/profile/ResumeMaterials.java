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
    private final ProfileService service;

    ResumeMaterials(ProfileRepository profiles, PhotoService photos, ProfileService service) {
        this.profiles = profiles;
        this.photos = photos;
        this.service = service;
    }

    public record Fact(UUID id, UUID revisionId, String kind, Map<String,Object> data) {}

    public record Personal(String name,List<String> lines,UUID photoAssetId) {}

    public Personal personal(Map<String,Object> options,UUID photoId) {
        var data = profiles.list("identity",null,1).stream().findFirst()
            .map(ProfileItem.Snapshot::data).orElse(Map.of());
        var names = new ArrayList<String>();
        for (String field : List.of("nameZh","nameEn"))
            if (data.containsKey(field) && (field.equals(options.get("name")) || "both".equals(options.get("name"))))
                names.add(data.get(field).toString());
        var lines = new ArrayList<String>();
        for (String key : List.of("headline","location")) if (data.get(key)!=null) lines.add(data.get(key).toString());
        for (String key : List.of("contact","link")) {
            var selected = (List<?>)options.getOrDefault(key+"Ids",List.of());
            for (var raw : (List<?>)data.getOrDefault(key+"s",List.of())) {
                var entry = (Map<?,?>)raw;
                if (selected.contains(entry.get("id"))) lines.add(entry.get("label")+"  "+entry.get("value"));
            }
        }
        return new Personal(String.join("  ",names),lines,photoId==null?null:photos.retained(photoId).asset().id());
    }

    public List<Fact> facts(List<UUID> ids) {
        checkItems(ids);
        return ids.stream().map(id -> profiles.revision(profiles.active(id,false).currentRevisionId))
            .filter(i -> !"identity".equals(i.kind()))
            .map(i -> {
                var data = new TreeMap<>(i.data());
                if ("proper_name".equals(i.kind()) && !Boolean.TRUE.equals(data.get("confirmed")))
                    data.remove("translated");
                return new Fact(i.id(),i.revisionId(),i.kind(),data);
            }).toList();
    }

    public record FactDraft(String kind,Map<String,Object> data,UUID itemId,UUID expectedRevisionId) {}

    public UUID saveConfirmed(UUID key,FactDraft draft) {
        if (draft.kind()==null || Set.of("identity","proper_name","summary").contains(draft.kind()))
            throw ApiError.invalid("请选择一条可核实的经历或技能");
        if (draft.itemId()==null)
            return service.create(key,new ProfileController.Create(draft.kind(),1,draft.data())).id();
        if (!profiles.active(draft.itemId(),true).kind.equals(draft.kind())) throw ApiError.invalid("资料类型已变化");
        return service.edit(key,draft.itemId(),new ProfileController.Edit(draft.expectedRevisionId(),1,draft.data())).id();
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
