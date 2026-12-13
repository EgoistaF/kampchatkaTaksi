package ru.taksi.quote;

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
import ru.taksi.support.MutableClock;
import ru.taksi.support.TestClockConfig;
import ru.taksi.support.TestDb;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Ценовой будильник: спрос читается без входа и без пина — опрос не поднимает цену. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class DemandIntegrationTest {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired MutableClock clock;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
        TestDb.insertDriver(jdbc, "BISHKEK", "ECONOM", "FREE", 42.8760, 74.6040);
    }

    private long pins() {
        Long n = jdbc.queryForObject("SELECT count(*) FROM demand_pin", Long.class);
        return n == null ? 0 : n;
    }

    /** Главный риск: если бы опрос ставил пины, ожидание дешёвой цены само делало бы её дороже. */
    @Test
    void pollingDoesNotRegisterDemand() throws Exception {
        for (int i = 0; i < 5; i++) {
            mvc.perform(get("/api/v1/demand?lat=42.8765&lon=74.6037"))   // без Authorization
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.pins").value(0))
                    .andExpect(jsonPath("$.freeCars").value(1))
                    .andExpect(jsonPath("$.k").value(1.0));
        }
        assertThat(pins()).isZero();
    }

    /** Будильник видит тот же спрос, что и цена: после запроса цены пин учитывается. */
    @Test
    void reflectsPinsFromQuotes() throws Exception {
        mvc.perform(post("/api/v1/quotes").contentType(MediaType.APPLICATION_JSON).content("""
                {"from":{"lat":42.8765,"lon":74.6037},"to":{"lat":42.8559,"lon":74.5860},"tariff":"ECONOM"}"""))
                .andExpect(status().isCreated());
        mvc.perform(get("/api/v1/demand?lat=42.8765&lon=74.6037")).andExpect(jsonPath("$.pins").value(1));
    }

    @Test
    void rejectsPointsOutsideServiceArea() throws Exception {
        mvc.perform(get("/api/v1/demand?lat=10&lon=10")).andExpect(status().isUnprocessableEntity());
        mvc.perform(get("/api/v1/demand?lat=100&lon=10")).andExpect(status().isBadRequest());
    }
}
