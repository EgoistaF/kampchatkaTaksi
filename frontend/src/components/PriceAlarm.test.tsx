import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Quote } from '../api/types';
import * as notify from '../notify';
import { PriceAlarm } from './PriceAlarm';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const quote = (k: number) => ({ id: 'q', from: { lat: 42.8765, lon: 74.6037 }, surge: { k, pins: 3, freeCars: 1 } }) as unknown as Quote;

describe('PriceAlarm', () => {
  /** Спрос упал — пассажир получает уведомление и одной кнопкой берёт новую, более низкую цену. */
  it('notifies when demand drops back to normal', async () => {
    const spy = vi.spyOn(notify, 'notifyPassenger').mockImplementation(() => {});
    const fetch = vi.fn(() => Promise.resolve(json({ pins: 1, freeCars: 2, ratio: 0.5, k: 1 })));
    vi.stubGlobal('fetch', fetch);
    const onCheaper = vi.fn();
    render(<PriceAlarm quote={quote(1.4)} onCheaper={onCheaper} />);
    expect(fetch).not.toHaveBeenCalled();   // пока не включили — не опрашиваем
    fireEvent.click(screen.getByRole('button', { name: 'Сообщить, когда подешевеет' }));
    expect(await screen.findByText('Подешевело!')).toBeInTheDocument();
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe('/api/v1/demand?lat=42.8765&lon=74.6037');
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Обновить цену' }));
    expect(onCheaper).toHaveBeenCalled();
  });

  it('is hidden when demand is normal', () => {
    const { container } = render(<PriceAlarm quote={quote(1)} onCheaper={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
