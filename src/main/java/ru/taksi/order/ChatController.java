package ru.taksi.order;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.ApiErrors;
import ru.taksi.auth.AuthenticatedAccount;
import ru.taksi.order.ChatService.MessageResponse;

import java.util.List;
import java.util.UUID;

/**
 * Чат по заказу. Пути лежат под /api/v1/orders (роль PASSENGER) и /api/v1/driver (роль DRIVER) —
 * роль проверяет SecurityConfig, принадлежность заказа — ChatService.
 */
@RestController
@Tag(name = "Чат", description = "Переписка пассажира и назначенного водителя. Опрос: ?after=<id последнего сообщения>.")
@SecurityRequirement(name = ApiErrors.BEARER)
public class ChatController {

    public record SendMessageRequest(String text) {
    }

    private final ChatService chat;

    public ChatController(ChatService chat) {
        this.chat = chat;
    }

    @GetMapping("/api/v1/orders/{id}/messages")
    @Operation(summary = "Сообщения чата (пассажир)")
    @ApiResponse(responseCode = "200", description = "До 100 сообщений с id > after")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public List<MessageResponse> passengerList(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id,
                                               @RequestParam(defaultValue = "0") long after) {
        return chat.passengerMessages(me.requirePassengerId(), id, after);
    }

    @PostMapping("/api/v1/orders/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Написать водителю", description = "1–500 символов; только пока водитель назначен. 409 CHAT_CLOSED / CHAT_LIMIT.")
    @ApiResponse(responseCode = "201", description = "Сообщение сохранено")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public MessageResponse passengerSend(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id,
                                         @RequestBody SendMessageRequest body) {
        return chat.passengerSends(me.requirePassengerId(), id, body.text());
    }

    @GetMapping("/api/v1/driver/orders/{id}/messages")
    @Operation(summary = "Сообщения чата (водитель)")
    @ApiResponse(responseCode = "200", description = "До 100 сообщений с id > after")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public List<MessageResponse> driverList(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id,
                                            @RequestParam(defaultValue = "0") long after) {
        return chat.driverMessages(me.requireDriverId(), id, after);
    }

    @PostMapping("/api/v1/driver/orders/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Написать пассажиру", description = "1–500 символов; только пока заказ на водителе. 409 CHAT_CLOSED / CHAT_LIMIT.")
    @ApiResponse(responseCode = "201", description = "Сообщение сохранено")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    public MessageResponse driverSend(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id,
                                      @RequestBody SendMessageRequest body) {
        return chat.driverSends(me.requireDriverId(), id, body.text());
    }
}
