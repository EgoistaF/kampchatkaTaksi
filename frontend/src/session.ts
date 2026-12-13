import type { Role } from './api/types';

/**
 * Сессия во вкладке браузера. sessionStorage, а не localStorage: у каждой вкладки свой вход
 * (на защите пассажир и водитель — в соседних вкладках), и токен не переживает закрытие вкладки.
 */
export interface Session {
  token: string;
  role: Role;
  expiresAt: string;
  login: string;
}

const KEY = 'taksi.session';

export function loadSession(now = Date.now()): Session | null {
  const raw = sessionStorage.getItem(KEY);
  if (!raw) {
    return null;
  }
  try {
    const s = JSON.parse(raw) as Session;
    if (!s.token || !s.role || Date.parse(s.expiresAt) <= now) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return s;
  } catch {
    sessionStorage.removeItem(KEY);
    return null;
  }
}

export function saveSession(s: Session) {
  sessionStorage.setItem(KEY, JSON.stringify(s));
}

export function clearSession() {
  sessionStorage.removeItem(KEY);
}
