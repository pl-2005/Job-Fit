package dev.jobfit.imports;

import dev.jobfit.shared.api.ApiError;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** 通过 SSE 通知客户端任务版本变化，客户端随后读取最新快照。 */
@RestController
class ImportEvents {
    private final JdbcClient db;
    private final ImportTasks tasks;
    record Event(UUID taskId,String seq,Instant at,String type,UUID unitId,UUID attemptId,Map<String,String> data) {}

    ImportEvents(JdbcClient db,ImportTasks tasks) {
        this.db = db;
        this.tasks = tasks;
    }

    @GetMapping(value="/api/v1/tasks/{id}/events",produces="text/event-stream")
    SseEmitter subscribe(@PathVariable UUID id,@RequestParam(defaultValue="0") long after,
                         @RequestHeader(value="Last-Event-ID",required=false) Long last) {
        long start = last == null ? after : last;
        var current = tasks.task(id);
        if (start < 0 || start > current.version) throw ApiError.invalid("事件游标无效");
        var emitter = new SseEmitter(320000L);
        if (start == current.version && !Set.of("queued","running").contains(current.state)) emitter.complete();
        else Thread.startVirtualThread(() -> stream(id,start,emitter));
        return emitter;
    }

    private void stream(UUID id,long cursor,SseEmitter emitter) {
        try {
            for (int tick=0; tick<600; tick++) {
                var events = db.sql("select seq,at,state from import_task_event where task_id=? and seq>? order by seq")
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
