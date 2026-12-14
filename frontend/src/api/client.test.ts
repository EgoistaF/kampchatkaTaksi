import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, errorText, request, setUnauthorizedHandler } from './client';

function mockFetch(status: number, body?: unknown) {
  // новый Response на каждый вызов: тело ответа читается только один раз
  const fn = vi.fn().mockImplementation(async () =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(() => {});
});

describe('request', () => {
  /** Риск: пользователь видит «Ошибка 409» вместо понятного текста сервера. */
  it('turns problem+json into ApiError with code and detail', async () => {
    mockFetch(409, { status: 409, code: 'ACTIVE_ORDER_EXISTS', detail: 'У вас уже есть активный заказ' });
    const err = (await request('/orders').catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('ACTIVE_ORDER_EXISTS');
    expect(errorText(err)).toBe('У вас уже есть активный заказ');
  });

  it('shows field validation errors', async () => {
    mockFetch(400, { code: 'VALIDATION_ERROR', detail: 'Ошибка валидации запроса', fields: { phone: 'телефон в формате E.164' } });
    const err = (await request('/auth/register').catch((e: unknown) => e)) as ApiError;
    expect(errorText(err)).toContain('phone: телефон в формате E.164');
  });

  /** Риск: просроченный токен оставляет пользователя в «мёртвом» интерфейсе. */
  it('calls unauthorized handler on 401 only for requests with token', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    mockFetch(401, { code: 'UNAUTHENTICATED' });
    await request('/orders', { token: 't' }).catch(() => {});
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith('t');   // App сравнивает его с текущим токеном сессии

    mockFetch(401, { code: 'INVALID_CREDENTIALS', detail: 'Неверный телефон или пароль' });
    await request('/auth/login', { method: 'POST', body: {} }).catch(() => {});
    expect(handler).toHaveBeenCalledTimes(1);   // неверный пароль — не «сессия закончилась»
  });

  it('reports network failure clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const err = (await request('/cities').catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe('NETWORK_ERROR');
  });

  /** Регрессия: backend выключен — прокси Vite отвечает 500 без тела, а пользователь видел «Ошибка 500». */
  it('reports unreachable backend behind dev proxy', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('', { status: 500 })));
    const err = (await request('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe('NETWORK_ERROR');
    expect(err.message).toContain('Сервер недоступен');
  });

  it('returns undefined for 204 (no current driver order)', async () => {
    mockFetch(204);
    await expect(api.currentOrder('t')).resolves.toBeUndefined();
  });
});

describe('api contract', () => {
  /** Риск: заказ уходит без токена или без ключа идемпотентности — двойной клик создаёт дубль. */
  it('createOrder sends bearer token and Idempotency-Key', async () => {
    const fetchFn = mockFetch(201, { id: 'o1' });
    await api.createOrder('tok', 'q1', 'key-1');
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('/api/v1/orders');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(init.headers['Idempotency-Key']).toBe('key-1');
    expect(JSON.parse(init.body)).toEqual({ quoteId: 'q1' });
  });

  /** Регрессия: старые заголовки личности backend больше не принимает — фронтенд их не шлёт. */
  it('never sends legacy identity headers', async () => {
    const fetchFn = mockFetch(200, {});
    await api.driverMe('tok');
    await api.orders('tok');
    for (const [, init] of fetchFn.mock.calls) {
      expect(Object.keys(init.headers)).not.toContain('X-Passenger-Id');
      expect(Object.keys(init.headers)).not.toContain('X-Driver-Id');
    }
  });
});
