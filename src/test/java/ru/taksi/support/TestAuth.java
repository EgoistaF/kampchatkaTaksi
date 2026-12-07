package ru.taksi.support;

import org.springframework.jdbc.core.JdbcTemplate;
import ru.taksi.auth.Account;
import ru.taksi.auth.JwtTokens;

import java.time.Clock;
import java.time.Instant;

/**
 * Токены для интеграционных тестов: учётка создаётся прямо в БД (без BCrypt — вход по паролю здесь не нужен),
 * токен подписывается тем же JwtTokens, что и в приложении. Вход по паролю проверяет AuthIntegrationTest.
 */
public final class TestAuth {

    private final JdbcTemplate jdbc;
    private final JwtTokens tokens;
    private final Clock clock;

    public TestAuth(JdbcTemplate jdbc, JwtTokens tokens, Clock clock) {
        this.jdbc = jdbc;
        this.tokens = tokens;
        this.clock = clock;
    }

    /** Значение заголовка Authorization для пассажира (учётка создаётся при первом обращении). */
    public String passenger(long passengerId) {
        Long id = jdbc.queryForObject("""
                INSERT INTO account (login, password_hash, role, passenger_id, created_at)
                VALUES (?, 'not-a-bcrypt-hash', 'PASSENGER', ?, now())
                ON CONFLICT (passenger_id) DO UPDATE SET login = account.login
                RETURNING id""", Long.class, "test-passenger-" + passengerId, passengerId);
        return bearer(id, Account.Role.PASSENGER);
    }

    public String driver(long driverId) {
        Long id = jdbc.queryForObject("""
                INSERT INTO account (login, password_hash, role, driver_id, created_at)
                VALUES (?, 'not-a-bcrypt-hash', 'DRIVER', ?, now())
                ON CONFLICT (driver_id) DO UPDATE SET login = account.login
                RETURNING id""", Long.class, "test-driver-" + driverId, driverId);
        return bearer(id, Account.Role.DRIVER);
    }

    public String admin() {
        Long id = jdbc.queryForObject("""
                INSERT INTO account (login, password_hash, role, created_at)
                VALUES ('test-admin', 'not-a-bcrypt-hash', 'ADMIN', now())
                ON CONFLICT (login) DO UPDATE SET login = account.login
                RETURNING id""", Long.class);
        return bearer(id, Account.Role.ADMIN);
    }

    private String bearer(Long accountId, Account.Role role) {
        return "Bearer " + tokens.issue(accountId, role, Instant.now(clock)).accessToken();
    }
}
