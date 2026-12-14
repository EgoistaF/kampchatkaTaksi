package ru.taksi.order;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.ApiErrors;
import ru.taksi.auth.AuthenticatedAccount;
import ru.taksi.order.ContactService.ContactResponse;

import java.util.UUID;

import static ru.taksi.api.ApiErrors.PROBLEM_JSON;

@RestController
@Tag(name = "Звонок", description = "Телефон второй стороны заказа — только пока водитель едет, ждёт или везёт")
@SecurityRequirement(name = ApiErrors.BEARER)
public class ContactController {

    private final ContactService contacts;

    public ContactController(ContactService contacts) {
        this.contacts = contacts;
    }

    @GetMapping("/api/v1/orders/{id}/contact")
    @Operation(summary = "Телефон водителя (пассажир)", description = "phone = null, если у водителя нет учётки.")
    @ApiResponse(responseCode = "200", description = "Имя и телефон водителя")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiResponse(responseCode = "409", description = "CONTACT_UNAVAILABLE — водитель ещё не принял заказ или поездка закончилась",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public ContactResponse driver(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return contacts.driverOf(me.requirePassengerId(), id);
    }

    @GetMapping("/api/v1/driver/orders/{id}/contact")
    @Operation(summary = "Телефон заказчика (водитель)")
    @ApiResponse(responseCode = "200", description = "Имя и телефон заказчика")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiErrors.OrderNotFound
    @ApiResponse(responseCode = "409", description = "CONTACT_UNAVAILABLE — заказ ещё не принят или поездка закончилась",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public ContactResponse passenger(@AuthenticationPrincipal AuthenticatedAccount me, @PathVariable UUID id) {
        return contacts.passengerOf(me.requireDriverId(), id);
    }
}
