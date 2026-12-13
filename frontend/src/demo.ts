// Демо-учётки существуют, только когда backend запущен с профилем demo (см. DemoDriverAccounts, AdminBootstrap).

export interface DemoDriver {
  name: string;
  phone: string;
  city: 'BISHKEK' | 'MOSCOW';
}

export const DEMO_DRIVER_PASSWORD = 'demo-driver-pass';
export const DEMO_PASSENGER_PASSWORD = 'demo-passenger-pass';
export const DEMO_ADMIN = { phone: '+70000000000', password: 'demo-admin-pass' };

/** Водители, которые в демо-режиме стоят на линии (№ 4 по умолчанию не на линии); 6–8 — Комфорт+, Бизнес, Минивэн. */
export const DEMO_DRIVERS: DemoDriver[] = [
  ...[1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({ name: `Демо Бишкек ${n}`, phone: bishkekPhone(n), city: 'BISHKEK' as const })),
  ...[1, 2, 3, 6, 7, 8, 9].map((n) => ({ name: `Демо Водитель ${n}`, phone: `+7900000000${n}`, city: 'MOSCOW' as const })),
];

/** Демо-учётка водителя по имени из заказа: «Демо Бишкек 2» → +996700000002. Не демо-водитель → null. */
export function demoDriverPhone(name: string | null | undefined): string | null {
  if (!name) return null;
  const m = /^Демо (Бишкек|Водитель) ([1-9]|1[0-2])$/.exec(name.trim());
  if (!m) return null;
  if (m[1] === 'Бишкек') return bishkekPhone(Number(m[2]));
  return m[2].length === 1 ? `+7900000000${m[2]}` : null;   // в Москве демо-водителей 10–12 нет
}

/** +996700000001 … +996700000012: номер водителя дополняется нулём до двух цифр. */
function bishkekPhone(n: number): string {
  return `+9967000000${String(n).padStart(2, '0')}`;
}

/** Ссылка, открывающая экран водителя в новой вкладке (вход по демо-паролю выполнит App). */
export function driverScreenUrl(phone: string): string {
  return `${location.pathname}#driver=${encodeURIComponent(phone)}`;
}

/** Телефон демо-водителя из адреса вкладки; принимаются только телефоны из списка демо-учёток. */
export function demoDriverFromHash(hash: string): string | null {
  const m = /^#driver=(.+)$/.exec(hash);
  if (!m) return null;
  const phone = decodeURIComponent(m[1]);
  return /^\+(99670000000[1-9]|9967000000(1[0-2])|7900000000[1-9])$/.test(phone) ? phone : null;
}
