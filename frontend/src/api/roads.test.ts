import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRoadRoute } from './roads';

afterEach(() => vi.unstubAllGlobals());

const A = { lat: 42.8765, lon: 74.6037 };

const osrm = (coords: number[][]) =>
  new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 4200, duration: 600, geometry: { coordinates: coords } }] }), { status: 200 });

describe('road route', () => {
  /** Риск: OSRM отдаёт [lon, lat], Leaflet ждёт [lat, lon] — перепутанный порядок уводит линию в другую страну. */
  it('converts OSRM [lon, lat] to Leaflet [lat, lon]', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(osrm([[74.6037, 42.8765], [74.586, 42.8559]])));
    const r = await fetchRoadRoute(A, { lat: 42.8559, lon: 74.586 });
    expect(r?.path[0]).toEqual([42.8765, 74.6037]);
    expect(r?.km).toBeCloseTo(4.2);
    expect(r?.minutes).toBeCloseTo(10);
  });

  /** Риск: без интернета на защите карта падает вместо прямой линии. */
  it('returns null when the routing server is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await fetchRoadRoute(A, { lat: 42.85, lon: 74.58 })).toBeNull();
  });

  /** Риск: опрос статуса каждые 2 с превращается в запрос к чужому серверу каждые 2 с. */
  it('asks the server once per pair of points', async () => {
    const f = vi.fn().mockResolvedValue(osrm([[74.6, 42.87], [74.59, 42.86]]));
    vi.stubGlobal('fetch', f);
    const B = { lat: 42.86, lon: 74.59 };
    await fetchRoadRoute(A, B);
    await fetchRoadRoute(A, B);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
