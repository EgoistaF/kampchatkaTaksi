import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api/client';
import { useRoadRoute } from '../api/roads';
import { searchAddress, MAX_QUERY_LENGTH, type Place } from '../api/geocode';
import type { City, ClientCar, Delivery, Order, Point, Quote, Rider, Tariff, TariffCatalog } from '../api/types';
import { IconAlert, IconBox, IconCar, IconKey, IconUser, IconLocate, IconCheck, IconChevronDown, IconExternal, IconPin, IconSearch, IconX, IconClock, IconChat, IconHistory, IconCalendar, IconSliders, IconSwap, IconReceipt, IconShare, IconHeart, IconShield, IconBell, IconPhone } from '../components/icons';
import { useContact } from '../components/useContact';
import { MapView, type MapMarker } from '../components/MapView';
import { usePolling } from '../components/usePolling';
import { demoDriverPhone, driverScreenUrl } from '../demo';
import { cityAt, currentPosition } from '../geo';
import { Chat } from '../components/Chat';
import { ParcelCard } from '../components/ParcelCard';
import { FairReceipt } from '../components/FairReceipt';
import { PriceAlarm } from '../components/PriceAlarm';
import { WaitingTimer } from '../components/WaitingTimer';
import { askNotificationPermission, notifyPassenger } from '../notify';
import { AccountMenu, type Account } from '../components/AccountMenu';
import { PassengerProfile } from './PassengerProfile';
import { Brand } from '../components/Brand';
import { Plate } from '../components/Plate';
import { StepBars } from '../components/StepBars';
import { useIsPhone } from '../components/useIsPhone';
import { CAR_HEADLINE, CAR_SERVICES, CAR_TARIFFS, HELP_LABEL, type CarServiceKind, DELIVERY_HEADLINE, DELIVERY_TARIFF, tariffLabel, PASSENGER_HEADLINE, STATUS_TEXT, distanceKm, isActive, money, num, passengerCanCancel, secondsLeft } from '../format';


const coords = (p: Point) => `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;

const CURRENCY_SHORT: Record<string, string> = { KGS: 'сом', RUB: '₽' };

export function PassengerPage({ token, account }: { token: string; account?: Account }) {
  const isPhone = useIsPhone();
  /** Раскрытый чип под адресами: когда, кто едет, пожелания (макет v2 — компактный лист). */
  const [extra, setExtra] = useState<'when' | 'who' | 'options' | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  /** «На карте»: лист сворачивается, чтобы точку можно было поставить пальцем. */
  const [collapsed, setCollapsed] = useState(false);
  const [cities, setCities] = useState<City[]>([]);
  const [cityCode, setCityCode] = useState('BISHKEK');
  const [catalog, setCatalog] = useState<TariffCatalog | null>(null);
  const [tariff, setTariff] = useState('ECONOM');
  /** Такси или доставка: доставка — тариф DELIVERY и данные посылки вместо выбора тарифа. */
  const [mode, setMode] = useState<'taxi' | 'delivery' | 'auto'>('taxi');
  /** Автопомощь: вид услуги и машина клиента. */
  const [service, setService] = useState<CarServiceKind>('SOBER');
  const [clientCar, setClientCar] = useState<{ model: string; plate: string; transmission: 'AUTO' | 'MANUAL' }>({ model: '', plate: '', transmission: 'AUTO' });
  const [parcel, setParcel] = useState<Delivery>({ item: '', recipientName: '', recipientPhone: '', comment: '' });
  /** Заказ для другого человека (null — еду сам) и PIN посадки. */
  const [rider, setRider] = useState<Rider | null>(null);
  const [withPin, setWithPin] = useState(false);
  /** Поездка на время: null — сейчас; иначе значение поля datetime-local (местное время). */
  const [when, setWhen] = useState<string | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [from, setFrom] = useState<Point | null>(null);
  const [to, setTo] = useState<Point | null>(null);
  /** Названия точек, если выбран готовый маршрут (иначе показываем координаты). */
  const [names, setNames] = useState<{ from?: string; to?: string }>({});
  /** Какую точку поставит следующий клик по карте. */
  const [picking, setPicking] = useState<'A' | 'B'>('A');
  /** Куда приблизить карту: точка из геолокации. */
  const [focus, setFocus] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  /** Ключ идемпотентности привязан к предложению цены: двойной клик и повтор после сбоя сети не создадут второй заказ. */
  const [orderKey, setOrderKey] = useState<string | null>(null);
  /** Для какого маршрута/тарифа/пожеланий посчитана текущая цена (см. quoteKey). */
  const [quotedKey, setQuotedKey] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  /** Телефон: открыт ли лист с подробностями цены. Цена есть и без него — на карточке тарифа и кнопке. */
  const [priceOpen, setPriceOpen] = useState(false);
  const quoteSeq = useRef(0);
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const city = cities.find((c) => c.code === cityCode) ?? null;

  useEffect(() => {
    api.cities().then(setCities).catch((e) => setError(errorText(e)));
  }, []);

  useEffect(() => {
    setCatalog(null);
    api
      .tariffs(cityCode)
      .then((c) => {
        setCatalog(c);
        const taxi = c.tariffs.filter((x) => x.code !== DELIVERY_TARIFF);
        setTariff((t) => (taxi.some((x) => x.code === t) ? t : taxi[0]?.code ?? ''));
        setOptions([]);
      })
      .catch((e) => setError(errorText(e)));
  }, [cityCode]);

  const loadHistory = useCallback(async () => {
    const page = await api.orders(token, 0, 10);
    setHistory(page.items);
    // после перезагрузки страницы продолжаем следить за активным заказом
    setOrder((current) => current ?? page.items.find((o) => isActive(o.status)) ?? null);
  }, [token]);

  useEffect(() => {
    loadHistory().catch((e) => setError(errorText(e)));
  }, [loadHistory]);

  // статус активного заказа обновляется каждые 2 с
  const orderActive = order !== null && isActive(order.status);
  /** Статус на прошлом опросе: уведомляем один раз — в момент перехода в «водитель на месте». */
  const prevStatus = useRef<Order['status'] | null>(null);
  usePolling(
    async () => {
      if (!order) return;
      try {
        const fresh = await api.order(token, order.id);
        if (fresh.status === 'DRIVER_ARRIVED' && prevStatus.current !== null && prevStatus.current !== 'DRIVER_ARRIVED') {
          notifyPassenger(fresh.delivery ? 'Курьер приехал' : 'Машина приехала', `${fresh.driver?.name ?? 'Водитель'} ждёт вас в точке А`);
        }
        prevStatus.current = fresh.status;
        setOrder(fresh);
        // та же запись в истории — без лишнего запроса списка
        setHistory((h) => h.map((o) => (o.id === fresh.id ? fresh : o)));
        if (!isActive(fresh.status)) {
          await loadHistory();
        }
      } catch (e) {
        setError(errorText(e));
      }
    },
    2000,
    orderActive,
  );

  // таймер срока действия цены
  usePolling(async () => setNow(Date.now()), 1000, quote !== null);

  function clearQuote() {
    setQuote(null);
    setOrderKey(null);
    setQuotedKey(null);
    setPriceOpen(false);
  }

  function resetRoute() {
    setFrom(null);
    setTo(null);
    setNames({});
    setPicking('A');
    clearQuote();
  }

  /** Ставит активную точку (А или Б) — кликом по карте или найденным адресом. */
  function placePoint(p: Point, name?: string) {
    if (orderActive) return;
    clearQuote();
    if (pointMode) {   // помощь на дороге — одна точка: где стоит машина
      setFrom(p);
      setNames((n) => ({ ...n, from: name }));
      return;
    }
    if (picking === 'A') {
      setFrom(p);
      setNames((n) => ({ ...n, from: name }));
      setPicking('B');
    } else {
      setTo(p);
      setNames((n) => ({ ...n, to: name }));
    }
  }

  function onMapClick(p: Point) {
    placePoint(p);
    setCollapsed(false);
  }

  /** ⇅ — поменять точки А и Б местами. */
  function swapPoints() {
    if (!from || !to) return;
    setFrom(to);
    setTo(from);
    setNames((n) => ({ from: n.to, to: n.from }));
    clearQuote();
  }

  function onPlace(place: Place) {
    placePoint(place.point, place.name);
    setFocus(place.point);
  }

  /** «Я здесь»: точка А — текущее местоположение; город переключается сам. */
  async function locateMe() {
    if (locating) return;
    setLocating(true);
    setError(null);
    try {
      const p = await currentPosition();
      const c = cityAt(cities, p);
      if (!c) {
        throw new Error(`Вы вне зоны обслуживания: такси работает в городах ${cities.map((x) => x.name).join(' и ')}. Отметьте точку на карте`);
      }
      if (c.code !== cityCode) {
        setCityCode(c.code);
        setTo(null);
        setNames({});
      }
      clearQuote();
      setFrom(p);
      setNames((n) => ({ ...n, from: 'Моё местоположение' }));
      setPicking('B');
      setFocus(p);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLocating(false);
    }
  }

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

  const isDelivery = mode === 'delivery';
  const isAuto = mode === 'auto';
  const autoTariff = CAR_SERVICES.find((s) => s.kind === service)!.tariff;
  const pointMode = isAuto && (catalog?.tariffs.find((t) => t.code === autoTariff)?.pointService ?? false);
  const hasAuto = catalog?.tariffs.some((t) => CAR_TARIFFS.has(t.code)) ?? false;
  const carOk = clientCar.model.trim() !== '' && /^[\p{L}0-9 -]{2,16}$/u.test(clientCar.plate.trim());
  const hasDelivery = catalog?.tariffs.some((t) => t.code === DELIVERY_TARIFF) ?? false;
 const riderOk = !rider || (rider.name.trim() !== '' && PHONE.test(rider.phone.trim()));
  const parcelOk = parcel.item.trim() !== '' && parcel.recipientName.trim() !== '' && PHONE.test(parcel.recipientPhone.trim());
  const switchMode = (m: 'taxi' | 'delivery' | 'auto') => { setMode(m); clearQuote(); };


  const placeOrder = () =>
    guard(async () => {
      if (!quote || !orderKey || !detailsOk) return;
      askNotificationPermission();   // по клику «Заказать» — браузеры разрешают спрашивать только после жеста
      const car: ClientCar | undefined = isAuto ? {
        model: clientCar.model.trim(), plate: clientCar.plate.trim(),
        transmission: service === 'SOBER' ? clientCar.transmission : null,
        helpType: autoTariff === 'ROADHELP' ? (service as 'JUMP_START' | 'FUEL' | 'TIRE') : null,
      } : undefined;
      const o = await api.createOrder(token, quote.id, orderKey, isDelivery ? cleanParcel(parcel) : undefined,
        isDelivery ? {} : isAuto ? { car } : { rider: rider ? { name: rider.name.trim(), phone: rider.phone.trim() } : undefined,
          boardingPin: withPin || !!rider, scheduledAt: when ? new Date(when).toISOString() : undefined });
      prevStatus.current = o.status;
      setOrder(o);
      clearQuote();
      await loadHistory();
    });

  const cancel = () =>
    guard(async () => {
      if (!order) return;
      setOrder(await api.cancelOrder(token, order.id));
      await loadHistory();
    });

  function newOrder() {
    setOrder(null);
    resetRoute();
    setShowHistory(false);
  }

  const markers = useMemo(() => {
    const m: MapMarker[] = [];
    const a = order && orderActive ? order.from : from;
    const b = order && orderActive ? order.to : to;
    if (a) m.push({ id: 'A', point: a, kind: 'a' });
    if (b) m.push({ id: 'B', point: b, kind: 'b' });
    const d = orderActive ? order?.driver?.location : null;
    if (d) m.push({ id: 'driver', point: d, kind: 'car', label: order?.driver?.name });
    return m;
  }, [order, orderActive, from, to]);

  const routeLine: [Point, Point] | null =
    order && orderActive ? [order.from, order.to] : from && to ? [from, to] : null;

  const quoteSeconds = quote ? secondsLeft(quote.expiresAt, now) : 0;
  const view: 'ride' | 'done' | 'history' | 'profile' | 'price' | 'order' =
    order && orderActive ? 'ride' : order ? 'done' : showHistory ? 'history' : showProfile ? 'profile' : quote && isPhone && priceOpen ? 'price' : 'order';
  /** «Профиль» в меню — только вне поездки: активная поездка и чек важнее. */
  const menuAccount = account && {
    ...account,
    onProfile: view === 'ride' || view === 'done' ? undefined : () => { setShowHistory(false); clearQuote(); setShowProfile(true); },
  };
  const hint = view !== 'order' ? null : !from || picking === 'A' ? 'Нажмите на карту — откуда поедем (точка А)' : !to && !pointMode ? 'Теперь — куда едем (точка Б)' : null;
  const taxiMode = !isDelivery && !isAuto;
  const curTariff = catalog?.tariffs.find((t) => t.code === (isAuto ? autoTariff : isDelivery ? DELIVERY_TARIFF : tariff)) ?? null;
  const road = useRoadRoute(!isPhone && from && to ? [from, to] : null);
  /** Данные, без которых нельзя заказать, но которые не влияют на цену. */
  const detailsOk = isAuto ? carOk : isDelivery ? parcelOk : riderOk && whenOk(when);
  const detailsHint = isAuto ? 'Укажите модель и госномер машины' : isDelivery ? 'Заполните посылку и получателя'
    : !riderOk ? 'Укажите имя и телефон того, кто поедет' : 'Проверьте время подачи';

  // ---- цена сразу: запрашивается сама, как только известны А и Б, и пересчитывается при смене тарифа и пожеланий
  const routeReady = !!from && (!!to || pointMode);
  const quoteTariff = isAuto ? autoTariff : isDelivery ? DELIVERY_TARIFF : tariff;
  const quoteTo = pointMode ? null : to;
  const quoteOptions = useMemo(() => (taxiMode ? [...options].sort() : []), [taxiMode, options]);
  /** Всё, от чего зависит цена. Пока открыты история или профиль или идёт заказ — цену не запрашиваем. */
  const quoteKey = routeReady && catalog && !order && !showHistory && !showProfile
    ? JSON.stringify([cityCode, from, quoteTo, quoteTariff, quoteOptions]) : null;

  async function requestQuote() {
    if (!from || !quoteKey) return;
    const my = ++quoteSeq.current;
    const key = quoteKey;
    setQuoting(true);
    setError(null);
    try {
      const q = await api.quote(from, quoteTo, quoteTariff, quoteOptions);
      if (my !== quoteSeq.current) return;   // пока ждали ответ, сменили тариф или точку — ответ устарел
      setQuote(q);
      setQuotedKey(key);
      setOrderKey(crypto.randomUUID());
    } catch (e) {
      if (my === quoteSeq.current) setError(errorText(e));
    } finally {
      if (my === quoteSeq.current) setQuoting(false);
    }
  }

  useEffect(() => {
    if (!quoteKey || quoteKey === quotedKey) return;
    setQuote(null);   // старая цена — для другого тарифа или маршрута, заказать по ней нельзя
    setOrderKey(null);
    setPriceOpen(false);
    setQuoting(true);
    // пауза: быстрое переключение тарифов даёт один запрос, а не запрос на каждое нажатие (лимит — 60 в минуту)
    const t = setTimeout(() => void requestQuote(), QUOTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      quoteSeq.current++;   // ответ уже отправленного запроса не применится
      setQuoting(false);
    };
    // requestQuote читает те же значения, что входят в quoteKey
  }, [quoteKey, quotedKey]);

  const citySelect = (
    <label className={isPhone ? 'city-pill fab-pill' : 'city-pill'}>
      <select aria-label="Город" value={cityCode} onChange={(e) => { setCityCode(e.target.value); resetRoute(); }}>
        {cities.map((c) => <option key={c.code} value={c.code}>{c.name}{isPhone ? ` · ${CURRENCY_SHORT[c.currency] ?? c.currency}` : ''}</option>)}
      </select>
      <IconChevronDown size={16} />
    </label>
  );
  const historyButton = (
    <button className={isPhone ? 'fab' : 'icon-btn'} aria-label="История заказов" onClick={() => { setShowProfile(false); setShowHistory(true); clearQuote(); }}>
      <IconHistory size={20} />
    </button>
  );

  const orderButton = quote && (
    <button className="btn btn-primary btn-xl btn-block" onClick={placeOrder} disabled={busy || quoteSeconds === 0 || !detailsOk}
      aria-label={quoteSeconds === 0 ? 'Цена устарела — запросите снова' : 'Заказать'}>
      {busy ? <><span className="spinner" /> Заказываем…</> : quoteSeconds === 0 ? 'Цена устарела — запросите снова' : <>Заказать · {money(quote.total, quote.currency)}</>}
    </button>
  );

  return (
    <div className={`map-screen view-${view}${collapsed ? ' sheet-collapsed' : ''}`}>
      <MapView city={city} markers={markers} route={routeLine} onClick={onMapClick} focus={focus} />

      {isPhone && (view === 'order' || view === 'price') && (
        <div className="map-top">
          {menuAccount ? <AccountMenu account={menuAccount} /> : <span />}
          {citySelect}
          {historyButton}
        </div>
      )}
      {isPhone && view === 'order' && !collapsed && (
        <button className="fab map-locate" aria-label="Определить, где я" onClick={() => void locateMe()} disabled={locating}>
          {locating ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <IconLocate size={20} />}
        </button>
      )}
      {hint && <div className="map-hint">{hint}</div>}
      {!isPhone && (view === 'order' || view === 'price') && from && to && (road || quote) && (
        <div className="map-chip">
          {road ? `${num(road.km, 1)} км · ~${num(road.minutes, 0)} мин · по дорогам` : `${num(quote!.distanceKm, 1)} км · ~${num(quote!.durationMin, 0)} мин`}
        </div>
      )}
      {!isPhone && view === 'order' && (
        <button className="fab fab-sq map-locate-desk" aria-label="Определить, где я" onClick={() => void locateMe()} disabled={locating}>
          {locating ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <IconLocate size={20} />}
        </button>
      )}
      {order && orderActive && order.status === 'DRIVER_ARRIVED' && <ArrivedBanner order={order} />}
      {view === 'price' && <div className="sheet-dim" onClick={() => setPriceOpen(false)} aria-hidden="true" />}

      <aside className={`panel panel-${view}`} aria-label="Заказ такси">
        {!isPhone && (
          <div className="panel-head">
            <Brand stacked />
            <span className="spacer" />
            {view !== 'ride' && citySelect}
            {historyButton}
            {menuAccount && <AccountMenu account={menuAccount} className="icon-btn" />}
          </div>
        )}

        {view === 'ride' && order ? (
          <ActiveRide token={token} order={order} busy={busy} error={error} onCancel={cancel} names={names} />
        ) : view === 'done' && order ? (
          <FinishedRide token={token} order={order} history={history} onNew={newOrder} onHistory={() => { newOrder(); setShowHistory(true); }} />
        ) : view === 'history' ? (
          <HistoryView items={history} onBack={() => setShowHistory(false)} />
        ) : view === 'profile' ? (
          <PassengerProfile token={token} onBack={() => setShowProfile(false)} onToken={account?.onToken} />
        ) : view === 'price' && quote ? (
          <>
            <div className="panel-scroll">
              <div className="price-head">
                <button className="icon-btn icon-btn-soft" aria-label="Назад к маршруту" onClick={() => setPriceOpen(false)}><IconX size={18} /></button>
                <div className="stack grow">
                  <b>{tariffLabel(quote.tariff)} · {num(quote.distanceKm, 1)} км · ~{num(quote.durationMin, 0)} мин</b>
                  <span className="small muted">{names.from ?? 'Точка А'}{to ? ` → ${names.to ?? 'Точка Б'}` : ''}</span>
                </div>
              </div>
              {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}
              <PriceBody quote={quote} seconds={quoteSeconds} tariff={curTariff} onRefresh={() => void requestQuote()} />
            </div>
            <div className="panel-footer">
              {orderButton}
              {!detailsOk && <p className="xs muted center" style={{ marginTop: 6 }}>{detailsHint}</p>}
              {quoteSeconds === 0 && <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => void requestQuote()} disabled={quoting}>Обновить цену</button>}
            </div>
          </>
        ) : collapsed ? (
          <div className="panel-scroll">
            <div className="row between">
              <b>{picking === 'A' || pointMode ? 'Нажмите на карту — точка А' : 'Нажмите на карту — точка Б'}</b>
              <button className="btn btn-sm" onClick={() => setCollapsed(false)}>Готово</button>
            </div>
          </div>
        ) : (
          <>
            <div className="panel-scroll">
              {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

              {(hasDelivery || hasAuto) && (
                <div className="seg mode-switch" role="tablist" aria-label="Что заказываем">
                  <button role="tab" aria-selected={!isDelivery && !isAuto} onClick={() => switchMode('taxi')}>Такси</button>
                  {hasDelivery && <button role="tab" aria-selected={isDelivery} onClick={() => switchMode('delivery')}>Доставка</button>}
                  {hasAuto && <button role="tab" aria-selected={isAuto} onClick={() => switchMode('auto')}>Автопомощь</button>}
                </div>
              )}

              {city && (
                <RouteBox key={`${cityCode}-${pointMode || picking === 'A' ? 'A' : 'B'}`} city={city}
                  active={pointMode || picking === 'A' ? 'A' : 'B'} pointMode={pointMode} onActivate={setPicking} onPick={onPlace}
                  onSwap={from && to && !pointMode ? swapPoints : undefined}
                  a={{ label: isAuto ? (service === 'TOW' ? 'Откуда забрать машину' : 'Где ваша машина') : isDelivery ? 'Откуда забрать' : 'Откуда',
                    value: from ? names.from ?? `Точка на карте · ${coords(from)}` : null, empty: 'нажмите на карту или введите адрес', coords: from ? coords(from) : undefined }}
                  b={{ label: isAuto ? 'Куда отвезти' : isDelivery ? 'Куда доставить' : 'Куда',
                    value: to ? names.to ?? `Точка на карте · ${coords(to)}` : null, empty: from ? 'нажмите на карту или введите адрес' : 'сначала выберите точку А', coords: to ? coords(to) : undefined }} />
              )}

              <div className="chips-scroll">
                {isPhone && <button className="chip" onClick={() => setCollapsed(true)}><IconPin size={16} /> На карте</button>}
                <button className="chip" onClick={() => void locateMe()} disabled={locating}>
                  {locating ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <IconLocate size={16} />}
                  {locating ? 'Определяем…' : 'Я здесь'}
                </button>
                {taxiMode && (
                  <>
                    <button className="chip" aria-expanded={extra === 'when'} onClick={() => setExtra(extra === 'when' ? null : 'when')}>
                      <IconCalendar size={16} /> {when ? clock(new Date(when).toISOString()) : 'Сейчас'}
                    </button>
                    <button className="chip" aria-expanded={extra === 'who'} onClick={() => setExtra(extra === 'who' ? null : 'who')}>
                      <IconUser size={16} /> {rider ? `Едет: ${rider.name.trim() || 'другой'}` : 'Еду я'}
                    </button>
                    {catalog && catalog.options.length > 0 && (
                      <button className="chip" aria-expanded={extra === 'options'} onClick={() => setExtra(extra === 'options' ? null : 'options')}>
                        <IconSliders size={16} /> Пожелания{options.length > 0 ? ` · ${options.length}` : ''}
                      </button>
                    )}
                  </>
                )}
                {(from || to) && <button className="chip" onClick={resetRoute}><IconX size={16} /> Сбросить</button>}
              </div>

              {taxiMode && extra === 'when' && <WhenPicker value={when} onChange={setWhen} />}
              {taxiMode && extra === 'who' && (
                <WhoRides rider={rider} withPin={withPin} onRider={(r) => { setRider(r); }} onPin={setWithPin} />
              )}
              {taxiMode && extra === 'options' && catalog && (
                <div className="chips-wrap" role="group" aria-label="Пожелания">
                  {catalog.options.map((o) => (
                    <button key={o.code} className="chip" aria-pressed={options.includes(o.code)}
                      onClick={() => {
                        setOptions((cur) => (cur.includes(o.code) ? cur.filter((x) => x !== o.code) : [...cur, o.code]));
                      }}>
                      {o.name} · +{money(o.price, o.currency)}
                    </button>
                  ))}
                </div>
              )}

              {isAuto ? (
                <CarServiceForm service={service} onService={setService}
                  car={clientCar} onCar={setClientCar} catalog={catalog} />
              ) : isDelivery ? (
                <ParcelForm value={parcel} onChange={setParcel} catalog={catalog} />
              ) : (
                <div className="tariffs tariffs-v2" role="group" aria-label="Тариф">
                  {[...(catalog?.tariffs ?? [])].filter((t) => t.code !== DELIVERY_TARIFF && !CAR_TARIFFS.has(t.code)).sort((x, y) => x.supplyPrice - y.supplyPrice).map((t) => (
                    <button key={t.code} className="tariff" aria-pressed={t.code === tariff}
                      onClick={() => setTariff(t.code)}>
                      <IconCar className="tariff-icon" size={20} />
                      <span className="tariff-text">
                        <b>{t.name}</b>
                        <span className="tariff-sub">{quote && quote.tariff === t.code && quote.pickup ? `подача ${num(quote.pickup.etaMin, 0)} мин` : `${money(t.pricePerKm, t.currency)}/км`}</span>
                      </span>
                      <span className="tariff-price tabular">
                        {quote && quote.tariff === t.code ? money(quote.total, quote.currency)
                          : quoting && t.code === tariff ? <span className="spinner" style={{ width: 14, height: 14 }} aria-label="Считаем цену" />
                          : `от ${money(t.supplyPrice, t.currency)}`}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {quote && !isPhone && <PriceBody quote={quote} seconds={quoteSeconds} tariff={curTariff} onRefresh={() => void requestQuote()} compact />}
            </div>

            <div className="panel-footer">
              {quote ? (
                <>
                  {orderButton}
                  {!detailsOk && <p className="xs muted center" style={{ marginTop: 6 }}>{detailsHint}</p>}
                  {isPhone && quoteSeconds > 0 && (
                    <button className="link-btn btn-block" onClick={() => setPriceOpen(true)}>Из чего складывается цена</button>
                  )}
                  {quoteSeconds === 0 && <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => void requestQuote()} disabled={quoting}>Обновить цену</button>}
                </>
              ) : (
                <>
                  {/* цена считается сама; кнопка нужна для повтора после ошибки (сеть, лимит запросов) */}
                  <button className="btn btn-primary btn-xl btn-block" onClick={() => void requestQuote()} disabled={!quoteKey || quoting}>
                    {quoting ? <><span className="spinner" /> Считаем цену…</> : 'Узнать цену'}
                  </button>
                  {!quoting && from && !to && !pointMode && <p className="xs muted center" style={{ marginTop: 6 }}>Укажите точку Б адресом или на карте</p>}
                </>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

interface RoutePoint { label: string; value: string | null; empty: string; coords?: string }

/**
 * Точки А и Б одним блоком, как в макете v2: активная точка — поле ввода адреса с «Найти»,
 * другая — кнопка, которая делает её активной. Найденные варианты — списком под блоком.
 */
function RouteBox({ city, active, pointMode, a, b, onActivate, onPick, onSwap }: {
  city: City; active: 'A' | 'B'; pointMode: boolean; a: RoutePoint; b: RoutePoint;
  onActivate: (p: 'A' | 'B') => void; onPick: (p: Place) => void; onSwap?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (searching || query.trim().length < 3) return;
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await searchAddress(query, city));
    } catch (err) {
      setResults(null);
      setSearchError(errorText(err));
    } finally {
      setSearching(false);
    }
  }

  function pick(p: Place) {
    onPick(p);
    setQuery('');
    setResults(null);
  }

  const row = (id: 'A' | 'B', pt: RoutePoint) => {
    const dot = <span className={`point-dot ${id === 'A' ? 'a' : 'b'}`} />;
    if (id !== active) {
      return (
        <div className="point-row-wrap">
          <button type="button" className="point-row" onClick={() => onActivate(id)} title={pt.coords}
            aria-label={id === 'A' ? 'Точка А — откуда' : 'Точка Б — куда'}>
            {dot}
            <span className="point-text">
              <span className="point-label">{pt.label}</span>
              <b className={pt.value ? '' : 'muted'}>{pt.value ?? pt.empty}</b>
            </span>
          </button>
          {onSwap && <button type="button" className="icon-btn swap-btn" aria-label="Поменять А и Б местами" onClick={onSwap}><IconSwap size={18} /></button>}
        </div>
      );
    }
    return (
      <div className="point-row active">
        {dot}
        <label className="point-text">
          <span className="point-label">{pt.label}</span>
          <input type="search" className="point-input" value={query} maxLength={MAX_QUERY_LENGTH}
            aria-label={id === 'A' ? 'Адрес точки А — откуда' : 'Адрес точки Б — куда'}
            placeholder={pt.value ?? 'улица, дом или место'}
            onChange={(e) => { setQuery(e.target.value); setResults(null); setSearchError(null); }} />
        </label>
        <button className="btn btn-dark btn-find" type="submit" disabled={searching || query.trim().length < 3}>
          {searching ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <IconSearch size={16} />}
          {searching ? 'Ищем…' : 'Найти'}
        </button>
      </div>
    );
  };

  return (
    <form className="stack gap-8" onSubmit={(e) => void submit(e)} role="search" aria-label="Поиск адреса">
      <div className="route-box">
        {row('A', a)}
        {!pointMode && row('B', b)}
      </div>
      {searchError && <div className="muted small" role="alert">{searchError}</div>}
      {results && results.length === 0 && (
        <div className="muted small" role="status">В городе {city.name} ничего не нашлось — уточните адрес или отметьте точку на карте</div>
      )}
      {results && results.length > 0 && (
        <ul className="route-box results" aria-label="Найденные адреса">
          {results.map((r) => (
            <li key={`${r.point.lat},${r.point.lon}`}>
              <button type="button" className="point-row" onClick={() => pick(r)}>
                <IconPin size={18} />
                <span className="point-text">
                  <b>{r.name}</b>
                  <span>{r.details}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

/** Цена, как в макете v2: крупно итог, спрос и подача, таймер; формула со слайда и прозрачный чек. */
function PriceBody({ quote, seconds, tariff, onRefresh, compact = false }: {
  quote: Quote; seconds: number; tariff: Tariff | null; onRefresh: () => void; compact?: boolean;
}) {
  const b = quote.breakdown;
  const ref = useRef<HTMLElement>(null);
  // новая цена — сразу показать её, а не оставлять под тарифами (scrollIntoView нет в jsdom)
  useEffect(() => {
    if (compact) ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });   // на телефоне лист цены и так открыт сверху
  }, [quote.id, compact]);
  const road = useRoadRoute(quote.to ? [quote.from, quote.to] : null);
  const ttl = Math.max(1, Date.parse(quote.expiresAt) - Date.parse(quote.createdAt)) / 1000;
  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const k = num(quote.surge.k);
  return (
    <section ref={ref} className={compact ? 'price-card stack gap-12' : 'price-body stack gap-14'} aria-label="Цена поездки">
      <div className="price-top">
        <div className="stack gap-8">
          <span className={`price-big tabular${seconds === 0 ? ' price-stale' : ''}`}>{money(quote.total, quote.currency)}</span>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className={quote.surge.k > 1 ? 'tag tag-lime' : 'tag'} title="Коэффициент спроса: заявки / свободные машины">спрос ×{k}</span>
            <span className="tag">{quote.pickup ? `подача ${num(quote.pickup.etaMin, 0)} мин` : 'нет машин рядом'}</span>
          </div>
        </div>
        <div className="price-ttl" style={{ color: seconds > 30 ? undefined : 'var(--red)' }}>
          <span className="xs"><IconClock size={14} /> {seconds > 0 ? 'цена держится' : 'цена устарела'}</span>
          <b className="tabular">{mm}</b>
          <span className="ttl-bar"><span style={{ width: `${Math.min(100, (seconds / ttl) * 100)}%` }} /></span>
        </div>
      </div>

      <details className="formula-box" open={!compact}>
        <summary>Как считается цена</summary>
        <div className="formula">
          <span className="muted">P = S + k × (c_t × T + c_d × D) + O</span>
          {tariff && (
            <span>= {num(b.supply)} + {k} × ({num(tariff.pricePerMin)} × {num(quote.durationMin, 1)} + {num(tariff.pricePerKm)} × {num(quote.distanceKm, 1)}){b.longPickupFee > 0 && <> + {num(b.longPickupFee)}</>} + {num(b.options)}</span>
          )}
          <b>= {num(b.supply)}{b.longPickupFee > 0 && <> + {num(b.longPickupFee)}</>} + {num(b.ride)} + {num(b.options)} = {num(b.totalExact)} → {money(quote.total, quote.currency)}</b>
        </div>
        <p className="xs muted" style={{ marginTop: 8 }}>
          k = {k}: заявок рядом {quote.surge.pins}, свободных машин {quote.surge.freeCars}.
          Расстояние в цене — прямая × 1,3 = {num(quote.distanceKm, 1)} км{road && <>; по дорогам {num(road.km, 1)} км</>}.
        </p>
      </details>

      <FairReceipt quote={quote} />
      <PriceAlarm quote={quote} onCheaper={onRefresh} />
    </section>
  );
}

/** Плашка над картой, когда машина подъехала (макет v2): её видно, даже если лист свёрнут. */
function ArrivedBanner({ order }: { order: Order }) {
  const car = order.driver?.car;
  return (
    <div className="arrived-banner" role="status">
      <span className="arrived-icon"><IconBell size={20} /></span>
      <span className="stack">
        <b>{order.delivery ? 'Курьер приехал — передайте посылку' : 'Машина приехала — выходите!'}</b>
        {car && <span className="small">{[car.color, car.model].filter(Boolean).join(' ')}{car.plate ? ` · ${car.plate}` : ''}</span>}
      </span>
    </div>
  );
}

/** Поездка в процессе (макет v2): статус крупно, полоски шагов, машина и PIN, действия плитками. */
function ActiveRide({ token, order, busy, error, onCancel, names }: {
  token: string; order: Order; busy: boolean; error: string | null; onCancel: () => void; names: { from?: string; to?: string };
}) {
  const head = order.delivery ? { ...PASSENGER_HEADLINE[order.status], ...DELIVERY_HEADLINE[order.status] }
    : { ...PASSENGER_HEADLINE[order.status], ...(CAR_HEADLINE[order.tariff]?.[order.status] ?? {}) };
  const waitingForSearch = order.status === 'SEARCHING' && order.searchFrom != null && Date.parse(order.searchFrom) > Date.now();
  if (waitingForSearch && order.scheduledAt) {
    head.title = `Поездка запланирована на ${clock(order.scheduledAt)}`;
    head.hint = `Поиск водителя начнётся в ${clock(order.searchFrom!)} — цена уже зафиксирована`;
  }
  const driverPhone = demoDriverPhone(order.driver?.name);
  const [chatOpen, setChatOpen] = useState(false);
  const contact = useContact(token, 'PASSENGER', order.id, order.status);
  const [unread, setUnread] = useState(0);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const share = useShareTrip(token, order.id);
  const g = order.guarantee;
  const onTime = g && g.discount === 0 && order.waiting && Date.parse(order.waiting.arrivedAt) <= Date.parse(g.pickupDeadline);
  const car = order.driver?.car;
  const hasChat = !!order.driver && order.status !== 'DRIVER_ASSIGNED';
  return (
    <>
      <div className="panel-scroll">
        {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}
        <div className="stack gap-8">
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <h2 className="ride-title">{head.title}</h2>
            {onTime && <span className="tag tag-green"><IconShield size={14} /> вовремя</span>}
            {g && g.discount === 0 && order.status === 'DRIVER_EN_ROUTE' && (
              <span className="tag" title="Гарантия подачи: опоздание — −10% за счёт сервиса">до {clock(g.pickupDeadline)}</span>
            )}
          </div>
          <StepBars status={order.status} />
          {head.hint && order.status !== 'DRIVER_ARRIVED' && <span className="small muted">{head.hint}</span>}
          {order.status === 'SEARCHING' && !waitingForSearch && (
            <div className="countdown" aria-hidden="true"><span style={{ width: '100%', animation: 'pulse 1.6s infinite' }} /></div>
          )}
          <WaitingTimer order={order} />
        </div>

        <GuaranteeNote order={order} />

        {order.driver && (
          <div className="car-card">
            <div className="row between" style={{ alignItems: 'flex-start' }}>
              <div className="stack gap-4 grow">
                {car?.plate && <Plate value={car.plate} big />}
                <b className="car-model">{car?.model ? `${car.model}${car.color ? ` · ${car.color}` : ''}` : `Тариф ${tariffLabel(order.driver.tariff)}`}</b>
                <span className="small muted">
                  {order.driver.name}
                  {order.status === 'DRIVER_EN_ROUTE' && order.driver.location && <> · <DriverDistance km={distanceKm(order.driver.location, order.from)} /></>}
                </span>
              </div>
            </div>
            {driverPhone && (
              <a className="demo-link" href={driverScreenUrl(driverPhone)} target="_blank" rel="noopener"
                title="Открыть экран этого водителя в новой вкладке (демо)">
                Экран водителя <IconExternal size={14} />
              </a>
            )}
            {order.boardingPin && isActive(order.status) && order.status !== 'IN_PROGRESS' && (
              <div className="pin-row">
                <span className="small" style={{ fontWeight: 600 }}>
                  {order.rider ? `Передайте PIN — ${order.rider.name} назовёт его водителю` : 'Назовите PIN водителю — без него поездка не начнётся'}
                </span>
                <span className="pin-cells" aria-label={`PIN посадки ${order.boardingPin}`}>
                  {order.boardingPin.split('').map((d, i) => <span key={i}>{d}</span>)}
                </span>
              </div>
            )}
          </div>
        )}
        {!order.driver && order.boardingPin && (
          <div className="pin-row card-soft">
            <span className="small">PIN посадки — назовёте водителю</span>
            <span className="pin-cells" aria-label={`PIN посадки ${order.boardingPin}`}>
              {order.boardingPin.split('').map((d, i) => <span key={i}>{d}</span>)}
            </span>
          </div>
        )}
        {order.delivery && <ParcelCard delivery={order.delivery} />}
        {order.clientCar && <ClientCarCard car={order.clientCar} tariff={order.tariff} />}
        {order.rider && (
          <div className="parcel-card" aria-label="Кто поедет">
            <IconUser size={22} />
            <div className="grow stack gap-4">
              <b>Поедет: {order.rider.name}</b>
              <span className="small muted">{order.rider.phone} · водитель видит этот номер</span>
            </div>
          </div>
        )}
        {order.driver && driverPhone && order.status === 'DRIVER_ASSIGNED' && (
          <div className="alert alert-info">
            Демо: нажмите «Экран водителя» — во вкладке водителя примите заказ, потом «Я на месте», «Начать» и «Завершить».
          </div>
        )}

        <div className="action-tiles">
          {hasChat && (
            <button className="tile" aria-expanded={chatOpen} onClick={() => setChatOpen(!chatOpen)}>
              <IconChat size={20} /> Чат
              {unread > 0 && !chatOpen && <span className="tile-badge" aria-label={`новых сообщений: ${unread}`}>{unread}</span>}
            </button>
          )}
          {contact?.phone && (
            <a className="tile" href={`tel:${contact.phone}`}
              aria-label={`Позвонить ${order.delivery ? 'курьеру' : 'водителю'}: ${contact.name}, ${contact.phone}`}>
              <IconPhone size={20} /> Позвонить
            </a>
          )}
          <button className="tile" onClick={() => void share.share()} disabled={share.busy}><IconShare size={20} /> Поделиться</button>
          <button className="tile" aria-expanded={receiptOpen} onClick={() => setReceiptOpen(!receiptOpen)}><IconReceipt size={20} /> Чек</button>
        </div>

        {share.url && (
          <div className="share-box">
            <input className="input" readOnly value={share.url} aria-label="Ссылка на поездку" onFocus={(e) => e.target.select()} />
            <button className="btn btn-sm" onClick={() => void share.revoke()} disabled={share.busy}>Отозвать</button>
          </div>
        )}
        {share.note && <span className="xs muted" role="status">{share.note}</span>}

        {hasChat && (
          <Chat token={token} orderId={order.id} side="PASSENGER" canWrite={isActive(order.status)} delivery={!!order.delivery}
            open={chatOpen} onOpenChange={setChatOpen} onUnread={setUnread} bare />
        )}

        {receiptOpen && (
          <div className="receipt">
            <div className="row between"><span className="muted">Цена (зафиксирована)</span><b className="tabular">{money(order.price, order.currency)}</b></div>
            {(order.waiting?.fee ?? 0) > 0 && (
              <div className="row between"><span className="muted">Платное ожидание</span><span className="tabular">+{money(order.waiting!.fee, order.currency)}</span></div>
            )}
            <div className="row between receipt-sum"><span>Итого</span><b className="tabular">{money(order.total ?? order.price, order.currency)}</b></div>
          </div>
        )}
      </div>
      <div className="panel-footer ride-footer">
        <span className="small muted">
          {tariffLabel(order.tariff)} · <b style={{ color: 'var(--ink)' }}>{money(order.total ?? order.price, order.currency)}</b>
          {names.to ? ` · до ${names.to}` : ''}
        </span>
        {passengerCanCancel(order.status) ? (
          <button className="btn-text-danger" onClick={onCancel} disabled={busy} aria-label="Отменить заказ">Отменить</button>
        ) : (
          <span className="xs muted">в пути отменить нельзя</span>
        )}
      </div>
    </>
  );
}

const PHONE = /^\+[0-9]{7,15}$/;
/** Пауза перед автоматическим запросом цены после изменения маршрута, тарифа или пожеланий. */
const QUOTE_DEBOUNCE_MS = 350;

const clock = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Поле datetime-local в местном времени: «2026-12-08T10:30». */
function localInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Окно, как на backend: от 20 минут до 7 дней вперёд (запас минута на заполнение формы). */
function whenOk(when: string | null) {
  if (!when) return true;
  const t = new Date(when).getTime();
  return t >= Date.now() + 21 * 60_000 && t <= Date.now() + 7 * 86_400_000;
}

/** «Когда»: сейчас или ко времени. Цена фиксируется сразу, водителя начнём искать за 15 минут. */
function WhenPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const bad = value !== null && !whenOk(value);
  return (
    <div className="stack gap-12">
      <div className="section-head"><h3>Когда</h3></div>
      <div className="seg" role="tablist" aria-label="Когда">
        <button role="tab" aria-selected={value === null} onClick={() => onChange(null)}>Сейчас</button>
        <button role="tab" aria-selected={value !== null}
          onClick={() => onChange(value ?? localInput(new Date(Date.now() + 60 * 60_000)))}>Ко времени</button>
      </div>
      {value !== null && (
        <>
          <label className="field">
            <span className="field-label">Подать машину</span>
            <input className="input" type="datetime-local" value={value} aria-invalid={bad}
              min={localInput(new Date(Date.now() + 21 * 60_000))} max={localInput(new Date(Date.now() + 7 * 86_400_000))}
              onChange={(e) => onChange(e.target.value || null)} />
          </label>
          <span className="xs muted" style={{ color: bad ? 'var(--red-ink)' : undefined }}>
            {bad ? 'Выберите время от 20 минут до 7 дней вперёд' : 'Цена фиксируется сейчас, водителя начнём искать за 15 минут до подачи'}
          </span>
        </>
      )}
    </div>
  );
}

/** Машина клиента в активном заказе автоуслуги. */
function ClientCarCard({ car, tariff }: { car: ClientCar; tariff: string }) {
  const what = tariff === 'SOBER' ? 'Трезвый водитель' : tariff === 'TOW' ? 'Эвакуатор' : `Помощь: ${HELP_LABEL[car.helpType ?? ''] ?? ''}`;
  return (
    <div className="parcel-card" aria-label="Ваша машина">
      <IconKey size={22} />
      <div className="grow stack gap-4">
        <b>{what}</b>
        <span className="small">{car.model} · <span className="plate">{car.plate}</span>{car.transmission ? ` · ${car.transmission === 'AUTO' ? 'АКПП' : 'МКПП'}` : ''}</span>
      </div>
    </div>
  );
}

/** Автопомощь: вид услуги карточками и машина клиента. Правила — как на backend (ClientCar.validate). */
function CarServiceForm({ service, onService, car, onCar, catalog }: {
  service: CarServiceKind; onService: (s: CarServiceKind) => void;
  car: { model: string; plate: string; transmission: 'AUTO' | 'MANUAL' };
  onCar: (c: { model: string; plate: string; transmission: 'AUTO' | 'MANUAL' }) => void;
  catalog: TariffCatalog | null;
}) {
  const price = (code: string) => {
    const t = catalog?.tariffs.find((x) => x.code === code);
    if (!t) return '';
    return t.pointService ? money(t.supplyPrice, t.currency) : `от ${money(t.supplyPrice, t.currency)}`;
  };
  return (
    <div className="stack gap-12">
      <div className="tariffs" role="group" aria-label="Услуга">
        {CAR_SERVICES.map((s) => (
          <button key={s.kind} className="tariff" aria-pressed={s.kind === service} onClick={() => onService(s.kind)}>
            <IconKey className="tariff-icon" size={22} />
            <b>{s.title}</b>
            <span className="xs muted">{s.hint} · {price(s.tariff)}</span>
          </button>
        ))}
      </div>
      <div className="section-head"><h3>Ваша машина</h3></div>
      <label className="field">
        <span className="field-label">Марка и модель</span>
        <input className="input" value={car.model} maxLength={60} placeholder="Toyota Prius" onChange={(e) => onCar({ ...car, model: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Госномер</span>
        <input className="input" value={car.plate} maxLength={16} placeholder="01KG 555 ABC" autoComplete="off"
          onChange={(e) => onCar({ ...car, plate: e.target.value })} />
      </label>
      {service === 'SOBER' && (
        <div className="stack gap-8">
          <span className="field-label">Коробка передач</span>
          <div className="seg" role="tablist" aria-label="Коробка передач">
            <button role="tab" aria-selected={car.transmission === 'AUTO'} onClick={() => onCar({ ...car, transmission: 'AUTO' })}>Автомат</button>
            <button role="tab" aria-selected={car.transmission === 'MANUAL'} onClick={() => onCar({ ...car, transmission: 'MANUAL' })}>Механика</button>
          </div>
        </div>
      )}
      <p className="xs muted">Цены условные, учебные. Водители и мастера — демо-учётки KT.</p>
    </div>
  );
}

/** «Кто поедет»: я или другой человек; для другого PIN посадки включается обязательно (как на backend). */
function WhoRides({ rider, withPin, onRider, onPin }: {
  rider: Rider | null; withPin: boolean; onRider: (r: Rider | null) => void; onPin: (v: boolean) => void;
}) {
  const phoneBad = !!rider && rider.phone.trim() !== '' && !PHONE.test(rider.phone.trim());
  return (
    <div className="stack gap-12">
      <div className="section-head"><h3>Кто поедет</h3></div>
      <div className="seg seg-full" role="tablist" aria-label="Кто поедет">
        <button role="tab" aria-selected={!rider} onClick={() => onRider(null)}>Я</button>
        <button role="tab" aria-selected={!!rider} onClick={() => onRider(rider ?? { name: '', phone: '' })}>Другой человек</button>
      </div>
      {rider && (
        <>
          <label className="field">
            <span className="field-label">Имя пассажира</span>
            <input className="input" value={rider.name} maxLength={100} autoComplete="off"
              onChange={(e) => onRider({ ...rider, name: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Телефон пассажира</span>
            <input className="input" value={rider.phone} maxLength={16} inputMode="tel" placeholder="+996555123456" autoComplete="off"
              aria-invalid={phoneBad} onChange={(e) => onRider({ ...rider, phone: e.target.value })} />
          </label>
          {phoneBad && <span className="xs" style={{ color: 'var(--red-ink)', marginTop: -6 }}>Формат: + и 7–15 цифр</span>}
        </>
      )}
      <label className="check">
        <input type="checkbox" checked={withPin || !!rider} disabled={!!rider} onChange={(e) => onPin(e.target.checked)} />
        <span>PIN посадки — водитель начнёт поездку, только когда пассажир назовёт 4 цифры{rider ? ' (для другого человека — всегда)' : ''}</span>
      </label>
    </div>
  );
}

function cleanParcel(p: Delivery): Delivery {
  const comment = p.comment?.trim();
  return { item: p.item.trim(), recipientName: p.recipientName.trim(), recipientPhone: p.recipientPhone.trim(), comment: comment || null };
}

/** Посылка и получатель. Ограничения те же, что на backend (DeliveryDetails.Request). */
function ParcelForm({ value, onChange, catalog }: { value: Delivery; onChange: (v: Delivery) => void; catalog: TariffCatalog | null }) {
  const t = catalog?.tariffs.find((x) => x.code === DELIVERY_TARIFF);
  const set = (k: keyof Delivery) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  const phoneBad = value.recipientPhone.trim() !== '' && !PHONE.test(value.recipientPhone.trim());
  return (
    <div className="stack gap-12">
      <div className="section-head">
        <h3>Посылка</h3>
        {t && <span className="xs muted">подача {money(t.supplyPrice, t.currency)} · {money(t.pricePerKm, t.currency)}/км</span>}
      </div>
      <label className="field">
        <span className="field-label">Что везём</span>
        <input className="input" value={value.item} onChange={set('item')} maxLength={200} placeholder="Документы, ключи, коробка до 20 кг" />
      </label>
      <label className="field">
        <span className="field-label">Имя получателя</span>
        <input className="input" value={value.recipientName} onChange={set('recipientName')} maxLength={100} autoComplete="off" />
      </label>
      <label className="field">
        <span className="field-label">Телефон получателя</span>
        <input className="input" value={value.recipientPhone} onChange={set('recipientPhone')} maxLength={16} inputMode="tel"
          placeholder="+996555123456" aria-invalid={phoneBad} aria-describedby={phoneBad ? 'phone-err' : undefined} autoComplete="off" />
      </label>
      {phoneBad && <span id="phone-err" className="xs" style={{ color: 'var(--red-ink)', marginTop: -6 }}>Формат: + и 7–15 цифр, например +996555123456</span>}
      <label className="field">
        <span className="field-label">Комментарий курьеру <span className="muted">(необязательно)</span></span>
        <input className="input" value={value.comment ?? ''} onChange={set('comment')} maxLength={300} placeholder="Позвонить за 5 минут" />
      </label>
    </div>
  );
}

/**
 * «Поделиться поездкой»: секретная ссылка, по которой близкие без входа видят водителя, машину и где он.
 * Системное меню «Поделиться» (телефон) или копирование в буфер; ссылку можно отозвать.
 */
function useShareTrip(token: string, orderId: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function share() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const link = `${location.origin}${(await api.shareOrder(token, orderId)).path}`;
      setUrl(link);
      if (navigator.share) {
        await navigator.share({ title: 'Моя поездка — Kampchatka Taksi', url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        setNote('Ссылка скопирована — близкие увидят водителя и машину');
      }
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    setBusy(true);
    try {
      await api.revokeShare(token, orderId);
      setUrl(null);
      setNote('Ссылка отозвана — по ней больше ничего не видно');
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { url, note, busy, share, revoke };
}

/** Гарантия подачи: пока едет — срок; если опоздал — скидка за счёт сервиса. */
function GuaranteeNote({ order }: { order: Order }) {
  const g = order.guarantee;
  if (!g) return null;
  if (g.discount > 0) {
    return (
      <div className="guarantee guarantee-hit" role="status">
        Машина опоздала — по гарантии подачи скидка <b>{money(g.discount, order.currency)}</b> за счёт сервиса
      </div>
    );
  }
  if (order.status !== 'DRIVER_EN_ROUTE') return null;
  return (
    <div className="guarantee">
      Гарантия подачи: машина будет до <b className="tabular">{new Date(g.pickupDeadline).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</b>, иначе −10% к цене за наш счёт
    </div>
  );
}

/** Живое расстояние до машины: координаты водителя обновляются с его GPS, экран — каждые 2 с. */
function DriverDistance({ km }: { km: number }) {
  // ориентир — средняя скорость модели backend (taksi.route.avg-speed-kmh = 24), по прямой
  const min = Math.max(1, Math.round((km / 24) * 60));
  return <span className="tabular" aria-live="polite">{km < 0.1 ? 'меньше 100 м от вас' : `${num(km, 1)} км · ≈ ${min} мин`}</span>;
}

/** Варианты чаевых: в сомах и рублях разный масштаб цен. */
const TIP_OPTIONS: Record<string, number[]> = { KGS: [10, 20, 50], RUB: [50, 100, 200] };

/** Итог поездки (макет v2): «Приехали», к оплате, чек, чаевые с подтверждением, история. */
function FinishedRide({ token, order, history, onNew, onHistory }: { token: string; order: Order; history: Order[]; onNew: () => void; onHistory: () => void }) {
  const done = order.status === 'COMPLETED';
  const discount = order.guarantee?.discount ?? 0;
  const [tip, setTip] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [tipError, setTipError] = useState<string | null>(null);
  const options = (TIP_OPTIONS[order.currency] ?? [10, 20, 50]).filter((a) => a <= (order.total ?? order.price));

  /** Чаевые KT — водителю целиком, один раз за поездку; повторное нажатие, пока идёт запрос, не шлёт дубль. */
  async function close() {
    if (sending) return;
    if (tip === null) { onNew(); return; }
    setSending(true);
    setTipError(null);
    try {
      await api.tip(token, order.id, tip);
      onNew();
    } catch (e) {
      setTipError(errorText(e));
      setSending(false);
    }
  }

  if (!done) {
    return (
      <>
        <div className="panel-scroll">
          <div className="done-head">
            <span className="done-icon done-icon-x"><IconX size={22} /></span>
            <h2 className="ride-title">{order.delivery ? 'Доставка отменена' : 'Заказ отменён'}</h2>
          </div>
          <div className="card-white">
            <p>
              {order.cancelledBy === 'SYSTEM' ? 'Свободного водителя не нашли за 5 минут — заказ отменён автоматически. Деньги не списаны.'
                : 'Заказ отменён. Деньги не списаны.'}
            </p>
          </div>
          <HistoryCard items={history} onAll={onHistory} />
        </div>
        <div className="panel-footer">
          <button className="btn btn-primary btn-xl btn-block" onClick={onNew}>Заказать снова</button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="panel-scroll">
        <div className="done-head">
          <span className="done-icon"><IconCheck size={22} /></span>
          <h2 className="ride-title">{order.delivery ? 'Доставлено' : 'Приехали'}</h2>
          {order.completedAt && <span className="small muted" style={{ marginLeft: 'auto' }}>{clock(order.completedAt)}</span>}
        </div>

        <div className="card-white stack gap-12">
          <span className="small muted" style={{ fontWeight: 600 }}>К оплате</span>
          <div className="row between" style={{ alignItems: 'baseline' }}>
            <span className="price-big tabular">{money(order.total ?? order.price, order.currency)}</span>
            {discount > 0 && <s className="price-old tabular">{num(order.price, 0)}</s>}
          </div>
          {discount > 0 && (
            <div className="guarantee guarantee-hit-done" role="status">
              Гарантия подачи: машина опоздала — скидка {money(discount, order.currency)} за счёт сервиса. Доход водителя не уменьшился.
            </div>
          )}
          <details className="disclosure">
            <summary>Чек поездки <IconChevronDown size={18} /></summary>
            <div className="receipt" style={{ marginTop: 10 }}>
              <div className="row between"><span className="muted">Цена по quote</span><span className="tabular">{money(order.price, order.currency)}</span></div>
              <div className="row between"><span className="muted">Ожидание</span><span className="tabular">{money(order.waiting?.fee ?? 0, order.currency)}</span></div>
              {discount > 0 && <div className="row between"><span className="muted">Гарантия подачи</span><span className="tabular">−{money(discount, order.currency)}</span></div>}
              <div className="row between receipt-sum"><span>Итого</span><b className="tabular">{money(order.total ?? order.price, order.currency)}</b></div>
            </div>
          </details>
        </div>

        {options.length > 0 && (
          <div className="card-white stack gap-12">
            <b className="row"><IconHeart size={18} /> Чаевые водителю</b>
            <div className="tip-grid" role="group" aria-label="Чаевые">
              {options.map((a) => (
                <button key={a} className="tip-btn" aria-pressed={tip === a} disabled={sending} aria-label={`+${money(a, order.currency)}`}
                  onClick={() => setTip(tip === a ? null : a)}>+{num(a, 0)}</button>
              ))}
            </div>
            <span className="small muted">100% водителю — сервис не берёт ни копейки.</span>
            {tipError && <span className="xs" role="alert" style={{ color: 'var(--red-ink)' }}>{tipError}</span>}
          </div>
        )}

        <HistoryCard items={history} onAll={onHistory} />
      </div>
      <div className="panel-footer">
        <button className="btn btn-primary btn-xl btn-block" onClick={() => void close()} disabled={sending}>
          {sending ? <><span className="spinner" /> Отправляем…</> : tip !== null ? `Оставить +${money(tip, order.currency)} и закрыть` : 'Закрыть'}
        </button>
      </div>
    </>
  );
}

/** Строка истории: когда, тариф, сумма. */
function HistoryList({ items }: { items: Order[] }) {
  return (
    <ul className="history-v2">
      {items.map((o) => (
        <li key={o.id}>
          <span className="hist-icon">{o.delivery ? <IconBox size={18} /> : <IconCar size={18} />}</span>
          <span className="stack grow">
            <b>{tariffLabel(o.tariff)}</b>
            <span className="xs muted">{dayTime(o.createdAt)}{o.status === 'COMPLETED' ? '' : ` · ${STATUS_TEXT[o.status]}`}</span>
          </span>
          <b className="hist-sum tabular">{money(o.total ?? o.price, o.currency)}</b>
        </li>
      ))}
    </ul>
  );
}

function HistoryCard({ items, onAll }: { items: Order[]; onAll: () => void }) {
  if (items.length === 0) return null;
  return (
    <div className="card-white hist-card">
      <div className="row between hist-head"><b>История</b><button className="link-plain" onClick={onAll}>Все</button></div>
      <HistoryList items={items.slice(0, 3)} />
    </div>
  );
}

/** История по кнопке в шапке; пусто — приглашение заказать первую поездку. */
function HistoryView({ items, onBack }: { items: Order[]; onBack: () => void }) {
  return (
    <>
      <div className="panel-scroll">
        <div className="price-head">
          <button className="icon-btn icon-btn-soft" aria-label="Назад" onClick={onBack}><IconX size={18} /></button>
          <h2 className="ride-title">История</h2>
        </div>
        {items.length === 0 ? (
          <div className="empty">
            <span className="empty-icon"><IconHistory size={22} /></span>
            <b style={{ color: 'var(--ink)' }}>Поездок пока нет</b>
            <span className="small">Здесь появятся заказы и их чеки</span>
          </div>
        ) : <HistoryList items={items} />}
      </div>
      <div className="panel-footer">
        <button className="btn btn-primary btn-xl btn-block" onClick={onBack}>{items.length === 0 ? 'Заказать первую' : 'К заказу'}</button>
      </div>
    </>
  );
}

/** «Сегодня, 14:29» / «Вчера, 19:02» / «12.12, 10:00». */
function dayTime(iso: string) {
  const d = new Date(iso);
  const t = clock(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return `Сегодня, ${t}`;
  if (d.toDateString() === y.toDateString()) return `Вчера, ${t}`;
  return `${d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}, ${t}`;
}
