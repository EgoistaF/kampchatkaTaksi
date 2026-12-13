import type { Order } from '../api/types';
import { STATUS_STEPS, STATUS_TEXT } from '../format';

/** Шаги заказа полосками (макет v2): пройденные — чернила, текущий — лайм. Общий для пассажира и водителя. */
export function StepBars({ status, label = STATUS_TEXT }: { status: Order['status']; label?: Partial<Record<Order['status'], string>> }) {
  const cur = STATUS_STEPS.indexOf(status);
  return (
    <div className="step-bars" role="img" aria-label={`Шаг ${cur + 1} из ${STATUS_STEPS.length}: ${label[status] ?? STATUS_TEXT[status]}`}>
      {STATUS_STEPS.map((st, i) => <span key={st} className={i < cur ? 'done' : i === cur ? 'now' : ''} />)}
    </div>
  );
}
