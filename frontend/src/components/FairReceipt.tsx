import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Quote, Settlement } from '../api/types';
import { money, num } from '../format';
import { IconChevronDown } from './icons';
import { SettlementView } from './SettlementView';

/**
 * «Прозрачный чек» — фишка KT: ещё до заказа пассажир видит, сколько из его денег получит водитель,
 * а сколько уйдёт сервису, парку, в налоги и на топливо. Считает тот же backend-калькулятор, что и
 * настоящий расчёт после поездки (ставка парка — стандартная 3%, топливо — поездка + подача).
 */
export function FairReceipt({ quote }: { quote: Quote }) {
  const [s, setS] = useState<Settlement | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setS(null);
    setFailed(false);
    const km = quote.distanceKm + (quote.pickup?.distanceKm ?? 0);
    api.settlementPreview(quote.city, quote.tariff, quote.total, km)
      .then((r) => { if (alive) { if (Array.isArray(r?.items)) setS(r); else setFailed(true); } })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [quote.id, quote.city, quote.tariff, quote.total, quote.distanceKm, quote.pickup?.distanceKm]);

  if (failed) return null;   // чек — дополнение к цене; без него заказать всё равно можно
  if (!s) return <div className="fair-receipt muted small">Считаем, кому достанутся деньги…</div>;
  return (
    <details className="fair-receipt disclosure">
      <summary>
        <span className="grow">
          <b>Водитель получит {money(s.driverNet, s.currency)}</b>
          <span className="small muted"> из {money(s.amount, s.currency)} · {num(s.driverSharePercent, 0)}%</span>
        </span>
        <IconChevronDown size={18} />
      </summary>
      <div className="stack gap-8" style={{ marginTop: 12 }}>
        <SettlementView s={s} />
        <p className="xs muted">
          Прозрачный чек Kampchatka Taksi: та же формула, что и в расчёте с водителем после поездки.
          Оценка: ставка парка 3%, топливо — на поездку и подачу.
        </p>
      </div>
    </details>
  );
}
