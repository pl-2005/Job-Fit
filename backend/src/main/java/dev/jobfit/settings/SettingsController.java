package dev.jobfit.settings;

import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

/** 提供模型设置读取、供应商与模型验证以及配置生效的 HTTP 入口。 */
@RestController
@RequestMapping("/api/v1/settings")
class SettingsController {
    private final SettingsGateway gateway;

    SettingsController(SettingsGateway gateway) { this.gateway = gateway; }

    @GetMapping("/models")
    JsonNode get() {
        return gateway.exchange(HttpMethod.GET,"",null,null);
    }

    @PostMapping("/providers/check")
    JsonNode checkProvider(@RequestHeader("Idempotency-Key") UUID key, @RequestBody JsonNode body) {
        return gateway.exchange(HttpMethod.POST,"/providers/check",key,body);
    }

    @PostMapping("/models/check")
    JsonNode checkModel(@RequestHeader("Idempotency-Key") UUID key, @RequestBody JsonNode body) {
        return gateway.exchange(HttpMethod.POST,"/models/check",key,body);
    }

    @PutMapping("/models")
    JsonNode enable(@RequestHeader("Idempotency-Key") UUID key, @RequestBody JsonNode body) {
        return gateway.exchange(HttpMethod.PUT,"/models",key,body);
    }
}
