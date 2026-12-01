package ru.taksi.demand;

import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.HexFormat;

/**
 * Обезличенный ключ клиента для дедупликации пинов: HMAC-SHA256 от IP.
 *
 * <p>Простой SHA-256 от IPv4 обратим перебором (всего 2³² адресов), поэтому используется HMAC
 * со случайным секретом, который создаётся при старте и нигде не хранится. После перезапуска ключи
 * меняются — это не страшно: дедупликация нужна только в пределах окна pin-window (10 мин).
 * Ограничение: несколько экземпляров сервиса получили бы разные секреты (сейчас экземпляр один).
 */
@Component
public class ClientKeyHasher {

    private static final String ALGORITHM = "HmacSHA256";

    private final SecretKeySpec secret;

    public ClientKeyHasher() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        this.secret = new SecretKeySpec(bytes, ALGORITHM);
    }

    /** @return 64 hex-символа или null, если адрес клиента неизвестен (пин тогда пишется без дедупликации) */
    public String keyOf(String clientAddress) {
        if (clientAddress == null || clientAddress.isBlank()) {
            return null;
        }
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(secret);
            return HexFormat.of().formatHex(mac.doFinal(clientAddress.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 недоступен", e);
        }
    }
}
