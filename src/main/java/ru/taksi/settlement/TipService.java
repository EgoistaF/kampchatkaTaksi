package ru.taksi.settlement;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.taksi.api.DomainException;
import ru.taksi.order.OrderStatus;
import ru.taksi.order.RideOrder;
import ru.taksi.order.RideOrderRepository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/**
 * Чаевые KT: целиком водителю — без комиссии сервиса, доли парка и налогов сервиса.
 * Оставить может только пассажир-заказчик, после завершения поездки, один раз, в течение {@link #WINDOW}.
 * Сумма — от 1 до цены поездки (защита от опечатки «11600» вместо «116»).
 */
@Service
public class TipService {

    public static final Duration WINDOW = Duration.ofHours(24);

    private final RideOrderRepository orders;
    private final RideSettlementRepository settlements;
    private final Clock clock;

    public TipService(RideOrderRepository orders, RideSettlementRepository settlements, Clock clock) {
        this.orders = orders;
        this.settlements = settlements;
        this.clock = clock;
    }

    public record TipResponse(UUID orderId, BigDecimal tip, String currency) {
    }

    /** Повтор с той же суммой (обрыв сети) — 200 с тем же результатом; другая сумма после первой — 409. */
    @Transactional
    public TipResponse tip(Long passengerId, UUID orderId, BigDecimal raw) {
        RideOrder order = passengerId == null ? null : orders.findOwned(orderId, passengerId).orElse(null);
        if (order == null) {
            throw new DomainException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "Заказ не найден");
        }
        if (order.getStatus() != OrderStatus.COMPLETED) {
            throw new DomainException(HttpStatus.CONFLICT, "TIP_NOT_ALLOWED", "Чаевые — после завершённой поездки");
        }
        Instant now = Instant.now(clock);
        if (order.getCompletedAt().plus(WINDOW).isBefore(now)) {
            throw new DomainException(HttpStatus.CONFLICT, "TIP_NOT_ALLOWED", "Чаевые можно оставить в течение суток после поездки");
        }
        BigDecimal amount = raw == null ? BigDecimal.ZERO : raw.setScale(2, RoundingMode.HALF_UP);
        if (amount.compareTo(BigDecimal.ONE) < 0 || amount.compareTo(order.totalPrice()) > 0) {
            throw new DomainException(HttpStatus.UNPROCESSABLE_ENTITY, "TIP_OUT_OF_RANGE",
                    "Чаевые: от 1 до " + order.totalPrice() + " " + order.getQuote().getCurrency());
        }
        RideSettlement s = settlements.findForUpdate(orderId).orElseThrow();
        if (s.getTip().signum() > 0) {
            if (s.getTip().compareTo(amount) == 0) {
                return new TipResponse(orderId, s.getTip(), s.getCurrency());
            }
            throw new DomainException(HttpStatus.CONFLICT, "TIP_ALREADY_SET", "Чаевые за эту поездку уже оставлены");
        }
        s.addTip(amount, now);
        return new TipResponse(orderId, amount, s.getCurrency());
    }
}
