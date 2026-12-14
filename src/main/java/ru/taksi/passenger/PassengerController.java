package ru.taksi.passenger;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.ApiErrors;
import ru.taksi.auth.AuthenticatedAccount;
import ru.taksi.passenger.PassengerService.PassengerResponse;

import static ru.taksi.api.ApiErrors.PROBLEM_JSON;

@RestController
@RequestMapping("/api/v1/passenger")
@Tag(name = "Пассажир", description = "Профиль пассажира; только роль PASSENGER и только своя запись")
@SecurityRequirement(name = ApiErrors.BEARER)
public class PassengerController {

    private final PassengerService passengers;

    public PassengerController(PassengerService passengers) {
        this.passengers = passengers;
    }

    @GetMapping("/me")
    @Operation(summary = "Профиль пассажира", description = "Имя, телефон и дата регистрации владельца токена.")
    @ApiResponse(responseCode = "200", description = "Пассажир")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiResponse(responseCode = "404", description = "PASSENGER_NOT_FOUND",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public PassengerResponse me(@AuthenticationPrincipal AuthenticatedAccount me) {
        return passengers.me(me.requirePassengerId());
    }
}
