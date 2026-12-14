package ru.taksi.passenger;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.taksi.api.DomainException;

import java.time.Instant;

/** Профиль пассажира. Только чтение своей записи: id берётся из токена, а не из запроса. */
@Service
public class PassengerService {

    private final PassengerRepository passengers;

    public PassengerService(PassengerRepository passengers) {
        this.passengers = passengers;
    }

    @Transactional(readOnly = true)
    public PassengerResponse me(long passengerId) {
        return passengers.findById(passengerId)
                .map(PassengerResponse::of)
                // учётка ссылается на пассажира внешним ключом — сюда попасть можно только при ручном удалении строки
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "PASSENGER_NOT_FOUND", "Пассажир не найден"));
    }

    public record PassengerResponse(long id, String name, String phone, Instant createdAt) {
        static PassengerResponse of(Passenger p) {
            return new PassengerResponse(p.getId(), p.getFullName(), p.getPhone(), p.getCreatedAt());
        }
    }
}
