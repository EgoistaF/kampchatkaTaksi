-- Машина водителя: пассажир должен знать, в какую машину садиться. Колонки nullable — у существующих
-- водителей данных нет, интерфейс тогда показывает только имя. Изменение только метаданных, без перезаписи таблицы.
ALTER TABLE driver
    ADD COLUMN car_model VARCHAR(60),
    ADD COLUMN car_color VARCHAR(30),
    ADD COLUMN car_plate VARCHAR(16);
