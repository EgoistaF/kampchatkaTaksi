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
import ru.taksi.api.DomainException;
import ru.taksi.auth.JwtTokens;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Заказ для другого человека и PIN посадки: PIN видит только заказчик, без верного PIN поездку не начать. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class RiderPinIntegrationTest {

    private static final String RIDER = "{\"name\":\"Айша\",\"phone\":\"+996555777888\"}";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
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

    private JsonNode create(String extra) throws Exception {
        String quote = json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                        {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        return json.readTree(postOrder("{\"quoteId\":\"" + quote + "\"" + extra + "}")
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions postOrder(String body) throws Exception {
        return mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", UUID.randomUUID().toString())
                .content(body));
    }

    private UUID arrived(JsonNode order) throws Exception {
        UUID id = UUID.fromString(order.get("id").asText());
        orders.assignDriver(id, driver);
        orders.driverAction(driver, id, OrderAction.ACCEPT);
        orders.driverAction(driver, id, OrderAction.ARRIVE);
        return id;
    }

    private ResultActions start(UUID id, String pin) throws Exception {
        var req = post("/api/v1/driver/orders/" + id + "/start").header("Authorization", auth.driver(driver));
        if (pin != null) {
            req.contentType(MediaType.APPLICATION_JSON).content("{\"pin\":\"" + pin + "\"}");
        }
        return mvc.perform(req);
    }

    /** Заказ для другого: PIN включается сам; заказчик видит PIN, водитель — только кто поедет. */
    @Test
    void riderOrderGetsPinVisibleOnlyToCustomer() throws Exception {
        JsonNode o = create(",\"rider\":" + RIDER);
        assertThat(o.get("pinRequired").asBoolean()).isTrue();
        assertThat(o.get("boardingPin").asText()).matches("[0-9]{4}");
        assertThat(o.get("rider").get("name").asText()).isEqualTo("Айша");

        UUID id = arrived(o);
        mvc.perform(get("/api/v1/driver/orders/current").header("Authorization", auth.driver(driver)))
                .andExpect(jsonPath("$.rider.phone").value("+996555777888"))
                .andExpect(jsonPath("$.pinRequired").value(true))
                .andExpect(jsonPath("$.boardingPin").isEmpty());
        mvc.perform(get("/api/v1/orders/" + id).header("Authorization", auth.passenger(passenger)))
                .andExpect(jsonPath("$.boardingPin").value(o.get("boardingPin").asText()));
    }

    @Test
    void correctPinStartsRide() throws Exception {
        JsonNode o = create(",\"boardingPin\":true");
        UUID id = arrived(o);
        start(id, o.get("boardingPin").asText()).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("IN_PROGRESS"));
        start(id, null).andExpect(status().isOk());   // повтор после обрыва сети — не ошибка
    }

    /** Без PIN или с неверным — поездка не начинается, попытка засчитана (переживает откат ответа с ошибкой). */
    @Test
    void wrongPinIsRejectedAndCounted() throws Exception {
        JsonNode o = create(",\"boardingPin\":true");
        UUID id = arrived(o);
        String wrong = o.get("boardingPin").asText().equals("0000") ? "1111" : "0000";
        start(id, null).andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("WRONG_PIN"));
        start(id, wrong).andExpect(status().isUnprocessableEntity());
        assertThat(jdbc.queryForObject("SELECT pin_attempts FROM ride_order WHERE id = ?", Integer.class, id)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT status FROM ride_order WHERE id = ?", String.class, id)).isEqualTo("DRIVER_ARRIVED");
    }

    /** Перебор: после 5 неверных попыток даже верный PIN не принимается. */
    @Test
    void pinLocksAfterFiveAttempts() throws Exception {
        JsonNode o = create(",\"boardingPin\":true");
        UUID id = arrived(o);
        String pin = o.get("boardingPin").asText();
        String wrong = pin.equals("0000") ? "1111" : "0000";
        for (int i = 1; i < OrderService.MAX_PIN_ATTEMPTS; i++) {
            start(id, wrong).andExpect(status().isUnprocessableEntity());
        }
        start(id, wrong).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("PIN_LOCKED"));   // 5-я — блокировка
        start(id, pin).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("PIN_LOCKED"));
    }

    /** Обход через сервисный метод без PIN закрыт. */
    @Test
    void plainStartIsRefusedForPinOrder() throws Exception {
        UUID id = arrived(create(",\"boardingPin\":true"));
        assertThatThrownBy(() -> orders.driverAction(driver, id, OrderAction.START))
                .isInstanceOf(DomainException.class).hasMessageContaining("PIN");
    }

    /** Без PIN всё как раньше: старый клиент шлёт start без тела. */
    @Test
    void orderWithoutPinStartsWithoutBody() throws Exception {
        JsonNode o = create("");
        assertThat(o.get("pinRequired").asBoolean()).isFalse();
        assertThat(o.get("boardingPin").isNull()).isTrue();
        start(arrived(o), null).andExpect(status().isOk());
    }

    @Test
    void validatesRider() throws Exception {
        postOrder("{\"quoteId\":\"" + UUID.randomUUID() + "\",\"rider\":{\"name\":\"Айша\",\"phone\":\"8-555\"}}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        postOrder("{\"quoteId\":\"" + UUID.randomUUID() + "\",\"rider\":{\"name\":\" \",\"phone\":\"+996555777888\"}}")
                .andExpect(status().isBadRequest());
    }
}
