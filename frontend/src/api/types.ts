// Типы ответов backend (см. *Dtos.java). Денежные суммы приходят числами JSON (BigDecimal).

export type Role = 'PASSENGER' | 'DRIVER' | 'ADMIN';

export interface Point {
  lat: number;
  lon: number;
}

export interface TokenResponse {
  accessToken: string;
  tokenType: string;
  expiresAt: string;
  role: Role;
}

export interface RegisterResponse {
  passengerId: number;
  accessToken: string;
  tokenType: string;
  expiresAt: string;
}

export interface MeResponse {
  accountId: number;
  role: Role;
  passengerId: number | null;
  driverId: number | null;
}

export interface City {
  code: string;
  name: string;
  currency: string;
  serviceArea: { minLat: number; maxLat: number; minLon: number; maxLon: number };
}

export interface Tariff {
  city: string;
  code: string;
  name: string;
  currency: string;
  supplyPrice: number;
  pricePerMin: number;
  pricePerKm: number;
  longPickupFee: number;
  /** Услуга в одной точке (помощь на дороге) — точка Б не нужна. */
  pointService?: boolean;
}

export interface TariffOption {
  city: string;
  code: string;
  name: string;
  currency: string;
  price: number;
}

export interface TariffCatalog {
  tariffs: Tariff[];
  options: TariffOption[];
}

export interface Quote {
  id: string;
  city: string;
  tariff: string;
  from: Point;
  to: Point;
  distanceKm: number;
  durationMin: number;
  surge: { pins: number; freeCars: number; k: number };
  pickup: { distanceKm: number; etaMin: number; longPickup: boolean } | null;
  options: string[];
  breakdown: { supply: number; longPickupFee: number; ride: number; options: number; totalExact: number };
  total: number;
  currency: string;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
}

export type OrderStatus =
  | 'SEARCHING'
  | 'DRIVER_ASSIGNED'
  | 'DRIVER_EN_ROUTE'
  | 'DRIVER_ARRIVED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export interface Order {
  id: string;
  status: OrderStatus;
  quoteId: string;
  city: string;
  tariff: string;
  from: Point;
  to: Point;
  price: number;
  currency: string;
  options: string[];
  driver: { id: number; name: string; tariff: string; location: Point | null; car?: Car | null } | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  /** Ожидание у точки А; null, пока водитель не на месте. Необязательно — старый backend поле не отдаёт. */
  waiting?: Waiting | null;
  /** К оплате: price + waiting.fee. */
  total?: number;
  /** Посылка (тариф DELIVERY); null — поездка такси. */
  delivery?: Delivery | null;
  /** Кто поедет, если заказали для другого человека. */
  rider?: Rider | null;
  /** Посадка защищена PIN-кодом. */
  pinRequired?: boolean;
  /** PIN — только в ответах заказчику; водителю null. */
  boardingPin?: string | null;
  /** Машина клиента для автоуслуг (трезвый водитель, помощь на дороге, эвакуатор). */
  clientCar?: ClientCar | null;
  /** Поездка на время: когда подать машину и когда начнётся поиск водителя. */
  scheduledAt?: string | null;
  searchFrom?: string | null;
  /** Гарантия подачи: срок и начисленная скидка. */
  guarantee?: { pickupDeadline: string; discount: number } | null;
}

/** Поездка по ссылке «поделиться» — без телефонов, цены и PIN. */
export interface SharedTrip {
  status: OrderStatus;
  city: string;
  from: Point;
  to: Point;
  driverName: string | null;
  car: Car | null;
  driverLocation: Point | null;
  riderName: string | null;
  delivery: boolean;
  updatedAt: string;
}

export type HelpType = 'JUMP_START' | 'FUEL' | 'TIRE';

export interface ClientCar {
  model: string;
  plate: string;
  transmission?: 'AUTO' | 'MANUAL' | null;
  helpType?: HelpType | null;
}

export interface Rider {
  name: string;
  phone: string;
}

export interface Delivery {
  item: string;
  recipientName: string;
  recipientPhone: string;
  comment: string | null;
}

/** Машина водителя (V15); у старых записей может не быть. */
export interface Car {
  model: string | null;
  color: string | null;
  plate: string | null;
}

export interface Waiting {
  arrivedAt: string;
  freeMinutes: number;
  ratePerMinute: number;
  /** Начислено при начале поездки; до этого 0. */
  fee: number;
}

export interface OrderPage {
  items: Order[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export type DriverStatus = 'OFFLINE' | 'FREE' | 'BUSY';

export interface DriverProfile {
  id: number;
  name: string;
  city: string;
  tariff: string;
  status: DriverStatus;
  lat: number | null;
  lon: number | null;
  /** машина водителя; null — не указана. Нет у старых версий backend. */
  car?: Car | null;
}

/** GET /passenger/me — профиль владельца токена. */
export interface PassengerProfile {
  id: number;
  name: string;
  phone: string;
  createdAt: string;
}

export interface SettlementItem {
  name: string;
  calculation: string;
  amount: number;
  sharePercent: number;
}

export interface Settlement {
  orderId: string | null;
  currency: string;
  amount: number;
  items: SettlementItem[];
  driverNet: number;
  driverSharePercent: number;
  createdAt: string | null;
  /** Скидка пассажиру по гарантии подачи — оплачена из комиссии сервиса. */
  guaranteeDiscount?: number;
  /** Чаевые — водителю целиком. */
  tip?: number;
}

export interface EarningsTotals {
  currency: string;
  rides: number;
  revenue: number;
  serviceFees: number;
  parkFees: number;
  incomeTax: number;
  socialFees: number;
  fuelCost: number;
  driverNet: number;
  tips?: number;
}

export interface Earnings {
  driverId: number;
  from: string;
  to: string;
  totals: EarningsTotals[];
}

export interface DispatchReport {
  startedAt: string;
  offersExpired: number;
  ordersConsidered: number;
  driversConsidered: number;
  assigned: number;
  conflicts: number;
  ordersCancelled: number;
  groups: {
    city: string;
    tariff: string;
    orders: number;
    drivers: number;
    assignments: { orderId: string; driverId: number; pickupMin: number }[];
    totalPickupMin: number;
    greedyTotalPickupMin: number;
    optimalMatches: number;
    greedyMatches: number;
    conflicts: number;
  }[];
}

export interface DriverAccount {
  accountId: number;
  driverId: number;
  login: string;
}
