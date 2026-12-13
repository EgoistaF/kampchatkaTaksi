import { useEffect, useRef } from 'react';

/**
 * Вызывает fn сразу и затем каждые intervalMs, пока enabled. Следующий вызов — только после завершения
 * предыдущего: медленный сервер не накапливает параллельные запросы.
 */
export function usePolling(fn: () => Promise<void>, intervalMs: number, enabled = true) {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        await fnRef.current();
      } finally {
        if (!stopped) {
          timer = setTimeout(tick, intervalMs);
        }
      }
    };
    void tick();
    return () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [intervalMs, enabled]);
}
