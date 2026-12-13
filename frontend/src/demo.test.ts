import { describe, expect, it } from 'vitest';
import { demoDriverFromHash, demoDriverPhone } from './demo';

describe('demo accounts', () => {
  it('maps a demo driver name from an order to its login', () => {
    expect(demoDriverPhone('Демо Бишкек 2')).toBe('+996700000002');
    expect(demoDriverPhone('Демо Водитель 3')).toBe('+79000000003');
    expect(demoDriverPhone('Асан Касымов')).toBeNull();
    expect(demoDriverPhone(null)).toBeNull();
  });

  /** Риск: из адреса вкладки можно подставить любой телефон и пароль демо-водителя ушёл бы к чужой учётке. */
  it('accepts only demo phones from the tab address', () => {
    expect(demoDriverFromHash('#driver=%2B996700000001')).toBe('+996700000001');
    expect(demoDriverFromHash('#driver=%2B996555123456')).toBeNull();
    expect(demoDriverFromHash('#driver=%2B70000000000')).toBeNull();
    expect(demoDriverFromHash('')).toBeNull();
  });
});

describe('demo drivers 10–12 (car services)', () => {
  it('builds 12-digit Bishkek phones', () => {
    expect(demoDriverPhone('Демо Бишкек 1')).toBe('+996700000001');
    expect(demoDriverPhone('Демо Бишкек 12')).toBe('+996700000012');
    expect(demoDriverPhone('Демо Водитель 10')).toBeNull();
    expect(demoDriverFromHash('#driver=%2B996700000011')).toBe('+996700000011');
  });
});
