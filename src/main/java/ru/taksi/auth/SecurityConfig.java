package ru.taksi.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.converter.Converter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtIssuerValidator;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.util.matcher.RegexRequestMatcher;
import ru.taksi.config.TaksiProperties;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Аутентификация по JWT (HS256) и роли по путям. Токен с iat раньше account.tokens_valid_after отклоняется
 * (смена пароля, «выйти везде»). Пассажир и водитель определяются только по токену —
 * заголовков X-Passenger-Id / X-Driver-Id больше нет. Всё, что не открыто явно, требует входа (deny by default).
 */
@Configuration
public class SecurityConfig {

    static final String ISSUER = "taksi";
    /** Допуск рассинхронизации часов клиента и сервера при проверке exp. */
    private static final Duration CLOCK_SKEW = Duration.ofSeconds(60);

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, AccountRepository accounts, ObjectMapper json)
            throws Exception {
        ProblemWriter problems = new ProblemWriter(json);
        AuthenticationEntryPoint unauthenticated = (req, res, ex) -> problems.write(req, res,
                HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Нужен действительный токен доступа (Authorization: Bearer …)");
        AccessDeniedHandler forbidden = (req, res, ex) -> problems.write(req, res,
                HttpStatus.FORBIDDEN, "FORBIDDEN", "Недостаточно прав для этого действия");

        http
                // API без cookie и сессий: токен передаётся явно в заголовке, CSRF неприменим
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(a -> a
                        // открыто: вход, справочники, расчёт цены (до входа), калькулятор, документация
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/register", "/api/v1/auth/login").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/cities", "/api/v1/tariffs",
                                "/api/v1/settlements/preview").permitAll()
                        .requestMatchers("/api/v1/quotes", "/api/v1/quotes/*").permitAll()
                        // «поделиться поездкой»: только чтение, доступ по 256-битному секрету из ссылки
                        .requestMatchers(HttpMethod.GET, "/api/v1/shared/*").permitAll()
                        // ценовой будильник: текущий спрос, как и сама цена, доступен до входа
                        .requestMatchers(HttpMethod.GET, "/api/v1/demand").permitAll()
                        .requestMatchers("/v3/api-docs", "/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**")
                        .permitAll()
                        .requestMatchers("/error").permitAll()
                        // интерфейс (собранный React в classpath:/static): только чтение файлов страницы;
                        // /trip/<секрет> — ссылка «поделиться поездкой», данные она берёт из /api/v1/shared/*
                        .requestMatchers(HttpMethod.GET, "/", "/index.html", "/assets/**").permitAll()
                        .requestMatchers(RegexRequestMatcher.regexMatcher(HttpMethod.GET, SpaController.TRIP_PATH))
                        .permitAll()
                        // по ролям
                        .requestMatchers("/api/v1/orders", "/api/v1/orders/**").hasRole("PASSENGER")
                        .requestMatchers("/api/v1/passenger/**").hasRole("PASSENGER")
                        .requestMatchers("/api/v1/driver/**").hasRole("DRIVER")
                        .requestMatchers("/api/v1/dispatch/**", "/api/v1/admin/**").hasRole("ADMIN")
                        .anyRequest().authenticated())
                .oauth2ResourceServer(o -> o
                        .jwt(j -> j.jwtAuthenticationConverter(accountConverter(accounts)))
                        .authenticationEntryPoint(unauthenticated)
                        .accessDeniedHandler(forbidden))
                .exceptionHandling(e -> e
                        .authenticationEntryPoint(unauthenticated)
                        .accessDeniedHandler(forbidden));
        return http.build();
    }

    /**
     * Подпись и срок проверены декодером; здесь — что учётка всё ещё существует. Роль и владелец берутся
     * из БД, а не из токена: изменения применяются сразу, не дожидаясь истечения токена.
     */
    private static Converter<Jwt, AbstractAuthenticationToken> accountConverter(AccountRepository accounts) {
        return jwt -> {
            long id;
            try {
                id = Long.parseLong(jwt.getSubject());
            } catch (NumberFormatException e) {
                throw new InvalidBearerTokenException("Некорректный subject токена");
            }
            Account account = accounts.findById(id)
                    .orElseThrow(() -> new InvalidBearerTokenException("Учётная запись не найдена"));
            if (!account.acceptsTokenIssuedAt(jwt.getIssuedAt())) {
                throw new InvalidBearerTokenException("Токен отозван");   // смена пароля или «выйти везде»
            }
            return new UsernamePasswordAuthenticationToken(AuthenticatedAccount.of(account), null,
                    List.of(new SimpleGrantedAuthority("ROLE_" + account.getRole().name())));
        };
    }

    /** HS256 требует ключ не короче 256 бит. Значение секрета в сообщение об ошибке не попадает. */
    static final int MIN_SECRET_BYTES = 32;

    @Bean
    SecretKey jwtKey(TaksiProperties props) {
        byte[] secret = props.auth().jwtSecret().getBytes(StandardCharsets.UTF_8);
        if (secret.length < MIN_SECRET_BYTES) {
            throw new IllegalStateException("taksi.auth.jwtSecret (TAKSI_JWT_SECRET): секрет JWT короче "
                    + MIN_SECRET_BYTES + " байт — задайте случайную строку, например: openssl rand -base64 48");
        }
        return new SecretKeySpec(secret, "HmacSHA256");
    }

    @Bean
    JwtEncoder jwtEncoder(SecretKey jwtKey) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(jwtKey));
    }

    @Bean
    JwtDecoder jwtDecoder(SecretKey jwtKey, Clock clock) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(jwtKey).macAlgorithm(MacAlgorithm.HS256).build();
        JwtTimestampValidator timestamps = new JwtTimestampValidator(CLOCK_SKEW);
        timestamps.setClock(clock);   // те же часы, что выдают токены (в тестах — управляемые)
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(timestamps, new JwtIssuerValidator(ISSUER)));
        return decoder;
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    /** Ошибки фильтров безопасности — в том же формате RFC 7807 с полем code, что и остальные ошибки API. */
    private record ProblemWriter(ObjectMapper json) {

        void write(HttpServletRequest req, HttpServletResponse res, HttpStatus status, String code, String detail)
                throws IOException {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("type", "about:blank");
            body.put("title", status.getReasonPhrase());
            body.put("status", status.value());
            body.put("detail", detail);
            body.put("instance", req.getRequestURI());
            body.put("code", code);
            res.setStatus(status.value());
            if (status == HttpStatus.UNAUTHORIZED) {
                res.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
            }
            res.setContentType("application/problem+json");
            res.setCharacterEncoding(StandardCharsets.UTF_8.name());
            json.writeValue(res.getOutputStream(), body);
        }
    }
}
