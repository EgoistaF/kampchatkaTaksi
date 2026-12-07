package ru.taksi.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Ограничение подбора пароля (лимит 5 неудач за 15 мин на телефон), смена пароля и отзыв токенов.
 * Риски: неограниченный перебор паролей; украденный токен продолжает работать после смены пароля.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class LoginHardeningIntegrationTest {

    private static final String PHONE = "+996555777001";
    private static final String PASSWORD = "correct-horse-1";
    private static final int LIMIT = 5;

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ObjectMapper json;
    @Autowired
    MutableClock clock;
    @Autowired
    LoginThrottle throttle;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON).content("""
                {"fullName":"Айгуль","phone":"%s","password":"%s"}""".formatted(PHONE, PASSWORD)))
                .andExpect(status().isCreated());
    }

    private ResultActions login(String phone, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("""
                {"phone":"%s","password":"%s"}""".formatted(phone, password)));
    }

    private String token(ResultActions r) throws Exception {
        return "Bearer " + json.readTree(r.andExpect(status().isOk()).andReturn().getResponse().getContentAsString())
                .get("accessToken").asText();
    }

    private void fail(String phone, int times) throws Exception {
        for (int i = 0; i < times; i++) {
            login(phone, "wrong-password").andExpect(status().isUnauthorized());
        }
    }

    private long failureRows() {
        Long n = jdbc.queryForObject("SELECT count(*) FROM login_failure", Long.class);
        return n == null ? 0 : n;
    }

    // ------------------------------------------------------------------ лимит попыток

    /** После лимита даже верный пароль не принимается: перебор нельзя продолжить «на удачу». */
    @Test
    void afterLimitEvenCorrectPasswordIsRejected() throws Exception {
        fail(PHONE, LIMIT);
        login(PHONE, PASSWORD)
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("TOO_MANY_LOGIN_ATTEMPTS"));
        assertThat(failureRows()).isEqualTo(LIMIT);   // попытка при исчерпанном лимите не пишется и не проверяется
    }

    /** Несуществующий телефон получает тот же 429 — по лимиту нельзя узнать, зарегистрирован ли номер. */
    @Test
    void unknownPhoneIsLimitedTheSameWay() throws Exception {
        fail("+996555000999", LIMIT);
        login("+996555000999", "wrong-password")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("TOO_MANY_LOGIN_ATTEMPTS"));
    }

    @Test
    void limitIsPerPhone() throws Exception {
        fail("+996555000999", LIMIT);
        token(login(PHONE, PASSWORD));
    }

    @Test
    void limitExpiresAfterWindow() throws Exception {
        fail(PHONE, LIMIT);
        clock.advance(Duration.ofMinutes(14));
        login(PHONE, PASSWORD).andExpect(status().isTooManyRequests());
        clock.advance(Duration.ofMinutes(1).plusSeconds(1));
        token(login(PHONE, PASSWORD));
    }

    /** Успешный вход сбрасывает счётчик: владелец, иногда ошибающийся в пароле, не блокируется. */
    @Test
    void successfulLoginResetsCounter() throws Exception {
        fail(PHONE, LIMIT - 1);
        token(login(PHONE, PASSWORD));
        fail(PHONE, LIMIT - 1);
        token(login(PHONE, PASSWORD));
    }

    /** В таблице — HMAC, а не телефон. */
    @Test
    void phoneIsNotStored() throws Exception {
        fail(PHONE, 1);
        String key = jdbc.queryForObject("SELECT login_key FROM login_failure", String.class);
        assertThat(key).hasSize(64).doesNotContain("996555777001");
    }

    /** Параллельный перебор не проскакивает лимит: ровно LIMIT проверок пароля, остальные — 429. */
    @Test
    void concurrentAttemptsDoNotBypassLimit() throws Exception {
        int n = 12;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Integer>> results = new ArrayList<>();
        try {
            for (int i = 0; i < n; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    return login(PHONE, "wrong-password").andReturn().getResponse().getStatus();
                }));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> f : results) {
                statuses.add(f.get(60, TimeUnit.SECONDS));
            }
            assertThat(statuses).filteredOn(s -> s == 401).hasSize(LIMIT);
            assertThat(statuses).filteredOn(s -> s == 429).hasSize(n - LIMIT);
        } finally {
            pool.shutdownNow();
        }
        assertThat(failureRows()).isEqualTo(LIMIT);
    }

    @Test
    void purgeRemovesOnlyExpiredRows() throws Exception {
        fail(PHONE, 2);
        clock.advance(Duration.ofMinutes(10));
        fail("+996555000999", 1);
        clock.advance(Duration.ofMinutes(6));
        assertThat(throttle.purgeExpired()).isEqualTo(2);
        assertThat(failureRows()).isEqualTo(1);
    }

    // ------------------------------------------------------------------ смена пароля и отзыв токенов

    private ResultActions changePassword(String token, String current, String next) throws Exception {
        var req = post("/api/v1/auth/password").contentType(MediaType.APPLICATION_JSON).content("""
                {"currentPassword":"%s","newPassword":"%s"}""".formatted(current, next));
        if (token != null) {
            req.header("Authorization", token);
        }
        return mvc.perform(req);
    }

    /** Украденный до смены пароля токен перестаёт работать; новый токен из ответа работает. */
    @Test
    void passwordChangeRevokesOldTokensAndOldPassword() throws Exception {
        String old = token(login(PHONE, PASSWORD));
        clock.advance(Duration.ofSeconds(1));   // iat хранится с точностью до секунды

        String fresh = token(changePassword(old, PASSWORD, "correct-horse-2"));

        mvc.perform(get("/api/v1/orders").header("Authorization", old))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        mvc.perform(get("/api/v1/orders").header("Authorization", fresh)).andExpect(status().isOk());
        login(PHONE, PASSWORD).andExpect(status().isUnauthorized());
        token(login(PHONE, "correct-horse-2"));
        String hash = jdbc.queryForObject("SELECT password_hash FROM account WHERE login = ?", String.class, PHONE);
        assertThat(hash).startsWith("$2").doesNotContain("correct-horse-2");
    }

    /** Без текущего пароля украденный токен не позволяет сменить пароль и захватить учётку. */
    @Test
    void wrongCurrentPasswordIsRejectedAndCountsTowardLimit() throws Exception {
        String t = token(login(PHONE, PASSWORD));
        for (int i = 0; i < LIMIT; i++) {
            changePassword(t, "wrong-password", "correct-horse-2")
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("INVALID_CURRENT_PASSWORD"));
        }
        changePassword(t, PASSWORD, "correct-horse-2").andExpect(status().isTooManyRequests());
        login(PHONE, PASSWORD).andExpect(status().isTooManyRequests());
        mvc.perform(get("/api/v1/orders").header("Authorization", t)).andExpect(status().isOk());   // токен не отозван
    }

    @Test
    void invalidNewPasswordIsRejectedWithoutSpendingAttempts() throws Exception {
        String t = token(login(PHONE, PASSWORD));
        changePassword(t, PASSWORD, "short")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        changePassword(t, PASSWORD, "пароль-из-кириллицы-длиннее-семидесяти-двух-байт")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PASSWORD_TOO_LONG"));
        assertThat(failureRows()).isZero();
        token(login(PHONE, PASSWORD));
    }

    @Test
    void logoutAllRevokesEveryTokenIncludingCurrent() throws Exception {
        String a = token(login(PHONE, PASSWORD));
        String b = token(login(PHONE, PASSWORD));
        clock.advance(Duration.ofSeconds(1));

        mvc.perform(post("/api/v1/auth/logout-all").header("Authorization", a)).andExpect(status().isNoContent());

        mvc.perform(get("/api/v1/auth/me").header("Authorization", a)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", b)).andExpect(status().isUnauthorized());
        String c = token(login(PHONE, PASSWORD));
        mvc.perform(get("/api/v1/auth/me").header("Authorization", c)).andExpect(status().isOk());
    }

    @Test
    void passwordEndpointsRequireToken() throws Exception {
        changePassword(null, PASSWORD, "correct-horse-2").andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/logout-all")).andExpect(status().isUnauthorized());
    }
}
