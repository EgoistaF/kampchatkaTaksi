import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chat } from './Chat';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('Chat', () => {
  /** Входящее сообщение видно счётчиком, быстрый ответ уходит одним нажатием на нужный путь. */
  it('shows unread count and sends a quick reply', async () => {
    const posts: { url: string; body: string }[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push({ url, body: init.body as string });
        return Promise.resolve(json({ id: 2, from: 'PASSENGER', text: 'Выхожу', createdAt: '2026-12-08T08:00:00Z' }, 201));
      }
      return Promise.resolve(json(url.endsWith('after=0') ? [{ id: 1, from: 'DRIVER', text: 'Я на месте', createdAt: '2026-12-08T07:59:00Z' }] : []));
    }));
    render(<Chat token="t" orderId="o1" side="PASSENGER" canWrite />);
    expect(await screen.findByLabelText('новых сообщений: 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Написать водителю/ }));
    expect(screen.getByText('Я на месте')).toBeInTheDocument();
    expect(screen.queryByLabelText(/новых сообщений/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Выхожу' }));
    await waitFor(() => expect(posts).toEqual([{ url: '/api/v1/orders/o1/messages', body: '{"text":"Выхожу"}' }]));
    // после первого своего сообщения быстрые ответы пропадают: остаётся только отправленное сообщение
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Буду через 5 минут' })).not.toBeInTheDocument());
    expect(screen.getAllByText('Выхожу')).toHaveLength(1);
  });

  /** Переписка уже была (вкладку открыли заново) — быстрые ответы не показываются; входящее их не скрывает. */
  it('hides quick replies when own messages already exist', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(url.endsWith('after=0')
      ? [{ id: 1, from: 'DRIVER', text: 'Еду к вам', createdAt: '2026-12-08T07:58:00Z' }] : []))));
    const { unmount } = render(<Chat token="t" orderId="o1" side="PASSENGER" canWrite />);
    fireEvent.click(screen.getByRole('button', { name: /Написать водителю/ }));
    expect(await screen.findByText('Еду к вам')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Выхожу' })).toBeInTheDocument();   // только входящее — фразы на месте
    unmount();

    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(url.endsWith('after=0')
      ? [{ id: 1, from: 'PASSENGER', text: 'Выхожу', createdAt: '2026-12-08T07:58:00Z' }] : []))));
    render(<Chat token="t" orderId="o1" side="PASSENGER" canWrite />);
    fireEvent.click(screen.getByRole('button', { name: /Написать водителю/ }));
    await waitFor(() => expect(document.querySelector('.chat-msg.mine')).toHaveTextContent('Выхожу'));
    expect(screen.queryByRole('button', { name: 'Буду через 5 минут' })).not.toBeInTheDocument();
  });

  it('is read-only after the ride', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json([]))));
    render(<Chat token="t" orderId="o1" side="DRIVER" canWrite={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Написать пассажиру/ }));
    expect(screen.getByText(/только для чтения/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Текст сообщения')).not.toBeInTheDocument();
  });
});
