package ru.taksi.auth;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import ru.taksi.TaksiApplication;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Риск: сервис запускается в бою без секрета JWT или со слабым секретом (подпись перебирается).
 * В application.yml секрет берётся только из TAKSI_JWT_SECRET; значения по умолчанию нет.
 */
class JwtSecretStartupTest {

    @ParameterizedTest
    @ValueSource(strings = {"", "almost-real-secret-31-bytes-xyz"})
    void applicationDoesNotStartWithoutStrongSecret(String secret) {
        SpringApplicationBuilder app = new SpringApplicationBuilder(TaksiApplication.class)
                .web(WebApplicationType.SERVLET)
                .profiles("test");

        // аргументы командной строки перекрывают application-test.yml (properties() билдера — нет)
        assertThatThrownBy(() -> {
            try (ConfigurableApplicationContext ignored =
                         app.run("--taksi.auth.jwt-secret=" + secret, "--server.port=0")) {
                // контекст поднялся — тест упадёт ниже; try-with-resources закроет его
            }
        })
                // именно проверка секрета, а не постороннее падение контекста
                .hasStackTraceContaining("auth.jwtSecret")
                // регрессия: отчёт об ошибке не должен раскрывать сам (почти правильный) секрет
                .satisfies(e -> {
                    if (!secret.isEmpty()) {
                        java.io.StringWriter trace = new java.io.StringWriter();
                        e.printStackTrace(new java.io.PrintWriter(trace));
                        org.assertj.core.api.Assertions.assertThat(trace.toString()).doesNotContain(secret);
                    }
                });
    }
}
