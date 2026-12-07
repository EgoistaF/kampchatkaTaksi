package ru.taksi.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Не даёт таблице неудачных входов расти бесконечно: строки старше окна не влияют на лимит. */
@Component
public class LoginFailureCleanup {

    private static final Logger log = LoggerFactory.getLogger(LoginFailureCleanup.class);

    private final LoginThrottle throttle;

    public LoginFailureCleanup(LoginThrottle throttle) {
        this.throttle = throttle;
    }

    @Scheduled(fixedDelayString = "PT10M", initialDelayString = "PT1M")
    public void purge() {
        int deleted = throttle.purgeExpired();
        if (deleted > 0) {
            log.info("Удалено устаревших неудачных входов: {}", deleted);
        }
    }
}
