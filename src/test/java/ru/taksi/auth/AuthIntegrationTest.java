package ru.taksi.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.RepeatedTest;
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

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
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
 * Регистрация пассажира с паролем, вход, JWT. Доступ по ролям к остальным endpoint'ам —
 * в AccessControlIntegrationTest.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class AuthIntegrationTest {

    /** Совпадает с taksi.auth.jwt-secret в application-test.yml. */
    private static final String TEST_SECRET = "test-only-jwt-secret-0123456789abcdef";
    private static final String PHONE = "+996555777001";
    private static final String PASSWORD = "correct-horse-1";

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ObjectMapper json;
    @Autowired
    MutableClock clock;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
    }

    private ResultActions register(String phone, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON).content("""
                {"fullName":"Айгуль","phone":"%s","password":"%s"}""".formatted(phone, password)));
    }

    private ResultActions login(String phone, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("""
                {"phone":"%s","password":"%s"}""".formatted(phone, password)));
    }

    private JsonNode body(ResultActions r) throws Exception {
        return json.readTree(r.andReturn().getResponse().getContentAsString());
    }

    private ResultActions me(String token) throws Exception {
        return mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + token));
    }

    private JsonNode claims(String token) throws Exception {
        return json.readTree(Base64.getUrlDecoder().decode(token.split("\\.")[1]));
    }

    private static String b64(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** JWT HS256, собранный вручную: проверяем сервер, а не библиотеку, которой он подписывает. */
    private static String hs256(String secret, String payloadJson) throws Exception {
        String head = b64("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
        String payload = b64(payloadJson.getBytes(StandardCharsets.UTF_8));
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return head + "." + payload + "." + b64(mac.doFinal((head + "." + payload).getBytes(StandardCharsets.UTF_8)));
    }

    private long count(String table) {
        Long n = jdbc.queryForObject("SELECT count(*) FROM " + table, Long.class);
        return n == null ? 0 : n;
    }

    /** Happy path: регистрация → вход → токен с id учётки и ролью; /auth/me узнаёт владельца. */
    @Test
    void registerLoginAndMe() throws Exception {
        JsonNode reg = body(register(PHONE, PASSWORD)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.passengerId").isNumber())
                .andExpect(jsonPath("$.expiresAt").value("2026-11-24T10:00:00Z")));   // T0 + 1 ч
        long passengerId = reg.get("passengerId").asLong();
        long accountId = jdbc.queryForObject("SELECT id FROM account WHERE passenger_id = ?", Long.class, passengerId);
        assertThat(claims(reg.get("accessToken").asText()).get("sub").asText()).isEqualTo(String.valueOf(accountId));

        JsonNode logged = body(login(PHONE, PASSWORD)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("PASSENGER")));
        JsonNode c = claims(logged.get("accessToken").asText());
        assertThat(c.get("role").asText()).isEqualTo("PASSENGER");
        assertThat(c.has("phone")).as("в токене нет персональных данных").isFalse();

        me(logged.get("accessToken").asText())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountId").value(accountId))
                .andExpect(jsonPath("$.role").value("PASSENGER"))
                .andExpect(jsonPath("$.passengerId").value(passengerId));
    }

    /** Риск: по ответу можно понять, зарегистрирован ли телефон (перебор базы клиентов). */
    @Test
    void wrongPasswordAndUnknownPhoneAreIndistinguishable() throws Exception {
        register(PHONE, PASSWORD).andExpect(status().isCreated());

        JsonNode wrong = body(login(PHONE, "wrong-password").andExpect(status().isUnauthorized()));
        JsonNode unknown = body(login("+996555777999", PASSWORD).andExpect(status().isUnauthorized()));

        assertThat(wrong.get("code").asText()).isEqualTo("INVALID_CREDENTIALS");
        assertThat(unknown.get("code").asText()).isEqualTo("INVALID_CREDENTIALS");
        assertThat(wrong.get("detail")).isEqualTo(unknown.get("detail"));
    }

    /** Риск: утечка паролей при утечке базы. Хранится только BCrypt-хэш. */
    @Test
    void passwordIsStoredAsBcryptHash() throws Exception {
        register(PHONE, PASSWORD).andExpect(status().isCreated());

        String hash = jdbc.queryForObject("SELECT password_hash FROM account", String.class);
        assertThat(hash).startsWith("$2").hasSize(60).doesNotContain(PASSWORD);
    }

    /** Риск: повторная регистрация создаёт вторую учётку или пассажира без учётки. */
    @Test
    void duplicatePhoneIsRejectedWithoutSideEffects() throws Exception {
        register(PHONE, PASSWORD).andExpect(status().isCreated());

        register(PHONE, "another-password").andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PHONE_TAKEN"));

        assertThat(count("passenger")).isEqualTo(1);
        assertThat(count("account")).isEqualTo(1);
    }

    /** Риск: одновременная регистрация одного телефона проходит проверку дважды. */
    @RepeatedTest(3)
    void concurrentRegistrationOfSamePhoneCreatesOneAccount() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        CountDownLatch start = new CountDownLatch(1);
        List<Integer> statuses = new ArrayList<>();
        try {
            List<Future<Integer>> futures = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                futures.add(pool.submit(() -> {
                    start.await();
                    return register(PHONE, PASSWORD).andReturn().getResponse().getStatus();
                }));
            }
            start.countDown();
            for (Future<Integer> f : futures) {
                statuses.add(f.get(30, TimeUnit.SECONDS));
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(statuses).containsOnly(201, 409);
        assertThat(statuses.stream().filter(s -> s == 201)).hasSize(1);
        assertThat(count("passenger")).isEqualTo(1);
        assertThat(count("account")).isEqualTo(1);
    }

    @Test
    void shortPasswordIsValidationError() throws Exception {
        register(PHONE, "short").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        assertThat(count("passenger")).isZero();
    }

    /** Риск: BCrypt учитывает только 72 байта — длинный пароль молча обрезался бы. 40 кириллических символов = 80 байт. */
    @Test
    void passwordLongerThan72BytesIsRejected() throws Exception {
        register(PHONE, "ж".repeat(40)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PASSWORD_TOO_LONG"));
        assertThat(count("passenger")).isZero();
    }

    @Test
    void meWithoutTokenIsUnauthenticated() throws Exception {
        mvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    @Test
    void malformedTokenIsRejected() throws Exception {
        me("not-a-jwt").andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /**
     * Риск: подделка токена. Позитивный контроль — тот же токен, подписанный настоящим секретом, принимается:
     * значит, отказ вызван именно подписью, а не форматом claims.
     */
    @Test
    void tokenSignedWithForeignSecretIsRejected() throws Exception {
        register(PHONE, PASSWORD).andExpect(status().isCreated());
        long accountId = jdbc.queryForObject("SELECT id FROM account", Long.class);
        long exp = TestClockConfig.T0.plusSeconds(600).getEpochSecond();
        String claims = """
                {"iss":"taksi","sub":"%d","role":"PASSENGER","iat":%d,"exp":%d}"""
                .formatted(accountId, TestClockConfig.T0.getEpochSecond(), exp);

        me(hs256(TEST_SECRET, claims)).andExpect(status().isOk());
        me(hs256("attacker-secret-0123456789abcdef0123", claims)).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /** Риск: просроченный токен продолжает работать (допуск рассинхронизации часов — 60 с). */
    @Test
    void expiredTokenIsRejected() throws Exception {
        String token = body(register(PHONE, PASSWORD)).get("accessToken").asText();
        me(token).andExpect(status().isOk());

        clock.advance(Duration.ofHours(1).plusMinutes(2));

        me(token).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /** Риск: токен удалённой учётки продолжает работать до истечения срока. */
    @Test
    void tokenOfDeletedAccountIsRejected() throws Exception {
        String token = body(register(PHONE, PASSWORD)).get("accessToken").asText();
        jdbc.update("DELETE FROM account");

        me(token).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }
}
