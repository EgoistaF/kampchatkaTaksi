import { useEffect, useState } from 'react';
import { api, type ChatSide, type Contact } from '../api/client';
import type { OrderStatus } from '../api/types';

/** Те же статусы, что на backend (ContactService.CONTACT_STATUSES): водитель принял заказ и поездка не закончилась. */
export const CONTACT_STATUSES: OrderStatus[] = ['DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS'];

/**
 * Телефон второй стороны заказа. Запрашивается один раз, когда заказ входит в «звонковые» статусы
 * (не на каждый опрос заказа), и сбрасывается, когда выходит из них.
 */
export function useContact(token: string, side: ChatSide, orderId: string | undefined, status: OrderStatus | undefined): Contact | null {
  const active = !!orderId && !!status && CONTACT_STATUSES.includes(status);
  const [contact, setContact] = useState<Contact | null>(null);
  useEffect(() => {
    setContact(null);
    if (!active || !orderId) return;
    let alive = true;
    api.contact(token, side, orderId).then((c) => { if (alive) setContact(c); }).catch(() => {
      // 409 на границе статусов или сеть — без кнопки звонка, чат остаётся
    });
    return () => { alive = false; };
  }, [token, side, orderId, active]);
  return active ? contact : null;
}
