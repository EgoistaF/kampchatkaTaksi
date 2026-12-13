import type { OrderStatus } from './api/types';

const CURRENCY: Record<string, string> = { KGS: 'сом', RUB: '₽' };

export function money(amount: number, currency: string): string {
  const n = amount.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${n} ${CURRENCY[currency] ?? currency}`;
}

export function num(n: number, digits = 2): string {
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits });
}

export const STATUS_TEXT: Record<OrderStatus, string> = {
  SEARCHING: 'Ищем водителя',
  DRIVER_ASSIGNED: 'Водитель назначен, ждём подтверждения',
  DRIVER_EN_ROUTE: 'Водитель едет к вам',
  DRIVER_ARRIVED: 'Водитель на месте',
  IN_PROGRESS: 'В пути',
  COMPLETED: 'Поездка завершена',
  CANCELLED: 'Заказ отменён',
};

/** Те же статусы глазами водителя. */
export const DRIVER_STATUS_TEXT: Record<OrderStatus, string> = {
  SEARCHING: 'Заказ создан',
  DRIVER_ASSIGNED: 'Вам предложен заказ',
  DRIVER_EN_ROUTE: 'Едете к пассажиру',
  DRIVER_ARRIVED: 'Ждёте пассажира',
  IN_PROGRESS: 'Везёте пассажира',
  COMPLETED: 'Поездка завершена',
  CANCELLED: 'Заказ отменён',
};

/** Порядок шагов поездки для индикатора прогресса. */
export const STATUS_STEPS: OrderStatus[] = [
  'SEARCHING',
  'DRIVER_ASSIGNED',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'IN_PROGRESS',
  'COMPLETED',
];

export function isActive(status: OrderStatus): boolean {
  return status !== 'COMPLETED' && status !== 'CANCELLED';
}

/** Пассажир может отменить до начала поездки (IN_PROGRESS отменить нельзя — 409 на сервере). */
export function passengerCanCancel(status: OrderStatus): boolean {
  return ['SEARCHING', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED'].includes(status);
}

export const DRIVER_STATUS_RU = { OFFLINE: 'Не на линии', FREE: 'На линии · свободен', BUSY: 'На заказе' } as const;

/** Короткий заголовок статуса для карточки поездки пассажира. */
export const PASSENGER_HEADLINE: Record<OrderStatus, { title: string; hint: string; icon: 'search' | 'hand' | 'car' | 'pin' | 'route' | 'check' | 'x' }> = {
  SEARCHING: { title: 'Ищем водителя', hint: 'Диспетчер подбирает машину каждые 5 секунд', icon: 'search' },
  DRIVER_ASSIGNED: { title: 'Водитель найден', hint: 'Ждём, пока водитель подтвердит заказ', icon: 'hand' },
  DRIVER_EN_ROUTE: { title: 'Водитель едет к вам', hint: 'Машина на карте — следите за ней', icon: 'car' },
  DRIVER_ARRIVED: { title: 'Водитель на месте', hint: 'Выходите — вас ждут', icon: 'pin' },
  IN_PROGRESS: { title: 'Вы в пути', hint: 'Хорошей поездки!', icon: 'route' },
  COMPLETED: { title: 'Поездка завершена', hint: 'Спасибо, что выбрали Kampchatka Taksi', icon: 'check' },
  CANCELLED: { title: 'Заказ отменён', hint: '', icon: 'x' },
};

/** Расстояние по прямой, км (формула гаверсинусов) — для подсказки водителю. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function time(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—';
}

/** Оставшиеся секунды до момента iso (не меньше 0). */
export function secondsLeft(iso: string, now = Date.now()): number {
  return Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
}

/** Тариф «Доставка» (V14): тот же движок заказа, свои тексты статусов. */
export const DELIVERY_TARIFF = 'DELIVERY';

export const DELIVERY_HEADLINE: Record<OrderStatus, { title: string; hint: string }> = {
  SEARCHING: { title: 'Ищем курьера', hint: 'Подбираем ближайшего курьера на машине' },
  DRIVER_ASSIGNED: { title: 'Курьер найден', hint: 'Ждём, пока курьер подтвердит заказ' },
  DRIVER_EN_ROUTE: { title: 'Курьер едет за посылкой', hint: 'Машина на карте — подготовьте посылку' },
  DRIVER_ARRIVED: { title: 'Курьер на месте', hint: 'Передайте посылку курьеру' },
  IN_PROGRESS: { title: 'Курьер везёт посылку', hint: 'Получатель увидит курьера по адресу Б' },
  COMPLETED: { title: 'Доставлено', hint: 'Посылка у получателя' },
  CANCELLED: { title: 'Доставка отменена', hint: '' },
};

/** Шаги статуса для доставки: пассажиру — от лица отправителя, курьеру — про посылку. */
export const DELIVERY_STATUS_TEXT: Record<OrderStatus, string> = {
  SEARCHING: 'Ищем курьера',
  DRIVER_ASSIGNED: 'Курьер назначен, ждём подтверждения',
  DRIVER_EN_ROUTE: 'Курьер едет за посылкой',
  DRIVER_ARRIVED: 'Курьер на месте отправки',
  IN_PROGRESS: 'Посылка в пути',
  COMPLETED: 'Доставлено',
  CANCELLED: 'Доставка отменена',
};

export const COURIER_STATUS_TEXT: Record<OrderStatus, string> = {
  SEARCHING: 'Заказ создан',
  DRIVER_ASSIGNED: 'Вам предложена доставка',
  DRIVER_EN_ROUTE: 'Едете за посылкой',
  DRIVER_ARRIVED: 'Ждёте отправителя',
  IN_PROGRESS: 'Везёте посылку',
  COMPLETED: 'Доставлено',
  CANCELLED: 'Доставка отменена',
};

/** Название тарифа для подписи («DELIVERY» → «Доставка»); неизвестный код показываем как есть. */
export const TARIFF_LABEL: Record<string, string> = {
  ECONOM: 'Эконом', COMFORT: 'Комфорт', COMFORT_PLUS: 'Комфорт+', BUSINESS: 'Бизнес', MINIVAN: 'Минивэн', DELIVERY: 'Доставка',
};
export const tariffLabel = (code: string | null | undefined) => (code ? TARIFF_LABEL[code] ?? code : '—');

/** Автоуслуги KT (V19, только Бишкек). Помощь на дороге — один тариф ROADHELP с видом помощи. */
export type CarServiceKind = 'SOBER' | 'JUMP_START' | 'FUEL' | 'TIRE' | 'TOW';
export const CAR_SERVICES: { kind: CarServiceKind; tariff: string; title: string; hint: string }[] = [
  { kind: 'SOBER', tariff: 'SOBER', title: 'Трезвый водитель', hint: 'Отвезёт вас на вашей машине' },
  { kind: 'JUMP_START', tariff: 'ROADHELP', title: 'Запуск', hint: 'Сел аккумулятор' },
  { kind: 'FUEL', tariff: 'ROADHELP', title: 'Бензин', hint: 'Привезём топливо' },
  { kind: 'TIRE', tariff: 'ROADHELP', title: 'Колесо', hint: 'Подкачаем или поменяем' },
  { kind: 'TOW', tariff: 'TOW', title: 'Эвакуатор', hint: 'Отвезём машину' },
];
export const HELP_LABEL: Record<string, string> = { JUMP_START: 'запуск двигателя', FUEL: 'доставка бензина', TIRE: 'помощь с колесом' };
export const CAR_TARIFFS = new Set(['SOBER', 'ROADHELP', 'TOW']);

/** Тексты статусов автоуслуг для пассажира. */
export const CAR_HEADLINE: Record<string, Partial<Record<OrderStatus, { title: string; hint: string }>>> = {
  SOBER: {
    SEARCHING: { title: 'Ищем трезвого водителя', hint: 'Подбираем ближайшего водителя с правами' },
    DRIVER_EN_ROUTE: { title: 'Водитель едет к вашей машине', hint: 'Приготовьте ключи и документы' },
    DRIVER_ARRIVED: { title: 'Водитель у машины', hint: 'Передайте ключи — он сядет за руль' },
    IN_PROGRESS: { title: 'Едете на своей машине', hint: 'За рулём трезвый водитель KT' },
  },
  ROADHELP: {
    SEARCHING: { title: 'Ищем помощь', hint: 'Подбираем ближайшего мастера' },
    DRIVER_EN_ROUTE: { title: 'Помощь едет', hint: 'Оставайтесь у машины, включите аварийку' },
    DRIVER_ARRIVED: { title: 'Мастер на месте', hint: 'Покажите, что случилось' },
    IN_PROGRESS: { title: 'Мастер работает', hint: 'Обычно это занимает 10–20 минут' },
    COMPLETED: { title: 'Готово', hint: 'Счастливого пути!' },
  },
  TOW: {
    SEARCHING: { title: 'Ищем эвакуатор', hint: 'Подбираем ближайший эвакуатор' },
    DRIVER_EN_ROUTE: { title: 'Эвакуатор едет', hint: 'Оставайтесь у машины' },
    DRIVER_ARRIVED: { title: 'Эвакуатор на месте', hint: 'Машину грузят' },
    IN_PROGRESS: { title: 'Машину везут', hint: 'Встречайте в точке Б' },
    COMPLETED: { title: 'Машина доставлена', hint: '' },
  },
};
