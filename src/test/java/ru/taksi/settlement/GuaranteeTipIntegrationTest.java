package ru.taksi.settlement;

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
import ru.taksi.order.OrderAction;
import ru.taksi.order.OrderService;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Гарантия подачи и чаевые на реальной БД: кто платит скидку, куда идут чаевые, повторы и чужие заказы. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class GuaranteeTipIntegrationTest {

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
        String quote = json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                        {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        order = UUID.fromString(json.readTree(mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                        .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", "k1")
                        .content("{\"quoteId\":\"" + quote + "\"}"))
                .andReturn().getResponse().getContentAsString()).get("id").asText());
        orders.assignDriver(order, driver);
        orders.driverAction(driver, order, OrderAction.ACCEPT);
    }

    private void finishAfter(Duration pickup) {
        clock.advance(pickup);
        orders.driverAction(driver, order, OrderAction.ARRIVE);
        orders.driverAction(driver, order, OrderAction.START);
        orders.driverAction(driver, order, OrderAction.COMPLETE);
    }

    private ResultActions tip(long passengerId, String amount) throws Exception {
        return mvc.perform(post("/api/v1/orders/" + order + "/tip").header("Authorization", auth.passenger(passengerId))
                .contentType(MediaType.APPLICATION_JSON).content("{\"amount\":" + amount + "}"));
    }

    private Map<String, Object> settlement() {
        return jdbc.queryForMap("SELECT amount, service_fee, driver_net, guarantee_discount, tip FROM ride_settlement WHERE order_id = ?", order);
    }

    /** Опоздание сильнее обещанного: пассажир платит на 10% меньше, разницу оплачивает сервис, водитель не теряет. */
    @Test
    void lateArrivalGivesDiscountPaidByService() throws Exception {
        mvc.perform(get("/api/v1/orders/" + order).header("Authorization", auth.passenger(passenger)))
                .andExpect(jsonPath("$.guarantee.pickupDeadline").isNotEmpty())
                .andExpect(jsonPath("$.guarantee.discount").value(0));
        finishAfter(Duration.ofMinutes(7));   // прогноз ~10 с + 5 мин запаса

        mvc.perform(get("/api/v1/orders/" + order).header("Authorization", auth.passenger(passenger)))
                .andExpect(jsonPath("$.guarantee.discount").value(12))   // 10% от 116 = 11,6 → 12
                .andExpect(jsonPath("$.total").value(104));
        Map<String, Object> s = settlement();
        assertThat((BigDecimal) s.get("amount")).isEqualByComparingTo("104");
        assertThat((BigDecimal) s.get("guarantee_discount")).isEqualByComparingTo("12");
        assertThat((BigDecimal) s.get("service_fee")).isEqualByComparingTo("6.56");   // 18,56 − 12

        // доход водителя — как если бы скидки не было: независимый расчёт от полной цены 116 по тем же ставкам
        Map<String, Object> r = jdbc.queryForMap("SELECT service_rate, park_rate, income_tax_rate, social_rate, fuel_km, fuel_cost_per_km"
                + " FROM ride_settlement WHERE order_id = ?", order);
        BigDecimal fullNet = SettlementCalculator.calculate(new SettlementCalculator.Input(new BigDecimal("116"),
                (BigDecimal) r.get("service_rate"), (BigDecimal) r.get("park_rate"), (BigDecimal) r.get("income_tax_rate"),
                (BigDecimal) r.get("social_rate"), (BigDecimal) r.get("fuel_km"), (BigDecimal) r.get("fuel_cost_per_km"))).driverNet();
        assertThat((BigDecimal) s.get("driver_net")).isEqualByComparingTo(fullNet);
    }

    @Test
    void onTimeArrivalHasNoDiscount() throws Exception {
        finishAfter(Duration.ofMinutes(2));
        assertThat((BigDecimal) settlement().get("guarantee_discount")).isEqualByComparingTo("0");
        assertThat((BigDecimal) settlement().get("amount")).isEqualByComparingTo("116");
    }

    /** Чаевые — отдельной строкой, без удержаний: доход за поездку не меняется, в заработке видны чаевые. */
    @Test
    void tipGoesFullyToDriver() throws Exception {
        finishAfter(Duration.ofMinutes(2));
        BigDecimal net = (BigDecimal) settlement().get("driver_net");
        tip(passenger, "20").andExpect(status().isOk()).andExpect(jsonPath("$.tip").value(20));
        tip(passenger, "20").andExpect(status().isOk());                                   // повтор после обрыва сети
        tip(passenger, "30").andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("TIP_ALREADY_SET"));

        assertThat((BigDecimal) settlement().get("tip")).isEqualByComparingTo("20");
        assertThat((BigDecimal) settlement().get("driver_net")).isEqualByComparingTo(net);
        clock.advance(Duration.ofMinutes(1));   // период заработка — [from, now), поездка должна быть раньше «сейчас»
        mvc.perform(get("/api/v1/driver/earnings").header("Authorization", auth.driver(driver)))
                .andExpect(jsonPath("$.totals[0].tips").value(20));
        mvc.perform(get("/api/v1/driver/orders/" + order + "/settlement").header("Authorization", auth.driver(driver)))
                .andExpect(jsonPath("$.tip").value(20));
    }

    @Test
    void tipRules() throws Exception {
        tip(passenger, "20").andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("TIP_NOT_ALLOWED"));   // поездка не завершена
        finishAfter(Duration.ofMinutes(2));
        tip(other, "20").andExpect(status().isNotFound());                                   // чужой заказ
        tip(passenger, "0.5").andExpect(status().isUnprocessableEntity());
        tip(passenger, "117").andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("TIP_OUT_OF_RANGE"));
        tip(passenger, "116").andExpect(status().isOk());                                    // граница — цена поездки
    }

    @Test
    void tipWindowIs24Hours() throws Exception {
        finishAfter(Duration.ofMinutes(2));
        clock.advance(Duration.ofHours(25));
        tip(passenger, "20").andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("TIP_NOT_ALLOWED"));
    }
}
