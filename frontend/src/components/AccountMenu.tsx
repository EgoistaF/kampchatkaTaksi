import { useEffect, useRef, useState } from 'react';
import { IconLogout } from './icons';

export interface Account {
  login: string;
  role: string;
  onLogout: () => void;
  onLogoutAll: () => void;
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
          <button role="menuitem" className="menu-item" onClick={account.onLogout}><IconLogout size={16} /> Выйти</button>
          <button role="menuitem" className="menu-item" onClick={account.onLogoutAll}
            title="Отозвать все токены этой учётки на всех устройствах">Выйти на всех устройствах</button>
        </div>
      )}
    </div>
  );
}
