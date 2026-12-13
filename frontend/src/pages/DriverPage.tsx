import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText, type DriverAction } from '../api/client';
import type { City, DriverProfile, Earnings, Order, Point, Settlement } from '../api/types';
import { IconAlert, IconInfo, IconLocate, IconSignal } from '../components/icons';
import { Chat } from '../components/Chat';
import { WaitingTimer } from '../components/WaitingTimer';
import { ParcelCard } from '../components/ParcelCard';
import { demoDriverPhone } from '../demo';
import { currentPosition, useGpsTracking } from '../geo';
import { MapView, type MapMarker } from '../components/MapView';
import { SettlementView } from '../components/SettlementView';
import { StatusSteps } from '../components/StatusSteps';
import { usePolling } from '../components/usePolling';
import { HELP_LABEL, COURIER_STATUS_TEXT, DRIVER_STATUS_RU, DRIVER_STATUS_TEXT, distanceKm, money, num, secondsLeft, tariffLabel } from '../format';

type Step = { action: DriverAction; label: string };

/** Главное и второстепенное действие водителя в каждом статусе (совпадает с машиной состояний backend). */
const ACTIONS: Partial<Record<Order['status'], { main: Step; extra?: Step }>> = {
  DRIVER_ASSIGNED: { main: { action: 'accept', label: 'Принять заказ' }, extra: { action: 'decline', label: 'Отказаться' } },
  DRIVER_EN_ROUTE: { main: { action: 'arrive', label: 'Я на месте' }, extra: { action: 'cancel', label: 'Отменить заказ' } },
  DRIVER_ARRIVED: { main: { action: 'start', label: 'Начать поездку' }, extra: { action: 'cancel', label: 'Отменить заказ' } },
  IN_PROGRESS: { main: { action: 'complete', label: 'Завершить поездку' } },
};

/** Автоуслуги: те же действия, другие слова. */
const CAR_LABEL: Record<string, Partial<Record<DriverAction, string>>> = {
  SOBER: { arrive: 'Я у машины клиента', start: 'Сел за руль — едем', complete: 'Довёз — завершить' },
  ROADHELP: { arrive: 'Я на месте', start: 'Начать работу', complete: 'Готово — машина на ходу' },
  TOW: { arrive: 'Я на месте', start: 'Машина погружена — едем', complete: 'Машина доставлена' },
};

/** Для доставки — те же действия, другие слова. */
const DELIVERY_LABEL: Partial<Record<DriverAction, string>> = {
  accept: 'Принять доставку', start: 'Забрал посылку — в путь', complete: 'Доставлено',
};

/** Время на ответ водителя по предложению (backend: срок предложения 60 с). */
const OFFER_SECONDS = 60;

const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');

export function DriverPage({ token }: { token: string }) {
  const [me, setMe] = useState<DriverProfile | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  /** Приблизить карту к точке, полученной по GPS. */
  const [geoFocus, setGeoFocus] = useState<Point | null>(null);
  /**
   * Откуда берутся координаты: true — GPS этого устройства, false — демо-место из сценария, null — ещё не выбрано
   * (страница открыта, а водитель уже на линии: обычный водитель — GPS, демо-водитель остаётся на своей точке).
   */
  const [gpsMode, setGpsMode] = useState<boolean | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const loadEarnings = useCallback(async () => setEarnings(await api.earnings(token)), [token]);

  useEffect(() => {
    api.cities().then(setCities).catch((e) => setError(errorText(e)));
    loadEarnings().catch((e) => setError(errorText(e)));
  }, [loadEarnings]);

  // профиль и текущий заказ — каждые 2 с: диспетчер назначает заказ сам
  usePolling(async () => {
    try {
      const [profile, current] = await Promise.all([api.driverMe(token), api.currentOrder(token)]);
      setMe(profile);
      setOrder(current ?? null);
    } catch (e) {
      setError(errorText(e));
    }
  }, 2000);

  // таймер ответа на предложение
  usePolling(async () => setNow(Date.now()), 1000, order?.status === 'DRIVER_ASSIGNED');

  async function guard(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const here = useMemo(() => (me?.lat != null && me?.lon != null ? { lat: me.lat, lon: me.lon } : null), [me]);
  const isDemo = demoDriverPhone(me?.name) != null;
  const online = me != null && me.status !== 'OFFLINE';
  const tracking = online && (gpsMode ?? !isDemo);

  /** На линию — только с фактического места: координаты берутся из GPS, а не с карты. */
  const toggleLine = () =>
    guard(async () => {
      if (me?.status === 'OFFLINE') {
        const p = await currentPosition();
        setMe(await api.goOnline(token, p));
        setGpsMode(true);
        setGeoFocus(p);
      } else {
        setMe(await api.goOffline(token));
        setGpsMode(null);
      }
    });

  /** Только для демо-учёток: выйти на линию в точке из сценария защиты (ноутбук может быть не в городе). */
  const demoOnline = () =>
    guard(async () => {
      if (!here) throw new Error('У демо-водителя нет исходной точки');
      setMe(await api.goOnline(token, here));
      setGpsMode(false);
    });

  // пока на линии — координаты с GPS уходят на сервер раз в 10 с; пассажир видит, где машина
  useGpsTracking(
    tracking,
    (p) => {
      api.updateLocation(token, p).then(setMe).catch((e) => setError(errorText(e)));
    },
    setError,
  );

  const [pin, setPin] = useState('');
  const act = (action: DriverAction) =>
    guard(async () => {
      if (!order) return;
      const needsPin = action === 'start' && order.pinRequired;
      if (needsPin && !/^[0-9]{4}$/.test(pin)) throw new Error('Спросите у пассажира PIN — 4 цифры');
      const updated = await api.driverAction(token, order.id, action, needsPin ? pin : undefined);
      setPin('');
      if (action === 'complete') {
        setSettlement(await api.settlement(token, updated.id));
        await loadEarnings();
        setOrder(null);
      } else {
        setOrder(updated.status === 'SEARCHING' ? null : updated);   // отказ/отмена — заказ ушёл в поиск
      }
      setMe(await api.driverMe(token));
    });

  const city = cities.find((c) => c.code === me?.city) ?? null;

  const markers = useMemo(() => {
    const m: MapMarker[] = [];
    if (here) m.push({ id: 'me', point: here, kind: 'me', label: 'Вы' });
    if (order) {
      m.push({ id: 'A', point: order.from, kind: 'a' });
      m.push({ id: 'B', point: order.to, kind: 'b' });
    }
    return m;
  }, [here, order]);

  const plan = order ? ACTIONS[order.status] : undefined;

  return (
    <div className="map-screen">
      <MapView city={city} markers={markers} route={order ? [order.from, order.to] : null} focus={geoFocus} />

      <aside className="panel" aria-label="Панель водителя">
        <div className="panel-scroll">
          {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

          <div className="row" style={{ gap: 12 }}>
            <div className="avatar">{me ? initials(me.name) : '…'}</div>
            <div className="grow stack">
              <h2 style={{ fontSize: 18 }}>{me?.name ?? 'Водитель'}</h2>
              <span className="small muted">{city?.name ?? me?.city ?? ''} · тариф {tariffLabel(me?.tariff)}</span>
            </div>
          </div>

          <div className="status-switch">
            <div className="stack">
              <b>{me ? DRIVER_STATUS_RU[me.status] : 'Загрузка…'}</b>
              <span className="xs muted">
                {me?.status === 'BUSY' ? 'Уйти с линии можно после поездки' : online ? 'Заказы приходят автоматически' : 'Выход на линию — по GPS, с того места, где вы сейчас'}
              </span>
            </div>
            <button className="switch" role="switch" aria-checked={online} aria-label="На линии"
              onClick={toggleLine} disabled={busy || !me || me.status === 'BUSY'} />
          </div>

          {online && (
            <p className="xs muted row">
              <IconLocate size={14} />
              {tracking ? 'Местоположение: GPS этого устройства, обновляется каждые 10 секунд' : 'Демо-режим: машина стоит в точке из сценария, GPS выключен'}
            </p>
          )}

          {isDemo && me?.status === 'OFFLINE' && here && (
            <button className="btn btn-block" onClick={demoOnline} disabled={busy}>
              Демо: выйти на линию с исходного места
            </button>
          )}

          {order && order.status === 'DRIVER_ASSIGNED' && <Offer order={order} here={here} now={now} />}

          {order && order.status !== 'DRIVER_ASSIGNED' && (
            <section className="stack gap-12" aria-label="Текущий заказ">
              <div className="row between">
                <span className="eyebrow">Текущий заказ</span>
                <b className="tabular">{money(order.total ?? order.price, order.currency)}</b>
              </div>
              <h2 style={{ fontSize: 22 }}>{(order.delivery ? COURIER_STATUS_TEXT : DRIVER_STATUS_TEXT)[order.status]}</h2>
              {order.delivery && <ParcelCard delivery={order.delivery} forCourier />}
              {order.clientCar && (
                <div className="parcel-card" aria-label="Машина клиента">
                  <div className="grow stack gap-4">
                    <b>{order.tariff === 'SOBER' ? 'Поведёте машину клиента' : order.tariff === 'TOW' ? 'Эвакуация' : `Помощь: ${HELP_LABEL[order.clientCar.helpType ?? ''] ?? ''}`}</b>
                    <span className="small">{order.clientCar.model} · <span className="plate">{order.clientCar.plate}</span>
                      {order.clientCar.transmission ? ` · ${order.clientCar.transmission === 'AUTO' ? 'АКПП' : 'МКПП'}` : ''}</span>
                  </div>
                </div>
              )}
              {order.rider && (
                <div className="parcel-card" aria-label="Кто поедет">
                  <div className="grow stack gap-4">
                    <b>Поедет: {order.rider.name}</b>
                    <span className="small">Заказ для другого человека · <a href={`tel:${order.rider.phone}`}>{order.rider.phone}</a></span>
                  </div>
                </div>
              )}
              <WaitingTimer order={order} />
              {(order.waiting?.fee ?? 0) > 0 && (
                <p className="xs muted">В цене: платное ожидание +{money(order.waiting!.fee, order.currency)}</p>
              )}
              <Chat token={token} orderId={order.id} side="DRIVER" canWrite delivery={!!order.delivery} />
              <StatusSteps status={order.status} forDriver delivery={!!order.delivery} />
            </section>
          )}

          {!order && online && !settlement && (
            <div className="empty">
              <span className="icon"><IconSignal size={30} /></span>
              <b style={{ color: 'var(--ink)' }}>Ждём заказ</b>
              <span className="small">Диспетчер распределяет заказы каждые 5 секунд. Закажите поездку в другой вкладке как пассажир.</span>
            </div>
          )}
          {!order && !online && me && (
            <div className="alert alert-info"><IconInfo /> Включите «На линии» — браузер спросит доступ к местоположению.</div>
          )}

          {settlement && (
            <section className="card stack gap-12" style={{ padding: 18 }} aria-label="Куда ушли деньги">
              <div className="row between">
                <h3>Куда ушли деньги</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setSettlement(null)}>Скрыть</button>
              </div>
              <SettlementView s={settlement} />
            </section>
          )}

          <section>
            <div className="section-head"><h3>Заработок за 7 дней</h3></div>
            {earnings && earnings.totals.length > 0 ? (
              earnings.totals.map((t) => (
                <div key={t.currency} className="stats">
                  <div className="stat"><div className="v tabular">{t.rides}</div><div className="k">поездок</div></div>
                  <div className="stat"><div className="v tabular">{money(t.revenue, t.currency)}</div><div className="k">выручка</div></div>
                  <div className="stat"><div className="v tabular" style={{ color: 'var(--green)' }}>{money(t.driverNet + (t.tips ?? 0), t.currency)}</div>
                    <div className="k">на руки{(t.tips ?? 0) > 0 ? ` · чаевые ${money(t.tips!, t.currency)}` : ''}</div></div>
                </div>
              ))
            ) : (
              <p className="small muted">Завершённых поездок пока нет</p>
            )}
          </section>
        </div>

        {plan && (
          <div className="panel-footer stack gap-8">
            {plan.main.action === 'start' && order?.pinRequired && (
              <label className="field">
                <span className="field-label">PIN посадки — спросите у пассажира</span>
                <input className="input pin-input tabular" value={pin} inputMode="numeric" maxLength={4} autoComplete="off"
                  placeholder="• • • •" onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </label>
            )}
            <button className="btn btn-primary btn-lg btn-block" onClick={() => act(plan.main.action)} disabled={busy}>
              {(order?.delivery && DELIVERY_LABEL[plan.main.action]) || (order && CAR_LABEL[order.tariff]?.[plan.main.action]) || plan.main.label}
            </button>
            {plan.extra && (
              <button className={`btn btn-block ${plan.extra.action === 'cancel' ? 'btn-danger' : ''}`}
                onClick={() => plan.extra && act(plan.extra.action)} disabled={busy}>
                {(order?.delivery && DELIVERY_LABEL[plan.extra.action]) || plan.extra.label}
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

/** Новое предложение: цена, расстояния и время на ответ. */
function Offer({ order, here, now }: { order: Order; here: Point | null; now: number }) {
  const deadline = new Date(Date.parse(order.updatedAt) + OFFER_SECONDS * 1000).toISOString();
  const left = secondsLeft(deadline, now);
  return (
    <section className="offer stack gap-12" aria-label="Новый заказ">
      <div className="row between">
        <span className="badge badge-accent"><span className="dot dot-pulse" /> {order.delivery ? 'Новая доставка' : 'Новый заказ'}</span>
        <span className="small muted tabular">{left} с на ответ</span>
      </div>
      <div className="price-big tabular">{money(order.price, order.currency)}</div>
      <div className="facts-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="fact" style={{ background: '#fff' }}>
          <div className="v tabular">{here ? `${num(distanceKm(here, order.from), 1)} км` : '—'}</div>
          <div className="k">до пассажира</div>
        </div>
        <div className="fact" style={{ background: '#fff' }}>
          <div className="v tabular">{num(distanceKm(order.from, order.to), 1)} км</div>
          <div className="k">поездка по прямой</div>
        </div>
      </div>
      <div className="countdown" aria-hidden="true">
        <span style={{ width: `${(left / OFFER_SECONDS) * 100}%` }} />
      </div>
      {order.delivery && <ParcelCard delivery={order.delivery} />}
      {order.scheduledAt && (
        <div className="guarantee">Поездка на время: подача к <b className="tabular">{new Date(order.scheduledAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</b> — раньше приезжать не нужно, ожидание до этого времени не оплачивается</div>
      )}
    </section>
  );
}
