import { useEffect, useState } from 'react';

/**
 * Тема оформления. Выбор хранится в localStorage (общий для всех вкладок, переживает перезапуск):
 * в отличие от сессии, это настройка устройства, а не входа. «system» — как в ОС.
 * Сам выбор применяется атрибутом <html data-theme="light|dark">; цвета — в styles.css.
 * Тот же ключ и та же логика продублированы в inline-скрипте index.html, чтобы не мигала светлая тема.
 */
export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'taksi.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
/** Цвет строки состояния браузера на телефоне — совпадает с фоном шапки / карты темы. */
const BAR_COLOR: Record<Theme, string> = { light: '#23215b', dark: '#100f24' };

export function loadThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';   // localStorage недоступен (приватный режим Safari и т. п.)
  }
}

export function saveThemePref(pref: ThemePref): void {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* выбор просто не сохранится между визитами */
  }
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): Theme {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
}

function systemQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOR[theme]);
}

/** Текущий выбор и смена его; при «system» следует за сменой темы ОС без перезагрузки. */
export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(loadThemePref);
  useEffect(() => {
    const mq = systemQuery();
    const apply = () => applyTheme(resolveTheme(pref, mq?.matches ?? false));
    apply();
    if (pref !== 'system' || !mq) return;
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [pref]);
  return [pref, (p) => { saveThemePref(p); setPref(p); }];
}

export const THEME_RU: Record<ThemePref, string> = { system: 'Как в системе', light: 'Светлая', dark: 'Тёмная' };
