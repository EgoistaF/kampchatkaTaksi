package ru.taksi.auth;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import ru.taksi.api.DomainException;
import ru.taksi.config.TaksiProperties;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.function.BooleanSupplier;

/**
 * Ограничение подбора пароля: не больше loginMaxFailures неудач на один логин за loginFailureWindow.
 *
 * <ul>
 *   <li>Ключ — HMAC от логина с ключом из JWT-секрета: одинаков на всех экземплярах и после перезапуска,
 *       а телефон в таблице не хранится. Счёт ведётся и для несуществующих телефонов — иначе по 429
 *       можно было бы узнать, зарегистрирован ли номер.</li>
 *   <li>Попытки одного логина выполняются по очереди (advisory-блокировка на ключ): пачка параллельных
 *       запросов не проскочит между «посчитали неудачи» и «записали неудачу».</li>
 *   <li>Своя транзакция (REQUIRES_NEW): неудача фиксируется, даже если вызывающий код затем откатится.</li>
 * </ul>
 * Компромисс: зная телефон, можно на окно заблокировать вход его владельцу. Для учебного сервиса это
 * приемлемее, чем неограниченный перебор паролей.
 */
@Component
public class LoginThrottle {

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final TaksiProperties.Auth props;
    private final Clock clock;
    private final SecretKeySpec hmacKey;

    public LoginThrottle(JdbcTemplate jdbc, PlatformTransactionManager txManager, TaksiProperties properties,
                         Clock clock) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
        this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.props = properties.auth();
        this.clock = clock;
        // отдельный ключ, выведенный из секрета JWT: сам секрет для подписи токенов здесь не используется
        this.hmacKey = new SecretKeySpec(hmac(props.jwtSecret().getBytes(StandardCharsets.UTF_8),
                "login-throttle-v1"), "HmacSHA256");
    }

    /**
     * Проверить пароль с учётом лимита.
     *
     * @param passwordMatches проверка пароля (BCrypt); не вызывается, если лимит исчерпан
     * @return результат проверки; неудача уже записана
     * @throws DomainException 429 TOO_MANY_LOGIN_ATTEMPTS — лимит исчерпан, пароль не проверялся
     */
    public boolean attempt(String login, BooleanSupplier passwordMatches) {
        String key = keyOf(login);
        Boolean ok = tx.execute(status -> {
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, key);
            Instant now = Instant.now(clock);
            Integer failures = jdbc.queryForObject(
                    "SELECT count(*) FROM login_failure WHERE login_key = ? AND created_at > ?",
                    Integer.class, key, Timestamp.from(now.minus(props.loginFailureWindow())));
            if (failures != null && failures >= props.loginMaxFailures()) {
                throw new DomainException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_LOGIN_ATTEMPTS",
                        "Слишком много неудачных попыток входа. Повторите через "
                                + props.loginFailureWindow().toMinutes() + " мин");
            }
            boolean matches = passwordMatches.getAsBoolean();
            if (matches) {
                jdbc.update("DELETE FROM login_failure WHERE login_key = ?", key);
            } else {
                jdbc.update("INSERT INTO login_failure (login_key, created_at) VALUES (?, ?)", key, Timestamp.from(now));
            }
            return matches;
        });
        return Boolean.TRUE.equals(ok);
    }

    /** Удалить записи старше окна — они уже не влияют на лимит. */
    public int purgeExpired() {
        return jdbc.update("DELETE FROM login_failure WHERE created_at <= ?",
                Timestamp.from(Instant.now(clock).minus(props.loginFailureWindow())));
    }

    String keyOf(String login) {
        return HexFormat.of().formatHex(hmac(hmacKey.getEncoded(), login.strip()));
    }

    private static byte[] hmac(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 недоступен", e);
        }
    }
}
