package ru.taksi.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import ru.taksi.config.TaksiProperties;

import java.io.IOException;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Лимит запросов с одного IP в минуту для дорогих endpoint'ов: вход/регистрация/смена пароля (BCrypt)
 * и расчёт цены (запись в БД). Дополняет лимит неудач по телефону (LoginThrottle): тот не останавливает
 * перебор одного пароля по многим телефонам, этот — останавливает.
 *
 * <p>Окно фиксированное — календарная минута. Счётчики в памяти: экземпляр сервиса один (как и у
 * ClientKeyHasher); при нескольких экземплярах лимит умножится на их число. Сервис работает без прокси,
 * поэтому адрес соединения — адрес клиента. IPv6 считается по сети /64: у одного клиента их миллиарды.
 *
 * <p>Память ограничена maxClients адресами. При переполнении сначала удаляются прошлые минуты; если места
 * всё равно нет (атака с очень многих адресов), новые адреса получают 429, уже известные — обслуживаются.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)   // до Spring Security: лимит действует и на запросы без токена
public class RateLimitFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RateLimitFilter.class);
    private static final long WINDOW_MS = 60_000;

    enum Bucket { AUTH, QUOTES }

    private record Counter(long window, AtomicInteger count) {
    }

    private final TaksiProperties.RateLimit props;
    private final Clock clock;
    private final ObjectMapper json;
    private final Map<String, Counter> counters = new ConcurrentHashMap<>();

    public RateLimitFilter(TaksiProperties properties, Clock clock, ObjectMapper json) {
        this.props = properties.rateLimit();
        this.clock = clock;
        this.json = json;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !props.enabled() || bucketOf(request) == null;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Bucket bucket = bucketOf(request);
        int limit = bucket == Bucket.AUTH ? props.authPerMinute() : props.quotesPerMinute();
        long now = clock.millis();
        long window = now / WINDOW_MS;
        if (!tryAcquire(bucket + "|" + clientKey(request.getRemoteAddr()), window, limit)) {
            long retryAfter = Math.max(1, ((window + 1) * WINDOW_MS - now + 999) / 1000);
            reject(request, response, retryAfter);
            return;
        }
        chain.doFilter(request, response);
    }

    static Bucket bucketOf(HttpServletRequest request) {
        if (!"POST".equals(request.getMethod())) {
            return null;
        }
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return switch (path) {
            case "/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/password" -> Bucket.AUTH;
            case "/api/v1/quotes" -> Bucket.QUOTES;
            default -> null;
        };
    }

    private boolean tryAcquire(String key, long window, int limit) {
        if (!counters.containsKey(key) && counters.size() >= props.maxClients()) {
            purgeBefore(window);
            if (counters.size() >= props.maxClients()) {
                log.warn("Лимит запросов: в памяти {} адресов — новые адреса получают 429", counters.size());
                return false;
            }
        }
        Counter c = counters.compute(key, (k, old) ->
                old == null || old.window() != window ? new Counter(window, new AtomicInteger()) : old);
        return c.count().incrementAndGet() <= limit;
    }

    /** Убрать счётчики прошлых минут — раз в минуту и при переполнении. */
    @Scheduled(fixedDelayString = "PT1M", initialDelayString = "PT1M")
    public void purgeExpired() {
        purgeBefore(clock.millis() / WINDOW_MS);
    }

    private void purgeBefore(long window) {
        counters.values().removeIf(c -> c.window() < window);
    }

    int trackedClients() {
        return counters.size();
    }

    /** Ключ клиента: IPv4 целиком, IPv6 — первые 64 бита. Адрес — числовой литерал, DNS не вызывается. */
    static String clientKey(String remoteAddr) {
        if (remoteAddr == null || remoteAddr.isBlank()) {
            return "unknown";
        }
        if (remoteAddr.indexOf(':') < 0) {
            return remoteAddr;
        }
        try {
            String literal = remoteAddr.replace("[", "").replace("]", "");
            int zone = literal.indexOf('%');
            InetAddress addr = InetAddress.getByName(zone >= 0 ? literal.substring(0, zone) : literal);
            if (addr instanceof Inet6Address) {
                byte[] b = Arrays.copyOf(addr.getAddress(), 8);
                return "v6:" + java.util.HexFormat.of().formatHex(b);
            }
            return addr.getHostAddress();
        } catch (UnknownHostException e) {
            return remoteAddr;
        }
    }

    private void reject(HttpServletRequest req, HttpServletResponse res, long retryAfterSeconds) throws IOException {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("type", "about:blank");
        body.put("title", HttpStatus.TOO_MANY_REQUESTS.getReasonPhrase());
        body.put("status", HttpStatus.TOO_MANY_REQUESTS.value());
        body.put("detail", "Слишком много запросов с вашего адреса. Повторите через " + retryAfterSeconds + " с");
        body.put("instance", req.getRequestURI());
        body.put("code", "RATE_LIMITED");
        res.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        res.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(retryAfterSeconds));
        res.setContentType("application/problem+json");
        res.setCharacterEncoding(StandardCharsets.UTF_8.name());
        json.writeValue(res.getOutputStream(), body);
    }
}
