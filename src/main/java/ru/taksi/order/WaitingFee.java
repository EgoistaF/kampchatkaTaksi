package ru.taksi.order;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;

/**
 * Платное ожидание: первые {@link #FREE} после «водитель на месте» бесплатно, дальше каждая начатая минута —
 * по цене минуты тарифа c_t (без коэффициента спроса). Итог округляется до целых, как цена поездки.
 */
public final class WaitingFee {

    public static final Duration FREE = Duration.ofMinutes(2);

    private WaitingFee() {
    }

    /** Платные минуты: 2 мин 00 с → 0, 2 мин 01 с → 1, 3 мин 00 с → 1, 3 мин 01 с → 2. */
    public static long paidMinutes(Instant arrivedAt, Instant startedAt) {
        long paidSeconds = Duration.between(arrivedAt, startedAt).minus(FREE).toSeconds();
        return paidSeconds <= 0 ? 0 : (paidSeconds + 59) / 60;
    }

    public static BigDecimal fee(Instant arrivedAt, Instant startedAt, BigDecimal ratePerMinute) {
        if (arrivedAt == null || ratePerMinute == null) {
            return BigDecimal.ZERO;
        }
        return ratePerMinute.multiply(BigDecimal.valueOf(paidMinutes(arrivedAt, startedAt)))
                .setScale(0, RoundingMode.HALF_UP);
    }
}
