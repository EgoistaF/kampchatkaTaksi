package ru.taksi.auth;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.auth.AuthDtos.ChangePasswordRequest;
import ru.taksi.auth.AuthDtos.LoginRequest;
import ru.taksi.auth.AuthDtos.MeResponse;
import ru.taksi.auth.AuthDtos.RegisterRequest;
import ru.taksi.auth.AuthDtos.RegisterResponse;
import ru.taksi.auth.AuthDtos.TokenResponse;

import java.net.URI;

@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "Вход", description = "Регистрация пассажира с паролем и получение токена доступа (JWT)")
public class AuthController {

    private static final String PROBLEM_JSON = "application/problem+json";

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/register")
    @Operation(summary = "Зарегистрировать пассажира и сразу получить токен")
    @ApiResponse(responseCode = "201", description = "Пассажир и учётка созданы")
    @ApiResponse(responseCode = "400", description = "VALIDATION_ERROR или PASSWORD_TOO_LONG (больше 72 байт)",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "PHONE_TAKEN — телефон уже зарегистрирован",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public ResponseEntity<RegisterResponse> register(@Valid @RequestBody RegisterRequest request) {
        RegisterResponse response = auth.register(request);
        return ResponseEntity.created(URI.create("/api/v1/auth/me")).body(response);
    }

    @PostMapping("/login")
    @Operation(summary = "Войти по телефону и паролю",
            description = "Токен передаётся в заголовке Authorization: Bearer <accessToken> до expiresAt.")
    @ApiResponse(responseCode = "200", description = "Токен выдан")
    @ApiResponse(responseCode = "400", description = "VALIDATION_ERROR",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "401", description = "INVALID_CREDENTIALS — неверный телефон или пароль "
            + "(ответ одинаковый, чтобы нельзя было проверить, зарегистрирован ли телефон)",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "TOO_MANY_LOGIN_ATTEMPTS — слишком много неудач для этого "
            + "телефона за окно (по умолчанию 5 за 15 мин); пароль не проверяется до конца окна",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public TokenResponse login(@Valid @RequestBody LoginRequest request) {
        return auth.login(request);
    }

    @GetMapping("/me")
    @io.swagger.v3.oas.annotations.security.SecurityRequirement(name = ru.taksi.api.ApiErrors.BEARER)
    @Operation(summary = "Кто я: учётка, роль и связанный пассажир или водитель")
    @ApiResponse(responseCode = "200", description = "Токен действителен")
    @ApiResponse(responseCode = "401", description = "UNAUTHENTICATED — нет токена, он просрочен, подделан "
            + "или учётка удалена",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public MeResponse me(@AuthenticationPrincipal AuthenticatedAccount account) {
        return new MeResponse(account.accountId(), account.role(), account.passengerId(), account.driverId());
    }

    @PostMapping("/password")
    @io.swagger.v3.oas.annotations.security.SecurityRequirement(name = ru.taksi.api.ApiErrors.BEARER)
    @Operation(summary = "Сменить пароль",
            description = "Нужен текущий пароль. Все ранее выданные токены перестают действовать; в ответе — новый.")
    @ApiResponse(responseCode = "200", description = "Пароль изменён, новый токен")
    @ApiResponse(responseCode = "400", description = "VALIDATION_ERROR или PASSWORD_TOO_LONG",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ru.taksi.api.ApiErrors.Unauthorized
    @ApiResponse(responseCode = "403", description = "INVALID_CURRENT_PASSWORD или DEMO_ACCOUNT_LOCKED (общая учётка демо-стенда)",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "TOO_MANY_LOGIN_ATTEMPTS",
            content = @Content(mediaType = PROBLEM_JSON, schema = @Schema(implementation = ProblemDetail.class)))
    public TokenResponse changePassword(@AuthenticationPrincipal AuthenticatedAccount account,
                                        @Valid @RequestBody ChangePasswordRequest request) {
        return auth.changePassword(account, request);
    }

    @PostMapping("/logout-all")
    @org.springframework.web.bind.annotation.ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    @io.swagger.v3.oas.annotations.security.SecurityRequirement(name = ru.taksi.api.ApiErrors.BEARER)
    @Operation(summary = "Выйти на всех устройствах", description = "Все токены учётки, включая текущий, перестают действовать.")
    @ApiResponse(responseCode = "204", description = "Токены отозваны")
    @ru.taksi.api.ApiErrors.Unauthorized
    public void logoutAll(@AuthenticationPrincipal AuthenticatedAccount account) {
        auth.logoutAll(account);
    }
}
