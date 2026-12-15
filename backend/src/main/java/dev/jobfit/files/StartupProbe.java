package dev.jobfit.files;

import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** 启动阶段的依赖可用性探测：失败时告警并按递增间隔重试，用尽次数后拒绝启动。 */
final class StartupProbe {
    private static final Logger log = LoggerFactory.getLogger(StartupProbe.class);

    @FunctionalInterface
    interface Check {
        void run() throws Exception;
    }

    private final String target;
    private final int maxAttempts;
    private final Duration initialDelay;

    StartupProbe(String target, int maxAttempts, Duration initialDelay) {
        if (maxAttempts < 1) throw new IllegalArgumentException("maxAttempts 必须至少为 1");
        if (initialDelay.isNegative()) throw new IllegalArgumentException("initialDelay 不能为负数");
        this.target = target;
        this.maxAttempts = maxAttempts;
        this.initialDelay = initialDelay;
    }

    void verify(Check check, String failureMessage) {
        Duration delay = initialDelay;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                check.run();
                if (attempt > 1) log.info("{} 已恢复可用（第 {}/{} 次尝试）", target, attempt, maxAttempts);
                return;
            } catch (Exception e) {
                if (attempt == maxAttempts) {
                    log.warn("{} 第 {}/{} 次探测仍不可用，拒绝启动", target, attempt, maxAttempts, e);
                    throw new IllegalStateException(failureMessage, e);
                }
                log.warn("{} 暂不可用（第 {}/{} 次尝试），{} ms 后重试", target, attempt, maxAttempts,
                    delay.toMillis(), e);
                pause(delay, failureMessage, e);
                delay = delay.multipliedBy(2);
            }
        }
    }

    private static void pause(Duration delay, String failureMessage, Exception cause) {
        try {
            Thread.sleep(delay.toMillis());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(failureMessage + "（等待重连被中断）", cause);
        }
    }
}
