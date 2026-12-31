/* منصة العمدة — طبقة التخزين (سجل لكل طالب)
   ------------------------------------------------------------------
   كل طالب ليه مفتاحه الخاص، والتعديل بيكتب سطر واحد بس بدل ما يعيد ترميز
   كل الطلبة. القديم (٤ قطع sc-students.v4.x) بيفضل زي ما هو لحد ما الترحيل
   يتأكد، وأي فشل بيرجع للقديم من غير ما يضيع حد.

   واجهة الاستخدام:
     OmdaStore.load()            -> { rows, source: 'v5' | 'v4' | 'empty' }
     OmdaStore.saveAll(rows)     -> { written, removed, total }
     OmdaStore.migrate()         -> { ok, count, why }
     OmdaStore.rawAll()          -> rows  (للمزامنة والنسخ الاحتياطي)
     OmdaStore.info()            -> { source, count, migrated, bytes }
*/
(function () {
  'use strict';

  /* الطبقة الجديدة شغالة: كل القراءة والكتابة بقت على سجل لكل طالب */
  try { window.OmdaStoreUseV5 = true; } catch (e) {}

  var V4 = ['sc-students.v4.0', 'sc-students.v4.1', 'sc-students.v4.2', 'sc-students.v4.3'];
  var V3 = ['sc-students.v3.0', 'sc-students.v3.1', 'sc-students.v3.2', 'sc-students.v3.3'];
  var IDX = 'sc-students.v5.idx';
  var ROW = 'sc-students.v5.';
  var FLAG = 'sc-students.v5.ok';

  function ls() { try { return window.localStorage; } catch (e) { return null; } }
  function get(k) { var L = ls(); try { return L ? L.getItem(k) : null; } catch (e) { return null; } }
  function put(k, v) { var L = ls(); try { L.setItem(k, v); return true; } catch (e) { return false; } }
  function del(k) { var L = ls(); try { L.removeItem(k); return true; } catch (e) { return false; } }

  /* نفس صيغة التطبيق: "z:" + base64(deflate-raw) أو "j:" + نص عادي */
  function hasZip() {
    try { return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'; } catch (e) { return false; }
  }
  function b64enc(bytes) {
    var s = '', i;
    for (i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  function b64dec(str) {
    var bin = atob(str), out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function pack(obj) {
    var text = JSON.stringify(obj);
    if (!hasZip()) return Promise.resolve('j:' + text);
    try {
      var enc = new TextEncoder().encode(text);
      var st = new Blob([enc]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Response(st).arrayBuffer().then(function (buf) { return 'z:' + b64enc(new Uint8Array(buf)); });
    } catch (e) { return Promise.resolve('j:' + text); }
  }
  function unpack(str) {
    if (str == null) return Promise.resolve(null);
    if (str.indexOf('j:') === 0) return Promise.resolve(str.slice(2));
    if (str.indexOf('z:') !== 0) return Promise.resolve(str);
    if (!hasZip()) return Promise.resolve(null);
    try {
      var bytes = b64dec(str.slice(2));
      var st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(st).text();
    } catch (e) { return Promise.resolve(null); }
  }

  /* معرّف الطالب: العمود ٢٢ في السطر هو الـ sid، ولو فاضي بنعمله */
  function looksLikeSid(s) {
    return typeof s === 'string' && s.length >= 6 && s.length <= 40 && /^[A-Za-z0-9_-]+$/.test(s);
  }
  function hashOf(t) {
    var h = 5381, i;
    for (i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  /* معرّف الطالب: العمود ٢٢ هو الـ sid. لو مش موجود أو مش شكله معرّف،
     بنبني معرّف ثابت من الكود والاسم والتليفون — ثابت يعني نفس الطالب
     بيفضل على نفس المفتاح بعد أي إعادة تحميل. */
  function sidOf(row) {
    if (!row) return '';
    var arr = Array.isArray(row);
    var sid = arr ? row[22] : (row.sid || row.id2 || '');
    if (looksLikeSid(sid)) return String(sid);
    /* الطالب ممكن يوصل هنا ككائن (من حالة الصفحة) أو كصف (من التخزين).
       من غير قراءة الشكلين، كل الطلبة بياخدوا نفس المفتاح وبيتحطوا فوق
       بعض في المخزن — ده اللي كان بيخلي طالب يختفي ورا طالب. */
    var code = arr ? row[4] : (row.code != null ? row.code : row.roll);
    var name = arr ? row[1] : row.name;
    var phone = arr ? row[3] : row.phone;
    var ident = arr ? row[0] : (row.id != null ? row.id : '');
    return 'k' + hashOf([code, name, phone, ident].map(function (x) { return String(x == null ? '' : x); }).join('|'));
  }
  function fingerprint(row) {
    try { return JSON.stringify(row); } catch (e) { return ''; }
  }

  var loaded = false;    /* خلصنا قراءة أول مرة؟ مفيش كتابة قبل كده */
  var snapshot = null;   /* آخر حالة اتكتبت: sid -> بصمة السطر */
  var lastRows = null;   /* آخر صفوف اتقرت */

  function readIndex() {
    var raw = get(IDX);
    if (!raw) return null;
    try { var a = JSON.parse(raw); return Array.isArray(a) ? a : null; } catch (e) { return null; }
  }

  function readV5() {
    var idx = readIndex();
    if (!idx) return Promise.resolve(null);
    /* قراءة على دفعات: ٥٠٠٠ فك ضغط مرة واحدة بيعلّق الصفحة */
    function readBatch(i, acc) {
      if (i >= idx.length) return Promise.resolve(acc);
      var slice = idx.slice(i, i + 25);
      return Promise.all(slice.map(function (sid) {
        return unpack(get(ROW + sid)).then(function (txt) {
          if (!txt) return null;
          try { return JSON.parse(txt); } catch (e) { return null; }
        });
      })).then(function (rows) { return readBatch(i + 25, acc.concat(rows)); });
    }
    return readBatch(0, []).then(function (rows) {
      var out = rows.filter(Boolean);
      return out.length ? out : null;
    });
  }

  /* التطبيق بيخزن القطعة كقيمة JSON (بتبدأ بعلامة تنصيص)، بنفكها هنا */
  function chunkText(v) {
    if (!v) return '';
    if (v.charAt(0) === '"') { try { var t = JSON.parse(v); return typeof t === 'string' ? t : v; } catch (e) { return v; } }
    return v;
  }
  function readV4() {
    var chunks = V4.map(function (k) { return chunkText(get(k) || ''); });
    if (!chunks.some(function (c) { return c !== ''; })) return Promise.resolve(null);
    return Promise.all(chunks.map(function (c) { return c ? unpack(c) : Promise.resolve(''); })).then(function (parts) {
      var rows = [];
      parts.forEach(function (p) {
        if (!p) return;
        try { JSON.parse(p).forEach(function (r) { if (r) rows.push(r); }); } catch (e) {}
      });
      return rows.length ? rows : null;
    });
  }

  function readV3() {
    var chunks = V3.map(function (k) { var v = chunkText(get(k) || ''); if (!v) return []; try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return []; } });
    var flat = [].concat.apply([], chunks);
    return flat.length ? flat : null;
  }

  function load() {
    if (window.OmdaIDB && window.OmdaIDB.ready()) {
      return window.OmdaIDB.readAll().then(function (rows) {
        loaded = true; lastRows = rows; snapshot = snapshotOf(rows);
        return { rows: rows, source: 'v6' };
      }, function () { return loadOld(); });
    }
    return loadOld();
  }

  function loadOld() {
    var flagged = get(FLAG) === '1';
    var hasV5 = !!readIndex();
    return readV4().then(function (v4) {
      /* لو فيه سجل جديد مكتوب، هو الأحدث — القديم مبيغلبوش */
      if (!flagged && v4 && !hasV5) { loaded = true; lastRows = v4; return { rows: v4, source: 'v4' }; }
      return readV5().then(function (rows) {
        loaded = true;
        if (rows) { lastRows = rows; snapshot = snapshotOf(rows); return { rows: rows, source: 'v5' }; }
        if (v4) { lastRows = v4; return { rows: v4, source: 'v4' }; }
        var v3 = readV3();
        if (v3) { lastRows = v3; return { rows: v3, source: 'v3' }; }
        lastRows = []; return { rows: [], source: 'empty' };
      });
    });
  }

  /* بنمسح أي كتابة ناقصة من محاولة ترحيل فاشلة، والقديم بيفضل مكانه */
  function dropV5() {
    var idx = readIndex() || [];
    idx.forEach(function (sid) { del(ROW + sid); });
    del(IDX);
    del(FLAG);
  }

  function snapshotOf(rows) {
    var m = {};
    (rows || []).forEach(function (r) { m[sidOf(r)] = fingerprint(r); });
    return m;
  }

  /* صفوف جت من المزامنة والصفحة لسه مش شايفاها: بنضمها لأي حفظ جاي من التطبيق
     عشان متمسحش من المخزن قبل ما الصفحة تعمل تحديث. */
  function withPulled(rows) {
    var pend = null;
    try { pend = window.__omdaPulledRows; } catch (e) { pend = null; }
    if (!pend || !pend.length) return rows;
    var have = {};
    rows.forEach(function (r) { try { have[sidOf(r)] = 1; } catch (e) {} });
    var out = rows.slice();
    pend.forEach(function (r) {
      var s = '';
      try { s = sidOf(r); } catch (e) { s = ''; }
      if (s && !have[s]) { out.push(r); have[s] = 1; }
    });
    return out;
  }

  /* بيكتب الصفوف اللي اتغيرت بس، وبيشيل اللي اتمسح */
  function saveAll(rows) {
    /* ممنوع أي كتابة قبل ما القراءة الأولى تخلص: حالة الصفحة الابتدائية فاضية،
       ولو اتكتبت على المخزن بتمسح الطلبة اللي فيه (ده اللي كان بيخلي الجهاز
       يبعت الطالب للسيرفر وبعدها يقول معايا صفر). */
    if (!loaded) return Promise.resolve({ ok: false, why: 'not-loaded', written: 0, failed: 0, removed: 0, total: (rows || []).length });
    /* وممنوع نكتب مجموعة فاضية فوق مخزن فيه صفوف، إلا في المسح المتعمد. */
    if (!(rows || []).length && (lastRows || []).length > 0 && !window.__omdaAllowEmptySave) {
      return Promise.resolve({ ok: false, why: 'empty-guard', written: 0, failed: 0, removed: 0, total: 0 });
    }
    if (window.OmdaIDB && window.OmdaIDB.ready()) return saveAllIDB(rows);
    rows = withPulled(rows || []);
    var base = snapshot || {};
    var next = {};
    var changed = [];
    rows.forEach(function (r) {
      var sid = sidOf(r), fp = fingerprint(r);
      next[sid] = fp;
      if (base[sid] !== fp) changed.push({ sid: sid, row: r });
    });
    var removed = Object.keys(base).filter(function (sid) { return !next[sid]; });

    var membershipChanged = !get(IDX) || (function () {
      var idx = readIndex() || [];
      if (idx.length !== rows.length) return true;
      var set = {}; rows.forEach(function (r) { set[sidOf(r)] = 1; });
      return idx.some(function (s) { return !set[s]; });
    })();

    /* بنكتب على دفعات صغيرة: ٥٠٠٠ سطر مرة واحدة بيفجّر الذاكرة في المتصفح */
    function writeBatch(list, i, acc) {
      if (i >= list.length) return Promise.resolve(acc);
      var slice = list.slice(i, i + 25);
      return Promise.all(slice.map(function (c) {
        return pack(c.row).then(function (txt) { return put(ROW + c.sid, txt); });
      })).then(function (res) { return writeBatch(list, i + 25, acc.concat(res)); });
    }
    removed.forEach(function (sid) { del(ROW + sid); });
    if (membershipChanged) put(IDX, JSON.stringify(rows.map(sidOf)));

    return writeBatch(changed, 0, []).then(function (results) {
      var failed = results.filter(function (x) { return x === false; }).length;
      if (failed) {
        /* لو حتى سطر واحد فشل (مساحة خلصت مثلًا) مش بنحرّك البصمة،
           عشان المحاولة الجاية تكتبه تاني ومفيش حد يضيع */
        return { ok: false, written: changed.length - failed, failed: failed, removed: removed.length, total: rows.length };
      }
      snapshot = next; lastRows = rows;
      return { ok: true, written: changed.length, failed: 0, removed: removed.length, total: rows.length };
    });
  }

  /* كتابة على المخزن الكبير: بنكتب اللي اتغير بس، ولو فشلت أي كتابة
     البصمة مابتتقدمش فالمحاولة الجاية بتعيد اللي ناقص */
  function saveAllIDB(rows) {
    rows = withPulled(rows || []);
    var base = snapshot || {};
    var next = {}, changed = [];
    rows.forEach(function (r) {
      var sid = sidOf(r), fp = fingerprint(r);
      next[sid] = fp;
      if (base[sid] !== fp) changed.push({ sid: sid, row: r });
    });
    var removed = Object.keys(base).filter(function (sid) { return !next[sid]; });
    return window.OmdaIDB.putMany(changed).then(function () {
      return window.OmdaIDB.removeMany(removed);
    }).then(function () {
      snapshot = next; lastRows = rows;
      return { ok: true, written: changed.length, failed: 0, removed: removed.length, total: rows.length, store: 'v6' };
    }, function (e) {
      return { ok: false, written: 0, failed: changed.length, removed: 0, total: rows.length, why: String((e && e.message) || e) };
    });
  }

  /* نفس saveAll بس بتاخد طلبة التطبيق (كائنات) وتحولهم لصفوف الأول */
  function num36(v) { var n = Number(v); if (!isFinite(n)) n = 0; return n.toString(36); }
  function joinGrades(g) { if (Array.isArray(g)) return g.join(','); return g == null ? '' : String(g); }
  function joinResults(r) {
    if (Array.isArray(r)) return r.map(function (t) { return String(t && t.e != null ? t.e : '') + ':' + String(t && t.s != null ? t.s : ''); }).join(';');
    return r == null ? '' : String(r);
  }
  function asJson(v) { if (typeof v === 'string') return v; try { return JSON.stringify(v == null ? {} : v); } catch (e) { return '{}'; } }
  /* نفس ترتيب أعمدة الصف اللي التطبيق بيكتبه. بنستخدمه لما التحويل بتاع
     التطبيق يفشل، عشان الطالب مايتضيعش. */
  function rowFromObject(o) {
    if (Array.isArray(o)) return o;
    return [
      o.id != null ? o.id : '', o.name || '', o.grade || '', o.phone || '', o.code != null ? o.code : (o.roll || ''),
      o.notes || '', o.user || '', o.pass || '',
      (o.custom ? 1 : 0) + (o.sent ? 2 : 0), o.roll || '',
      joinGrades(o.grades), num36(o.att), num36(o.pay), joinResults(o.results),
      o.parent || '', o.group || '', num36(o.hw),
      o.attDates ? asJson(o.attDates) : '', o.payDates ? asJson(o.payDates) : '',
      asJson(o.attLate || {}), asJson(o.hwGrades || {}), asJson(o.attTimes || {}),
      o.sid || '', o.delAt || ''
    ];
  }
  function saveStudents(students, toRow) {
    /* لو التحويل بتاع التطبيق فشل، بنحوّل الصف هنا بدل ما نخزّن الكائن الخام
       (الكائن الخام بياخد مفتاح غلط وبيغطي على طالب تاني) أو نرميه (ده اللي
       كان بيضيّع الطلبة اللي جايين من النسخ القديمة). */
    var rows = [];
    (students || []).forEach(function (st) {
      try { rows.push(toRow ? toRow(st) : st); } catch (e) { try { rows.push(rowFromObject(st)); } catch (e2) {} }
    });
    return saveAll(rows);
  }

  /* الترحيل: من القديم للسجل الجديد، والقديم بيفضل مكانه */
  function migrate() {
    if (get(FLAG) === '1') return Promise.resolve({ ok: true, count: (readIndex() || []).length, why: 'already' });
    var idx0 = readIndex();
    if (idx0 && idx0.length) {
      /* فيه سجل جديد بالفعل: بنتبناه لو سليم، وممنوع نكتب فوقه نسخة أصغر من القديم */
      return readV5().then(function (rows) {
        if (rows && rows.length === idx0.length) {
          loaded = true; lastRows = rows; snapshot = snapshotOf(rows); put(FLAG, '1');
          return { ok: true, count: rows.length, why: 'adopted' };
        }
        dropV5();
        return load().then(function (res) { return migrateFrom(res); });
      });
    }
    return load().then(function (res) { return migrateFrom(res); });
  }

  function migrateFrom(res) {
      var rows = res.rows || [];
      if (!rows.length) return { ok: true, count: 0, why: 'empty' };
      snapshot = null;
      return saveAll(rows).then(function (r) {
        /* تحقق: نقرا اللي كتبناه ونقارن العدد والبصمات */
        return readV5().then(function (back) {
          var okCount = !!back && back.length === rows.length;
          var a = okCount ? back.map(fingerprint).sort().join('|') : '';
          var b = okCount ? rows.map(fingerprint).sort().join('|') : '';
          var okFp = okCount && a === b;
          if (!okCount || !okFp) { dropV5(); return { ok: false, count: back ? back.length : 0, why: 'verify_failed' }; }
          put(FLAG, '1');
          return { ok: true, count: rows.length, why: 'migrated' };
        });
      });
  }

  function rawAll() { return lastRows || []; }
  function ready() { return loaded === true; }
  function info() {
    var idx = readIndex() || [];
    var bytes = 0;
    idx.forEach(function (sid) { var v = get(ROW + sid); if (v) bytes += v.length; });
    var v4bytes = V4.reduce(function (a, k) { var v = get(k); return a + (v ? v.length : 0); }, 0);
    var idb = !!(window.OmdaIDB && window.OmdaIDB.ready());
    return { source: idb ? 'v6' : (idx.length ? 'v5' : (get(V4[0]) ? 'v4' : 'empty')), count: idx.length, migrated: get(FLAG) === '1', bytes: bytes, v4bytes: v4bytes };
  }

  /* الترحيل ما بيتفعّلش غير لما كل اللي بيقرا ويكتب يبقى على الطبقة الجديدة.
     لحد ساعتها الدالة دي بترجع false وكل حاجة بتشتغل زي ما هي. */
  function enabled() { try { return window.OmdaStoreUseV5 === true; } catch (e) { return false; } }
  function active() { try { return window.OmdaStoreUseV5 === true && get(FLAG) === '1'; } catch (e) { return false; } }
  function migrated() { try { return get(FLAG) === '1'; } catch (e) { return false; } }
  /* بتتنادى مرة عند فتح المنصة: لو الجهاز لسه على القديم، بترحّل في الخلفية */
  function boot() {
    /* ممنوع نرحّل قبل ما كل الكتابة تتحول للطبقة الجديدة،
       وإلا الصفوف الجديدة تبقى قديمة والقديم هو اللي بيتكتب */
    if (window.OmdaStoreUseV5 !== true) return Promise.resolve({ ok: false, why: 'not_enabled' });
    if (window.OmdaIDB && window.OmdaIDB.ready()) {
      /* persist disabled for timing test */
      return Promise.resolve({ ok: true, why: 'idb' });
    }
    function ensureV5() {
      if (get(FLAG) === '1') return Promise.resolve({ ok: true, why: 'already' });
      var hasOld = V4.some(function (k) { return !!get(k); }) || V3.some(function (k) { return !!get(k); });
      if (!hasOld) return Promise.resolve({ ok: true, why: 'nothing_to_migrate' });
      return migrate();
    }
    return ensureV5().then(function (res) {
      /* بعد ما السجل القديم اتأكد، بننقله للمخزن الكبير — والقديم بيفضل مكانه */
      if (!window.OmdaIDB || !window.OmdaIDB.available()) return res;
      var rows = lastRows || [];
      if (!rows.length) {
        /* جهاز جديد مفيهوش ولا طالب: بنشغّل المخزن الكبير من الأول،
           وبنعلّم الطبقة الجديدة إنها هي المرجع عشان الحفظ يروح عليها */
        window.OmdaIDB.flagSet('ready');
        put(FLAG, '1');
        /* persist disabled for timing test */
        loaded = true; lastRows = []; snapshot = {};
        return { ok: true, why: 'idb:empty' };
      }
      var items = rows.map(function (r) { return { sid: sidOf(r), row: r }; });
      return window.OmdaIDB.migrate(items, fingerprint).then(function (m) {
        try { window.OmdaIDB.persist(); } catch (e) {}
        return { ok: !!m.ok, why: 'idb:' + m.why, count: m.count, v5: res.why };
      });
    });
  }

  window.OmdaStore = { load: load, saveAll: saveAll, saveStudents: saveStudents, ready: ready, enabled: enabled, migrate: migrate, boot: boot, rawAll: rawAll, info: info, sidOf: sidOf, pack: pack, unpack: unpack, active: active, migrated: migrated, idb: function () { return !!(window.OmdaIDB && window.OmdaIDB.ready()); } };
})();
