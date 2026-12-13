package ru.taksi.order;

import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.taksi.api.DomainException;
import ru.taksi.order.OrderMessage.Sender;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Чат пассажира и водителя по заказу.
 * Читать и писать может только пассажир — владелец заказа и водитель, назначенный на заказ; остальным 404
 * (не раскрываем, что заказ существует). Писать — только пока водитель назначен и заказ не завершён.
 */
@Service
public class ChatService {

    public static final int MAX_TEXT = 500;
    /** Потолок сообщений на заказ: защита от засорения базы одним клиентом. */
    public static final int MAX_MESSAGES_PER_ORDER = 200;
    public static final int PAGE = 100;

    private final RideOrderRepository orders;
    private final OrderMessageRepository messages;
    private final Clock clock;

    public ChatService(RideOrderRepository orders, OrderMessageRepository messages, Clock clock) {
        this.orders = orders;
        this.messages = messages;
        this.clock = clock;
    }

    public record MessageResponse(Long id, Sender from, String text, Instant createdAt) {
        static MessageResponse of(OrderMessage m) {
            return new MessageResponse(m.getId(), m.getSender(), m.getText(), m.getCreatedAt());
        }
    }

    @Transactional(readOnly = true)
    public List<MessageResponse> passengerMessages(Long passengerId, UUID orderId, long afterId) {
        passengerOrder(passengerId, orderId);
        return list(orderId, afterId);
    }

    @Transactional(readOnly = true)
    public List<MessageResponse> driverMessages(Long driverId, UUID orderId, long afterId) {
        driverOrder(driverId, orderId);
        return list(orderId, afterId);
    }

    @Transactional
    public MessageResponse passengerSends(Long passengerId, UUID orderId, String text) {
        return save(passengerOrder(passengerId, orderId), Sender.PASSENGER, text);
    }

    @Transactional
    public MessageResponse driverSends(Long driverId, UUID orderId, String text) {
        return save(driverOrder(driverId, orderId), Sender.DRIVER, text);
    }

    private RideOrder passengerOrder(Long passengerId, UUID orderId) {
        if (passengerId == null) throw notFound();
        return orders.findOwned(orderId, passengerId).orElseThrow(ChatService::notFound);
    }

    private RideOrder driverOrder(Long driverId, UUID orderId) {
        if (driverId == null) throw notFound();
        return orders.findById(orderId).filter(o -> o.isAssignedTo(driverId)).orElseThrow(ChatService::notFound);
    }

    private List<MessageResponse> list(UUID orderId, long afterId) {
        return messages.findByOrderIdAndIdGreaterThanOrderById(orderId, Math.max(0, afterId), PageRequest.of(0, PAGE))
                .stream().map(MessageResponse::of).toList();
    }

    private MessageResponse save(RideOrder order, Sender sender, String raw) {
        String text = raw == null ? "" : raw.strip();
        if (text.isEmpty() || text.length() > MAX_TEXT) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR",
                    "Сообщение: от 1 до " + MAX_TEXT + " символов");
        }
        if (!order.getStatus().holdsDriver()) {
            throw new DomainException(HttpStatus.CONFLICT, "CHAT_CLOSED",
                    "Писать можно, пока водитель назначен и поездка не завершена");
        }
        if (messages.countByOrderId(order.getId()) >= MAX_MESSAGES_PER_ORDER) {
            throw new DomainException(HttpStatus.CONFLICT, "CHAT_LIMIT",
                    "В чате заказа не больше " + MAX_MESSAGES_PER_ORDER + " сообщений");
        }
        return MessageResponse.of(messages.save(new OrderMessage(order.getId(), sender, text, Instant.now(clock))));
    }

    private static DomainException notFound() {
        return new DomainException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "Заказ не найден");
    }
}
