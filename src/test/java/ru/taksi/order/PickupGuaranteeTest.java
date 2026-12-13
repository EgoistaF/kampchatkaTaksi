package ru.taksi.order;

import org.junit.jupiter.api.Test;
import ru.taksi.settlement.SettlementCalculator;
import ru.taksi.settlement.SettlementCalculator.Breakdown;

import java.math.BigDecimal;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/** Гарантия подачи: граница срока и то, что скидка не задевает доход водителя и баланс статей. */
class PickupGuaranteeTest {

    private static final Instant T = Instant.parse("2026-12-08T08:00:00Z");

    @Test
    void deadlineIsForecastPlusGrace() {
        // 2 км при 24 км/ч = 5 мин + 5 мин запаса
        assertThat(PickupGuarantee.deadline(T, new BigDecimal("2.00"), 24)).isEqualTo(T.plusSeconds(600));
    }

    @Test
    void discountOnlyWhenLate() {
        Instant deadline = T.plusSeconds(600);
        assertThat(PickupGuarantee.discount(deadline, deadline, new BigDecimal("116"))).isEqualByComparingTo("0");   // ровно в срок
        assertThat(PickupGuarantee.discount(deadline, deadline.plusSeconds(1), new BigDecimal("116"))).isEqualByComparingTo("12");
        assertThat(PickupGuarantee.discount(null, T, new BigDecimal("116"))).isEqualByComparingTo("0");   // срока не было
    }

    /** Скидку оплачивает сервис: доход водителя прежний, сумма статей = оплате; больше комиссии не списать. */
    @Test
    void discountComesOutOfServiceFee() {
        Breakdown full = SettlementCalculator.calculate(new SettlementCalculator.Input(new BigDecimal("116"),
                new BigDecimal("0.16"), new BigDecimal("0.03"), new BigDecimal("0.01"), new BigDecimal("0.01"),
                new BigDecimal("4.2"), new BigDecimal("5.5")));
        Breakdown b = SettlementCalculator.withGuarantee(full, new BigDecimal("12"));
        assertThat(b.driverNet()).isEqualByComparingTo(full.driverNet());
        assertThat(b.amount()).isEqualByComparingTo("104");
        assertThat(b.serviceFee().add(b.parkFee()).add(b.incomeTax()).add(b.socialFee()).add(b.fuelCost()).add(b.driverNet()))
                .isEqualByComparingTo(b.amount());
        Breakdown capped = SettlementCalculator.withGuarantee(full, new BigDecimal("1000"));
        assertThat(capped.serviceFee()).isEqualByComparingTo("0");
        assertThat(capped.driverNet()).isEqualByComparingTo(full.driverNet());
    }
}
