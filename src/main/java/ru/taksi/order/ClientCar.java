package ru.taksi.order;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import ru.taksi.api.DomainException;

import java.util.Set;

/**
 * Машина клиента для автоуслуг KT: трезвый водитель (SOBER), помощь на дороге (ROADHELP), эвакуатор (TOW).
 * Какие поля обязательны — зависит от тарифа: {@link #validate}.
 */
@Embeddable
public class ClientCar {

    public static final Set<String> TARIFFS = Set.of("SOBER", "ROADHELP", "TOW");

    @Column(name = "client_car_model", length = 60)
    private String model;
    @Column(name = "client_car_plate", length = 16)
    private String plate;
    @Column(name = "client_transmission", length = 8)
    private String transmission;
    @Column(name = "help_type", length = 16)
    private String helpType;

    protected ClientCar() {
    }

    ClientCar(Request r) {
        this.model = r.model().strip();
        this.plate = r.plate().strip().toUpperCase();
        this.transmission = r.transmission();
        this.helpType = r.helpType();
    }

    public Response toResponse() {
        return new Response(model, plate, transmission, helpType);
    }

    /** Правила по тарифу: без машины автоуслугу не заказать; машина в заказе такси — ошибка. */
    static void validate(String tariff, Request car) {
        boolean carService = TARIFFS.contains(tariff);
        if (!carService) {
            if (car != null) {
                throw new DomainException(HttpStatus.UNPROCESSABLE_ENTITY, "CAR_NOT_ALLOWED",
                        "Данные машины — только для автоуслуг");
            }
            return;
        }
        if (car == null) {
            throw new DomainException(HttpStatus.UNPROCESSABLE_ENTITY, "CAR_REQUIRED", "Укажите марку и номер вашей машины");
        }
        if ("SOBER".equals(tariff) && car.transmission() == null) {
            throw new DomainException(HttpStatus.UNPROCESSABLE_ENTITY, "CAR_REQUIRED",
                    "Укажите коробку передач — водитель должен уметь водить вашу машину");
        }
        if ("ROADHELP".equals(tariff) && car.helpType() == null) {
            throw new DomainException(HttpStatus.UNPROCESSABLE_ENTITY, "CAR_REQUIRED", "Выберите, чем помочь: запуск, бензин или колесо");
        }
    }

    @Schema(description = "Машина клиента: для SOBER, ROADHELP и TOW")
    public record Request(
            @Schema(example = "Toyota Prius") @NotBlank @Size(max = 60) String model,
            @Schema(example = "01KG 555 ABC") @NotBlank @Size(max = 16) @Pattern(regexp = "[\\p{L}0-9 -]{2,16}") String plate,
            @Schema(description = "AUTO или MANUAL — обязательно для трезвого водителя")
            @Pattern(regexp = "AUTO|MANUAL") String transmission,
            @Schema(description = "JUMP_START, FUEL или TIRE — обязательно для помощи на дороге")
            @Pattern(regexp = "JUMP_START|FUEL|TIRE") String helpType
    ) {
    }

    public record Response(String model, String plate, String transmission, String helpType) {
    }
}
