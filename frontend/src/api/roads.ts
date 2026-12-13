import { useEffect, useState } from 'react';
import type { Point } from './types';

/**
 * Линия маршрута по дорогам — только для карты. Цена считается backend'ом по модели со слайдов
 * (D = прямая × 1,3), этот маршрут на неё не влияет.
 *
 * Источник — публичный демо-сервер OSRM на данных OpenStreetMap. Ему уходят только координаты точек А и Б.
 * Сервер не для боевой нагрузки и бывает недоступен: тогда возвращаем null и карта рисует прямую.
 */
const OSRM = 'https://router.project-osrm.org/route/v1/driving';
const TIMEOUT_MS = 5000;

export interface RoadRoute {
  /** Точки линии [lat, lon] — порядок, который ждёт Leaflet. */
  path: [number, number][];
  km: number;
  minutes: number;
}

/** Один запрос на пару точек за сессию: опрос статуса заказа каждые 2 с не должен дёргать сервер. */
const cache = new Map<string, Promise<RoadRoute | null>>();

const key = (a: Point, b: Point) => `${a.lat},${a.lon};${b.lat},${b.lon}`;

export function fetchRoadRoute(a: Point, b: Point): Promise<RoadRoute | null> {
  const k = key(a, b);
  let p = cache.get(k);
  if (!p) {
    p = load(a, b);
    cache.set(k, p);
    // неудачу не запоминаем: следующий выбор тех же точек попробует снова
    p.then((r) => {
      if (!r) cache.delete(k);
    });
  }
  return p;
}

async function load(a: Point, b: Point): Promise<RoadRoute | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${OSRM}/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const body = await res.json();
    const r = body?.routes?.[0];
    const coords: unknown = r?.geometry?.coordinates;
    if (body?.code !== 'Ok' || !Array.isArray(coords) || coords.length < 2) return null;
    return {
      path: (coords as [number, number][]).map(([lon, lat]) => [lat, lon]),
      km: r.distance / 1000,
      minutes: r.duration / 60,
    };
  } catch {
    return null;   // нет сети, таймаут, ответ не JSON
  } finally {
    clearTimeout(timer);
  }
}

/** Маршрут по дорогам для пары точек; null — пока грузится или сервис недоступен. */
export function useRoadRoute(route: [Point, Point] | null | undefined): RoadRoute | null {
  const [road, setRoad] = useState<RoadRoute | null>(null);
  const k = route ? key(route[0], route[1]) : '';
  useEffect(() => {
    setRoad(null);
    if (!route) return;
    let alive = true;
    fetchRoadRoute(route[0], route[1]).then((r) => {
      if (alive) setRoad(r);
    });
    return () => {
      alive = false;   // точки сменились раньше ответа — старый маршрут не рисуем
    };
  }, [k]);   // зависим от координат, а не от нового массива на каждый рендер
  return road;
}
