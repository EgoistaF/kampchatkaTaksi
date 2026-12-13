import { Component, type ReactNode } from 'react';

/** Ошибка в отрисовке не должна оставлять белый экран: показываем, что случилось, и даём перезагрузить. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ maxWidth: 520, paddingTop: 80 }}>
        <div className="card card-pad stack gap-12" role="alert">
          <h2>Что-то пошло не так</h2>
          <p className="muted small">{this.state.error.message}</p>
          <button className="btn btn-primary" onClick={() => location.reload()}>Перезагрузить страницу</button>
        </div>
      </div>
    );
  }
}
