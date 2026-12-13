import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusSteps } from './StatusSteps';

describe('StatusSteps', () => {
  it('marks passed steps and current step', () => {
    render(<StatusSteps status="DRIVER_EN_ROUTE" />);
    expect(screen.getByText('Водитель едет к вам')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Ищем водителя')).toHaveClass('done');
    expect(screen.getByText('В пути')).not.toHaveClass('done');
  });

  /** Регрессия: водитель видел шаги от лица пассажира («Водитель едет к вам»). */
  it('speaks to the driver on the driver screen', () => {
    render(<StatusSteps status="DRIVER_EN_ROUTE" forDriver />);
    expect(screen.getByText('Едете к пассажиру')).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByText('Водитель едет к вам')).not.toBeInTheDocument();
  });

  it('shows cancelled order as a badge', () => {
    render(<StatusSteps status="CANCELLED" />);
    expect(screen.getByText('Заказ отменён')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
