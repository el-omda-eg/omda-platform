
/* «امسح كل الطلبة» — في الإعدادات، للمالك بس، بعد ما يشوف العدد ويأكد مرة واحدة.
   بيمسح الطلبة وسجلاتهم من الجهاز، والسيرفر بياخد نفس المسح مع أول مزامنة. */
(function () {
  'use strict';
  var ROW = 'omda-wipe-row';

  function arCount(n) {
    if (n === 1) return 'طالب واحد';
    if (n === 2) return 'طالبين';
    if (n >= 3 && n <= 10) return n + ' طلاب';
    return n + ' طالب';
  }
  function count() {
    try { return window.__omdaCount ? window.__omdaCount() : null; } catch (e) { return null; }
  }
  function isOwner() {
    try { return !window.OmdaGate || !window.OmdaGate.isOwner || window.OmdaGate.isOwner(); } catch (e) { return false; }
  }

  function modal(html) {
    var old = document.getElementById('omda-wipe-modal');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'omda-wipe-modal';
    wrap.setAttribute('dir', 'rtl');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:18px';
    var card = document.createElement('div');
    card.style.cssText = 'background:#0b2426;color:#eaf7f4;border:1px solid #14524d;border-radius:16px;padding:18px;max-width:420px;width:100%;font:inherit;line-height:1.7;box-shadow:0 10px 40px rgba(0,0,0,.5)';
    card.innerHTML = html;
    wrap.appendChild(card);
    wrap.addEventListener('click', function (ev) { if (ev.target === wrap) wrap.remove(); });
    document.body.appendChild(wrap);
    return { wrap: wrap, card: card };
  }


  /* الجداول اللي السيرفر بيشيل منها صف الطالب */
  var TABLES = ['الطلبة', 'الحضور', 'الواجب', 'درجات الامتحان', 'المدفوعات'];
  var QKEY = 'sc-sync-q.v1', CKEY = 'omda-sync-conflicts.v1';

  function localSids() {
    var out = [];
    try { if (window.__omdaSids) out = window.__omdaSids() || []; } catch (e) {}
    return Promise.resolve(out);
  }
  /* أرقام الطلبة اللي على السيرفر — عشان المسح يوصلهم حتى لو مش على الجهاز */
  function serverInfo() {
    try {
      if (window.OmdaSync && window.OmdaSync.serverRows) {
        return Promise.resolve(window.OmdaSync.serverRows()).then(function (rows) {
          rows = rows || [];
          var names = [];
          rows.forEach(function (r) {
            if (!r || r.del) return;
            try { var a = JSON.parse(r.json); var nm = String((a && a[1]) || '').trim(); if (nm) names.push(nm); } catch (e) {}
          });
          return {
            sids: rows.map(function (r) { return String((r && r.sid) || ''); }).filter(Boolean),
            names: names
          };
        }).catch(function () { return { sids: [], names: [] }; });
      }
    } catch (e) {}
    return Promise.resolve({ sids: [], names: [] });
  }
  function serverSids() { return serverInfo().then(function (i) { return i.sids; }); }

  /* بنشيل كل الطلبة من الطابور (مفيش put ليهم تاني) وبنحط بدالهم حذف،
     وبنمسح النسخ المتعارضة اللي بتخصهم. كده مفيش نسخة قديمة ترجعهم. */
  function wipeEverywhere(knownServerSids) {
    try { localStorage.setItem('omda-wipe-pending.v1', new Date().toISOString()); } catch (e) {}
    var srv = (knownServerSids && knownServerSids.length) ? Promise.resolve(knownServerSids) : serverSids();
    return Promise.all([localSids(), srv]).then(function (both) {
      var sids = both[0].concat(both[1]).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      var set = {};
      sids.forEach(function (id) { set[id] = true; });
      var q = [];
      try { q = JSON.parse(localStorage.getItem(QKEY) || '[]') || []; } catch (e) { q = []; }
      var keep = q.filter(function (o) {
        if (!o) return false;
        var sid = String(o.value || (o.row && (o.row.sid || (o.row.student && o.row.student.sid))) || '');
        if (!set[sid]) return true;
        return o.op === 'del';
      });
      sids.forEach(function (sid) {
        TABLES.forEach(function (t) { keep.push({ op: 'del', table: t, key: 'sid', value: sid }); });
      });
      try { localStorage.setItem(QKEY, JSON.stringify(keep)); } catch (e) {}
      try {
        var conf = JSON.parse(localStorage.getItem(CKEY) || '[]') || [];
        var rest = conf.filter(function (c) { return !(c && set[String(c.sid)]); });
        localStorage.setItem(CKEY, JSON.stringify(rest));
      } catch (e) {}
      return sids.length;
    });
  }

  function ask() {
    var n = count();
    var m0 = modal('<div style="font-size:15px;font-weight:700">بقرا طلبة السيرفر…</div>');
    return serverInfo().then(function (srv) {
      var sn = (srv.names || []).length;
      var shown = (srv.names || []).slice(0, 5).join('، ');
      var srvLine = sn
        ? ('على السيرفر: ' + arCount(sn) + ' — ' + shown + (sn > 5 ? ' وغيرهم' : '') + '.')
        : 'السيرفر فاضي من الطلبة.';
      var line = (n === null || n === 0)
        ? ('مفيش طلبة على الجهاز دلوقتي. ' + srvLine)
        : ('هتمسح ' + arCount(n) + ' من الجهاز ده، ومعاهم كل الحضور والواجبات والدرجات والمدفوعات بتاعتهم. ' + srvLine);
      var can = (n > 0) || sn > 0;
    m0.wrap.remove();
    var m = modal(
      '<div style="font-size:17px;font-weight:800;margin-bottom:8px">متأكد إنك عايز تمسح كل الطلبة؟</div>' +
      '<div style="font-size:14px;color:#ffd9d9;background:#3a1414;border:1px solid #7a1f1f;border-radius:10px;padding:10px;margin-bottom:10px">' + line + '</div>' +
      '<div style="font-size:13px;color:#9fc4bf;margin-bottom:14px">المسح بيتسجل على السيرفر كمان مع أول مزامنة، ومش بيرجع إلا من نسخة احتياطية. المجموعات والإعدادات وكود القفل مش هيتغيروا.</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" id="omda-wipe-no" style="background:transparent;color:#9fc4bf;border:1px solid #14524d;border-radius:10px;padding:10px 14px;font:inherit;font-weight:700">إلغاء</button>' +
      '<button type="button" id="omda-wipe-yes" style="background:#7a1f1f;color:#fff;border:0;border-radius:10px;padding:10px 16px;font:inherit;font-weight:800"' + (can ? '' : ' disabled') + '>أيوة، امسح الكل</button>' +
      '</div>');
    m.card.querySelector('#omda-wipe-no').onclick = function () { m.wrap.remove(); };
    var yes = m.card.querySelector('#omda-wipe-yes');
    if (!can) { yes.style.opacity = '.5'; return; }
    yes.onclick = function () {
      yes.disabled = true;
      yes.textContent = 'بامسح…';
      Promise.resolve(wipeEverywhere(srv.sids)).then(function () {
        try { window.__omdaWipeAll(); } catch (e) {}
      }).catch(function () {
        try { window.__omdaWipeAll(); } catch (e) {}
      });
      setTimeout(function () {
        var left = count();
        m.card.innerHTML = (left === 0 || left === null)
          ? '<div style="font-size:16px;font-weight:800;margin-bottom:8px">اتمسح ✓</div><div style="font-size:14px;color:#9fc4bf;margin-bottom:14px">الجهاز بقى فاضي من الطلبة. لو الجهاز مربوط بالسيرفر، المسح هيتزامن مع أول مزامنة (ولو النت وقع، بيتحفظ ويترفع لوحده بعدين).</div><div style="text-align:left"><button type="button" id="omda-wipe-ok" style="background:#0e6b5f;color:#fff;border:0;border-radius:10px;padding:10px 18px;font:inherit;font-weight:800">تمام</button></div>'
          : '<div style="font-size:15px;font-weight:800;margin-bottom:8px">لسه فاضل ' + (left === null ? 'بيانات' : arCount(left)) + '</div><div style="font-size:14px;color:#ffd9d9;margin-bottom:14px">المسح ماكملش. جرّب تاني، ولو فضل كده اعمل نسخة احتياطية الأول.</div><div style="text-align:left"><button type="button" id="omda-wipe-ok" style="background:#14524d;color:#fff;border:0;border-radius:10px;padding:10px 18px;font:inherit;font-weight:800">تمام</button></div>';
        var ok = m.card.querySelector('#omda-wipe-ok');
        if (ok) ok.onclick = function () { m.wrap.remove(); };
      }, 700);
    };
    });
  }

  function build() {
    var sec = document.createElement('section');
    sec.className = 'sc-group';
    sec.id = ROW;
    var h = document.createElement('h2');
    h.className = 'sc-group-title';
    h.textContent = 'مسح الطلبة';
    var p1 = document.createElement('p');
    p1.className = 'sc-paragraph';
    p1.textContent = 'بيمسح كل الطلبة وكل سجلاتهم من الجهاز ده، وبيتسجل على السيرفر مع أول مزامنة. المجموعات والإعدادات وكود القفل مبيتغيروش.';
    var act = document.createElement('div');
    act.className = 'sc-actions';
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'امسح كل الطلبة';
    b.style.cssText = 'background:#7a1f1f;color:#fff;border:1px solid #a33;border-radius:12px;padding:12px 16px;font:inherit;font-weight:800';
    b.onclick = ask;
    act.appendChild(b);
    sec.appendChild(h); sec.appendChild(p1); sec.appendChild(act);
    return sec;
  }

  function place() {
    var hs = document.querySelectorAll('h2.sc-group-title');
    var root = null;
    for (var i = 0; i < hs.length; i++) {
      if ((hs[i].textContent || '').trim() === 'الإعدادات') { root = hs[i].parentElement; break; }
    }
    var here = document.getElementById(ROW);
    if (!root) { if (here && here.parentNode) here.parentNode.removeChild(here); return; }
    if (!isOwner()) { if (here && here.parentNode) here.parentNode.removeChild(here); return; }
    if (root.querySelector('#' + ROW)) return;
    if (here && here.parentNode) here.parentNode.removeChild(here);
    var nav = root.querySelector('nav.sc-owner-tabs');
    root.insertBefore(build(), nav || null);
  }

  setInterval(place, 900);
  try { new MutationObserver(function () { setTimeout(place, 60); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
  document.addEventListener('DOMContentLoaded', function () { setTimeout(place, 1200); });
})();

;

/* الحفظ التلقائي: أي تغيير في الطلبة بيتزامن لوحده بعد ثواني، والشريط الصغير بيقول الحالة.
   لو النت وقع، التغيير بيفضل في الطابور وبيترفع لوحده لما يرجع. */
(function () {
  'use strict';
  var CHIP = 'omda-autosync-chip';
  var DELAY = 4000;
  var timer = null, hideT = null, busy = false;

  function cfg() {
    try { return JSON.parse(localStorage.getItem('omda-sync.v1') || 'null'); } catch (e) { return null; }
  }
  function configured() { var c = cfg(); return !!(c && c.url && c.deviceId && c.key); }
  function owner() { try { return !window.OmdaGate || !window.OmdaGate.isOwner || window.OmdaGate.isOwner(); } catch (e) { return false; } }
  function locked() { try { return window.OmdaGate && window.OmdaGate.locked ? window.OmdaGate.locked() : false; } catch (e) { return false; } }

  function chip() {
    var el = document.getElementById(CHIP);
    if (!el) {
      el = document.createElement('div');
      el.id = CHIP;
      el.setAttribute('dir', 'rtl');
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:84px;z-index:2147483000;' +
        'padding:5px 12px;border-radius:999px;font:inherit;font-size:12px;font-weight:700;' +
        'display:none;pointer-events:none;box-shadow:0 3px 12px rgba(0,0,0,.35);border:1px solid transparent';
      document.body.appendChild(el);
    }
    return el;
  }
  function show(text, tone) {
    var el = chip();
    if (locked() || !owner()) { el.style.display = 'none'; return; }
    el.textContent = text;
    if (tone === 'ok') { el.style.background = '#0e6b5f'; el.style.color = '#eafff9'; el.style.borderColor = '#14897a'; }
    else if (tone === 'wait') { el.style.background = '#3a2a10'; el.style.color = '#ffe6b8'; el.style.borderColor = '#8a6a1f'; }
    else { el.style.background = '#2a2f33'; el.style.color = '#cfd8dc'; el.style.borderColor = '#4a5459'; }
    el.style.display = 'block';
    clearTimeout(hideT);
    if (tone === 'ok') hideT = setTimeout(function () { el.style.display = 'none'; }, 2600);
    if (tone === 'off') hideT = setTimeout(function () { el.style.display = 'none'; }, 4500);
  }

  function run() {
    if (busy) return;
    if (!window.OmdaSync || !window.OmdaSync.syncNow) return;
    if (!navigator.onLine) { show('مش متصل — هيتحفظ لما النت يرجع', 'off'); return; }
    busy = true;
    show('بيتحفظ…', 'wait');
    Promise.resolve().then(function () { return window.OmdaSync.syncNow(); }).then(function (r) {
      busy = false;
      show('اتحفظ ✓', 'ok');
      try { if (window.OmdaAutoSync && window.OmdaAutoSync.clearWipeMarker) window.OmdaAutoSync.clearWipeMarker(); } catch (e) {}
      if (r && r.reload) {
        try {
          if (window.omdaUpdateNotice) window.omdaUpdateNotice('في تحديث من جهاز تاني — دوس هنا');
        } catch (e) {}
      }
    }).catch(function () {
      busy = false;
      show('مقدرتش أوصل للسيرفر — هيعيد لوحده', 'off');
    });
  }

  function schedule() {
    if (busy) return;
    if (!configured()) return;
    clearTimeout(timer);
    show('بيتحفظ…', 'wait');
    timer = setTimeout(run, DELAY);
  }

  /* بنلقط الكتابة على التخزين في نفس التاب (حدث storage مبيوصلش لنفس التاب) */
  try {
    var orig = localStorage.setItem.bind(localStorage);
    localStorage.setItem = function (k, v) {
      orig(k, v);
      if (busy) return;
      if (typeof k === 'string' && k.indexOf('sc-') === 0 &&
          k !== 'sc-lock.v1' && k !== 'sc-backup-nudge.v1' && k !== 'sc-sync-q.v1' &&
          k.indexOf('sc-snaps') !== 0) {
        schedule();
      }
    };
  } catch (e) {}

  window.addEventListener('online', function () { if (configured()) setTimeout(run, 2000); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && configured()) { /* بس لو فيه تغيير معلق */ } });

  setInterval(function () { var el = document.getElementById(CHIP); if (el && (locked() || !owner())) el.style.display = 'none'; }, 1500);
  /* بعد ما الحذف يوصل السيرفر، بنشيل علامة المسح عشان المنصة ترجع تنزّل عادي */
  function clearWipeMarkerIfDone() {
    try {
      if (!localStorage.getItem('omda-wipe-pending.v1')) return;
      var q = JSON.parse(localStorage.getItem('sc-sync-q.v1') || '[]') || [];
      var pending = q.some(function (o) { return o && o.op === 'del' && o.table === 'الطلبة'; });
      if (!pending) localStorage.removeItem('omda-wipe-pending.v1');
    } catch (e) {}
  }
  setInterval(clearWipeMarkerIfDone, 20000);

  /* أي فشل في الحفظ لازم يبان: مفيش حفظ بيسكت */
  try {
    var _fail = window.OmdaStorageFail;
    window.OmdaStorageFail = function (kind) {
      try { if (_fail) _fail(kind); } catch (e) {}
      try {
        var b = document.getElementById('omda-save-fail');
        if (!b) {
          b = document.createElement('div');
          b.id = 'omda-save-fail';
          b.setAttribute('dir', 'rtl');
          b.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483600;background:#7a1f1f;color:#fff;border-radius:12px;padding:10px 14px;font:inherit;font-size:14px;font-weight:700;display:flex;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 6px 20px rgba(0,0,0,.4)';
          document.body.appendChild(b);
        }
        b.textContent = (kind === 'cap')
          ? 'وصلت للحد الأقصى: ٢٠٠٠ طالب. التغيير الجديد مش متحفظ.'
          : 'مقدرتش أحفظ التغيير على الجهاز. اللي عملته دلوقتي مش محفوظ — اعمل نسخة احتياطية وجرّب تاني.';
        b.style.display = 'flex';
        clearTimeout(b._t);
        b._t = setTimeout(function () { b.style.display = 'none'; }, 12000);
      } catch (e) {}
    };
  } catch (e) {}

  window.OmdaAutoSync = { run: run, schedule: schedule, clearWipeMarker: clearWipeMarkerIfDone };
})();
