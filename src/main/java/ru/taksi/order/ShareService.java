package ru.taksi.order;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.taksi.api.DomainException;
import ru.taksi.order.OrderDtos.Car;
import ru.taksi.quote.QuoteDtos.PointDto;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

/**
 * «Поделиться поездкой». Ссылку создаёт и отзывает только пассажир-заказчик. По ссылке без входа видно
 * статус, точки, водителя, машину и где он сейчас — но не телефоны, не цену и не PIN.
 * После завершения ссылка работает ещё {@link #AFTER_FINISH}, чтобы близкие увидели «поездка завершена», потом 404.
 */
@Service
public class ShareService {

    public static final Duration AFTER_FINISH = Duration.ofMinutes(30);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final RideOrderRepository orders;
    private final Clock clock;

    public ShareService(RideOrderRepository orders, Clock clock) {
        this.orders = orders;
        this.clock = clock;
    }

    public record ShareLink(String token, String path) {
    }

    public record SharedTrip(
            OrderStatus status, String city, PointDto from, PointDto to,
            String driverName, Car car, PointDto driverLocation,
            String riderName, boolean delivery, Instant updatedAt
    ) {
    }

    /** Повторный вызов отдаёт ту же ссылку: заказчик может отправить её нескольким людям. */
    @Transactional
    public ShareLink share(Long passengerId, UUID orderId) {
        RideOrder order = owned(passengerId, orderId);
        if (!order.getStatus().isActive()) {
            throw new DomainException(HttpStatus.CONFLICT, "SHARE_UNAVAILABLE", "Поделиться можно только активной поездкой");
        }
        if (order.getShareToken() == null) {
            byte[] secret = new byte[32];
            RANDOM.nextBytes(secret);
            order.setShareToken(Base64.getUrlEncoder().withoutPadding().encodeToString(secret));
        }
        return new ShareLink(order.getShareToken(), "/trip/" + order.getShareToken());
    }

    /** Отозвать: старая ссылка сразу перестаёт работать. Повторный отзыв — не ошибка. */
    @Transactional
    public void revoke(Long passengerId, UUID orderId) {
        owned(passengerId, orderId).setShareToken(null);
    }

    @Transactional(readOnly = true)
    public SharedTrip view(String token) {
        RideOrder o = (token == null || token.length() < 40 ? null : orders.findByShareToken(token).orElse(null));
        if (o == null || expired(o)) {
            throw new DomainException(HttpStatus.NOT_FOUND, "SHARE_NOT_FOUND", "Ссылка недействительна или устарела");
        }
        var q = o.getQuote();
        var d = o.getStatus().holdsDriver() ? o.getDriver() : null;
        PointDto location = d == null || d.getLat() == null ? null : new PointDto(d.getLat(), d.getLon());
        Car car = d == null || d.getCarModel() == null ? null : new Car(d.getCarModel(), d.getCarColor(), d.getCarPlate());
        return new SharedTrip(o.getStatus(), q.getCityCode(),
                new PointDto(q.getFrom().lat(), q.getFrom().lon()), new PointDto(q.getTo().lat(), q.getTo().lon()),
                d == null ? null : d.getFullName(), car, location, o.getRiderName(), o.getDelivery() != null, o.getUpdatedAt());
    }

    private boolean expired(RideOrder o) {
        return !o.getStatus().isActive() && o.getUpdatedAt().plus(AFTER_FINISH).isBefore(Instant.now(clock));
    }

    private RideOrder owned(Long passengerId, UUID orderId) {
        if (passengerId == null) throw notFound();
        return orders.findOwned(orderId, passengerId).orElseThrow(ShareService::notFound);
    }

    private static DomainException notFound() {
        return new DomainException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "Заказ не найден");
    }
}
