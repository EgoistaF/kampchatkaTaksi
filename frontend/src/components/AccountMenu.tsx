import { useEffect, useRef, useState } from 'react';
import type { TokenResponse } from '../api/types';
import { THEME_RU, type ThemePref } from '../theme';
import { IconLogout, IconUser } from './icons';

export interface Account {
  login: string;
  role: string;
  onLogout: () => void;
  onLogoutAll: () => void;
  /** тема; без них переключатель не показывается */
  theme?: ThemePref;
  onTheme?: (t: ThemePref) => void;
  /** новый токен после смены пароля */
  onToken?: (t: TokenResponse) => void;
  /** открыть профиль; без него пункт не показывается */
  onProfile?: () => void;
}

/** Круглая кнопка «Меню» (макет v2): кто вошёл, «Выйти», «Выйти на всех устройствах». */
export function AccountMenu({ account, className = 'fab' }: { account: Account; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={className} aria-label="Меню" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h10" />
        </svg>
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <div className="menu-who"><b>{account.login}</b><span>{account.role}</span></div>
          {account.onProfile && (
            <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); account.onProfile!(); }}>
              <IconUser size={16} /> Профиль
            </button>
          )}
          <button role="menuitem" className="menu-item" onClick={account.onLogout}><IconLogout size={16} /> Выйти</button>
          <button role="menuitem" className="menu-item" onClick={account.onLogoutAll}
            title="Отозвать все токены этой учётки на всех устройствах">Выйти на всех устройствах</button>
          {account.theme && account.onTheme && (
            <div className="menu-theme">
              <span id="menu-theme-label">Тема</span>
              <div className="seg" role="radiogroup" aria-labelledby="menu-theme-label">
                {(['system', 'light', 'dark'] as const).map((t) => (
                  <button key={t} role="radio" aria-checked={account.theme === t}
                    onClick={() => account.onTheme!(t)}>{t === 'system' ? 'Авто' : THEME_RU[t]}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
