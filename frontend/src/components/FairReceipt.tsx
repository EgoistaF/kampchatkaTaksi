import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Quote, Settlement } from '../api/types';
import { money, num } from '../format';
import { IconReceipt } from './icons';
import { DRIVER_COLOR, itemColor, shortName } from './SettlementView';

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
  const rows = [{ name: 'Водителю', amount: s.driverNet, share: s.driverSharePercent, color: DRIVER_COLOR },
    ...s.items.map((i) => ({ name: shortName(i.name), full: i.name, amount: i.amount, share: i.sharePercent, color: itemColor(i.name) }))];
  return (
    <section className="fair-receipt" aria-label="Прозрачный чек">
      <div className="row">
        <IconReceipt size={18} />
        <b>Прозрачный чек</b>
        <span className="fair-share">водителю {num(s.driverSharePercent, 0)}%</span>
      </div>
      <span className="xs muted">Водитель получит {money(s.driverNet, s.currency)} из {money(s.amount, s.currency)}</span>
      <div className="money-bar money-bar-v2" role="img" aria-label={rows.map((r) => `${r.name} ${num(r.share, 1)}%`).join(', ')}>
        {rows.map((r) => <span key={r.name} style={{ width: `${r.share}%`, background: r.color }} />)}
      </div>
      <div className="fair-legend">
        {rows.map((r) => (
          <div key={r.name} className="fair-row" title={'full' in r ? String(r.full) : r.name}>
            <span className="sw" style={{ background: r.color }} />
            <span className="grow">{r.name}</span>
            <span className="mono">{num(r.amount)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
