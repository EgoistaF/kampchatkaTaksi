import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SharedTripPage } from './SharedTripPage';

vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());
const SECRET = 'a'.repeat(43);

describe('SharedTripPage', () => {
  /** Близкий без входа видит, кто везёт: имя, машину, номер и расстояние до точки посадки. */
  it('shows the driver and car without login', async () => {
    const fetch = vi.fn((url: string) => url === '/api/v1/cities'
      ? Promise.resolve(json([{ code: 'BISHKEK', name: 'Бишкек', currency: 'KGS' }]))
      : Promise.resolve(json({ status: 'DRIVER_EN_ROUTE', city: 'BISHKEK', from: { lat: 42.8765, lon: 74.6037 },
          to: { lat: 42.8559, lon: 74.586 }, driverName: 'Демо Бишкек 3', car: { model: 'Kia K5', color: 'чёрная', plate: '01KG 789 ABC' },
          driverLocation: { lat: 42.88, lon: 74.61 }, riderName: 'Айша', delivery: false, updatedAt: '' })));
    vi.stubGlobal('fetch', fetch);
    render(<SharedTripPage secret={SECRET} />);
    expect(await screen.findByText('Демо Бишкек 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Госномер 01KG 789 ABC')).toBeInTheDocument();
    expect(screen.getByText('Айша едет')).toBeInTheDocument();
    expect(screen.getByText(/До точки посадки/)).toBeInTheDocument();
    const init = (fetch.mock.calls[0] as unknown[])[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();   // без токена
  });

  it('explains a revoked or expired link', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ code: 'SHARE_NOT_FOUND', detail: 'нет' }, 404))));
    render(<SharedTripPage secret={SECRET} />);
    expect(await screen.findByText(/Ссылка больше не работает/)).toBeInTheDocument();
  });
});
