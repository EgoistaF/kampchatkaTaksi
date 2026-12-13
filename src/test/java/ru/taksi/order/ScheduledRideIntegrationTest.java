package ru.taksi.order;

import com.fasterxml.jackson.databind.JsonNode;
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
import ru.taksi.dispatch.DispatchService;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Поездка на время: подбор и автоотмена ждут начала поиска, ранний приезд водителя не платный. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class ScheduledRideIntegrationTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
    @Autowired DispatchService dispatch;
    TestAuth auth;
    long passenger;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
    }

    private ResultActions schedule(Duration ahead) throws Exception {
        String quote = json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                        {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        String at = ahead == null ? "" : ",\"scheduledAt\":\"" + clock.instant().plus(ahead) + "\"";
        return mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", UUID.randomUUID().toString())
                .content("{\"quoteId\":\"" + quote + "\"" + at + "}"));
    }

    private UUID scheduledInAnHour() throws Exception {
        JsonNode o = json.readTree(schedule(Duration.ofHours(1)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("SEARCHING"))
                .andReturn().getResponse().getContentAsString());
        assertThat(Instant.parse(o.get("searchFrom").asText())).isEqualTo(clock.instant().plus(Duration.ofMinutes(45)));
        return UUID.fromString(o.get("id").asText());
    }

    private String orderStatus(UUID id) {
        return jdbc.queryForObject("SELECT status FROM ride_order WHERE id = ?", String.class, id);
    }

    /** Свободная машина рядом не забирает заказ на через час — подбор начинается за 15 минут. */
    @Test
    void dispatchWaitsForSearchWindow() throws Exception {
        TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
        UUID id = scheduledInAnHour();
        dispatch.runRound();
        assertThat(orderStatus(id)).isEqualTo("SEARCHING");
        clock.advance(Duration.ofMinutes(45));
        dispatch.runRound();
        assertThat(orderStatus(id)).isEqualTo("DRIVER_ASSIGNED");
    }

    /** Регрессия риска: без поправки заказ отменился бы как «водитель не найден» через 5 минут после оформления. */
    @Test
    void searchTimeoutCountsFromSearchStart() throws Exception {
        UUID id = scheduledInAnHour();   // водителей нет вообще
        clock.advance(Duration.ofMinutes(30));
        dispatch.runRound();
        assertThat(orderStatus(id)).isEqualTo("SEARCHING");
        clock.advance(Duration.ofMinutes(21));   // начало поиска + 6 минут
        dispatch.runRound();
        assertThat(orderStatus(id)).isEqualTo("CANCELLED");
    }

    /** Водитель приехал на 10 минут раньше: ожидание считается с назначенного времени, не с прибытия. */
    @Test
    void earlyArrivalIsNotPaidWaiting() throws Exception {
        long driver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
        UUID id = scheduledInAnHour();
        clock.advance(Duration.ofMinutes(45));
        orders.assignDriver(id, driver);
        orders.driverAction(driver, id, OrderAction.ACCEPT);
        clock.advance(Duration.ofMinutes(5));    // за 10 минут до подачи
        orders.driverAction(driver, id, OrderAction.ARRIVE);
        clock.advance(Duration.ofMinutes(11));   // через минуту после назначенного времени
        OrderDtos.OrderResponse started = orders.driverAction(driver, id, OrderAction.START);
        assertThat(started.waiting().fee()).isEqualByComparingTo("0");
        assertThat(started.guarantee().pickupDeadline()).isEqualTo(TestClockConfig.T0.plus(Duration.ofMinutes(65)));
    }

    @Test
    void scheduleWindowIsValidated() throws Exception {
        schedule(Duration.ofMinutes(10)).andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("INVALID_SCHEDULE"));
        schedule(Duration.ofDays(8)).andExpect(status().isUnprocessableEntity());
        schedule(null).andExpect(status().isCreated()).andExpect(jsonPath("$.scheduledAt").isEmpty());   // «сейчас» — как раньше
    }
}
