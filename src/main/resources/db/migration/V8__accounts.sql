-- Учётные записи для входа (этап 1 аутентификации). Новая таблица — существующие данные не затрагиваются.
-- Пассажиры, созданные раньше через POST /passengers, учётки не имеют и войти не могут (учебная база).
-- Откат: DROP TABLE account.
CREATE TABLE account (
    id             BIGSERIAL PRIMARY KEY,
    login          VARCHAR(64)  NOT NULL,          -- для пассажира и водителя — телефон в E.164
    password_hash  VARCHAR(100) NOT NULL,          -- BCrypt; сам пароль не хранится
    role           VARCHAR(16)  NOT NULL,
    passenger_id   BIGINT REFERENCES passenger (id),
    driver_id      BIGINT REFERENCES driver (id),
    created_at     TIMESTAMPTZ  NOT NULL,
    CONSTRAINT account_login_unique UNIQUE (login),
    CONSTRAINT account_login_not_blank CHECK (length(btrim(login)) > 0),
    CONSTRAINT account_passenger_unique UNIQUE (passenger_id),
    CONSTRAINT account_driver_unique UNIQUE (driver_id),
    -- роль однозначно определяет, на кого ссылается учётка
    CONSTRAINT account_role_matches_owner CHECK (
        (role = 'PASSENGER' AND passenger_id IS NOT NULL AND driver_id IS NULL)
        OR (role = 'DRIVER' AND driver_id IS NOT NULL AND passenger_id IS NULL)
        OR (role = 'ADMIN' AND passenger_id IS NULL AND driver_id IS NULL))
);
