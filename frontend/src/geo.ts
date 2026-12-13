import { useEffect, useRef } from 'react';
import type { City, Point } from './api/types';

/**
 * Местоположение из браузера. Работает только в защищённом контексте (https или localhost)
 * и после разрешения пользователя. Координаты никуда не отправляются, кроме нашего backend при запросе цены.
 */
export function currentPosition(timeoutMs = 10000): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Браузер не умеет определять местоположение — отметьте точку на карте'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) }),
      (e) => reject(new Error(geoErrorText(e.code))),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}

/** Коды GeolocationPositionError: 1 — нет разрешения, 2 — нет данных, 3 — таймаут. */
export function geoErrorText(code: number): string {
  switch (code) {
    case 1:
      return 'Доступ к местоположению запрещён. Разрешите его в настройках браузера (значок слева от адреса) или отметьте точку на карте';
    case 3:
      return 'Местоположение не определилось за 10 секунд — попробуйте ещё раз или отметьте точку на карте';
    default:
      return 'Не удалось определить местоположение — отметьте точку на карте';
  }
}

/** Город, в зону обслуживания которого попадает точка; null — вне всех зон. */
export function cityAt(cities: City[], p: Point): City | null {
  return (
    cities.find((c) => {
      const a = c.serviceArea;
      return p.lat >= a.minLat && p.lat <= a.maxLat && p.lon >= a.minLon && p.lon <= a.maxLon;
    }) ?? null
  );
}

function round(x: number): number {
  return Math.round(x * 1e5) / 1e5;
}

/** Не чаще одного раза в столько мс отправляем координаты на сервер. */
export const TRACK_INTERVAL_MS = 10000;

/**
 * Следит за GPS, пока enabled, и отдаёт новую точку не чаще раза в TRACK_INTERVAL_MS.
 * Ошибки GPS (нет разрешения, нет сигнала) — в onError; слежение не останавливается.
 */
export function useGpsTracking(enabled: boolean, onPosition: (p: Point) => void, onError: (message: string) => void) {
  const cb = useRef({ onPosition, onError });
  cb.current = { onPosition, onError };
  useEffect(() => {
    if (!enabled || !('geolocation' in navigator)) return;
    const geo = navigator.geolocation;   // отписываемся у того же объекта, у которого подписались
    let last = 0;
    const id = geo.watchPosition(
      (p) => {
        const now = Date.now();
        if (now - last < TRACK_INTERVAL_MS) return;
        last = now;
        cb.current.onPosition({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) });
      },
      (e) => cb.current.onError(geoErrorText(e.code)),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => geo.clearWatch(id);
  }, [enabled]);
}
