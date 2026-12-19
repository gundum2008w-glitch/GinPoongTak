// กินพุงแตก — service worker
// แอปลงทะเบียนไฟล์นี้เป็น service-worker.js?v=<APP_VERSION> → เปลี่ยนเลขเวอร์ชันใน index.html = แคชใหม่อัตโนมัติ
const VERSION = new URL(self.location.href).searchParams.get('v') || '0';
const CACHE = 'ginpoongtak-' + VERSION;
const ASSETS = ['./', './index.html', './manifest.json', './apple-touch-icon.png', './icon-192.png', './icon-512.png', './manual.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(
    ASSETS.map(a => fetch(a, { cache: 'no-store' }).then(r => r.ok && c.put(a, r)).catch(() => {}))
  )));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Network-first ข้ามแคชของเบราว์เซอร์: มีเน็ต = ไฟล์ล่าสุดจาก GitHub เสมอ, ไม่มีเน็ต = สำเนาที่เก็บไว้
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // Firebase, แผนที่, CDN → ตรงไปที่เน็ต
  if (url.searchParams.has('check')) return;         // การเช็กเวอร์ชันห้ามตอบจากแคช
  e.respondWith(
    fetch(req, { cache: 'no-store' })
      .then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
