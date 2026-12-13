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

import java.math.BigDecimal;
import java.time.Duration;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Платное ожидание на реальной БД: начисление при START, попадание в итог и в расчёт водителя. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class WaitingIntegrationTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
    TestAuth auth;
    long passenger;
    long driver;
    long otherDriver;
    UUID order;
    BigDecimal price;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
        driver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
        otherDriver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8770, 74.6050);
        String quote = json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        var created = json.readTree(mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                        .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", "k1")
                        .content("{\"quoteId\":\"" + quote + "\"}"))
                .andReturn().getResponse().getContentAsString());
        order = UUID.fromString(created.get("id").asText());
        price = created.get("price").decimalValue();
    }

    private ResultActions act(long driverId, String action) throws Exception {
        return mvc.perform(post("/api/v1/driver/orders/" + order + "/" + action).header("Authorization", auth.driver(driverId)));
    }

    private void arrive(long driverId) throws Exception {
        orders.assignDriver(order, driverId);
        act(driverId, "accept").andExpect(status().isOk());
        act(driverId, "arrive").andExpect(status().isOk())
                .andExpect(jsonPath("$.waiting.freeMinutes").value(2))
                .andExpect(jsonPath("$.waiting.ratePerMinute").value(3.7))
                .andExpect(jsonPath("$.waiting.fee").value(0));
    }

    /** 4 мин 30 с ожидания в Эконом Бишкек: 3 платные минуты × 3,7 = 11 сом — в итоге заказа и в расчёте водителя. */
    @Test
    void paidWaitingIsAddedToTotalAndSettlement() throws Exception {
        arrive(driver);
        clock.advance(Duration.ofSeconds(270));
        act(driver, "start").andExpect(status().isOk())
                .andExpect(jsonPath("$.waiting.fee").value(11))
                .andExpect(jsonPath("$.price").value(price))                    // старое поле не изменилось
                .andExpect(jsonPath("$.total").value(price.add(BigDecimal.valueOf(11))));
        act(driver, "complete").andExpect(status().isOk());

        BigDecimal amount = jdbc.queryForObject("SELECT amount FROM ride_settlement WHERE order_id = ?", BigDecimal.class, order);
        assertThat(amount).isEqualByComparingTo(price.add(BigDecimal.valueOf(11)));
    }

    /** Граница: ровно 2 минуты — бесплатно. */
    @Test
    void twoMinutesAreFree() throws Exception {
        arrive(driver);
        clock.advance(Duration.ofMinutes(2));
        act(driver, "start").andExpect(jsonPath("$.waiting.fee").value(0)).andExpect(jsonPath("$.total").value(price));
    }

    /** Водитель на месте отменил: следующему водителю ожидание считается заново, старое время не переносится. */
    @Test
    void driverCancelResetsWaiting() throws Exception {
        arrive(driver);
        clock.advance(Duration.ofMinutes(10));
        act(driver, "cancel").andExpect(status().isOk()).andExpect(jsonPath("$.waiting").isEmpty());

        arrive(otherDriver);
        clock.advance(Duration.ofMinutes(1));
        act(otherDriver, "start").andExpect(jsonPath("$.waiting.fee").value(0));
    }

    /** Пассажир видит ожидание в своём заказе (для таймера на экране). */
    @Test
    void passengerSeesWaiting() throws Exception {
        arrive(driver);
        mvc.perform(get("/api/v1/orders/" + order).header("Authorization", auth.passenger(passenger)))
                .andExpect(jsonPath("$.waiting.arrivedAt").isNotEmpty())
                .andExpect(jsonPath("$.total").value(price));
    }
}
