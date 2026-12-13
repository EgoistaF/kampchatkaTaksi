package ru.taksi.order;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;

/**
 * Гарантия подачи KT: водитель принял заказ — сервис обещает приехать за прогноз подачи + {@link #GRACE}.
 * Опоздал сильнее — пассажир автоматически получает скидку {@link #DISCOUNT_RATE} от цены поездки;
 * её оплачивает сервис из своей комиссии (см. SettlementCalculator#withGuarantee), водитель не теряет ничего.
 */
public final class PickupGuarantee {

    public static final Duration GRACE = Duration.ofMinutes(5);
    public static final BigDecimal DISCOUNT_RATE = new BigDecimal("0.10");

    private PickupGuarantee() {
    }

    /** Срок подачи: сейчас + км подачи / средняя скорость + запас. */
    public static Instant deadline(Instant acceptedAt, BigDecimal pickupKm, double avgSpeedKmh) {
        long seconds = Math.round(pickupKm.doubleValue() / avgSpeedKmh * 3600);
        return acceptedAt.plusSeconds(seconds).plus(GRACE);
    }

    /** Скидка при прибытии: 0, если успел или срока не было; иначе 10% цены, округлённые до целых. */
    public static BigDecimal discount(Instant deadline, Instant arrivedAt, BigDecimal price) {
        if (deadline == null || !arrivedAt.isAfter(deadline)) {
            return BigDecimal.ZERO;
        }
        return price.multiply(DISCOUNT_RATE).setScale(0, RoundingMode.HALF_UP);
    }
}
