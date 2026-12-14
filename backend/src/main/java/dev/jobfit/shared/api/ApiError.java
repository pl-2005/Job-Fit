package dev.jobfit.shared.api;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** 定义 API 错误响应的业务码、追踪标识、重试标志及详情。 */
public record ApiError(String code, String message, String traceId, boolean retryable, Map<String, ?> details) {
    public ApiError(String code, String message, Map<String, ?> details) {
        this(code, message, UUID.randomUUID().toString(), false, details);
    }

    public static class Failure extends RuntimeException {
        final int status;
        final ApiError error;

        public boolean isConflict() { return status == 409; }

        public Failure(int status, String code, String message, Map<String, ?> details) {
            super(message);
            this.status = status;
            this.error = new ApiError(code, message, details);
        }
    }

    public static Failure invalid(String message) {
        return new Failure(400, "INVALID_INPUT", message, Map.of());
    }

    public static Failure missing() {
        return new Failure(404, "NOT_FOUND", "资料不存在或已移除", Map.of());
    }

    @RestControllerAdvice
    static class Handler {
        @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
        ResponseEntity<ApiError> tooLarge() {
            return failure(new Failure(413,"FILE_TOO_LARGE","每个文件最大 20 MB",Map.of()));
        }

        @ExceptionHandler(Failure.class)
        ResponseEntity<ApiError> failure(Failure e) {
            return ResponseEntity.status(e.status).body(e.error);
        }

        @ExceptionHandler({HttpMessageNotReadableException.class, ServletRequestBindingException.class,
                MethodArgumentTypeMismatchException.class})
        ResponseEntity<ApiError> malformed() {
            return failure(invalid("请检查请求参数及格式"));
        }
    }
}
