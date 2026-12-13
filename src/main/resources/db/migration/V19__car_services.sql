-- Автоуслуги KT (по мотивам служб «трезвый водитель» Бишкека): только Бишкек, цены условные (учебные).
--   SOBER    — трезвый водитель: приезжает и везёт клиента на его машине А → Б (от 1000 сом);
--   ROADHELP — помощь на месте: запуск, бензин, подкачка колеса — одна точка, фиксированная цена 500 сом;
--   TOW      — эвакуатор: 1000 сом + км до точки Б.
-- tariff.point_service: услуга в одной точке — цена без поездки, точка Б = точке А.
-- Новые колонки nullable / DEFAULT — только метаданные; у существующих тарифов и заказов значения «нет».
ALTER TABLE tariff ADD COLUMN point_service BOOLEAN NOT NULL DEFAULT false;

INSERT INTO tariff (city_code, code, name, supply_price, price_per_min, price_per_km, long_pickup_fee, service_commission_rate, point_service) VALUES
    ('BISHKEK', 'SOBER',    'Трезвый водитель', 1000.00, 5.00, 25.00, 0.00, 0.1600, false),
    ('BISHKEK', 'ROADHELP', 'Помощь на дороге',  500.00, 0.00,  0.00, 0.00, 0.1600, true),
    ('BISHKEK', 'TOW',      'Эвакуатор',        1000.00, 0.00, 40.00, 0.00, 0.1600, false);

-- Машина клиента для автоуслуг; help_type — для ROADHELP.
ALTER TABLE ride_order
    ADD COLUMN client_car_model   VARCHAR(60),
    ADD COLUMN client_car_plate   VARCHAR(16),
    ADD COLUMN client_transmission VARCHAR(8) CHECK (client_transmission IN ('AUTO', 'MANUAL')),
    ADD COLUMN help_type          VARCHAR(16) CHECK (help_type IN ('JUMP_START', 'FUEL', 'TIRE')),
    ADD CONSTRAINT ride_order_client_car_complete CHECK ((client_car_model IS NULL) = (client_car_plate IS NULL));
