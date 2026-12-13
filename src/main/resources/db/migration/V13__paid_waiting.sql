-- Платное ожидание: 2 минуты после «водитель на месте» бесплатно, дальше — по цене минуты тарифа.
-- Новые колонки nullable или с DEFAULT 0: в PostgreSQL 11+ это изменение только метаданных, без перезаписи таблицы.
-- У старых заказов плата 0 — раньше ожидание не тарифицировалось; старый код новые колонки просто не читает.
ALTER TABLE ride_order
    ADD COLUMN arrived_at   TIMESTAMPTZ,
    ADD COLUMN waiting_rate NUMERIC(10, 2) CHECK (waiting_rate >= 0),
    ADD COLUMN waiting_fee  NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (waiting_fee >= 0);
