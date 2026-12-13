import type { Settlement } from '../api/types';
import { money, num } from '../format';

/** Цвета статей расчёта: удержания — нейтральные, остаток водителю — зелёный. */
const COLORS = ['#0f172a', '#475569', '#94a3b8', '#cbd5e1', '#f59e0b'];

/** «Куда идут деньги» (слайд 10): полоса долей, расшифровка и сумма на руки. */
export function SettlementView({ s }: { s: Settlement }) {
  return (
    <div className="stack gap-12">
      <div className="money-bar" role="img"
        aria-label={`Водителю ${num(s.driverSharePercent, 1)}% от ${money(s.amount, s.currency)}`}>
        {s.items.map((i, n) => (
          <span key={i.name} style={{ width: `${i.sharePercent}%`, background: COLORS[n % COLORS.length] }} />
        ))}
        <span style={{ width: `${s.driverSharePercent}%`, background: 'var(--green)' }} />
      </div>
      <div className="legend">
        <div className="legend-row">
          <span />
          <span>Цена поездки</span>
          <span />
          <b className="tabular">{money(s.amount, s.currency)}</b>
        </div>
        {s.items.map((i, n) => (
          <div key={i.name} className="legend-row">
            <span className="sw" style={{ background: COLORS[n % COLORS.length] }} />
            <span>{i.name} <span className="calc">{i.calculation}</span></span>
            <span className="muted tabular">{num(i.sharePercent, 1)}%</span>
            <span className="tabular">−{money(i.amount, s.currency)}</span>
          </div>
        ))}
      </div>
      <div className="net">
        <span className="row"><span className="sw" style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--green)' }} />
          Водителю на руки · {num(s.driverSharePercent, 1)}%</span>
        <b className="tabular">{money(s.driverNet, s.currency)}</b>
      </div>
      {(s.tip ?? 0) > 0 && (
        <div className="net tip-row">
          <span>Чаевые от пассажира · 100% вам, без комиссии</span>
          <b className="tabular">+{money(s.tip!, s.currency)}</b>
        </div>
      )}
      {(s.guaranteeDiscount ?? 0) > 0 && (
        <p className="xs muted">
          Опоздание сверх обещанного: пассажиру скидка {money(s.guaranteeDiscount!, s.currency)} по гарантии подачи.
          Её оплатил сервис из своей комиссии — ваш доход не уменьшился.
        </p>
      )}
    </div>
  );
}
