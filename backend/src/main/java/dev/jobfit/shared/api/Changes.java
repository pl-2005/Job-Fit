package dev.jobfit.shared.api;

import java.util.*;

/** 解析部分更新，区分省略字段和显式清空。 */
public record Changes(Map<String,Object> fields) {
    public void allow(String... names) {
        if (!Set.of(names).containsAll(fields.keySet())) throw ApiError.invalid("请求中包含不可修改的字段");
    }

    public void checkVersion(int version) {
        if (!(fields.get("expectedVersion") instanceof Integer expected) || expected < 1)
            throw ApiError.invalid("缺少有效版本号");
        if (expected != version) throw new ApiError.Failure(409, "VERSION_CONFLICT",
            "内容已更新，请重新打开后编辑", Map.of("version",version));
    }

    public String required(String key, String previous) {
        String value = text(key, previous, 160);
        if (value == null) throw ApiError.invalid("请填写" + key);
        return value;
    }

    public String text(String key, String previous, int max) {
        if (!fields.containsKey(key)) return previous;
        var value = fields.get(key);
        if (value == null) return null;
        if (!(value instanceof String s) || s.isBlank() || s.length() > max || s.indexOf(0) >= 0)
            throw ApiError.invalid(key + " 不能为空且不能超过 " + max + " 个字符");
        return s.strip();
    }

    public UUID id(String key, UUID previous) {
        return fields.containsKey(key) ? uuid(fields.get(key)) : previous;
    }

    public static UUID uuid(Object value) {
        if (value == null) return null;
        if (value instanceof String s && s.length() == 36) {
            try { return UUID.fromString(s); } catch (IllegalArgumentException ignored) {}
        }
        throw ApiError.invalid("无效的标识");
    }
}
