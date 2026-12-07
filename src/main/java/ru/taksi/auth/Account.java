package ru.taksi.auth;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

/** Учётная запись для входа. Соответствие роли и владельца закреплено CHECK account_role_matches_owner. */
@Entity
@Table(name = "account")
public class Account {

    public enum Role { PASSENGER, DRIVER, ADMIN }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 64)
    private String login;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Role role;

    @Column(name = "passenger_id")
    private Long passengerId;

    @Column(name = "driver_id")
    private Long driverId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /** Токены, выпущенные раньше этого момента, недействительны. null — отзывов не было. */
    @Column(name = "tokens_valid_after")
    private Instant tokensValidAfter;

    protected Account() {
    }

    private Account(String login, String passwordHash, Role role, Long passengerId, Long driverId, Instant createdAt) {
        this.login = login;
        this.passwordHash = passwordHash;
        this.role = role;
        this.passengerId = passengerId;
        this.driverId = driverId;
        this.createdAt = createdAt;
    }

    public static Account passenger(String phone, String passwordHash, long passengerId, Instant now) {
        return new Account(phone, passwordHash, Role.PASSENGER, passengerId, null, now);
    }

    public static Account driver(String phone, String passwordHash, long driverId, Instant now) {
        return new Account(phone, passwordHash, Role.DRIVER, null, driverId, now);
    }

    public static Account admin(String phone, String passwordHash, Instant now) {
        return new Account(phone, passwordHash, Role.ADMIN, null, null, now);
    }

    /**
     * Отозвать все выданные токены. JWT хранит iat с точностью до секунды, поэтому момент округляется вниз:
     * токен, выданный сразу после отзыва (в ту же секунду), должен остаться действительным.
     */
    public void revokeTokens(Instant now) {
        this.tokensValidAfter = now.truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
    }

    /** Новый пароль; все ранее выданные токены отзываются. */
    public void changePassword(String newPasswordHash, Instant now) {
        this.passwordHash = newPasswordHash;
        revokeTokens(now);
    }

    /** Токен с этим iat всё ещё действителен? */
    public boolean acceptsTokenIssuedAt(Instant issuedAt) {
        return tokensValidAfter == null || (issuedAt != null && !issuedAt.isBefore(tokensValidAfter));
    }

    public Instant getTokensValidAfter() {
        return tokensValidAfter;
    }

    public Long getId() {
        return id;
    }

    public String getLogin() {
        return login;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public Role getRole() {
        return role;
    }

    public Long getPassengerId() {
        return passengerId;
    }

    public Long getDriverId() {
        return driverId;
    }
}
