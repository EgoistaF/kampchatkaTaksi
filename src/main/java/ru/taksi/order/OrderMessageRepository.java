package ru.taksi.order;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface OrderMessageRepository extends JpaRepository<OrderMessage, Long> {

    /** Сообщения после {@code afterId} по возрастанию — клиент опрашивает чат, передавая id последнего. */
    List<OrderMessage> findByOrderIdAndIdGreaterThanOrderById(UUID orderId, long afterId, Pageable page);

    long countByOrderId(UUID orderId);
}
