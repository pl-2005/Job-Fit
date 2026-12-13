package dev.jobfit.shared.api;

import jakarta.persistence.TypedQuery;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;

/** 用末行 ID 续读，额外读取一行判断是否还有下一页。 */
public record Window<T>(List<T> items, String nextCursor) {
    public static <E,T> Window<T> read(TypedQuery<E> query, int limit, Function<E,UUID> id, Function<E,T> view) {
        if (limit < 1 || limit > 100) throw ApiError.invalid("分页大小需为 1–100");
        var rows = query.setMaxResults(limit + 1).getResultList();
        return new Window<>(rows.stream().limit(limit).map(view).toList(),
            rows.size() > limit ? id.apply(rows.get(limit - 1)).toString() : null);
    }
}
