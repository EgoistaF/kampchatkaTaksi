package ru.taksi.api;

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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Лимит запросов по IP. Риски: перебор одного пароля по многим телефонам (лимит по телефону его не видит),
 * нагрузка BCrypt и записью в БД с одного адреса, неограниченный рост памяти под счётчики.
 * Свои маленькие лимиты — отдельный Spring-контекст с отдельными часами.
 */
@SpringBootTest(properties = {
        "taksi.rate-limit.auth-per-minute=3",
        "taksi.rate-limit.quotes-per-minute=2",
        "taksi.rate-limit.max-clients=100"})
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class RateLimitIntegrationTest {

    private static final String QUOTE = """
            {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}""";

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    MutableClock clock;
    @Autowired
    RateLimitFilter filter;

    /** Каждый тест — в новой минуте и с пустыми счётчиками: состояние фильтра общее для контекста. */
    @BeforeEach
    void setUp() {
        clock.advance(Duration.ofMinutes(2));
        filter.purgeExpired();
        TestDb.clean(jdbc);
    }

    private ResultActions login(String ip, String phone) throws Exception {
        return mvc.perform(post("/api/v1/auth/login").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\",\"password\":\"wrong-password\"}"));
    }

    private ResultActions quote(String ip) throws Exception {
        return mvc.perform(post("/api/v1/quotes").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(QUOTE));
    }

    /** Перебор по разным телефонам с одного адреса упирается в лимит адреса. */
    @Test
    void authRequestsAreLimitedPerIpAcrossPhones() throws Exception {
        for (int i = 0; i < 3; i++) {
            login("10.0.0.1", "+99655500000" + i).andExpect(status().isUnauthorized());
        }
        login("10.0.0.1", "+996555000009")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"))
                .andExpect(header().exists("Retry-After"));
        login("10.0.0.2", "+996555000009").andExpect(status().isUnauthorized());   // другой адрес не затронут
        // отклонённый запрос не дошёл до проверки пароля и не записал неудачу: 3 + 1 с другого адреса
        assertThat(jdbc.queryForObject("SELECT count(*) FROM login_failure", Long.class)).isEqualTo(4);
    }

    /** Регистрация — тоже BCrypt, общий счётчик с входом. */
    @Test
    void registerSharesAuthLimit() throws Exception {
        login("10.0.1.1", "+996555000001");
        login("10.0.1.1", "+996555000002");
        mvc.perform(post("/api/v1/auth/register").with(r -> { r.setRemoteAddr("10.0.1.1"); return r; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"А\",\"phone\":\"+996555000003\",\"password\":\"password-1\"}"))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/v1/auth/register").with(r -> { r.setRemoteAddr("10.0.1.1"); return r; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"Б\",\"phone\":\"+996555000004\",\"password\":\"password-1\"}"))
                .andExpect(status().isTooManyRequests());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM passenger", Long.class)).isEqualTo(1);
    }

    @Test
    void limitResetsInNextMinute() throws Exception {
        quote("10.0.2.1").andExpect(status().isCreated());
        quote("10.0.2.1").andExpect(status().isCreated());
        quote("10.0.2.1").andExpect(status().isTooManyRequests());
        clock.advance(Duration.ofMinutes(1));
        quote("10.0.2.1").andExpect(status().isCreated());
    }

    /** Лимиты входа и цены независимы; прочие endpoint'ы не ограничиваются. */
    @Test
    void bucketsAreIndependentAndOtherEndpointsAreNotLimited() throws Exception {
        quote("10.0.3.1");
        quote("10.0.3.1");
        quote("10.0.3.1").andExpect(status().isTooManyRequests());
        login("10.0.3.1", "+996555000001").andExpect(status().isUnauthorized());
        for (int i = 0; i < 10; i++) {
            mvc.perform(get("/api/v1/cities").with(r -> { r.setRemoteAddr("10.0.3.1"); return r; }))
                    .andExpect(status().isOk());
        }
    }

    /** Один клиент IPv6 владеет целой сетью /64 — смена адреса внутри неё лимит не обходит. */
    @Test
    void ipv6IsLimitedPerSlash64() throws Exception {
        quote("2001:db8:1:2::1").andExpect(status().isCreated());
        quote("2001:db8:1:2:ffff::2").andExpect(status().isCreated());
        quote("[2001:db8:1:2::3]").andExpect(status().isTooManyRequests());
        quote("2001:db8:1:3::1").andExpect(status().isCreated());   // соседняя сеть /64 — другой клиент
    }

    /** Память ограничена: при переполнении новые адреса получают 429, известные — обслуживаются. */
    @Test
    void trackedClientsAreBounded() throws Exception {
        for (int i = 0; i < 100; i++) {
            login("10.1." + (i / 250) + "." + (i % 250), "+996555000001");
        }
        assertThat(filter.trackedClients()).isEqualTo(100);
        login("10.9.9.9", "+996555000001").andExpect(status().isTooManyRequests());
        assertThat(filter.trackedClients()).isEqualTo(100);

        clock.advance(Duration.ofMinutes(1));   // прошлые минуты вытесняются при следующем переполнении
        login("10.9.9.9", "+996555000002").andExpect(status().isUnauthorized());
        assertThat(filter.trackedClients()).isEqualTo(1);
    }

    @Test
    void clientKeyNormalization() {
        assertThat(RateLimitFilter.clientKey("192.168.1.5")).isEqualTo("192.168.1.5");
        assertThat(RateLimitFilter.clientKey("2001:db8::1")).isEqualTo(RateLimitFilter.clientKey("2001:0db8:0:0::ffff"));
        assertThat(RateLimitFilter.clientKey("fe80::1%en0")).isEqualTo(RateLimitFilter.clientKey("fe80::2"));
        assertThat(RateLimitFilter.clientKey(null)).isEqualTo("unknown");
    }
}
