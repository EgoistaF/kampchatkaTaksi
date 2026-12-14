import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, api, errorText, type DriverAction } from '../api/client';
import type { City, DriverProfile, Earnings, Order, Point, Settlement } from '../api/types';
import { IconAlert, IconInfo, IconPhone, IconSignal } from '../components/icons';
import { useContact } from '../components/useContact';
import { Chat } from '../components/Chat';
import { WaitingTimer } from '../components/WaitingTimer';
import { ParcelCard } from '../components/ParcelCard';
import { demoDriverPhone } from '../demo';
import { currentPosition, useGpsTracking } from '../geo';
import { MapView, type MapMarker } from '../components/MapView';
import { AccountMenu, type Account } from '../components/AccountMenu';
import { Brand } from '../components/Brand';
import { useIsPhone } from '../components/useIsPhone';
import { SettlementView } from '../components/SettlementView';
import { StepBars } from '../components/StepBars';
import { usePolling } from '../components/usePolling';
import { DriverProfile as ProfileView } from './DriverProfile';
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

const CUR: Record<string, string> = { KGS: 'сом', RUB: '₽' };

const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');

export function DriverPage({ token, account }: { token: string; account?: Account }) {
  const isPhone = useIsPhone();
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
  const [profileOpen, setProfileOpen] = useState(false);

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
      if (e instanceof ApiError && e.status === 401) return;   // выход (или устаревший токен после смены пароля) решает App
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

  // пришёл заказ — профиль закрывается сам: на ответ по предложению 60 с
  useEffect(() => { if (order) setProfileOpen(false); }, [order]);
  const showProfile = profileOpen && !order;
  /** Пункт «Профиль» в меню — только без заказа. */
  const menuAccount = account && { ...account, onProfile: order ? undefined : () => setProfileOpen(true) };

  return (
    <div className="map-screen driver-screen">
      <MapView city={city} markers={markers} route={order ? [order.from, order.to] : null} focus={geoFocus} />

      {isPhone && (
        <div className="map-top">
          {menuAccount ? <AccountMenu account={menuAccount} /> : <span />}
          {order && (
            <span className="row" style={{ gap: 6 }}>
              <span className="map-pill map-pill-brand"><span className="dot" /> На заказе</span>
              <span className="map-pill">{tariffLabel(order.tariff)} · {money(order.total ?? order.price, order.currency)}</span>
            </span>
          )}
        </div>
      )}

      <aside className="panel" aria-label="Панель водителя">
        {!isPhone && (
          <div className="panel-head">
            <Brand stacked />
            <span className="spacer" />
            {menuAccount && <AccountMenu account={menuAccount} className="icon-btn" />}
          </div>
        )}
        {showProfile && (
          <div className="panel-scroll">
            <ProfileView token={token} me={me} cityName={city?.name ?? null} login={account?.login ?? ''} isDemo={isDemo}
              onBack={() => setProfileOpen(false)} onToken={account?.onToken} />
          </div>
        )}
        {/* основной экран не размонтируется: состояние (PIN, чек) сохраняется, пока открыт профиль */}
        <div className="panel-scroll" hidden={showProfile}>
          {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

          {!order && <div className="row" style={{ gap: 12 }}>
            <div className="avatar">{me ? initials(me.name) : '…'}</div>
            <div className="grow stack">
              <b style={{ fontSize: 16 }}>{me?.name ?? 'Водитель'}</b>
              <span className="small muted">{city?.name ?? me?.city ?? ''} · тариф {tariffLabel(me?.tariff)}</span>
            </div>
          </div>}

          {!order && <div className="line-card">
            <div className="stack grow">
              <b>{me ? (me.status === 'FREE' ? 'На линии · свободен' : DRIVER_STATUS_RU[me.status]) : 'Загрузка…'}</b>
              <span className="xs">
                {me?.status === 'BUSY' ? 'Уйти с линии можно после поездки'
                  : online ? (tracking ? 'GPS включён, координаты раз в 10 с' : 'Демо: машина стоит в точке из сценария, GPS выключен')
                  : 'Выход на линию — по GPS, с того места, где вы сейчас'}
              </span>
            </div>
            <button className="switch switch-lime" role="switch" aria-checked={online} aria-label="На линии"
              onClick={toggleLine} disabled={busy || !me || me.status === 'BUSY'} />
          </div>}

          {isDemo && me?.status === 'OFFLINE' && here && (
            <button className="btn btn-block" onClick={demoOnline} disabled={busy}>
              Демо: выйти на линию с исходного места
            </button>
          )}

          {order && order.status === 'DRIVER_ASSIGNED' && <Offer order={order} here={here} now={now} />}

          {order && order.status !== 'DRIVER_ASSIGNED' && (
            <section className="stack gap-12" aria-label="Текущий заказ">
              <div className="row between">
                <span className="eyebrow">{order.status === 'DRIVER_ARRIVED' ? 'Вы на месте' : 'Текущий заказ'}</span>
                <b className="tabular">{money(order.total ?? order.price, order.currency)}</b>
              </div>
              <h2 className="ride-title">{(order.delivery ? COURIER_STATUS_TEXT : DRIVER_STATUS_TEXT)[order.status]}</h2>
              <StepBars status={order.status} label={order.delivery ? COURIER_STATUS_TEXT : DRIVER_STATUS_TEXT} />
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
              <CallCustomer token={token} order={order} />
              <Chat token={token} orderId={order.id} side="DRIVER" canWrite delivery={!!order.delivery} />
            </section>
          )}

          {!order && online && !settlement && (
            <div className="empty">
              <span className="icon"><IconSignal size={30} /></span>
              <b style={{ color: 'var(--ink)' }}>Ждём заказ</b>
              <span className="small">Заказы распределяются автоматически каждые 5 секунд. Закажите поездку в другой вкладке как пассажир.</span>
            </div>
          )}
          {!order && !online && me && (
            <div className="alert alert-info"><IconInfo /> Включите «На линии» — браузер спросит доступ к местоположению.</div>
          )}

          {settlement && (
            <section className="card-white stack gap-12" aria-label="Куда ушли деньги">
              <div className="row between">
                <b className="card-title">Куда ушли деньги</b>
                <button className="btn btn-ghost btn-sm" onClick={() => setSettlement(null)}>Скрыть</button>
              </div>
              <div className="net-hero">
                <span className="net-hero-sum tabular">{num(settlement.driverNet)}</span>
                <span className="net-hero-of">{CUR[settlement.currency] ?? settlement.currency} вам из {num(settlement.amount, 0)}</span>
              </div>
              <SettlementView s={settlement} />
            </section>
          )}

          {!order && <section className="card-white stack gap-8" aria-label="Заработок за 7 дней">
            {earnings && earnings.totals.length > 0 ? (
              earnings.totals.map((t) => (
                <div key={t.currency} className="stack gap-4">
                  <div className="row between" style={{ alignItems: 'baseline' }}>
                    <b className="card-title">Заработок за 7 дней</b>
                    <span className="earn-sum tabular">{money(t.driverNet + (t.tips ?? 0), t.currency)}</span>
                  </div>
                  <span className="small muted">
                    на руки · {t.rides} поездок · выручка {money(t.revenue, t.currency)}
                    {(t.tips ?? 0) > 0 ? ` · чаевые ${money(t.tips!, t.currency)}` : ''}
                  </span>
                </div>
              ))
            ) : (
              <>
                <b className="card-title">Заработок за 7 дней</b>
                <p className="small muted">Завершённых поездок пока нет</p>
              </>
            )}
          </section>}
        </div>

        {plan && (
          <div className="panel-footer stack gap-8">
            {plan.main.action === 'start' && order?.pinRequired && (
              <label className="field">
                <span className="pin-title">PIN от пассажира</span>
                <span className="pin-entry">
                  <input className="pin-entry-input" aria-label="PIN посадки от пассажира" value={pin} inputMode="numeric" maxLength={4} autoComplete="off"
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
                  {[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? 'filled' : i === pin.length ? 'cur' : ''} aria-hidden="true">{pin[i] ?? ''}</span>)}
                </span>
                <span className="xs muted">Попросите назвать 4 цифры. После 5 ошибок поездка блокируется.</span>
              </label>
            )}
            <button className="btn btn-primary btn-xl btn-block" onClick={() => act(plan.main.action)} disabled={busy}>
              {(order?.delivery && DELIVERY_LABEL[plan.main.action]) || (order && CAR_LABEL[order.tariff]?.[plan.main.action]) || plan.main.label}
            </button>
            {plan.extra && (
              <button className={plan.extra.action === 'cancel' ? 'btn-text-danger driver-cancel' : 'btn btn-block'}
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
        <div className="fact" style={{ background: 'var(--surface)' }}>
          <div className="v tabular">{here ? `${num(distanceKm(here, order.from), 1)} км` : '—'}</div>
          <div className="k">до пассажира</div>
        </div>
        <div className="fact" style={{ background: 'var(--surface)' }}>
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

/** Звонок заказчику. Если едет другой человек, его номер — в карточке «Поедет» выше; здесь — тот, кто заказал. */
function CallCustomer({ token, order }: { token: string; order: Order }) {
  const contact = useContact(token, 'DRIVER', order.id, order.status);
  if (!contact?.phone) return null;
  const who = order.delivery ? 'отправителю' : order.rider ? 'заказчику' : 'пассажиру';
  return (
    <a className="btn btn-call" href={`tel:${contact.phone}`} aria-label={`Позвонить ${who}: ${contact.name}, ${contact.phone}`}>
      <IconPhone size={18} /> Позвонить {who} <span className="tabular">{contact.phone}</span>
    </a>
  );
}
