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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Общие учётки демо-стенда (taksi.auth.demo-accounts-locked=true, как в application-demo.yml).
 * Риск: посетитель публичного стенда меняет общий пароль демо-водителя или демо-админа — вход ломается у всех.
 */
@SpringBootTest(properties = {"taksi.auth.demo-accounts-locked=true", "taksi.auth.admin-phone=+70000000000",
        "taksi.auth.admin-password=demo-admin-pass"})
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class DemoAccountLockIntegrationTest {

    private static final String DEMO_PHONE = DemoDriverAccounts.PHONES.get("Демо Водитель 1");
    private static final String PASSWORD = "correct-horse-1";

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ObjectMapper json;
    @Autowired
    MutableClock clock;
    @Autowired
    SharedDemoAccounts shared;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
    }

    /** Учётка с телефоном демо-водителя: регистрация пассажиром — самый короткий путь получить её с паролем. */
    private String register(String phone) throws Exception {
        String body = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON).content("""
                        {"fullName":"Тест","phone":"%s","password":"%s"}""".formatted(phone, PASSWORD)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return "Bearer " + json.readTree(body).get("accessToken").asText();
    }

    private ResultActions changePassword(String token) throws Exception {
        return mvc.perform(post("/api/v1/auth/password").header("Authorization", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"%s\",\"newPassword\":\"correct-horse-2\"}".formatted(PASSWORD)));
    }

    @Test
    void sharedDemoAccountCannotChangePassword() throws Exception {
        String token = register(DEMO_PHONE);
        String before = jdbc.queryForObject("SELECT password_hash FROM account WHERE login = ?", String.class, DEMO_PHONE);

        changePassword(token)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEMO_ACCOUNT_LOCKED"));

        assertThat(jdbc.queryForObject("SELECT password_hash FROM account WHERE login = ?", String.class, DEMO_PHONE))
                .isEqualTo(before);
        Long failures = jdbc.queryForObject("SELECT count(*) FROM login_failure", Long.class);
        assertThat(failures).isZero();   // отказ не тратит попытки ввода пароля
    }

    /** Ограничение касается только общих учёток — обычные пользователи стенда меняют пароль как раньше. */
    @Test
    void regularAccountStillChangesPassword() throws Exception {
        changePassword(register("+996555777002")).andExpect(status().isOk());
    }

    @Test
    void demoAdminPhoneIsShared() {
        assertThat(shared.isShared("+70000000000")).isTrue();
        assertThat(shared.isShared(DEMO_PHONE)).isTrue();
        assertThat(shared.isShared("+996555777002")).isFalse();
    }
}
