package ru.taksi.order;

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
import ru.taksi.auth.JwtTokens;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import java.util.UUID;

import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Телефоны для звонка. Риски: реальный номер виден постороннему (IDOR), водителю, который ещё может отказаться,
 * или остаётся доступен после поездки.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class ContactIntegrationTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
    TestAuth auth;

    long passenger;
    long otherPassenger;
    long driver;
    long otherDriver;
    UUID order;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
        otherPassenger = TestDb.insertPassenger(jdbc, "+996555000002");
        driver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
        otherDriver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8770, 74.6050);
        String quote = json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        order = UUID.fromString(json.readTree(mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                        .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", "k1")
                        .content("{\"quoteId\":\"" + quote + "\"}"))
                .andReturn().getResponse().getContentAsString()).get("id").asText());
        // телефон водителя — логин его учётки
        jdbc.update("INSERT INTO account (login, password_hash, role, driver_id, created_at) "
                + "VALUES ('+996700111222', 'not-a-bcrypt-hash', 'DRIVER', ?, now())", driver);
    }

    private ResultActions passengerAsks(long who) throws Exception {
        return mvc.perform(get("/api/v1/orders/" + order + "/contact").header("Authorization", auth.passenger(who)));
    }

    private ResultActions driverAsks(long who) throws Exception {
        return mvc.perform(get("/api/v1/driver/orders/" + order + "/contact").header("Authorization", auth.driver(who)));
    }

    private void driverDoes(String action) throws Exception {
        mvc.perform(post("/api/v1/driver/orders/" + order + "/" + action).header("Authorization", auth.driver(driver))
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isOk());
    }

    private void expectUnavailable() throws Exception {
        passengerAsks(passenger).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CONTACT_UNAVAILABLE"));
        driverAsks(driver).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CONTACT_UNAVAILABLE"));
    }

    private void expectAvailable() throws Exception {
        passengerAsks(passenger).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Тест Водитель"))
                .andExpect(jsonPath("$.phone").value("+996700111222"));
        driverAsks(driver).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Тест"))
                .andExpect(jsonPath("$.phone").value("+996555000001"));
    }

    /** Номера открыты только между «принял» и «завершил»: в поиске, на предложении и после поездки — 409. */
    @Test
    void phonesAreVisibleOnlyDuringTheRide() throws Exception {
        passengerAsks(passenger).andExpect(status().isConflict());   // SEARCHING: водителя ещё нет

        orders.assignDriver(order, driver);
        expectUnavailable();   // DRIVER_ASSIGNED: водитель может отказаться — номера пассажира не видит

        driverDoes("accept");
        expectAvailable();     // DRIVER_EN_ROUTE
        driverDoes("arrive");
        expectAvailable();     // DRIVER_ARRIVED
        driverDoes("start");
        expectAvailable();     // IN_PROGRESS
        driverDoes("complete");
        expectUnavailable();   // COMPLETED: в истории номеров нет
    }

    @Test
    void cancelledOrderHidesPhones() throws Exception {
        orders.assignDriver(order, driver);
        driverDoes("accept");
        mvc.perform(post("/api/v1/orders/" + order + "/cancel").header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isOk());
        expectUnavailable();
    }

    /** IDOR: чужой пассажир и не назначенный водитель получают 404, даже во время поездки. */
    @Test
    void strangersGetNotFound() throws Exception {
        orders.assignDriver(order, driver);
        driverDoes("accept");
        passengerAsks(otherPassenger).andExpect(status().isNotFound()).andExpect(jsonPath("$.phone").doesNotExist());
        driverAsks(otherDriver).andExpect(status().isNotFound()).andExpect(jsonPath("$.phone").doesNotExist());
        mvc.perform(get("/api/v1/orders/" + order + "/contact").header("Authorization", auth.driver(driver)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/driver/orders/" + order + "/contact").header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/orders/" + order + "/contact")).andExpect(status().isUnauthorized());
    }

    /** Водитель без учётки (заведён в БД напрямую): имя есть, телефона нет — кнопка звонка не показывается. */
    @Test
    void driverWithoutAccountHasNullPhone() throws Exception {
        orders.assignDriver(order, otherDriver);
        jdbc.update("UPDATE ride_order SET status = 'DRIVER_EN_ROUTE' WHERE id = ?", order);
        passengerAsks(passenger).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Тест Водитель"))
                .andExpect(jsonPath("$.phone").value(nullValue()));
    }
}
