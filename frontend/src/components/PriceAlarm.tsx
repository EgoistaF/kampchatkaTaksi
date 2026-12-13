import { IconBell } from './icons';
import { useState } from 'react';
import { api } from '../api/client';
import type { Quote } from '../api/types';
import { num } from '../format';
import { notifyPassenger } from '../notify';
import { usePolling } from './usePolling';

/** Опрос раз в 20 с, не дольше 30 мин: будильник не должен висеть вечно в забытой вкладке. */
const POLL_MS = 20_000;
const MAX_MS = 30 * 60_000;

/**
 * «Ценовой будильник» KT: при высоком спросе (k > 1) пассажир не переплачивает, а ждёт — приложение само
 * сообщит, когда k вернётся к 1. Опрашивает /api/v1/demand, который не ставит пин: ожидание не поднимает цену.
 */
export function PriceAlarm({ quote, onCheaper }: { quote: Quote; onCheaper: () => void }) {
  const [armedAt, setArmedAt] = useState<number | null>(null);
  const [k, setK] = useState(quote.surge.k);
  const [cheaper, setCheaper] = useState(false);
  const active = armedAt !== null && !cheaper;

  usePolling(async () => {
    if (armedAt === null) return;
    if (Date.now() - armedAt > MAX_MS) {
      setArmedAt(null);
      return;
    }
    try {
      const d = await api.demand(quote.from);
      setK(d.k);
      if (d.k <= 1) {
        setCheaper(true);
        notifyPassenger('Подешевело', 'Спрос упал до обычного — цена поездки ниже. Обновите цену');
      }
    } catch {
      // сеть моргнула — следующий опрос
    }
  }, POLL_MS, active);

  if (quote.surge.k <= 1) return null;
  if (cheaper) {
    return (
      <div className="alarm alarm-ok" role="status">
        <span><b>Подешевело!</b> Спрос упал до обычного (k = 1).</span>
        <button className="btn btn-sm btn-primary" onClick={onCheaper}>Обновить цену</button>
      </div>
    );
  }
  return (
    <div className="alarm">
      <IconBell size={20} />
      <span className="alarm-text">
        {active ? <><b>Следим за спросом</b> (сейчас k = {num(k)}) — сообщим, когда станет обычным.</>
          : <><b>Спрос выше обычного</b> (цена × {num(quote.surge.k)}). Сообщим, когда цена станет ниже.</>}
      </span>
      {active ? (
        <button className="btn btn-sm" onClick={() => setArmedAt(null)}>Не следить</button>
      ) : (
        <button className="btn btn-sm" aria-label="Сообщить, когда подешевеет" onClick={() => setArmedAt(Date.now())}>Сообщить</button>
      )}
    </div>
  );
}
