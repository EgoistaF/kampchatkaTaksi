package ru.taksi.auth;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.taksi.api.DomainException;
import ru.taksi.auth.AuthDtos.CreateDriverAccountRequest;
import ru.taksi.auth.AuthDtos.DriverAccountResponse;
import ru.taksi.driver.DriverRepository;

import java.time.Clock;
import java.time.Instant;

/** Учётка водителя создаётся администратором: сам водитель зарегистрироваться не может. */
@Service
public class DriverAccountService {

    private final AccountRepository accounts;
    private final DriverRepository drivers;
    private final PasswordEncoder encoder;
    private final Clock clock;

    public DriverAccountService(AccountRepository accounts, DriverRepository drivers, PasswordEncoder encoder,
                                Clock clock) {
        this.accounts = accounts;
        this.drivers = drivers;
        this.encoder = encoder;
        this.clock = clock;
    }

    /**
     * Одна учётка на водителя и один телефон на учётку — UNIQUE (driver_id) и UNIQUE (login). Проверки ниже
     * дают понятный код ошибки; одновременный запрос, обогнавший их, упирается в те же ограничения БД.
     */
    @Transactional
    public DriverAccountResponse create(long driverId, CreateDriverAccountRequest request) {
        AuthService.requireBcryptLength(request.password());
        if (!drivers.existsById(driverId)) {
            throw new DomainException(HttpStatus.NOT_FOUND, "DRIVER_NOT_FOUND", "Водитель не найден");
        }
        if (accounts.existsByDriverId(driverId)) {
            throw driverHasAccount();
        }
        if (accounts.existsByLogin(request.phone())) {
            throw phoneTaken();
        }
        String hash = encoder.encode(request.password());
        Account account;
        try {
            account = accounts.saveAndFlush(Account.driver(request.phone(), hash, driverId, Instant.now(clock)));
        } catch (DataIntegrityViolationException e) {
            String msg = String.valueOf(e.getMostSpecificCause().getMessage());
            throw msg.contains("account_driver_unique") ? driverHasAccount() : phoneTaken();
        }
        return new DriverAccountResponse(account.getId(), driverId, account.getLogin());
    }

    private static DomainException driverHasAccount() {
        return new DomainException(HttpStatus.CONFLICT, "DRIVER_HAS_ACCOUNT", "У водителя уже есть учётная запись");
    }

    private static DomainException phoneTaken() {
        return new DomainException(HttpStatus.CONFLICT, "PHONE_TAKEN", "Телефон уже зарегистрирован");
    }
}
