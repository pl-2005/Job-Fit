package dev.jobfit;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

/** 启动业务 HTTP 服务和后台定时任务。 */
@EnableScheduling
@SpringBootApplication
public class JobFitApplication {
    public static void main(String[] args) {
        SpringApplication.run(JobFitApplication.class, args);
    }
}
