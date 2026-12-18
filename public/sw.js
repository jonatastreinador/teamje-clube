/* TEAMJE Clube — Service Worker
   - index.html: SEMPRE rede primeiro (deploy novo aparece na hora); cache só como fallback offline
   - /api/* e Supabase: nunca passam pelo cache (dados e chave de API ficam fora)
   - ícones/manifest: cache primeiro
   - fontes/CDN (Google Fonts, cdnjs): cache com revalidação em segundo plano */
var VERSION = 'teamje-v87-3';
var SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];
var CDN = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  // CDN/fontes: stale-while-revalidate
  if (CDN.indexOf(url.hostname) > -1) {
    e.respondWith(caches.open(VERSION).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(function () { return hit; });
        return hit || net;
      });
    }));
    return;
  }

  // Qualquer outro domínio (Supabase etc.) e /api/: direto na rede, sem cache
  if (url.origin !== location.origin || url.pathname.indexOf('/api/') === 0) return;

  // Páginas: rede primeiro, cache como fallback offline
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.slice(-5) === '.html') {
    e.respondWith(
      fetch(req).then(function (r) {
        var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put('/', copy); });
        return r;
      }).catch(function () { return caches.match('/').then(function (hit) { return hit || caches.match(req); }); })
    );
    return;
  }

  // Ícones, manifest: cache primeiro
  e.respondWith(caches.match(req).then(function (hit) {
    return hit || fetch(req).then(function (r) {
      if (r.ok) { var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return r;
    });
  }));
});
