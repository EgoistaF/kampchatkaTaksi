import { useState, type FormEvent } from 'react';
import { api, errorText } from '../api/client';
import type { Role } from '../api/types';
import { Brand } from '../components/Brand';
import { IconAlert, IconArrowRight, IconCar, IconCompass, IconInfo, IconUser } from '../components/icons';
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

  return (
    <div className="auth">
      <section className="auth-hero">
        <Brand sub="учебный сервис такси" />
        <div>
          <h1>
            Такси, в котором видно, <em>как считается</em> каждая цифра
          </h1>
          <p className="lead">
            Цена по формуле со спросом, подбор водителя венгерским алгоритмом и честный расчёт: сколько из оплаты
            остаётся водителю.
          </p>
        </div>
        <div className="hero-steps">
          <div className="hero-step">
            <span className="n">1</span>
            <div><b>Пассажир заказывает поездку</b><span>Две точки на карте → цена с формулой → «Заказать»</span></div>
          </div>
          <div className="hero-step">
            <span className="n">2</span>
            <div><b>Водитель принимает и везёт</b><span>Кнопка «Экран водителя» в заказе откроет его в новой вкладке</span></div>
          </div>
          <div className="hero-step">
            <span className="n">3</span>
            <div><b>После поездки — куда ушли деньги</b><span>Комиссия, парк, налоги, топливо и остаток водителю</span></div>
          </div>
        </div>
      </section>

      <section className="auth-side">
        <div className="stack gap-8">
          <h2>Кто вы?</h2>
          <p className="muted">Демо-вход в один клик — без телефона и пароля.</p>
        </div>

        {notice && (
          <div className="alert alert-warn"><IconInfo /> {notice}</div>
        )}
        {error && (
          <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>
        )}

        <div className="role-cards">
          <button className="role-card" onClick={demoPassenger} disabled={busy}>
            <span className="ri p"><IconUser size={22} /></span>
            <span className="stack"><b>Я пассажир</b><span className="muted small">Заказать такси по карте</span></span>
            <IconArrowRight className="arrow" />
          </button>
          <button className="role-card" onClick={() => setPickDriver((v) => !v)} disabled={busy} aria-expanded={pickDriver}>
            <span className="ri d"><IconCar size={22} /></span>
            <span className="stack"><b>Я водитель</b><span className="muted small">Принимать заказы и видеть заработок</span></span>
            <IconArrowRight className="arrow" style={{ transform: pickDriver ? 'rotate(90deg)' : undefined }} />
          </button>
          {pickDriver && (
            <div className="stack gap-8">
              <span className="eyebrow">Бишкек</span>
              <div className="driver-pick">
                {DEMO_DRIVERS.filter((d) => d.city === 'BISHKEK').map((d) => (
                  <button key={d.phone} className="btn btn-sm" onClick={() => void login(d.phone, DEMO_DRIVER_PASSWORD)} disabled={busy}>
                    {d.name}
                  </button>
                ))}
              </div>
              <span className="eyebrow">Москва</span>
              <div className="driver-pick">
                {DEMO_DRIVERS.filter((d) => d.city === 'MOSCOW').map((d) => (
                  <button key={d.phone} className="btn btn-sm" onClick={() => void login(d.phone, DEMO_DRIVER_PASSWORD)} disabled={busy}>
                    {d.name}
                  </button>
                ))}
              </div>
              <p className="xs muted">
                Проще так: войдите пассажиром, закажите поездку и нажмите «Экран водителя» — откроется именно тот водитель,
                которому достался заказ.
              </p>
            </div>
          )}
          <button className="role-card" onClick={() => void login(DEMO_ADMIN.phone, DEMO_ADMIN.password)} disabled={busy}>
            <span className="ri a"><IconCompass size={22} /></span>
            <span className="stack"><b>Я диспетчер</b><span className="muted small">Подбор водителей и учётки</span></span>
            <IconArrowRight className="arrow" />
          </button>
        </div>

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
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              maxLength={72}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            />
          </label>
          <button type="submit" className="btn btn-dark btn-lg btn-block" disabled={busy}>
            {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
          </button>
        </form>
      </section>
    </div>
  );
}
