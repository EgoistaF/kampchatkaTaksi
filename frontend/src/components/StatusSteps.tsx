import type { OrderStatus } from '../api/types';
import { COURIER_STATUS_TEXT, DELIVERY_STATUS_TEXT, DRIVER_STATUS_TEXT, STATUS_STEPS, STATUS_TEXT } from '../format';

/** Прогресс заказа по шагам 4–6 алгоритма. Отменённый заказ показывается отдельно. */
export function StatusSteps({ status, forDriver = false, delivery = false }: { status: OrderStatus; forDriver?: boolean; delivery?: boolean }) {
  const text = delivery ? (forDriver ? COURIER_STATUS_TEXT : DELIVERY_STATUS_TEXT) : forDriver ? DRIVER_STATUS_TEXT : STATUS_TEXT;
  if (status === 'CANCELLED') {
    return <div className="badge badge-red">{text.CANCELLED}</div>;
  }
  const current = STATUS_STEPS.indexOf(status);
  return (
    <ol className="timeline" aria-label="Статус заказа">
      {STATUS_STEPS.map((s, i) => (
        <li
          key={s}
          className={i < current ? 'done' : i === current ? 'current' : ''}
          aria-current={i === current ? 'step' : undefined}
        >
          {text[s]}
        </li>
      ))}
    </ol>
  );
}
