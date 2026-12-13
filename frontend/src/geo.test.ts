import { afterEach, describe, expect, it, vi } from 'vitest';
import { cityAt, currentPosition } from './geo';

const BISHKEK = { code: 'BISHKEK', name: 'Бишкек', currency: 'KGS', serviceArea: { minLat: 42.78, maxLat: 42.95, minLon: 74.45, maxLon: 74.75 } };
const MOSCOW = { code: 'MOSCOW', name: 'Москва', currency: 'RUB', serviceArea: { minLat: 55.5, maxLat: 56, minLon: 37.3, maxLon: 37.9 } };

afterEach(() => vi.unstubAllGlobals());

function stubGeo(impl: (ok: PositionCallback, fail: PositionErrorCallback) => void) {
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: impl } });
}

describe('geolocation', () => {
  it('finds the city whose service area contains the point', () => {
    expect(cityAt([BISHKEK, MOSCOW], { lat: 55.75, lon: 37.61 })?.code).toBe('MOSCOW');
    expect(cityAt([BISHKEK, MOSCOW], { lat: 43.24, lon: 76.89 })).toBeNull();   // Алматы — вне зоны
  });

  it('returns rounded coordinates', async () => {
    stubGeo((ok) => ok({ coords: { latitude: 42.876543, longitude: 74.603789 } } as GeolocationPosition));
    expect(await currentPosition()).toEqual({ lat: 42.87654, lon: 74.60379 });
  });

  /** Риск: пользователь запретил доступ, а интерфейс молчит или показывает код ошибки. */
  it('explains a denied permission', async () => {
    stubGeo((_ok, fail) => fail({ code: 1 } as GeolocationPositionError));
    await expect(currentPosition()).rejects.toThrow(/запрещён/);
  });
});
