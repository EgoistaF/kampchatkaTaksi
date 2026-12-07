package ru.taksi.auth;

import org.springframework.http.HttpStatus;
import ru.taksi.api.DomainException;

/**
 * Кто прислал запрос — по проверенному JWT и актуальной записи в БД. Это principal в SecurityContext;
 * контроллеры получают его через {@code @AuthenticationPrincipal}.
 */
public record AuthenticatedAccount(long accountId, Account.Role role, Long passengerId, Long driverId) {

    static AuthenticatedAccount of(Account a) {
        return new AuthenticatedAccount(a.getId(), a.getRole(), a.getPassengerId(), a.getDriverId());
    }

    /**
     * Id пассажира текущей учётки. Роль уже проверена в SecurityConfig по пути запроса; это вторая линия
     * защиты на случай, если метод окажется вне правила: без пассажира — 403, а не null в сервисе.
     */
    public long requirePassengerId() {
        if (passengerId == null) {
            throw forbidden();
        }
        return passengerId;
    }

    public long requireDriverId() {
        if (driverId == null) {
            throw forbidden();
        }
        return driverId;
    }

    private static DomainException forbidden() {
        return new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Недостаточно прав для этого действия");
    }
}
