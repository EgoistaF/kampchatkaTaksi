package ru.taksi.settlement;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import ru.taksi.auth.AuthenticatedAccount;
import ru.taksi.api.ApiErrors;
import ru.taksi.settlement.SettlementDtos.EarningsResponse;
import ru.taksi.settlement.SettlementDtos.SettlementResponse;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import static ru.taksi.api.ApiErrors.PROBLEM_JSON;

@RestController
@Tag(name = "Расчёт с водителем", description = "Шаги 7–8: оплата и «куда идут деньги» (слайды 9–10)")
public class SettlementController {

    private final SettlementService service;
    private final TipService tips;

    public SettlementController(SettlementService service, TipService tips) {
        this.service = service;
        this.tips = tips;
    }

    @GetMapping("/api/v1/driver/orders/{id}/settlement")
    @SecurityRequirement(name = ApiErrors.BEARER)
    @Operation(summary = "Детализация завершённой поездки", description = "Только для водителя этой поездки.")
    @ApiResponse(responseCode = "200", description = "Статьи расчёта и остаток водителю")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiResponse(responseCode = "404", description = "SETTLEMENT_NOT_FOUND — поездка не завершена или не ваша",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public SettlementResponse settlement(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return service.forDriver(me.requireDriverId(), id);
    }

    @GetMapping("/api/v1/driver/earnings")
    @SecurityRequirement(name = ApiErrors.BEARER)
    @Operation(summary = "Заработок водителя за период",
            description = "По умолчанию — последние 7 дней. Период не длиннее 31 дня. Время в ISO-8601 (UTC).")
    @ApiResponse(responseCode = "200", description = "Итоги по валютам")
    @ApiResponse(responseCode = "400", description = "INVALID_PERIOD",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    public EarningsResponse earnings(@AuthenticationPrincipal AuthenticatedAccount me,
                                     @Parameter(example = "2026-11-17T00:00:00Z") @RequestParam(required = false) Instant from,
                                     @Parameter(example = "2026-11-25T00:00:00Z") @RequestParam(required = false) Instant to) {
        return service.earnings(me.requireDriverId(), from, to);
    }

    @GetMapping("/api/v1/settlements/preview")
    @Operation(summary = "Калькулятор «куда идут деньги»",
            description = "Расчёт по ставкам города и тарифа без записи в БД. "
                    + "Слайд 10: city=MOSCOW, tariff=ECONOM, price=699, km=13.5, parkRate=0.03 → водителю 423,70 ₽.")
    @ApiResponse(responseCode = "200", description = "Статьи расчёта")
    @ApiResponse(responseCode = "400", description = "INVALID_PARAMETER",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "CITY_NOT_FOUND",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "422", description = "UNKNOWN_TARIFF, INVALID_RATES",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public SettlementResponse preview(
            @Parameter(example = "BISHKEK") @RequestParam String city,
            @Parameter(example = "ECONOM") @RequestParam String tariff,
            @Parameter(description = "Цена поездки", example = "116") @RequestParam BigDecimal price,
            @Parameter(description = "Км подачи + поездки (для топлива)", example = "4.2") @RequestParam BigDecimal km,
            @Parameter(description = "Ставка таксопарка, доля (0.03 = 3%; 0 — без парка)", example = "0.03")
            @RequestParam(defaultValue = "0.03") BigDecimal parkRate) {
        return service.preview(city, tariff, price, km, parkRate);
    }

    public record TipRequest(@io.swagger.v3.oas.annotations.media.Schema(example = "20") BigDecimal amount) {
    }

    @org.springframework.web.bind.annotation.PostMapping("/api/v1/orders/{id}/tip")
    @Operation(summary = "Оставить чаевые", description = "Только заказчик, после завершения, один раз, в течение суток. "
            + "Чаевые идут водителю целиком — без комиссии сервиса и доли парка.")
    @ApiResponse(responseCode = "200", description = "Чаевые сохранены")
    @ApiResponse(responseCode = "409", description = "TIP_NOT_ALLOWED, TIP_ALREADY_SET",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "422", description = "TIP_OUT_OF_RANGE",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public TipService.TipResponse tip(@AuthenticationPrincipal AuthenticatedAccount me,
                                      @org.springframework.web.bind.annotation.PathVariable java.util.UUID id,
                                      @org.springframework.web.bind.annotation.RequestBody TipRequest body) {
        return tips.tip(me.requirePassengerId(), id, body.amount());
    }
}
