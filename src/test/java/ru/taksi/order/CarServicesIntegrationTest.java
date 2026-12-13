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

/** Автоуслуги: трезвый водитель, помощь на дороге (одна точка), эвакуатор — цены, обязательные данные машины. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class CarServicesIntegrationTest {

    private static final String A = "{\"lat\":42.8765,\"lon\":74.6037}";
    private static final String B = "{\"lat\":42.8559,\"lon\":74.5860}";
    private static final String CAR = "{\"model\":\"Toyota Prius\",\"plate\":\"01kg 555 abc\",\"transmission\":\"AUTO\"}";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
    TestAuth auth;
    long passenger;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
    }

    private ResultActions quote(String tariff, String to) throws Exception {
        String body = "{\"from\":" + A + (to == null ? "" : ",\"to\":" + to) + ",\"tariff\":\"" + tariff + "\"}";
        return mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private String quoteId(String tariff, String to) throws Exception {
        return json.readTree(quote(tariff, to).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString())
                .get("id").asText();
    }

    private ResultActions order(String quoteId, String car) throws Exception {
        return mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", UUID.randomUUID().toString())
                .content("{\"quoteId\":\"" + quoteId + "\"" + (car == null ? "" : ",\"car\":" + car) + "}"));
    }

    /** Помощь на дороге — в одной точке: точка Б не нужна, цена фиксированная, без поездки. */
    @Test
    void roadHelpIsAFixedPricePointService() throws Exception {
        quote("ROADHELP", null).andExpect(status().isCreated())
                .andExpect(jsonPath("$.total").value(500))
                .andExpect(jsonPath("$.distanceKm").value(0))
                .andExpect(jsonPath("$.to.lat").value(42.8765));
        quote("ECONOM", null).andExpect(status().isBadRequest());   // такси без точки Б — нельзя
    }

    /** Трезвый водитель: от 1000 сом и обязательно марка, номер и коробка — водитель должен уметь её водить. */
    @Test
    void soberDriverNeedsCarAndTransmission() throws Exception {
        String q = quoteId("SOBER", B);
        order(q, null).andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("CAR_REQUIRED"));
        order(q, "{\"model\":\"Toyota Prius\",\"plate\":\"01KG 555 ABC\"}").andExpect(status().isUnprocessableEntity());
        String body = order(q, CAR).andExpect(status().isCreated())
                .andExpect(jsonPath("$.clientCar.plate").value("01KG 555 ABC"))   // номер приводится к верхнему регистру
                .andExpect(jsonPath("$.clientCar.transmission").value("AUTO"))
                .andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(json.readTree(body).get("id").asText());

        long sober = TestDb.insertDriver(jdbc, "BISHKEK", "SOBER", "FREE", 42.8760, 74.6040);
        orders.assignDriver(id, sober);
        mvc.perform(get("/api/v1/driver/orders/current").header("Authorization", auth.driver(sober)))
                .andExpect(jsonPath("$.clientCar.model").value("Toyota Prius"));
    }

    @Test
    void soberPriceStartsFrom1000() throws Exception {
        quote("SOBER", B).andExpect(jsonPath("$.total").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1000)));
    }

    @Test
    void roadHelpNeedsHelpType() throws Exception {
        String q = quoteId("ROADHELP", null);
        order(q, "{\"model\":\"Honda Fit\",\"plate\":\"01KG 1 A\"}").andExpect(status().isUnprocessableEntity());
        order(q, "{\"model\":\"Honda Fit\",\"plate\":\"01KG 1 A\",\"helpType\":\"FUEL\"}").andExpect(status().isCreated())
                .andExpect(jsonPath("$.clientCar.helpType").value("FUEL"));
    }

    /** Данные машины не прицепить к такси, неизвестный вид помощи — ошибка проверки. */
    @Test
    void carIsRejectedForTaxiAndValidated() throws Exception {
        order(quoteId("ECONOM", B), CAR).andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("CAR_NOT_ALLOWED"));
        order(quoteId("TOW", B), "{\"model\":\"Kia\",\"plate\":\"01KG 2 B\",\"helpType\":\"WINGS\"}").andExpect(status().isBadRequest());
    }

    /** Автоуслуги — только в Бишкеке; Москва их не показывает. */
    @Test
    void carServicesOnlyInBishkek() throws Exception {
        mvc.perform(get("/api/v1/tariffs").param("city", "BISHKEK"))
                .andExpect(jsonPath("$.tariffs[?(@.code=='ROADHELP')].pointService").value(true))
                .andExpect(jsonPath("$.tariffs[?(@.code=='SOBER')].pointService").value(false));
        mvc.perform(get("/api/v1/tariffs").param("city", "MOSCOW"))
                .andExpect(jsonPath("$.tariffs[?(@.code=='SOBER')]").isEmpty());
    }
}
