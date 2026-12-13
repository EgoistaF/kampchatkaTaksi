-- Переписка пассажира и водителя по заказу. Только новая таблица: существующие данные не меняются.
-- Пишут только участники заказа (проверка в ChatService); сообщения не редактируются и не удаляются.
CREATE TABLE order_message (
    id          BIGSERIAL PRIMARY KEY,
    order_id    UUID         NOT NULL REFERENCES ride_order (id) ON DELETE CASCADE,
    sender      VARCHAR(16)  NOT NULL CHECK (sender IN ('PASSENGER', 'DRIVER')),
    text        VARCHAR(500) NOT NULL CHECK (length(btrim(text)) > 0),
    created_at  TIMESTAMPTZ  NOT NULL
);
CREATE INDEX order_message_order_idx ON order_message (order_id, id);
