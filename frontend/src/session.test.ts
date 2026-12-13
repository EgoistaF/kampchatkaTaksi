import { beforeEach, describe, expect, it } from 'vitest';
import { clearSession, loadSession, saveSession } from './session';

describe('session', () => {
  beforeEach(() => sessionStorage.clear());

  it('restores a valid session', () => {
    saveSession({ token: 't', role: 'DRIVER', expiresAt: '2099-01-01T00:00:00Z', login: '+996700000001' });
    expect(loadSession()?.role).toBe('DRIVER');
  });

  /** Риск: после истечения токена интерфейс показывает экран роли и все запросы падают с 401. */
  it('drops an expired session', () => {
    saveSession({ token: 't', role: 'PASSENGER', expiresAt: '2020-01-01T00:00:00Z', login: 'x' });
    expect(loadSession()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('drops corrupted data', () => {
    sessionStorage.setItem('taksi.session', '{not json');
    expect(loadSession()).toBeNull();
  });

  it('clears on logout', () => {
    saveSession({ token: 't', role: 'ADMIN', expiresAt: '2099-01-01T00:00:00Z', login: 'a' });
    clearSession();
    expect(loadSession()).toBeNull();
  });
});
