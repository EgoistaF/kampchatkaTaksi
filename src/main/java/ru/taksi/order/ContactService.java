package ru.taksi.order;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.taksi.api.DomainException;
import ru.taksi.auth.Account;
import ru.taksi.auth.AccountRepository;
import ru.taksi.passenger.Passenger;
import ru.taksi.passenger.PassengerRepository;

import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

/**
 * Телефон второй стороны заказа — чтобы созвониться. Это реальные номера, поэтому раскрываются узко:
 * только участнику заказа (чужой заказ — 404, как в чате) и только пока водитель едет, ждёт или везёт.
 * На этапе предложения водитель ещё может отказаться; после завершения номер в истории не нужен.
 */
@Service
public class ContactService {

    static final Set<OrderStatus> CONTACT_STATUSES =
            EnumSet.of(OrderStatus.DRIVER_EN_ROUTE, OrderStatus.DRIVER_ARRIVED, OrderStatus.IN_PROGRESS);

    private final RideOrderRepository orders;
    private final AccountRepository accounts;
    private final PassengerRepository passengers;

    public ContactService(RideOrderRepository orders, AccountRepository accounts, PassengerRepository passengers) {
        this.orders = orders;
        this.accounts = accounts;
        this.passengers = passengers;
    }

    /** Пассажиру — водитель. Телефон водителя — логин его учётки; учётки нет — phone = null. */
    @Transactional(readOnly = true)
    public ContactResponse driverOf(long passengerId, UUID orderId) {
        RideOrder order = orders.findOwned(orderId, passengerId).orElseThrow(ContactService::notFound);
        requireContactStatus(order);
        var driver = order.getDriver();
        String phone = accounts.findByDriverId(driver.getId()).map(Account::getLogin).orElse(null);
        return new ContactResponse(driver.getFullName(), phone);
    }

    /** Водителю — заказчик (если едет другой человек, его телефон уже есть в заказе: rider.phone). */
    @Transactional(readOnly = true)
    public ContactResponse passengerOf(long driverId, UUID orderId) {
        RideOrder order = orders.findById(orderId).filter(o -> o.isAssignedTo(driverId)).orElseThrow(ContactService::notFound);
        requireContactStatus(order);
        Passenger p = passengers.findById(order.getPassengerId()).orElseThrow(ContactService::notFound);
        return new ContactResponse(p.getFullName(), p.getPhone());
    }

    private static void requireContactStatus(RideOrder order) {
        if (!CONTACT_STATUSES.contains(order.getStatus())) {
            throw new DomainException(HttpStatus.CONFLICT, "CONTACT_UNAVAILABLE",
                    "Телефон доступен, пока водитель едет к вам, ждёт или везёт");
        }
    }

    private static DomainException notFound() {
        return new DomainException(HttpStatus.NOT_FOUND, "ORDER_NOT_FOUND", "Заказ не найден");
    }

    public record ContactResponse(String name, String phone) {
    }
}
