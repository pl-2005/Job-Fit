package dev.jobfit.profile;

import static dev.jobfit.shared.api.ApiError.invalid;
import java.util.*;
import java.util.stream.Collectors;

/** 校验各类资料条目的字段结构，并提取联系人和链接引用。 */
final class ProfileFields {
    private static final Set<String> EXPERIENCES = Set.of("work","education","project","portfolio",
        "certification","language","course","award","test","publication","patent","volunteer",
        "organization","career_break","reference");

    static void kind(String kind) {
        if (kind == null || !(EXPERIENCES.contains(kind) ||
                Set.of("identity","summary","skill","proper_name").contains(kind))) {
            throw invalid("未知资料类型");
        }
    }

    private static void fields(Map<?, ?> data, String... allowed) {
        if (data == null || !Set.of(allowed).containsAll(data.keySet())) throw invalid("资料字段不正确");
    }

    private static String text(Object value) {
        if (!(value instanceof String s) || s.isBlank() || s.length() > 10000 || s.contains("\0"))
            throw invalid("请填写有效文本，单项最多 10000 字符");
        return s;
    }

    private static List<?> array(Object value) {
        if (!(value instanceof List<?> list) || list.size() > 100) throw invalid("列表格式错误或超过 100 项");
        return list;
    }

    private static UUID id(Object value) {
        try {
            UUID id = UUID.fromString(text(value));
            if (id.toString().equalsIgnoreCase(value.toString())) return id;
        } catch (IllegalArgumentException ignored) {}
        throw invalid("标识格式错误");
    }

    static Set<UUID> references(Map<String, Object> data, String key) {
        Set<UUID> ids = new HashSet<>();
        for (Object value : array(data.getOrDefault(key, List.of()))) {
            if (!(value instanceof Map<?, ?> item)) throw invalid("联系方式或链接格式错误");
            fields(item, "id", "label", "value");
            if (!ids.add(id(item.get("id")))) throw invalid("联系方式或链接标识重复");
            text(item.get("label"));
            text(item.get("value"));
        }
        return ids;
    }

    static void defaults(Map<String, Object> data, Map<String, Object> identity) {
        fields(data, "contactIds", "linkIds", "name");
        if (!Set.of("nameZh","nameEn","both").contains(text(data.get("name")))) throw invalid("姓名选项无效");
        for (String key : List.of("contact", "link")) {
            var available = references(identity, key + "s");
            for (Object value : array(data.get(key + "Ids"))) {
                if (!available.remove(id(value))) throw invalid("请重新选择有效的联系方式或链接");
            }
        }
    }

    static void validate(String kind, int version, Map<String, Object> data) {
        kind(kind);
        if (version != 1 || data == null) throw invalid("需要版本 1 的资料内容");
        switch (kind) {
            case "identity" -> {
                fields(data, "nameZh","nameEn","headline","location","contacts","links");
                if (!data.containsKey("nameZh") && !data.containsKey("nameEn")) throw invalid("请填写姓名");
                references(data, "contacts");
                references(data, "links");
            }
            case "summary" -> {
                fields(data, "text");
                text(data.get("text"));
            }
            case "skill" -> {
                fields(data, "label", "detail");
                text(data.get("label"));
            }
            case "proper_name" -> {
                fields(data, "original", "translated", "confirmed");
                text(data.get("original"));
                if (!(data.get("confirmed") instanceof Boolean confirmed)) throw invalid("需要确认状态");
                if (confirmed) text(data.get("translated"));
            }
            default -> {
                fields(data, "title","organization","startMonth","endMonth","facts","url");
                text(data.get("title"));
                for (String key : List.of("startMonth","endMonth")) {
                    if (data.containsKey(key) && !text(data.get(key)).matches("[0-9]{4}-(0[1-9]|1[0-2])"))
                        throw invalid("月份格式应为 YYYY-MM");
                }
                if (data.containsKey("startMonth") && data.containsKey("endMonth")
                    && text(data.get("startMonth")).compareTo(text(data.get("endMonth"))) > 0)
                    throw invalid("结束月份不能早于开始月份");
                array(data.getOrDefault("facts", List.of())).forEach(ProfileFields::text);
            }
        }
        data.forEach((key, value) -> {
            if (!Set.of("contacts","links","confirmed","facts").contains(key)) text(value);
        });
    }

    static String searchText(Object value) {
        if (value instanceof Map<?, ?> map) return searchText(map.values());
        if (value instanceof Collection<?> values)
            return values.stream().map(ProfileFields::searchText).collect(Collectors.joining(" "));
        return value instanceof String s ? s : "";
    }
}
