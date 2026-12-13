package ru.taksi.order;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import ru.taksi.driver.Driver;
import ru.taksi.quote.PriceQuote;

import java.time.Instant;
import java.util.UUID;

/**
 * Заказ. Цена не хранится отдельно — она берётся из неизменяемого quote, на который ссылается заказ.
 * Менять статус можно только через {@link #apply}: он проверяет таблицу переходов {@link OrderAction}.
 */
@Entity
@Table(name = "ride_order")
public class RideOrder {

    @Id
    private UUID id;

    @Column(name = "passenger_id", nullable = false, updatable = false)
    private Long passengerId;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "quote_id", nullable = false, updatable = false)
    private PriceQuote quote;

    @Column(name = "idempotency_key", nullable = false, updatable = false)
    private String idempotencyKey;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private OrderStatus status;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "driver_id")
    private Driver driver;

    /** Км подачи по прогнозу на момент назначения — для расхода топлива (этап 5). */
    @Column(name = "pickup_km")
    private java.math.BigDecimal pickupKm;

    @Column(name = "cancelled_by")
    private String cancelledBy;

    /** Кто поедет, если заказали для другого человека; null — заказчик едет сам. */
    @Column(name = "rider_name")
    private String riderName;
    @Column(name = "rider_phone")
    private String riderPhone;
    /** PIN посадки: пассажир называет его водителю, без него поездку не начать. Водителю не отдаётся. */
    @Column(name = "boarding_pin", length = 4)
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.CHAR)
    private String boardingPin;
    @Column(name = "pin_attempts", nullable = false)
    private short pinAttempts;
    /** Поездка на время: к какому моменту подать и с какого момента искать водителя; null — «сейчас». */
    @Column(name = "scheduled_at")
    private Instant scheduledAt;
    @Column(name = "search_from")
    private Instant searchFrom;

    /** Гарантия подачи: срок = прогноз подачи при «Принять» + запас; позже срока — скидка. */
    @Column(name = "pickup_deadline")
    private Instant pickupDeadline;
    @Column(name = "guarantee_discount", nullable = false)
    private java.math.BigDecimal guaranteeDiscount = java.math.BigDecimal.ZERO;

    /** Секрет ссылки «поделиться поездкой»; null — не делились или ссылку отозвали. */
    @Column(name = "share_token")
    private String shareToken;

    /** Машина клиента для автоуслуг (трезвый водитель, помощь на дороге, эвакуатор); null — такси. */
    @jakarta.persistence.Embedded
    private ClientCar clientCar;

    /** Посылка; null — обычная поездка такси. */
    @jakarta.persistence.Embedded
    private DeliveryDetails delivery;

    /** Когда водитель нажал «Я на месте» — отсюда считается ожидание. */
    @Column(name = "arrived_at")
    private Instant arrivedAt;
    /** Цена минуты ожидания, зафиксированная в момент прибытия (c_t тарифа). */
    @Column(name = "waiting_rate")
    private java.math.BigDecimal waitingRate;
    /** Плата за ожидание сверх бесплатных минут; начисляется при START. */
    @Column(name = "waiting_fee", nullable = false)
    private java.math.BigDecimal waitingFee = java.math.BigDecimal.ZERO;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Column(name = "completed_at")
    private Instant completedAt;
    @Column(name = "cancelled_at")
    private Instant cancelledAt;

    @Version
    private long version;

    protected RideOrder() {
    }

    public RideOrder(UUID id, Long passengerId, PriceQuote quote, String idempotencyKey, Instant now) {
        this.id = id;
        this.passengerId = passengerId;
        this.quote = quote;
        this.idempotencyKey = idempotencyKey;
        this.status = OrderAction.CREATE.target();
        this.createdAt = now;
        this.updatedAt = now;
    }

    /**
     * Переход по машине состояний. Водитель задаётся только для ASSIGN, снимается при DECLINE и DRIVER_CANCEL,
     * а при отмене пассажиром остаётся в истории.
     *
     * @return статус до перехода
     */
    OrderStatus apply(OrderAction action, Driver assignedDriver, Instant now) {
        if (!action.allowedFrom(status)) {
            throw new IllegalStateException(action + " is not allowed from " + status);
        }
        OrderStatus before = status;
        status = action.target();
        updatedAt = now;
        switch (action) {
            case ASSIGN -> driver = assignedDriver;
            case DECLINE, DRIVER_CANCEL, OFFER_TIMEOUT -> {
                driver = null;
                pickupKm = null;
                arrivedAt = null;      // новый водитель — новое ожидание
                waitingRate = null;
                pickupDeadline = null; // и новое обещание подачи
            }
            case ARRIVE -> {
                arrivedAt = now;
                guaranteeDiscount = PickupGuarantee.discount(pickupDeadline, now, quote.getTotal());
            }
            case START -> waitingFee = WaitingFee.fee(waitingStart(), now, waitingRate);
            case COMPLETE -> completedAt = now;
            case PASSENGER_CANCEL -> {
                cancelledAt = now;
                cancelledBy = "PASSENGER";
            }
            case SEARCH_TIMEOUT -> {
                cancelledAt = now;
                cancelledBy = "SYSTEM";
            }
            default -> {
                // остальные переходы меняют только статус
            }
        }
        return before;
    }

    void recordPickup(java.math.BigDecimal km) {
        this.pickupKm = km;
    }

    public java.math.BigDecimal getPickupKm() {
        return pickupKm;
    }

    void setShareToken(String token) {
        this.shareToken = token;
    }

    public String getShareToken() {
        return shareToken;
    }

    void setRider(String name, String phone) {
        this.riderName = name;
        this.riderPhone = phone;
    }

    void protectWithPin(String pin) {
        this.boardingPin = pin;
    }

    /** Неверная попытка ввода PIN; счётчик ограничивает перебор 10 000 вариантов. */
    void failPinAttempt() {
        pinAttempts++;
    }

    public String getRiderName() {
        return riderName;
    }

    public String getRiderPhone() {
        return riderPhone;
    }

    public String getBoardingPin() {
        return boardingPin;
    }

    public int getPinAttempts() {
        return pinAttempts;
    }

    void attachClientCar(ClientCar car) {
        this.clientCar = car;
    }

    public ClientCar getClientCar() {
        return clientCar;
    }

    void attachDelivery(DeliveryDetails delivery) {
        this.delivery = delivery;
    }

    public DeliveryDetails getDelivery() {
        return delivery;
    }

    void fixWaitingRate(java.math.BigDecimal ratePerMinute) {
        this.waitingRate = ratePerMinute;
    }

    public Instant getArrivedAt() {
        return arrivedAt;
    }

    public java.math.BigDecimal getWaitingRate() {
        return waitingRate;
    }

    /** В масштабе цены из quote (целые единицы валюты): в JSON «11», а не «11.00» из NUMERIC(12,2). */
    public java.math.BigDecimal getWaitingFee() {
        return waitingFee.setScale(quote.getTotal().scale(), java.math.RoundingMode.HALF_UP);
    }

    /** Цена поездки с ожиданием, до скидки гарантии: от неё считаются доли водителя, парка и налоги. */
    public java.math.BigDecimal grossPrice() {
        return quote.getTotal().add(getWaitingFee());
    }

    /** К оплате пассажиром: цена + ожидание − скидка гарантии подачи. */
    public java.math.BigDecimal totalPrice() {
        return grossPrice().subtract(getGuaranteeDiscount());
    }

    void schedule(Instant at, Instant searchFrom) {
        this.scheduledAt = at;
        this.searchFrom = searchFrom;
    }

    public Instant getScheduledAt() {
        return scheduledAt;
    }

    public Instant getSearchFrom() {
        return searchFrom;
    }

    /** Ожидание считается с прибытия, но для поездки на время — не раньше назначенного времени: ранний приезд не платный. */
    public Instant waitingStart() {
        if (arrivedAt == null) return null;
        return scheduledAt != null && scheduledAt.isAfter(arrivedAt) ? scheduledAt : arrivedAt;
    }

    void promisePickup(Instant deadline) {
        this.pickupDeadline = deadline;
    }

    public Instant getPickupDeadline() {
        return pickupDeadline;
    }

    public java.math.BigDecimal getGuaranteeDiscount() {
        return guaranteeDiscount.setScale(quote.getTotal().scale(), java.math.RoundingMode.HALF_UP);
    }

    public boolean isAssignedTo(Long driverId) {
        return driver != null && driver.getId().equals(driverId);
    }

    public UUID getId() {
        return id;
    }

    public Long getPassengerId() {
        return passengerId;
    }

    public PriceQuote getQuote() {
        return quote;
    }

    public String getIdempotencyKey() {
        return idempotencyKey;
    }

    public OrderStatus getStatus() {
        return status;
    }

    public Driver getDriver() {
        return driver;
    }

    public String getCancelledBy() {
        return cancelledBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getCompletedAt() {
        return completedAt;
    }

    public Instant getCancelledAt() {
        return cancelledAt;
    }
}
