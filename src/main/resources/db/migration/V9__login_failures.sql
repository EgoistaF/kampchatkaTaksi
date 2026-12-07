-- Ограничение попыток входа: неудачные попытки по ключу логина за окно taksi.auth.login-failure-window.
-- login_key — HMAC-SHA256 от введённого телефона (hex, 64 символа), ключ HMAC выводится из JWT-секрета.
-- Сам телефон не хранится: сюда попадают и номера, которых нет среди учёток.
-- Новая таблица — существующие данные не затрагиваются. Строки старше окна удаляет LoginFailureCleanup.
-- Откат: DROP TABLE login_failure.
CREATE TABLE login_failure (
    id          BIGSERIAL PRIMARY KEY,
    login_key   VARCHAR(64) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX login_failure_key_time_idx ON login_failure (login_key, created_at);
CREATE INDEX login_failure_time_idx ON login_failure (created_at);
