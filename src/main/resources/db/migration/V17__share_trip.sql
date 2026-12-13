-- «Поделиться поездкой»: секретная ссылка, по которой близкие без входа видят водителя и где он сейчас.
-- Токен — 256 бит случайности (base64url, 43 символа): подобрать нельзя. NULL — ссылкой не делились.
-- Колонка nullable — только метаданные; индекс частичный и строится по небольшой таблице заказов.
ALTER TABLE ride_order ADD COLUMN share_token VARCHAR(64);
CREATE UNIQUE INDEX ride_order_share_token_idx ON ride_order (share_token) WHERE share_token IS NOT NULL;
