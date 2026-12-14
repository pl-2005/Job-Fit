package dev.jobfit.applications;

import dev.jobfit.shared.api.*;
import dev.jobfit.shared.command.CommandLog;
import jakarta.persistence.*;
import java.time.LocalDate;
import java.util.*;
import java.util.function.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class Records {
    final EntityManager em;
    final ObjectMapper json;
    private final CommandLog log;

    Records(EntityManager em,ObjectMapper json,CommandLog log) {
        this.em=em;
        this.json=json;
        this.log=log;
    }

    <T> T get(Class<T> type,UUID id,boolean lock) {
        if (id==null) throw ApiError.invalid("缺少标识");
        var item=em.find(type,id,lock?LockModeType.PESSIMISTIC_WRITE:LockModeType.NONE);
        if (item==null) throw ApiError.missing();
        return item;
    }

    <T> T write(String op,UUID key,Object input,int status,Supplier<T> action,Function<T,Object> id,Function<UUID,T> read) {
        return log.execute(op,key,input,status,action,id,ref -> read.apply(json.readValue(ref,UUID.class)));
    }

    void remove(String op,UUID key,UUID id,Changes input,Runnable action) {
        input.allow("expectedVersion");
        log.execute(op,key,List.of(id,input),204,() -> { action.run(); return id; },v -> v,ref -> id);
    }

    ApplicationTask.View task(UUID id) { return get(ApplicationTask.class,id,false).view(); }

    static LocalDate date(Changes c,String key,LocalDate previous) {
        if (!c.fields().containsKey(key)) return previous;
        if (c.fields().get(key)==null) return null;
        try { return LocalDate.parse(c.fields().get(key).toString()); }
        catch (java.time.DateTimeException e) { throw ApiError.invalid("日期无效"); }
    }

    static List<Changes> objects(Object value,int min,int max) {
        if (!(value instanceof List<?> list) || list.size()<min || list.size()>max)
            throw ApiError.invalid("请检查列表长度");
        return list.stream().map(item -> {
            if (!(item instanceof Map<?,?> m)) throw ApiError.invalid("列表项无效");
            var values=new HashMap<String,Object>();
            m.forEach((k,v) -> values.put(k.toString(),v));
            return new Changes(values);
        }).toList();
    }

    static List<String> lines(Object raw) {
        if (!(raw instanceof List<?> list) || list.size()>100) throw ApiError.invalid("最多 100 条");
        return list.stream().map(v -> {
            if (!(v instanceof String s) || s.isBlank() || s.length()>10000 || s.indexOf(0)>=0)
                throw ApiError.invalid("每条需填写 1–10000 字");
            return s.strip();
        }).toList();
    }

    static <T> Window<T> page(List<T> rows,UUID cursor,int limit,Function<T,UUID> id) {
        if (limit<1 || limit>100) throw ApiError.invalid("分页大小无效");
        int start=0;
        if (cursor!=null) {
            while (start<rows.size() && !id.apply(rows.get(start)).equals(cursor)) start++;
            if (start==rows.size()) throw ApiError.invalid("请刷新列表");
            start++;
        }
        int end=Math.min(start+limit,rows.size());
        return new Window<>(rows.subList(start,end),end==rows.size()?null:id.apply(rows.get(end-1)).toString());
    }
}
