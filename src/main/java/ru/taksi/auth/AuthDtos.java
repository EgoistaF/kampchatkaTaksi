package ru.taksi.auth;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;

public final class AuthDtos {

    private AuthDtos() {
    }

    @Schema(example = """
            {"fullName":"Айгуль Асанова","phone":"+996555123456","password":"correct-horse-1"}""")
    public record RegisterRequest(
            @NotBlank @Size(max = 200) String fullName,
            @NotBlank @Pattern(regexp = "^\\+[1-9][0-9]{7,14}$", message = "телефон в формате E.164, например +996555123456")
            String phone,
            @Schema(description = "8–72 символа и не больше 72 байт в UTF-8")
            @NotBlank @Size(min = 8, max = 72) String password
    ) {
        @Override
        public String toString() {   // пароль не должен попасть в логи
            return "RegisterRequest[fullName=" + fullName + ", phone=" + phone + ", password=***]";
        }
    }

    @Schema(example = """
            {"phone":"+996555123456","password":"correct-horse-1"}""")
    public record LoginRequest(
            @NotBlank @Size(max = 64) String phone,
            @NotBlank @Size(max = 200) String password
    ) {
        @Override
        public String toString() {
            return "LoginRequest[phone=" + phone + ", password=***]";
        }
    }

    public record TokenResponse(String accessToken, String tokenType, Instant expiresAt, Account.Role role) {
    }

    public record RegisterResponse(long passengerId, String accessToken, String tokenType, Instant expiresAt) {
    }

    public record MeResponse(long accountId, Account.Role role, Long passengerId, Long driverId) {
    }

    @Schema(example = """
            {"phone":"+996700000001","password":"driver-pass-1"}""")
    public record CreateDriverAccountRequest(
            @NotBlank @Pattern(regexp = "^\\+[1-9][0-9]{7,14}$", message = "телефон в формате E.164, например +996700000001")
            String phone,
            @Schema(description = "8–72 символа и не больше 72 байт в UTF-8")
            @NotBlank @Size(min = 8, max = 72) String password
    ) {
        @Override
        public String toString() {
            return "CreateDriverAccountRequest[phone=" + phone + ", password=***]";
        }
    }

    public record DriverAccountResponse(long accountId, long driverId, String login) {
    }

    @Schema(example = """
            {"currentPassword":"correct-horse-1","newPassword":"correct-horse-2"}""")
    public record ChangePasswordRequest(
            @NotBlank @Size(max = 200) String currentPassword,
            @Schema(description = "8–72 символа и не больше 72 байт в UTF-8")
            @NotBlank @Size(min = 8, max = 72) String newPassword
    ) {
        @Override
        public String toString() {
            return "ChangePasswordRequest[currentPassword=***, newPassword=***]";
        }
    }
}
