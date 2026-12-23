package dev.jobfit.profile;

import dev.jobfit.shared.agent.WorkspaceWrite;
import dev.jobfit.shared.api.*;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
record ProfileWrites(ProfileService profiles,PhotoService photos,ProfileRepository repository,EntityManager em,ObjectMapper json)
        implements WorkspaceWrite.Handler {
    public String module() { return "profile"; }

    public WorkspaceWrite apply(UUID key,WorkspaceWrite w,List<UUID> tasks) {
        var v=w.values();
        var c=w.changes();
        var id=w.id();
        switch(w.name()) {
            case "create_item","update_item" -> {
                if (!(v.get("data") instanceof Map<?,?> patch) || patch.isEmpty())
                    throw ApiError.invalid("请提供资料字段");
                if (id!=null) repository.active(id,true);
                var previous=id==null?null:profiles.history(id,c.id("expectedRevisionId",null));
                var data=new LinkedHashMap<String,Object>();
                if (previous!=null) data.putAll(previous.data());
                patch.forEach((field,value) -> {
                    if (value==null) data.remove(field.toString());
                    else data.put(field.toString(),value);
                });
                if (previous==null) {
                    var item=profiles.create(key,new ProfileController.Create(c.required("kind",null),1,data));
                    return new WorkspaceWrite("archive_item",item.id(),Map.of("expectedRevisionId",item.revisionId().toString()));
                }
                var saved=profiles.edit(key,id,new ProfileController.Edit(previous.revisionId(),1,data));
                // Removing a contact can prune display defaults outside this item.
                if (patch.containsKey("contacts") || patch.containsKey("links")) return null;
                var undo=new LinkedHashMap<String,Object>();
                patch.keySet().forEach(k -> undo.put(k.toString(),previous.data().get(k)));
                return new WorkspaceWrite(w.name(),id,Map.of("expectedRevisionId",saved.revisionId().toString(),"data",undo));
            }
            case "archive_item" -> profiles.archive(key,id,new ProfileController.Archive(c.id("expectedRevisionId",null)));
            case "update_settings" -> {
                var before=repository.profile(true).snapshot();
                var saved=profiles.update(key,json.convertValue(v,ProfileController.Update.class));
                return w.restore(json,before,saved.version());
            }
            case "add_photo" -> photos.create(key,json.convertValue(v,PhotoService.Create.class));
            case "archive_photo","rename_photo" -> {
                var photo=em.find(PhotoService.Photo.class,id,LockModeType.PESSIMISTIC_WRITE);
                if (photo==null || photo.archivedAt!=null) throw ApiError.missing();
                if (!Objects.equals(photo.label,v.get("expectedLabel")))
                    throw new ApiError.Failure(409,"PHOTO_CHANGED","照片标签已变化",Map.of());
                if (w.name().equals("archive_photo")) photos.archive(key,id);
                else {
                    var old=photo.label;
                    var label=c.required("label",null);
                    if (label.length()>120) throw ApiError.invalid("照片标签最多 120 字");
                    photo.label=label;
                    return new WorkspaceWrite(w.name(),id,Map.of("expectedLabel",label,"label",old));
                }
            }
            default -> throw new IllegalArgumentException();
        }
        return null;
    }
}
