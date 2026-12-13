-- Демо-данные: подключаются только в профиле "demo" (см. application-demo.yml).
--
-- Repeatable-миграция: Flyway перезапускает её при каждом изменении файла, поэтому она обязана
-- работать поверх уже существующих данных:
--   * водителей НЕ удаляем — на них ссылаются заказы, журнал и расчёты (внешние ключи);
--   * отсутствующих демо-водителей добавляем, существующих — обновляем по имени;
--   * занятых (BUSY) не трогаем: у них активный заказ, сброс статуса нарушил бы инвариант
--     «BUSY ⇔ есть активный заказ»;
--   * водитель, удалённый из этого файла, остаётся в БД (удалять вручную, если на него нет ссылок).
--
-- Перезапуск при каждом старте профиля demo: Flyway пересчитывает контрольную сумму после подстановки
-- плейсхолдеров, а время запуска меняется всегда. Без этого водители, сдвинутые поездками (поездка
-- заканчивается в точке Б), не возвращались бы на места, и повторная демонстрация шла бы иначе.
-- Запуск: ${flyway:timestamp}
INSERT INTO taxi_park (name) VALUES ('Демо-парк') ON CONFLICT (name) DO NOTHING;
INSERT INTO taxi_park (name) VALUES ('Демо-парк Бишкек') ON CONFLICT (name) DO NOTHING;

DROP TABLE IF EXISTS demo_driver_seed;
CREATE TEMPORARY TABLE demo_driver_seed (
    full_name   VARCHAR(200),
    city_code   VARCHAR(32),
    tariff_code VARCHAR(32),
    park_name   VARCHAR(200),
    status      VARCHAR(16),
    lat         DOUBLE PRECISION,
    lon         DOUBLE PRECISION
);

INSERT INTO demo_driver_seed VALUES
    -- Бишкек
    ('Демо Бишкек 1',   'BISHKEK', 'ECONOM',  'Демо-парк Бишкек', 'FREE',    42.8765, 74.6037),  -- площадь Ала-Тоо
    ('Демо Бишкек 2',   'BISHKEK', 'ECONOM',  'Демо-парк Бишкек', 'FREE',    42.8760, 74.6142),  -- ЦУМ
    ('Демо Бишкек 3',   'BISHKEK', 'COMFORT', 'Демо-парк Бишкек', 'FREE',    42.8746, 74.5698),  -- Ошский базар
    ('Демо Бишкек 4',   'BISHKEK', 'ECONOM',  'Демо-парк Бишкек', 'OFFLINE', 42.8559, 74.5860),  -- Asia Mall
    ('Демо Бишкек 5',   'BISHKEK', 'ECONOM',  'Демо-парк Бишкек', 'FREE',    42.9050, 74.6600),  -- Аламедин: дальняя подача
    -- по водителю на каждый тариф V11, иначе заказ в нём не найдёт машину
    ('Демо Бишкек 6',   'BISHKEK', 'COMFORT_PLUS', 'Демо-парк Бишкек', 'FREE', 42.8705, 74.6100),  -- филармония
    ('Демо Бишкек 7',   'BISHKEK', 'BUSINESS',     'Демо-парк Бишкек', 'FREE', 42.8790, 74.5960),  -- Белый дом
    ('Демо Бишкек 8',   'BISHKEK', 'MINIVAN',      'Демо-парк Бишкек', 'FREE', 42.8650, 74.5900),  -- Дордой Плаза
    ('Демо Бишкек 9',   'BISHKEK', 'DELIVERY',     'Демо-парк Бишкек', 'FREE', 42.8740, 74.6150),  -- курьер, ЦУМ
    ('Демо Бишкек 10',  'BISHKEK', 'SOBER',        'Демо-парк Бишкек', 'FREE', 42.8700, 74.6050),  -- трезвый водитель (V19)
    ('Демо Бишкек 11',  'BISHKEK', 'ROADHELP',     'Демо-парк Бишкек', 'FREE', 42.8800, 74.5900),  -- помощь на дороге
    ('Демо Бишкек 12',  'BISHKEK', 'TOW',          'Демо-парк Бишкек', 'FREE', 42.8600, 74.6200),  -- эвакуатор
    -- Москва
    -- Водители 1 и 2 — слайд 8 на карте (scripts/demo.sh): на одной параллели в 2,5 км друг от друга;
    -- заказы в 1 км восточнее и 1,5 км западнее водителя 1 → жадно 5 км подачи, венгерский 3 км.
    -- Позиции закреплены тестом DemoDataScriptTest.moscowDemoPositionsShowHungarianAdvantage.
    ('Демо Водитель 1', 'MOSCOW',  'ECONOM',  'Демо-парк',        'FREE',    55.7558, 37.6173),
    ('Демо Водитель 2', 'MOSCOW',  'ECONOM',  'Демо-парк',        'FREE',    55.7558, 37.6572),
    ('Демо Водитель 3', 'MOSCOW',  'COMFORT', 'Демо-парк',        'FREE',    55.7520, 37.6230),
    ('Демо Водитель 4', 'MOSCOW',  'ECONOM',  'Демо-парк',        'OFFLINE', 55.7580, 37.6200),
    ('Демо Водитель 5', 'MOSCOW',  'ECONOM',  'Демо-парк',        'FREE',    55.8000, 37.6500),
    ('Демо Водитель 6', 'MOSCOW',  'COMFORT_PLUS', 'Демо-парк',   'FREE',    55.7600, 37.6100),  -- Тверская
    ('Демо Водитель 7', 'MOSCOW',  'BUSINESS',     'Демо-парк',   'FREE',    55.7490, 37.5390),  -- Москва-Сити
    ('Демо Водитель 8', 'MOSCOW',  'MINIVAN',      'Демо-парк',   'FREE',    55.7700, 37.6560),  -- Комсомольская площадь
    ('Демо Водитель 9', 'MOSCOW',  'DELIVERY',     'Демо-парк',   'FREE',    55.7520, 37.6250);  -- курьер, Китай-город

-- Существующих и не занятых — вернуть к значениям из файла.
UPDATE driver d
SET city_code   = s.city_code,
    tariff_code = s.tariff_code,
    park_id     = p.id,
    status      = s.status,
    lat         = s.lat,
    lon         = s.lon
FROM demo_driver_seed s
JOIN taxi_park p ON p.name = s.park_name
WHERE d.full_name = s.full_name
  AND d.status <> 'BUSY';

-- Отсутствующих — добавить.
INSERT INTO driver (full_name, city_code, tariff_code, park_id, status, lat, lon)
SELECT s.full_name, s.city_code, s.tariff_code, p.id, s.status, s.lat, s.lon
FROM demo_driver_seed s
JOIN taxi_park p ON p.name = s.park_name
WHERE NOT EXISTS (SELECT 1 FROM driver d WHERE d.full_name = s.full_name);

DROP TABLE demo_driver_seed;

-- Машины демо-водителей (V15). Номера вымышленные.
UPDATE driver d
SET car_model = c.model, car_color = c.color, car_plate = c.plate
FROM (VALUES
    ('Демо Бишкек 1',   'Toyota Camry',        'белая',      '01KG 123 ABA'),
    ('Демо Бишкек 2',   'Hyundai Sonata',      'серебристая','01KG 456 ABB'),
    ('Демо Бишкек 3',   'Kia K5',              'чёрная',     '01KG 789 ABC'),
    ('Демо Бишкек 4',   'Daewoo Nexia',        'белая',      '01KG 234 ABD'),
    ('Демо Бишкек 5',   'Chevrolet Cobalt',    'серая',      '01KG 567 ABE'),
    ('Демо Бишкек 6',   'Toyota Camry',        'чёрная',     '01KG 890 ABF'),
    ('Демо Бишкек 7',   'Lexus ES',            'чёрная',     '01KG 777 ABG'),
    ('Демо Бишкек 8',   'Hyundai Staria',      'белая',      '01KG 345 ABH'),
    ('Демо Бишкек 9',   'Honda Fit',           'синяя',      '01KG 678 ABK'),
    ('Демо Бишкек 10',  'Электросамокат Kugoo','чёрный',     'без номера'),
    ('Демо Бишкек 11',  'Lada Niva',           'оранжевая',  '01KG 911 ABM'),
    ('Демо Бишкек 12',  'Эвакуатор Isuzu Elf', 'жёлтый',     '01KG 112 ABN'),
    ('Демо Водитель 1', 'Hyundai Solaris',     'белый',      'А123ВС 777'),
    ('Демо Водитель 2', 'Kia Rio',             'серый',      'В456ЕК 799'),
    ('Демо Водитель 3', 'Skoda Octavia',       'синяя',      'Е789КМ 197'),
    ('Демо Водитель 4', 'Renault Logan',       'белый',      'К234МН 750'),
    ('Демо Водитель 5', 'Volkswagen Polo',     'серебристый','М567НО 777'),
    ('Демо Водитель 6', 'Toyota Camry',        'чёрная',     'Н890ОР 799'),
    ('Демо Водитель 7', 'Mercedes-Benz E',     'чёрный',     'О777РС 777'),
    ('Демо Водитель 8', 'Volkswagen Caravelle','серый',      'Р345СТ 197'),
    ('Демо Водитель 9', 'Lada Largus',         'белый',      'С678ТУ 750')
) AS c(name, model, color, plate)
WHERE d.full_name = c.name;
