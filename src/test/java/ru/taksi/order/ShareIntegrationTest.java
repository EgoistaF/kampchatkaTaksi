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
import ru.taksi.auth.JwtTokens;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import java.time.Duration;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Ссылка «поделиться поездкой»: видно водителя без входа, нет лишних данных, чужой заказ не расшарить. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class ShareIntegrationTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
    TestAuth auth;
    long passenger;
    long other;
    long driver;
    UUID order;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
        other = TestDb.insertPassenger(jdbc, "+996555000002");
        driver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
        jdbc.update("UPDATE driver SET car_model = 'Kia K5', car_color = 'чёрная', car_plate = '01KG 789 ABC' WHERE id = ?", driver);
        String quote = json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                        {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        order = UUID.fromString(json.readTree(mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                        .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", "k1")
                        .content("{\"quoteId\":\"" + quote + "\",\"boardingPin\":true}"))
                .andReturn().getResponse().getContentAsString()).get("id").asText());
    }

    private String share() throws Exception {
        return json.readTree(mvc.perform(post("/api/v1/orders/" + order + "/share").header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("token").asText();
    }

    /** Happy path: по ссылке без входа видны водитель, машина и его координаты; нет цены, телефонов и PIN. */
    @Test
    void anyoneWithLinkSeesDriverButNoPrivateData() throws Exception {
        String token = share();
        assertThat(token).hasSize(43);
        assertThat(share()).isEqualTo(token);   // повтор — та же ссылка
        orders.assignDriver(order, driver);

        String body = mvc.perform(get("/api/v1/shared/" + token))   // без Authorization
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.driverName").value("Тест Водитель"))
                .andExpect(jsonPath("$.car.plate").value("01KG 789 ABC"))
                .andExpect(jsonPath("$.driverLocation.lat").value(42.876))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("price", "total", "boardingPin", "phone", "+996");
    }

    @Test
    void unknownOrRevokedLinkIs404() throws Exception {
        mvc.perform(get("/api/v1/shared/" + "x".repeat(43))).andExpect(status().isNotFound());
        String token = share();
        mvc.perform(delete("/api/v1/orders/" + order + "/share").header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/shared/" + token)).andExpect(status().isNotFound());
    }

    /** IDOR: чужой пассажир не может расшарить или отозвать чужую поездку. */
    @Test
    void outsiderCannotShareOrRevoke() throws Exception {
        mvc.perform(post("/api/v1/orders/" + order + "/share").header("Authorization", auth.passenger(other)))
                .andExpect(status().isNotFound());
        String token = share();
        mvc.perform(delete("/api/v1/orders/" + order + "/share").header("Authorization", auth.passenger(other)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/shared/" + token)).andExpect(status().isOk());
        mvc.perform(post("/api/v1/orders/" + order + "/share")).andExpect(status().isUnauthorized());
    }

    /** После поездки ссылка показывает итог ещё 30 минут, потом гаснет; завершённой поездкой новую не создать. */
    @Test
    void linkExpiresAfterRide() throws Exception {
        String token = share();
        mvc.perform(post("/api/v1/orders/" + order + "/cancel").header("Authorization", auth.passenger(passenger)));
        mvc.perform(get("/api/v1/shared/" + token)).andExpect(jsonPath("$.status").value("CANCELLED"))
                .andExpect(jsonPath("$.driverLocation").isEmpty());
        clock.advance(Duration.ofMinutes(31));
        mvc.perform(get("/api/v1/shared/" + token)).andExpect(status().isNotFound());
        mvc.perform(post("/api/v1/orders/" + order + "/share").header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SHARE_UNAVAILABLE"));
    }
}
