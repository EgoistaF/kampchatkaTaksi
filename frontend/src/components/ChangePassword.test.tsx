import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangePassword, newPasswordError } from './ChangePassword';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

function fill(current: string, next: string, repeat = next) {
  fireEvent.change(screen.getByLabelText('Текущий пароль'), { target: { value: current } });
  fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Новый пароль ещё раз'), { target: { value: repeat } });
  fireEvent.click(screen.getByRole('button', { name: 'Сменить пароль' }));
}

describe('newPasswordError', () => {
  // те же границы, что у backend: 8–72 символа и ≤ 72 байт UTF-8 (кириллица — 2 байта)
  it('mirrors backend limits', () => {
    expect(newPasswordError('old-pass-1', '1234567', '1234567')).toMatch(/не короче 8/);
    expect(newPasswordError('old-pass-1', '12345678', '12345678')).toBeNull();
    expect(newPasswordError('old-pass-1', 'я'.repeat(37), 'я'.repeat(37))).toMatch(/72 байт/);
    expect(newPasswordError('same-pass', 'same-pass', 'same-pass')).toMatch(/совпадает с текущим/);
    expect(newPasswordError('old-pass-1', 'new-pass-1', 'new-pass-2')).toMatch(/не совпадают/);
  });
});

describe('ChangePassword', () => {
  /** Риск: после смены пароля вкладка остаётся со старым (отозванным) токеном и разлогинивается. */
  it('sends both passwords and hands over the new token', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ accessToken: 'new', tokenType: 'Bearer', expiresAt: '2030-01-01T00:00:00Z', role: 'DRIVER' })));
    vi.stubGlobal('fetch', fetchMock);
    const onChanged = vi.fn();
    render(<ChangePassword token="old" onChanged={onChanged} />);
    fill('old-pass-1', 'new-pass-1');
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'new' })));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/password');
    expect(JSON.parse(init.body as string)).toEqual({ currentPassword: 'old-pass-1', newPassword: 'new-pass-1' });
    expect(screen.getByRole('status')).toHaveTextContent('Пароль изменён');
    expect(screen.getByLabelText('Текущий пароль')).toHaveValue('');   // пароли не остаются в форме
  });

  it('does not call the server when the form is invalid', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ChangePassword token="old" onChanged={() => {}} />);
    fill('old-pass-1', 'new-pass-1', 'other-pass');
    expect(screen.getByRole('alert')).toHaveTextContent('не совпадают');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the server error for a wrong current password', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ code: 'INVALID_CURRENT_PASSWORD', detail: 'Текущий пароль неверный' }, 403))));
    const onChanged = vi.fn();
    render(<ChangePassword token="old" onChanged={onChanged} />);
    fill('wrong-pass', 'new-pass-1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Текущий пароль неверный');
    expect(onChanged).not.toHaveBeenCalled();
  });

  /** Риск двойной отправки: второй запрос пришёл бы уже с отозванным токеном. */
  it('ignores a second submit while the first is in flight', async () => {
    let resolve: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((r) => { resolve = r; }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ChangePassword token="old" onChanged={() => {}} />);
    fill('old-pass-1', 'new-pass-1');
    fireEvent.submit(screen.getByRole('form', { name: 'Смена пароля' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolve(json({ accessToken: 'new', tokenType: 'Bearer', expiresAt: '2030-01-01T00:00:00Z', role: 'DRIVER' }));
    await screen.findByRole('status');
  });
});
