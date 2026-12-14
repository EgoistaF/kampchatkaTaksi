import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassengerPage } from './PassengerPage';

// Leaflet в jsdom не работает (нет размеров и canvas) — карта здесь не проверяется.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const CITY = { code: 'BISHKEK', name: 'Бишкек', currency: 'KGS', serviceArea: { minLat: 42.8, maxLat: 42.95, minLon: 74.45, maxLon: 74.75 } };
const CATALOG = {
  tariffs: [{ city: 'BISHKEK', code: 'ECONOM', name: 'Эконом', currency: 'KGS', supplyPrice: 48, pricePerMin: 3.7, pricePerKm: 10, longPickupFee: 20 }],
  options: [],
};
const QUOTE = {
  id: 'q1', city: 'BISHKEK', tariff: 'ECONOM', from: { lat: 42.8765, lon: 74.6037 }, to: { lat: 42.8559, lon: 74.586 },
  distanceKm: 3.52, durationMin: 8.8, surge: { pins: 1, freeCars: 2, k: 1 }, pickup: { distanceKm: 0.5, etaMin: 1.2, longPickup: false },
  options: [], breakdown: { supply: 48, longPickupFee: 0, ride: 67.76, options: 0, totalExact: 115.76 }, total: 116, currency: 'KGS',
  createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 300_000).toISOString(), expired: false,
};
const ORDER = {
  id: 'o1', status: 'SEARCHING', quoteId: 'q1', city: 'BISHKEK', tariff: 'ECONOM', from: QUOTE.from, to: QUOTE.to, price: 116,
  currency: 'KGS', options: [], driver: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  completedAt: null, cancelledAt: null, cancelledBy: null,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Поиск адреса (Nominatim): «Ала-Тоо» → точка А демо-маршрута, остальное → Asia Mall. */
const isGeocoder = (url: string) => url.startsWith('https://nominatim.openstreetmap.org/');
const geocoder = (url: string) => Promise.resolve(json(new URL(url).searchParams.get('q') === 'Ала-Тоо'
  ? [{ lat: '42.8765', lon: '74.6037', name: 'Площадь Ала-Тоо', display_name: 'Площадь Ала-Тоо, Бишкек', address: { road: 'проспект Чуй' } }]
  : [{ lat: '42.8559', lon: '74.586', name: 'Asia Mall', display_name: 'Asia Mall, проспект Чуй, Бишкек', address: { road: 'проспект Чуй' } }]));

let orderCalls: RequestInit[] = [];
let releaseOrder: () => void = () => {};

beforeEach(() => {
  orderCalls = [];
  vi.stubGlobal('crypto', { randomUUID: () => 'key-123' });
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
    if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
    if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
    if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
    if (url === '/api/v1/quotes') return Promise.resolve(json(QUOTE, 201));
    if (url === '/api/v1/orders' && init.method === 'POST') {
      orderCalls.push(init);
      return new Promise((r) => { releaseOrder = () => r(json(ORDER, 201)); });
    }
    if (url === '/api/v1/orders/o1') return Promise.resolve(json(ORDER));
    if (isGeocoder(url)) return geocoder(url);
    return Promise.resolve(json({}, 404));
  }));
});

afterEach(() => vi.unstubAllGlobals());

/** «Заказать» — когда цена посчиталась сама и данные заказа заполнены. */
async function clickOrder() {
  const button = await screen.findByRole('button', { name: 'Заказать' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

/** Ввести адрес в поле поиска и выбрать найденный вариант. */
async function typeAddress(field: string, text: string, result: RegExp) {
  const input = await screen.findByRole('searchbox', { name: field });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.submit(input);
  fireEvent.click(await screen.findByRole('button', { name: result }));
}

describe('PassengerPage', () => {
  /** Шаги 1–3: маршрут → цена с формулой → заказ ровно один, с ключом идемпотентности. */
  it('quotes a typed route and places exactly one order on double click', async () => {
    render(<PassengerPage token="tok" />);
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);
    await typeAddress('Адрес точки Б — куда', 'Asia Mall', /Asia Mall, проспект Чуй/);
    await screen.findByRole('button', { name: /Эконом/ });

    // цена считается сама, без кнопки «Узнать цену»
    expect(await screen.findByText(/P = S \+ k/)).toBeInTheDocument();
    expect(screen.getByText('спрос ×1')).toBeVisible();

    const orderButton = screen.getByRole('button', { name: 'Заказать' });
    fireEvent.click(orderButton);
    fireEvent.click(orderButton);
    expect(orderCalls).toHaveLength(1);
    expect((orderCalls[0].headers as Record<string, string>)['Idempotency-Key']).toBe('key-123');
    expect((orderCalls[0].headers as Record<string, string>).Authorization).toBe('Bearer tok');

    await act(async () => releaseOrder());
    expect(await screen.findByRole('heading', { name: 'Ищем водителя' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отменить заказ' })).toBeEnabled();
  });

  /** Регресс: адрес можно было выбрать только кликом по карте — теперь А и Б вводятся текстом. */
  it('sets both points from typed addresses and quotes automatically', async () => {
    render(<PassengerPage token="tok" />);
    const a = await screen.findByRole('searchbox', { name: 'Адрес точки А — откуда' });
    fireEvent.change(a, { target: { value: 'Ала-Тоо' } });
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
    fireEvent.click(await screen.findByRole('button', { name: /Площадь Ала-Тоо, Бишкек/ }));

    // после выбора А поле переключается на Б
    const b = await screen.findByRole('searchbox', { name: 'Адрес точки Б — куда' });
    fireEvent.change(b, { target: { value: 'Asia Mall' } });
    fireEvent.submit(b);
    fireEvent.click(await screen.findByRole('button', { name: /Asia Mall, проспект Чуй/ }));

    expect(screen.getByRole('button', { name: 'Точка А — откуда' })).toHaveTextContent('Площадь Ала-Тоо');
    // Б остаётся активной: выбранный адрес виден в её поле ввода
    expect(screen.getByRole('searchbox', { name: 'Адрес точки Б — куда' })).toHaveAttribute('placeholder', 'Asia Mall');
    await screen.findByRole('button', { name: /Эконом/ });
    expect(await screen.findByRole('button', { name: 'Заказать' })).toBeEnabled();
  });

  it('requires both points before quoting', async () => {
    render(<PassengerPage token="tok" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Узнать цену' })).toBeDisabled());
  });
});

describe('PassengerPage active ride', () => {
  /** Демо-сценарий: пассажир должен понять, каким водителем войти, — ссылка ведёт на учётку назначенного водителя. */
  it('links to the assigned demo driver screen', async () => {
    const assigned = { ...ORDER, status: 'DRIVER_ASSIGNED', driver: { id: 2, name: 'Демо Бишкек 2', tariff: 'ECONOM', location: null } };
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [assigned], page: 0, size: 10, totalItems: 1, totalPages: 1 }));
      return Promise.resolve(json(assigned));
    }));
    render(<PassengerPage token="tok" />);
    const link = await screen.findByRole('link', { name: /Экран водителя/ });
    expect(link.getAttribute('href')).toContain('#driver=%2B996700000002');
    expect(screen.getByText('Водитель найден')).toBeInTheDocument();
  });
});

describe('PassengerPage geolocation', () => {
  /** «Я здесь» ставит точку А в текущее местоположение. */
  it('sets point A from the browser location', async () => {
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: { latitude: 42.87, longitude: 74.6 } } as GeolocationPosition) } });
    render(<PassengerPage token="tok" />);
    await screen.findByRole('option', { name: 'Бишкек' });
    fireEvent.click(screen.getByRole('button', { name: 'Я здесь' }));
    expect(await screen.findByText('Моё местоположение')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Точка А — откуда' })).toHaveAttribute('title', '42.8700, 74.6000');
  });

  /** Риск: точка вне зоны уходит на сервер и пользователь получает непонятную ошибку валидации. */
  it('explains when the user is outside the service area', async () => {
    const fetchSpy = vi.mocked(fetch);
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: { latitude: 43.24, longitude: 76.89 } } as GeolocationPosition) } });
    render(<PassengerPage token="tok" />);
    await screen.findByRole('option', { name: 'Бишкек' });
    const callsBefore = fetchSpy.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Я здесь' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('вне зоны обслуживания');
    expect(fetchSpy.mock.calls.slice(callsBefore).some(([u]) => String(u).includes('/quotes'))).toBe(false);
  });
});

describe('PassengerPage arrival', () => {
  /** Пассажир должен узнать, что машина приехала, даже если смотрит в другую вкладку. */
  it('notifies once when the driver arrives', async () => {
    const notify = await import('../notify');
    const spy = vi.spyOn(notify, 'notifyPassenger').mockImplementation(() => {});
    const driver = { id: 2, name: 'Демо Бишкек 2', tariff: 'ECONOM', location: { lat: 42.88, lon: 74.61 },
      car: { model: 'Hyundai Sonata', color: 'серебристая', plate: '01KG 456 ABB' } };
    let status = 'DRIVER_EN_ROUTE';
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
      const o = { ...ORDER, status, driver };
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [o], page: 0, size: 10, totalItems: 1, totalPages: 1 }));
      return Promise.resolve(json(o));
    }));
    render(<PassengerPage token="tok" />);
    expect(await screen.findByText(/км · ≈/)).toBeInTheDocument();   // живое расстояние до машины
    expect(screen.getByText('Hyundai Sonata · серебристая')).toBeInTheDocument();   // в какую машину садиться
    expect(screen.getByLabelText('Госномер 01KG 456 ABB')).toBeInTheDocument();
    status = 'DRIVER_ARRIVED';
    expect(await screen.findByText('Машина приехала — выходите!', {}, { timeout: 4000 })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 2500));   // следующий опрос — повторного уведомления нет
    expect(spy).toHaveBeenCalledTimes(1);
  }, 10000);
});

describe('PassengerPage delivery', () => {
  /** Доставка уходит тарифом DELIVERY и с данными посылки; без телефона получателя цену не запросить. */
  it('orders a delivery with parcel details', async () => {
    const calls: { url: string; body?: string }[] = [];
    const catalog = { ...CATALOG, tariffs: [...CATALOG.tariffs, { ...CATALOG.tariffs[0], code: 'DELIVERY', name: 'Доставка' }] };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (isGeocoder(url)) return geocoder(url);
      calls.push({ url, body: init?.body as string | undefined });
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(catalog));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
      if (url === '/api/v1/quotes') return Promise.resolve(json(QUOTE, 201));
      const delivered = { ...ORDER, delivery: { item: 'Ключи', recipientName: 'Айгуль', recipientPhone: '+996555123456', comment: null } };
      if (url === '/api/v1/orders') return Promise.resolve(json(delivered, 201));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      return Promise.resolve(json(delivered));   // опрос заказа
    }));
    render(<PassengerPage token="tok" />);
    fireEvent.click(await screen.findByRole('tab', { name: /Доставка/ }));
    expect(screen.queryByRole('group', { name: 'Тариф' })).not.toBeInTheDocument();
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);
    await typeAddress('Адрес точки Б — куда', 'Asia Mall', /Asia Mall, проспект Чуй/);
    fireEvent.change(screen.getByLabelText('Что везём'), { target: { value: 'Ключи' } });
    fireEvent.change(screen.getByLabelText('Имя получателя'), { target: { value: 'Айгуль' } });
    fireEvent.change(screen.getByLabelText('Телефон получателя'), { target: { value: '8555' } });
    expect(await screen.findByRole('button', { name: 'Заказать' })).toBeDisabled();   // цена уже есть, но телефон получателя неверный
    fireEvent.change(screen.getByLabelText('Телефон получателя'), { target: { value: '+996555123456' } });
    await clickOrder();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/orders' && c.body?.includes('"delivery"'))).toBe(true));
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/quotes')!.body!).tariff).toBe('DELIVERY');
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/orders')!.body!).delivery)
      .toEqual({ item: 'Ключи', recipientName: 'Айгуль', recipientPhone: '+996555123456', comment: null });
    expect(await screen.findByText('Ключи')).toBeInTheDocument();   // карточка посылки в активном заказе
  });
});

describe('PassengerPage ride for someone else', () => {
  /** Заказ другому: в запросе rider и PIN; заказчик видит PIN, чтобы передать его пассажиру. */
  it('sends rider with PIN and shows the PIN', async () => {
    const calls: { url: string; body?: string }[] = [];
    const placed = { ...ORDER, rider: { name: 'Айша', phone: '+996555777888' }, pinRequired: true, boardingPin: '4821' };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (isGeocoder(url)) return geocoder(url);
      calls.push({ url, body: init?.body as string | undefined });
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
      if (url === '/api/v1/quotes') return Promise.resolve(json(QUOTE, 201));
      if (url === '/api/v1/orders') return Promise.resolve(json(placed, 201));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      return Promise.resolve(json(placed));
    }));
    render(<PassengerPage token="tok" />);
    fireEvent.click(await screen.findByRole('button', { name: /Еду я/ }));   // «Кто едет» — за чипом, как в макете v2
    fireEvent.click(screen.getByRole('tab', { name: 'Другой человек' }));
    expect(screen.getByRole('checkbox')).toBeChecked();   // для другого PIN обязателен
    expect(screen.getByRole('checkbox')).toBeDisabled();
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);
    await typeAddress('Адрес точки Б — куда', 'Asia Mall', /Asia Mall, проспект Чуй/);
    fireEvent.change(screen.getByLabelText('Имя пассажира'), { target: { value: 'Айша' } });
    expect(await screen.findByRole('button', { name: 'Заказать' })).toBeDisabled();   // цена уже есть, но нет телефона
    fireEvent.change(screen.getByLabelText('Телефон пассажира'), { target: { value: '+996555777888' } });
    await clickOrder();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/orders')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/orders')!.body!))
      .toMatchObject({ rider: { name: 'Айша', phone: '+996555777888' }, boardingPin: true });
    expect(await screen.findByLabelText('PIN посадки 4821')).toBeInTheDocument();
    expect(screen.getByText('Поедет: Айша')).toBeInTheDocument();
  });
});

describe('PassengerPage after the ride', () => {
  /** Опоздавшая машина — скидка видна; чаевые уходят водителю одним нажатием и только один раз. */
  it('shows guarantee discount and sends a tip', async () => {
    const posts: { url: string; body?: string }[] = [];
    const done = { ...ORDER, status: 'COMPLETED', completedAt: new Date().toISOString(), total: 104,
      guarantee: { pickupDeadline: new Date().toISOString(), discount: 12 } };
    let current: Record<string, unknown> = { ...done, status: 'IN_PROGRESS' };   // поездка идёт, потом завершится
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (isGeocoder(url)) return geocoder(url);
      if (init?.method === 'POST') {
        posts.push({ url, body: init.body as string });
        return Promise.resolve(json({ orderId: 'o1', tip: 20, currency: 'KGS' }));
      }
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [current], page: 0, size: 10, totalItems: 1, totalPages: 1 }));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      return Promise.resolve(json(current));
    }));
    render(<PassengerPage token="tok" />);
    expect(await screen.findByText((_, el) => el?.classList.contains('guarantee-hit') === true
      && el.textContent === 'Машина опоздала — по гарантии подачи скидка 12 сом за счёт сервиса')).toBeInTheDocument();   // уже в пути
    current = done;
    expect(await screen.findByText(/Чаевые водителю/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/скидка 12 сом за счёт сервиса/)).toBeInTheDocument();   // и в итоге поездки
    fireEvent.click(screen.getByRole('button', { name: '+20 сом' }));   // выбор суммы ещё ничего не отправляет
    expect(posts).toEqual([]);
    const confirm = screen.getByRole('button', { name: 'Оставить +20 сом и закрыть' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);   // двойное нажатие — чаевые уходят один раз
    await waitFor(() => expect(screen.queryByText(/Чаевые водителю/)).not.toBeInTheDocument());   // итог закрылся
    expect(posts).toEqual([{ url: '/api/v1/orders/o1/tip', body: '{"amount":20}' }]);
  }, 10000);
});

describe('PassengerPage car services', () => {
  /** Помощь на дороге — одна точка: без точки Б, в заказе машина и вид помощи. */
  it('orders road help at one point', async () => {
    const calls: { url: string; body?: string }[] = [];
    const t0 = CATALOG.tariffs[0];
    const catalog = { ...CATALOG, tariffs: [...CATALOG.tariffs,
      { ...t0, code: 'SOBER', name: 'Трезвый водитель', supplyPrice: 1000 },
      { ...t0, code: 'ROADHELP', name: 'Помощь на дороге', supplyPrice: 500, pointService: true },
      { ...t0, code: 'TOW', name: 'Эвакуатор', supplyPrice: 1000 }] };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (isGeocoder(url)) return geocoder(url);
      calls.push({ url, body: init?.body as string | undefined });
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(catalog));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
      if (url === '/api/v1/quotes') return Promise.resolve(json({ ...QUOTE, tariff: 'ROADHELP', total: 500, to: QUOTE.from }, 201));
      const placed = { ...ORDER, tariff: 'ROADHELP', clientCar: { model: 'Honda Fit', plate: '01KG 1 A', helpType: 'FUEL' } };
      if (url === '/api/v1/orders') return Promise.resolve(json(placed, 201));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      return Promise.resolve(json(placed));
    }));
    render(<PassengerPage token="tok" />);
    fireEvent.click(await screen.findByRole('tab', { name: /Автопомощь/ }));
    fireEvent.click(screen.getByRole('button', { name: /Бензин/ }));
    expect(screen.queryByRole('button', { name: 'Точка Б — куда' })).not.toBeInTheDocument();
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);   // автопомощь — одна точка
    fireEvent.change(screen.getByLabelText('Марка и модель'), { target: { value: 'Honda Fit' } });
    fireEvent.change(screen.getByLabelText('Госномер'), { target: { value: '01KG 1 A' } });
    await clickOrder();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/orders')).toBe(true));
    const q = JSON.parse(calls.find((c) => c.url === '/api/v1/quotes')!.body!);
    expect(q.tariff).toBe('ROADHELP');
    expect(q.to).toBeUndefined();
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/orders')!.body!).car)
      .toEqual({ model: 'Honda Fit', plate: '01KG 1 A', transmission: null, helpType: 'FUEL' });
    expect(await screen.findByText('Помощь: доставка бензина')).toBeInTheDocument();
  });
});

describe('PassengerPage scheduled ride', () => {
  /** «Ко времени»: время уходит в заказ, а экран честно говорит, что поиск ещё не начался. */
  it('schedules a ride and shows when the search starts', async () => {
    const calls: { url: string; body?: string }[] = [];
    const at = new Date(Date.now() + 60 * 60_000);
    const placed = { ...ORDER, scheduledAt: at.toISOString(), searchFrom: new Date(at.getTime() - 15 * 60_000).toISOString() };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (isGeocoder(url)) return geocoder(url);
      calls.push({ url, body: init?.body as string | undefined });
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
      if (url === '/api/v1/quotes') return Promise.resolve(json(QUOTE, 201));
      if (url === '/api/v1/orders') return Promise.resolve(json(placed, 201));
      if (url.includes('/messages')) return Promise.resolve(json([]));
      return Promise.resolve(json(placed));
    }));
    render(<PassengerPage token="tok" />);
    fireEvent.click(await screen.findByRole('button', { name: /Сейчас/ }));   // «Когда» — за чипом
    fireEvent.click(screen.getByRole('tab', { name: 'Ко времени' }));
    expect(screen.getByLabelText('Подать машину')).toBeInTheDocument();
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);
    await typeAddress('Адрес точки Б — куда', 'Asia Mall', /Asia Mall, проспект Чуй/);
    await clickOrder();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/orders')).toBe(true));
    const sent = JSON.parse(calls.find((c) => c.url === '/api/v1/orders')!.body!).scheduledAt;
    expect(Math.abs(Date.parse(sent) - (Date.now() + 60 * 60_000))).toBeLessThan(2 * 60_000);   // ≈ через час
    expect(await screen.findByText(/Поездка запланирована на/)).toBeInTheDocument();
    expect(screen.getByText(/Поиск водителя начнётся в/)).toBeInTheDocument();
  });
});

describe('PassengerPage profile', () => {
  const account = { login: '+996555000001', role: 'Пассажир', onLogout: () => {}, onLogoutAll: () => {}, onToken: () => {} };

  /** Профиль — из /passenger/me (по токену, без id в запросе); закрывается, не трогая заказ. */
  it('opens from the menu with name, phone and password form', async () => {
    const base = (globalThis.fetch as ReturnType<typeof vi.fn>).getMockImplementation()!;
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      calls.push(url);
      if (url === '/api/v1/passenger/me') {
        return Promise.resolve(json({ id: 7, name: 'Айгуль Садыкова', phone: '+996555000001', createdAt: '2026-11-02T10:00:00Z' }));
      }
      return base(url, init);
    }));
    render(<PassengerPage token="tok" account={account} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Меню' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Профиль/ }));
    const profile = await screen.findByRole('region', { name: 'Профиль пассажира' });
    expect(await screen.findByText('Айгуль Садыкова')).toBeInTheDocument();
    expect(profile).toHaveTextContent('+996555000001');
    expect(profile).toHaveTextContent('2 ноября 2026');
    expect(screen.getByRole('form', { name: 'Смена пароля' })).toBeInTheDocument();
    expect(calls.filter((u) => u.startsWith('/api/v1/passenger/')).every((u) => u === '/api/v1/passenger/me')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(screen.queryByRole('region', { name: 'Профиль пассажира' })).toBeNull();
    expect(await screen.findByRole('group', { name: 'Тариф' })).toBeInTheDocument();   // снова экран заказа
  });

  it('shows an error when the profile cannot be loaded', async () => {
    const base = (globalThis.fetch as ReturnType<typeof vi.fn>).getMockImplementation()!;
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => url === '/api/v1/passenger/me'
      ? Promise.resolve(json({ code: 'PASSENGER_NOT_FOUND', detail: 'Пассажир не найден' }, 404))
      : base(url, init)));
    render(<PassengerPage token="tok" account={account} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Меню' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Профиль/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Пассажир не найден');
  });
});

describe('PassengerPage automatic price', () => {
  const COMFORT = { city: 'BISHKEK', code: 'COMFORT', name: 'Комфорт', currency: 'KGS', supplyPrice: 70, pricePerMin: 5, pricePerKm: 14, longPickupFee: 20 };

  /** Требование: при смене тарифа цена пересчитывается сама; ответ, пришедший позже нового, не подменяет цену. */
  it('requotes on tariff change and ignores a stale response', async () => {
    const quoteBodies: { tariff: string }[] = [];
    let releaseEconom: () => void = () => {};
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json({ ...CATALOG, tariffs: [...CATALOG.tariffs, COMFORT] }));
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
      if (url === '/api/v1/quotes') {
        const body = JSON.parse(init.body as string) as { tariff: string };
        quoteBodies.push(body);
        if (body.tariff === 'ECONOM') {   // первый ответ «застревает» и приходит последним
          return new Promise((r) => { releaseEconom = () => r(json(QUOTE, 201)); });
        }
        return Promise.resolve(json({ ...QUOTE, id: 'q2', tariff: 'COMFORT', total: 170 }, 201));
      }
      if (isGeocoder(url)) return geocoder(url);
      return Promise.resolve(json({}, 404));
    }));
    render(<PassengerPage token="tok" />);
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);
    await typeAddress('Адрес точки Б — куда', 'Asia Mall', /Asia Mall, проспект Чуй/);
    await waitFor(() => expect(quoteBodies.map((b) => b.tariff)).toEqual(['ECONOM']));   // без нажатия кнопки

    fireEvent.click(screen.getByRole('button', { name: /Комфорт/ }));
    expect(await screen.findByRole('button', { name: 'Заказать' })).toHaveTextContent('170');
    expect(quoteBodies.map((b) => b.tariff)).toEqual(['ECONOM', 'COMFORT']);

    await act(async () => releaseEconom());   // устаревший ответ по «Эконому»
    expect(screen.getByRole('button', { name: 'Заказать' })).toHaveTextContent('170');
    expect(screen.getByRole('button', { name: /Комфорт/ })).toHaveTextContent('170');
  });

  /** Детали заказа (кто едет, посылка) на цену не влияют — их ввод не должен слать новые запросы цены. */
  it('does not requote while typing order details', async () => {
    const quotes: string[] = [];
    const base = (globalThis.fetch as ReturnType<typeof vi.fn>).getMockImplementation()!;
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url === '/api/v1/quotes') quotes.push(url);
      return base(url, init);
    }));
    render(<PassengerPage token="tok" />);
    fireEvent.click(await screen.findByRole('button', { name: /Еду я/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Другой человек' }));
    await typeAddress('Адрес точки А — откуда', 'Ала-Тоо', /Площадь Ала-Тоо, Бишкек/);
    await typeAddress('Адрес точки Б — куда', 'Asia Mall', /Asia Mall, проспект Чуй/);
    await screen.findByRole('button', { name: 'Заказать' });
    fireEvent.change(screen.getByLabelText('Имя пассажира'), { target: { value: 'Айша' } });
    fireEvent.change(screen.getByLabelText('Телефон пассажира'), { target: { value: '+996555777888' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Заказать' })).toBeEnabled());
    expect(quotes).toHaveLength(1);
  });
});

describe('PassengerPage call driver', () => {
  /** Риски: номер запрашивается до того, как водитель принял заказ, или на каждый опрос заказа. */
  it('shows the call button only after the driver accepts, with one contact request', async () => {
    const driver = { id: 2, name: 'Демо Бишкек 2', tariff: 'ECONOM', location: null };
    let status = 'DRIVER_ASSIGNED';
    const contactCalls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url === '/api/v1/cities') return Promise.resolve(json([CITY]));
      if (url.startsWith('/api/v1/tariffs')) return Promise.resolve(json(CATALOG));
      if (url.endsWith('/contact')) { contactCalls.push(url); return Promise.resolve(json({ name: 'Демо Бишкек 2', phone: '+996700000002' })); }
      if (url.includes('/messages')) return Promise.resolve(json([]));
      const o = { ...ORDER, status, driver };
      if (url.startsWith('/api/v1/orders?')) return Promise.resolve(json({ items: [o], page: 0, size: 10, totalItems: 1, totalPages: 1 }));
      return Promise.resolve(json(o));
    }));
    render(<PassengerPage token="tok" />);
    expect(await screen.findByText('Водитель найден')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Позвонить/ })).not.toBeInTheDocument();
    expect(contactCalls).toHaveLength(0);   // водитель ещё может отказаться — номер не запрашиваем

    status = 'DRIVER_EN_ROUTE';
    const call = await screen.findByRole('link', { name: /Позвонить водителю/ }, { timeout: 4000 });
    expect(call.getAttribute('href')).toBe('tel:+996700000002');
    await new Promise((r) => setTimeout(r, 2500));   // ещё один опрос заказа
    expect(contactCalls).toEqual([`/api/v1/orders/${ORDER.id}/contact`]);

    status = 'COMPLETED';
    await waitFor(() => expect(screen.queryByRole('link', { name: /Позвонить/ })).not.toBeInTheDocument(), { timeout: 4000 });
  }, 15000);
});
