import type { City, Point } from './types';

/**
 * Поиск адреса по тексту — адрес → координаты точки А или Б.
 *
 * Источник — публичный Nominatim на данных OpenStreetMap (как и OSRM в roads.ts, без нашего backend).
 * Ему уходит только введённый текст и рамка города. Правила сервиса: не чаще запроса в секунду
 * и без автодополнения на каждую букву — поэтому ищем только по Enter / кнопке «Найти».
 * Сервер бывает недоступен: тогда бросаем понятную ошибку, а точку можно отметить на карте.
 */
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const TIMEOUT_MS = 8000;
export const MAX_RESULTS = 5;
export const MAX_QUERY_LENGTH = 200;

export interface Place {
  /** Коротко: «улица Киевская, 77» или название места. */
  name: string;
  /** Полный адрес — для подсказки в списке. */
  details: string;
  point: Point;
}

export async function searchAddress(query: string, city: City): Promise<Place[]> {
  const q = query.trim().slice(0, MAX_QUERY_LENGTH);
  if (q.length < 3) return [];
  const a = city.serviceArea;
  const params = new URLSearchParams({
    q,
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(MAX_RESULTS),
    'accept-language': 'ru',
    // только внутри зоны обслуживания города: «Киевская 77» не уедет в Киев
    viewbox: `${a.minLon},${a.maxLat},${a.maxLon},${a.minLat}`,
    bounded: '1',
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let body: unknown;
  try {
    const res = await fetch(`${NOMINATIM}?${params}`, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error();
    body = await res.json();
  } catch {
    throw new Error('Поиск адреса сейчас недоступен — отметьте точку на карте');
  } finally {
    clearTimeout(timer);
  }
  if (!Array.isArray(body)) return [];
  return body.flatMap((r): Place[] => {
    const lat = Number(r?.lat);
    const lon = Number(r?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    // на всякий случай повторяем проверку рамки: backend всё равно отклонит точку вне зоны
    if (lat < a.minLat || lat > a.maxLat || lon < a.minLon || lon > a.maxLon) return [];
    const details = String(r?.display_name ?? '');
    return [{ name: shortName(r, details), details, point: { lat: round(lat), lon: round(lon) } }];
  }).slice(0, MAX_RESULTS);
}

/** «Улица, дом» если есть, иначе название объекта, иначе первая часть полного адреса. */
function shortName(r: any, details: string): string {
  const ad = r?.address ?? {};
  const street = ad.road ?? ad.pedestrian ?? ad.footway;
  if (r?.name && typeof r.name === 'string' && r.name.trim()) {
    return street && r.name !== street ? r.name : [street ?? r.name, ad.house_number].filter(Boolean).join(', ');
  }
  if (street) return [street, ad.house_number].filter(Boolean).join(', ');
  return details.split(',')[0]?.trim() || 'Адрес';
}

function round(x: number): number {
  return Math.round(x * 1e5) / 1e5;
}
