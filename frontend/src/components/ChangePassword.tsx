import { useState, type FormEvent } from 'react';
import { api, errorText } from '../api/client';
import type { TokenResponse } from '../api/types';
import { IconAlert, IconCheck } from './icons';

/** Ограничения нового пароля — те же, что на backend (AuthDtos.ChangePasswordRequest, BCrypt ≤ 72 байт). */
export function newPasswordError(current: string, next: string, repeat: string): string | null {
  if (next.length < 8) return 'Новый пароль — не короче 8 символов';
  if (next.length > 72 || new TextEncoder().encode(next).length > 72) return 'Новый пароль слишком длинный (до 72 байт)';
  if (next === current) return 'Новый пароль совпадает с текущим';
  if (next !== repeat) return 'Пароли не совпадают';
  return null;
}

/**
 * Смена пароля. После успеха все прежние токены учётки отозваны (вход на других устройствах закончится),
 * новый токен передаётся в onChanged — без него следующий запрос этой вкладки получил бы 401.
 */
export function ChangePassword({ token, onChanged }: { token: string; onChanged: (t: TokenResponse) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;   // повторное нажатие, пока идёт запрос
    const bad = current === '' ? 'Введите текущий пароль' : newPasswordError(current, next, repeat);
    setDone(false);
    setError(bad);
    if (bad) return;
    setBusy(true);
    try {
      const t = await api.changePassword(token, current, next);
      setCurrent('');
      setNext('');
      setRepeat('');
      setDone(true);
      onChanged(t);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack gap-12" onSubmit={submit} noValidate aria-label="Смена пароля">
      <label className="field">
        <span className="field-label">Текущий пароль</span>
        <input className="input" type="password" autoComplete="current-password" value={current}
          onChange={(e) => setCurrent(e.target.value)} disabled={busy} />
      </label>
      <label className="field">
        <span className="field-label">Новый пароль</span>
        <input className="input" type="password" autoComplete="new-password" value={next} maxLength={72}
          onChange={(e) => setNext(e.target.value)} disabled={busy} />
      </label>
      <label className="field">
        <span className="field-label">Новый пароль ещё раз</span>
        <input className="input" type="password" autoComplete="new-password" value={repeat} maxLength={72}
          onChange={(e) => setRepeat(e.target.value)} disabled={busy} />
      </label>
      {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}
      {done && <div className="alert alert-success" role="status"><IconCheck /> Пароль изменён. На других устройствах нужно войти заново.</div>}
      <button className="btn btn-dark btn-block" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сменить пароль'}</button>
    </form>
  );
}
