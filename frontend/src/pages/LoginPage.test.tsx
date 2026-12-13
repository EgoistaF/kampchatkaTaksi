import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from './LoginPage';

afterEach(() => vi.unstubAllGlobals());

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('LoginPage', () => {
  it('logs in and passes token and role up', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      accessToken: 'tok', tokenType: 'Bearer', expiresAt: '2099-01-01T00:00:00Z', role: 'DRIVER',
    }), { status: 200 })));
    const onLogin = vi.fn();
    render(<LoginPage onLogin={onLogin} />);
    fill('Телефон', '+996700000001');
    fill('Пароль', 'demo-driver-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await waitFor(() => expect(onLogin).toHaveBeenCalledWith('tok', 'DRIVER', '2099-01-01T00:00:00Z', '+996700000001'));
  });

  it('shows server error text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: 401, code: 'INVALID_CREDENTIALS', detail: 'Неверный телефон или пароль',
    }), { status: 401 })));
    render(<LoginPage onLogin={vi.fn()} />);
    fill('Телефон', '+996700000001');
    fill('Пароль', 'wrong');
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Неверный телефон или пароль');
  });

  /** Риск: на неверный формат телефона тратится запрос (и попытка из лимита 5 неудач). */
  it('validates phone format before sending', () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    render(<LoginPage onLogin={vi.fn()} />);
    fill('Телефон', '0555123456');
    fill('Пароль', 'x');
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    expect(screen.getByRole('alert')).toHaveTextContent('E.164');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  /** Риск: двойной клик по «Зарегистрироваться» — второй запрос получает 409 PHONE_TAKEN. */
  it('sends one request on double submit', async () => {
    let resolve: (r: Response) => void = () => {};
    const fetchFn = vi.fn().mockReturnValue(new Promise<Response>((r) => { resolve = r; }));
    vi.stubGlobal('fetch', fetchFn);
    render(<LoginPage onLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Регистрация пассажира' }));
    fill('Имя', 'Айгуль');
    fill('Телефон', '+996555123456');
    fill('Пароль', 'password-1');
    const submit = screen.getByRole('button', { name: 'Зарегистрироваться' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Подождите…' })).toBeDisabled();
    resolve(new Response(JSON.stringify({ passengerId: 1, accessToken: 't', tokenType: 'Bearer', expiresAt: '2099-01-01T00:00:00Z' }), { status: 201 }));
    await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
  });
});
