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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Чат заказа: участники переписываются, посторонние не видят чужой чат, закрытый заказ — без новых сообщений. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class ChatIntegrationTest {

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
    }

    private ResultActions send(String path, String token, String text) throws Exception {
        return mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(java.util.Map.of("text", text))));
    }

    private String passengerPath() { return "/api/v1/orders/" + order + "/messages"; }
    private String driverPath() { return "/api/v1/driver/orders/" + order + "/messages"; }

    /** Happy path: пассажир и водитель видят переписку друг друга по порядку, опрос after отдаёт только новые. */
    @Test
    void passengerAndDriverExchangeMessages() throws Exception {
        orders.assignDriver(order, driver);
        send(passengerPath(), auth.passenger(passenger), "  Выхожу  ").andExpect(status().isCreated())
                .andExpect(jsonPath("$.from").value("PASSENGER")).andExpect(jsonPath("$.text").value("Выхожу"));
        String reply = send(driverPath(), auth.driver(driver), "Жду у входа").andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long replyId = json.readTree(reply).get("id").asLong();

        mvc.perform(get(driverPath()).header("Authorization", auth.driver(driver)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].text").value("Выхожу"))
                .andExpect(jsonPath("$[1].from").value("DRIVER"));
        mvc.perform(get(passengerPath() + "?after=" + replyId).header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
    }

    /** IDOR: чужой пассажир и неназначенный водитель получают 404 и не могут ни читать, ни писать. */
    @Test
    void outsidersCannotReadOrWrite() throws Exception {
        orders.assignDriver(order, driver);
        send(passengerPath(), auth.passenger(passenger), "секрет").andExpect(status().isCreated());

        mvc.perform(get(passengerPath()).header("Authorization", auth.passenger(otherPassenger)))
                .andExpect(status().isNotFound());
        send(passengerPath(), auth.passenger(otherPassenger), "привет").andExpect(status().isNotFound());
        mvc.perform(get(driverPath()).header("Authorization", auth.driver(otherDriver)))
                .andExpect(status().isNotFound());
        send(driverPath(), auth.driver(otherDriver), "привет").andExpect(status().isNotFound());
        // роль не та: водитель по пассажирскому пути
        mvc.perform(get(passengerPath()).header("Authorization", auth.driver(driver))).andExpect(status().isForbidden());
        mvc.perform(get(passengerPath())).andExpect(status().isUnauthorized());
    }

    /** Пока водитель не назначен и после завершения писать нельзя; история при этом читается. */
    @Test
    void chatIsClosedWithoutDriver() throws Exception {
        send(passengerPath(), auth.passenger(passenger), "есть кто?")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CHAT_CLOSED"));

        orders.assignDriver(order, driver);
        send(passengerPath(), auth.passenger(passenger), "Выхожу").andExpect(status().isCreated());
        mvc.perform(post("/api/v1/orders/" + order + "/cancel").header("Authorization", auth.passenger(passenger)))
                .andExpect(status().isOk());

        send(passengerPath(), auth.passenger(passenger), "ещё").andExpect(status().isConflict());
        mvc.perform(get(passengerPath()).header("Authorization", auth.passenger(passenger)))
                .andExpect(jsonPath("$.length()").value(1));
    }

    /** Границы текста: пустое и длиннее 500 символов — 400, ровно 500 — можно. */
    @Test
    void validatesTextLength() throws Exception {
        orders.assignDriver(order, driver);
        String p = auth.passenger(passenger);
        send(passengerPath(), p, "   ").andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        send(passengerPath(), p, "я".repeat(501)).andExpect(status().isBadRequest());
        send(passengerPath(), p, "я".repeat(500)).andExpect(status().isCreated());
    }

    /** Потолок на заказ: 201-е сообщение отклоняется — один клиент не забьёт базу. */
    @Test
    void limitsMessagesPerOrder() throws Exception {
        orders.assignDriver(order, driver);
        jdbc.update("""
                INSERT INTO order_message (order_id, sender, text, created_at)
                SELECT ?, 'PASSENGER', 'm' || g, now() FROM generate_series(1, ?) g""", order, ChatService.MAX_MESSAGES_PER_ORDER);
        send(driverPath(), auth.driver(driver), "ещё одно")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CHAT_LIMIT"));
    }
}
