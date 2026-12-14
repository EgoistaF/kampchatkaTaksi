import { useState, type FormEvent } from 'react';
import { api, errorText } from '../api/client';
import type { DispatchReport, DriverAccount } from '../api/types';
import { IconAlert, IconCheck, IconCompass, IconRefresh } from '../components/icons';
import { DEMO_ADMIN, DEMO_DRIVERS, DEMO_DRIVER_PASSWORD } from '../demo';
import { num } from '../format';

const CITY_RU: Record<string, string> = { BISHKEK: 'Бишкек', MOSCOW: 'Москва' };

export function AdminPage({ token }: { token: string }) {
  const [report, setReport] = useState<DispatchReport | null>(null);
  const [driverId, setDriverId] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [created, setCreated] = useState<DriverAccount | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guard(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const run = () => guard(async () => setReport(await api.runDispatch(token)));

  function createAccount(e: FormEvent) {
    e.preventDefault();
    const id = Number(driverId);
    if (!Number.isInteger(id) || id <= 0) {
      setError('id водителя — целое положительное число');
      return;
    }
    void guard(async () => {
      setCreated(null);
      setCreated(await api.createDriverAccount(token, id, phone, password));
      setPassword('');
    });
  }

  return (
    <main className="page">
      <div className="page-head stack gap-4">
        <span className="eyebrow">Администратор</span>
        <h1>Подбор водителей и учётки</h1>
      </div>

      {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

      <div className="grid-2">
        <section className="card card-pad stack gap-16" aria-label="Подбор водителей">
          <div className="row between wrap">
            <div className="stack gap-4">
              <h2 style={{ fontSize: 20 }}>Раунд подбора</h2>
              <p className="small muted" style={{ maxWidth: 460 }}>
                Раунды идут сами каждые 5 секунд. Кнопка запускает раунд сейчас и показывает, сколько минут подачи
                сэкономил венгерский алгоритм по сравнению с жадным «ближайший водитель первому заказу» (слайд 8).
              </p>
            </div>
            <button className="btn btn-primary" onClick={run} disabled={busy}>
              <IconRefresh size={18} /> Запустить раунд
            </button>
          </div>

          {!report && (
            <div className="empty">
              <span className="icon"><IconCompass size={30} /></span>
              <span className="small">Нажмите «Запустить раунд». Чтобы увидеть разницу алгоритмов, нужно несколько заказов
                в поиске одновременно — например, <code>./scripts/demo.sh</code>.</span>
            </div>
          )}

          {report && (
            <>
              <div className="kpis">
                <div className="kpi"><div className="v tabular">{report.ordersConsidered}</div><div className="k">заказов в поиске</div></div>
                <div className="kpi"><div className="v tabular">{report.driversConsidered}</div><div className="k">свободных водителей</div></div>
                <div className="kpi"><div className="v tabular">{report.assigned}</div><div className="k">назначено</div></div>
                <div className="kpi"><div className="v tabular">{report.offersExpired + report.ordersCancelled}</div><div className="k">просрочено / отменено</div></div>
              </div>

              {report.groups.length === 0 && (
                <p className="small muted">Распределять нечего: заказов в поиске нет — их уже забрал фоновый раунд.</p>
              )}

              {report.groups.map((g) => {
                const saved = g.greedyTotalPickupMin - g.totalPickupMin;
                const max = Math.max(g.greedyTotalPickupMin, g.totalPickupMin, 0.1);
                return (
                  <div key={`${g.city}-${g.tariff}`} className="stack gap-12">
                    <div className="row between">
                      <b>{CITY_RU[g.city] ?? g.city} · {g.tariff}</b>
                      <span className={`badge ${saved > 0 ? 'badge-green' : ''}`}>
                        {saved > 0 ? `экономия ${num(saved, 1)} мин` : 'без разницы'}
                      </span>
                    </div>
                    <div className="compare-bars">
                      <div className="cbar">
                        <span>Венгерский</span>
                        <div className="track"><div className="fill hung" style={{ width: `${(g.totalPickupMin / max) * 100}%` }} /></div>
                        <b className="tabular">{num(g.totalPickupMin, 1)} мин</b>
                      </div>
                      <div className="cbar">
                        <span className="muted">Жадный</span>
                        <div className="track"><div className="fill greedy" style={{ width: `${(g.greedyTotalPickupMin / max) * 100}%` }} /></div>
                        <span className="tabular muted">{num(g.greedyTotalPickupMin, 1)} мин</span>
                      </div>
                    </div>
                    <table className="table">
                      <thead><tr><th>Заказ</th><th>Водитель</th><th className="r">Подача</th></tr></thead>
                      <tbody>
                        {g.assignments.map((a) => (
                          <tr key={a.orderId}>
                            <td className="mono">{a.orderId.slice(0, 8)}</td>
                            <td>#{a.driverId}</td>
                            <td className="r tabular">{num(a.pickupMin, 1)} мин</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </>
          )}
        </section>

        <div className="stack gap-20">
          <form className="card card-pad stack gap-12" onSubmit={createAccount} aria-label="Учётка водителя" noValidate>
            <h2 style={{ fontSize: 18 }}>Учётка водителя</h2>
            <p className="small muted">Водитель войдёт с этим телефоном и паролем.</p>
            <label className="field">
              <span className="field-label">id водителя</span>
              <input className="input" value={driverId} onChange={(e) => setDriverId(e.target.value)} inputMode="numeric" required />
            </label>
            <label className="field">
              <span className="field-label">Телефон</span>
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value.trim())} placeholder="+996700000099" required />
            </label>
            <label className="field">
              <span className="field-label">Пароль</span>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={72} required autoComplete="new-password" />
            </label>
            <button type="submit" className="btn btn-dark btn-block" disabled={busy}>Создать учётку</button>
            {created && (
              <div className="alert alert-success" role="status">
                <IconCheck /> Учётка #{created.accountId} для водителя #{created.driverId} создана, логин {created.login}
              </div>
            )}
          </form>

          <details className="card card-pad disclosure">
            <summary>Демо-учётки</summary>
            <table className="table" style={{ marginTop: 10 }}>
              <tbody>
                <tr><td>Администратор</td><td className="mono">{DEMO_ADMIN.phone}</td></tr>
                {DEMO_DRIVERS.map((d) => (
                  <tr key={d.phone}><td>{d.name}</td><td className="mono">{d.phone}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="xs muted" style={{ marginTop: 8 }}>
              Пароль водителей: <span className="mono">{DEMO_DRIVER_PASSWORD}</span>, администратора: <span className="mono">{DEMO_ADMIN.password}</span>.
            </p>
          </details>
        </div>
      </div>
    </main>
  );
}
