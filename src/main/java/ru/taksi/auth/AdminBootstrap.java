package ru.taksi.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import ru.taksi.config.TaksiProperties;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Первый администратор из настроек (TAKSI_ADMIN_PHONE / TAKSI_ADMIN_PASSWORD). Создаётся, только если учётки
 * с этим телефоном ещё нет; существующая не меняется (пароль из настроек повторно не применяется).
 * Неверные настройки останавливают запуск: лучше не стартовать, чем молча остаться без администратора.
 */
@Component
public class AdminBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminBootstrap.class);
    private static final Pattern E164 = Pattern.compile("^\\+[1-9][0-9]{7,14}$");
    private static final int MIN_PASSWORD = 8;

    private final AccountRepository accounts;
    private final PasswordEncoder encoder;
    private final TaksiProperties.Auth props;
    private final Clock clock;

    public AdminBootstrap(AccountRepository accounts, PasswordEncoder encoder, TaksiProperties properties,
                          Clock clock) {
        this.accounts = accounts;
        this.encoder = encoder;
        this.props = properties.auth();
        this.clock = clock;
    }

    @Override
    public void run(ApplicationArguments args) {
        ensureAdmin();
    }

    /** @return true, если учётка администратора создана этим вызовом. */
    public boolean ensureAdmin() {
        String phone = blankToNull(props.adminPhone());
        String password = blankToNull(props.adminPassword());
        if (phone == null && password == null) {
            return false;
        }
        if (phone == null || password == null) {
            throw new IllegalStateException("Задайте оба параметра: TAKSI_ADMIN_PHONE и TAKSI_ADMIN_PASSWORD");
        }
        if (!E164.matcher(phone).matches()) {
            throw new IllegalStateException("TAKSI_ADMIN_PHONE: телефон в формате E.164, например +70000000000");
        }
        int bytes = password.getBytes(StandardCharsets.UTF_8).length;
        if (password.length() < MIN_PASSWORD || bytes > AuthService.BCRYPT_MAX_BYTES) {
            throw new IllegalStateException("TAKSI_ADMIN_PASSWORD: от " + MIN_PASSWORD + " символов и не больше "
                    + AuthService.BCRYPT_MAX_BYTES + " байт");
        }
        Optional<Account> existing = accounts.findByLogin(phone);
        if (existing.isPresent()) {
            if (existing.get().getRole() != Account.Role.ADMIN) {
                log.warn("Администратор не создан: телефон {} уже занят учёткой с ролью {}", phone,
                        existing.get().getRole());
            }
            return false;
        }
        try {
            accounts.saveAndFlush(Account.admin(phone, encoder.encode(password), Instant.now(clock)));
        } catch (DataIntegrityViolationException e) {
            return false;   // другой экземпляр сервиса успел создать ту же учётку
        }
        log.info("Создана учётка администратора {}", phone);
        return true;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }
}
