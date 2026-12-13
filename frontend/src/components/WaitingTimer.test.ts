import { describe, expect, it } from 'vitest';
import { waitingNow } from './WaitingTimer';

/** Формула на экране должна совпадать с backend (WaitingFeeTest), иначе пассажир увидит одну сумму, а заплатит другую. */
describe('waitingNow', () => {
  const at = '2026-12-08T08:00:00Z';
  const t = (s: number) => Date.parse(at) + s * 1000;
  it('counts free time down, then started paid minutes', () => {
    expect(waitingNow(at, 2, 3.7, t(30))).toMatchObject({ freeLeft: 90, paidMinutes: 0, fee: 0 });
    expect(waitingNow(at, 2, 3.7, t(120))).toMatchObject({ freeLeft: 0, paidMinutes: 0, fee: 0 });
    expect(waitingNow(at, 2, 3.7, t(121))).toMatchObject({ paidMinutes: 1, fee: 4 });
    expect(waitingNow(at, 2, 3.7, t(270))).toMatchObject({ paidMinutes: 3, fee: 11 });
  });
});
