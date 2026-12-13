package ru.taksi.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Только профиль demo: учётки демо-водителям (водители из db/demo/R__demo_drivers.sql), чтобы scripts/demo.sh
 * мог войти за водителя. Пароль общий и известный — в бою этот класс не загружается.
 * Существующие учётки не меняются, отсутствующие создаются при каждом старте.
 */
@Component
@Profile("demo")
public class DemoDriverAccounts implements ApplicationRunner {

    public static final String PASSWORD = "demo-driver-pass";
    /** Имя демо-водителя → телефон для входа. */
    public static final Map<String, String> PHONES = phones();

    private static final Logger log = LoggerFactory.getLogger(DemoDriverAccounts.class);

    private final JdbcTemplate jdbc;
    private final AccountRepository accounts;
    private final PasswordEncoder encoder;
    private final Clock clock;

    public DemoDriverAccounts(JdbcTemplate jdbc, AccountRepository accounts, PasswordEncoder encoder, Clock clock) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.encoder = encoder;
        this.clock = clock;
    }

    @Override
    public void run(ApplicationArguments args) {
        log.info("Демо-учётки водителей: создано {}", ensureAccounts());
    }

    public int ensureAccounts() {
        String hash = null;
        int created = 0;
        for (Map.Entry<String, String> e : PHONES.entrySet()) {
            List<Long> ids = jdbc.queryForList("SELECT id FROM driver WHERE full_name = ?", Long.class, e.getKey());
            if (ids.size() != 1 || accounts.existsByDriverId(ids.get(0)) || accounts.existsByLogin(e.getValue())) {
                continue;
            }
            if (hash == null) {
                hash = encoder.encode(PASSWORD);   // один хэш на всех: BCrypt медленный
            }
            try {
                accounts.saveAndFlush(Account.driver(e.getValue(), hash, ids.get(0), Instant.now(clock)));
                created++;
            } catch (DataIntegrityViolationException ignored) {
                // гонка двух стартов — учётка уже есть
            }
        }
        return created;
    }

    private static Map<String, String> phones() {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 1; i <= 9; i++) {   // 6–8 — водители тарифов V11, 9 — курьер доставки (V14)
            m.put("Демо Бишкек " + i, "+99670000000" + i);
            m.put("Демо Водитель " + i, "+7900000000" + i);
        }
        for (int i = 10; i <= 12; i++) {   // автоуслуги V19 — только Бишкек: трезвый водитель, помощь, эвакуатор
            m.put("Демо Бишкек " + i, "+9967000000" + i);
        }
        return Map.copyOf(m);
    }
}
