import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api/client';
import { useRoadRoute } from '../api/roads';
import { searchAddress, MAX_QUERY_LENGTH, type Place } from '../api/geocode';
import type { City, ClientCar, Delivery, Order, Point, Quote, Rider, TariffCatalog } from '../api/types';
import { IconAlert, IconBox, IconCar, IconKey, IconUser, IconLocate, IconCheck, IconChevronDown, IconExternal, IconHand, IconPin, IconRoute, IconSearch, IconX } from '../components/icons';
import { MapView, type MapMarker } from '../components/MapView';
import { StatusSteps } from '../components/StatusSteps';
import { usePolling } from '../components/usePolling';
import { demoDriverPhone, driverScreenUrl } from '../demo';
import { cityAt, currentPosition } from '../geo';
import { Chat } from '../components/Chat';
import { ParcelCard } from '../components/ParcelCard';
import { FairReceipt } from '../components/FairReceipt';
import { PriceAlarm } from '../components/PriceAlarm';
import { WaitingTimer } from '../components/WaitingTimer';
import { askNotificationPermission, notifyPassenger } from '../notify';
import { CAR_HEADLINE, CAR_SERVICES, CAR_TARIFFS, HELP_LABEL, type CarServiceKind, DELIVERY_HEADLINE, DELIVERY_TARIFF, tariffLabel, PASSENGER_HEADLINE, STATUS_TEXT, distanceKm, isActive, money, num, passengerCanCancel, secondsLeft, time } from '../format';

const HEADLINE_ICON = { search: IconSearch, hand: IconHand, car: IconCar, pin: IconPin, route: IconRoute, check: IconCheck, x: IconX };

const coords = (p: Point) => `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;

export function PassengerPage({ token }: { token: string }) {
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

  const getQuote = () =>
    guard(async () => {
      if (!from || (!to && !pointMode)) return;
      const q = isAuto ? await api.quote(from, pointMode ? null : to, autoTariff, [])
        : isDelivery ? await api.quote(from, to, DELIVERY_TARIFF, []) : await api.quote(from, to, tariff, options);
      setQuote(q);
      setOrderKey(crypto.randomUUID());
    });

  const placeOrder = () =>
    guard(async () => {
      if (!quote || !orderKey) return;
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
  const hint = orderActive ? null : !from || picking === 'A' ? 'Нажмите на карту — откуда поедем (точка А)' : !to ? 'Теперь — куда едем (точка Б)' : null;

  return (
    <div className="map-screen">
      <MapView city={city} markers={markers} route={routeLine} onClick={onMapClick} focus={focus} />
      {hint && <div className="map-hint">{hint}</div>}

      <aside className="panel" aria-label="Заказ такси">
        {order && orderActive ? (
          <ActiveRide token={token} order={order} busy={busy} error={error} onCancel={cancel} />
        ) : (
          <>
            <div className="panel-scroll">
              {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}

              {order && !orderActive && (
                <FinishedRide token={token} order={order} onNew={newOrder} />
              )}

              {(hasDelivery || hasAuto) && (
                <div className="seg mode-switch" role="tablist" aria-label="Что заказываем">
                  <button role="tab" aria-selected={!isDelivery} onClick={() => switchMode('taxi')}><IconCar size={16} /> Такси</button>
                  {hasDelivery && <button role="tab" aria-selected={isDelivery} onClick={() => switchMode('delivery')}><IconBox size={16} /> Доставка</button>}
                  {hasAuto && <button role="tab" aria-selected={isAuto} onClick={() => switchMode('auto')}><IconKey size={16} /> Автопомощь</button>}
                </div>
              )}

              <div className="stack gap-12">
                <div className="row between">
                  <h2 className="panel-title">{isAuto ? 'Автопомощь' : isDelivery ? 'Что и куда везём?' : 'Куда едем?'}</h2>
                  <div className="seg" role="tablist" aria-label="Город">
                    {cities.map((c) => (
                      <button key={c.code} role="tab" aria-selected={c.code === cityCode}
                        onClick={() => { setCityCode(c.code); resetRoute(); }}>
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="route-box">
                  <button className={`point-field ${picking === 'A' ? 'active' : ''}`} onClick={() => setPicking('A')}
                    aria-label="Точка А — откуда">
                    <span className="point-dot a" />
                    <span className="point-text">
                      <b>{from ? names.from ?? 'Точка на карте' : isAuto ? (service === 'TOW' ? 'Откуда забрать машину' : 'Где ваша машина') : isDelivery ? 'Откуда забрать' : 'Откуда'}</b>
                      <span>{from ? coords(from) : 'нажмите на карту'}</span>
                    </span>
                  </button>
                  {!pointMode && <button className={`point-field ${picking === 'B' ? 'active' : ''}`} onClick={() => setPicking('B')}
                    aria-label="Точка Б — куда">
                    <span className="point-dot b" />
                    <span className="point-text">
                      <b>{to ? names.to ?? 'Точка на карте' : isAuto ? (service === 'TOW' ? 'Куда отвезти' : 'Куда едем') : isDelivery ? 'Куда доставить' : 'Куда'}</b>
                      <span>{to ? coords(to) : from ? 'нажмите на карту' : 'сначала выберите точку А'}</span>
                    </span>
                  </button>}
                </div>

                {city && (
                  <AddressSearch key={`${cityCode}-${pointMode || picking === 'A' ? 'A' : 'B'}`} city={city}
                    target={pointMode || picking === 'A' ? 'A' : 'B'} onPick={onPlace} />
                )}

                <div className="row wrap">
                  <button className="chip" onClick={() => void locateMe()} disabled={locating}>
                    {locating ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <IconLocate size={16} />}
                    {locating ? 'Определяем…' : 'Я здесь'}
                  </button>
                  {(from || to) && <button className="chip" onClick={resetRoute}>Сбросить</button>}
                </div>
              </div>

              {isAuto ? (
                <CarServiceForm service={service} onService={(s) => { setService(s); clearQuote(); }}
                  car={clientCar} onCar={(c) => { setClientCar(c); clearQuote(); }} catalog={catalog} />
              ) : isDelivery ? (
                <ParcelForm value={parcel} onChange={(p) => { setParcel(p); clearQuote(); }} catalog={catalog} />
              ) : (
              <div>
                <div className="section-head"><h3>Тариф</h3></div>
                <div className="tariffs" role="group" aria-label="Тариф">
                  {[...(catalog?.tariffs ?? [])].filter((t) => t.code !== DELIVERY_TARIFF && !CAR_TARIFFS.has(t.code)).sort((x, y) => x.supplyPrice - y.supplyPrice).map((t) => (
                    <button key={t.code} className="tariff" aria-pressed={t.code === tariff}
                      onClick={() => { setTariff(t.code); clearQuote(); }}>
                      <IconCar className="tariff-icon" size={24} />
                      <b>{t.name}</b>
                      <span className="xs muted">
                        подача {money(t.supplyPrice, t.currency)} · {money(t.pricePerKm, t.currency)}/км
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              )}

              {!isDelivery && !isAuto && catalog && catalog.options.length > 0 && (
                <div>
                  <div className="section-head"><h3>Пожелания</h3></div>
                  <div className="row wrap">
                    {catalog.options.map((o) => (
                      <button key={o.code} className="chip" aria-pressed={options.includes(o.code)}
                        onClick={() => {
                          clearQuote();
                          setOptions((cur) => (cur.includes(o.code) ? cur.filter((x) => x !== o.code) : [...cur, o.code]));
                        }}>
                        {o.name} · +{money(o.price, o.currency)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!isDelivery && !isAuto && <WhenPicker value={when} onChange={setWhen} />}

              {!isDelivery && !isAuto && (
                <WhoRides rider={rider} withPin={withPin}
                  onRider={(r) => { setRider(r); }} onPin={setWithPin} />
              )}

              {quote && <QuoteDetails quote={quote} seconds={quoteSeconds} onRefresh={getQuote} />}

              <History items={history} />
            </div>

            <div className="panel-footer">
              {quote ? (
                <button className="btn btn-primary btn-lg btn-block" onClick={placeOrder} disabled={busy || quoteSeconds === 0}
                  aria-label={quoteSeconds === 0 ? 'Цена устарела — запросите снова' : 'Заказать'}>
                  {quoteSeconds === 0 ? 'Цена устарела — запросите снова' : <>Заказать · {money(quote.total, quote.currency)}</>}
                </button>
              ) : (
                <button className="btn btn-dark btn-lg btn-block" onClick={getQuote} disabled={!from || (!to && !pointMode) || (isAuto ? !carOk : isDelivery ? !parcelOk : !tariff || !riderOk || !whenOk(when)) || busy}>
                  {busy ? <span className="spinner" /> : null} Узнать цену
                </button>
              )}
              {quote && quoteSeconds === 0 && (
                <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={getQuote} disabled={busy}>Обновить цену</button>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/** Цена: крупно итог, коротко факты, по раскрытию — формула со слайда. */
/** Ввод адреса вручную: текст → варианты внутри города → точка А или Б. */
function AddressSearch({ city, target, onPick }: { city: City; target: 'A' | 'B'; onPick: (p: Place) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const label = target === 'A' ? 'Адрес точки А — откуда' : 'Адрес точки Б — куда';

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

  return (
    <form className="stack gap-8" onSubmit={(e) => void submit(e)} role="search" aria-label="Поиск адреса">
      <div className="row" style={{ gap: 8 }}>
        <input className="input" style={{ flex: 1, minWidth: 0 }} type="search" value={query} maxLength={MAX_QUERY_LENGTH}
          aria-label={label} placeholder={target === 'A' ? 'Откуда: улица, дом или место' : 'Куда: улица, дом или место'}
          onChange={(e) => { setQuery(e.target.value); setResults(null); setSearchError(null); }} />
        <button className="btn btn-dark" type="submit" disabled={searching || query.trim().length < 3}>
          {searching ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <IconSearch size={16} />}
          {searching ? 'Ищем…' : 'Найти'}
        </button>
      </div>
      {searchError && <div className="muted" role="alert">{searchError}</div>}
      {results && results.length === 0 && (
        <div className="muted" role="status">В городе {city.name} ничего не нашлось — уточните адрес или отметьте точку на карте</div>
      )}
      {results && results.length > 0 && (
        <ul className="route-box" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Найденные адреса">
          {results.map((r) => (
            <li key={`${r.point.lat},${r.point.lon}`}>
              <button type="button" className="point-field" onClick={() => pick(r)}>
                <span className={`point-dot ${target === 'A' ? 'a' : 'b'}`} />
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

function QuoteDetails({ quote, seconds, onRefresh }: { quote: Quote; seconds: number; onRefresh: () => void }) {
  const b = quote.breakdown;
  const ref = useRef<HTMLElement>(null);
  // новая цена — сразу показать её, а не оставлять под тарифами (scrollIntoView нет в jsdom)
  useEffect(() => {
    ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [quote.id]);
  const surgeBadge = quote.surge.k > 1 ? 'badge-amber' : 'badge-green';
  const road = useRoadRoute([quote.from, quote.to]);
  return (
    <section ref={ref} className="card stack gap-16" aria-label="Цена поездки" style={{ padding: 18 }}>
      <div className="price-hero">
        <div className="stack gap-4">
          <span className="eyebrow">Цена поездки</span>
          <span className="price-big tabular">{money(quote.total, quote.currency)}</span>
        </div>
        <span className={`badge ${surgeBadge}`} title="Коэффициент спроса: заявки / свободные машины">
          Спрос k = {num(quote.surge.k)}
        </span>
      </div>

      <div className="facts-grid">
        <div className="fact"><div className="v tabular">{num(quote.distanceKm, 1)} км</div><div className="k">маршрут</div></div>
        <div className="fact"><div className="v tabular">{num(quote.durationMin, 0)} мин</div><div className="k">в пути</div></div>
        <div className="fact">
          <div className="v tabular">{quote.pickup ? `${num(quote.pickup.etaMin, 0)} мин` : '—'}</div>
          <div className="k">{quote.pickup ? 'подача' : 'нет машин рядом'}</div>
        </div>
      </div>

      <PriceAlarm quote={quote} onCheaper={onRefresh} />

      <FairReceipt quote={quote} />

      <details className="disclosure">
        <summary>Как посчитана цена <IconChevronDown size={18} /></summary>
        <div className="stack gap-12" style={{ marginTop: 12 }}>
          <table className="breakdown">
            <tbody>
              <tr><td>Подача S</td><td>{money(b.supply, quote.currency)}</td></tr>
              {b.longPickupFee > 0 && <tr><td>Дальняя подача</td><td>{money(b.longPickupFee, quote.currency)}</td></tr>}
              <tr><td>Поездка k × (время + расстояние)</td><td>{money(b.ride, quote.currency)}</td></tr>
              <tr><td>Пожелания O</td><td>{money(b.options, quote.currency)}</td></tr>
              <tr className="sum"><td>Итого (округлено)</td><td>{money(quote.total, quote.currency)}</td></tr>
            </tbody>
          </table>
          <div className="formula">
            P = S + k × (c<sub>t</sub>×T + c<sub>d</sub>×D) + O = {num(b.supply)}
            {b.longPickupFee > 0 && <> + {num(b.longPickupFee)}</>} + {num(b.ride)} + {num(b.options)} = {num(b.totalExact)} → <b>{num(quote.total, 0)}</b>
          </div>
          <p className="xs muted">
            k = {num(quote.surge.k)}: заявок рядом {quote.surge.pins}, свободных машин {quote.surge.freeCars}.
          </p>
          <p className="xs muted">
            Расстояние в цене — по модели: прямая × 1,3 = {num(quote.distanceKm, 1)} км.
            {road && <> Линия на карте — по дорогам OpenStreetMap: {num(road.km, 1)} км.</>}
          </p>
        </div>
      </details>

      <p className="xs muted row"><span className="dot" style={{ color: seconds > 30 ? 'var(--green)' : 'var(--red)' }} />
        Цена зафиксирована ещё {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </p>
    </section>
  );
}

/** Поездка в процессе: статус крупно, шаги, водитель, отмена. */
function ActiveRide({ token, order, busy, error, onCancel }: { token: string; order: Order; busy: boolean; error: string | null; onCancel: () => void }) {
  const head = order.delivery ? { ...PASSENGER_HEADLINE[order.status], ...DELIVERY_HEADLINE[order.status] }
    : { ...PASSENGER_HEADLINE[order.status], ...(CAR_HEADLINE[order.tariff]?.[order.status] ?? {}) };
  const waitingForSearch = order.status === 'SEARCHING' && order.searchFrom != null && Date.parse(order.searchFrom) > Date.now();
  if (waitingForSearch && order.scheduledAt) {
    head.title = `Поездка запланирована на ${clock(order.scheduledAt)}`;
    head.hint = `Поиск водителя начнётся в ${clock(order.searchFrom!)} — цена уже зафиксирована`;
  }
  const HeadIcon = HEADLINE_ICON[head.icon];
  const driverPhone = demoDriverPhone(order.driver?.name);
  return (
    <>
      <div className="panel-scroll">
        {error && <div className="alert alert-error" role="alert"><IconAlert /> {error}</div>}
        <span className="eyebrow">Ваш заказ</span>
        <div className="ride-hero">
          <div className="ride-icon" aria-hidden="true"><HeadIcon size={26} /></div>
          <div className="stack gap-4">
            <h2>{head.title}</h2>
            <span className="muted small">{head.hint}</span>
          </div>
        </div>

        {order.status === 'SEARCHING' && !waitingForSearch && (
          <div className="countdown" aria-hidden="true"><span style={{ width: '100%', animation: 'pulse 1.6s infinite' }} /></div>
        )}

        {order.driver && (
          <div className="driver-card">
            <div className="avatar">{order.driver.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</div>
            <div className="grow stack">
              <b>{order.driver.name}</b>
              <span className="small muted">
                {order.driver.car?.model
                  ? `${order.driver.car.model}${order.driver.car.color ? `, ${order.driver.car.color}` : ''}`
                  : `Тариф ${tariffLabel(order.driver.tariff)}`}
              </span>
              {order.driver.car?.plate && <span className="plate" aria-label={`Госномер ${order.driver.car.plate}`}>{order.driver.car.plate}</span>}
            </div>
            {driverPhone && (
              <a className="btn btn-sm" href={driverScreenUrl(driverPhone)} target="_blank" rel="noopener"
                title="Открыть экран этого водителя в новой вкладке (демо)">
                Экран водителя <IconExternal size={14} />
              </a>
            )}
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
        {order.boardingPin && isActive(order.status) && order.status !== 'IN_PROGRESS' && (
          <div className="pin-box" aria-label={`PIN посадки ${order.boardingPin}`}>
            <span className="small">PIN посадки</span>
            <b className="pin-digits tabular">{order.boardingPin}</b>
            <span className="xs">{order.rider ? `Передайте PIN — ${order.rider.name} назовёт его водителю` : 'Назовите водителю при посадке — без него поездка не начнётся'}</span>
          </div>
        )}
        {order.status === 'DRIVER_EN_ROUTE' && order.driver?.location && (
          <DriverDistance km={distanceKm(order.driver.location, order.from)} />
        )}
        {order.status === 'DRIVER_ARRIVED' && (
          <div className="alert alert-success arrived" role="alert">
            <IconPin /> <b>{order.delivery ? 'Курьер приехал — передайте посылку' : 'Машина приехала — выходите!'}</b>
          </div>
        )}
        <WaitingTimer order={order} />
        <GuaranteeNote order={order} />
        {order.driver && driverPhone && order.status === 'DRIVER_ASSIGNED' && (
          <div className="alert alert-info">
            Демо: нажмите «Экран водителя» — во вкладке водителя примите заказ, потом «Я на месте», «Начать» и «Завершить».
          </div>
        )}

        <ShareTrip token={token} orderId={order.id} />

        {order.driver && order.status !== 'DRIVER_ASSIGNED' && (
          <Chat token={token} orderId={order.id} side="PASSENGER" canWrite={isActive(order.status)} delivery={!!order.delivery} />
        )}

        <StatusSteps status={order.status} delivery={!!order.delivery} />

        <div className="row between">
          <span className="muted">Стоимость (зафиксирована)</span>
          <b className="tabular" style={{ fontSize: 18 }}>{money(order.price, order.currency)}</b>
        </div>
        {(order.waiting?.fee ?? 0) > 0 && (
          <>
            <div className="row between small">
              <span className="muted">Платное ожидание</span>
              <span className="tabular">+{money(order.waiting!.fee, order.currency)}</span>
            </div>
            <div className="row between">
              <span className="muted">Итого</span>
              <b className="tabular" style={{ fontSize: 18 }}>{money(order.total ?? order.price, order.currency)}</b>
            </div>
          </>
        )}
      </div>
      <div className="panel-footer">
        {passengerCanCancel(order.status) ? (
          <button className="btn btn-danger btn-block" onClick={onCancel} disabled={busy}>Отменить заказ</button>
        ) : (
          <p className="small muted center">Поездку в пути отменить нельзя</p>
        )}
      </div>
    </>
  );
}

const PHONE = /^\+[0-9]{7,15}$/;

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
          <span className="xs muted" style={{ color: bad ? '#991b1b' : undefined }}>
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
      <div className="seg" role="tablist" aria-label="Кто поедет">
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
          {phoneBad && <span className="xs" style={{ color: '#991b1b', marginTop: -6 }}>Формат: + и 7–15 цифр</span>}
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
      {phoneBad && <span id="phone-err" className="xs" style={{ color: '#991b1b', marginTop: -6 }}>Формат: + и 7–15 цифр, например +996555123456</span>}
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
function ShareTrip({ token, orderId }: { token: string; orderId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function share() {
    setBusy(true);
    setNote(null);
    try {
      const link = `${location.origin}${(await api.shareOrder(token, orderId)).path}`;
      setUrl(link);
      if (navigator.share) {
        await navigator.share({ title: 'Моя поездка — Kampchatka Taksi', url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        setNote('Ссылка скопирована');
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
  return (
    <div className="stack gap-8" style={{ flexShrink: 0 }}>
      {url ? (
        <div className="share-box">
          <input className="input" readOnly value={url} aria-label="Ссылка на поездку" onFocus={(e) => e.target.select()} />
          <button className="btn btn-sm" onClick={() => void revoke()} disabled={busy}>Отозвать</button>
        </div>
      ) : (
        <button className="btn btn-block" onClick={() => void share()} disabled={busy}>
          <IconExternal size={16} /> Поделиться поездкой
        </button>
      )}
      {note && <span className="xs muted" role="status">{note}</span>}
    </div>
  );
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
  return (
    <div className="row between small" aria-live="polite">
      <span className="muted">До вас</span>
      <b className="tabular">{km < 0.1 ? 'меньше 100 м' : `${num(km, 1)} км · ≈ ${min} мин`}</b>
    </div>
  );
}

/** Варианты чаевых: в сомах и рублях разный масштаб цен. */
const TIP_OPTIONS: Record<string, number[]> = { KGS: [10, 20, 50], RUB: [50, 100, 200] };

function FinishedRide({ token, order, onNew }: { token: string; order: Order; onNew: () => void }) {
  const done = order.status === 'COMPLETED';
  const discount = order.guarantee?.discount ?? 0;
  return (
    <div className="stack gap-8" style={{ flexShrink: 0 }}>
      <div className={`alert ${done ? 'alert-success' : 'alert-warn'}`} style={{ alignItems: 'center' }}>
        <div className="grow stack gap-4">
          <b>{done ? `${order.delivery ? 'Доставлено' : 'Поездка завершена'} · ${money(order.total ?? order.price, order.currency)}` : 'Заказ отменён'}</b>
          {done && discount > 0 && (
            <span className="small">Гарантия подачи: машина опоздала — скидка {money(discount, order.currency)} за счёт сервиса.</span>
          )}
          {order.status === 'CANCELLED' && order.cancelledBy === 'SYSTEM' && (
            <span className="small">Водитель не найден за 5 минут — заказ отменён автоматически.</span>
          )}
        </div>
        <button className="btn btn-sm" onClick={onNew}>Новый заказ</button>
      </div>
      {done && <TipPicker token={token} order={order} />}
    </div>
  );
}

/** Чаевые KT: водителю целиком — без комиссии сервиса и доли парка. Один раз за поездку. */
function TipPicker({ token, order }: { token: string; order: Order }) {
  const [sent, setSent] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = (TIP_OPTIONS[order.currency] ?? [10, 20, 50]).filter((a) => a <= (order.total ?? order.price));
  async function send(amount: number) {
    if (busy || sent !== null) return;
    setBusy(true);
    setError(null);
    try {
      setSent((await api.tip(token, order.id, amount)).tip);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (sent !== null) {
    return <p className="small tip-thanks" role="status">Спасибо! {money(sent, order.currency)} получит водитель целиком — без комиссии.</p>;
  }
  return (
    <div className="tip-box">
      <span className="small"><b>Чаевые водителю</b> — 100% ему, сервис не берёт ни копейки</span>
      <div className="row wrap">
        {options.map((a) => (
          <button key={a} className="chip" onClick={() => void send(a)} disabled={busy}>+{money(a, order.currency)}</button>
        ))}
      </div>
      {error && <span className="xs" role="alert" style={{ color: '#991b1b' }}>{error}</span>}
    </div>
  );
}

function History({ items }: { items: Order[] }) {
  if (items.length === 0) return null;
  return (
    <details className="disclosure">
      <summary>Мои поездки ({items.length}) <IconChevronDown size={18} /></summary>
      <ul className="history" style={{ marginTop: 8 }}>
        {items.map((o) => (
          <li key={o.id}>
            <span className="stack">
              <span>{time(o.createdAt)}</span>
              <span className="xs muted">{STATUS_TEXT[o.status]}</span>
            </span>
            <b className="tabular">{money(o.total ?? o.price, o.currency)}</b>
          </li>
        ))}
      </ul>
    </details>
  );
}
