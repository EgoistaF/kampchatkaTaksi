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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Доставка: заказ с посылкой, проверки данных, курьер видит получателя, посторонние — нет. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class DeliveryIntegrationTest {

    private static final String PARCEL = """
            {"item":"Документы","recipientName":"Айгуль","recipientPhone":"+996555123456","comment":"Позвонить заранее"}""";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired JwtTokens tokens;
    @Autowired OrderService orders;
    TestAuth auth;
    long passenger;
    long courier;
    long otherDriver;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
        passenger = TestDb.insertPassenger(jdbc, "+996555000001");
        courier = TestDb.insertDriver(jdbc, "BISHKEK", "DELIVERY", "FREE", 42.8760, 74.6040);
        otherDriver = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8761, 74.6041);
    }

    private String quote(String tariff) throws Exception {
        return json.readTree(mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                        {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"%s"}""".formatted(tariff)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    private ResultActions order(String quoteId, String delivery) throws Exception {
        String body = delivery == null ? "{\"quoteId\":\"" + quoteId + "\"}"
                : "{\"quoteId\":\"" + quoteId + "\",\"delivery\":" + delivery + "}";
        return mvc.perform(post("/api/v1/orders").contentType(MediaType.APPLICATION_JSON)
                .header("Authorization", auth.passenger(passenger)).header("Idempotency-Key", UUID.randomUUID().toString())
                .content(body));
    }

    /** Happy path: заказ доставки уходит курьеру, курьер видит посылку и телефон получателя. */
    @Test
    void deliveryOrderCarriesParcelToCourier() throws Exception {
        String body = order(quote("DELIVERY"), PARCEL).andExpect(status().isCreated())
                .andExpect(jsonPath("$.tariff").value("DELIVERY"))
                .andExpect(jsonPath("$.delivery.item").value("Документы"))
                .andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(json.readTree(body).get("id").asText());

        orders.assignDriver(id, courier);
        mvc.perform(get("/api/v1/driver/orders/current").header("Authorization", auth.driver(courier)))
                .andExpect(jsonPath("$.delivery.recipientName").value("Айгуль"))
                .andExpect(jsonPath("$.delivery.recipientPhone").value("+996555123456"));
        // водитель не на этом заказе получателя не видит
        mvc.perform(get("/api/v1/driver/orders/current").header("Authorization", auth.driver(otherDriver)))
                .andExpect(status().isNoContent());
    }

    @Test
    void deliveryTariffRequiresParcel() throws Exception {
        order(quote("DELIVERY"), null).andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("DELIVERY_DETAILS_REQUIRED"));
    }

    /** Посылку нельзя прицепить к такси: курьерские данные не должны уйти обычному водителю. */
    @Test
    void taxiTariffRejectsParcel() throws Exception {
        order(quote("ECONOM"), PARCEL).andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("DELIVERY_NOT_ALLOWED"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM ride_order", Long.class)).isZero();
    }

    @Test
    void validatesParcelFields() throws Exception {
        String q = quote("DELIVERY");
        order(q, """
                {"item":" ","recipientName":"Айгуль","recipientPhone":"+996555123456"}""")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        order(q, """
                {"item":"Ключи","recipientName":"Айгуль","recipientPhone":"8-555-12"}""")
                .andExpect(status().isBadRequest());
        order(q, """
                {"item":"%s","recipientName":"Айгуль","recipientPhone":"+996555123456"}""".formatted("x".repeat(201)))
                .andExpect(status().isBadRequest());
    }

    /** Пассажир видит машину назначенного водителя: марку, цвет и номер — чтобы сесть в нужную. */
    @Test
    void passengerSeesDriverCar() throws Exception {
        long d = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8762, 74.6042);
        jdbc.update("UPDATE driver SET car_model = 'Toyota Camry', car_color = 'белая', car_plate = '01KG 123 ABA' WHERE id = ?", d);
        String body = order(quote("ECONOM"), null).andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(json.readTree(body).get("id").asText());
        orders.assignDriver(id, d);
        mvc.perform(get("/api/v1/orders/" + id).header("Authorization", auth.passenger(passenger)))
                .andExpect(jsonPath("$.driver.car.model").value("Toyota Camry"))
                .andExpect(jsonPath("$.driver.car.color").value("белая"))
                .andExpect(jsonPath("$.driver.car.plate").value("01KG 123 ABA"));
    }

    /** Старые клиенты без поля delivery по-прежнему заказывают такси, в ответе delivery = null. */
    @Test
    void taxiOrderIsBackwardCompatible() throws Exception {
        order(quote("ECONOM"), null).andExpect(status().isCreated()).andExpect(jsonPath("$.delivery").isEmpty());
    }
}
