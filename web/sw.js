// VERSION is written by tools/release.js from the content of the files below. Never edit it by hand.
const VERSION = '2ec7e44cd2';
const CACHE = 'arc-' + VERSION;
const CODE = ['app.css', 'js/keep.js', 'js/core.js', 'js/screens.js', 'js/speech.js', 'js/editor-brief.js', 'js/listen.js', 'js/voice.js', 'js/planner-sync.js',
  'js/meeting-research.js', 'js/shell.js', 'js/report.js', 'js/alarms.js', 'js/startup.js'].map(f => './' + f + '?v=' + VERSION);
const PRECACHE = ['./index.html', ...CODE, './manifest.json', './icon.svg', './icon-192.png', './icon-512.png',
  './fonts/inter_regular.woff2', './fonts/inter_medium.woff2', './fonts/inter_semibold.woff2', './fonts/inter_bold.woff2'];
const PAGE = new URL('./index.html', self.location.href).href;

// If any file fails to download the install fails, and the previous complete version keeps working
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then(all => all.forEach(c => c.postMessage({ type: 'SW_UPDATED' })))
  );
});

// The page: network first, saved copy after 4 s or offline. One saved copy, whatever the ?alarm=… part says.
async function page(req) {
  const saved = () => caches.match(PAGE);
  const net = fetch(req).then(res => {
    if (!res || !res.ok) throw new Error('bad response');
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(PAGE, copy));
    return res;
  });
  net.catch(() => {});
  const slow = new Promise(r => setTimeout(r, 4000)).then(saved).then(x => x || net);
  try { return await Promise.race([net, slow]); }
  catch { return (await saved()) || Response.error(); }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Weather, news and sync always go straight to the network
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('version.json')) return;
  if (e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    e.respondWith(page(e.request));
    return;
  }
  // Code files carry their version in the address, so a saved copy is always the right one
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  })));
});

// Tap on a notification -> open the app; alarm notifications also open the alarm screen
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {};
  const qs = d.alarm ? '?alarm=' + encodeURIComponent(d.alarm) + (d.taskId ? '&tid=' + encodeURIComponent(d.taskId) : '') + (d.time ? '&t=' + encodeURIComponent(d.time) : '') : '';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const open = list.find(c => c.url.startsWith(self.registration.scope));
      if (open) {
        if (d.alarm) open.postMessage({ type: 'ALARM_OPEN', alarm: d.alarm, taskId: d.taskId || null, time: d.time || '' });
        return open.focus();
      }
      return self.clients.openWindow(self.registration.scope + qs);
    })
  );
});
