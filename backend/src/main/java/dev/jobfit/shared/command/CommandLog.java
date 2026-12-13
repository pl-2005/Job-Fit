package dev.jobfit.shared.command;

import dev.jobfit.shared.api.ApiError;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** 在调用方事务中记录幂等命令。同键同输入通过结果引用重放，输入变化时返回冲突。 */
@Component
public class CommandLog {
    private final JdbcClient db;
    private final JsonMapper json = JsonMapper.builder().enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();

    public CommandLog(JdbcClient db) {
        this.db = db;
    }

    private String hash(Object input) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(json.writeValueAsBytes(input)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // The unique insert waits for a concurrent writer to commit or roll back.
    @Transactional(propagation = Propagation.MANDATORY)
    public <T> T execute(String operation, UUID key, Object input, int status, Supplier<T> action,
                         Function<T, Object> reference, Function<String, T> replay) {
        var digest = hash(input);
        int inserted = db.sql("""
                insert into idempotency_record(operation,key,request_hash) values (?,?,?)
                on conflict do nothing
                """).params(operation, key, digest).update();
        if (inserted == 0) {
            String result = db.sql("""
                    select result_ref::text from idempotency_record
                    where operation=? and key=? and request_hash=?
                    """).params(operation, key, digest).query(String.class).optional()
                .orElseThrow(() -> new ApiError.Failure(409, "IDEMPOTENCY_CONFLICT",
                    "重复操作的内容不一致", Map.of()));
            return replay.apply(result);
        }
        T result = action.get();
        db.sql("update idempotency_record set status_code=?, result_ref=cast(? as jsonb) where operation=? and key=?")
            .params(status, json.writeValueAsString(reference.apply(result)), operation, key).update();
        return result;
    }
}
