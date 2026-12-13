/** Логотип: жёлтый знак KT + название. */
export function Brand({ sub }: { sub?: string }) {
  return (
    <div className="brand">
      <div className="brand-mark" aria-hidden="true">KT</div>
      <div className="stack">
        <span className="brand-name">Kampchatka Taksi</span>
        {sub && <span className="brand-sub">{sub}</span>}
      </div>
    </div>
  );
}
