import { useEffect, useState } from 'react';
import { api, errorText } from '../api/client';
import type { PassengerProfile as Profile, TokenResponse } from '../api/types';
import { ChangePassword } from '../components/ChangePassword';
import { IconAlert, IconX } from '../components/icons';

const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');
const sinceDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Профиль пассажира: имя, телефон, дата регистрации и смена пароля. Данные — GET /passenger/me:
 * пассажир берётся из токена, чужой профиль запросить нельзя.
 */
export function PassengerProfile({ token, onBack, onToken }: {
  token: string;
  onBack: () => void;
  onToken?: (t: TokenResponse) => void;
}) {
  const [me, setMe] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;   // профиль закрыли раньше ответа — не обновлять размонтированный компонент
    api.passengerMe(token)
      .then((p) => alive && setMe(p))
      .catch((e) => alive && setError(errorText(e)));
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="panel-scroll">
      <section className="stack gap-16" aria-label="Профиль пассажира">
        <div className="price-head">
          <button className="icon-btn icon-btn-soft" aria-label="Назад" onClick={onBack}><IconX size={18} /></button>
          <h2 className="ride-title">Профиль</h2>
        </div>

        {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

        <div className="row" style={{ gap: 12 }}>
          <div className="avatar">{me ? initials(me.name) : '…'}</div>
          <div className="grow stack">
            <b style={{ fontSize: 17 }}>{me?.name ?? (error ? 'Пассажир' : 'Загрузка…')}</b>
            <span className="small muted">{me?.phone ?? ''}</span>
          </div>
        </div>

        {me && (
          <div className="card-white stack gap-4">
            <div className="profile-row"><span>С нами с</span><b>{sinceDate(me.createdAt)}</b></div>
          </div>
        )}

        <section className="card-white stack gap-12" aria-label="Пароль">
          <b className="card-title">Пароль</b>
          {onToken ? <ChangePassword token={token} onChanged={onToken} />
            : <p className="small muted">Смена пароля недоступна на этом экране.</p>}
        </section>
      </section>
    </div>
  );
}
