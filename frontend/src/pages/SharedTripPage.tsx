import { useMemo, useState } from 'react';
import { ApiError, api } from '../api/client';
import type { City, SharedTrip } from '../api/types';
import { Brand } from '../components/Brand';
import { IconAlert } from '../components/icons';
import { MapView, type MapMarker } from '../components/MapView';
import { StatusSteps } from '../components/StatusSteps';
import { usePolling } from '../components/usePolling';
import { DELIVERY_HEADLINE, PASSENGER_HEADLINE, distanceKm, num } from '../format';

/**
 * Страница для близких: открывается по секретной ссылке без входа, обновляется каждые 5 с.
 * Показывает статус, водителя, машину и где он сейчас — ровно то, что отдаёт /api/v1/shared/{secret}.
 */
export function SharedTripPage({ secret }: { secret: string }) {
  const [trip, setTrip] = useState<SharedTrip | null>(null);
  const [city, setCity] = useState<City | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  usePolling(async () => {
    try {
      const t = await api.sharedTrip(secret);
      setTrip(t);
      setError(null);
      if (!city) setCity((await api.cities()).find((c) => c.code === t.city) ?? null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setGone(true);
      else setError('Нет связи — пробуем снова');
    }
  }, 5000, !gone);

  const markers = useMemo(() => {
    if (!trip) return [];
    const m: MapMarker[] = [{ id: 'A', point: trip.from, kind: 'a' }, { id: 'B', point: trip.to, kind: 'b' }];
    if (trip.driverLocation) m.push({ id: 'car', point: trip.driverLocation, kind: 'car', label: trip.driverName ?? 'Водитель' });
    return m;
  }, [trip]);

  const who = trip?.riderName ? `${trip.riderName} едет` : trip?.delivery ? 'Посылка едет' : 'Поездка';
  const head = trip ? (trip.delivery ? DELIVERY_HEADLINE : PASSENGER_HEADLINE)[trip.status] : null;
  const toA = trip?.driverLocation && trip.status === 'DRIVER_EN_ROUTE' ? distanceKm(trip.driverLocation, trip.from) : null;

  return (
    <div className="app">
      <header className="topbar"><Brand /><span className="badge badge-accent">Поездка по ссылке</span></header>
      <div className="map-screen">
        <MapView city={city} markers={markers} route={trip ? [trip.from, trip.to] : null} />
        <aside className="panel" aria-label="Поездка по ссылке">
          <div className="panel-scroll">
            {gone ? (
              <div className="alert alert-info"><IconAlert /> Ссылка больше не работает: поездку отозвали или она давно завершена.</div>
            ) : !trip ? (
              <p className="muted">Загружаем поездку…</p>
            ) : (
              <>
                {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}
                <span className="eyebrow">{who}</span>
                <h2>{head?.title}</h2>
                {trip.driverName && (
                  <div className="driver-card">
                    <div className="grow stack">
                      <b>{trip.driverName}</b>
                      {trip.car?.model && <span className="small muted">{trip.car.model}{trip.car.color ? `, ${trip.car.color}` : ''}</span>}
                      {trip.car?.plate && <span className="plate" aria-label={`Госномер ${trip.car.plate}`}>{trip.car.plate}</span>}
                    </div>
                  </div>
                )}
                {toA !== null && <p className="small">До точки посадки: <b className="tabular">{num(toA, 1)} км</b></p>}
                <StatusSteps status={trip.status} delivery={trip.delivery} />
                <p className="xs muted">Обновляется каждые 5 секунд. Телефоны и цена по ссылке не показываются.</p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
