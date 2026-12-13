-- Поездка на время: заказ оформлен заранее, цена зафиксирована сразу, а подбор водителя начинается
-- в search_from (= scheduled_at − 15 мин). Колонки nullable: у существующих заказов поиск «сразу».
-- Индекс не нужен: подбор и так читает только заказы в SEARCHING (частичные индексы V5).
ALTER TABLE ride_order
    ADD COLUMN scheduled_at TIMESTAMPTZ,
    ADD COLUMN search_from  TIMESTAMPTZ,
    ADD CONSTRAINT ride_order_schedule_complete CHECK ((scheduled_at IS NULL) = (search_from IS NULL));
