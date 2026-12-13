import { useEffect, useState } from 'react';

/** Ширина, на которой макет v2 переключается с панели слева на нижний лист поверх карты. */
export const PHONE_QUERY = '(max-width: 860px)';

/** true — узкий экран (телефон). В тестах (jsdom без matchMedia) — false: раскладка компьютера. */
export function useIsPhone(): boolean {
  const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null;
  const [phone, setPhone] = useState(() => mq?.matches ?? false);
  useEffect(() => {
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [mq]);
  return phone;
}
