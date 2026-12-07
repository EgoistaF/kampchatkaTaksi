package ru.taksi.auth;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.ApiErrors;
import ru.taksi.auth.AuthDtos.CreateDriverAccountRequest;
import ru.taksi.auth.AuthDtos.DriverAccountResponse;

import static ru.taksi.api.ApiErrors.PROBLEM_JSON;

@RestController
@RequestMapping("/api/v1/admin")
@Tag(name = "Администратор", description = "Только роль ADMIN")
@SecurityRequirement(name = ApiErrors.BEARER)
public class AdminController {

    private final DriverAccountService driverAccounts;

    public AdminController(DriverAccountService driverAccounts) {
        this.driverAccounts = driverAccounts;
    }

    @PostMapping("/drivers/{driverId}/account")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Создать учётку водителя",
            description = "Водитель входит через POST /api/v1/auth/login с этим телефоном и паролем.")
    @ApiResponse(responseCode = "201", description = "Учётка создана")
    @ApiResponse(responseCode = "400", description = "VALIDATION_ERROR или PASSWORD_TOO_LONG",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    @ApiResponse(responseCode = "404", description = "DRIVER_NOT_FOUND",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "DRIVER_HAS_ACCOUNT, PHONE_TAKEN",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public DriverAccountResponse createDriverAccount(@PathVariable long driverId,
                                                     @Valid @RequestBody CreateDriverAccountRequest request) {
        return driverAccounts.create(driverId, request);
    }
}
