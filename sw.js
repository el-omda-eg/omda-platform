/* منصة العمدة - service worker
   اسم الكاش بيتولد من رقم البناء اللي في لينك الـsw نفسه، فمستحيل يفضل قديم.
   الشبكة الأول دايمًا للصفحة، والكاش بديل لما النت يقطع.
   أي طلب على سيرفر تاني (زي جوجل شيت) بيعدي زي ما هو من غير أي تدخل. */
var BUILD = 'dev';
try { BUILD = new URL(self.location.href).searchParams.get('v') || 'dev'; } catch (e) {}
var CACHE = 'omda-pwa-' + BUILD;
var V = '?v=' + BUILD;
var CORE = [
  './',
  './index.html',
  './manifest.json',
  './styles.css' + V,
  './app-00.js' + V,
  './app-react.js' + V,
  './app-core.js' + V,
  './app-sync.js' + V,
  './app-assistant.js' + V,
  './app-extras.js' + V,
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

  /* نسيب نسخة البناء تعدي على طول: متتخزنش ومتتقريش من الكاش */
  if (url.pathname.slice(-12) === 'version.json') return;

  var appPath = '/';
  try { appPath = new URL(self.registration.scope).pathname; } catch (e9) {}
  var isApp = (url.pathname === appPath || url.pathname === appPath + 'index.html');

  if (req.mode === 'navigate' && isApp) {
    /* لو الصفحة طلبت بناء معين في اللينك (?b=) نجيبه هو، مش بناء الـsw نفسه،
       عشان التحديث الذاتي يقدر يطلع من نسخة قديمة */
    var want = BUILD;
    try { var qb = url.searchParams.get('b'); if (qb) want = qb; } catch (e0) {}
    e.respondWith((async function () {
      try {
        /* بنضيف بصمة وقت عشان شبكة جيت هب ما تخدمش نسخة قديمة متخزنة لنفس اللينك */
        var fresh = await fetch(abs('./index.html?b=' + encodeURIComponent(want) + '&t=' + Date.now()), { cache: 'no-store' });
        if (fresh && fresh.ok) {
          var c = await caches.open(CACHE);
          try { await c.put(abs('./index.html'), fresh.clone()); } catch (e1) {}
          return fresh;
        }
      } catch (err) {}
      var c2 = await caches.open(CACHE);
      var hit = (await c2.match(abs('./index.html'))) || (await c2.match(abs('./')));
      return hit || new Response('', { status: 503, statusText: 'offline' });
    })());
    return;
  }

  e.respondWith((async function () {
    try {
      var fresh = await fetch(req);
      if (fresh && fresh.ok) {
        var c = await caches.open(CACHE);
        try { await c.put(req, fresh.clone()); } catch (e1) {}
      }
      return fresh;
    } catch (err) {
      var c2 = await caches.open(CACHE);
      return (await c2.match(req)) || new Response('', { status: 503, statusText: 'offline' });
    }
  })());
});
