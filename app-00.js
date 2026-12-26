
/* حارس الأعطال: لو حصل خطأ في الصفحة منظهرش شاشة بيضا ولا نقفل لوحدنا،
   بنطلع شريط صغير فيه زرار تحديث، والقفل بيفضل مفتوح بعد التحديث. */
(function () {
  var shown = 0;
  function bar(msg) {
    var now = Date.now();
    if (now - shown < 8000) return;
    shown = now;
    try {
      var b = document.getElementById('omda-crash-bar');
      if (b) b.remove();
      b = document.createElement('div');
      b.id = 'omda-crash-bar';
      b.setAttribute('dir', 'rtl');
      b.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483600;background:#7a1f1f;color:#fff;border-radius:12px;padding:10px 14px;font:inherit;font-size:14px;font-weight:700;display:flex;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 6px 20px rgba(0,0,0,.4)';
      var t = document.createElement('span');
      t.textContent = msg || 'حصلت مشكلة مؤقتة. بياناتك محفوظة على الجهاز.';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'تحديث';
      btn.style.cssText = 'background:#fff;color:#7a1f1f;border:0;border-radius:8px;padding:7px 14px;font:inherit;font-weight:800';
      btn.onclick = function () { location.reload(); };
      var x = document.createElement('button');
      x.type = 'button';
      x.textContent = '×';
      x.style.cssText = 'background:transparent;color:#fff;border:0;font-size:20px;line-height:1;padding:0 2px';
      x.onclick = function () { b.remove(); };
      b.appendChild(t); b.appendChild(btn); b.appendChild(x);
      (document.body || document.documentElement).appendChild(b);
    } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    var m = (e && e.message) || '';
    if (!m) return;
    if (/ResizeObserver|Script error|extension|chrome-extension/i.test(m)) return;
    bar('حصلت مشكلة مؤقتة في الصفحة. بياناتك محفوظة على الجهاز.');
  });
  window.addEventListener('unhandledrejection', function (e) {
    var m = '';
    try { m = String((e && e.reason && (e.reason.message || e.reason)) || ''); } catch (x) {}
    if (/AbortError|NotAllowedError|not-allowed|interrupted|network|Failed to fetch/i.test(m)) return;
    bar('حصلت مشكلة مؤقتة في الصفحة. بياناتك محفوظة على الجهاز.');
  });
})();
