package ru.taksi.order;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Данные посылки для заказа с тарифом DELIVERY. Телефон получателя видят только пассажир-отправитель
 * и назначенный курьер (через их собственные эндпоинты заказа).
 */
@Embeddable
public class DeliveryDetails {

    public static final String TARIFF = "DELIVERY";

    @Column(name = "delivery_item", length = 200)
    private String item;
    @Column(name = "delivery_recipient_name", length = 100)
    private String recipientName;
    @Column(name = "delivery_recipient_phone", length = 16)
    private String recipientPhone;
    @Column(name = "delivery_comment", length = 300)
    private String comment;

    protected DeliveryDetails() {
    }

    DeliveryDetails(Request r) {
        this.item = r.item().strip();
        this.recipientName = r.recipientName().strip();
        this.recipientPhone = r.recipientPhone().strip();
        this.comment = r.comment() == null || r.comment().isBlank() ? null : r.comment().strip();
    }

    public Response toResponse() {
        return new Response(item, recipientName, recipientPhone, comment);
    }

    @Schema(description = "Посылка: обязательно для тарифа DELIVERY, запрещено для остальных")
    public record Request(
            @Schema(example = "Документы в конверте") @NotBlank @Size(max = 200) String item,
            @Schema(example = "Айгуль") @NotBlank @Size(max = 100) String recipientName,
            @Schema(example = "+996555123456") @NotBlank @Pattern(regexp = "\\+[0-9]{7,15}",
                    message = "телефон в формате +996555123456") String recipientPhone,
            @Schema(example = "Позвонить за 5 минут") @Size(max = 300) String comment
    ) {
    }

    public record Response(String item, String recipientName, String recipientPhone, String comment) {
    }
}
