package dev.jobfit.session;

import dev.jobfit.shared.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Bean;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;

/** 为浏览器建立本机会话并提供 CSRF 令牌，同时配置 API 请求校验。 */
@RestController
public class SessionController {
    @GetMapping("/api/v1/session")
    Map<String, String> session(CsrfToken token) {
        return Map.of("csrfToken", token.getToken());
    }

    private static boolean local(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        String host = request.getHeader("Host");
        return Set.of("localhost", "127.0.0.1", "[::1]").contains(request.getServerName())
            && (origin == null || origin.equals(request.getScheme() + "://" + host))
            && !"cross-site".equals(request.getHeader("Sec-Fetch-Site"));
    }

    private static void reject(HttpServletResponse response, ObjectMapper mapper, int status) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        mapper.writeValue(response.getOutputStream(), new ApiError(
            status == 401 ? "SESSION_REQUIRED" : "FORBIDDEN", "请从本机重新打开工作台", Map.of()));
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, ObjectMapper mapper) throws Exception {
        var tokens = new HttpSessionCsrfTokenRepository();
        tokens.setHeaderName("X-CSRF-Token");
        String tools = "/internal/v1/business/executions/*/tools";
        return http.csrf(csrf -> csrf.csrfTokenRepository(tokens).ignoringRequestMatchers(tools))
            .requestCache(cache -> cache.disable())
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((req, res, ex) -> reject(res, mapper, 401))
                .accessDeniedHandler((req, res, ex) -> reject(res, mapper, 403)))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(org.springframework.http.HttpMethod.POST,tools).permitAll()
                .requestMatchers(org.springframework.http.HttpMethod.GET,
                    "/internal/v1/business/executions/*/materials/*",
                    "/internal/v1/business/executions/*/send-authorization").permitAll()
                .requestMatchers("/", "/index.html", "/assets/**", "/actuator/health").permitAll()
                .requestMatchers("/api/v1/session").access((a, c) -> new AuthorizationDecision(local(c.getRequest())))
                .requestMatchers("/api/v1/profile", "/api/v1/profile/**", "/api/v1/files/**",
                    "/api/v1/applications/**", "/api/v1/rounds/**", "/api/v1/materials/**",
                    "/api/v1/questions/**", "/api/v1/text-revisions/**", "/api/v1/companies/**", "/api/v1/jobs/**", "/api/v1/resumes/**",
                    "/api/v1/analyses/**", "/api/v1/resume-languages/*/draft",
                    "/api/v1/sessions/**", "/api/v1/suggestions/*/decision", "/api/v1/suggestions/*/pdf-comparison",
                    "/api/v1/templates", "/api/v1/resume-languages/*/finals", "/api/v1/resume-languages/*/word-finals",
                    "/api/v1/finals/**", "/api/v1/final-downloads", "/api/v1/pdf-drafts/**",
                    "/api/v1/imports/**", "/api/v1/import-text-revisions/**", "/api/v1/tasks/**",
                    "/api/v1/confirmations/**", "/api/v1/settings/**").access((a, c) ->
                    new AuthorizationDecision(local(c.getRequest()) && c.getRequest().isRequestedSessionIdValid()))
                .anyRequest().denyAll())
            .build();
    }
}
