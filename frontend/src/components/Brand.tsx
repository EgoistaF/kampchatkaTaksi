/** Логотип «Полярная ночь»: буква K — маршрут, ствол — точка А, линия уходит к лаймовой точке Б. */
export function Brand({ sub, stacked = false }: { sub?: string; stacked?: boolean }) {
  return (
    <div className={stacked ? 'brand brand-stacked' : 'brand'}>
      <div className="brand-mark" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 64 64">
          <line x1="18" y1="12" x2="18" y2="52" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
          <line x1="29" y1="31" x2="46" y2="52" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
          <line x1="18" y1="38" x2="40" y2="18" stroke="#c8f03c" strokeWidth="8" strokeLinecap="round" />
          <circle cx="45" cy="13" r="8" fill="#c8f03c" stroke="#23215b" strokeWidth="3" />
        </svg>
      </div>
      <div className="stack">
        {stacked ? <span className="brand-name">kampchatka<br /><span className="brand-accent">taksi</span></span> : <span className="brand-name">Kampchatka Taksi</span>}
        {sub && <span className="brand-sub">{sub}</span>}
      </div>
    </div>
  );
}
