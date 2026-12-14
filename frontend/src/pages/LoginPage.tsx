import { useState, type FormEvent } from 'react';
import { api, errorText } from '../api/client';
import type { Role } from '../api/types';
import { Brand } from '../components/Brand';
import { IconAlert, IconArrowRight, IconCar, IconCompass, IconInfo, IconUser } from '../components/icons';
import { useIsPhone } from '../components/useIsPhone';
import { DEMO_ADMIN, DEMO_DRIVERS, DEMO_DRIVER_PASSWORD, DEMO_PASSENGER_PASSWORD } from '../demo';

interface Props {
  onLogin: (token: string, role: Role, expiresAt: string, login: string) => void;
  /** Сообщение после выхода по 401 или истечению срока. */
  notice?: string | null;
}

const PHONE_RE = /^\+[1-9][0-9]{7,14}$/;

type Auth = { token: string; role: Role; expiresAt: string; login: string };

export function LoginPage({ onLogin, notice }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [pickDriver, setPickDriver] = useState(false);
  const [driverCity, setDriverCity] = useState<'BISHKEK' | 'MOSCOW'>('BISHKEK');
  /** Телефон: форма входа по телефону скрыта за кнопкой (макет v2), на компьютере видна сразу. */
  const [formOpen, setFormOpen] = useState(false);
  const isPhone = useIsPhone();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<Auth>) {
    if (busy) {
      return;   // повторный клик во время запроса
    }
    setBusy(true);
    setError(null);
    try {
      const r = await action();
      onLogin(r.token, r.role, r.expiresAt, r.login);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const login = (p: string, pw: string) =>
    run(async () => {
      const t = await api.login(p, pw);
      return { token: t.accessToken, role: t.role, expiresAt: t.expiresAt, login: p };
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!PHONE_RE.test(phone)) {
      setError('Телефон в формате E.164, например +996555123456');
      return;
    }
    if (mode === 'login') {
      void login(phone, password);
      return;
    }
    if (password.length < 8) {
      setError('Пароль — не короче 8 символов');
      return;
    }
    void run(async () => {
      const r = await api.register(fullName.trim(), phone, password);
      return { token: r.accessToken, role: 'PASSENGER' as Role, expiresAt: r.expiresAt, login: phone };
    });
  }

  /** Новый пассажир с уникальным номером — чтобы на защите не вспоминать телефон. */
  function demoPassenger() {
    const p = '+99655' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
    void run(async () => {
      const r = await api.register('Демо Пассажир', p, DEMO_PASSENGER_PASSWORD);
      return { token: r.accessToken, role: 'PASSENGER' as Role, expiresAt: r.expiresAt, login: p };
    });
  }

  const drivers = DEMO_DRIVERS.filter((d) => d.city === driverCity);
  const showForm = !isPhone || formOpen;

  return (
    <div className="auth auth-v2">
      <section className="auth-hero">
        <Brand stacked />
        <h1>Такси, где видно, <em>куда идут деньги</em></h1>
        <ol className="hero-steps">
          <li className="hero-step"><span className="n">1</span><span>Пассажир заказывает</span></li>
          <li className="hero-step"><span className="n">2</span><span>Водитель везёт</span></li>
          <li className="hero-step"><span className="n">3</span><span>Видно, куда ушли деньги</span></li>
        </ol>
      </section>

      <section className="auth-side">
        <span className="eyebrow">Вход в один клик</span>

        {notice && <div className="alert alert-warn"><IconInfo /> {notice}</div>}
        {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

        <div className="role-cards">
          <button className="role-card" onClick={demoPassenger} disabled={busy}>
            <span className="ri p"><IconUser size={22} /></span>
            <span className="stack grow"><b>Я пассажир</b><span className="muted small">Закажу поездку или доставку</span></span>
            <IconArrowRight className="arrow" />
          </button>

          <div className="role-card role-card-driver">
            <button className="role-card-main" onClick={() => drivers[0] && void login(drivers[0].phone, DEMO_DRIVER_PASSWORD)} disabled={busy || !drivers[0]}>
              <span className="ri d"><IconCar size={22} /></span>
              <span className="stack grow"><b>Я водитель</b><span className="muted small">Демо-водитель выбранного города</span></span>
              <IconArrowRight className="arrow" />
            </button>
            <div className="row" style={{ gap: 6, paddingLeft: 58 }} role="group" aria-label="Город водителя">
              {(['BISHKEK', 'MOSCOW'] as const).map((c) => (
                <button key={c} className="chip chip-sm" aria-pressed={driverCity === c} onClick={() => setDriverCity(c)} disabled={busy}>
                  {c === 'BISHKEK' ? 'Бишкек' : 'Москва'}
                </button>
              ))}
              <button className="chip chip-sm" aria-expanded={pickDriver} onClick={() => setPickDriver((v) => !v)} disabled={busy}>Другой…</button>
            </div>
            {pickDriver && (
              <div className="driver-pick" style={{ paddingLeft: 58 }}>
                {drivers.map((d) => (
                  <button key={d.phone} className="btn btn-sm" onClick={() => void login(d.phone, DEMO_DRIVER_PASSWORD)} disabled={busy}>
                    {d.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button className="role-card" onClick={() => void login(DEMO_ADMIN.phone, DEMO_ADMIN.password)} disabled={busy}>
            <span className="ri a"><IconCompass size={22} /></span>
            <span className="stack grow"><b>Я администратор</b><span className="muted small">Раунд подбора и учётки</span></span>
            <IconArrowRight className="arrow" />
          </button>
        </div>

        {!showForm && (
          <div className="auth-phone-cta">
            <button className="btn btn-xl btn-block auth-phone-btn" onClick={() => { setMode('login'); setFormOpen(true); }}>Войти по телефону</button>
            <button className="link-btn" onClick={() => { setMode('register'); setFormOpen(true); }}>Регистрация пассажира</button>
          </div>
        )}

        {showForm && (
          <>
            <div className="or">или по телефону</div>
            <div className="seg" role="tablist">
              <button role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>Вход</button>
              <button role="tab" aria-selected={mode === 'register'} onClick={() => setMode('register')}>Регистрация пассажира</button>
            </div>

            <form onSubmit={submit} className="stack gap-12" noValidate>
              {mode === 'register' && (
                <label className="field">
                  <span className="field-label">Имя</span>
                  <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required maxLength={200} autoComplete="name" />
                </label>
              )}
              <label className="field">
                <span className="field-label">Телефон</span>
                <input className="input" value={phone} onChange={(e) => setPhone(e.target.value.trim())} placeholder="+996555123456" required autoComplete="tel" inputMode="tel" />
              </label>
              <label className="field">
                <span className="field-label">Пароль</span>
                <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={72}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
              </label>
              <button type="submit" className="btn btn-dark btn-xl btn-block" disabled={busy}>
                {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
