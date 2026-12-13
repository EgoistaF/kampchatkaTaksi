package ru.taksi.auth;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import ru.taksi.support.TestClockConfig;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Интерфейс (React из classpath:/static) отдаёт тот же сервис, что и API. Риски: страница входа сама требует
 * входа (401 вместо интерфейса), ссылка «поделиться поездкой» /trip/… не открывается, или открытие статики
 * случайно открыло что-то ещё — deny by default должен остаться для всего прочего.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class FrontendAccessIntegrationTest {

    private static final String SHARE_TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd";   // 42 символа

    @Autowired
    MockMvc mvc;

    @Test
    void indexAndAssetsAreServedWithoutToken() throws Exception {
        mvc.perform(get("/")).andExpect(status().isOk()).andExpect(forwardedUrl("index.html"));
        mvc.perform(get("/index.html")).andExpect(status().isOk());
        mvc.perform(get("/assets/app.js")).andExpect(status().isOk());
    }

    @Test
    void sharedTripLinkOpensTheApp() throws Exception {
        mvc.perform(get("/trip/" + SHARE_TOKEN)).andExpect(status().isOk()).andExpect(forwardedUrl("/index.html"));
    }

    /** Ссылка с неподходящим секретом не превращается в «открытый» путь. */
    @Test
    void malformedTripLinkIsNotOpened() throws Exception {
        mvc.perform(get("/trip/short")).andExpect(status().isUnauthorized());
        mvc.perform(get("/trip/" + SHARE_TOKEN + "/extra")).andExpect(status().isUnauthorized());
    }

    @Test
    void everythingElseIsStillDeniedByDefault() throws Exception {
        mvc.perform(get("/something-else")).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        mvc.perform(post("/index.html")).andExpect(status().isUnauthorized());
        mvc.perform(post("/assets/app.js")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/orders")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/driver/me")).andExpect(status().isUnauthorized());
    }
}
