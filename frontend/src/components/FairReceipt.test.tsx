import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Quote } from '../api/types';
import { FairReceipt } from './FairReceipt';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

const QUOTE = {
  id: 'q1', city: 'BISHKEK', tariff: 'ECONOM', total: 116, currency: 'KGS', distanceKm: 3.5,
  pickup: { distanceKm: 0.7, etaMin: 2, longPickup: false },
} as unknown as Quote;

describe('FairReceipt', () => {
  /** Чек считает по цене quote и км поездки + подачи — как настоящий расчёт после поездки. */
  it('shows the driver share before ordering', async () => {
    const fetch = vi.fn(() => Promise.resolve(json({
      orderId: null, currency: 'KGS', amount: 116, driverNet: 70.5, driverSharePercent: 60.8, createdAt: null,
      items: [{ name: 'Сервис', calculation: '116 × 16%', amount: 18.56, sharePercent: 16 }],
    })));
    vi.stubGlobal('fetch', fetch);
    render(<FairReceipt quote={QUOTE} />);
    expect(await screen.findByText(/Водитель получит 70,5/)).toBeInTheDocument();
    expect(String((fetch.mock.calls[0] as unknown[])[0]))
      .toBe('/api/v1/settlements/preview?city=BISHKEK&tariff=ECONOM&price=116&km=4.20');
  });

  /** Калькулятор недоступен — заказу это не мешает, блок просто не показывается. */
  it('hides itself when the calculator fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ code: 'X', detail: 'нет' }, 422))));
    const { container } = render(<FairReceipt quote={QUOTE} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
