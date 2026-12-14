import type { Settlement } from '../api/types';
import { money, num } from '../format';
import { IconHeart } from './icons';

/** Палитра долей (макет v2): водителю — зелёный, сервис — индиго, топливо — янтарь, остальное — серые. */
export const DRIVER_COLOR = 'var(--green)';   // цвета — токены темы (styles.css)
const ITEM_COLORS: [RegExp, string][] = [[/сервис/i, 'var(--chart-service)'], [/топлив/i, '#f2b84b'], [/парк/i, '#8c8ca8']];
/** Цвет статьи по названию, а не по порядку: топливо всегда янтарное, сервис — индиго. */
/** Короткая подпись статьи для легенды в две колонки (полное название — в подсказке). */
export function shortName(name: string): string {
  if (/подоход|налог/i.test(name)) return 'Налог';
  if (/страх|взнос/i.test(name)) return 'Взносы';
  if (/парк/i.test(name)) return 'Парк';
  if (/топлив/i.test(name)) return 'Топливо';
  if (/сервис/i.test(name)) return 'Сервис';
  return name;
}

export const itemColor = (name: string) => ITEM_COLORS.find(([re]) => re.test(name))?.[1] ?? 'var(--decor)';

/** «Куда идут деньги» (макет v2, стр. 7): полоса долей и таблица — вам, сервис, топливо, парк, налоги. */
export function SettlementView({ s }: { s: Settlement }) {
  const rows = [{ name: 'Вам', calc: 'остаток после удержаний', share: s.driverSharePercent, amount: s.driverNet, color: DRIVER_COLOR, me: true },
    ...s.items.map((i) => ({ name: i.name, calc: i.calculation, share: i.sharePercent, amount: i.amount, color: itemColor(i.name), me: false }))];
  return (
    <div className="stack gap-12">
      <div className="money-bar money-bar-lg" role="img"
        aria-label={rows.map((r) => `${r.name} ${num(r.share, 1)}%`).join(', ')}>
        {rows.map((r) => <span key={r.name} style={{ width: `${r.share}%`, background: r.color }} />)}
      </div>
      <div className="split-table">
        {rows.map((r) => (
          <div key={r.name} className={r.me ? 'split-row me' : 'split-row'} title={r.calc}>
            <span className="sw" style={{ background: r.color }} />
            <span className="grow">{r.name}</span>
            <span className="split-pct">{num(r.share, 1)}%</span>
            <span className="split-sum mono">{num(r.amount)}</span>
          </div>
        ))}
      </div>
      {(s.tip ?? 0) > 0 && (
        <div className="tip-row-v2">
          <IconHeart size={18} />
          <b className="grow">Чаевые +{money(s.tip!, s.currency)}</b>
          <span className="xs" style={{ color: 'var(--green)', fontWeight: 700 }}>100% вам</span>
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
