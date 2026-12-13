package ru.taksi.order;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/** Граница бесплатного ожидания и округление: ошибка здесь — пассажиру выставят лишние деньги. */
class WaitingFeeTest {

    private static final Instant T = Instant.parse("2026-12-08T08:00:00Z");

    @Test
    void firstTwoMinutesAreFree() {
        assertThat(WaitingFee.paidMinutes(T, T.plusSeconds(0))).isZero();
        assertThat(WaitingFee.paidMinutes(T, T.plusSeconds(120))).isZero();
        assertThat(WaitingFee.paidMinutes(T, T.plusSeconds(121))).isEqualTo(1);   // начатая минута
        assertThat(WaitingFee.paidMinutes(T, T.plusSeconds(180))).isEqualTo(1);
        assertThat(WaitingFee.paidMinutes(T, T.plusSeconds(181))).isEqualTo(2);
    }

    @Test
    void feeIsRateTimesMinutesRoundedToWholeUnits() {
        // Эконом Бишкек: c_t = 3,7 сом; 4 мин 30 с → 3 платные минуты → 11,1 → 11 сом
        assertThat(WaitingFee.fee(T, T.plusSeconds(270), new BigDecimal("3.70"))).isEqualByComparingTo("11");
        assertThat(WaitingFee.fee(T, T.plusSeconds(100), new BigDecimal("3.70"))).isEqualByComparingTo("0");
        assertThat(WaitingFee.fee(null, T, new BigDecimal("3.70"))).isEqualByComparingTo("0");
    }
}
