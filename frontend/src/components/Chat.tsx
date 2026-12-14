import { useEffect, useRef, useState } from 'react';
import { api, errorText, type ChatMessage, type ChatSide } from '../api/client';
import { IconChat, IconChevronDown, IconSend } from './icons';
import { usePolling } from './usePolling';

/** Готовые ответы — одним нажатием, чтобы водителю не печатать за рулём. */
export const QUICK_REPLIES: Record<ChatSide, string[]> = {
  PASSENGER: ['Выхожу', 'Буду через 5 минут', 'Подождите, пожалуйста', 'Я у входа', 'Где вы?'],
  DRIVER: ['Еду к вам', 'Буду через 2 минуты', 'Я на месте', 'Жду у входа', 'Не вижу вас — где вы стоите?'],
};

const PEER: Record<ChatSide, string> = { PASSENGER: 'водителю', DRIVER: 'пассажиру' };

/**
 * Чат заказа. Новые сообщения — опросом раз в 3 с (?after=id последнего), без повторной загрузки всей переписки.
 * canWrite=false — чат только для чтения (поездка завершена или отменена).
 */
export function Chat({ token, orderId, side, canWrite, delivery = false, open: openProp, onOpenChange, onUnread, bare = false }: {
  token: string; orderId: string; side: ChatSide; canWrite: boolean; delivery?: boolean;
  /** Управляемый режим: открытием командует внешняя кнопка (плитка «Чат»), а не своя шапка. */
  open?: boolean; onOpenChange?: (open: boolean) => void; onUnread?: (n: number) => void; bare?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (v: boolean) => { setOpenState(v); onOpenChange?.(v); };
  const [seen, setSeen] = useState(0);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(0);
  /** Переписка загружена хотя бы раз: до этого неизвестно, писал ли уже этот участник. */
  const [loaded, setLoaded] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  const append = (fresh: ChatMessage[]) => {
    const add = fresh.filter((m) => m.id > lastId.current);
    if (add.length === 0) return;
    lastId.current = add[add.length - 1].id;
    setMessages((prev) => [...prev, ...add]);
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;   // к последнему сообщению
    });
  };

  usePolling(async () => {
    try {
      append(await api.messages(token, side, orderId, lastId.current));
    } catch {
      // сеть моргнула — следующий опрос догонит
    } finally {
      setLoaded(true);
    }
  }, 3000);

  const incoming = messages.filter((m) => m.from !== side);
  /** Быстрые ответы — только для начала разговора: после первого своего сообщения не занимают место. */
  const showQuick = loaded && !messages.some((m) => m.from === side);
  const unread = open ? 0 : incoming.length - seen;
  const toggle = () => {
    setOpen(!open);
    setSeen(incoming.length);
  };
  if (open && seen !== incoming.length) setSeen(incoming.length);
  useEffect(() => { onUnread?.(unread); }, [unread]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function send(value: string) {
    const t = value.trim();
    if (!t || sending) return;   // повторный клик, пока идёт отправка, не шлёт дубль
    setSending(true);
    setError(null);
    try {
      append([await api.sendMessage(token, side, orderId, t)]);
      setText('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className={bare && !open ? 'chat chat-hidden' : 'chat'} aria-label={`Чат с ${side === 'PASSENGER' ? 'водителем' : 'пассажиром'}`}>
      {!bare && <button className="chat-toggle" onClick={toggle} aria-expanded={open}>
        <IconChat size={18} />
        <span className="grow">Написать {delivery ? (side === 'PASSENGER' ? 'курьеру' : 'отправителю') : PEER[side]}</span>
        {unread > 0 && <span className="chat-unread" aria-label={`новых сообщений: ${unread}`}>{unread}</span>}
        <IconChevronDown size={16} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
      </button>}
      {open && (
        <div className="chat-body">
          <ol className="chat-list" ref={listRef} aria-live="polite">
            {messages.length === 0 && <li className="xs muted chat-empty">Сообщений пока нет</li>}
            {messages.map((m) => (
              <li key={m.id} className={m.from === side ? 'chat-msg mine' : 'chat-msg'}>
                {m.text}
                <time className="chat-time">{new Date(m.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
              </li>
            ))}
          </ol>
          {error && <p className="xs chat-error" role="alert">{error}</p>}
          {canWrite ? (
            <>
              {showQuick && (
                <div className="chat-quick">
                  {QUICK_REPLIES[side].map((q) => (
                    <button key={q} className="chip chip-sm" onClick={() => void send(q)} disabled={sending}>{q}</button>
                  ))}
                </div>
              )}
              <form className="chat-form" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
                <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={500}
                  placeholder="Сообщение" aria-label="Текст сообщения" />
                <button className="btn btn-primary" type="submit" disabled={sending || !text.trim()} aria-label="Отправить">
                  <IconSend size={18} />
                </button>
              </form>
            </>
          ) : (
            <p className="xs muted">Поездка завершена — чат только для чтения.</p>
          )}
        </div>
      )}
    </section>
  );
}
