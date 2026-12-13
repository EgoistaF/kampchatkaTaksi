/**
 * Уведомление пассажира «машина приехала»: звук, системное уведомление (если разрешено) и мигающий
 * заголовок вкладки — пассажир мог переключиться на другую вкладку или приложение.
 */
export function askNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission();
  }
}

export function notifyPassenger(title: string, body: string) {
  beep();
  if ('vibrate' in navigator) navigator.vibrate?.([200, 100, 200]);
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    new Notification(title, { body, tag: 'kt-order' });
  }
  flashTitle(title);
}

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch {
    // звук недоступен (нет AudioContext или браузер запретил без жеста) — остальные сигналы работают
  }
}

let flashTimer: ReturnType<typeof setInterval> | undefined;

function flashTitle(text: string) {
  const original = document.title.startsWith('🔔') ? document.title.split(' · ').slice(1).join(' · ') : document.title;
  clearInterval(flashTimer);
  let on = false;
  flashTimer = setInterval(() => {
    on = !on;
    document.title = on ? `🔔 ${text} · ${original}` : original;
  }, 1000);
  const stop = () => {
    if (document.hidden) return;
    clearInterval(flashTimer);
    document.title = original;
    document.removeEventListener('visibilitychange', stop);
  };
  document.addEventListener('visibilitychange', stop);
  setTimeout(stop, 15000);
}
