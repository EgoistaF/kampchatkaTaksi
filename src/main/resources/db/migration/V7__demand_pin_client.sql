-- Защита коэффициента спроса от накрутки: не больше одного пина от клиента на зону за окно pin-window.
-- client_key — HMAC-SHA256 от IP клиента (hex, 64 символа); сырой IP не хранится.
-- Колонка nullable: существующие пины остаются как есть (учитываются в спросе, но не участвуют в дедупликации).
-- ADD COLUMN без DEFAULT в PostgreSQL не переписывает таблицу; demand_pin мала (пины живут pin-retention = 1 ч).
ALTER TABLE demand_pin ADD COLUMN client_key VARCHAR(64);

-- Проверка «был ли уже пин этого клиента рядом за окно»
CREATE INDEX demand_pin_client_time_idx ON demand_pin (client_key, created_at) WHERE client_key IS NOT NULL;
