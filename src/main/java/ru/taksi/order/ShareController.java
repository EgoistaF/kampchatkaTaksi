package ru.taksi.order;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.ApiErrors;
import ru.taksi.auth.AuthenticatedAccount;
import ru.taksi.order.ShareService.ShareLink;
import ru.taksi.order.ShareService.SharedTrip;

import java.util.UUID;

@RestController
@Tag(name = "Поделиться поездкой", description = "Секретная ссылка для близких: водитель, машина и местоположение без входа")
public class ShareController {

    private final ShareService shares;

    public ShareController(ShareService shares) {
        this.shares = shares;
    }

    @PostMapping("/api/v1/orders/{id}/share")
    @Operation(summary = "Получить ссылку на поездку", description = "Только заказчик и только для активного заказа. Повтор — та же ссылка.")
    @ApiResponse(responseCode = "200", description = "Ссылка")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public ShareLink share(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return shares.share(me.requirePassengerId(), id);
    }

    @DeleteMapping("/api/v1/orders/{id}/share")
    @Operation(summary = "Отозвать ссылку")
    @ApiResponse(responseCode = "204", description = "Ссылка больше не работает")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public ResponseEntity<Void> revoke(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        shares.revoke(me.requirePassengerId(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/api/v1/shared/{token}")
    @Operation(summary = "Поездка по ссылке (без входа)", description = "Без телефонов, цены и PIN. 404 — ссылка отозвана или устарела.")
    @ApiResponse(responseCode = "200", description = "Поездка")
    @ApiResponse(responseCode = "404", description = "SHARE_NOT_FOUND")
    public SharedTrip view(@PathVariable String token) {
        return shares.view(token);
    }
}
