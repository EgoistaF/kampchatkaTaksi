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

describe('DriverPage profile', () => {
  const account = { login: '+996555000009', role: 'Водитель', onLogout: () => {}, onLogoutAll: () => {}, onToken: () => {} };
  const ORDER = { id: 'o2', status: 'DRIVER_ASSIGNED', quoteId: 'q', city: 'BISHKEK', tariff: 'ECONOM',
    from: { lat: 42.87, lon: 74.6 }, to: { lat: 42.85, lon: 74.58 }, price: 116, currency: 'KGS', options: [],
    driver: null, createdAt: '', updatedAt: new Date().toISOString(), completedAt: null, cancelledAt: null, cancelledBy: null,
    pinRequired: false, boardingPin: null };

  function stub(calls: string[], state: { order: unknown }) {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      calls.push(url);
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/driver/earnings')) return Promise.resolve(json({ driverId: 9, from: '', to: '',
        totals: [{ currency: 'KGS', rides: 3, revenue: 900, serviceFees: 90, parkFees: 0, incomeTax: 36, socialFees: 0, fuelCost: 120, driverNet: 654, tips: 50 }] }));
      if (url === '/api/v1/driver/orders/current') return Promise.resolve(state.order ? json(state.order) : new Response(null, { status: 204 }));
      return Promise.resolve(json({ id: 9, name: 'Асан Касымов', city: 'BISHKEK', tariff: 'ECONOM', status: 'FREE', lat: 42.87, lon: 74.6 }));
    }));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: () => {}, watchPosition: () => 1, clearWatch: () => {} } });
  }

  /** Профиль показывает удержания за 30 дней (запрос с from) и форму пароля для обычного водителя. */
  it('opens from the menu with 30-day earnings and password form', async () => {
    const calls: string[] = [];
    stub(calls, { order: null });
    render(<DriverPage token="tok" account={account} />);
    await screen.findByText('Асан Касымов');
    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Профиль/ }));
    const profile = await screen.findByRole('region', { name: 'Профиль водителя' });
    expect(await screen.findByText('Комиссия сервиса')).toBeInTheDocument();
    expect(profile).toHaveTextContent('Выручка900 сом');
    expect(profile).toHaveTextContent('На руки704 сом');   // 900 − 90 − 36 − 120 = 654 чистыми + 50 чаевых
    expect(profile).not.toHaveTextContent('Таксопарк');      // нулевые удержания не показываются
    expect(calls.some((u) => /^\/api\/v1\/driver\/earnings\?from=/.test(u))).toBe(true);
    expect(screen.getByRole('form', { name: 'Смена пароля' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '← Назад' }));
    expect(screen.queryByRole('region', { name: 'Профиль водителя' })).toBeNull();
  });

  /** Риск: водитель в профиле пропускает предложение заказа (60 с на ответ). */
  it('closes itself when an order arrives', async () => {
    const state: { order: unknown } = { order: null };
    stub([], state);
    render(<DriverPage token="tok" account={account} />);
    await screen.findByText('Асан Касымов');
    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Профиль/ }));
    await screen.findByRole('region', { name: 'Профиль водителя' });
    state.order = ORDER;
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Профиль водителя' })).toBeNull(), { timeout: 4000 });
    expect(screen.getByRole('region', { name: 'Новый заказ' })).toBeInTheDocument();
  });

  /** Общий пароль демо-стенда не должен меняться из интерфейса. */
  it('hides the password form for demo drivers', async () => {
    stub([], { order: null });
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/driver/earnings')) return Promise.resolve(json({ driverId: 9, from: '', to: '', totals: [] }));
      if (url === '/api/v1/driver/orders/current') return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(json({ id: 9, name: 'Демо Бишкек 1', city: 'BISHKEK', tariff: 'ECONOM', status: 'OFFLINE', lat: 42.87, lon: 74.6 }));
    }));
    render(<DriverPage token="tok" account={account} />);
    await screen.findByText('Демо Бишкек 1');
    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Профиль/ }));
    expect(await screen.findByText(/пароль общий для стенда/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Смена пароля' })).toBeNull();
  });
});

describe('DriverPage call customer', () => {
  /** Заказ «для другого человека»: номер едущего — в карточке, кнопка звонит заказчику; телефон с сервера, не из заказа. */
  it('calls the customer during the ride', async () => {
    const calls: string[] = [];
    const order = { id: 'o3', status: 'DRIVER_EN_ROUTE', quoteId: 'q', city: 'BISHKEK', tariff: 'ECONOM',
      from: { lat: 42.87, lon: 74.6 }, to: { lat: 42.85, lon: 74.58 }, price: 116, currency: 'KGS', options: [],
      driver: null, createdAt: '', updatedAt: new Date().toISOString(), completedAt: null, cancelledAt: null, cancelledBy: null,
      pinRequired: true, boardingPin: null, rider: { name: 'Айша', phone: '+996555777888' } };
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      calls.push(url);
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url === '/api/v1/driver/earnings') return Promise.resolve(json({ driverId: 9, from: '', to: '', totals: [] }));
      if (url === '/api/v1/driver/orders/current') return Promise.resolve(json(order));
      if (url === '/api/v1/driver/orders/o3/contact') return Promise.resolve(json({ name: 'Бакыт', phone: '+996555000001' }));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      return Promise.resolve(json({ id: 9, name: 'Асан Касымов', city: 'BISHKEK', tariff: 'ECONOM', status: 'BUSY', lat: 42.87, lon: 74.6 }));
    }));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: () => {}, watchPosition: () => 1, clearWatch: () => {} } });
    render(<DriverPage token="tok" />);
    const call = await screen.findByRole('link', { name: /Позвонить заказчику: Бакыт/ });
    expect(call.getAttribute('href')).toBe('tel:+996555000001');
    expect(screen.getByRole('link', { name: '+996555777888' }).getAttribute('href')).toBe('tel:+996555777888');   // едущий
  });
});
