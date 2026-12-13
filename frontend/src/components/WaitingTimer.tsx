import { useEffect, useState } from 'react';
import type { Order } from '../api/types';
import { money } from '../format';
import { IconClock } from './icons';

/** Та же формула, что на backend (WaitingFee): каждая начатая минута сверх бесплатных — по ставке тарифа. */
export function waitingNow(arrivedAt: string, freeMinutes: number, rate: number, nowMs: number) {
  const seconds = Math.max(0, Math.floor((nowMs - Date.parse(arrivedAt)) / 1000));
  const freeLeft = Math.max(0, freeMinutes * 60 - seconds);
  const paidSeconds = seconds - freeMinutes * 60;
  const paidMinutes = paidSeconds <= 0 ? 0 : Math.ceil(paidSeconds / 60);
  return { seconds, freeLeft, paidMinutes, fee: Math.round(paidMinutes * rate) };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Таймер ожидания, пока водитель на месте. Сумма здесь — прогноз по часам устройства;
 * окончательную плату backend фиксирует при «Начать поездку».
 */
export function WaitingTimer({ order }: { order: Order }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const w = order.waiting;
  if (!w || order.status !== 'DRIVER_ARRIVED') return null;
  const s = waitingNow(w.arrivedAt, w.freeMinutes, w.ratePerMinute, now);
  const paid = s.freeLeft === 0;
  return (
    <div className={paid ? 'waiting waiting-paid' : 'waiting'} role="timer" aria-live="off">
      <IconClock size={16} />
      {paid ? (
        <span>Платное ожидание: <b className="waiting-value">+{money(s.fee, order.currency)}</b>, {money(w.ratePerMinute, order.currency)} за каждую начатую минуту</span>
      ) : (
        <span>Бесплатно ждём ещё <b className="waiting-value">{mmss(s.freeLeft)}</b>, потом {money(w.ratePerMinute, order.currency)}/мин</span>
      )}
    </div>
  );
}
