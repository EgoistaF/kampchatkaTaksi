import { useEffect, useRef, useState } from 'react';
import { api, errorText, setUnauthorizedHandler } from './api/client';
import type { Role, TokenResponse } from './api/types';
import { Brand } from './components/Brand';
import { IconLogout } from './components/icons';
import { DEMO_DRIVER_PASSWORD, demoDriverFromHash } from './demo';
import { AdminPage } from './pages/AdminPage';
import { DriverPage } from './pages/DriverPage';
import { LoginPage } from './pages/LoginPage';
import { PassengerPage } from './pages/PassengerPage';
import { SharedTripPage } from './pages/SharedTripPage';
import { clearSession, loadSession, saveSession, type Session } from './session';
import { useTheme, type ThemePref } from './theme';

const ROLE_RU: Record<Role, string> = { PASSENGER: 'Пассажир', DRIVER: 'Водитель', ADMIN: 'Администратор' };

/** Ссылка «поделиться поездкой» открывается без входа. */
export function App() {
  const [theme, setTheme] = useTheme();   // тема применяется на всех экранах, включая ссылку «поделиться»
  const shared = /^\/trip\/([A-Za-z0-9_-]{40,64})$/.exec(location.pathname);
  return shared ? <SharedTripPage secret={shared[1]} /> : <MainApp theme={theme} onTheme={setTheme} />;
}

function MainApp({ theme, onTheme }: { theme: ThemePref; onTheme: (t: ThemePref) => void }) {
  const [session, setSession] = useState<Session | null>(() => (demoDriverFromHash(location.hash) ? null : loadSession()));
  const [notice, setNotice] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = session?.token ?? null;

  // 401 на запросе с текущим токеном — токен истёк или отозван: возвращаемся ко входу.
  // 401 со старым токеном (запрос ушёл до смены пароля) — не повод выходить: токен уже заменён.
  useEffect(() => {
    setUnauthorizedHandler((token) => {
      if (token !== tokenRef.current) return;
      clearSession();
      setSession(null);
      setNotice('Сессия закончилась — войдите снова');
    });
  }, []);

  // выход по истечении срока токена, даже если запросов не было
  useEffect(() => {
    if (!session) return;
    const ms = Date.parse(session.expiresAt) - Date.now();
    const t = setTimeout(() => {
      clearSession();
      setSession(null);
      setNotice('Срок входа истёк — войдите снова');
    }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [session]);

  // вкладка, открытая кнопкой «Экран водителя» у пассажира: #driver=<телефон демо-водителя>
  useEffect(() => {
    const phone = demoDriverFromHash(location.hash);
    if (!phone) return;
    history.replaceState(null, '', location.pathname);   // не оставлять вход в адресной строке
    api
      .login(phone, DEMO_DRIVER_PASSWORD)
      .then((t) => login(t.accessToken, t.role, t.expiresAt, phone))
      .catch((e) => setNotice(errorText(e)));
  }, []);

  function login(token: string, role: Role, expiresAt: string, loginName: string) {
    const s = { token, role, expiresAt, login: loginName };
    saveSession(s);
    setSession(s);
    setNotice(null);
  }

  /** Смена пароля выдала новый токен — прежний уже недействителен. */
  function replaceToken(t: TokenResponse) {
    if (session) login(t.accessToken, t.role, t.expiresAt, session.login);
  }

  function logout() {
    clearSession();
    setSession(null);
  }

  async function logoutEverywhere() {
    if (!session) return;
    try {
      await api.logoutAll(session.token);
    } finally {
      logout();
    }
  }

  if (!session) {
    return <LoginPage onLogin={login} notice={notice} />;
  }

  const account = { login: session.login, role: ROLE_RU[session.role], onLogout: logout, onLogoutAll: () => void logoutEverywhere(), theme, onTheme, onToken: replaceToken };

  // пассажир и водитель (макет v2) — карта на весь экран без шапки, меню — круглой кнопкой
  if (session.role === 'PASSENGER') return <div className="app app-bare"><PassengerPage token={session.token} account={account} /></div>;
  if (session.role === 'DRIVER') return <div className="app app-bare"><DriverPage token={session.token} account={account} /></div>;

  return (
    <div className="app">
      <header className="topbar">
        <Brand stacked />
        <span className="badge badge-accent">{ROLE_RU[session.role]}</span>
        <span className="spacer" />
        <div className="user-pill">
          <div className="who">
            <b>{session.login}</b>
            <span>{ROLE_RU[session.role]}</span>
          </div>
          <button className="btn btn-ghost btn-sm hide-sm" onClick={() => void logoutEverywhere()} title="Отозвать все токены этой учётки на всех устройствах">
            Выйти везде
          </button>
          <button className="btn btn-dark btn-sm" onClick={logout}>
            <IconLogout size={16} /> Выйти
          </button>
        </div>
      </header>
      <AdminPage token={session.token} />
    </div>
  );
}
