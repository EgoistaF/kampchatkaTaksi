-- Отзыв токенов: JWT с iat раньше tokens_valid_after отклоняется (смена пароля, «выйти на всех устройствах»).
-- ADD COLUMN без DEFAULT в PostgreSQL не переписывает таблицу; NULL — токены учётки не отзывались.
-- Старый код колонку не читает, поэтому совместим с новой схемой. Откат: ALTER TABLE account DROP COLUMN tokens_valid_after.
ALTER TABLE account ADD COLUMN tokens_valid_after TIMESTAMPTZ;
