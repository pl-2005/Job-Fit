package dev.jobfit.profile;

import dev.jobfit.shared.api.ApiError;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 向导入模块提供资料校验、匹配和修订写入入口。 */
@Service
@Transactional
public class ProfileImports {
    private final ProfileRepository repo;
    private final ProfileService profiles;

    ProfileImports(ProfileRepository repo, ProfileService profiles) {
        this.repo = repo;
        this.profiles = profiles;
    }

    public UUID owner() { return repo.profile(false).id; }

    public void validate(String kind, Map<String,Object> value) {
        ProfileFields.validate(kind,1,value);
    }

    public UUID itemId(UUID id) { return repo.history(id).id(); }

    public Map<String,Object> oldValue(UUID id) {
        return id == null ? null : repo.history(id).data();
    }

    public UUID match(String kind, Map<String,Object> value) {
        String field = switch (kind) {
            case "identity","summary" -> "";
            case "skill" -> "label";
            case "proper_name" -> "original";
            default -> "title";
        };
        return repo.match(kind,field,Objects.toString(value.get(field),"").strip());
    }

    /** 将已核对的候选写成新条目或追加到匹配条目的修订历史。 */
    public UUID save(String kind, UUID expected, Map<String,Object> data) {
        validate(kind,data);
        var item = expected == null ? new ProfileItem(owner(),kind) : repo.active(itemId(expected),true);
        if (!Objects.equals(expected,item.currentRevisionId) || !item.kind.equals(kind))
            throw new ApiError.Failure(409,"REVISION_CONFLICT","原资料已更新，请重新核对",Map.of());
        if (Set.of("identity","summary").contains(kind)) {
            var profile = repo.profile(true);
            if (expected == null && !repo.list(kind,null,1).isEmpty())
                throw new ApiError.Failure(409,"SECTION_EXISTS","该板块已有内容，请选择补充或替换",Map.of());
            if (kind.equals("identity")) profiles.syncDefaults(profile,data,expected == null);
        }
        var revision = item.append(data,expected == null ? 1 : repo.history(expected).revisionNo()+1);
        revision.sourceKind = "import";
        return repo.save(item,revision).revisionId();
    }
}
