import { useEffect, useState } from 'react';
import { api, errorText } from '../api/client';
import type { DriverProfile as Driver, Earnings, EarningsTotals, TokenResponse } from '../api/types';
import { ChangePassword } from '../components/ChangePassword';
import { IconAlert } from '../components/icons';
import { Plate } from '../components/Plate';
import { DRIVER_STATUS_RU, money, tariffLabel } from '../format';

/** Период сводки: 30 дней — помещается в ограничение backend (не длиннее 31 дня). */
const PERIOD_DAYS = 30;

const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');

/** Строки сводки: что удержано из выручки и что осталось водителю. */
function breakdown(t: EarningsTotals): [string, number][] {
  const rows: [string, number][] = [
    ['Выручка', t.revenue],
    ['Комиссия сервиса', -t.serviceFees],
    ['Таксопарк', -t.parkFees],
    ['Налог', -t.incomeTax],
    ['Соцвзносы', -t.socialFees],
    ['Топливо', -t.fuelCost],
  ];
  return rows.filter(([, v], i) => i === 0 || v !== 0);   // нулевые удержания не показываем
}

/**
 * Профиль водителя: кто вошёл, город и тариф, заработок за 30 дней с удержаниями, смена пароля.
 * Данные только свои: /driver/me и /driver/earnings берут водителя из токена, id в запросе нет.
 */
export function DriverProfile({ token, me, cityName, login, isDemo, onBack, onToken }: {
  token: string;
  me: Driver | null;
  cityName: string | null;
  login: string;
  isDemo: boolean;
  onBack: () => void;
  onToken?: (t: TokenResponse) => void;
}) {
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;   // профиль закрыли раньше ответа — не обновлять размонтированный компонент
    const from = new Date(Date.now() - PERIOD_DAYS * 24 * 3600 * 1000).toISOString();
    api.earnings(token, from)
      .then((e) => alive && setEarnings(e))
      .catch((e) => alive && setError(errorText(e)));
    return () => { alive = false; };
  }, [token]);

  return (
    <section className="stack gap-16" aria-label="Профиль водителя">
      <div className="row between">
        <button className="btn btn-ghost btn-sm" onClick={onBack}>← Назад</button>
        <span className="eyebrow">Профиль</span>
      </div>

      <div className="row" style={{ gap: 12 }}>
        <div className="avatar">{me ? initials(me.name) : '…'}</div>
        <div className="grow stack">
          <b style={{ fontSize: 17 }}>{me?.name ?? 'Водитель'}</b>
          <span className="small muted">{login}</span>
        </div>
      </div>

      <div className="card-white stack gap-4">
        <div className="profile-row"><span>Город</span><b>{cityName ?? me?.city ?? '—'}</b></div>
        <div className="profile-row"><span>Тариф</span><b>{tariffLabel(me?.tariff)}</b></div>
        <div className="profile-row"><span>Статус</span><b>{me ? DRIVER_STATUS_RU[me.status] : '—'}</b></div>
        <div className="profile-row">
          <span>Машина</span>
          <b>{me?.car ? [me.car.model, me.car.color].filter(Boolean).join(', ') || '—' : 'не указана'}</b>
        </div>
        {me?.car?.plate && <div className="profile-row"><span>Госномер</span><Plate value={me.car.plate} /></div>}
      </div>

      <section className="card-white stack gap-8" aria-label={`Заработок за ${PERIOD_DAYS} дней`}>
        <b className="card-title">Заработок за {PERIOD_DAYS} дней</b>
        {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}
        {!earnings && !error && <p className="small muted">Загрузка…</p>}
        {earnings && earnings.totals.length === 0 && <p className="small muted">Завершённых поездок за этот период нет</p>}
        {earnings?.totals.map((t) => (
          <div key={t.currency} className="stack gap-4">
            <span className="small muted">{t.rides} поездок</span>
            {breakdown(t).map(([name, v]) => (
              <div key={name} className="profile-row"><span>{name}</span><span className="tabular">{money(v, t.currency)}</span></div>
            ))}
            {(t.tips ?? 0) > 0 && <div className="profile-row"><span>Чаевые</span><span className="tabular">+{money(t.tips!, t.currency)}</span></div>}
            <div className="profile-row profile-total"><span>На руки</span><b className="tabular">{money(t.driverNet + (t.tips ?? 0), t.currency)}</b></div>
          </div>
        ))}
      </section>

      <section className="card-white stack gap-12" aria-label="Пароль">
        <b className="card-title">Пароль</b>
        {isDemo || !onToken ? (
          <p className="small muted">У демо-водителей пароль общий для стенда и здесь не меняется.</p>
        ) : (
          <ChangePassword token={token} onChanged={onToken} />
        )}
      </section>
    </section>
  );
}
