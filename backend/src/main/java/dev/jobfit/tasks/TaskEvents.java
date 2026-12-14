package dev.jobfit.tasks;

import dev.jobfit.shared.api.ApiError;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** 通过 SSE 通知客户端任务版本变化，客户端随后读取最新快照。 */
@RestController
class TaskEvents {
    private final JdbcClient db;
    record Event(UUID taskId,String seq,Instant at,String type,UUID unitId,UUID attemptId,Map<String,String> data) {}

    TaskEvents(JdbcClient db) {
        this.db = db;
    }

    @GetMapping(value="/api/v1/tasks/{id}/events",produces="text/event-stream")
    SseEmitter subscribe(@PathVariable UUID id,@RequestParam(defaultValue="0") long after,
                         @RequestHeader(value="Last-Event-ID",required=false) Long last) {
        long start = last == null ? after : last;
        var current = db.sql("select seq,state from task_events where task_id=? order by seq desc limit 1")
            .param(id).query((rs,n) -> Map.entry(rs.getLong(1),rs.getString(2))).optional().orElseThrow(ApiError::missing);
        if (start < 0 || start > current.getKey()) throw ApiError.invalid("事件游标无效");
        var emitter = new SseEmitter(320000L);
        if (start == current.getKey() && !Set.of("queued","running").contains(current.getValue())) emitter.complete();
        else Thread.startVirtualThread(() -> stream(id,start,emitter));
        return emitter;
    }

    private void stream(UUID id,long cursor,SseEmitter emitter) {
        try {
            for (int tick=0; tick<600; tick++) {
                var events = db.sql("select seq,at,state from task_events where task_id=? and seq>? order by seq")
                    .params(id,cursor).query((rs,n) -> new Event(id,rs.getString(1),rs.getTimestamp(2).toInstant(),
                        "state",id,id,Map.of("state",rs.getString(3)))).list();
                for (var event : events) {
                    emitter.send(SseEmitter.event().name("state").id(event.seq).data(event));
                    cursor = Long.parseLong(event.seq);
                    if (!Set.of("queued","running","awaiting_confirmation").contains(event.data.get("state"))) {
                        emitter.complete();
                        return;
                    }
                }
                if (tick%30==0) emitter.send(SseEmitter.event().comment("keep-alive"));
                Thread.sleep(500);
            }
            emitter.complete();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            emitter.complete();
        } catch (IOException | RuntimeException e) {
            emitter.completeWithError(e);
        }
    }
}
