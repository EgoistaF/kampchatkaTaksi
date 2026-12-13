import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchAddress } from './geocode';

afterEach(() => vi.unstubAllGlobals());

const BISHKEK = { code: 'BISHKEK', name: 'Бишкек', currency: 'KGS', serviceArea: { minLat: 42.8, maxLat: 42.95, minLon: 74.45, maxLon: 74.75 } };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('address search', () => {
  /** Риск: «Киевская 77» находит улицу в другой стране — поиск обязан быть ограничен рамкой города. */
  it('asks only inside the city service area', async () => {
    const f = vi.fn().mockResolvedValue(ok([]));
    vi.stubGlobal('fetch', f);
    await searchAddress('Киевская 77', BISHKEK);
    const url = new URL(f.mock.calls[0][0]);
    expect(url.searchParams.get('q')).toBe('Киевская 77');
    expect(url.searchParams.get('viewbox')).toBe('74.45,42.95,74.75,42.8');
    expect(url.searchParams.get('bounded')).toBe('1');
  });

  /** Риск: точка вне зоны дойдёт до backend и вернётся ошибкой вместо понятного «ничего не нашлось». */
  it('maps results to points and drops ones outside the city', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([
      { lat: '42.876512345', lon: '74.603712345', name: '', display_name: 'Киевская улица, 77, Бишкек', address: { road: 'Киевская улица', house_number: '77' } },
      { lat: '50.45', lon: '30.52', name: 'Киев', display_name: 'Киев, Украина' },
      { lat: 'oops', lon: '74.6', display_name: 'мусор' },
    ])));
    const r = await searchAddress('Киевская 77', BISHKEK);
    expect(r).toEqual([{ name: 'Киевская улица, 77', details: 'Киевская улица, 77, Бишкек', point: { lat: 42.87651, lon: 74.60371 } }]);
  });

  /** Риск: запрос к чужому серверу на каждые 1–2 буквы. */
  it('does not call the server for too short queries', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await searchAddress('  ки ', BISHKEK)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  /** Риск: без интернета пользователь видит сырую ошибку fetch вместо подсказки отметить точку на карте. */
  it('throws a readable error when the service is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(searchAddress('Ала-Тоо', BISHKEK)).rejects.toThrow(/отметьте точку на карте/);
  });
});
