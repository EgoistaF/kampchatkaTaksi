import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DriverPage } from './DriverPage';

vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const CITY = { code: 'BISHKEK', name: 'Бишкек', currency: 'KGS', serviceArea: { minLat: 42.78, maxLat: 42.95, minLon: 74.45, maxLon: 74.75 } };

function stubBackend(name: string, calls: { url: string; body?: string }[]) {
  let status = 'OFFLINE';
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body as string | undefined });
    const me = () => ({ id: 9, name, city: 'BISHKEK', tariff: 'ECONOM', status, lat: 42.87, lon: 74.6 });
    if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
    if (url === '/api/v1/driver/earnings') return Promise.resolve(json({ driverId: 9, from: '', to: '', totals: [] }));
    if (url === '/api/v1/driver/orders/current') return Promise.resolve(new Response(null, { status: 204 }));
    if (url === '/api/v1/driver/online') { status = 'FREE'; return Promise.resolve(json(me())); }
    return Promise.resolve(json(me()));
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('DriverPage going online', () => {
  /** Требование: на линию — только с фактического места, координаты из GPS, а не с карты. */
  it('goes online with GPS coordinates', async () => {
    const calls: { url: string; body?: string }[] = [];
    stubBackend('Асан Касымов', calls);
    vi.stubGlobal('navigator', { geolocation: {
      getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 42.8811, longitude: 74.6122 } } as GeolocationPosition),
      watchPosition: () => 1, clearWatch: () => {},
    } });
    render(<DriverPage token="tok" />);
    fireEvent.click(await screen.findByRole('switch', { name: 'На линии' }));
    await waitFor(() => expect(calls.find((c) => c.url === '/api/v1/driver/online')?.body).toBe('{"lat":42.8811,"lon":74.6122}'));
    expect(screen.queryByText(/Демо: выйти на линию/)).not.toBeInTheDocument();   // обычному водителю обхода нет
  });

  /** Без разрешения на GPS водитель не выходит на линию и видит, что сделать. */
  it('stays offline when GPS is denied', async () => {
    const calls: { url: string; body?: string }[] = [];
    stubBackend('Асан Касымов', calls);
    vi.stubGlobal('navigator', { geolocation: {
      getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1 } as GeolocationPositionError),
      watchPosition: () => 1, clearWatch: () => {},
    } });
    render(<DriverPage token="tok" />);
    fireEvent.click(await screen.findByRole('switch', { name: 'На линии' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('запрещён');
    expect(calls.some((c) => c.url === '/api/v1/driver/online')).toBe(false);
  });

  it('offers the scenario position only to demo drivers', async () => {
    stubBackend('Демо Бишкек 1', []);
    render(<DriverPage token="tok" />);
    expect(await screen.findByRole('button', { name: 'Демо: выйти на линию с исходного места' })).toBeEnabled();
  });
});

describe('DriverPage boarding PIN', () => {
  /** Защищённый заказ: без 4 цифр запрос не уходит, с ними PIN отправляется в теле «start». */
  it('asks for the PIN before starting', async () => {
    const calls: { url: string; body?: string }[] = [];
    const order = { id: 'o1', status: 'DRIVER_ARRIVED', quoteId: 'q', city: 'BISHKEK', tariff: 'ECONOM',
      from: { lat: 42.87, lon: 74.6 }, to: { lat: 42.85, lon: 74.58 }, price: 116, currency: 'KGS', options: [],
      driver: null, createdAt: '', updatedAt: new Date().toISOString(), completedAt: null, cancelledAt: null, cancelledBy: null,
      pinRequired: true, boardingPin: null, rider: { name: 'Айша', phone: '+996555777888' } };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string | undefined });
      const me = { id: 9, name: 'Асан Касымов', city: 'BISHKEK', tariff: 'ECONOM', status: 'BUSY', lat: 42.87, lon: 74.6 };
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url === '/api/v1/driver/earnings') return Promise.resolve(json({ driverId: 9, from: '', to: '', totals: [] }));
      if (url === '/api/v1/driver/orders/current') return Promise.resolve(json(order));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      if (url.endsWith('/start')) return Promise.resolve(json({ ...order, status: 'IN_PROGRESS' }));
      return Promise.resolve(json(me));
    }));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: () => {}, watchPosition: () => 1, clearWatch: () => {} } });
    render(<DriverPage token="tok" />);
    expect(await screen.findByText('Поедет: Айша')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Начать поездку' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('PIN');
    expect(calls.some((c) => c.url.endsWith('/start'))).toBe(false);
    fireEvent.change(screen.getByLabelText(/PIN посадки/), { target: { value: '48a21' } });   // буквы отбрасываются
    fireEvent.click(screen.getByRole('button', { name: 'Начать поездку' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/start'))?.body).toBe('{"pin":"4821"}'));
  });
});
