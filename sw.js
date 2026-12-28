/* AI Sports — service worker: работа без сети и установка на телефон/компьютер.
   Всегда сначала сеть (чтобы после релиза сразу была новая версия), кэш — только когда сети нет.
   Шрифты /gf/ неизменяемые — из кэша. Данные пользователя здесь не хранятся: они в localStorage или на сервере, ответы API не кэшируются. */
var CACHE = 'asp-shell-v36';
var SHELL = [
  '/', '/app', '/checkin', '/privacy', '/terms', '/cookies', '/consent', '/investors', '/science', '/journal',
  '/styles.css', '/app.css', '/landing.css', '/vendor/devices-iphone.css', '/checkin.css', '/fonts.css',
  '/theme-init.js', '/main.js', '/asp-config.js', '/asp-server.js', '/app-server.js', '/app.js', '/data.js', '/band.js', '/model.js', '/models.js', '/sandbox.js',
  '/asp-crypto.js', '/checkin.js', '/vendor/qrcode.js', '/sw-register.js',
  '/band-v5.webp', '/band-v5-s.webp', '/photo-run.webp', '/photo-doctor.webp', '/fonts/unbounded-latin.woff2', '/fonts/unbounded-cyrillic.woff2', '/fonts/inter-latin.woff2', '/fonts/inter-cyrillic.woff2', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () { /* в локальной разработке части путей нет */ }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('asp-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* В кэш попадают только свои страницы и файлы, ключ — путь без параметров: ?utm=… не плодит копии. */
var EXT = /\.(css|js|webp|png|svg|woff2|webmanifest)$/;
var PAGES = SHELL.filter(function (u) { return !EXT.test(u); });
function cacheable(path) { return EXT.test(path) || PAGES.indexOf(path) > -1 || path.indexOf('/journal/') === 0; }
function put(key, res) { return caches.open(CACHE).then(function (c) { return c.put(key, res); }).catch(function () { /* нет места — работаем без кэша */ }); }

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf('/api/') === 0 || url.pathname.indexOf('/_vercel/') === 0) return;
  if (url.pathname.indexOf('/gf/') === 0 || url.pathname.indexOf('/fonts/') === 0) {
    e.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res.ok) e.waitUntil(put(req, res.clone()));
        return res;
      });
    }));
    return;
  }
  var key = url.pathname.replace(/\.html$/, '') || '/';
  e.respondWith(fetch(req).then(function (res) {
    if (res.ok && res.type === 'basic' && !res.redirected && cacheable(key)) e.waitUntil(put(key, res.clone()));
    return res;
  }).catch(function () {
    return caches.match(key).then(function (hit) {
      if (hit) return hit;
      return req.mode === 'navigate' ? caches.match('/app') : Response.error();
    });
  }));
});
