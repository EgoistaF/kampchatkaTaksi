package ru.taksi.order;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/** Сообщение в чате заказа. Только добавляется. */
@Entity
@Table(name = "order_message")
public class OrderMessage {

    public enum Sender { PASSENGER, DRIVER }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "order_id", nullable = false, updatable = false)
    private UUID orderId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false)
    private Sender sender;

    @Column(nullable = false, updatable = false, length = 500)
    private String text;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected OrderMessage() {
    }

    public OrderMessage(UUID orderId, Sender sender, String text, Instant createdAt) {
        this.orderId = orderId;
        this.sender = sender;
        this.text = text;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public Sender getSender() { return sender; }
    public String getText() { return text; }
    public Instant getCreatedAt() { return createdAt; }
}
