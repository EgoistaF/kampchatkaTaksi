import type { Delivery } from '../api/types';
import { IconBox } from './icons';

/** Что везём и кому: отправитель видит свою посылку, курьер — ещё и кнопку звонка получателю. */
export function ParcelCard({ delivery, forCourier = false }: { delivery: Delivery; forCourier?: boolean }) {
  return (
    <div className="parcel-card" aria-label="Посылка">
      <IconBox size={22} />
      <div className="grow stack gap-4">
        <b>{delivery.item}</b>
        <span className="small">
          Получатель: {delivery.recipientName} ·{' '}
          {forCourier ? <a href={`tel:${delivery.recipientPhone}`}>{delivery.recipientPhone}</a> : delivery.recipientPhone}
        </span>
        {delivery.comment && <span className="xs muted">«{delivery.comment}»</span>}
      </div>
    </div>
  );
}
