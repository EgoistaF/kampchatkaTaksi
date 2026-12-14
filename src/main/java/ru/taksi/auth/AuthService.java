package ru.taksi.auth;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import ru.taksi.api.DomainException;
import ru.taksi.auth.AuthDtos.ChangePasswordRequest;
import ru.taksi.auth.AuthDtos.LoginRequest;
import ru.taksi.auth.AuthDtos.RegisterRequest;
import ru.taksi.auth.AuthDtos.RegisterResponse;
import ru.taksi.auth.AuthDtos.TokenResponse;
import ru.taksi.passenger.Passenger;
import ru.taksi.passenger.PassengerRepository;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;

/** Регистрация пассажира с паролем, вход по телефону и паролю, выпуск JWT. */
@Service
public class AuthService {

    /** Предел BCrypt: байты сверх 72 не участвуют в хэше, поэтому такой пароль отклоняется, а не обрезается. */
    static final int BCRYPT_MAX_BYTES = 72;

    private final AccountRepository accounts;
    private final PassengerRepository passengers;
    private final PasswordEncoder encoder;
    private final JwtTokens tokens;
    private final LoginThrottle throttle;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final SharedDemoAccounts sharedDemo;
    /** Хэш для сверки, когда учётки нет: время ответа не выдаёт, зарегистрирован ли телефон. */
    private final String dummyHash;

    public AuthService(AccountRepository accounts, PassengerRepository passengers, PasswordEncoder encoder,
                       JwtTokens tokens, LoginThrottle throttle, PlatformTransactionManager txManager,
                       Clock clock, SharedDemoAccounts sharedDemo) {
        this.accounts = accounts;
        this.passengers = passengers;
        this.encoder = encoder;
        this.tokens = tokens;
        this.throttle = throttle;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.sharedDemo = sharedDemo;
        this.dummyHash = encoder.encode("dummy-password-for-timing");
    }

    /**
     * Пассажир и его учётка — одной транзакцией. Повтор телефона (в том числе одновременный) — 409:
     * второй запрос упирается в UNIQUE (passenger.phone / account.login) и откатывается целиком.
     */
    @Transactional
    public RegisterResponse register(RegisterRequest request) {
        requireBcryptLength(request.password());
        String hash = encoder.encode(request.password());   // до записи в БД: блокировки не держатся во время хэширования
        String phone = request.phone();
        if (passengers.existsByPhone(phone) || accounts.existsByLogin(phone)) {
            throw phoneTaken();
        }
        Instant now = Instant.now(clock);
        Account account;
        try {
            Passenger passenger = passengers.saveAndFlush(new Passenger(request.fullName().strip(), phone, now));
            account = accounts.saveAndFlush(Account.passenger(phone, hash, passenger.getId(), now));
        } catch (DataIntegrityViolationException e) {
            throw phoneTaken();
        }
        TokenResponse token = issue(account, now);
        return new RegisterResponse(account.getPassengerId(), token.accessToken(), token.tokenType(), token.expiresAt());
    }

    /**
     * Неверный пароль и неизвестный телефон неразличимы: одинаковые код, текст и (примерно) время ответа.
     * Лимит неудач (LoginThrottle) действует и на несуществующие телефоны — 429 тоже ничего не выдаёт.
     * Без внешней транзакции: неудача фиксируется своей транзакцией в LoginThrottle и не откатывается 401.
     */
    public TokenResponse login(LoginRequest request) {
        Optional<Account> account = accounts.findByLogin(request.phone());
        boolean tooLong = request.password().getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES;
        String candidate = tooLong ? "" : request.password();
        boolean ok = throttle.attempt(request.phone(), () -> {
            boolean matches = encoder.matches(candidate, account.map(Account::getPasswordHash).orElse(dummyHash));
            return account.isPresent() && !tooLong && matches;
        });
        if (!ok) {
            throw new DomainException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Неверный телефон или пароль");
        }
        return issue(account.get(), Instant.now(clock));
    }

    /**
     * Смена пароля: нужен текущий пароль (украденный токен не даёт сменить пароль) и действует тот же лимит
     * неудач, что и для входа. Все ранее выданные токены отзываются; в ответе — новый токен.
     */
    public TokenResponse changePassword(AuthenticatedAccount me, ChangePasswordRequest request) {
        requireBcryptLength(request.newPassword());
        Account account = accounts.findById(me.accountId()).orElseThrow(AuthService::accountGone);
        if (sharedDemo.isShared(account.getLogin())) {   // до проверки пароля: попытка не тратит лимит
            throw new DomainException(HttpStatus.FORBIDDEN, "DEMO_ACCOUNT_LOCKED",
                    "У демо-учётки пароль общий для стенда и не меняется");
        }
        boolean currentTooLong = request.currentPassword().getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES;
        boolean ok = throttle.attempt(account.getLogin(),
                () -> !currentTooLong && encoder.matches(request.currentPassword(), account.getPasswordHash()));
        if (!ok) {
            throw new DomainException(HttpStatus.FORBIDDEN, "INVALID_CURRENT_PASSWORD", "Текущий пароль неверен");
        }
        String newHash = encoder.encode(request.newPassword());   // BCrypt вне транзакции: строка не блокируется надолго
        Instant now = Instant.now(clock);
        Account updated = tx.execute(status -> {
            Account locked = accounts.findForUpdateById(me.accountId()).orElseThrow(AuthService::accountGone);
            locked.changePassword(newHash, now);
            return locked;
        });
        return issue(updated, now);
    }

    /** «Выйти на всех устройствах»: отзываются все токены учётки, включая текущий. */
    public void logoutAll(AuthenticatedAccount me) {
        Instant now = Instant.now(clock);
        tx.executeWithoutResult(status -> accounts.findForUpdateById(me.accountId())
                .orElseThrow(AuthService::accountGone)
                .revokeTokens(now));
    }

    private static DomainException accountGone() {
        return new DomainException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Учётная запись не найдена");
    }

    private TokenResponse issue(Account account, Instant now) {
        return tokens.issue(account.getId(), account.getRole(), now);
    }

    static void requireBcryptLength(String password) {
        if (password.getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "PASSWORD_TOO_LONG",
                    "Пароль длиннее " + BCRYPT_MAX_BYTES + " байт (кириллица — 2 байта на символ)");
        }
    }

    private static DomainException phoneTaken() {
        return new DomainException(HttpStatus.CONFLICT, "PHONE_TAKEN", "Телефон уже зарегистрирован");
    }
}
