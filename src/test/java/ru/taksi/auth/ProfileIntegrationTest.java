package ru.taksi.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestAuth;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Профили: GET /passenger/me и машина в GET /driver/me. Доступ по ролям (401/403) проверяет
 * AccessControlIntegrationTest — /passenger/me внесён в его список endpoint'ов пассажира.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class ProfileIntegrationTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    JwtTokens tokens;
    @Autowired
    MutableClock clock;

    TestAuth auth;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        auth = new TestAuth(jdbc, tokens, clock);
    }

    /** Риск IDOR: профиль берётся из токена — у каждого пассажира свой, параметра id нет вовсе. */
    @Test
    void passengerSeesOnlyOwnProfile() throws Exception {
        long a = TestDb.insertPassenger(jdbc, "+996555000001");
        long b = TestDb.insertPassenger(jdbc, "+996555000002");

        mvc.perform(get("/api/v1/passenger/me").header("Authorization", auth.passenger(a)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(a))
                .andExpect(jsonPath("$.name").value("Тест"))
                .andExpect(jsonPath("$.phone").value("+996555000001"))
                .andExpect(jsonPath("$.createdAt").exists())
                .andExpect(jsonPath("$.passwordHash").doesNotExist());
        mvc.perform(get("/api/v1/passenger/me").header("Authorization", auth.passenger(b)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(b))
                .andExpect(jsonPath("$.phone").value("+996555000002"));
    }

    @Test
    void driverProfileIncludesCar() throws Exception {
        long d = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "OFFLINE", 42.876, 74.604);
        jdbc.update("UPDATE driver SET car_model = 'Toyota Camry', car_color = 'белый', car_plate = '01KG123ABC' WHERE id = ?", d);

        mvc.perform(get("/api/v1/driver/me").header("Authorization", auth.driver(d)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(d))
                .andExpect(jsonPath("$.car.model").value("Toyota Camry"))
                .andExpect(jsonPath("$.car.color").value("белый"))
                .andExpect(jsonPath("$.car.plate").value("01KG123ABC"));
    }

    /** Обратная совместимость: у водителей без данных о машине (до V15) поле есть и равно null. */
    @Test
    void driverWithoutCarHasNullCar() throws Exception {
        long d = TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "OFFLINE", 42.876, 74.604);

        mvc.perform(get("/api/v1/driver/me").header("Authorization", auth.driver(d)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Тест Водитель"))
                .andExpect(jsonPath("$.car").value(nullValue()));
    }
}
