-- Заказ для другого человека и PIN посадки. Все колонки nullable или с DEFAULT — у старых заказов
-- поездка «для себя» и без PIN; изменение только метаданных. CHECK по старым строкам выполняется (там NULL).
ALTER TABLE ride_order
    ADD COLUMN rider_name   VARCHAR(100),
    ADD COLUMN rider_phone  VARCHAR(16),
    ADD COLUMN boarding_pin CHAR(4) CHECK (boarding_pin ~ '^[0-9]{4}$'),
    ADD COLUMN pin_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (pin_attempts >= 0),
    ADD CONSTRAINT ride_order_rider_complete CHECK ((rider_name IS NULL) = (rider_phone IS NULL)),
    -- кто едет не сам, у того PIN обязателен: водитель должен убедиться, что сажает нужного человека
    ADD CONSTRAINT ride_order_rider_needs_pin CHECK (rider_name IS NULL OR boarding_pin IS NOT NULL);
