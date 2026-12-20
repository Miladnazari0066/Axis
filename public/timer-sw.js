// Lightweight AXIS Timer Notification Service Worker
// Handles active background timer notifications and completion alerts without interfering with asset caching.

let scheduledTimerId = null;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SHOW_ACTIVE_TIMER') {
    event.waitUntil(
      self.registration.showNotification(data.title || 'تایمر AXIS فعال است', {
        body: data.body || 'شمارش معکوس در پس‌زمینه ادامه دارد.',
        tag: 'axis-active-timer',
        renotify: false,
        silent: true,
        requireInteraction: true,
        data: { kind: 'active' },
      })
    );
    return;
  }

  if (data.type === 'SCHEDULE_TIMER_COMPLETE') {
    if (scheduledTimerId !== null) {
      clearTimeout(scheduledTimerId);
      scheduledTimerId = null;
    }
    const delayMs = Math.max(0, Number(data.delayMs) || 0);
    // Schedule best-effort completion alert if SW stays alive while tab is backgrounded
    if (delayMs > 0 && delayMs <= 4 * 60 * 60 * 1000) {
      scheduledTimerId = setTimeout(async () => {
        scheduledTimerId = null;
        try {
          const existing = await self.registration.getNotifications({ tag: 'axis-active-timer' });
          existing.forEach((n) => n.close());
        } catch {
          // Ignore
        }
        await self.registration.showNotification(data.title || '⏰ زمان تایمر به پایان رسید!', {
          body: data.body || 'تایمر AXIS تمام شد.',
          tag: 'axis-timer-complete',
          renotify: true,
          requireInteraction: true,
          vibrate: [240, 120, 240, 120, 420],
          data: { kind: 'complete' },
        });
      }, delayMs);
    }
    return;
  }

  if (data.type === 'SHOW_TIMER_COMPLETE') {
    if (scheduledTimerId !== null) {
      clearTimeout(scheduledTimerId);
      scheduledTimerId = null;
    }
    event.waitUntil(
      (async () => {
        try {
          const existing = await self.registration.getNotifications({ tag: 'axis-active-timer' });
          existing.forEach((n) => n.close());
        } catch {
          // Ignore
        }
        await self.registration.showNotification(data.title || '⏰ زمان تایمر به پایان رسید!', {
          body: data.body || 'تایمر AXIS تمام شد.',
          tag: 'axis-timer-complete',
          renotify: true,
          requireInteraction: true,
          vibrate: [240, 120, 240, 120, 420],
          data: { kind: 'complete' },
        });
      })()
    );
    return;
  }

  if (data.type === 'CLEAR_TIMER_NOTIFICATIONS') {
    if (scheduledTimerId !== null) {
      clearTimeout(scheduledTimerId);
      scheduledTimerId = null;
    }
    event.waitUntil(
      (async () => {
        try {
          const active = await self.registration.getNotifications({ tag: 'axis-active-timer' });
          active.forEach((n) => n.close());
        } catch {
          // Ignore
        }
      })()
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
      return undefined;
    })
  );
});
