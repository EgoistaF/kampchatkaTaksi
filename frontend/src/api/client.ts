import type {
  ClientCar,
  Delivery,
  Rider,
  SharedTrip,
  City,
  DispatchReport,
  DriverAccount,
  DriverProfile,
  PassengerProfile,
  Earnings,
  MeResponse,
  Order,
  OrderPage,
  Point,
  Quote,
  RegisterResponse,
  Settlement,
  TariffCatalog,
  TokenResponse,
} from './types';

/** Ошибка API в формате RFC 7807 (application/problem+json) с полем code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Вызывается при 401 на запросе с токеном: токен просрочен, отозван или учётка удалена. */
/** Получает токен, с которым пришёл 401: после смены пароля запрос со старым токеном не должен разлогинивать. */
let onUnauthorized: (token: string) => void = () => {};

export function setUnauthorizedHandler(handler: (token: string) => void) {
  onUnauthorized = handler;
}

const BASE = '/api/v1';
const UNREACHABLE = 'Сервер недоступен. Запущен ли backend на :8080?';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json, application/problem+json', ...opts.headers };
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', UNREACHABLE);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  const data = text ? safeJson(text) : undefined;
  // 5xx без JSON-тела отдаёт не наш backend (у него всегда problem+json), а прокси Vite, когда backend выключен
  if (res.status >= 500 && data === undefined) {
    throw new ApiError(0, 'NETWORK_ERROR', UNREACHABLE);
  }
  if (!res.ok) {
    const problem = (data ?? {}) as { code?: string; detail?: string; title?: string; fields?: Record<string, string> };
    if (res.status === 401 && opts.token) {
      onUnauthorized(opts.token);
    }
    throw new ApiError(
      res.status,
      problem.code ?? `HTTP_${res.status}`,
      problem.detail ?? problem.title ?? `Ошибка ${res.status}`,
      problem.fields,
    );
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Текст ошибки для пользователя: detail сервера и, если есть, ошибки по полям. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const fields = e.fields ? Object.entries(e.fields).map(([f, m]) => `${f}: ${m}`) : [];
    return [e.message, ...fields].join('; ');
  }
  return e instanceof Error ? e.message : String(e);
}

// ------------------------------------------------------------------ endpoint'ы

export const api = {
  login: (phone: string, password: string) =>
    request<TokenResponse>('/auth/login', { method: 'POST', body: { phone, password } }),
  register: (fullName: string, phone: string, password: string) =>
    request<RegisterResponse>('/auth/register', { method: 'POST', body: { fullName, phone, password } }),
  me: (token: string) => request<MeResponse>('/auth/me', { token }),
  /** Все прежние токены учётки перестают действовать; в ответе — новый. */
  changePassword: (token: string, currentPassword: string, newPassword: string) =>
    request<TokenResponse>('/auth/password', { method: 'POST', token, body: { currentPassword, newPassword } }),
  logoutAll: (token: string) => request<void>('/auth/logout-all', { method: 'POST', token }),

  cities: () => request<City[]>('/cities'),
  tariffs: (city: string) => request<TariffCatalog>(`/tariffs?city=${encodeURIComponent(city)}`),
  /** to = null — услуга в одной точке (помощь на дороге). */
  quote: (from: Point, to: Point | null, tariff: string, options: string[]) =>
    request<Quote>('/quotes', { method: 'POST', body: to ? { from, to, tariff, options } : { from, tariff, options } }),

  createOrder: (token: string, quoteId: string, idempotencyKey: string, delivery?: Delivery,
                extra: { rider?: Rider; boardingPin?: boolean; car?: ClientCar; scheduledAt?: string } = {}) =>
    request<Order>('/orders', {
      method: 'POST',
      token,
      body: { quoteId, ...(delivery ? { delivery } : {}), ...(extra.rider ? { rider: extra.rider } : {}),
        ...(extra.boardingPin ? { boardingPin: true } : {}), ...(extra.car ? { car: extra.car } : {}),
        ...(extra.scheduledAt ? { scheduledAt: extra.scheduledAt } : {}) },
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  order: (token: string, id: string) => request<Order>(`/orders/${id}`, { token }),
  orders: (token: string, page = 0, size = 10) => request<OrderPage>(`/orders?page=${page}&size=${size}`, { token }),
  cancelOrder: (token: string, id: string) => request<Order>(`/orders/${id}/cancel`, { method: 'POST', token }),

  driverMe: (token: string) => request<DriverProfile>('/driver/me', { token }),
  passengerMe: (token: string) => request<PassengerProfile>('/passenger/me', { token }),
  goOnline: (token: string, p: Point) => request<DriverProfile>('/driver/online', { method: 'POST', token, body: p }),
  goOffline: (token: string) => request<DriverProfile>('/driver/offline', { method: 'POST', token }),
  updateLocation: (token: string, p: Point) =>
    request<DriverProfile>('/driver/location', { method: 'PUT', token, body: p }),
  /** undefined — активного заказа нет (204). */
  currentOrder: (token: string) => request<Order | undefined>('/driver/orders/current', { token }),
  driverAction: (token: string, id: string, action: DriverAction, pin?: string) =>
    request<Order>(`/driver/orders/${id}/${action}`, { method: 'POST', token, ...(pin !== undefined ? { body: { pin } } : {}) }),
  /** Текущий спрос без пина — для ценового будильника. */
  demand: (p: Point) => request<{ pins: number; freeCars: number; ratio: number; k: number }>(`/demand?lat=${p.lat}&lon=${p.lon}`),
  tip: (token: string, id: string, amount: number) =>
    request<{ orderId: string; tip: number; currency: string }>(`/orders/${id}/tip`, { method: 'POST', token, body: { amount } }),
  shareOrder: (token: string, id: string) =>
    request<{ token: string; path: string }>(`/orders/${id}/share`, { method: 'POST', token }),
  revokeShare: (token: string, id: string) => request<void>(`/orders/${id}/share`, { method: 'DELETE', token }),
  /** Без входа: секрет из ссылки и есть доступ. */
  sharedTrip: (secret: string) => request<SharedTrip>(`/shared/${encodeURIComponent(secret)}`),
  /** Публичный калькулятор «куда идут деньги» — для прозрачного чека до заказа. */
  settlementPreview: (city: string, tariff: string, price: number, km: number) =>
    request<Settlement>(`/settlements/preview?city=${encodeURIComponent(city)}&tariff=${encodeURIComponent(tariff)}`
      + `&price=${price}&km=${km.toFixed(2)}`),
  settlement: (token: string, id: string) => request<Settlement>(`/driver/orders/${id}/settlement`, { token }),
  /** from — начало периода (ISO); без него backend берёт 7 дней, максимум — 31 день. */
  earnings: (token: string, from?: string) =>
    request<Earnings>(`/driver/earnings${from ? `?from=${encodeURIComponent(from)}` : ''}`, { token }),

  /** Чат заказа: пассажир — /orders/{id}/messages, водитель — /driver/orders/{id}/messages. */
  messages: (token: string, side: ChatSide, orderId: string, after = 0) =>
    request<ChatMessage[]>(`${chatPath(side, orderId)}?after=${after}`, { token }),
  sendMessage: (token: string, side: ChatSide, orderId: string, text: string) =>
    request<ChatMessage>(chatPath(side, orderId), { method: 'POST', token, body: { text } }),

  /** Телефон второй стороны: только пока водитель едет, ждёт или везёт (иначе 409 CONTACT_UNAVAILABLE). */
  contact: (token: string, side: ChatSide, orderId: string) =>
    request<Contact>(side === 'PASSENGER' ? `/orders/${orderId}/contact` : `/driver/orders/${orderId}/contact`, { token }),

  runDispatch: (token: string) => request<DispatchReport>('/dispatch/run', { method: 'POST', token }),
  createDriverAccount: (token: string, driverId: number, phone: string, password: string) =>
    request<DriverAccount>(`/admin/drivers/${driverId}/account`, { method: 'POST', token, body: { phone, password } }),
};

export type DriverAction = 'accept' | 'decline' | 'arrive' | 'start' | 'complete' | 'cancel';

export type ChatSide = 'PASSENGER' | 'DRIVER';

export interface Contact {
  name: string;
  /** null — у водителя нет учётки, звонить некуда. */
  phone: string | null;
}

export interface ChatMessage {
  id: number;
  from: ChatSide;
  text: string;
  createdAt: string;
}

function chatPath(side: ChatSide, orderId: string) {
  return side === 'PASSENGER' ? `/orders/${orderId}/messages` : `/driver/orders/${orderId}/messages`;
}
