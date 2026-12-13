/** Госномер как настоящий знак: регион слева отдельной ячейкой («01KG 123 ABC» → «01 KG | 123 ABC»). */
export function Plate({ value, big = false }: { value: string; big?: boolean }) {
  const m = /^(\d{2})\s*([A-Z]{2})\s+(.+)$/i.exec(value.trim());
  return (
    <span className={big ? 'plate-v2 plate-big' : 'plate-v2'} aria-label={`Госномер ${value}`}>
      {m ? <><span className="plate-region">{m[1]} {m[2].toUpperCase()}</span><span className="plate-num">{m[3]}</span></>
        : <span className="plate-num">{value}</span>}
    </span>
  );
}
