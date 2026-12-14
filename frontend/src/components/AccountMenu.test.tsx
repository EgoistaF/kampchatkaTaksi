import { fireEvent, render, screen } from '@testing-library/react';
import { AccountMenu } from './AccountMenu';

const base = { login: '+996555000001', role: 'Пассажир', onLogout: () => {}, onLogoutAll: () => {} };

describe('AccountMenu theme switch', () => {
  // риск: переключатель не передаёт выбор наверх — тема не меняется
  it('reports the chosen theme and marks the current one', () => {
    const onTheme = vi.fn();
    render(<AccountMenu account={{ ...base, theme: 'system', onTheme }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    expect(screen.getByRole('radio', { name: 'Авто' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Тёмная' }));
    expect(onTheme).toHaveBeenCalledWith('dark');
  });

  // риск: меню без темы (старые вызовы) ломается или показывает пустой переключатель
  it('hides the switch when theme props are absent', () => {
    render(<AccountMenu account={base} />);
    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});
