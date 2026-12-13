-- «Доставка»: курьер на машине везёт посылку из А в Б. Движок заказа тот же (статусы, подбор, расчёт),
-- отличаются тариф DELIVERY и данные посылки в заказе. Старые заказы — такси, у них колонки NULL.
-- CHECK проверяется по существующим строкам; там все новые колонки NULL, условие выполнено.
ALTER TABLE ride_order
    ADD COLUMN delivery_item            VARCHAR(200),
    ADD COLUMN delivery_recipient_name  VARCHAR(100),
    ADD COLUMN delivery_recipient_phone VARCHAR(16),
    ADD COLUMN delivery_comment         VARCHAR(300),
    ADD CONSTRAINT ride_order_delivery_complete CHECK (
        (delivery_item IS NULL) = (delivery_recipient_name IS NULL)
        AND (delivery_item IS NULL) = (delivery_recipient_phone IS NULL)
        AND (delivery_comment IS NULL OR delivery_item IS NOT NULL));

-- Цены условные (учебные), между «Эконом» и «Комфорт»; комиссия — по правилу V6.
INSERT INTO tariff (city_code, code, name, supply_price, price_per_min, price_per_km, long_pickup_fee, service_commission_rate) VALUES
    ('BISHKEK', 'DELIVERY', 'Доставка',  80.00,  4.00, 12.00,  30.00, 0.1600),
    ('MOSCOW',  'DELIVERY', 'Доставка', 249.00, 14.00, 16.00, 150.00, 0.2542);
