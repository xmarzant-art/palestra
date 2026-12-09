const CACHE_NAME = 'ironlog-gym-v6';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './js/supabaseConfig.js',
  './js/cloud.js',
  './js/store.js',
  './js/utils.js',
  './js/timer.js',
  './js/charts.js',
  './js/excel.js',
  './js/views/authModal.js',
  './js/views/dashboard.js',
  './js/views/schedule.js',
  './js/views/routines.js',
  './js/views/workout.js',
  './js/views/history.js',
  './js/views/progress.js',
  './js/views/exercises.js',
  './js/views/dataModal.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Network-first when online (always fresh updates), automatic cache fallback when offline
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

/* =========================================================
   Background Rest Timer Notifications (Lock Screen + Alert)
   ========================================================= */
let scheduledTimerId = null;

async function closeRestNotifications() {
  try {
    const list = await self.registration.getNotifications({ tag: 'ironlog-rest-timer' });
    for (const n of list) n.close();
  } catch (_) {}
}

async function showRestFinishedNotification(exerciseName = '') {
  try {
    await self.registration.showNotification('⏱ Recupero terminato!', {
      body: exerciseName
        ? `Pronto per la prossima serie di ${exerciseName}`
        : 'Pronto per la prossima serie!',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'ironlog-rest-timer',
      renotify: true,
      vibrate: [250, 100, 250, 100, 350],
      requireInteraction: false,
      silent: false
    });
  } catch (_) {}
}

self.addEventListener('message', (event) => {
  const data = event.data || {};

  if (data.type === 'CANCEL_REST_TIMER') {
    if (scheduledTimerId) {
      clearTimeout(scheduledTimerId);
      scheduledTimerId = null;
    }
    event.waitUntil(closeRestNotifications());
    return;
  }

  if (data.type === 'SCHEDULE_REST_TIMER') {
    if (scheduledTimerId) {
      clearTimeout(scheduledTimerId);
      scheduledTimerId = null;
    }
    const endTs = Number(data.endTimestamp) || 0;
    const delay = Math.max(0, endTs - Date.now());
    const exName = data.exerciseName || '';
    const endTimeStr = data.endTimeStr || '';

    // Show silent ongoing notification on lock screen so user sees end time even with phone locked
    if (delay > 2000) {
      event.waitUntil(
        self.registration.showNotification(`⏱ Recupero in corso`, {
          body: `${exName ? `${exName} • ` : ''}Fine recupero alle ${endTimeStr}`,
          icon: './icons/icon-192.png',
          badge: './icons/icon-192.png',
          tag: 'ironlog-rest-timer',
          silent: true,
          ongoing: true,
          renotify: false
        }).catch(() => {})
      );
    }

    scheduledTimerId = setTimeout(() => {
      scheduledTimerId = null;
      showRestFinishedNotification(exName);
    }, delay);
    return;
  }

  if (data.type === 'SHOW_REST_FINISHED') {
    if (scheduledTimerId) {
      clearTimeout(scheduledTimerId);
      scheduledTimerId = null;
    }
    event.waitUntil(showRestFinishedNotification(data.exerciseName || ''));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./index.html');
    })
  );
});
