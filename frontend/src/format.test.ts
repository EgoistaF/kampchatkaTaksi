import { describe, expect, it } from 'vitest';
import type { OrderStatus } from './api/types';
import { isActive, money, passengerCanCancel, secondsLeft } from './format';

describe('format', () => {
  /** Должно совпадать с backend: IN_PROGRESS отменить нельзя (409), завершённые и отменённые — тоже. */
  it('passenger can cancel only before the ride starts', () => {
    const all: OrderStatus[] = ['SEARCHING', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
    expect(all.filter(passengerCanCancel)).toEqual(['SEARCHING', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED']);
    expect(all.filter(isActive)).toEqual(['SEARCHING', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS']);
  });

  it('formats money with currency of the city', () => {
    expect(money(699, 'RUB')).toMatch(/699\s₽/);
    expect(money(116, 'KGS')).toMatch(/116\sсом/);
  });

  it('quote countdown never goes negative', () => {
    expect(secondsLeft('2026-01-01T00:05:00Z', Date.parse('2026-01-01T00:00:00Z'))).toBe(300);
    expect(secondsLeft('2026-01-01T00:00:00Z', Date.parse('2026-01-01T00:10:00Z'))).toBe(0);
  });
});
