import L from 'leaflet';
import { useEffect, useMemo } from 'react';
import { MapContainer, Marker, Polyline, Rectangle, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useRoadRoute } from '../api/roads';
import type { City, Point } from '../api/types';

export type MarkerKind = 'a' | 'b' | 'car' | 'me' | 'ghost';

export interface MapMarker {
  id: string;
  point: Point;
  kind: MarkerKind;
  /** Подпись рядом с маркером (имя водителя и т. п.). */
  label?: string;
}

interface Props {
  city: City | null;
  markers: MapMarker[];
  /** Маршрут А → Б: рисуется по дорогам (OSRM), пока не загрузился или без сети — пунктиром по прямой. */
  route?: [Point, Point] | null;
  onClick?: (p: Point) => void;
  /** Показать точку крупно (например, местоположение пользователя). */
  focus?: Point | null;
}

/**
 * Маркеры — HTML (divIcon) со стилями из styles.css: не нужны PNG-иконки Leaflet,
 * которые ломаются при сборке Vite. Подложка — OpenStreetMap, приглушённая CSS-фильтром (.tiles-soft).
 */
const CAR_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M6 17v2M18 17v2M3 13l2-6a2 2 0 0 1 2-1.5h10A2 2 0 0 1 19 7l2 6v4H3z"/></svg>';

const ICONS: Record<MarkerKind, L.DivIcon> = {
  a: L.divIcon({ className: '', html: '<div class="pin pin-a"><div class="pin-body"></div><div class="pin-label">А</div></div>', iconSize: [34, 44], iconAnchor: [17, 44] }),
  b: L.divIcon({ className: '', html: '<div class="pin pin-b"><div class="pin-body"></div><div class="pin-label">Б</div></div>', iconSize: [34, 44], iconAnchor: [17, 44] }),
  car: L.divIcon({ className: '', html: `<div class="car-marker">${CAR_SVG}</div>`, iconSize: [38, 38], iconAnchor: [19, 19] }),
  me: L.divIcon({ className: '', html: `<div class="car-marker me">${CAR_SVG}</div>`, iconSize: [38, 38], iconAnchor: [19, 19] }),
  ghost: L.divIcon({ className: '', html: '<div class="ghost-marker"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
};

export function MapView({ city, markers, route, onClick, focus }: Props) {
  return (
    <div className="map" data-testid="map">
      <MapContainer center={[42.8765, 74.6037]} zoom={13} zoomControl={false} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          className="tiles-soft"
          maxZoom={19}
        />
        <ZoomRight />
        <FitCity city={city} />
        <FitRoute route={route ?? null} />
        <Focus point={focus ?? null} />
        {onClick && <ClickHandler onClick={onClick} />}
        {city && (
          <Rectangle
            bounds={[
              [city.serviceArea.minLat, city.serviceArea.minLon],
              [city.serviceArea.maxLat, city.serviceArea.maxLon],
            ]}
            pathOptions={{ className: 'city-bounds', color: '#55557a', weight: 1.5, fill: false, dashArray: '6 6', interactive: false }}
          />
        )}
        {route && <RouteLine route={route} />}
        {markers.map((m) => (
          <Marker key={m.id} position={[m.point.lat, m.point.lon]} icon={ICONS[m.kind]} interactive={!!m.label}
            zIndexOffset={m.kind === 'car' || m.kind === 'me' ? 500 : 0}>
            {m.label && (
              <Tooltip permanent direction="top" offset={m.kind === 'a' || m.kind === 'b' ? [0, -44] : [0, -20]} className="map-label">
                {m.label}
              </Tooltip>
            )}
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}

/** Маршрут: светлая обводка + тёмная линия, читается на любой подложке. Без линии по дорогам — пунктир по прямой. */
function RouteLine({ route }: { route: [Point, Point] }) {
  const road = useRoadRoute(route);
  const straight = useMemo(() => route.map((p) => [p.lat, p.lon] as [number, number]), [route]);
  if (!road) {
    return <Polyline positions={straight} pathOptions={{ className: 'route-straight', color: '#23215b', weight: 3, opacity: 0.6, dashArray: '6 8', interactive: false }} />;
  }
  return (
    <>
      <Polyline positions={road.path} pathOptions={{ className: 'route-casing', color: '#fff', weight: 9, opacity: 0.9, interactive: false }} />
      <Polyline positions={road.path} pathOptions={{ className: 'route-line', color: '#23215b', weight: 5, interactive: false }} />
    </>
  );
}

/** Кнопки масштаба справа: слева панель заказа. */
function ZoomRight() {
  const map = useMap();
  useEffect(() => {
    const z = L.control.zoom({ position: 'topright', zoomInTitle: 'Приблизить', zoomOutTitle: 'Отдалить' });
    z.addTo(map);
    return () => {
      z.remove();
    };
  }, [map]);
  return null;
}

/** Отступ слева под плавающую панель (на широком экране), чтобы точки не прятались под ней. */
function fitPadding(map: L.Map): L.FitBoundsOptions {
  const el = map.getContainer();
  if (el.clientWidth > 860) return { paddingTopLeft: [480, 110], paddingBottomRight: [70, 70] };
  // телефон: нижний лист закрывает ~55% карты, сверху — круглые кнопки; карта водителя (250 px) ничем не закрыта
  return el.clientHeight > 400
    ? { paddingTopLeft: [32, 90], paddingBottomRight: [32, Math.round(el.clientHeight * 0.55)] }
    : { padding: [24, 24] };
}

function FitCity({ city }: { city: City | null }) {
  const map = useMap();
  useEffect(() => {
    if (city) {
      const a = city.serviceArea;
      map.fitBounds([[a.minLat, a.minLon], [a.maxLat, a.maxLon]], fitPadding(map));
    }
  }, [city, map]);
  return null;
}

/**
 * Маршрут выбран — приблизить карту к нему. Срабатывает только при смене точек,
 * а не на каждом обновлении статуса заказа: пользователь может двигать карту сам.
 */
function FitRoute({ route }: { route: [Point, Point] | null }) {
  const map = useMap();
  const key = route ? `${route[0].lat},${route[0].lon},${route[1].lat},${route[1].lon}` : '';
  useEffect(() => {
    if (route) {
      map.fitBounds([[route[0].lat, route[0].lon], [route[1].lat, route[1].lon]], { ...fitPadding(map), maxZoom: 15 });
    }
  }, [key, map]);   // зависим от координат, а не от нового массива на каждый рендер
  return null;
}

function Focus({ point }: { point: Point | null }) {
  const map = useMap();
  const key = point ? `${point.lat},${point.lon}` : '';
  useEffect(() => {
    if (point) map.setView([point.lat, point.lon], 16);
  }, [key, map]);   // только при смене координат
  return null;
}

function ClickHandler({ onClick }: { onClick: (p: Point) => void }) {
  useMapEvents({
    click(e) {
      onClick({ lat: round(e.latlng.lat), lon: round(e.latlng.lng) });
    },
  });
  return null;
}

function round(x: number): number {
  return Math.round(x * 1e5) / 1e5;
}
