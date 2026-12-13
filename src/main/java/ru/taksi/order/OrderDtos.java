package ru.taksi.order;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import ru.taksi.driver.Driver;
import ru.taksi.quote.PriceQuote;
import ru.taksi.quote.QuoteDtos.PointDto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class OrderDtos {

    private OrderDtos() {
    }

    public record CreateOrderRequest(
            @Schema(description = "id предложения цены из POST /api/v1/quotes") @NotNull UUID quoteId,
            @jakarta.validation.Valid DeliveryDetails.Request delivery,
            @Schema(description = "Кто поедет, если заказываете для другого человека (PIN включается сам)")
            @jakarta.validation.Valid Rider rider,
            @Schema(description = "Защитить посадку PIN-кодом") Boolean boardingPin,
            @jakarta.validation.Valid ClientCar.Request car,
            @Schema(description = "Поездка на время: когда подать машину (от 20 мин до 7 дней вперёд); null — сейчас")
            Instant scheduledAt
    ) {
        /** Для старых клиентов и тестов: заказ такси без посылки. */
        public CreateOrderRequest(UUID quoteId) {
            this(quoteId, null, null, null, null, null);
        }

        public boolean wantsPin() {
            return rider != null || Boolean.TRUE.equals(boardingPin);
        }
    }

    public record Rider(
            @Schema(example = "Айша") @jakarta.validation.constraints.NotBlank
            @jakarta.validation.constraints.Size(max = 100) String name,
            @Schema(example = "+996555123456") @jakarta.validation.constraints.NotBlank
            @jakarta.validation.constraints.Pattern(regexp = "\\+[0-9]{7,15}", message = "телефон в формате +996555123456")
            String phone
    ) {
    }

    public record StartRequest(@Schema(description = "PIN посадки, если заказ защищён", example = "4821") String pin) {
    }

    @Schema(description = "Водитель — без персональных данных сверх необходимого пассажиру")
    public record DriverInfo(Long id, String name, String tariff, PointDto location,
                             @Schema(description = "Машина; null, если не указана") Car car) {
        static DriverInfo of(Driver d) {
            PointDto loc = d.getLat() == null ? null : new PointDto(d.getLat(), d.getLon());
            Car car = d.getCarModel() == null && d.getCarPlate() == null ? null
                    : new Car(d.getCarModel(), d.getCarColor(), d.getCarPlate());
            return new DriverInfo(d.getId(), d.getFullName(), d.getTariffCode(), loc, car);
        }
    }

    public record Car(@Schema(example = "Toyota Camry") String model, @Schema(example = "белая") String color,
                      @Schema(example = "01KG 123 ABA") String plate) {
    }

    public record OrderResponse(
            UUID id,
            OrderStatus status,
            UUID quoteId,
            String city,
            String tariff,
            PointDto from,
            PointDto to,
            @Schema(description = "Цена, зафиксированная в quote (шаг 3: пассажир согласился с ценой)") BigDecimal price,
            String currency,
            List<String> options,
            @Schema(description = "null, пока водитель не назначен") DriverInfo driver,
            Instant createdAt,
            Instant updatedAt,
            Instant completedAt,
            Instant cancelledAt,
            String cancelledBy,
            @Schema(description = "Ожидание у точки А: null, пока водитель не на месте") Waiting waiting,
            @Schema(description = "К оплате: price + waiting.fee") BigDecimal total,
            @Schema(description = "Посылка (тариф DELIVERY); null — поездка такси") DeliveryDetails.Response delivery,
            @Schema(description = "Кто поедет; null — заказчик сам") Rider rider,
            @Schema(description = "Посадка защищена PIN-кодом") boolean pinRequired,
            @Schema(description = "PIN посадки — только в ответах пассажиру-заказчику; водителю всегда null") String boardingPin,
            @Schema(description = "Гарантия подачи: срок и скидка; null, пока водитель не принял заказ") Guarantee guarantee,
            @Schema(description = "Машина клиента (автоуслуги); null — такси") ClientCar.Response clientCar,
            @Schema(description = "Поездка на время: когда подать машину; null — сейчас") Instant scheduledAt,
            @Schema(description = "Когда начнётся поиск водителя (за 15 мин до подачи)") Instant searchFrom
    ) {
        /** Ответ пассажиру-заказчику: с PIN посадки. */
        static OrderResponse forPassenger(RideOrder o) {
            return build(o, o.getBoardingPin());
        }

        /** Ответ водителю и диспетчеру: PIN не раскрывается. */
        static OrderResponse of(RideOrder o) {
            return build(o, null);
        }

        private static OrderResponse build(RideOrder o, String pin) {
            PriceQuote q = o.getQuote();
            DriverInfo driver = o.getStatus().holdsDriver() && o.getDriver() != null ? DriverInfo.of(o.getDriver()) : null;
            return new OrderResponse(o.getId(), o.getStatus(), q.getId(), q.getCityCode(), q.getTariffCode(),
                    new PointDto(q.getFrom().lat(), q.getFrom().lon()), new PointDto(q.getTo().lat(), q.getTo().lon()),
                    q.getTotal(), q.getCurrency(), q.getOptions(), driver,
                    o.getCreatedAt(), o.getUpdatedAt(), o.getCompletedAt(), o.getCancelledAt(), o.getCancelledBy(),
                    Waiting.of(o), o.totalPrice(), o.getDelivery() == null ? null : o.getDelivery().toResponse(),
                    o.getRiderName() == null ? null : new Rider(o.getRiderName(), o.getRiderPhone()),
                    o.getBoardingPin() != null, pin,
                    o.getPickupDeadline() == null ? null : new Guarantee(o.getPickupDeadline(), o.getGuaranteeDiscount()),
                    o.getClientCar() == null ? null : o.getClientCar().toResponse(),
                    o.getScheduledAt(), o.getSearchFrom());
        }
    }

    public record Guarantee(
            @Schema(description = "Приехать до этого момента; позже — скидка 10% за счёт сервиса") Instant pickupDeadline,
            @Schema(description = "Начисленная скидка (при прибытии)") BigDecimal discount
    ) {
    }

    public record Waiting(
            @Schema(description = "Когда водитель нажал «Я на месте»") Instant arrivedAt,
            @Schema(description = "Бесплатные минуты", example = "2") int freeMinutes,
            @Schema(description = "Цена каждой начатой минуты сверх бесплатных") BigDecimal ratePerMinute,
            @Schema(description = "Начислено (фиксируется при начале поездки)") BigDecimal fee
    ) {
        static Waiting of(RideOrder o) {
            return o.getArrivedAt() == null ? null : new Waiting(o.waitingStart(),
                    (int) WaitingFee.FREE.toMinutes(), o.getWaitingRate(), o.getWaitingFee());
        }
    }

    public record OrderPage(List<OrderResponse> items, int page, int size, long totalItems, int totalPages) {
    }

    /** created = false — повтор запроса с тем же Idempotency-Key вернул ранее созданный заказ. */
    public record CreateResult(OrderResponse order, boolean created) {
    }
}
