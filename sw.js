/* منصة العمدة - service worker
   الشبكة الأول دايمًا للصفحة نفسها، والكاش بس بديل لما النت يقطع.
   أي طلب على سيرفر تاني (زي جوجل شيت) بيعدي زي ما هو من غير أي تدخل. */
var CACHE = 'omda-pwa-v1';
var CORE = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png'
];

function abs(p) {
  return new URL(p, self.registration.scope).href;
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(CORE.map(function (p) {
        return c.add(abs(p)).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith((async function () {
      try {
        var fresh = await fetch(req, { cache: 'no-store' });
        if (fresh && fresh.ok) {
          var c = await caches.open(CACHE);
          c.put(abs('./index.html'), fresh.clone());
        }
        return fresh;
      } catch (err) {
        var c2 = await caches.open(CACHE);
        var hit = (await c2.match(abs('./index.html'))) || (await c2.match(abs('./')));
        return hit || new Response('', { status: 503, statusText: 'offline' });
      }
    })());
    return;
  }

  e.respondWith((async function () {
    try {
      var fresh = await fetch(req);
      if (fresh && fresh.ok) {
        var c = await caches.open(CACHE);
        c.put(req, fresh.clone());
      }
      return fresh;
    } catch (err) {
      var c2 = await caches.open(CACHE);
      return (await c2.match(req)) || new Response('', { status: 503, statusText: 'offline' });
    }
  })());
});
