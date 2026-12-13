-- Гарантия подачи и чаевые 100% водителю.
-- Колонки nullable или с DEFAULT 0 — изменение только метаданных; у старых заказов и расчётов скидки и чаевых нет.
-- Инвариант ride_settlement_balanced не меняется: скидка уменьшает amount и service_fee на одну сумму,
-- чаевые лежат отдельно от amount и целиком принадлежат водителю.
ALTER TABLE ride_order
    ADD COLUMN pickup_deadline    TIMESTAMPTZ,
    ADD COLUMN guarantee_discount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (guarantee_discount >= 0);

ALTER TABLE ride_settlement
    ADD COLUMN guarantee_discount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (guarantee_discount >= 0),
    ADD COLUMN tip                NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tip >= 0),
    ADD COLUMN tipped_at          TIMESTAMPTZ;
