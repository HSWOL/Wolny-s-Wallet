const CACHE = 'ww-v3';
const AUDIO = 'ww-adhan';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== AUDIO).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return r; }).catch(() => caches.match('/')));
    return;
  }
  // adhan recordings: keep them once played so the adhan works offline
  if (url.pathname.startsWith('/adhan/')) {
    e.respondWith(adhanAudio(e.request, url.pathname));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })));
  }
});
// Safari needs 206 answers for media range requests, so cached files are sliced here.
async function adhanAudio(req, key) {
  const c = await caches.open(AUDIO);
  let hit = await c.match(key);
  if (!hit) {
    const range = req.headers.get('range');
    if (range && !/^bytes=0-$/.test(range)) {
      fetch(key).then((r) => r.ok && r.status === 200 && c.put(key, r)).catch(() => {});
      return fetch(req);
    }
    const r = await fetch(key);
    if (!(r.ok && r.status === 200)) return r;
    await c.put(key, r.clone());
    hit = r;
    if (!range) return r;
  }
  const range = req.headers.get('range');
  if (!range) return hit;
  const buf = await hit.clone().arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  const start = m[1] ? Number(m[1]) : 0;
  const end = m[2] ? Math.min(Number(m[2]), buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), { status: 206, headers: { 'Content-Type': 'audio/mpeg', 'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: "Wolny's Wallet", body: e.data ? e.data.text() : '' }; }
  const pr = d.prayer;
  const opts = { body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/', prayer: pr }, dir: 'auto', lang: pr?.lang || 'ar' };
  if (d.tag) { opts.tag = d.tag; opts.renotify = true; }
  if (pr && (pr.kind === 'checkin' || pr.kind === 'ask')) {
    opts.requireInteraction = true;
    opts.actions = pr.lang === 'en'
      ? [{ action: 'prayed', title: '✅ Prayed' }, { action: 'jamaah', title: '🕌 In congregation' }]
      : [{ action: 'prayed', title: '✅ صليت' }, { action: 'jamaah', title: '🕌 صليت جماعة' }];
  }
  if (pr && pr.kind === 'at') opts.vibrate = [300, 150, 300, 150, 600];
  e.waitUntil((async () => {
    // tell an open app so it can play the adhan / spoken alert itself
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) c.postMessage({ type: 'push', data: d });
    await self.registration.showNotification(d.title || "Wolny's Wallet", opts);
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  const pr = data.prayer;
  if (pr && pr.token && (e.action === 'prayed' || e.action === 'jamaah')) {
    e.waitUntil(fetch('/api/prayer/quick', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: pr.date, prayer: pr.p, token: pr.token, jamaah: e.action === 'jamaah' }) })
      .then((r) => self.clients.matchAll({ type: 'window' }).then((list) => list.forEach((c) => c.postMessage({ type: 'prayer-logged', ok: r.ok }))))
      .catch(() => self.registration.showNotification(pr.lang === 'en' ? 'Not saved' : 'متسجلتش', { body: pr.lang === 'en' ? 'No connection. Open the app and mark it.' : 'مفيش نت. افتح التطبيق وعلّمها.', data: { url: data.url }, icon: '/icon-192.png' })));
    return;
  }
  const url = data.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
