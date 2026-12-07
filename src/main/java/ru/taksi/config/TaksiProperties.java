package ru.taksi.config;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import java.math.BigDecimal;
import java.time.Duration;

/**
 * Параметры учебной модели. Проверяются при старте: неверный конфиг не даст запустить сервис.
 */
@Validated
@ConfigurationProperties(prefix = "taksi")
public record TaksiProperties(
        @Valid @NotNull Route route,
        @Valid @NotNull Surge surge,
        @Valid @NotNull Pickup pickup,
        @Valid @NotNull Quote quote,
        @Valid @NotNull Dispatch dispatch,
        @Valid @NotNull Auth auth,
        @Valid @NotNull RateLimit rateLimit
) {

    public record Route(
            @Positive double avgSpeedKmh,
            @DecimalMin("1.0") double roadFactor,
            @Positive double minDistanceKm,
            @Positive double maxDistanceKm
    ) {
    }

    public record Surge(
            @NotNull @DecimalMin("0.0") BigDecimal alpha,
            @NotNull @DecimalMin("1.0") BigDecimal kMax,
            @NotNull Duration pinWindow,
            @Positive double cellSizeDeg,
            @Min(0) int neighborRadius,
            @NotNull Duration pinRetention
    ) {
    }

    public record Pickup(
            @Positive double searchRadiusKm,
            @Positive double longPickupMin,
            @Positive double longPickupKm
    ) {
    }

    public record Quote(@NotNull Duration ttl) {
    }

    /** Подбор водителя (слайд 8): буфер заказов и венгерский алгоритм. */
    public record Dispatch(
            boolean enabled,
            @NotNull Duration interval,
            @Min(1) int maxOrdersPerRound,
            @Min(1) int maxDriversPerGroup,
            @Positive double maxPickupKm,
            @NotNull Duration offerTimeout,
            @NotNull Duration searchTimeout
    ) {
    }

    /**
     * Лимит запросов с одного IP в минуту (RateLimitFilter). Без прокси адрес соединения — адрес клиента.
     * maxClients — сколько адресов держать в памяти одновременно; при переполнении новые адреса получают 429.
     */
    public record RateLimit(
            boolean enabled,
            @Min(1) int authPerMinute,
            @Min(1) int quotesPerMinute,
            @Min(100) int maxClients
    ) {
    }

    /**
     * Вход и токены. Секрет подписи JWT (HS256) — не короче 32 байт; в application.yml берётся только из
     * переменной окружения TAKSI_JWT_SECRET, без значения по умолчанию: без секрета сервис не стартует.
     * Длина проверяется в SecurityConfig, а не через @Size: отчёт Spring о неверном свойстве печатает
     * его значение, и почти правильный секрет попал бы в логи.
     */
    public record Auth(
            @NotBlank String jwtSecret,
            @NotNull Duration tokenTtl,
            /* Первый администратор (AdminBootstrap): создаётся при старте, если задан телефон. Необязательно. */
            String adminPhone,
            String adminPassword,
            /* Ограничение попыток входа: не больше loginMaxFailures неудач на телефон за loginFailureWindow. */
            @Min(1) int loginMaxFailures,
            @NotNull Duration loginFailureWindow
    ) {
        @Override
        public String toString() {   // секреты не должны попасть в логи и отчёты об ошибках
            return "Auth[jwtSecret=***, tokenTtl=" + tokenTtl + ", adminPhone=" + adminPhone + ", adminPassword=***, loginMaxFailures="
                    + loginMaxFailures + ", loginFailureWindow=" + loginFailureWindow + "]";
        }
    }
}
