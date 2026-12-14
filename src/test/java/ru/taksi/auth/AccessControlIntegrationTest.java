package ru.taksi.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import ru.taksi.config.TaksiProperties;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import javax.sql.DataSource;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Доступ по ролям: кто что может вызвать. Риск — endpoint, оставшийся открытым (как раньше заказы
 * по заголовку X-Passenger-Id), или роль, получившая чужие права.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class AccessControlIntegrationTest {

    private static final String ORDER_ID = "00000000-0000-0000-0000-000000000001";

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ObjectMapper json;
    @Autowired
    MutableClock clock;
    @Autowired
    JwtTokens tokens;
    @Autowired
    AccountRepository accounts;
    @Autowired
    PasswordEncoder encoder;
    @Autowired
    TaksiProperties properties;
    @Autowired
    DataSource dataSource;

    TestAuth auth;
    long passenger;
    long driver;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
        driver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
    }

    /** Защищённые endpoint'ы по группам ролей — по одному запросу на каждый метод контроллера. */
    private static List<MockHttpServletRequestBuilder> passengerEndpoints() {
        return List.of(
                post("/api/v1/orders").header("Idempotency-Key", "k").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"quoteId\":\"" + ORDER_ID + "\"}"),
                get("/api/v1/orders"),
                get("/api/v1/orders/" + ORDER_ID),
                post("/api/v1/orders/" + ORDER_ID + "/cancel"),
                get("/api/v1/passenger/me"),
                get("/api/v1/orders/" + ORDER_ID + "/contact"));
    }

    private static List<MockHttpServletRequestBuilder> driverEndpoints() {
        List<MockHttpServletRequestBuilder> list = new ArrayList<>(List.of(
                get("/api/v1/driver/me"),
                post("/api/v1/driver/online").contentType(MediaType.APPLICATION_JSON).content("{\"lat\":42.87,\"lon\":74.6}"),
                post("/api/v1/driver/offline"),
                put("/api/v1/driver/location").contentType(MediaType.APPLICATION_JSON).content("{\"lat\":42.87,\"lon\":74.6}"),
                get("/api/v1/driver/orders/current"),
                get("/api/v1/driver/orders/" + ORDER_ID + "/settlement"),
                get("/api/v1/driver/earnings"),
                get("/api/v1/driver/orders/" + ORDER_ID + "/contact")));
        for (String a : List.of("accept", "decline", "arrive", "start", "complete", "cancel")) {
            list.add(post("/api/v1/driver/orders/" + ORDER_ID + "/" + a));
        }
        return list;
    }

    private static List<MockHttpServletRequestBuilder> adminEndpoints() {
        return List.of(
                post("/api/v1/dispatch/run"),
                post("/api/v1/admin/drivers/1/account").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"+996700000099\",\"password\":\"driver-pass-1\"}"));
    }

    private static List<MockHttpServletRequestBuilder> allProtected() {
        List<MockHttpServletRequestBuilder> all = new ArrayList<>(passengerEndpoints());
        all.addAll(driverEndpoints());
        all.addAll(adminEndpoints());
        all.add(get("/api/v1/auth/me"));
        return all;
    }

    private void expectStatus(List<MockHttpServletRequestBuilder> requests, String token, int status, String code)
            throws Exception {
        for (MockHttpServletRequestBuilder r : requests) {
            if (token != null) {
                r.header("Authorization", token);
            }
            ResultActions res = mvc.perform(r);
            int actual = res.andReturn().getResponse().getStatus();
            String uri = res.andReturn().getRequest().getMethod() + " " + res.andReturn().getRequest().getRequestURI();
            assertThat(actual).as(uri).isEqualTo(status);
            res.andExpect(jsonPath("$.code").value(code));
        }
    }

    // ------------------------------------------------------------------ без токена

    @Test
    void everyProtectedEndpointRequiresToken() throws Exception {
        expectStatus(allProtected(), null, 401, "UNAUTHENTICATED");
        mvc.perform(get("/api/v1/driver/me")).andExpect(header().string("WWW-Authenticate", "Bearer"));
    }

    /** Старые заголовки личности не заменяют токен ни на одном endpoint'е. */
    @Test
    void legacyIdentityHeadersAreIgnored() throws Exception {
        expectStatus(allProtected().stream()
                .map(r -> r.header("X-Passenger-Id", passenger).header("X-Driver-Id", driver)).toList(),
                null, 401, "UNAUTHENTICATED");
    }

    @Test
    void publicEndpointsWorkWithoutToken() throws Exception {
        mvc.perform(get("/api/v1/cities")).andExpect(status().isOk());
        mvc.perform(get("/api/v1/tariffs").param("city", "BISHKEK")).andExpect(status().isOk());
        mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                        {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andExpect(status().isCreated());
        mvc.perform(get("/api/v1/settlements/preview").param("city", "MOSCOW").param("tariff", "ECONOM")
                .param("price", "699").param("km", "13.5")).andExpect(status().isOk());
        mvc.perform(get("/v3/api-docs")).andExpect(status().isOk())
                .andExpect(jsonPath("$.components.securitySchemes.bearer.scheme").value("bearer"));
    }

    /** Ошибки валидации на открытых endpoint'ах не превращаются в 401 из-за перенаправления на /error. */
    @Test
    void publicEndpointErrorsKeepTheirStatus() throws Exception {
        mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
    }

    /** POST /passengers (регистрация без пароля) удалён: единственный путь — /auth/register. */
    @Test
    void passwordlessRegistrationIsRemoved() throws Exception {
        mvc.perform(post("/api/v1/passengers").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"Айгуль\",\"phone\":\"+996555123456\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/passengers").header("Authorization", auth.admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"Айгуль\",\"phone\":\"+996555123456\"}"))
                .andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM passenger", Long.class)).isEqualTo(1);
    }

    // ------------------------------------------------------------------ чужая роль

    @Test
    void passengerCannotUseDriverOrAdminEndpoints() throws Exception {
        String token = auth.passenger(passenger);
        expectStatus(driverEndpoints(), token, 403, "FORBIDDEN");
        expectStatus(adminEndpoints(), token, 403, "FORBIDDEN");
    }

    @Test
    void driverCannotUsePassengerOrAdminEndpoints() throws Exception {
        String token = auth.driver(driver);
        expectStatus(passengerEndpoints(), token, 403, "FORBIDDEN");
        expectStatus(adminEndpoints(), token, 403, "FORBIDDEN");
    }

    /** Админ — служебная роль, а не «суперпассажир»: у учётки нет пассажира и водителя. */
    @Test
    void adminCannotActAsPassengerOrDriver() throws Exception {
        String token = auth.admin();
        expectStatus(passengerEndpoints(), token, 403, "FORBIDDEN");
        expectStatus(driverEndpoints(), token, 403, "FORBIDDEN");
    }

    @Test
    void tokenOfDeletedAccountIsRejected() throws Exception {
        String token = auth.passenger(passenger);
        mvc.perform(get("/api/v1/orders").header("Authorization", token)).andExpect(status().isOk());
        jdbc.update("DELETE FROM account WHERE passenger_id = ?", passenger);
        mvc.perform(get("/api/v1/orders").header("Authorization", token))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    // ------------------------------------------------------------------ учётка водителя

    private ResultActions createDriverAccount(String token, long driverId, String phone, String password)
            throws Exception {
        return mvc.perform(post("/api/v1/admin/drivers/" + driverId + "/account").header("Authorization", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"%s\",\"password\":\"%s\"}".formatted(phone, password)));
    }

    private String login(String phone, String password) throws Exception {
        String body = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"%s\",\"password\":\"%s\"}".formatted(phone, password)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return "Bearer " + json.readTree(body).get("accessToken").asText();
    }

    /** Полный путь: админ заводит учётку → водитель входит → видит себя, и только себя. */
    @Test
    void adminCreatesDriverAccountAndDriverLogsIn() throws Exception {
        createDriverAccount(auth.admin(), driver, "+996700000001", "driver-pass-1")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.driverId").value(driver))
                .andExpect(jsonPath("$.login").value("+996700000001"))
                .andExpect(jsonPath("$.password").doesNotExist());

        String token = login("+996700000001", "driver-pass-1");
        mvc.perform(get("/api/v1/auth/me").header("Authorization", token))
                .andExpect(jsonPath("$.role").value("DRIVER"))
                .andExpect(jsonPath("$.driverId").value(driver));
        mvc.perform(get("/api/v1/driver/me").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(driver));
        String hash = jdbc.queryForObject("SELECT password_hash FROM account WHERE driver_id = ?", String.class, driver);
        assertThat(hash).startsWith("$2").doesNotContain("driver-pass-1");
    }

    @Test
    void driverAccountConflictsAndErrors() throws Exception {
        String admin = auth.admin();
        long other = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8770, 74.6050);
        createDriverAccount(admin, driver, "+996700000001", "driver-pass-1").andExpect(status().isCreated());

        createDriverAccount(admin, driver, "+996700000002", "driver-pass-1")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DRIVER_HAS_ACCOUNT"));
        createDriverAccount(admin, other, "+996700000001", "driver-pass-1")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("PHONE_TAKEN"));
        createDriverAccount(admin, 999_999, "+996700000003", "driver-pass-1")
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("DRIVER_NOT_FOUND"));
        createDriverAccount(admin, other, "+996700000003", "short")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        createDriverAccount(admin, other, "0700000003", "driver-pass-1")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM account WHERE role = 'DRIVER'", Long.class)).isEqualTo(1);
    }

    /** Двойной клик админа: ровно одна учётка, второй запрос — 409, а не 500. */
    @Test
    void concurrentDriverAccountCreationCreatesOne() throws Exception {
        String admin = auth.admin();
        int n = 4;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Integer>> results = new ArrayList<>();
        try {
            for (int i = 0; i < n; i++) {
                String phone = "+99670000001" + i;
                results.add(pool.submit(() -> {
                    start.await();
                    return createDriverAccount(admin, driver, phone, "driver-pass-1")
                            .andReturn().getResponse().getStatus();
                }));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> f : results) {
                statuses.add(f.get(30, TimeUnit.SECONDS));
            }
            assertThat(statuses).containsOnly(201, 409);
            assertThat(statuses).filteredOn(s -> s == 201).hasSize(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM account WHERE driver_id = ?", Long.class, driver))
                .isEqualTo(1);
    }

    // ------------------------------------------------------------------ администратор из настроек

    private AdminBootstrap bootstrap(String phone, String password) {
        TaksiProperties p = properties;
        TaksiProperties custom = new TaksiProperties(p.route(), p.surge(), p.pickup(), p.quote(), p.dispatch(),
                new TaksiProperties.Auth(p.auth().jwtSecret(), p.auth().tokenTtl(), phone, password,
                        p.auth().loginMaxFailures(), p.auth().loginFailureWindow()), p.rateLimit());
        return new AdminBootstrap(accounts, encoder, custom, clock);
    }

    @Test
    void adminIsCreatedFromSettingsOnceAndCanRunDispatch() throws Exception {
        assertThat(bootstrap(null, null).ensureAdmin()).isFalse();
        assertThat(bootstrap("+70000000000", "admin-pass-1").ensureAdmin()).isTrue();
        assertThat(bootstrap("+70000000000", "another-pass").ensureAdmin()).isFalse();   // пароль не перезаписан

        String token = login("+70000000000", "admin-pass-1");
        mvc.perform(post("/api/v1/dispatch/run").header("Authorization", token)).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM account WHERE role = 'ADMIN'", Long.class)).isEqualTo(1);
    }

    @Test
    void invalidAdminSettingsStopStartup() {
        assertThatThrownBy(() -> bootstrap("+70000000000", null).ensureAdmin()).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> bootstrap("admin", "admin-pass-1").ensureAdmin()).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> bootstrap("+70000000000", "short").ensureAdmin())
                .isInstanceOf(IllegalStateException.class)
                .hasMessageNotContaining("short");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM account", Long.class)).isZero();
    }

    /** Телефон уже занят пассажиром — админ не создаётся и пассажир не получает роль ADMIN. */
    @Test
    void adminPhoneTakenByPassengerIsNotPromoted() throws Exception {
        mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"А\",\"phone\":\"+70000000000\",\"password\":\"passenger-1\"}"))
                .andExpect(status().isCreated());
        assertThat(bootstrap("+70000000000", "admin-pass-1").ensureAdmin()).isFalse();
        assertThat(jdbc.queryForObject("SELECT role FROM account WHERE login = '+70000000000'", String.class))
                .isEqualTo("PASSENGER");
    }

    // ------------------------------------------------------------------ демо-учётки водителей

    @Test
    void demoDriversGetAccountsOnce() throws Exception {
        new ResourceDatabasePopulator(new ClassPathResource("db/demo/R__demo_drivers.sql")).execute(dataSource);
        DemoDriverAccounts demo = new DemoDriverAccounts(jdbc, accounts, encoder, clock);
        assertThat(demo.ensureAccounts()).isEqualTo(21);
        assertThat(demo.ensureAccounts()).isZero();

        String token = login("+996700000001", DemoDriverAccounts.PASSWORD);
        mvc.perform(get("/api/v1/driver/me").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Демо Бишкек 1"));
    }
}
