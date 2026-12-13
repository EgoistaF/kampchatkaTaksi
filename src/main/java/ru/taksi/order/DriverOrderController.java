package ru.taksi.order;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import ru.taksi.auth.AuthenticatedAccount;
import ru.taksi.api.ApiErrors;
import ru.taksi.driver.DriverService;
import ru.taksi.driver.DriverService.DriverResponse;
import ru.taksi.order.OrderDtos.OrderResponse;
import ru.taksi.quote.QuoteDtos.PointDto;

import java.util.UUID;

import static ru.taksi.api.ApiErrors.PROBLEM_JSON;

@RestController
@RequestMapping("/api/v1/driver")
@Tag(name = "Водитель", description = "Шаги 4–6: линия, принятие заказа, подача и поездка. "
        + "Только роль DRIVER: водитель определяется по токену (Authorization: Bearer …).")
@SecurityRequirement(name = ApiErrors.BEARER)
public class DriverOrderController {

    private final DriverService drivers;
    private final OrderService orders;

    public DriverOrderController(DriverService drivers, OrderService orders) {
        this.drivers = drivers;
        this.orders = orders;
    }

    @GetMapping("/me")
    @Operation(summary = "Профиль и статус водителя")
    @ApiResponse(responseCode = "200", description = "Водитель")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    public DriverResponse me(@AuthenticationPrincipal AuthenticatedAccount me) {
        return drivers.me(me.requireDriverId());
    }

    @PostMapping("/online")
    @Operation(summary = "Выйти на линию", description = "Координаты должны быть в зоне города водителя.")
    @ApiResponse(responseCode = "200", description = "Статус FREE (или BUSY, если уже есть заказ)")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiResponse(responseCode = "422", description = "OUTSIDE_SERVICE_AREA",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public DriverResponse online(@AuthenticationPrincipal AuthenticatedAccount me, @Valid @RequestBody PointDto location) {
        return drivers.goOnline(me.requireDriverId(), location.toGeoPoint());
    }

    @PostMapping("/offline")
    @Operation(summary = "Уйти с линии")
    @ApiResponse(responseCode = "200", description = "Статус OFFLINE")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiResponse(responseCode = "409", description = "DRIVER_HAS_ACTIVE_ORDER",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public DriverResponse offline(@AuthenticationPrincipal AuthenticatedAccount me) {
        return drivers.goOffline(me.requireDriverId());
    }

    @PutMapping("/location")
    @Operation(summary = "Обновить координаты")
    @ApiResponse(responseCode = "200", description = "Координаты обновлены")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiResponse(responseCode = "409", description = "DRIVER_OFFLINE",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "422", description = "OUTSIDE_SERVICE_AREA",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public DriverResponse location(@AuthenticationPrincipal AuthenticatedAccount me, @Valid @RequestBody PointDto location) {
        return drivers.updateLocation(me.requireDriverId(), location.toGeoPoint());
    }

    @GetMapping("/orders/current")
    @Operation(summary = "Текущий заказ водителя")
    @ApiResponse(responseCode = "200", description = "Активный заказ")
    @ApiResponse(responseCode = "204", description = "Активного заказа нет")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    public ResponseEntity<OrderResponse> current(@AuthenticationPrincipal AuthenticatedAccount me) {
        return orders.currentDriverOrder(me.requireDriverId()).map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/orders/{id}/accept")
    @Operation(summary = "Принять предложенный заказ", description = "DRIVER_ASSIGNED → DRIVER_EN_ROUTE")
    @ApiResponse(responseCode = "200", description = "Заказ принят")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiErrors.InvalidTransition
    public OrderResponse accept(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return orders.driverAction(me.requireDriverId(), id, OrderAction.ACCEPT);
    }

    @PostMapping("/orders/{id}/decline")
    @Operation(summary = "Отказаться от предложенного заказа",
            description = "DRIVER_ASSIGNED → SEARCHING: заказ снова ищет водителя, водитель свободен")
    @ApiResponse(responseCode = "200", description = "Отказ принят")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiErrors.InvalidTransition
    public OrderResponse decline(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return orders.driverAction(me.requireDriverId(), id, OrderAction.DECLINE);
    }

    @PostMapping("/orders/{id}/arrive")
    @Operation(summary = "Прибыл в точку А", description = "DRIVER_EN_ROUTE → DRIVER_ARRIVED")
    @ApiResponse(responseCode = "200", description = "Водитель на месте")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiErrors.InvalidTransition
    public OrderResponse arrive(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return orders.driverAction(me.requireDriverId(), id, OrderAction.ARRIVE);
    }

    @PostMapping("/orders/{id}/start")
    @Operation(summary = "Начать поездку", description = "DRIVER_ARRIVED → IN_PROGRESS. Если pinRequired — тело {\"pin\":\"1234\"}: "
            + "PIN называет пассажир. 422 WRONG_PIN (осталось попыток), 409 PIN_LOCKED после 5 неверных.")
    @ApiResponse(responseCode = "200", description = "Поездка началась")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiErrors.InvalidTransition
    public OrderResponse start(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id,
                               @RequestBody(required = false) OrderDtos.StartRequest body) {
        return orders.startWithPin(me.requireDriverId(), id, body == null ? null : body.pin());
    }

    @PostMapping("/orders/{id}/complete")
    @Operation(summary = "Завершить поездку", description = "IN_PROGRESS → COMPLETED, водитель свободен в точке Б")
    @ApiResponse(responseCode = "200", description = "Поездка завершена")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiErrors.InvalidTransition
    public OrderResponse complete(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return orders.driverAction(me.requireDriverId(), id, OrderAction.COMPLETE);
    }

    @PostMapping("/orders/{id}/cancel")
    @Operation(summary = "Отменить принятый заказ",
            description = "DRIVER_EN_ROUTE / DRIVER_ARRIVED → SEARCHING: заказ снова ищет водителя")
    @ApiResponse(responseCode = "200", description = "Водитель снят с заказа")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiErrors.InvalidTransition
    public OrderResponse cancel(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return orders.driverAction(me.requireDriverId(), id, OrderAction.DRIVER_CANCEL);
    }
}
