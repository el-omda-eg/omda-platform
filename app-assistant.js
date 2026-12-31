
/* =====================================================================
   المساعد الذكي — يقرا صورة كشف الطلبة أو كشف الدرجات وبيسجّلها بنفسه
   في شاشات المنصة (استيراد طلبة / دفعة واحدة). مفيش لصق ولا جدول يتسلّم.
   ---------------------------------------------------------------------
   المفتاح مش هنا: بيتحفظ في خصائص سيرفر Apps Script بتاع محمد،
   والصفحة بتكلم السيرفر وهو اللي بيكلم جوجل.
   ===================================================================== */
(function () {
  var CFG_KEY = 'omda-sync.v1';
  var GRADE_KEY = 'sc-last-grade.v1';
  var GW_WANT = 'ai-10';
  /* بنقبل كل نسخة شغالة: الصفحة تفضل شغالة سواء البوابة اتحدّثت قبله أو بعده */
  var GW_OK = { 'ai-4': 1, 'ai-5': 1, 'ai-6': 1, 'ai-7': 1, 'ai-8': 1, 'ai-9': 1, 'ai-10': 1 };

  var GRADES = { '1': 'الصف الأول الثانوي', '2': 'الصف الثاني الثانوي', '3': 'الصف الثالث الثانوي' };
  var NO_TAKEN = 'لم يمتحن';

  /* ------------------------------------------------------- تخزين وأرقام */
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function cfg() { return lsGet(CFG_KEY, null); }
  /* المالك = الجهاز اللي اتربط أول مرة. المساعدين بيسألوا بالكتابة، بس مش بيضيفوا من صورة */
  function isOwner() {
    var c = cfg();
    return !!(c && c.admin);
  }

  function lat(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 1632); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 1776); });
  }
  function sp(s) { return lat(s).replace(/\s+/g, ' ').trim(); }
  function digits(s) { return lat(s).replace(/[^0-9]/g, ''); }
  function ar(s) { return (String(s || '').match(/[\u0621-\u064A]/g) || []).length; }
  function gradeCode(t) {
    var x = sp(t).replace(/\s/g, '');
    if (!x) return '';
    if (/^(1|الأول|الاول|أول|اول)/.test(x)) return '1';
    if (/^(2|الثاني|التاني|ثاني|تاني)/.test(x)) return '2';
    if (/^(3|الثالث|التالت|ثالث|تالت)/.test(x)) return '3';
    return '';
  }

  /* ------------------------------------------------------------ النقل */
  function post(body) {
    var c = cfg();
    if (!c || !c.url) return Promise.reject(new Error('no-url'));
    return fetch(c.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (r) { return r.json(); });
  }
  function authed(body) {
    var c = cfg();
    if (!c || !c.deviceId || !c.key) return Promise.reject(new Error('not-paired'));
    body.device = c.deviceId;
    body.key = c.key;
    return post(body);
  }

  /* ============================================================ القراءة */
  /* السيرفر بيرجع سطور بعلامة | — بنحوّلها لبيانات، وأي سطر مش مفهوم
     بيتحول «مشكلة» وبيتعرض لمحمد بدل ما يتخمن. */

  function splitLine(line) {
    var t = String(line).replace(/\uFF5C/g, '|').replace(/\t/g, '|');
    return t.split('|').map(function (x) { return sp(x); });
  }

  function isBadMarker(f) { return /^[؟?]/.test(f); }
  function isHeaderRow(f) {
    var a = sp(f[0]).replace(/\s/g, '');
    return /^(كود|الكود|رقم|رقمالكشف|اسم|الاسم)$/.test(a) || /^(كود|الاسم)/.test(a);
  }

  function parseStudents(text) {
    var out = { grade: '', group: '', rows: [], bad: [] };
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var line = String(raw).trim();
      if (!line) return;
      var f = splitLine(line);
      if (isBadMarker(f[0])) { out.bad.push({ raw: line, why: sp(f[1]) || 'السطر مش مقروء' }); return; }
      if (/^(صف|الصف)$/.test(sp(f[0]))) { out.grade = sp(f[1]); return; }
      if (/^(مجموعة|مجموعه|جروب)$/.test(sp(f[0]))) { out.group = sp(f[1]); return; }
      if (isHeaderRow(f)) return;
      if (f.length < 2) { out.bad.push({ raw: line, why: 'السطر ناقص (مفيش فاصل |)' }); return; }
      out.rows.push({
        code: digits(f[0]),
        name: sp(f[1]),
        phone: digits(f[2]),
        parent: digits(f[3]),
        group: sp(f[4]),
        time: sp(f[5])
      });
    });
    return out;
  }

  function parseGrades(text) {
    var out = { group: '', grade: '', rows: [], bad: [] };
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var line = String(raw).trim();
      if (!line) return;
      var f = splitLine(line);
      if (isBadMarker(f[0])) { out.bad.push({ raw: line, why: sp(f[1]) || 'السطر مش مقروء' }); return; }
      if (/^(مجموعة|مجموعه|جروب)$/.test(sp(f[0]))) { out.group = sp(f[1]); return; }
      if (/^(صف|الصف)$/.test(sp(f[0]))) { out.grade = sp(f[1]); return; }
      if (isHeaderRow(f)) return;
      if (f.length < 2) { out.bad.push({ raw: line, why: 'السطر ناقص (مفيش فاصل |)' }); return; }
      out.rows.push({ code: digits(f[0]), hw: sp(f[1]), exam: sp(f[2]) });
    });
    return out;
  }

  /* درجة: "" أو "-" (زي ما هي) أو لم يمتحن أو N أو N/M */
  function cleanScore(v) {
    var t = sp(v);
    if (!t) return { v: '' };
    if (/^[-—–·]$/.test(t)) return { v: '' };
    if (/^لم\s*(يمتحن|يؤدي|يؤدى|يحضر)$/.test(t) || /^(غائب|غايب)$/.test(t)) return { v: NO_TAKEN };
    var m = /^(\d{1,3})(?:\s*\/\s*(\d{1,3}))?$/.exec(t);
    if (!m) return { bad: 'درجة مش مفهومة: ' + t };
    var n = Number(m[1]), mx = m[2] ? Number(m[2]) : 0;
    if (m[2] && (mx <= 0 || n > mx)) return { bad: 'الدرجة أكبر من النهائي: ' + t };
    if (!m[2] && n > 100) return { bad: 'الدرجة كبيرة: ' + t };
    return { v: m[2] ? (n + '/' + mx) : String(n) };
  }

  function codeKey(g, c) { return String(g || '').toLowerCase() + '|' + String(c || '').toLowerCase(); }

  /* -------------------------------------------------- تحقق جدول الطلبة */
  function validateStudents(rows, grade, existing) {
    var ok = [], problems = [], warns = [];
    var seen = {};
    (existing || []).forEach(function (r) {
      if (String(r.grade) !== String(grade)) return;
      seen[codeKey(r.group, r.code || r.roll)] = true;
    });
    rows.forEach(function (r, i) {
      var line = i + 1;
      var why = '';
      if (!r.code) why = 'مفيش كود';
      else if (!/^\d{1,6}$/.test(r.code)) why = 'الكود مش أرقام';
      else if (!r.name) why = 'مفيش اسم';
      else if (ar(r.name) < 2) why = 'الاسم مش واضح';
      if (!why) {
        var k = codeKey(r.group, r.code);
        if (seen[k]) why = 'الكود ' + r.code + ' موجود بالفعل في نفس المجموعة';
        else { seen[k] = true; }
      }
      if (why) { problems.push({ raw: [r.code, r.name].join(' | '), why: why, line: line }); return; }
      if (r.phone && !/^0?\d{8,12}$/.test(r.phone)) warns.push({ name: r.name, why: 'تليفون الطالب شكله غريب: ' + r.phone });
      if (r.parent && !/^0?\d{8,12}$/.test(r.parent)) warns.push({ name: r.name, why: 'تليفون ولي الأمر شكله غريب: ' + r.parent });
      if (!r.group) warns.push({ name: r.name, why: 'مفيش مجموعة' });
      ok.push(r);
    });
    return { ok: ok, problems: problems, warns: warns };
  }

  function studentBlock(rows) {
    return rows.map(function (r) {
      var f = [r.code, r.name, r.phone, r.parent, r.group, r.time];
      while (f.length && !f[f.length - 1]) f.pop();
      return f.join('، ');
    }).join('\n');
  }

  /* -------------------------------------------------- تحقق درجات الدفعة */
  function resolveStudent(students, code) {
    var c = String(code).replace(/^0+/, '') || '0';
    for (var i = 0; i < students.length; i++) {
      var s = students[i];
      var a = String(s.code || '').replace(/^0+/, '') || '0';
      var b = String(s.roll || '').replace(/^0+/, '') || '0';
      if (a === c || b === c) return s;
    }
    return null;
  }

  function validateGrades(rows, students) {
    var ok = [], problems = [], warns = [], seen = {};
    rows.forEach(function (r, i) {
      var line = i + 1;
      if (!r.code) { problems.push({ raw: r.code + ' | ' + r.hw + ' | ' + r.exam, why: 'مفيش كود', line: line }); return; }
      var st = resolveStudent(students, r.code);
      if (!st) { problems.push({ raw: r.code + ' | ' + r.hw + ' | ' + r.exam, why: 'مفيش طالب بالكود ' + r.code + ' في المجموعة دي', line: line }); return; }
      if (seen[st.id || st.code]) { problems.push({ raw: r.code, why: 'الطالب مكرر في نفس الصورة', line: line }); return; }
      var h = cleanScore(r.hw), e = cleanScore(r.exam);
      if (h.bad) { problems.push({ raw: r.code + ' | ' + r.hw, why: 'درجة الواجب ' + h.bad, line: line }); return; }
      if (e.bad) { problems.push({ raw: r.code + ' | ' + r.exam, why: 'درجة الامتحان ' + e.bad, line: line }); return; }
      if (!h.v && !e.v) { problems.push({ raw: r.code, why: 'مفيش أي درجة في السطر', line: line }); return; }
      seen[st.id || st.code] = true;
      ok.push({ code: r.code, hw: h.v, exam: e.v, name: st.name || '' });
    });
    return { ok: ok, problems: problems, warns: warns };
  }

  function gradeBlock(group, rows) {
    var out = [];
    if (group && !/[-\u2013\u2014\/]/.test(group)) out.push('مجموعة ' + group);
    rows.forEach(function (r) {
      out.push([r.code, r.hw || '-', r.exam || '-'].join('\t'));
    });
    return out.join('\n');
  }

  /* ============================================================== الصورة */
  function fileToImage(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error('read')); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { rej(new Error('decode')); };
        img.onload = function () {
          try {
            var MAX = 1600;
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if (!w || !h) { rej(new Error('decode')); return; }
            var k = Math.min(1, MAX / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
            var cv = document.createElement('canvas');
            cv.width = cw; cv.height = ch;
            var cx = cv.getContext('2d');
            cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch);
            cx.drawImage(img, 0, 0, cw, ch);
            var url = cv.toDataURL('image/jpeg', 0.85);
            res({ dataUrl: url, b64: url.slice(url.indexOf(',') + 1) });
          } catch (e) { rej(e); }
        };
        img.src = String(fr.result);
      };
      fr.readAsDataURL(file);
    });
  }

  /* ================================================================= UI */
  var el = function (tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k === 'style') n.setAttribute('style', attrs[k]);
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  };

  var CSS = 'position:fixed;inset:0;z-index:2147483000;background:#061a1d;color:#eaf7f4;' +
    'font-family:inherit;direction:rtl;overflow-y:auto;padding:16px 14px 28px;display:flex;flex-direction:column;gap:12px';
  var BTN = 'min-height:48px;border-radius:14px;border:1px solid #2dd4bf;background:rgba(45,212,191,.12);' +
    'color:#5eead4;font:inherit;font-weight:700;padding:0 16px;cursor:pointer';
  var BTN2 = BTN + ';background:#14b8a6;color:#04211f';
  var BTN3 = BTN + ';border-color:#64748b;color:#94a3b8;background:transparent';
  var INP = 'min-height:48px;border-radius:12px;border:1px solid #1f5f59;background:#0b2f2d;color:#eaf7f4;' +
    'font:inherit;padding:0 12px;width:100%;box-sizing:border-box';
  var P = 'margin:0;line-height:1.7;font-size:15px;color:#cfe9e4';
  var SM = 'margin:0;line-height:1.6;font-size:13px;color:#8fb8b2';
  var H = 'margin:0;font-size:18px;font-weight:800';

  var root = null, state = {}, photo = null, busy = false, lastBlock = '', pickError = '';

  function close() { if (root && root.parentNode) root.parentNode.removeChild(root); root = null; }
  function note(t, s) { return el('p', { style: s || P, text: t }); }
  function head(title, back) {
    var row = el('div', { style: 'display:flex;align-items:center;gap:8px' }, [
      el('button', { style: BTN + ';flex:none', text: '✕', onclick: close }),
      el('h2', { style: H + ';flex:1', text: title })
    ]);
    if (back) row.insertBefore(el('button', { style: BTN + ';flex:none', text: '‹', onclick: back }), row.firstChild);
    return row;
  }
  function msg(t, ok) { return el('p', { style: P + ';color:' + (ok ? '#5eead4' : '#fca5a5'), text: t }); }
  function card(kids) {
    return el('div', { style: 'border:1px solid rgba(94,234,212,.22);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:10px;background:rgba(255,255,255,.03)' }, kids);
  }
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
    return new Promise(function (res, rej) {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, txt.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) res(); else rej(new Error('copy'));
      } catch (e) { rej(e); }
    });
  }

  function open() {
    if (window.__omdaHelper && window.__omdaHelper()) return;
    close();
    root = el('div', { style: CSS, dir: 'rtl', id: 'omda-ai-screen' });
    document.body.appendChild(root);
    state = { step: 'boot', mode: 'students', grade: '', group: '', info: null };
    photo = null; pickError = ''; busy = false;
    render();
    boot();
  }

  function render() {
    if (!root) return;
    root.innerHTML = '';
    if (state.step === 'boot') { root.appendChild(head('المساعد الذكي')); root.appendChild(note('بجرّب السيرفر…')); return; }
    if (state.step === 'gate') return renderGate();
    if (state.step === 'version') return renderVersion();
    if (state.step === 'key') return renderKey();
    if (state.step === 'review' || state.step === 'applied' || state.step === 'applying') return renderApplied();
    return renderHome();
  }

  function boot() {
    var c = cfg();
    if (!c || !c.url || !c.deviceId || !c.key) { state.step = 'gate'; render(); return; }
    post({ action: 'hello' }).then(function (r) {
      if (!r || !r.ok) { state.step = 'gate'; state.err = 'الرابط مش شغال'; render(); return; }
      if (!GW_OK[r.gw]) { state.step = 'version'; render(); return; }
      return authed({ action: 'aiStatus' }).then(function (s) {
        if (!s || !s.ok) {
          state.step = s && s.error === 'unauthorized' ? 'gate' : 'key';
          state.err = s && s.error === 'unauthorized' ? 'الجهاز مش مربوط صح. ادخل من شاشة المزامنة.' : '';
          render(); return;
        }
        state.info = s;
        state.step = s.hasKey ? 'home' : 'key';
        render();
      });
    }).catch(function () { state.step = 'gate'; state.err = 'مش عارف أوصل للسيرفر'; render(); });
  }

  function renderGate() {
    root.appendChild(head('المساعد الذكي'));
    root.appendChild(card([
      note('المساعد الذكي بيشتغل من سيرفرك (Apps Script)، فلازم المزامنة تكون متظبطة الأول.'),
      state.err ? msg(state.err, false) : null,
      el('button', {
        style: BTN2, text: 'افتح شاشة المزامنة',
        onclick: function () { close(); if (window.OmdaSync && window.OmdaSync.open) window.OmdaSync.open(); }
      })
    ]));
  }

  function renderVersion() {
    root.appendChild(head('السيرفر قديم'));
    var out2 = el('div');
    root.appendChild(card([
      note('السيرفر اللي عندك مش فيه المساعد الذكي. لازم تلزق نسخة الكود الجديدة:'),
      note('١) اضغط «انسخ كود السيرفر» تحت.', SM),
      note('٢) افتح script.google.com → مشروعك → اختار الكل (Select all) وامسح → الصق → احفظ.', SM),
      note('٣) Deploy → Manage deployments → ✏️ → Version: New version → Deploy.', SM),
      note('الخطوات دي مش بتمسح بياناتك ولا مفاتيح أجهزتك.', SM),
      el('button', {
        style: BTN2, text: 'انسخ كود السيرفر',
        onclick: function () {
          copyText(window.GATEWAY || '').then(function () {
            out2.innerHTML = '';
            out2.appendChild(msg('اتنسخ ✓ — الصقه في محرر Apps Script بدل القديم، وبعدها Deploy → New version.', true));
          }).catch(function () {
            out2.innerHTML = '';
            out2.appendChild(msg('مقدرتش أنسخ لوحدي. جرب من كروم.', false));
          });
        }
      }),
      out2,
      el('button', {
        style: BTN3, text: 'افتح شاشة المزامنة',
        onclick: function () { close(); if (window.OmdaSync && window.OmdaSync.open) window.OmdaSync.open(); }
      })
    ]));
  }

  function renderKey() {
    root.appendChild(head('مفتاح المساعد'));
    var inp = el('input', { style: INP + ';direction:ltr;text-align:left', placeholder: 'AIza…', autocomplete: 'off', spellcheck: 'false' });
    var out = el('div');
    root.appendChild(card([
      note('المساعد محتاج مفتاح من جوجل (مجاني) عشان يقرا الصور. بيتعمل مرة واحدة، وبيتحفظ في سيرفرك انت — مش في الصفحة.'),
      note('١) افتح من كروم: aistudio.google.com/apikey', SM),
      note('٢) اضغط Create API key واختار حسابك.', SM),
      note('٣) انسخ المفتاح (بيبدأ بـ AIza) والصقه تحت.', SM),
      inp,
      el('button', {
        style: BTN2, text: 'احفظ المفتاح',
        onclick: function () {
          var k = inp.value.trim();
          if (k.length < 20) { out.innerHTML = ''; out.appendChild(msg('المفتاح قصير. اتأكد إنك نسخته كله.', false)); return; }
          out.innerHTML = ''; out.appendChild(note('بتأكد من المفتاح مع جوجل…'));
          authed({ action: 'aiKey', apiKey: k }).then(function (r) {
            out.innerHTML = '';
            if (r && r.ok) {
              inp.value = '';
              out.appendChild(msg('المفتاح اتحفظ واتأكد ✓', true));
              setTimeout(function () { state.step = 'home'; render(); }, 900);
              return;
            }
            var m = {
              key_rejected: 'جوجل رفضت المفتاح ده. اتأكد إنك نسخته كامل وجرب تاني.',
              bad_key: 'شكل المفتاح مش صح.',
              google_unreachable: 'مش عارف أوصل لجوجل من السيرفر. جرب تاني بعد شوية.',
              not_admin: 'المفتاح بيتحفظ من جهاز محمد الأساسي بس.',
              no_perm: 'السيرفر مش متصرّح له يكلم جوجل. محتاج إذن جديد من صاحب المشروع.'
            };
            out.appendChild(msg(m[r && r.error] || ('مقدرتش أحفظ المفتاح (' + (r && r.error) + ').'), false));
          }).catch(function (e) { out.innerHTML = ''; out.appendChild(msg('مقدرتش أكلم السيرفر (' + e.message + ').', false)); });
        }
      }),
      out
    ]));
  }

  function gradeSelect() {
    var cur = state.grade || lsGet(GRADE_KEY, '1') || '1';
    if (cur === '1' || cur === '2' || cur === '3') { /* ok */ } else cur = '1';
    var sel = el('select', {
      style: INP, 'aria-label': 'الصف',
      onchange: function () { state.grade = sel.value; state.group = ''; lsSet(GRADE_KEY, sel.value); render(); }
    });
    ['1', '2', '3'].forEach(function (g) {
      var o = el('option', { value: g, text: GRADES[g] });
      if (String(cur) === g) o.selected = true;
      sel.appendChild(o);
    });
    state.grade = String(cur);
    return sel;
  }

  function groupSelect(students) {
    var groups = [];
    students.forEach(function (s) {
      if (String(s.grade) !== String(state.grade)) return;
      var g = String(s.group || '').trim();
      if (g && groups.indexOf(g) < 0) groups.push(g);
    });
    groups.sort(function (a, b) { return a.localeCompare(b, 'ar'); });
    if (!groups.length) return note('مفيش مجموعات في الصف ده على الجهاز.', SM);
    var sel = el('select', {
      style: INP, 'aria-label': 'المجموعة',
      onchange: function () { state.group = sel.value; render(); }
    });
    sel.appendChild(el('option', { value: '', text: 'اختار المجموعة' }));
    groups.forEach(function (g) {
      var o = el('option', { value: g, text: g });
      if (state.group === g) o.selected = true;
      sel.appendChild(o);
    });
    if (!state.group && groups.length === 1) state.group = groups[0];
    return sel;
  }

  function renderHome() {
    root.appendChild(head('المساعد الذكي'));
    var info = state.info || {};
    var body = [];

    body.push(note('اسأل عن أي حاجة في المنصة', P));
    var askInp = el('input', { style: INP, placeholder: 'كام واحد في مجموعة قياس؟ مين متأخر في الفلوس؟ هاتلي طالب 30' });
    body.push(askInp);
    body.push(el('button', {
      style: BTN, text: 'اسأل',
      onclick: function () {
        var v = askInp.value.trim(); if (!v) return;
        close();
        if (window.OmdaVoice && window.OmdaVoice.ask) window.OmdaVoice.ask(v);
      }
    }));
    body.push(note('أو صوّر الكشف بخط واضح، والمساعد يضيف الطلبة في المنصة بنفسه — مفيش لصق.'));
    body.push(el('div', { style: 'display:flex;gap:8px' }, [
      el('button', {
        style: (state.mode === 'students' ? BTN2 : BTN) + ';flex:1',
        text: 'جدول طلبة',
        onclick: function () { state.mode = 'students'; render(); }
      }),
      el('button', {
        style: (state.mode === 'grades' ? BTN2 : BTN) + ';flex:1',
        text: 'درجات',
        onclick: function () { state.mode = 'grades'; render(); }
      })
    ]));

    /* الترتيب واحد في الحالتين: الصف الأول، وبعده المجموعة — مفيش قراءة
       من غير ما نعرف الطلبة أو الدرجات بتاعة أنهي مجموعة */
    body.push(el('span', { style: SM, text: 'الصف' }));
    body.push(gradeSelect());
    body.push(el('span', { style: SM, text: 'المجموعة' }));
    body.push(groupSelect(state.rowsCache || []));
    if (state.rowsCache === undefined) {
      body.push(note('بقرا طلبة الجهاز…', SM));
      loadRows().then(function (rows) { state.rowsCache = rows; if (root && state.step === 'home') render(); });
    }

    var prev = el('div');
    if (photo) {
      prev.appendChild(el('img', { src: photo.dataUrl, style: 'width:100%;border-radius:12px;border:1px solid #1f5f59;display:block' }));
      prev.appendChild(el('button', {
        style: BTN3 + ';margin-top:8px;width:100%', text: 'امسح الصورة',
        onclick: function () { photo = null; render(); }
      }));
    }
    /* قراءة الصور لصاحب المنصة بس: الجهاز المساعد بيسأل بالكتابة، ومش بيضيف طلبة من صورة */
    var owner = isOwner();
    var fCam = el('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none' });
    var fGal = el('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    function onPick(e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      pickError = '';
      fileToImage(f).then(function (r) { photo = r; render(); })
        .catch(function () { pickError = 'مقدرتش أقرا الصورة دي. جرب صورة تانية من الكاميرا.'; render(); });
    }
    fCam.addEventListener('change', onPick);
    fGal.addEventListener('change', onPick);
    if (owner) {
      prev.appendChild(el('div', { style: 'display:flex;gap:8px;margin-top:8px' }, [
        el('button', { style: BTN + ';flex:1', text: 'صوّر', onclick: function () { fCam.click(); } }),
        el('button', { style: BTN + ';flex:1', text: 'من المعرض', onclick: function () { fGal.click(); } })
      ]));
    } else {
      prev.appendChild(note('قراءة الصور من صاحب المنصة بس. اسألني بالكتابة وأنا أجاوبك من بيانات الجهاز.', SM));
    }
    prev.appendChild(fCam); prev.appendChild(fGal);
    if (pickError) prev.appendChild(msg(pickError, false));
    body.push(prev);

    var ready = !!photo && !busy && !!state.group;
    var goOut = el('div');
    body.push(el('button', {
      style: BTN2 + ';width:100%' + (ready ? '' : ';opacity:.5'),
      text: busy ? 'بقرا الصورة… يتيمه ١٠–٣٠ ثانية' : 'اقرأ الصورة',
      onclick: function () { if (!ready) return; doRead(goOut); }
    }));
    body.push(goOut);
    if (!state.group) body.push(note('اختار المجموعة الأول — الطلبة والدرجات بيتسجلوا على مجموعة واحدة.', SM));
    if (state.err) body.push(msg(state.err, false));

    root.appendChild(card(body));
  }

  /* صفوف المنصة بتتخزن كمصفوفات — بنحولها لكائنات */
  function toObj(r) {
    if (!r || !Array.isArray(r)) return r || {};
    return {
      id: r[0], name: r[1], grade: r[2], phone: r[3], code: r[4], roll: r[9] || r[4],
      parent: r[14], group: r[15], del: r[23] || '',
      att: parseInt(r[11] || '0', 36) || 0, pay: parseInt(r[12] || '0', 36) || 0
    };
  }
  function loadRows() {
    if (window.OmdaSync && window.OmdaSync.readRows) {
      return window.OmdaSync.readRows().then(function (list) { return (list || []).map(toObj); }).catch(function () { return []; });
    }
    return Promise.resolve([]);
  }

  function doRead(out) {
    busy = true;
    state.err = '';
    render();
    var body = { action: 'aiRead', mode: state.mode, image: photo.b64, mime: 'image/jpeg' };
    (state.rowsCache ? Promise.resolve(state.rowsCache) : loadRows()).then(function (rows) {
      state.rowsCache = rows || [];
      return authed(body);
    }).then(function (r) {
      busy = false;
      if (!r || !r.ok) {
        var m = {
          no_key: 'مفيش مفتاح محفوظ. لازم تدخل المفتاح تاني.',
          daily_limit: 'خلصت حد اليوم (' + (r && r.limit) + ' صورة). بكرة يرجع.',
          key_rejected: 'جوجل رفضت المفتاح. اعمله مفتاح جديد والصقه تاني.',
          quota: 'خلصت حصة النهاردة من المساعد الذكي عند جوجل. بترجع بكرة.',
          busy: 'جوجل مشغولة دلوقتي. جرب تاني بعد شوية.',
          google_error: 'جوجل مشغولة دلوقتي. جرب تاني بعد شوية.',
          model_failed: 'الموديل وقف وهو بيقرا. جرب تاني.',
          google_unreachable: 'مش قادر أوصل لجوجل من السيرفر. جرب تاني بعد شوية.',
          image_too_big: 'الصورة كبيرة أوي. جرب صورة أصغر.',
          image_too_small: 'الصورة فاضية. صوّر تاني.',
          unauthorized: 'الجهاز مش مربوط. ادخل من شاشة المزامنة.',
          model_missing: 'موديل القراءة مش متاح دلوقتي. جرب تاني.',
          no_perm: 'السيرفر مش متصرّح له يكلم جوجل. محتاج إذن جديد من صاحب المشروع.'
        };
        state.err = m[r && r.error] || ('مقدرتش أقرا الصورة (' + (r && r.error) + ').');
        if (r && r.error === 'no_key') state.step = 'key';
        render();
        return;
      }
      buildResult(r.text);
    }).catch(function (e) {
      busy = false;
      state.err = 'مقدرتش أكلم السيرفر (' + e.message + '). جرب تاني.';
      render();
    });
  }

  function buildResult(text) {
    var res;
    if (state.mode === 'students') {
      var p = parseStudents(text);
      var gFrom = gradeCode(p.grade);
      if (gFrom) { state.grade = gFrom; lsSet(GRADE_KEY, gFrom); }
      if (p.group) {
        p.rows.forEach(function (r) { if (!r.group) r.group = p.group; });
      } else if (state.group) {
        p.rows.forEach(function (r) { if (!r.group) r.group = state.group; });
      }
      var v = validateStudents(p.rows, state.grade, state.rowsCache || []);
      res = {
        mode: 'students',
        grade: state.grade,
        gradeFromSheet: p.grade,
        groupFromSheet: p.group,
        ok: v.ok, problems: v.problems.concat(p.bad), warns: v.warns,
        block: studentBlock(v.ok)
      };
    } else {
      var pg = parseGrades(text);
      var g2 = gradeCode(pg.grade);
      if (g2) { state.grade = g2; lsSet(GRADE_KEY, g2); }
      var students = (state.rowsCache || []).filter(function (s) {
        return String(s.grade) === String(state.grade) && String(s.group || '').trim() === String(state.group).trim();
      });
      var vg = validateGrades(pg.rows, students);
      res = {
        mode: 'grades',
        grade: state.grade,
        group: state.group,
        ok: vg.ok, problems: vg.problems.concat(pg.bad), warns: vg.warns,
        block: gradeBlock(state.group, vg.ok)
      };
    }
    lastBlock = res.block;
    state.result = res;
    state.undone = false;
    state.applied = null;
    applyResult(res);
  }

  function renderApplied() {
    var r = state.result || { ok: [], problems: [], warns: [] };
    var a = state.applied;
    root.appendChild(head('المساعد الذكي', function () { state.step = 'home'; render(); }));

    if (state.step === 'applying') {
      root.appendChild(card([note('بسجّل في المنصة…', P)]));
      return;
    }

    if (state.undone) {
      root.appendChild(card([msg('اتلغى — البيانات رجعت زي ما كانت.', true)]));
    } else if (!a) {
      root.appendChild(card([note('مفيش حاجة اتسجلت.', P)]));
    } else if (!a.ok) {
      root.appendChild(card([
        msg('مقدرتش أسجّل لوحده: ' + (a.why || 'مشكلة في الشاشة'), false),
        note('مش هسيب لك جدول تلزقه — دوس «جرب تاني» وأنا أعيد التسجيل بنفسي.', SM),
        el('button', { style: BTN, text: 'جرب تاني', onclick: function () { applyResult(state.result); } })
      ]));
    } else {
      var line = shortLine(r, a);
      root.appendChild(card([
        msg(line, true),
        el('div', { style: 'display:flex;gap:8px;margin-top:8px' }, [
          el('button', {
            style: BTN3, text: 'تراجع',
            onclick: function () { undoApplied(); }
          })
        ])
      ]));
    }

    if (r.problems && r.problems.length) {
      var list = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
      r.problems.forEach(function (p) {
        list.appendChild(el('div', {
          style: 'border-inline-start:3px solid #fca5a5;padding:6px 8px;background:rgba(252,165,165,.07);border-radius:8px'
        }, [
          el('div', { style: 'font-size:14px;color:#ffd9d3', text: p.why }),
          el('div', { style: 'font-size:12px;color:#8fb8b2;text-align:right', dir: 'auto', text: String(p.raw || '').slice(0, 60) })
        ]));
      });
      root.appendChild(card([note('مشاكل — السطور دي مش هتتدخل، صلّحها بإيدك:', SM), list]));
    }
    if (r.warns && r.warns.length) {
      root.appendChild(card([note('ملاحظات (اتسجلت زي ما هي):', SM)].concat(r.warns.slice(0, 8).map(function (w) {
        return note('• ' + w.why + (w.name ? (' — ' + w.name) : ''), SM);
      }))));
    }

    root.appendChild(el('div', { style: 'display:flex;gap:8px' }, [
      el('button', {
        style: BTN, text: 'صوّر تاني', onclick: function () {
          photo = null; state.applied = null; state.undone = false; state.step = 'home'; state.err = ''; render();
        }
      }),
      el('button', {
        style: BTN3, text: 'من الأول', onclick: function () { close(); open(); }
      })
    ]));
  }


  function applyResult(res) {
    if (!res || !res.ok || !res.ok.length) { state.step = 'applied'; render(); return; }
    state.step = 'applying';
    state.applied = null;
    render();
    var snap = snapshotData();
    var run = res.mode === 'students'
      ? applyStudents(res.grade, res.block)
      : applyGrades(res.grade, res.group, res.block);
    run.then(function (out) {
      state.applied = {
        ok: !!(out && out.ok),
        why: (out && out.why) || '',
        flash: (out && out.flash) || '',
        undo: (out && out.undo) || null,
        snap: snap,
        count: res.ok.length
      };
      state.step = 'applied';
      render();
    }).catch(function (e) {
      state.applied = { ok: false, why: 'حصلت مشكلة (' + (e && e.message) + ')', count: res.ok.length, snap: snap };
      state.step = 'applied';
      render();
    });
  }

  function undoApplied() {
    var a = state.applied || {};
    if (a.undo) {
      try { a.undo.click(); } catch (e) {}
      state.undone = true;
      state.step = 'applied';
      render();
      return;
    }
    if (!restoreData(a.snap || {})) {
      state.applied = { ok: false, why: 'مقدرتش أرجّع. ارجع من نسخة احتياطية لو محتاج.', count: a.count };
      render();
      return;
    }
    state.undone = true;
    render();
    setTimeout(function () { location.reload(); }, 900);
  }

  function shortLine(r, a) {
    var n = (a && a.count) || (r.ok ? r.ok.length : 0);
    var num = arNum(n);
    if (r.mode === 'students') {
      return 'اتضاف ' + num + (n === 1 ? ' طالب' : ' طالب') + ' في ' + (GRADES[r.grade] || '—') + '.';
    }
    return 'اتسجلت درجات ' + num + (n === 1 ? ' طالب' : ' طالب') + ' في ' + (r.group ? 'مجموعة ' + r.group : (GRADES[r.grade] || '—')) + '.';
  }

  function arNum(n) {
    var d = '٠١٢٣٤٥٦٧٨٩';
    return String(n).replace(/[0-9]/g, function (x) { return d.charAt(Number(x)); });
  }


  /* ------------------------------------------------ التسجيل في المنصة مباشرة */
  /* بنسجّل النتيجة في شاشات المنصة نفسها بدل ما نسلّمه جدول يلزقه. */

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function liveButtons() {
    return Array.prototype.slice.call(document.querySelectorAll('button')).filter(function (b) {
      return b.offsetParent !== null;
    });
  }
  function btnHas(t) {
    var bs = liveButtons();
    for (var i = 0; i < bs.length; i++) if ((bs[i].innerText || '').trim().indexOf(t) >= 0) return bs[i];
    return null;
  }
  function btnExact(t) {
    var bs = liveButtons();
    for (var i = 0; i < bs.length; i++) if ((bs[i].innerText || '').trim() === t) return bs[i];
    return null;
  }
  function btnStarts(t) {
    var bs = liveButtons(), hit = null;
    for (var i = 0; i < bs.length; i++) if ((bs[i].innerText || '').trim().indexOf(t) === 0) hit = bs[i];
    return hit;
  }
  function setArea(ta, v) {
    var d = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
    d.set.call(ta, v);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* صورة من بيانات الطلبة على الجهاز — بترجع زي ما كانت لو ضغط «تراجع» */
  var DATA_KEYS = ['sc-students.', 'sc-last-grade.'];
  function isDataKey(k) {
    for (var i = 0; i < DATA_KEYS.length; i++) if (k.indexOf(DATA_KEYS[i]) === 0) return true;
    return false;
  }
  function snapshotData() {
    var snap = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && isDataKey(k)) snap[k] = localStorage.getItem(k);
      }
    } catch (e) {}
    return snap;
  }
  function restoreData(snap) {
    var now = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && isDataKey(k)) now.push(k);
      }
      now.forEach(function (k) { if (!(k in snap)) { try { localStorage.removeItem(k); } catch (e) {} } });
      Object.keys(snap).forEach(function (k) { try { localStorage.setItem(k, snap[k]); } catch (e) {} });
      return true;
    } catch (e) { return false; }
  }

  /* بيدوس على «تأكيد: …» بتاع المنصة ويرجّع نص اللي حصل */
  function pressConfirm() {
    var c = btnStarts('تأكيد');
    if (!c) return { ok: false, why: 'مفيش زرار تأكيد في الشاشة' };
    if (c.disabled) return { ok: false, why: 'زرار التأكيد مقفول — يمكن الصف مش متحدد' };
    c.click();
    return { ok: true };
  }

  /* كشف طلبة: استيراد طلبة → الصف → الجدول → تأكيد */
  function applyStudents(grade, block) {
    return Promise.resolve().then(async function () {
      var cancel = btnExact('إلغاء');
      if (cancel) { cancel.click(); await wait(400); }
      var tab = btnHas('إضافة طالب');
      if (!tab) return { ok: false, why: 'مش لاقي «إضافة طالب»' };
      tab.click(); await wait(550);
      var imp = btnHas('استيراد طلبة');
      if (!imp) {
        var back = btnExact('إلغاء');
        if (back) { back.click(); await wait(450); imp = btnHas('استيراد طلبة'); }
      }
      if (!imp) return { ok: false, why: 'مش لاقي «استيراد طلبة»' };
      imp.click(); await wait(550);
      var radios = document.querySelectorAll('input[name="grade-import"]');
      var idx = Number(grade) - 1;
      if (!radios[idx]) return { ok: false, why: 'مش لاقي اختيار الصف' };
      radios[idx].click(); await wait(400);
      var ta = document.querySelector('textarea[aria-label="جدول الطلبة"]');
      if (!ta) return { ok: false, why: 'مش لاقي خانة الجدول' };
      setArea(ta, block); await wait(700);
      var press = pressConfirm();
      if (!press.ok) return press;
      await wait(1500);
      var flash = document.querySelector('.sc-scan-ok') || document.querySelector('.sc-flash-label');
      var done = btnExact('تم');
      if (done) { done.click(); await wait(400); }
      return { ok: true, flash: flash ? (flash.innerText || '').trim() : '' };
    });
  }

  /* درجات: التسجيل السريع → الصف → المجموعة → دفعة واحدة → الجدول → تأكيد */
  function applyGrades(grade, group, block) {
    block = String(block || '').split('\n').filter(function (l) {
      return String(l).indexOf('مجموعة ') !== 0;
    }).join('\n');
    return Promise.resolve().then(async function () {
      var cancel = btnExact('إلغاء');
      if (cancel) { cancel.click(); await wait(400); }
      var tab = btnHas('التسجيل السريع');
      if (!tab) return { ok: false, why: 'مش لاقي «التسجيل السريع»' };
      tab.click(); await wait(550);
      var g = btnExact(GRADES[grade] || '');
      if (g) { g.click(); await wait(450); }
      var grp = btnExact('مجموعة ' + String(group || '')) || btnExact(String(group || ''));
      if (grp) { grp.click(); await wait(450); }
      var bulk = btnExact('دفعة واحدة');
      if (!bulk) {
        var back2 = btnExact('إلغاء');
        if (back2) { back2.click(); await wait(450); bulk = btnExact('دفعة واحدة'); }
      }
      if (!bulk) return { ok: false, why: 'مش لاقي «دفعة واحدة»' };
      bulk.click(); await wait(550);
      var ta = document.querySelector('textarea[aria-label="درجات دفعة واحدة"]');
      if (!ta) return { ok: false, why: 'مش لاقي خانة الدرجات' };
      setArea(ta, block); await wait(700);
      var press = pressConfirm();
      if (!press.ok) return press;
      await wait(1500);
      var flash = document.querySelector('.sc-flash-label') || document.querySelector('.sc-scan-ok');
      var undoBtn = document.querySelector('.sc-undo-att');
      return { ok: true, flash: flash ? (flash.innerText || '').trim() : '', undo: undoBtn || null };
    });
  }


  /* --------------------------------------------------------------- زر عائم */
  function fab() {
    if (document.getElementById('omda-ai-fab')) return;
    /* جهاز المساعد: باب المساعد الذكي مش موجود خالص — مش مرفوض، بيتشال */
    if (window.__omdaHelper && window.__omdaHelper()) return;
    var b = el('button', {
      id: 'omda-ai-fab', title: 'المساعد الذكي',
      style: 'position:fixed;left:60px;bottom:58px;z-index:2147482000;width:44px;height:44px;' +
        'border-radius:50%;border:1px solid #2dd4bf;background:rgba(6,26,29,.92);color:#5eead4;font-size:19px;cursor:pointer',
      text: '✨', onclick: open
    });
    document.body.appendChild(b); if (window.OmdaGate) window.OmdaGate.add(b);
  }

  window.OmdaAI = {
    open: open,
    parseStudents: parseStudents,
    parseGrades: parseGrades,
    validateStudents: validateStudents,
    validateGrades: validateGrades,
    studentBlock: studentBlock,
    gradeBlock: gradeBlock,
    cleanScore: cleanScore
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fab);
  else fab();
})();


;

/* =====================================================================
   المساعد الصوتي — «يا عمدة»
   ---------------------------------------------------------------------
   قاعدتين بيتحكم في كل حاجة هنا:
   1) أي رقم أو اسم أو تاريخ بيقوله المساعد لازم يكون جاي من بيانات الجهاز
      نفسها (نفس الصفوف اللي المنصة بتقراها)، مش من كلام الموديل.
      الموديل بس بيحوّل الجملة لأمر، ولو البيانات مش موجودة بنقول
      «مش عندي المعلومة دي» بدل ما نخمن.
   2) السماع بيبدأ لوحده مع المنصة، وبيفضل شغال وانت بتتنقل بين شاشاتها،
      وبيقول بصراحة لو وقف (الشاشة قفلت، المنصة في الخلفية، المايك مقفول).
   ===================================================================== */
(function () {
  'use strict';

  var CFG_KEY = 'omda-sync.v1';
  var PREF_KEY = 'omda-voice.v3';
  var WAKE_KEY = 'omda-voice-wake.v2';
  var GRADES = { '1': 'الصف الأول الثانوي', '2': 'الصف الثاني الثانوي', '3': 'الصف الثالث الثانوي' };
  var HONEST = 'مش عندي المعلومة دي.';
  var DEF_PAUSE = 1600;          /* مدة السكوت اللي بنعتبرها نهاية الكلام */
  var QUIET_LEVEL = 0.015;       /* أقل مستوى صوت نعتبره «مفيش صوت» */

  /* ------------------------------------------------------------ تفضيلات */
  function prefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem(PREF_KEY) || 'null'); } catch (e) { p = null; }
    if (!p || typeof p !== 'object') p = {};
    return {
      auto: p.auto !== false,                    /* السماع يبدأ لوحده */
      pauseMs: Math.max(600, Math.min(4000, Number(p.pauseMs) || DEF_PAUSE))
    };
  }
  function setPrefs(p) {
    var cur = prefs(), k;
    for (k in p) if (p.hasOwnProperty(k)) cur[k] = p[k];
    try { localStorage.setItem(PREF_KEY, JSON.stringify(cur)); } catch (e) {}
    return cur;
  }

  /* ------------------------------------------------------------ أدوات نص */
  function lat(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 1632); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 1776); });
  }
  function norm(s) {
    return lat(s)
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .toLowerCase()
      .replace(/omda/g, ' عمده ')
      .replace(/hey/g, ' هي ')
      .replace(/[^\u0621-\u064A0-9a-z ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function digitsOf(s) { return lat(s).replace(/[^0-9]/g, ''); }

  /* كل الأرقام اللي في نص، من غير تجميع (18/20 = 18 و 20) */
  function numsIn(s) {
    var t = lat(s), out = [], m, re = /[0-9]+/g;
    while ((m = re.exec(t)) !== null) out.push(m[0]);
    return out;
  }

  /* أرقام بالكلام: «خمسة وعشرين» = 25، «مية» = 100 */
  var NUM_U = { 'واحد': 1, 'واحده': 1, 'اتنين': 2, 'اثنين': 2, 'تنين': 2, 'تلاته': 3, 'ثلاثه': 3, 'اربعه': 4, 'خمسه': 5, 'سته': 6, 'سبعه': 7, 'تمانيه': 8, 'ثمانيه': 8, 'تسعه': 9, 'عشره': 10 };
  var NUM_T = { 'عشرين': 20, 'تلاتين': 30, 'ثلاثين': 30, 'اربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70, 'تمانين': 80, 'ثمانين': 80, 'تسعين': 90 };
  var NUM_TEEN = { 'حداشر': 11, 'احداشر': 11, 'اتناشر': 12, 'اثناشر': 12, 'تلاتاشر': 13, 'ثلاثتاشر': 13, 'اربعتاشر': 14, 'خمستاشر': 15, 'ستاشر': 16, 'سبعتاشر': 17, 'تمنتاشر': 18, 'تمانتعاشر': 18, 'تسعتاشر': 19 };
  function isNumWord(w) { return NUM_U[w] !== undefined || NUM_T[w] !== undefined || NUM_TEEN[w] !== undefined || w === 'ميه' || w === 'مئه' || w === 'ماءه'; }
  function wordsToDigits(text) {
    var toks = norm(text).split(' ');
    var flat = [];
    toks.forEach(function (w) {
      if (w.length > 1 && w.charAt(0) === 'و' && isNumWord(w.slice(1))) { flat.push('و'); flat.push(w.slice(1)); }
      else flat.push(w);
    });
    var out = [];
    var i = 0;
    while (i < flat.length) {
      var w = flat[i];
      if (NUM_TEEN[w] !== undefined) { out.push(String(NUM_TEEN[w])); i++; continue; }
      if (NUM_T[w] !== undefined) {
        var v = NUM_T[w];
        if (flat[i + 1] === 'و' && NUM_U[flat[i + 2]] !== undefined) { v += NUM_U[flat[i + 2]]; i += 3; } else i++;
        out.push(String(v)); continue;
      }
      if (w === 'ميه' || w === 'مئه' || w === 'ماءه') {
        var h = 100;
        if (flat[i + 1] === 'و' && NUM_U[flat[i + 2]] !== undefined) { h += NUM_U[flat[i + 2]]; i += 3; } else i++;
        out.push(String(h)); continue;
      }
      if (NUM_U[w] !== undefined) {
        if (flat[i + 1] === 'و' && NUM_T[flat[i + 2]] !== undefined) { out.push(String(NUM_T[flat[i + 2]] + NUM_U[w])); i += 3; continue; }
        out.push(String(NUM_U[w])); i++;
        continue;
      }
      out.push(w); i++;
    }
    return out.join(' ');
  }

  /* -------------------------------------------------------- كلمة التنبيه */
  var WAKE_DEFAULTS = [
    { label: 'هاي عمدة', on: true, forms: ['هاي عمدة', 'هاي عمده', 'هاى عمدة', 'هاي العمدة', 'يا عمدة', 'يا عمده', 'يا العمدة', 'يا العمده', 'عمدة', 'عمده', 'هي عمدة', 'هي عمده', 'هيومده', 'هي أومدا', 'هاي عمده المنصة', 'يا عمدة المنصة', 'hey omda', 'hi omda'] },
    { label: 'منصة', on: true, forms: ['منصه', 'المنصه', 'منصة', 'المنصة'] }
  ];
  function getPhrases() {
    var raw = '';
    try { raw = localStorage.getItem(WAKE_KEY) || ''; } catch (e) {}
    if (!raw) return WAKE_DEFAULTS.map(function (p) { return { label: p.label, on: p.on, forms: p.forms.slice() }; });
    try {
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr) || !arr.length) throw new Error('bad');
      return arr.map(function (p) {
        return { label: String(p.label || '').trim(), on: p.on !== false, forms: (p.forms && p.forms.length ? p.forms : [String(p.label || '')]).map(String) };
      }).filter(function (p) { return p.label; });
    } catch (e) {
      return WAKE_DEFAULTS.map(function (p) { return { label: p.label, on: p.on, forms: p.forms.slice() }; });
    }
  }
  function setPhrases(arr) {
    try { localStorage.setItem(WAKE_KEY, JSON.stringify(arr)); } catch (e) {}
  }
  function getWake() {
    var on = getPhrases().filter(function (p) { return p.on; });
    return on.length ? on[0].label : 'مقفولة';
  }
  function formRe(form) {
    var p = norm(form).replace(/\s+/g, '');
    if (!p) return null;
    var parts = [];
    for (var i = 0; i < p.length; i++) parts.push(p.charAt(i).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    var lead = '(?:\\s*(?:يا|طب|بص|ايوة|ايوه|هي|هاي|هيا|كلم|نادي)\\s*){0,3}';
    try { return new RegExp('^' + lead + '(?:ال|و)?' + parts.join('\\s*') + '(?=\\s|$)'); } catch (e) { return null; }
  }
  function findWake(text) {
    var t = norm(text);
    var best = null;
    function tryOne(re, base) {
      var m = re.exec(t);
      var at = m ? m.index : -1;
      if (!m) {
        /* مش لازم تكون أول الكلام: بندور كمان في آخر ٦ كلمات */
        var words = t.split(/\s+/);
        for (var k = Math.max(0, words.length - 6); k < words.length; k++) {
          var tail = words.slice(k).join(' ');
          var m2 = re.exec(tail);
          if (m2) { m = m2; at = t.indexOf(tail) + m2.index; break; }
        }
      }
      if (!m) return;
      var end = at + m[0].length;
      if (!best || m[0].length > best.len) best = { len: m[0].length, end: end };
    }
    getPhrases().forEach(function (ph) {
      if (!ph.on) return;
      ph.forms.forEach(function (f) {
        var re = formRe(f);
        if (re) tryOne(re, 0);
      });
    });
    if (!best) return null;
    return { end: best.end, after: t.slice(best.end).trim() };
  }

  /* -------------------------------------------------------------- المقصود */
  var KW = {
    att: ['حضر', 'حضور', 'غاب', 'غياب', 'اتحضر', 'مسح حضور'],
    pay: ['دفع', 'دفعت', 'مصاريف', 'سدد', 'سداد', 'قبض'],
    ask: ['كام', 'عدد', 'مين', 'فين', 'ايه', 'إيه', 'ليه', 'هل', 'محتاج', 'متأخر', 'متاخر', 'لسه', 'مش دافع', 'مدفعش'],
    add: ['ضيف', 'اضيف', 'أضيف', 'ضف', 'اضف', 'سجل طالب', 'طالب جديد'],
    grades: ['جاب', 'درجه', 'درجات', 'واجب', 'امتحان', 'رصد'],
    lookup: ['بتاع مين', 'لمين', 'صاحب', 'ده بتاع', 'دي بتاع', 'مين صاحب'],
    read: ['اقرا بياناته', 'اقرالي', 'اقرا لي', 'اقرا بيانات', 'قولي بياناته', 'عايز اسمع', 'اقرا', 'بيانات', 'معلومات', 'معلوماته', 'تفاصيل', 'ملفه'],
    grade: ['الاول', 'التاني', 'الثاني', 'التالت', 'الثالث', 'الثانوي'],
    stop: ['في الواجب', 'الواجب', 'في الامتحان', 'الامتحان', 'في مجموعه', 'مجموعه', 'رقم', 'كود', 'كشف', 'تليفون', 'موبايل', 'رقمه', 'كوده']
  };
  var YES = ['تمام', 'اوك', 'اوكي', 'ماشي', 'نفذ', 'ينفذ', 'ايوه'];
  var NO = ['الغي', 'الغاء', 'بلاش', 'كنسل', 'لا'];
  function isYes(t) { var n = norm(t); return YES.some(function (w) { return n === norm(w) || n.indexOf(norm(w)) === 0; }); }
  function isNo(t) { var n = norm(t); return NO.some(function (w) { return n === norm(w) || n.indexOf(norm(w)) === 0; }); }
  function has(text, words) {
    var t = norm(text);
    for (var i = 0; i < words.length; i++) {
      var w = norm(words[i]);
      if (!w) continue;
      if (new RegExp('(^|\\s)(?:ال|و)?' + w + '(\\s|$)').test(t)) return true;
    }
    return false;
  }
  function cutAt(text, words) {
    var t = norm(text);
    var best = t.length;
    words.forEach(function (w) {
      var i = t.indexOf(' ' + norm(w) + ' ');
      if (i >= 0 && i < best) best = i;
    });
    return t.slice(0, best).trim();
  }
  /* كود صريح: «كود ١١» / «رقم الكشف ١١» — مش أي رقم في الكلام */
  function explicitCode(t) {
    var m = /(?:كود|كشف|رقم الكشف|رقم الطالب|رقمه|كوده)\s*(\d{1,6})/.exec(t);
    if (m) return m[1];
    /* «رقم ٣٠» من غير كلمة الطالب */
    var m2 = /(?:^|\s)رقم\s+(\d{1,6})(?:\s|$)/.exec(t);
    if (m2) return m2[1];
    return '';
  }
  function parseCommand(raw, ctx) {
    var text = String(raw || '');
    var t = wordsToDigits(text);
    var groups = (ctx && ctx.groups) || [];
    var out = { kind: '', code: '', group: '', name: '', hw: '', exam: '', grade: '', raw: String(text).trim() };

    var best = '';
    groups.forEach(function (g) {
      var n = norm(g);
      if (!n) return;
      if (t.indexOf(n) >= 0 && n.length > best.length) best = g;
    });
    if (best) out.group = best;
    else {
      var m = /مجموعه\s+(.+)$/.exec(t);
      if (m) out.group = cutAt(m[1], KW.stop.concat(['جاب', 'في']));
    }

    /* الكود: اللي اتقال صريح، وإلا أول رقم قصير (مش تليفون ولا درجة) */
    var noScores = t.replace(/\d{1,3}\s*(?:من|علي|\/)\s*\d{1,3}/g, ' ');
    out.code = explicitCode(noScores);
    if (!out.code) {
      var nums = (noScores.match(/\d{1,6}/g) || []).filter(function (x) { return x.length <= 5; });
      if (nums.length) out.code = nums[0];
    }

    if (/الاول/.test(t)) out.grade = '1';
    else if (/التاني|الثاني/.test(t)) out.grade = '2';
    else if (/التالت|الثالث/.test(t)) out.grade = '3';

    if (has(t, KW.att) && !has(t, ['حضور النهاردة'])) out.kind = 'att';
    else if (has(t, KW.pay) && !has(t, KW.ask)) out.kind = 'pay';
    else if (has(t, KW.read) && !has(t, KW.lookup)) out.kind = 'read';
    else if (has(t, KW.lookup)) out.kind = 'lookup';
    else if (has(t, KW.add) && !has(t, ['جاب'])) out.kind = 'add';
    else if (has(t, KW.grades)) out.kind = 'grades';
    else if (numsIn(noScores).length && has(t, ['واجب', 'امتحان'])) out.kind = 'grades';

    if (out.kind === 'add') {
      var after = /(?:الطالب|طالب|ضيف|اضيف|أضيف|ضف|اضف)\s+(.+)$/.exec(t);
      if (after) {
        var nm = cutAt(after[1], KW.stop);
        nm = nm.replace(/^(?:الطالب|طالب|جديد|اسمه|باسم|اسم)\s+/, '').trim();
        if (nm) out.name = nm;
      }
      var phones = t.match(/\d{9,13}/g) || [];
      if (phones.length) out.phone = phones[phones.length > 1 ? 1 : 0];
      if (phones.length > 1) out.parent = phones[1];
    }

    if (out.kind === 'att') out.present = !has(t, ['غاب', 'غياب']);
    if (out.kind === 'grades') {
      var work = t;
      if (out.group) work = work.replace(out.group, ' ');
      if (out.code) work = work.replace(new RegExp('(^|[^0-9])' + out.code + '([^0-9]|$)'), ' ');
      var score = function (m) { return m ? (m[2] ? (m[1] + '/' + m[2]) : m[1]) : ''; };
      var pre = '(\\d{1,3})(?:\\s*(?:من|علي|\\/)\\s*(\\d{1,3}))?';
      var hw1 = new RegExp('(?:الواجب|واجب)\\D{0,14}?' + pre).exec(work);
      var hw2 = new RegExp(pre + '\\s*(?:في|ف)\\s*(?:الواجب|واجب)').exec(work);
      var ex1 = new RegExp('(?:الامتحان|امتحان|الحصه)\\D{0,14}?' + pre).exec(work);
      var ex2 = new RegExp(pre + '\\s*(?:في|ف)\\s*(?:الامتحان|امتحان|الحصه)').exec(work);
      out.hw = score(hw2 || hw1);
      out.exam = score(ex2 || ex1);
      if (!out.hw && !out.exam) {
        var all = work.match(/\d{1,3}\s*(?:من|\/)\s*\d{1,3}/g) || [];
        if (all.length) out.hw = all[0].replace(/\s*(?:من|\/)\s*/, '/');
        if (all.length > 1) out.exam = all[1].replace(/\s*(?:من|\/)\s*/, '/');
      }
    }
    return out;
  }

  /* =====================================================================
     بيانات الجهاز — نفس الصفوف اللي المنصة بتقراها
     ===================================================================== */
  function kv(s) {
    var out = {};
    if (!s) return out;
    String(s).split(';').forEach(function (p) {
      var i = p.indexOf(':');
      if (i > 0) out[p.slice(0, i)] = p.slice(i + 1);
    });
    return out;
  }
  function jmap(s) {
    if (!s) return {};
    try { var j = JSON.parse(s); return (j && typeof j === 'object') ? j : {}; } catch (e) { return {}; }
  }
  function popcount(n) {
    var v = Number(n) || 0, c = 0;
    while (v > 0) { c += v & 1; v = v >>> 1; }
    return c;
  }
  function topBit(n) {
    var v = Number(n) || 0, b = 0, i = 1;
    while (v > 0) { if (v & 1) b = i; v = v >>> 1; i++; }
    return b;
  }
  function toObj(r) {
    if (!r || !Array.isArray(r)) return r || {};
    var res = [];
    String(r[13] || '').split(';').forEach(function (x) {
      if (!x) return;
      var i = x.indexOf(':');
      if (i < 0) return;
      res.push({ e: x.slice(0, i), s: x.slice(i + 1) });
    });
    return {
      id: r[0], name: String(r[1] || ''), grade: String(r[2] || ''), phone: String(r[3] || ''),
      code: String(r[4] || ''), roll: String(r[9] || r[4] || ''),
      parent: String(r[14] || ''), group: String(r[15] || ''),
      attMask: parseInt(r[11] || '0', 36) || 0,
      payMask: parseInt(r[12] || '0', 36) || 0,
      hwMask: parseInt(r[16] || '0', 36) || 0,
      results: res,
      attDates: kv(r[17]), payDates: kv(r[18]),
      attLate: jmap(r[19]), hwGrades: jmap(r[20]), attTimes: jmap(r[21]),
      del: String(r[23] || '')
    };
  }
  function readAll() {
    if (window.OmdaSync && window.OmdaSync.readRows) {
      return window.OmdaSync.readRows().then(function (l) {
        return (l || []).map(toObj).filter(function (s) { return s && !s.del; });
      }).catch(function () { return []; });
    }
    return Promise.resolve([]);
  }

  /* =====================================================================
     الحماية: أي رقم بيتقال لازم يكون من البيانات أو من كلامه هو
     ===================================================================== */
  var turn = { text: '', nums: [], id: 0 };
  function allowN(v) {
    if (v === null || v === undefined || v === '') return v;
    String(v).split(/[^0-9]+/).forEach(function (p) { if (p) turn.nums.push(p); });
    return v;
  }
  function allowText(s) { allowN(s); return s; }
  function allowedNums() {
    var out = turn.nums.slice();
    numsIn(turn.text).forEach(function (n) { out.push(n); });
    return out;
  }
  function normNum(n) { return String(n).replace(/^0+(?=\d)/, ''); }
  function emit(text) {
    var t = String(text == null ? '' : text);
    var ok = allowedNums().map(normNum);
    var bad = numsIn(t).filter(function (n) { return ok.indexOf(normNum(n)) < 0; });
    if (bad.length) {
      try { console.warn('omda-voice: blocked ungrounded number', bad.join(',')); } catch (e) {}
      return HONEST;
    }
    return t;
  }
  function nameSpoken(name, normUtter) {
    var q = norm(name);
    if (!q) return false;
    if (normUtter.indexOf(q) >= 0) return true;
    var words = q.split(' ').filter(function (w) { return w.length > 2; });
    if (!words.length) return false;
    return words.every(function (w) { return normUtter.indexOf(w) >= 0; });
  }
  /* الموديل مش مسموح له يخترع كود أو اسم أو درجة: لازم يكونوا اتقالوا في الكلام */
  function scrubPlan(a, utter) {
    var t = norm(wordsToDigits(utter));
    var spokenNums = numsIn(wordsToDigits(utter));
    var out = {}, k;
    for (k in a) if (a.hasOwnProperty(k)) out[k] = a[k];
    if (out.code && spokenNums.indexOf(String(out.code)) < 0) out.code = '';
    if (out.code && String(out.code).replace(/^0+/, '') === '') out.code = '';
    if (out.phone && spokenNums.indexOf(String(out.phone)) < 0) out.phone = '';
    if (out.parent && spokenNums.indexOf(String(out.parent)) < 0) out.parent = '';
    if (out.name && !nameSpoken(out.name, t)) out.name = '';
    ['hw', 'exam'].forEach(function (f) {
      if (!out[f]) return;
      var parts = String(out[f]).split('/');
      var hit = false;
      for (var i = 0; i < parts.length; i++) if (parts[i] && spokenNums.indexOf(String(parts[i])) >= 0) hit = true;
      if (!hit) out[f] = '';
    });
    if (out.group) {
      var g = norm(out.group);
      if (g && t.indexOf(g) < 0) {
        var words = g.split(' ').filter(function (w) { return w.length > 2; });
        var hit = words.some(function (w) { return t.indexOf(w) >= 0; });
        if (!hit) out.group = '';
      }
    }
    return out;
  }

  /* =====================================================================
     الإجابة من البيانات — مفيش أي موديل هنا
     ===================================================================== */
  var WEEK_NAMES = ['الأول', 'التاني', 'التالت', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
  function weekName(n) { n = Number(n) || 0; return WEEK_NAMES[n - 1] || ('رقم ' + n); }
  function fmtPhone(p) { return String(p || '').replace(/(\d{3})(\d{4})(\d+)/, '$1 $2 $3'); }
  function paidMonths(s) { return popcount(s.payMask); }
  /* قاعدة الحضور: الأسبوع بيتحسب حضور لو اتسجل حضور، أو فيه واجب، أو فيه درجة
     (واجب/امتحان). يعني لو الدرجة أو الواجب متسجلين والحضور نفسه مش متسجل،
     الطالب ده كان موجود — مش غايب. */
  function weekBit(k) { var w = parseInt(k, 10); return (w > 0 && w < 32) ? (1 << (w - 1)) : 0; }
  function attMaskAll(s) {
    var m = (Number(s.attMask) || 0) | (Number(s.hwMask) || 0);
    var g = s.hwGrades || {};
    for (var k in g) { if (g.hasOwnProperty(k)) m = m | weekBit(k); }
    return m;
  }
  function attCountRaw(s) { return popcount(s.attMask); }
  function attCount(s) { return popcount(attMaskAll(s)); }
  /* كام حصة من اللي اتحسبوا حضور، الحضور نفسه مش متسجل فيها */
  function attNotEntered(s) { return Math.max(0, popcount(attMaskAll(s)) - popcount(s.attMask)); }
  function hwCount(s) { return popcount(s.hwMask); }
  function lastAttDate(s) {
    var w = topBit(attMaskAll(s));
    if (!w) return '';
    var d = String(s.attDates[String(w)] || s.attTimes[String(w)] || '');
    if (!d) { var g = (s.hwGrades || {})[String(w)]; if (g) d = String(g); }
    return d;
  }
  function lastPayDate(s) {
    var best = '';
    for (var k in s.payDates) {
      if (!s.payDates.hasOwnProperty(k)) continue;
      var v = String(s.payDates[k] || '');
      if (v && v > best) best = v;
    }
    return best;
  }
  function list() { return state.rows || []; }
  function gLabel(g) {
    var n = String(g || '').trim();
    allowText(n);
    return /^(مجموعة|مجموعه|جروب|گروب)\s/.test(n) ? n : ('مجموعة ' + n);
  }
  function groupNames(l) {
    var out = [];
    (l || []).forEach(function (s) {
      var g = String(s.group || '').trim();
      if (g && out.indexOf(g) < 0) out.push(g);
    });
    return out;
  }
  function groupFrom(t, l) {
    var best = '';
    var names = groupNames(l || list());
    /* اللي بيتقال بعد كلمة «مجموعة» بيطابق أول كلمة من اسم المجموعة */
    var m = /مجموعه\s+([^\s]+)/.exec(t);
    var said = m ? m[1] : '';
    if (said) {
      names.forEach(function (g) {
        var first = norm(g).split(' ')[0];
        if (first && first === said && g.length > best.length) best = g;
      });
      if (best) return best;
    }
    names.forEach(function (g) {
      var n = norm(g);
      if (!n) return;
      if (t.indexOf(n) >= 0 && n.length > best.length) { best = g; return; }
      if (t.indexOf(norm('مجموعة ' + g)) >= 0 && n.length > best.length) { best = g; return; }
      var words = n.split(' ').filter(function (w) { return w.length > 0 && !/^[0-9]/.test(w) && !/^(ص|م|صباحا|مساء)$/.test(w); });
      if (words.length >= 2 && words.length > best.split(' ').length) {
        var joined = words.join(' ');
        if (t.indexOf(joined) >= 0) best = g;
      }
    });
    return best;
  }
  /* الصف من السؤال: «أول ثانوي» / «الصف الأول الثانوي» / «تانية ثانوي» */
  function gradeFrom(t) {
    var n = norm(String(t || ''));
    if (!n) return '';
    var sec = /ثانوي|ثانويه|ثانوى/.test(n);
    var ord1 = /(?:^|\s)(?:ال)?(?:اول|اولي|اولى)(?:\s|$)/.test(n);
    var ord2 = /(?:^|\s)(?:ال)?(?:تاني|ثاني|تانيه|ثانيه)(?:\s|$)/.test(n);
    var ord3 = /(?:^|\s)(?:ال)?(?:تالت|ثالث|تالته|ثالثه)(?:\s|$)/.test(n);
    var withGrade = /(?:^|\s)(?:الصف|صف|لصف)(?:\s|$)/.test(n);
    if (ord1 && (sec || withGrade)) return '1';
    if (ord2 && (sec || withGrade)) return '2';
    if (ord3 && (sec || withGrade)) return '3';
    return '';
  }
  /* عربي سليم: ١ طالب، ٢ طالبين، ٣–١٠ طلاب، ١١+ طالب */
  function pl(n, one, two, many) {
    n = Number(n) || 0;
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return many;
    return one;
  }
  function students(n) { return allowN(n) + ' ' + pl(n, 'طالب', 'طالبين', 'طلاب'); }
  function groupsWord(n) { return allowN(n) + ' ' + pl(n, 'مجموعة', 'مجموعتين', 'مجموعات'); }

  /* ================================================================
     درجات وحضور وواجب — حسابات من صفوف الجهاز نفسها
     ================================================================ */
  function pctOf(v) {
    var m = /(\d+(?:\.\d+)?)\s*(?:\/|من)\s*(\d+(?:\.\d+)?)/.exec(String(v == null ? '' : v));
    if (!m) return null;
    var mx = Number(m[2]);
    if (!mx) return null;
    return Math.max(0, Math.min(100, 100 * Number(m[1]) / mx));
  }
  function pctTxt(p) { return allowN(Math.round(Number(p) || 0)) + '٪'; }
  function weekOfKey(k) {
    var s = String(k == null ? '' : k);
    var m = /-(\d+)\s*$/.exec(s) || /^w(\d+)$/i.exec(s) || /^(\d+)$/.exec(s);
    var w = m ? parseInt(m[1], 10) : 0;
    return (w > 0 && w < 60) ? w : 0;
  }
  function examWeeks(s) {
    var out = {};
    (s.results || []).forEach(function (r) {
      var w = weekOfKey(r && r.e), p = pctOf(r && r.s);
      if (w && p !== null) out[w] = { v: String(r.s), p: p };
    });
    return out;
  }
  function hwWeeks(s) {
    var out = {}, g = s.hwGrades || {};
    for (var k in g) {
      if (!g.hasOwnProperty(k)) continue;
      var w = weekOfKey(k), p = pctOf(g[k]);
      if (w && p !== null) out[w] = { v: String(g[k]), p: p };
    }
    return out;
  }
  /* متوسط نسب الدرجات: امتحانات + واجبات، كل درجة كنسبة من نهايتها */
  function gradesInfo(s) {
    var pts = [], ws = [], w;
    var ex = examWeeks(s), hw = hwWeeks(s);
    for (w in ex) if (ex.hasOwnProperty(w)) { pts.push(ex[w].p); ws.push(Number(w)); }
    for (w in hw) if (hw.hasOwnProperty(w)) { pts.push(hw[w].p); ws.push(Number(w)); }
    if (!pts.length) return null;
    var sum = 0;
    pts.forEach(function (p) { sum += p; });
    ws.sort(function (a, b) { return a - b; });
    return { avg: sum / pts.length, n: pts.length, from: ws[0], to: ws[ws.length - 1] };
  }
  function gradeWeeks(s) {
    var set = {}, w;
    var ex = examWeeks(s), hw = hwWeeks(s);
    for (w in ex) if (ex.hasOwnProperty(w)) set[w] = 1;
    for (w in hw) if (hw.hasOwnProperty(w)) set[w] = 1;
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }
  /* الحصص اللي اتسجلت فعلًا: أي أسبوع فيه حضور أو واجب أو درجة */
  function sessionWeeks(l0) {
    var set = {};
    (l0 || []).forEach(function (s) {
      var m = attMaskAll(s);
      for (var b = 1; b <= 31; b++) if (m & (1 << (b - 1))) set[b] = 1;
      var g = s.hwGrades || {};
      for (var k in g) if (g.hasOwnProperty(k)) { var w = weekOfKey(k); if (w) set[w] = 1; }
      (s.results || []).forEach(function (r) { var w2 = weekOfKey(r && r.e); if (w2) set[w2] = 1; });
    });
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }
  function bitOn(mask, w) {
    if (!(w >= 1 && w <= 31)) return false;
    return !!((Number(mask) || 0) & (1 << (w - 1)));
  }
  /* الحضور بنفس قاعدة المنصة: حضور متسجل، أو واجب، أو درجة */
  function attDone(s, w) {
    if (bitOn(s.attMask, w) || bitOn(s.hwMask, w)) return true;
    return !!(s.hwGrades || {})[String(w)];
  }
  function hwDone(s, w) {
    if (bitOn(s.hwMask, w)) return true;
    return !!(s.hwGrades || {})[String(w)];
  }
  function absCount(s, weeks) {
    var n = 0;
    (weeks || []).forEach(function (w) { if (!attDone(s, w)) n++; });
    return n;
  }
  function hwMissed(s, weeks) {
    var n = 0;
    (weeks || []).forEach(function (w) { if (!hwDone(s, w)) n++; });
    return n;
  }
  function weeksTxt(ws) {
    var a = (ws || []).map(function (w) { return weekName(w); });
    if (!a.length) return '';
    if (a.length === 1) return 'الأسبوع ' + a[0];
    return 'الأسبوع ' + a.slice(0, -1).join(' و') + ' و' + a[a.length - 1];
  }
  function vAgree(n, one, many) { return Number(n) === 1 ? one : many; }
  function rowLine(s, tail) {
    return { plain: true, name: (s.name || 'بدون اسم') + ' — كشف ' + (s.roll || '—') + (s.group ? (' · ' + gLabel(s.group)) : '') + (tail ? (' — ' + tail) : '') };
  }
  function byGroup(l0, g) { return (l0 || []).filter(function (s) { return !g || String(s.group || '').trim() === g; }); }
  function nameOf(s) { return s && s.name ? s.name : 'الطالب'; }

  /* اسم الطالب في الكلام: اللي بعد «الطالب»، وإلا اللي بعد الفعل */
  function nameIn(t, cutRe) {
    var s = String(t || '');
    if (cutRe) s = s.replace(cutRe, ' ');
    var m = /الطالب\s+([\s\S]+)$/.exec(s);
    if (m) return m[1].trim();
    m = /(?:درجات|درجه|رقم|تليفون|موبايل|نمره|بيانات|معلومات)\s+(.+)$/.exec(s);
    return m ? m[1].trim() : '';
  }
  function pickStudent(t, l, g, cutRe) {
    var code = explicitCode(t);
    if (code) {
      var byC = findStudent(l, code, g);
      if (byC.length === 1) return byC[0];
      if (byC.length > 1) return { many: byC };
    }
    var nm = nameIn(t, cutRe);
    if (!nm) return null;
    if (/^[0-9]{1,6}$/.test(nm)) {
      var byD = findStudent(l, nm, g);
      if (byD.length === 1) return byD[0];
      if (byD.length > 1) return { many: byD };
      return null;
    }
    var hits = findByName(l, nm);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return { many: hits };
    return null;
  }
  function manyAnswer(hits) {
    return {
      text: 'فيه ' + students(hits.length) + ' بالاسم ده — اكتب الكود:',
      list: hits.slice(0, 12).map(function (s) { return rowLine(s); })
    };
  }
  /* كام حصة: «حصتين» = ٢، «٣ حصص» = ٣، «آخر ٤» = ٤ */
  function nSessions(t) {
    if (/حصتين|حصتان/.test(t)) return 2;
    var m = /(\d+)\s*حص/.exec(t);
    if (m) return Math.max(1, parseInt(m[1], 10));
    var w = /(?:اخر|آخر)\s*(\d+)/.exec(t);
    if (w) return Math.max(1, parseInt(w[1], 10));
    return 1;
  }
  /* رقم واتساب: نفس قاعدة أزرار المنصة */
  function waNum(p) {
    var x = lat(p || '').replace(/[^0-9]/g, '');
    if (!x) return '';
    if (x.indexOf('00') === 0) x = x.slice(2);
    if (/^0(10|11|12|15)\d{8}$/.test(x)) return '20' + x.slice(1);
    if (/^(10|11|12|15)\d{8}$/.test(x)) return '20' + x;
    if (/^20(10|11|12|15)\d{8}$/.test(x)) return x;
    if (/^[1-9]\d{9,14}$/.test(x) && x.indexOf('20') !== 0) return x;
    return '';
  }

  /* أسئلة الحضور والواجب والدرجات والمجموعة — كلها من صفوف الجهاز */
  function answerExtra(t, l, g) {
    if (!g && /مجموعه|المجموعه|الجروب/.test(t) && mem.group) g = mem.group;
    var pool = byGroup(l, g);
    var where = g ? (' في ' + gLabel(g)) : '';

    /* مين غاب أكتر من N حصص */
    if (/(غاب|غياب)/.test(t) && /(اكتر|اكثر|فوق|اكبر)/.test(t)) {
      var mLim = /(?:اكتر|اكثر|فوق|اكبر)\s*(?:من\s*)?(\d+)/.exec(t);
      var lim = mLim ? parseInt(mLim[1], 10) : (/حصتين|حصتان/.test(t) ? 2 : 3);
      if (!(lim >= 0)) lim = 3;
      var cache = {};
      function weeksOfGroup(key) {
        if (!cache[key]) cache[key] = sessionWeeks(l.filter(function (x) { return String(x.group || '').trim() === key; }));
        return cache[key];
      }
      var rows = [];
      pool.forEach(function (s) {
        var ws = g ? sessionWeeks(pool) : weeksOfGroup(String(s.group || '').trim());
        var ab = absCount(s, ws);
        if (ab > lim) rows.push({ s: s, ab: ab, tot: ws.length });
      });
      rows.sort(function (a, b) { return b.ab - a.ab; });
      if (!rows.length) return { text: 'مفيش حد غاب أكتر من ' + allowN(lim) + ' حصة' + where + '.' };
      var tot = g ? sessionWeeks(pool).length : Math.max.apply(null, rows.map(function (r) { return r.tot; }));
      return {
        text: students(rows.length) + ' ' + vAgree(rows.length, 'غاب', 'غابوا') + ' أكتر من ' + allowN(lim) + ' ' + pl(lim, 'حصة', 'حصتين', 'حصص') + where + ' (من ' + allowN(tot) + ' ' + pl(tot, 'حصة', 'حصتين', 'حصص') + ' اتسجلت):',
        list: rows.map(function (r) { return rowLine(r.s, 'غاب ' + allowN(r.ab) + ' من ' + allowN(r.tot)); })
      };
    }

    /* مين غاب في مجموعة … — آخر حصة اتسجلت */
    if (/(غاب|غياب)/.test(t) && /مين/.test(t)) {
      var ws2 = sessionWeeks(pool);
      if (!ws2.length) return { text: 'مفيش حصص متسجلة' + where + ' لسه.' };
      var w2 = ws2[ws2.length - 1];
      var ab2 = pool.filter(function (s) { return !attDone(s, w2); });
      if (!ab2.length) return { text: 'مفيش حد غاب في آخر حصة' + where + ' (' + weeksTxt([w2]) + ').' };
      return {
        text: students(ab2.length) + ' ' + vAgree(ab2.length, 'غاب', 'غابوا') + ' في آخر حصة' + where + ' (' + weeksTxt([w2]) + '):',
        list: ab2.map(function (s) { return rowLine(s); })
      };
    }

    /* مين قصّر في الواجب — أكتر ناس فاتها واجب */
    if (/قصر/.test(t) && /واجب/.test(t)) {
      var ws3 = sessionWeeks(pool);
      if (!ws3.length) return { text: 'مفيش حصص متسجلة' + where + ' لسه.' };
      var rows3 = pool.map(function (s) { return { s: s, m: hwMissed(s, ws3) }; })
        .filter(function (r) { return r.m > 0; })
        .sort(function (a, b) { return b.m - a.m; });
      if (!rows3.length) return { text: 'مفيش حد قصّر في الواجب' + where + '.' };
      return {
        text: 'أكتر ناس قصّرت في الواجب' + where + ' (من ' + allowN(ws3.length) + ' حصة اتسجلت):',
        list: rows3.map(function (r) { return rowLine(r.s, 'فاته ' + allowN(r.m) + ' من ' + allowN(ws3.length)); })
      };
    }

    /* مين ما سلمش الواجب في آخر حصة/حصتين/٣ حصص */
    if (/(سلمش|سلموش|مسلمش|مش مسلم|عملش|عملوش|جابش)/.test(t) && /واجب/.test(t)) {
      var n2 = nSessions(t);
      var ws4 = sessionWeeks(pool).slice(-n2);
      if (!ws4.length) return { text: 'مفيش حصص متسجلة' + where + ' لسه.' };
      var lbl = ws4.length === 1 ? ('آخر حصة (' + weeksTxt(ws4) + ')')
        : ('آخر ' + (ws4.length === 2 ? 'حصتين' : (allowN(ws4.length) + ' حصص')) + ' (' + weeksTxt(ws4) + ')');
      var miss = pool.filter(function (s) { return ws4.every(function (w) { return !hwDone(s, w); }); });
      if (!miss.length) return { text: 'مفيش حد ما سلمش الواجب في ' + lbl + where + '.' };
      return {
        text: students(miss.length) + ' ' + vAgree(miss.length, 'ما سلمش', 'ما سلموش') + ' الواجب في ' + lbl + where + ':',
        list: miss.map(function (s) { return rowLine(s); })
      };
    }

    /* مين أضعف N — متوسط نسبة الدرجات */
    if (/(اضعف|اسوا)/.test(t) && /(درج|متوسط|مجموعه|المجموعه|المنصه|الطلبه)/.test(t)) {
      var mK = /(?:اضعف|اسوا)\s*(?:ال)?(\d+)/.exec(t);
      var k = mK ? parseInt(mK[1], 10) : 5;
      if (!(k > 0)) k = 5;
      if (k > 20) k = 20;
      var rows5 = pool.map(function (s) { return { s: s, gi: gradesInfo(s) }; })
        .filter(function (r) { return !!r.gi; })
        .sort(function (a, b) { return a.gi.avg - b.gi.avg; })
        .slice(0, k);
      if (!rows5.length) return { text: 'مفيش درجات متسجلة' + where + ' لسه.' };
      return {
        text: 'أضعف ' + allowN(rows5.length) + (g ? (' في ' + gLabel(g)) : ' على المنصة') + ' (متوسط نسبة الدرجات — امتحانات وواجبات):',
        list: rows5.map(function (r) { return rowLine(r.s, pctTxt(r.gi.avg) + ' · ' + allowN(r.gi.n) + ' درجة'); })
      };
    }

    /* متوسط درجات المجموعة */
    if (/متوسط/.test(t) && /(درج|مجموعه|المجموعه|المنصه|الطلبه)/.test(t)) {
      var tot = 0, cnt = 0, withG = 0, from = 99, to = 0;
      pool.forEach(function (s) {
        var gi = gradesInfo(s);
        if (!gi) return;
        withG++;
        tot += gi.avg * gi.n;
        cnt += gi.n;
        if (gi.from < from) from = gi.from;
        if (gi.to > to) to = gi.to;
      });
      if (!cnt) return { text: 'مفيش درجات متسجلة' + where + ' لسه.' };
      return {
        text: 'متوسط ' + (g ? gLabel(g) : 'المنصة') + ' ' + pctTxt(tot / cnt) +
          ' — متوسط نسبة كل درجة (امتحان أو واجب) من نهايتها، لـ ' + students(withG) +
          ' و' + allowN(cnt) + ' درجة من الأسبوع ' + weekName(from) + ' لـ' + weekName(to) + '.'
      };
    }

    /* درجات المجموعة كلها — قايمة بكل طالب ومتوسطه، بترتيب الكشف */
    if (g && /(درجات|نتايج|نتائج)/.test(t) && !explicitCode(t)) {
      var pG = null;
      try { pG = pickStudent(t, l, g, /درجات|نتايج|نتائج|كلها|كل|المجموعه|مجموعه|من اول السنه|من الاول/g); } catch (eG) { pG = null; }
      if (!pG) {
        var memG = byGroup(pool, g).map(function (s) { return { s: s, gi: gradesInfo(s) }; })
          .sort(function (a, b) { return String(a.s.roll || a.s.code || '').localeCompare(String(b.s.roll || b.s.code || ''), 'ar', { numeric: true }); });
        var withGG = memG.filter(function (r) { return !!r.gi; });
        if (!withGG.length) return { text: 'مفيش درجات متسجلة في ' + gLabel(g) + ' لسه.' };
        return {
          text: gLabel(g) + ' — ' + students(withGG.length) + '، متوسط كل واحد من درجاته من أول السنة:',
          all: true, groupList: true,
          list: memG.map(function (r) {
            return rowLine(r.s, r.gi ? (pctTxt(r.gi.avg) + ' · ' + allowN(r.gi.n) + ' درجة') : 'مفيش درجات');
          })
        };
      }
    }

    /* درجات طالب من أول السنة — أسبوع بأسبوع */
    if (/(درجات|درجاته|درجاتها)/.test(t) && /(اول السنه|من الاول|كل الدرجات|كل درجاته|اسبوع باسبوع|من اول|كلها)/.test(t)) {
      var p1 = pickStudent(t, l, g, /من اول السنه|من الاول|كل الدرجات|كل درجاته|اسبوع باسبوع|من اول|كلها/g);
      if (p1 && p1.many) return manyAnswer(p1.many);
      if (!p1) return { text: 'مفيش طالب بالاسم ده.' };
      var ws6 = gradeWeeks(p1);
      if (!ws6.length) return { text: nameOf(p1) + ' مفيش له درجات متسجلة لسه.' };
      var gi1 = gradesInfo(p1);
      var ex = examWeeks(p1), hw = hwWeeks(p1);
      return {
        text: nameOf(p1) + ' — ' + allowN(ws6.length) + ' أسبوع بدرجات من أول السنة، متوسط ' + pctTxt(gi1.avg) + ':',
        all: true,
        list: ws6.map(function (w) {
          var bits = [];
          if (ex[w]) bits.push('امتحان ' + allowText(ex[w].v));
          if (hw[w]) bits.push('واجب ' + allowText(hw[w].v));
          return { plain: true, name: weeksTxt([w]) + ': ' + bits.join(' · ') };
        })
      };
    }

    /* رقم ولي الأمر */
    if (/(رقم|تليفون|موبايل|نمره|نمرة)\s*(?:ال)?(?:ولي|ولى)/.test(t)) {
      var p2 = pickStudent(t, l, g);
      if (p2 && p2.many) return manyAnswer(p2.many);
      if (!p2) return { text: 'مفيش طالب بالاسم ده.' };
      if (!p2.parent) return { text: 'مفيش رقم ولي أمر متسجل لـ ' + nameOf(p2) + '.' };
      return { text: 'ولي أمر ' + nameOf(p2) + ': ' + allowText(fmtPhone(p2.parent)) };
    }

    return null;
  }

  /* ------------------------------------------------------ مساعدة الاستخدام
     الشرح اللي اتشال من الشاشات عشان مايبقاش كلام مركون — بيتسأل هنا. */
  var HELP = [
    { k: /دفعه|دفعة/, a: 'دفعة واحدة: ١) من الشاشة الرئيسية اختار الصف والمجموعة والأسبوع. ٢) اضغط «دفعة واحدة» جوه «التسجيل السريع». ٣) سطر لكل طالب: الكود أو رقم الكشف، درجة الواجب، درجة الحصة.' },
    { k: /ارجع|رجوع|استرجع|ريستور/, need: /نسخ|احتياطي|ملف/, a: 'الرجوع من نسخة: ١) ⚙️ ← «نسخة احتياطية» ← «استرجاع من نسخة احتياطية». ٢) الصق نص النسخة اللي نزلتها. ٣) المنصة بتاخد نسخة أمان من الوضع الحالي الأول، وبعدها ترجع.' },
    { k: /نسخ|احتياطي|باك اب/, a: 'النسخة الاحتياطية: ١) ⚙️ ← «نسخة احتياطية». ٢) اضغط «نزّل ملف نسخة احتياطية». ٣) احفظ الملف بره الموبايل، ومنه بترجع في أي وقت.' },
    { k: /كروت|اطبع|طباع/, a: 'كروت المجموعة: ١) ⚙️ ← «إدارة المجموعات». ٢) جنب اسم المجموعة اضغط «اطبع الكروت». ٣) راجع الكروت واضغط «اطبع».' },
    { k: /محذوفين|حذفت|مسحت|حذف طالب/, a: 'الطلبة المحذوفين: ١) 🔍 الاستعلام والمتأخرات ← «المحذوفين». ٢) اضغط «رجّع» جنب الطالب. ٣) المحذوف بيتمسح خالص بعد ١٥ يوم.' },
    { k: /جهاز تاني|جهاز مساعد|دعوه|دعوة|كود جهاز|موبايل تاني|تليفون تاني/, a: 'جهاز مساعد: ١) ☁ ← «دعوة جهاز جديد» — بيطلع كود صالح ٣٠ دقيقة. ٢) ابعت الكود والرابط للموبايل التاني. ٣) هناك: «دخول بكود جهاز موجود».' },
    { k: /زامن|مزامنه|مزامنة|سيرفر|شريط|تحديث|بيل/, a: 'المزامنة: ١) ☁ ← «زامن الآن» — بيقولك رفعت كام ونزّلت كام في كام ثانية. ٢) لو ظهر شريط «في تحديث جديد للمنصة — دوس هنا» فوق، اضغط عليه عشان الصفحة تجيب آخر نسخة. ٣) المزامنة بتحصل لوحدها كمان لما تفتح المنصة.' },
    { k: /اضيف|ضيف|ازود|طالب جديد|اسجل طالب|اضف/, need: /طالب/, a: 'إضافة طالب: ١) ➕ «إضافة طالب» تحت. ٢) اكتب الاسم والكود والمجموعة والتليفون. ٣) راجع البيانات واحفظ.' },
    { k: /حضر|حضور/, a: 'الحضور: ١) من الشاشة الرئيسية اختار الصف والمجموعة والأسبوع. ٢) «تسجيل حضور» بيسجل المجموعة كلها مرة واحدة. ٣) أو اضغط «حضور» واكتب كود الطالب أو تليفونه.' },
    { k: /واجب/, a: 'الواجب: ١) اختار الصف والمجموعة والأسبوع من الشاشة الرئيسية. ٢) اضغط «واجب» واكتب كود الطالب أو تليفونه. ٣) بيتسجل «تم» في الأسبوع المختار، والدرجة لو عايزها من كارت الطالب.' },
    { k: /دفع|مصاريف|سدد/, a: 'الدفع: ١) اختار الصف والمجموعة من الشاشة الرئيسية. ٢) اضغط «دفع» واكتب كود الطالب. ٣) بيتسجل على شهر الدفع الحالي، واضغط تاني على نفس الشهر لو عايز تلغيه.' },
  ];
  var HELP_ASK = /(ازاي|ازاى|اعمل ايه|اعمل ايه|طريقه|طريقة|خطوات|علمني|مش عارف|مبعرفش|فين|هو فين|بتروح فين|بتعمل ايه|استخدم)/;
  function helpAnswer(rawText) {
    var t = norm(wordsToDigits(rawText));
    if (!HELP_ASK.test(t)) return null;
    for (var i = 0; i < HELP.length; i++) {
      var h = HELP[i];
      if (!h.k.test(t)) continue;
      if (h.need && !h.need.test(t)) continue;
      return { text: h.a, grounded: true };
    }
    return null;
  }

  /* «ابعت رسالة للطالب … فيها …» — بيفتح واتساب والنص جاهز، ومش بيبعت لوحده */
  function parseMsgCmd(raw) {
    var rawS = String(raw || '');
    var t = norm(rawS);
    if (!/ابعت|ارسل|بعت|كلم/.test(t)) return null;
    if (!/رساله|واتس|واتساب|مسج/.test(t)) return null;
    var toParent = /(ولي|ولى|والد|والده|ابوه|امه|الاهل)/.test(t);
    var mm = /(?:فيها|فيه|بتقول|يقول|نصها|نص الرساله|مكتوب(?:\s+فيها)?)\s*[:：]?\s*([\s\S]*)$/.exec(rawS);
    var body = mm ? String(mm[1] || '').replace(/^[\s:：«»"']+/, '').trim() : '';
    var head = mm ? rawS.slice(0, mm.index) : rawS;
    var nm = '';
    var mh = /(?:ال)?طالب\s+([\s\S]+)$/.exec(head);
    if (mh) nm = mh[1].trim();
    else {
      var m2 = /(?:رساله|واتساب|واتس)\s*(?:ل|الي|لـ)\s*([\s\S]+)$/.exec(head);
      if (m2) nm = m2[1].replace(/^(?:ل|ال)/, '').trim();
    }
    nm = String(nm).replace(/^(?:الطالب|الطالبه|طالب)\s+/, '').trim();
    return { parent: toParent, name: nm, code: explicitCode(norm(head)), body: body };
  }
  function runMsgCmd(text) {
    var m = parseMsgCmd(text);
    if (!m) return false;
    state.cmd = null; state.pending = false;
    if (!m.body) {
      state.answer = card([note('اكتب نص الرسالة بعد كلمة «فيها».', P)]);
      render();
      return true;
    }
    var hits = m.code ? findStudent(list(), m.code, '')
      : (/^[0-9]{1,6}$/.test(m.name) ? findStudent(list(), m.name, '') : (m.name ? findByName(list(), m.name) : []));
    if (!hits.length) {
      state.answer = card([note('مفيش طالب بالاسم ده.', P)]);
      render();
      return true;
    }
    if (hits.length > 1) {
      state.answer = card([note('فيه ' + students(hits.length) + ' بالاسم ده — اكتب الكود:', P)]
        .concat(hits.slice(0, 12).map(function (s) { return note('• ' + rowLine(s).name, P); })));
      render();
      return true;
    }
    var s = hits[0];
    var num = waNum(m.parent ? s.parent : s.phone);
    var who = (m.parent ? 'ولي أمر ' : '') + nameOf(s);
    var shown = m.parent ? s.parent : s.phone;
    var out = [note('رسالة لـ ' + who + ' — ' + (num ? ('واتساب ' + allowText(fmtPhone(shown))) : 'مفيش رقم متسجل'), P)];
    out.push(note('النص: ' + m.body, P));
    if (num) {
      out.push(el('a', {
        href: 'https://wa.me/' + num + '?text=' + encodeURIComponent(m.body),
        target: '_blank', rel: 'noopener noreferrer',
        style: BTN + ';display:block;text-align:center;text-decoration:none;color:#5eead4',
        text: 'افتح واتساب'
      }));
    }
    state.answer = card(out);
    render();
    return true;
  }
  function findStudent(l, code, group, grade) {
    var c = String(code || '').replace(/^0+/, '');
    if (!c) return [];
    /* الصف والمجموعة من كلامه هو، مش من الخطة: الموديل بيرجع grade فاضي كتير */
    var said = norm(wordsToDigits(turn.text || ''));
    if (!grade) grade = gradeFrom(said);
    if (!group) group = groupFrom(said, l);
    var pool = (l || []);
    /* الصف اللي في السؤال بيحدّد الطالب: الكود بيتكرر بين الصفوف */
    if (grade) pool = pool.filter(function (s) { return String(s.grade || '').trim() === String(grade).trim(); });
    var hits = pool.filter(function (s) {
      var a = String(s.code || '').replace(/^0+/, ''), b = String(s.roll || '').replace(/^0+/, '');
      return a === c || b === c;
    });
    if (group) {
      var g = hits.filter(function (s) { return String(s.group || '').trim() === String(group).trim(); });
      if (g.length) hits = g;
    }
    return hits;
  }
  function findByName(l, name) {
    var q = norm(name).replace(/^(?:ال)/, '').trim();
    if (!q || q.length < 3) return [];
    var hits = (l || []).filter(function (s) { return norm(s.name || '').indexOf(q) >= 0; });
    if (!hits.length) {
      var parts = q.split(' ').filter(function (w) { return w.length > 2; });
      if (parts.length) {
        hits = (l || []).filter(function (s) {
          var n = norm(s.name || '');
          return parts.every(function (w) { return n.indexOf(w) >= 0; });
        });
      }
    }
    return hits;
  }
  function groupTime(name) {
    var m = /(\d{1,2}(?::\d{2})?\s*(?:ص|م|صباحا|صباحاً|مساء|مساءً))/.exec(String(name || ''));
    return m ? m[1].replace(/\s+/g, ' ') : '';
  }
  function gradeNum(t) {
    if (/الاول/.test(t)) return '1';
    if (/التاني|الثاني/.test(t)) return '2';
    if (/التالت|الثالث/.test(t)) return '3';
    return '';
  }

  /* بيرجع {text, list} أو null لو مش سؤال عن المنصة */
  function plainRows(list) {
    return (list || []).map(function (s0) {
      return { plain: true, name: (s0.name || 'بدون اسم') + ' — كشف ' + (s0.roll || '—') + (s0.group ? (' · مجموعة ' + s0.group) : '') };
    });
  }
  function answerLocal(rawText) {
    var a0 = answerLocalRaw(rawText);
    if (a0) a0.grounded = true;
    return a0;
  }
  function answerLocalRaw(rawText) {
    var t = norm(wordsToDigits(rawText));
    var l = list();
    var g = groupFrom(t, l);

    if (!l.length) {
      if (/(كام|عدد|مين|مجموعات|مصاريف|متابع)/.test(t)) {
        return { text: 'لسه مفيش طلبة محمّلين على الجهاز. ضيف طالب الأول.' };
      }
      return null;
    }

    var extra = answerExtra(t, l, g);
    if (extra) return extra;

    if (/(كام|عدد)\s*(?:ال)?(?:طالب|طبه|طلبه|تلاميذ|تلميذ|واحد|حد|نفر)/.test(t) || (/(كام|عدد)/.test(t) && g)) {
      var gr = gradeNum(t);
      var sub = l.filter(function (s) {
        if (g && String(s.group || '').trim() !== g) return false;
        if (gr && String(s.grade || '') !== gr) return false;
        return true;
      });
      if (g) return { text: gLabel(g) + ' فيها ' + students(sub.length) + '.', list: plainRows(sub) };
      if (gr) return { text: (GRADES[gr] || '') + ': ' + students(sub.length) + '.', list: plainRows(sub) };
      var parts = [];
      ['1', '2', '3'].forEach(function (k) {
        var n = l.filter(function (s) { return String(s.grade || '') === k; }).length;
        if (n) parts.push((GRADES[k] || '').replace('الصف ', '') + ': ' + allowN(n));
      });
      return { text: 'عندك ' + students(l.length) + ' على المنصة' + (parts.length ? ('، منهم ' + parts.join(' و ')) : '') + '.', list: plainRows(l) };
    }

    if (/(?:ايه|ال|كل)?\s*المجموعات|قولي المجموعات|مجموعات ايه/.test(t) && !/مين في/.test(t)) {
      var gs = groupNames(l);
      var rowsOut = gs.map(function (name) {
        var n = l.filter(function (s) { return String(s.group || '').trim() === name; }).length;
        return { name: name + ' — ' + allowN(n) + ' طالب', plain: true };
      });
      return { text: 'عندك ' + groupsWord(gs.length) + ':', list: rowsOut };
    }

    if (/ميعاد|امتي|امتى|الساعه|بتبدا/.test(t) && g) {
      var tm = groupTime(g);
      if (!tm) return { text: 'اسم ' + gLabel(g) + ' مفيهوش ميعاد مكتوب.' };
      return { text: 'ميعاد ' + gLabel(g) + ': ' + allowText(tm) + '.' };
    }

    if (/(مين في|مين ف |اعضاء|طلبه مجموعه|طلبة مجموعه)/.test(t) && g) {
      var mem = l.filter(function (s) { return String(s.group || '').trim() === g; });
      return { text: gLabel(g) + ' فيها ' + students(mem.length) + ':', list: mem, groupList: true };
    }

    var tDig = lat(t).replace(/[^0-9]/g, '');
    if (/(هاتلي|هات|جيبلي|جيب|وريني|بيانات|كشف|ملف|مين)/.test(t) && tDig) {
      var sL = null;
      var grSaid = gradeFrom(t);
      var byRoll = l.filter(function (s0) { return String(s0.roll || '').trim() === tDig; });
      var exact = byRoll.length ? byRoll : l.filter(function (s0) { return String(s0.code || '').trim() === tDig; });
      if (grSaid) {
        var inGrade = exact.filter(function (s0) { return String(s0.grade || '').trim() === grSaid; });
        if (inGrade.length) exact = inGrade;
      }
      if (g) {
        var inGroup = exact.filter(function (s0) { return String(s0.group || '').trim() === g; });
        if (inGroup.length) exact = inGroup;
      }
      if (exact.length) sL = exact[0];
      if (!sL) { try { sL = findStudent(l, tDig); } catch (e) { sL = null; } }
      if (!sL || !sL.name) { try { var rs0 = resolveStudent(t); sL = (rs0 && rs0.hits && rs0.hits.length === 1) ? rs0.hits[0] : null; } catch (e2) { sL = null; } }
      if (sL) {
        var lineL = (sL.name || 'بدون اسم') + ' — كشف ' + (sL.roll || '—') + ' · كود ' + (sL.code || '—') +
          ' · ' + (sL.group ? ('مجموعة ' + sL.group) : 'بدون مجموعة') +
          ' · حضور ' + allowN(attCount(sL)) + ' حصة' +
          ' · ' + (paidMonths(sL) ? ('دفع ' + allowN(paidMonths(sL)) + ' شهر') : 'مدفوعش');
        return { text: lineL, list: [] };
      }
      return { text: 'مفيش طالب بالكشف ده.' };
    }

    if (/مدفعش|مدفعوش|دفعش|متاخر|متأخر|مش دافع|لسه مدفع/.test(t)) {
      var un = l.filter(function (s) {
        return (!g || String(s.group || '').trim() === g) && paidMonths(s) === 0;
      });
      if (!un.length) return { text: 'تمام — مفيش حد متأخر في المصاريف' + (g ? (' في مجموعة ' + g) : '') + '.' };
      return { text: 'لسه ' + students(un.length) + ' ' + vAgree(un.length, 'مدفعش', 'مدفعوش') + ' المصاريف' + (g ? (' في مجموعة ' + g) : '') + ':',
               list: un.map(function (s0) { return { plain: true, name: (s0.name || 'بدون اسم') + ' — ' + (s0.group ? ('مجموعة ' + s0.group) : 'بدون مجموعة') + ' — كشف ' + (s0.roll || '—') }; }) };
    }

    if (/مين دفع|دفعوا|كام واحد دفع/.test(t)) {
      var paid = l.filter(function (s) {
        return (!g || String(s.group || '').trim() === g) && paidMonths(s) > 0;
      });
      return { text: students(paid.length) + ' دفعوا المصاريف' + (g ? (' في مجموعة ' + g) : '') + '.', list: paid };
    }

    if (/متابعه|متابعة|محتاجين|محتاج متابعه/.test(t)) {
      var low = l.filter(function (s) {
        if (g && String(s.group || '').trim() !== g) return false;
        return attCount(s) === 0 || hwCount(s) === 0;
      });
      if (!low.length) return { text: 'مفيش حد محتاج متابعة دلوقتي.' };
      return { text: 'في ' + students(low.length) + ' محتاجين متابعة، حضورهم أو واجبهم واقف على الصفر:', list: low };
    }

    if (/اسبوع/.test(t) && /(كام|اخر|آخر|وصلنا|احنا)/.test(t)) {
      var mx = 0;
      l.forEach(function (s) { var b = topBit(attMaskAll(s)); if (b > mx) mx = b; });
      if (!mx) return { text: 'لسه مفيش حضور متسجل.' };
      return { text: 'آخر أسبوع متسجل فيه حضور: الأسبوع ' + allowN(weekName(mx)) + '.' };
    }
    return null;
  }

  /* إجابة عن طالب معيّن — كل حاجة من صفه هو */
  function studentAnswer(s, what) {
    var n = s.name || 'الطالب';
    if (what === 'grades') {
      if (!s.results.length) return { text: 'مفيش درجات متسجلة لـ ' + n + '.' };
      var last = s.results.slice(-3).map(function (r) {
        var key = String(r.e || '').replace(/-\d+$/, '');
        return key + ' ' + allowText(String(r.s || ''));
      });
      return { text: 'آخر درجات ' + n + ': ' + last.join(' · ') + '.' };
    }
    if (what === 'att') {
      var a = attCount(s);
      if (!a) return { text: n + ' لسه محضرشش ولا حصة.' };
      var d = lastAttDate(s);
      return { text: n + ' حضر ' + allowN(a) + ' حصة' + (d ? ('، وآخر حضور ' + allowText(d)) : '') + '.' };
    }
    if (what === 'hw') {
      return { text: n + ' عمل الواجب ' + allowN(hwCount(s)) + ' مرة.' };
    }
    if (what === 'pay') {
      var pm = paidMonths(s);
      if (!pm) return { text: n + ' لسه مدفعش المصاريف.' };
      var pd = lastPayDate(s);
      return { text: n + ' دفع ' + allowN(pm) + ' شهر' + (pd ? ('، وآخر دفعة ' + allowText(pd)) : '') + '.' };
    }
    return null;
  }

  function speechLine(s) {
    var b = ['الطالب ' + (s.name || '')];
    if (s.group) b.push('مجموعة ' + allowText(s.group));
    if (s.code) b.push('كوده ' + allowN(s.code));
    b.push('حضر ' + allowN(attCount(s)) + ' حصة');
    b.push(paidMonths(s) ? ('دفع ' + allowN(paidMonths(s)) + ' شهر') : 'المصاريف لسه');
    if (s.parent) b.push('تليفون ولي الأمر ' + allowText(String(s.parent).split('').join(' ')));
    return emit(b.join('، ') + '.');
  }
  function readTextOf(s) {
    var bits = [];
    bits.push('الطالب ' + (s.name || 'بدون اسم'));
    if (s.grade) bits.push(GRADES[s.grade] || String(s.grade));
    if (s.group) bits.push('مجموعة ' + allowText(s.group));
    if (s.code) bits.push('كوده ' + allowN(s.code));
    if (s.phone) bits.push('تليفونه ' + allowText(fmtPhone(s.phone)));
    if (s.parent) bits.push('تليفون ولي الأمر ' + allowText(fmtPhone(s.parent)));
    bits.push('حضر ' + allowN(attCount(s)) + ' حصة');
    if (attNotEntered(s) > 0) bits.push('الحضور نفسه مش متسجل في ' + allowN(attNotEntered(s)) + ' حصة (متسجل فيها واجب أو درجة)');
    bits.push('عمل الواجب ' + allowN(hwCount(s)) + ' مرة');
    bits.push(paidMonths(s) ? ('دفع ' + allowN(paidMonths(s)) + ' شهر') : 'المصاريف لسه');
    return emit(bits.join('، ') + '.');
  }
  function readText(c) {
    var st = findStudent(list(), c.code, c.group);
    if (!st.length) return '';
    var s = st[0], bits = [];
    bits.push('الطالب ' + (s.name || 'بدون اسم'));
    if (s.grade) bits.push(GRADES[s.grade] || String(s.grade));
    if (s.group) bits.push('مجموعة ' + allowText(s.group));
    if (s.code) bits.push('كوده ' + allowN(s.code));
    if (s.phone) bits.push('تليفونه ' + allowText(fmtPhone(s.phone)));
    if (s.parent) bits.push('تليفون ولي الأمر ' + allowText(fmtPhone(s.parent)));
    bits.push('حضر ' + allowN(attCount(s)) + ' حصة');
    bits.push('عمل الواجب ' + allowN(hwCount(s)) + ' مرة');
    bits.push(paidMonths(s) ? ('دفع ' + allowN(paidMonths(s)) + ' شهر') : 'المصاريف لسه');
    return emit(bits.join('، ') + '.');
  }

  /* =====================================================================
     أفعال على المنصة نفسها
     ===================================================================== */
  function setVal(node, val) {
    var proto = node.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, 'value');
    d.set.call(node, val);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function btnByText(t) {
    var all = document.querySelectorAll('button');
    for (var i = 0; i < all.length; i++) if ((all[i].textContent || '').trim() === t) return all[i];
    return null;
  }
  function btnByContains(t) {
    var all = document.querySelectorAll('button');
    for (var i = 0; i < all.length; i++) if ((all[i].textContent || '').indexOf(t) >= 0) return all[i];
    return null;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function fillImport(grade, block) {
    var tab = btnByContains('إضافة طالب');
    if (!tab) return { ok: false, why: 'مش لاقي زرار «إضافة طالب»' };
    tab.click(); await wait(500);
    var imp = btnByContains('استيراد طلبة');
    if (!imp) return { ok: false, why: 'مش لاقي «استيراد طلبة»' };
    imp.click(); await wait(500);
    var radios = document.querySelectorAll('input[name="grade-import"]');
    var idx = Number(grade) - 1;
    if (radios[idx]) { radios[idx].click(); await wait(350); }
    var ta = document.querySelector('textarea[aria-label="جدول الطلبة"]') || document.querySelector('textarea');
    if (!ta) return { ok: false, why: 'مش لاقي خانة الجدول' };
    var before = countNow();
    setVal(ta, block); await wait(500);
    /* زرار التأكيد بيبان بعد ما الصف يتختار — بنختاره لو لسه */
    var okBtn = btnByContains('تأكيد');
    if (!okBtn) {
      var rr = document.querySelectorAll('input[name="grade-import"]');
      if (rr[Number(grade) - 1]) { rr[Number(grade) - 1].click(); await wait(450); }
      okBtn = btnByContains('تأكيد');
    }
    if (!okBtn) return { ok: false, why: 'مش لاقي زرار التأكيد في شاشة الاستيراد' };
    okBtn.click(); await wait(1400);
    var after = countNow();
    if (after > before) return { ok: true, added: after - before, checked: true };
    if (after === before) return { ok: false, why: 'دوست التأكيد بس عدد الطلبة ما زادش — يمكن السطر مرفوض' };
    return { ok: true, added: Math.max(0, after - before) };
  }

  function countNow() {
    try { if (window.__omdaCount) return Number(window.__omdaCount()) || 0; } catch (e) {}
    return (list() || []).length;
  }

  async function fillBulk(grade, group, block) {
    var tab = btnByContains('التسجيل السريع');
    if (!tab) return { ok: false, why: 'مش لاقي «التسجيل السريع»' };
    tab.click(); await wait(500);
    var g = btnByText(GRADES[grade]);
    if (g) { g.click(); await wait(450); }
    var grp = btnByText(group);
    if (grp) { grp.click(); await wait(450); }
    var bulk = btnByText('دفعة واحدة');
    if (!bulk) return { ok: false, why: 'مش لاقي «دفعة واحدة»' };
    bulk.click(); await wait(500);
    var ta = document.querySelector('textarea[aria-label="درجات دفعة واحدة"]');
    if (!ta) return { ok: false, why: 'مش لاقي خانة الدرجات' };
    setVal(ta, block); await wait(400);
    return { ok: true };
  }

  function openQuick(grade, group, modeName) {
    return Promise.resolve().then(async function () {
      var cancel = btnByText('إلغاء');
      if (cancel) { cancel.click(); await wait(350); }
      var tab = btnByContains('التسجيل السريع');
      if (!tab) return { ok: false, why: 'مش لاقي «التسجيل السريع» في المنصة.' };
      tab.click(); await wait(600);
      var g = btnByText(GRADES[grade] || '');
      if (g) { g.click(); await wait(450); }
      /* الوضع لازم يتظبط قبل أي كليك: حضور/واجب/دفع */
      var mode = modeName || 'حضور';
      var mb = btnByText(mode);
      if (mb) { mb.click(); await wait(400); }
      if (group) {
        var grp = btnByText('مجموعة ' + group) || btnByText(group);
        if (grp) { grp.click(); await wait(450); }
      }
      return { ok: true };
    });
  }

  function findCardEl(name) {
    var q = norm(name);
    if (!q) return null;
    var all = document.querySelectorAll('button,li,[role=button],div');
    var best = null;
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (!e.offsetParent) continue;
      var tx = norm(e.textContent || '');
      if (!tx || tx.length > 120) continue;
      if (tx.indexOf(q) < 0) continue;
      if (!best || tx.length < norm(best.textContent || '').length) best = e;
    }
    return best;
  }

  function applyMark(c) {
    var st = c.student;
    var grade = gradeFor(c) || (st && st.grade) || '1';
    var group = c.group || (st && st.group) || '';
    state.applyMsg = note('بفتح التسجيل السريع…');
    render();
    openQuick(grade, group, c.kind === 'pay' ? 'دفع' : 'حضور').then(async function (r) {
      if (!r || !r.ok) { state.applyMsg = msg((r && r.why) || 'مقدرتش أفتح التسجيل السريع.', false); render(); return; }
      if (c.kind === 'att' && c.present === false) {
        state.applyMsg = msg('الغياب بيتسجل من الشاشة نفسها — الشاشة مفتوحة على مجموعة ' + (group || '—') + '، دوس على الطالب.', false);
        render(); return;
      }
      if (!st) {
        state.applyMsg = msg('الشاشة مفتوحة على مجموعة ' + (group || '—') + ' — دوس على الطلاب اللي حضروا.', false);
        render(); return;
      }
      var target = null;
      var codeInp = document.querySelector('input[placeholder*="الكشف"]') || document.querySelector('input[placeholder*="التليفون"]');
      if (!codeInp) target = findCardEl(st.name);
      if (target) {
        target.click();
      } else {
        /* التسجيل السريع بيمشي بالكود: بنكتب كود الطالب ونضغط تسجيل */
        var inp = codeInp;
        var codeTxt = String(st.roll || st.code || '');
        if (!inp || !codeTxt) {
          state.applyMsg = msg('مش لاقي خانة الكود في التسجيل السريع. افتحها بإيدك وجرب تاني.', false);
          render(); return;
        }
        setVal(inp, codeTxt);
        await wait(500);
        var go = btnByText('تسجيل حضور') || btnByText('تسجيل دفع') || btnByText('تسجيل');
        if (!go) {
          state.applyMsg = msg('مش لاقي زرار التسجيل في الشاشة. دوس عليه بإيدك.', false);
          render(); return;
        }
        go.click();
      }
      await wait(900);
      var undoBtn = document.querySelector('.sc-undo-att');
      var flash = document.querySelector('.sc-flash-att') || document.querySelector('.sc-flash-pay') || document.querySelector('.sc-flash-label');
      var flashTxt = flash ? (flash.innerText || '').trim() : '';
      state.lastMark = { undo: undoBtn, at: Date.now(), who: st.name };
      if (undoBtn || flashTxt) {
        state.applyMsg = msg('تمام — ' + (c.kind === 'pay' ? ('اتسجل دفع ' + st.name) : (c.present === false ? ('اتسجل غياب ' + st.name) : ('اتسجل حضور ' + st.name))) +
          (flashTxt ? (' (' + flashTxt + ')') : ''), true);
        speak('تمام');
      } else {
        state.applyMsg = msg('دوست على ' + st.name + ' بس مش شايف تأكيد من المنصة. بص على الشاشة قبل ما تعتمد.', false);
      }
      render();
    }).catch(function (e) {
      state.applyMsg = msg('حصلت مشكلة (' + (e && e.message) + ').', false);
      render();
    });
  }

  function undoMark() {
    var u = document.querySelector('.sc-undo-att') || (state.lastMark && state.lastMark.undo);
    if (u) { u.click(); state.applyMsg = msg('اتلغى آخر تسجيل.', true); render(); return true; }
    state.applyMsg = msg('مفيش زرار تراجع في الشاشة دلوقتي.', false);
    render();
    return false;
  }

  /* =====================================================================
     الكلام الخارج
     ===================================================================== */
  var voiceCache = [], voiceReady = false;
  function loadVoices() {
    if (!window.speechSynthesis) return [];
    try { voiceCache = window.speechSynthesis.getVoices() || []; } catch (e) { voiceCache = []; }
    voiceReady = true;
    return voiceCache;
  }
  function arabicVoices() {
    var v = voiceCache.length ? voiceCache : loadVoices();
    return (v || []).filter(function (x) { return /^ar/i.test(String(x.lang || '')); });
  }
  function hasArabic() { return arabicVoices().length > 0; }
  var FEMALE = /female|هدى|هودى|hoda|salma|سلمى|zahra|زهرة|laila|layla|ليلى|aisha|عايشه|maryam|مريم|sana|سناء|nour|نور|amany|اماني/i;
  var MALE = /male|maged|ماجد|tarik|tarek|طارق|naayf|شادي|shady|hazem|حازم|omar|عمر|ali|علي/i;
  function pickVoice() {
    var ar = arabicVoices();
    if (!ar.length) return null;
    for (var i = 0; i < ar.length; i++) if (FEMALE.test(String(ar[i].name || ''))) return ar[i];
    for (var j = 0; j < ar.length; j++) if (!MALE.test(String(ar[j].name || ''))) return ar[j];
    return ar[0];
  }
  function speak(txt) {
    /* صمت: المساعد مبقاش بيتكلم خالص. الميكروفون وكلمة التنبيه والاستماع زي ما هم. */
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  }
  function speaking() { return false; }
  if (window.speechSynthesis) {
    loadVoices();
    try { window.speechSynthesis.onvoiceschanged = loadVoices; } catch (e) {}
  }

  /* =====================================================================
     الواجهة
     ===================================================================== */
  var el = function (tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'style') n.setAttribute('style', attrs[k]);
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  };
  var CSS = 'position:fixed;inset:0;z-index:2147483000;background:#061a1d;color:#eaf7f4;' +
    'font-family:inherit;direction:rtl;overflow-y:auto;padding:16px 14px 28px;display:flex;flex-direction:column;gap:12px';
  var BTN = 'min-height:48px;border-radius:14px;border:1px solid #2dd4bf;background:rgba(45,212,191,.12);' +
    'color:#5eead4;font:inherit;font-weight:700;padding:0 16px;cursor:pointer';
  var BTN2 = BTN + ';background:#14b8a6;color:#04211f';
  var BTN3 = BTN + ';border-color:#64748b;color:#94a3b8;background:transparent';
  var INP = 'min-height:48px;border-radius:12px;border:1px solid #1f5f59;background:#0b2f2d;color:#eaf7f4;' +
    'font:inherit;padding:0 12px;width:100%;box-sizing:border-box';
  var P = 'margin:0;line-height:1.7;font-size:15px;color:#cfe9e4';
  var SM = 'margin:0;line-height:1.6;font-size:13px;color:#8fb8b2';
  var H = 'margin:0;font-size:18px;font-weight:800';

  var root = null, state = {}, lastText = '';

  function note(t, s) { return el('p', { style: s || P, text: t }); }
  function msg(t, ok) { return el('p', { style: P + ';color:' + (ok ? '#5eead4' : '#fca5a5'), text: t }); }
  function card(kids) {
    return el('div', { style: 'border:1px solid rgba(94,234,212,.22);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:10px;background:rgba(255,255,255,.03)' }, kids);
  }
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
    return Promise.reject(new Error('copy'));
  }

  function studentCard(s, speakIt) {
    var out = [];
    out.push(el('div', { style: H, text: s.name || 'بدون اسم' }));
    var l1 = [];
    if (s.grade) l1.push(GRADES[s.grade] || s.grade);
    if (s.group) l1.push('مجموعة ' + allowText(s.group));
    if (s.code) l1.push('كود ' + allowN(s.code));
    if (s.roll && s.roll !== s.code) l1.push('رقم الكشف ' + allowN(s.roll));
    out.push(note(l1.join(' · '), P));
    out.push(note(emit('حضور: ' + allowN(attCount(s)) + ' حصة · واجبات: ' + allowN(hwCount(s)) +
      ' · مصاريف: ' + (paidMonths(s) ? ('دفع ' + allowN(paidMonths(s)) + ' شهر') : 'مدفعش')), P));
    if (attNotEntered(s) > 0) {
      out.push(note(emit('الحضور نفسه مش متسجل في ' + allowN(attNotEntered(s)) + ' حصة من دول — متسجل فيها واجب أو درجة، وده بيتحسب حضور.'), P));
    }
    if (s.results && s.results.length) {
      var last = s.results.slice(-4).map(function (r) {
        return allowText(String(r.e || '').replace(/-\d+$/, '') + ' ' + String(r.s || ''));
      });
      out.push(note(emit('آخر درجات: ' + last.join(' · ')), SM));
    }
    if (s.phone) out.push(note('تليفون الطالب: ' + allowText(fmtPhone(s.phone)), SM));
    if (s.parent) out.push(note('تليفون ولي الأمر: ' + allowText(fmtPhone(s.parent)), SM));
    if (speakIt) speak(speechLine(s));
    return card(out);
  }

  /* أزرار الطالب جوه إجابة المساعد: نفس اللي في باقي المنصة */
  function studentActions(s) {
    var acts = null;
    try { acts = (typeof window.OmdaStudentActions === 'function') ? window.OmdaStudentActions(s.id, s.code) : null; } catch (e) { acts = null; }
    var box = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px' });
    var numS = waNum(s.phone), numP = waNum(s.parent);
    var txtS = (acts && acts.msgStudent) || '', txtP = (acts && acts.msgParent) || '';
    if (!txtS || !txtP) { try { var tt = (typeof window.OmdaTexts === 'function') ? window.OmdaTexts(s) : null; if (tt) { txtS = txtS || tt.student || ''; txtP = txtP || tt.parent || ''; } } catch (e2) {} }
    if (numS) box.appendChild(el('button', { type: 'button', style: BTN + ';flex:1 1 45%', text: 'رسالة للطالب', onclick: function () { window.open('https://wa.me/' + numS + '?text=' + encodeURIComponent(txtS), '_blank', 'noopener'); } }));
    else box.appendChild(note('رسالة للطالب — مفيش رقم متسجل', SM));
    if (numP) box.appendChild(el('button', { type: 'button', style: BTN + ';flex:1 1 45%', text: 'رسالة لولي الأمر', onclick: function () { window.open('https://wa.me/' + numP + '?text=' + encodeURIComponent(txtP), '_blank', 'noopener'); } }));
    else box.appendChild(note('رسالة لولي الأمر — مفيش رقم متسجل', SM));
    box.appendChild(el('button', { style: BTN2 + ';flex:1 1 45%', text: 'تعديل', onclick: function () { try { close(); } catch (e) {} if (window.OmdaOpenStudent) window.OmdaOpenStudent(s.id, s.code); } }));
    var del = el('button', { style: BTN2 + ';flex:1 1 45%', text: 'حذف الطالب' });
    var armed = false;
    del.onclick = function () {
      if (!armed) { armed = true; del.textContent = 'متأكد؟ اضغط تاني'; return; }
      try { if (window.OmdaStudentDelete) window.OmdaStudentDelete(s.id, s.code); } catch (e) {}
      state.answer = card([note('اتحذف ' + nameOf(s) + ' من القائمة.', P)]);
      render();
    };
    box.appendChild(del);
    return box;
  }

  function answerCard(a) {
    /* الإجابات اللي بتتبني من صفوف الجهاز نفسها مش محتاجة فلتر الأرقام
       (الفلتر شغال عشان يمنع الموديل يخترع كود أو درجة، مش عشان يمنع بياناتنا) */
    var g0 = a && a.grounded === true;
    var cap = (a && a.all) ? 60 : ((a && a.groupList) ? 40 : 12);
    var out = [note(g0 ? String(a.text == null ? '' : a.text) : emit(a.text), P)];
    (a.list || []).slice(0, cap).forEach(function (s) {
      if (s.plain) { out.push(note('• ' + (g0 ? String(s.name == null ? '' : s.name) : emit(s.name)), P)); return; }
      var line0 = '• ' + (s.name || 'بدون اسم') + ' — كود ' + allowN(s.code || '—') +
        ' · حضور ' + allowN(attCount(s)) + ' · ' + (paidMonths(s) ? ('دفع ' + allowN(paidMonths(s)) + ' شهر') : 'مدفوعش');
      out.push(note(g0 ? line0 : emit(line0), P));
    });
    if ((a.list || []).length > cap) out.push(note(emit('وفيه ' + allowN(a.list.length - cap) + ' كمان.'), SM));
    if (a && a.student) out.push(studentActions(a.student));
    return card(out);
  }

  function cmdTitle(c) {
    if (c.kind === 'att') return c.present === false ? 'تسجيل غياب' : 'تسجيل حضور';
    if (c.kind === 'pay') return 'تسجيل دفع مصاريف';
    if (c.kind === 'add') return 'إضافة طالب';
    if (c.kind === 'grades') return 'تسجيل درجات';
    if (c.kind === 'lookup') return 'الكود ده بتاع مين';
    if (c.kind === 'read') return 'بيانات الطالب';
    return 'مش فاهم الأمر';
  }

  function cmdCard(c) {
    var out = [];
    out.push(el('div', { style: 'font-weight:800;font-size:16px', text: cmdTitle(c) + (c.ai ? ' (فهمته بالذكاء الاصطناعي)' : '') }));
    if (c.name) out.push(note('الاسم: ' + c.name, P));
    if (c.code) out.push(note('الكود: ' + allowN(c.code), P));
    if (c.group) out.push(note('المجموعة: ' + c.group, P));
    if (c.hw) out.push(note('الواجب: ' + allowText(c.hw), P));
    if (c.exam) out.push(note('الامتحان: ' + allowText(c.exam), P));
    if (c.grade) out.push(note('الصف: ' + GRADES[c.grade], P));
    out.push(note('اللي سمعته: «' + c.raw + '»', SM));

    if (c.kind === 'att' || c.kind === 'pay') {
      if (c.student) out.push(note('الطالب: ' + c.student.name + (c.student.code ? (' — كود ' + allowN(c.student.code)) : ''), P));
      else if (c.group) out.push(note('المجموعة كلها: ' + c.group, P));
      out.push(note(c.kind === 'att'
        ? (c.present === false ? 'هيتسجل غياب.' : 'هيتسجل حضور.')
        : 'هيتسجل دفع المصاريف.', P));
      out.push(el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
        el('button', { style: BTN2, text: 'تمام', onclick: function () { state.pending = false; apply(c); } }),
        el('button', {
          style: BTN3, text: 'الغي',
          onclick: function () { state.cmd = null; state.pending = false; state.applyMsg = msg('اتلغى — مفيش أي حاجة اتسجلت.', true); render(); }
        })
      ]));
      if (state.applyMsg) out.push(state.applyMsg);
      return card(out);
    }

    if (c.kind === 'read') {
      var hits = c.code ? findStudent(list(), c.code, c.group) : findByName(list(), c.name || '');
      if (!hits.length) { out.push(msg('مفيش طالب بالاسم أو الكود ده.', false)); return card(out); }
      if (hits.length > 1) {
        out.push(note('فيه أكتر من طالب بالاسم ده — تقصد مين؟', P));
        hits.slice(0, 6).forEach(function (s) {
          out.push(note('• ' + s.name + ' — كود ' + allowN(s.code || '—') + ' — ' + (s.group || 'بدون مجموعة'), P));
        });
        return card(out);
      }
      out.push(studentCard(hits[0], c.speak));
      out.push(studentActions(hits[0]));
      return card(out);
    }

    if (c.kind === 'lookup') {
      var st = findStudent(list(), c.code, c.group);
      if (!st.length) out.push(msg('مفيش طالب بالكود ' + allowN(c.code || '—') + (c.group ? (' في ' + c.group) : '') + '.', false));
      else if (st.length > 1 && !c.group) {
        out.push(note('الكود ده متكرر في أكتر من مجموعة:', SM));
        st.slice(0, 6).forEach(function (s) {
          out.push(note('• ' + (s.name || 'بدون اسم') + ' — ' + (GRADES[s.grade] || s.grade) + ' — ' + (s.group || 'بدون مجموعة'), P));
        });
      } else {
        var s0 = st[0];
        out.push(note('ده بتاع: ' + (s0.name || 'بدون اسم'), P));
        out.push(note((GRADES[s0.grade] || s0.grade || '') + ' — ' + (s0.group || 'بدون مجموعة'), SM));
      }
      return card(out);
    }

    var gradeTxt = GRADES[gradeFor(c)] || '—';
    var where = c.kind === 'add'
      ? ('استيراد طلبة — ' + gradeTxt + (c.group ? (' — ' + c.group) : ''))
      : ('دفعة واحدة — ' + gradeTxt + (c.group ? (' — ' + c.group) : ''));
    out.push(note('هيتسجل في: ' + where, P));
    out.push(el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
      el('button', { style: BTN2, text: 'تمام', onclick: function () { state.pending = false; apply(c); } }),
      el('button', {
        style: BTN3, text: 'الغي',
        onclick: function () { state.cmd = null; state.pending = false; state.applyMsg = msg('اتلغى — مفيش أي حاجة اتسجلت.', true); render(); }
      })
    ]));
    out.push(note('أو قول «تمام» تنفّذ، أو «الغي» تلغي.', SM));
    if (state.applyMsg) out.push(state.applyMsg);
    return card(out);
  }

  function askWhich(hits, cmd) {
    state.cmd = null;
    state.pending = false;
    var out = [note('فيه أكتر من طالب بالاسم ده — تقصد مين؟', P)];
    var box = el('div', { style: 'display:flex;flex-direction:column;gap:8px' });
    hits.slice(0, 6).forEach(function (s) {
      box.appendChild(el('button', {
        style: BTN, text: (s.name || '') + ' — كود ' + (s.code || '—') + ' — ' + (s.group || 'بدون مجموعة'),
        onclick: function () {
          var c2 = JSON.parse(JSON.stringify(cmd));
          c2.student = s;
          state.cmd = c2;
          state.pending = (c2.kind === 'att' || c2.kind === 'pay');
          state.answer = null;
          render();
        }
      }));
    });
    out.push(box);
    state.answer = card(out);
    render();
  }

  /* ترتيب الاستيراد اللي المنصة بتقراه بالحرف:
     رقم الكشف | اسم الطالب | رقم الطالب | رقم ولي الأمر | اسم المجموعة | ميعاد المجموعة
     بنكتب الستة كلهم وبتاب بينهم، عشان ولا عمود يزحف مكان التاني. */
  var GROUP_TIME = /\s*(\d{1,2}(?::\d{2})?\s*(?:ص|م|صباحاً|مساءً|am|pm)?)\s*$/i;
  function groupParts(g) {
    var name = String(g || '').trim();
    var time = '';
    var m = GROUP_TIME.exec(name);
    if (m && /\d/.test(m[1])) { time = m[1].trim(); name = name.slice(0, m.index).trim(); }
    return { name: name, time: time };
  }
  function blockFor(c) {
    if (c.kind === 'add') {
      var gp = groupParts(c.group);
      var cols = [c.code || '', c.name || '', c.phone || '', c.parent || '', gp.name, gp.time];
      while (cols.length > 2 && !cols[cols.length - 1]) cols.pop();
      return cols.join('\t');
    }
    var lines = [];
    if (c.group && !/[-\u2013\u2014\/]/.test(c.group)) lines.push('مجموعة ' + c.group);
    lines.push([c.code || '', c.hw || '-', c.exam || '-'].join('\t'));
    return lines.join('\n');
  }
  function copyFor(c) {
    copyText(blockFor(c)).then(function () {
      state.applyMsg = msg('اتنسخ ✓ — الصقه في ' + (c.kind === 'add' ? '«استيراد طلبة»' : '«دفعة واحدة»') + '.', true);
      render();
    }).catch(function () {
      state.applyMsg = msg('مقدرتش أنسخ. اضغط «افتح … بالبيانات».', false);
      render();
    });
  }
  function gradeFor(c) {
    if (c.grade) return c.grade;
    var st = findStudent(list(), c.code, c.group);
    if (st.length && st[0].grade) return String(st[0].grade);
    if (c.group) {
      var byGroup = list().filter(function (r) { return String(r.group || '').trim() === String(c.group).trim(); });
      if (byGroup.length && byGroup[0].grade) return String(byGroup[0].grade);
    }
    return '1';
  }
  /* جهاز صاحب المنصة ولا جهاز مساعد؟ (المساعد بيسأل ويقرأ بس) */
  function ownerDevice() {
    try {
      if (window.OmdaGate && typeof window.OmdaGate.isOwner === 'function') return !!window.OmdaGate.isOwner();
    } catch (e) {}
    return true;
  }
  function ownerOnlyKind(k) { return k === 'add' || k === 'grades'; }

  function apply(c) {
    /* الإضافة وتغيير الدرجات لصاحب المنصة بس — حتى لو الطلب جه بالكلام */
    if (ownerOnlyKind(c && c.kind) && !ownerDevice()) {
      state.cmd = null; state.pending = false;
      state.applyMsg = note('الإضافة وتسجيل الدرجات دي شغل صاحب المنصة — مش من هنا.', false);
      speak('دي شغل صاحب المنصة');
      render();
      return;
    }
    if (c.kind === 'att' || c.kind === 'pay') { applyMark(c); return; }
    if (c.kind === 'add' && !String(c.code || '').trim()) {
      state.applyMsg = el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        note('محتاج رقم الكشف عشان أضيفه — قوله وأنا أضيفه على طول.', false));
      render();
      return;
    }
    var block = blockFor(c);
    var grade = c.grade || gradeFor(c) || '';
    var run = c.kind === 'add' ? fillImport(grade, block) : fillBulk(grade, c.group, block);
    state.applyMsg = note('بفتح الشاشة…');
    render();
    run.then(function (r) {
      if (!r || !r.ok) {
        var why = (r && r.why) || 'مش عارف أكمل.';
        state.applyMsg = el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          note('مقدرتش: ' + why, false),
          el('button', { style: BTN, text: 'جرب تاني', onclick: function () { try { apply(c); } catch (e) {} } })
        );
        speak('مقدرتش');
      } else if (r.added) {
        state.applyMsg = msg('تم — اتضاف ' + allowN(r.added) + '.', true);
        speak('تمام');
      } else {
        state.applyMsg = msg('اتفتحت الشاشة وفيها البيانات — راجعها ودوس زرار التأكيد بتاعها.', true);
        speak('تمام');
      }
      render();
      resumeQueue();
    }).catch(function (e) {
      state.applyMsg = msg('حصلت مشكلة (' + (e && e.message) + '). دوس «جرب تاني».', false);
      render();
    });
  }

  /* =====================================================================
     السماع — بيبدأ لوحده، وبيستنى سكتة حقيقية قبل ما ينهي الدور
     ===================================================================== */
  function SR() { return null; /* التعرف على الكلام اتشال خلاص */ }

  var L = {
    state: 'idle', why: '', rec: null, want: false, wakeMode: true,
    segment: '', interim: '', quiet: 0, lastAt: 0, startedAt: 0,
    noSpeech: 0, hold: 0, committing: false, restart: 0,
    meter: null, meterCtx: null, meterStream: null, meterOff: false,
    maxLevel: 0, level: 0, weakNote: '', ticker: 0
  };

  function setState(s, why) {
    L.state = s;
    L.why = why || '';
    paint();
    if (root) render();
  }

  function pauseMs() { return prefs().pauseMs; }
  /* نغمة قصيرة لما كلمة التنبيه تتمسك — بيدري إنه سمع من غير ما يستنى */
  var _ac = null;
  function chime(up) {
    try {
      if (!_ac) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; _ac = new AC(); }
      var o = _ac.createOscillator(), g = _ac.createGain();
      o.type = 'sine';
      o.frequency.value = up ? 1046 : 784;
      g.gain.value = 0.05;
      o.connect(g); g.connect(_ac.destination);
      var t0 = _ac.currentTime;
      o.start(t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12); o.stop(t0 + 0.13);
    } catch (e) {}
  }
  try {
    window.__omdaVoiceState = function () {
      return { state: L.state, why: L.why, wakeMode: L.wakeMode, listening: !!L.rec, segment: L.segment, wake: getWake() };
    };
  } catch (e) {}

  /* المؤشر الصغير — بيبان دايمًا وبيقول الحقيقة */
  function stateLine() { return ""; }
  function stateColor() {
    if (L.state === 'denied' || L.state === 'error') return '#fca5a5';
    if (L.state === 'paused' || L.state === 'locked') return '#94a3b8';
    return '#5eead4';
  }

  function paint() {
    /* الصوت اتشال: بنشيل أي أثر للأزرار القديمة لو كانت متخزنة في الصفحة */
    try {
      var p0 = document.getElementById("omda-voice-state");
      if (p0 && p0.parentNode) p0.parentNode.removeChild(p0);
      var f0 = document.getElementById("omda-voice-fab");
      if (f0 && f0.parentNode) f0.parentNode.removeChild(f0);
    } catch (e) {}
  }

  /* مؤشر مستوى الصوت اتشال: كان بيفتح المايك مرتين (مرة للتعرف ومرة للقياس)
     وده اللي كان بيعلّق المنصة على الموبايل. الاعتماد بقى على التعرف نفسه. */
  function startMeter() { return; }
  function stopMeter() {
    if (L.ticker) { clearInterval(L.ticker); L.ticker = 0; }
    try { if (L.meterStream) L.meterStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { if (L.meterCtx) L.meterCtx.close(); } catch (e) {}
    L.meter = null; L.meterCtx = null; L.meterStream = null;
  }

  function bestAlt(res) {
    var best = '';
    var n = res.length || 1;
    for (var i = 0; i < n; i++) {
      var cand = String((res[i] && res[i].transcript) || '').trim();
      if (!cand) continue;
      if (!best) { best = cand; continue; }
      if (scoreText(cand) > scoreText(best)) best = cand;
    }
    return best;
  }
  function scoreText(s) {
    var t = norm(s), sc = 0;
    if (findWake(t)) sc += 5;
    (t.match(/[0-9]+/g) || []).forEach(function () { sc += 1; });
    ['كام', 'مين', 'حضر', 'غاب', 'دفع', 'مدفعش', 'مجموعه', 'بيانات', 'واجب', 'امتحان', 'ضيف', 'الطلبه', 'اسبوع'].forEach(function (w) {
      if (t.indexOf(w) >= 0) sc += 1;
    });
    return sc;
  }

  function clearQuiet() { if (L.quiet) { clearTimeout(L.quiet); L.quiet = 0; } }
  function armQuiet() {
    clearQuiet();
    if (!L.segment) return;
    /* في وضع الأمر (بعد ما نادى علينا) بنستنى أقل — هو أصلاً بيتكلم */
    var waitMs = L.wakeMode ? pauseMs() : Math.min(pauseMs(), 700);
    L.quiet = setTimeout(function () { L.quiet = 0; commitTurn(); }, waitMs);
  }

  function startRec(wakeMode) {
    return; /* مفيش مايك */
    var Ctor = SR();
    if (!Ctor) { setState('unsupported', 'المتصفح ده مش بيدعم الكلام — استخدم الكتابة.'); return; }
    if (locked()) { setState('locked'); return; }
    if (L.hold > 0) return;
    if (L.rec) { try { L.rec.abort(); } catch (e) {} L.rec = null; }
    L.wakeMode = wakeMode !== false;
    L.segment = ''; L.interim = ''; L.maxLevel = 0; L.weakNote = '';
    var r = new Ctor();
    L.rec = r;
    r.lang = 'ar-EG';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3;
    setState('starting', '');
    r.onstart = function () {
      L.startedAt = Date.now();
      L.noSpeech = 0;
      setState('listening', '');
      startMeter();
    };
    r.onresult = function (ev) {
      var full = '', interim = '';
      for (var i = 0; i < ev.results.length; i++) {
        var t = bestAlt(ev.results[i]);
        if (!t) continue;
        if (ev.results[i].isFinal) full += t + ' ';
        else interim += t + ' ';
      }
      L.segment = (full + ' ' + interim).replace(/\s+/g, ' ').trim();
      L.lastAt = Date.now();
      L.noSpeech = 0;
      /* كلمة التنبيه بتتمسك من الكلام المؤقت على طول — مش بنستنى سكتة */
      if (L.wakeMode) {
        var hitNow = findWake(L.segment);
        if (hitNow) { L.wakeMode = false; L.wakeAt = Date.now(); chime(true); }
      }
      if (L.weakNote) L.weakNote = '';
      /* الرسم مش مع كل كلمة: مرتين في الثانية بالكتير */
      var now = Date.now();
      if (!L.paintAt || now - L.paintAt > 450) {
        L.paintAt = now;
        paint();
        if (root) render();
      }
      armQuiet();
    };
    r.onerror = function (ev) {
      var code = ev && ev.error;
      if (code === 'no-speech') {
        L.noSpeech++;
        if (L.noSpeech >= 2) L.weakNote = 'مش سامع صوت — اتكلم أقرب للموبايل';
        paint(); if (root) render();
        return;
      }
      if (code === 'aborted') return;
      if (code === 'audio-capture') {
        /* المايك مشغول ببرنامج تاني — بنقفل مؤشر المستوى ونجرب تاني */
        L.meterOff = true; stopMeter();
        setState('starting', '');
        scheduleRestart(400);
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        stopMeter();
        L.want = false;
        setState('denied', code === 'not-allowed'
          ? 'المايك مقفول للمنصة. دوس على المؤشر ده واسمح للمايك من كروم.'
          : 'المايك مقفول من النظام نفسه.');
        return;
      }
      if (code === 'network') {
        setState('error', 'التعرف على الكلام محتاج نت. جرب تاني أو اكتب.');
        return;
      }
      setState('error', 'حصلت مشكلة في السماع (' + code + ').');
    };
    r.onend = function () {
      L.rec = null;
      stopMeter();
      if (L.committing) return;
      if (locked()) { setState('locked'); return; }
      if (L.want && document.visibilityState === 'visible') {
        if (Date.now() - L.startedAt < 900) L.restart++; else L.restart = 0;
        if (L.restart > 6) {
          L.want = false;
          setState('error', 'السماع مش عارف يشتغل على الجهاز ده. دوس على المؤشر عشان تجربه تاني.');
          return;
        }
        /* كل محاولة فاشلة بنستنى أطول: نص ثانية، ثانية، اتنين… لحد ٨ ثواني */
        var backoff = Math.min(8000, 400 * Math.pow(2, L.restart));
        scheduleRestart(backoff);
        return;
      }
      if (L.state === 'listening' || L.state === 'starting') setState('idle', '');
    };
    try { r.start(); } catch (e) { setState('error', 'مقدرتش أشغل المايك. دوس تشغّله تاني.'); }
  }

  function scheduleRestart(ms) {
    setTimeout(function () {
      if (!L.want || L.hold > 0 || L.rec || locked()) return;
      if (document.visibilityState !== 'visible') return;
      startRec(L.wakeMode);
    }, ms || 300);
  }

  function stopRec() {
    clearQuiet();
    var r = L.rec;
    L.rec = null;
    stopMeter();
    if (r) { try { r.onend = null; r.abort(); } catch (e) { try { r.stop(); } catch (e2) {} } }
  }

  function commitTurn() {
    var wasWake = L.wakeMode;
    L.wakeMode = true;
    clearQuiet();
    var text = String(L.segment || '').trim();
    if (!text) { scheduleRestart(250); return; }
    if (!wasWake) {
      /* اتكلم بعد ما نادى علينا: بنشيل كلمة التنبيه لو لسه في النص */
      var hit0 = findWake(text);
      if (hit0) text = String(hit0.after || '').trim();
      if (!text) { L.segment = ''; scheduleRestart(300); return; }
    } else {
      var hit = findWake(text);
      if (!hit) { L.segment = ''; scheduleRestart(250); return; }      /* كلام مش موجه لينا */
      text = String(hit.after || '').trim();
      if (!text) {
        state.applyMsg = msg('سامعك — قول الأمر بعد «' + getWake() + '».', true);
        if (root) render();
        L.segment = '';
        scheduleRestart(300);
        return;
      }
    }
    L.committing = true;
    stopRec();
    L.committing = false;
    L.segment = ''; L.interim = '';
    handle(text);
  }

  /* =====================================================================
     قفل المنصة: مفيش مايك ولا أزرار عايمة وهو مقفول
     ===================================================================== */
  function locked() {
    try {
      var l = document.querySelector('.sc-lock');
      if (!l) return false;
      /* شاشة القفل فيها خانة باسورد. المنصة نفسها بتلبس نفس الكلاس، فبنفرق بالخانة. */
      return !!l.querySelector('input[type="password"]');
    } catch (e) { return false; }
  }
  function gate() {
    var ids = ['omda-voice-fab', 'omda-ai-fab', 'omda-sync-fab'];
    var off = locked();
    ids.forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.style.display = off ? 'none' : '';
    });
    var p = document.getElementById('omda-voice-state');
    if (p && off) p.style.display = 'none';
  }
  var lockSeen = null;
  function watchLock() {
    var apply = function () {
      var now = locked();
      if (now === lockSeen) { gate(); return; }
      lockSeen = now;
      if (now) {
        L.want = false;
        stopRec();
        setState('locked', '');
        if (root) close();
      } else {
        L.want = prefs().auto;
        L.wakeMode = true;
        gate();
        if (L.want) { setState('starting', ''); setTimeout(function () { if (!L.rec && !locked()) startRec(true); }, 600); }
        else setState('idle', '');
      }
      gate();
    };
    try {
      new MutationObserver(apply).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    apply();
  }

  function refreshRows() {
    return readAll().then(function (l) {
      state.rows = l;
      state.groups = groupNames(l);
      return l;
    }).catch(function () { return state.rows || []; });
  }

  /* =====================================================================
     الدور: يسمع → يفهم → (من البيانات) → يقول
     ===================================================================== */
  var STOP_WORDS = ['خلاص', 'بس كده', 'كفايه', 'كفاية', 'قفل', 'اسكت', 'انهي', 'انهاء'];
  function isStop(text) {
    var t = norm(text);
    return STOP_WORDS.some(function (w) { return t === norm(w) || t.indexOf(norm(w)) === 0; });
  }
  function isQuestion(t) {
    return /(كام|قد ايه|امتي|امتى|ميعاد|بتبدا|بيبدا|درجات|درجه|مين|ليه|هل|ايه|فين|اخر|آخر|عدد|محتاج|متاخر|مدفعوش|مجموعات|مين غاب|غيابه|قصر|سلمش|متوسط|اضعف|رقم ولي|تليفون ولي|نمره ولي|دفعش)/.test(t);
  }
  function topicOf(t) {
    if (/درج|امتحان|جاب|رصد/.test(t)) return 'grades';
    if (/واجب/.test(t)) return 'hw';
    if (/دفع|مصاريف|مدفوع/.test(t)) return 'pay';
    if (/حضر|حضور|غاب|غياب/.test(t)) return 'att';
    return 'info';
  }
  function extractName(text) {
    var raw = lat(text);
    var stop = ['حضر', 'حضور', 'غاب', 'غياب', 'سجل', 'دفع', 'دفعت', 'مصاريف', 'سدد', 'سداد',
      'الطالب', 'طالب', 'الطالبه', 'مجموعه', 'رقم', 'كود', 'النهارده', 'اليوم', 'في', 'من', 'عن',
      'بيانات', 'بياناته', 'معلومات', 'معلوماته', 'تفاصيل', 'ملفه', 'هات', 'لي', 'قولي', 'عايز',
      'اعرف', 'اقرا', 'بصوت', 'عالي', 'ده', 'دي', 'هو', 'هي', 'بتاع', 'بتاعت', 'اسمه', 'الاسم',
      'كام', 'مره', 'مرة', 'قد', 'ايه', 'ليه', 'هل', 'امتي', 'امتى', 'اخر', 'آخر', 'درجات', 'درجه',
      'امتحان', 'واجب', 'شهر', 'شهور', 'مين', 'عدد', 'واحد', 'حاجات', 'حاجه'];
    var g = groupFrom(norm(raw), list());
    var gWords = g ? norm(g).split(' ') : [];
    var out = [];
    String(raw).split(/\s+/).forEach(function (w) {
      var n = norm(w);
      if (!n || /^[0-9]+$/.test(n)) return;
      if (gWords.indexOf(n) >= 0) return;
      if (stop.indexOf(n) >= 0) return;
      out.push(w);
    });
    return out.join(' ').trim();
  }
  /* الذاكرة داخل الجلسة: آخر طالب اتكلمنا عنه، وآخر مجموعة */
  var mem = { student: null, group: '', kind: '' };
  function remember(s) {
    if (s && s.name) { mem.student = s; if (s.group) mem.group = s.group; }
  }
  function resolveStudent(text) {
    var t = norm(wordsToDigits(text));
    var code = explicitCode(t);
    var group = groupFrom(t, list());
    if (group) mem.group = group;
    var grade = gradeFrom(t);
    var name = extractName(text);
    var hits = code ? findStudent(list(), code, group, grade) : (name ? findByName(list(), name) : []);
    if (grade && hits.length) hits = hits.filter(function (s) { return String(s.grade || '').trim() === grade; });
    if (!hits.length && !code && !name && /الباقي|الباقيين|هو|باقي/.test(t) && mem.student) hits = [mem.student];
    return { hits: hits, code: code, group: group || mem.group, name: name };
  }

  /* الصفوف بأسمائها — من غير ما نعتمد على أي حاجة برة المكان ده */
  var GN = { '1': 'الصف الأول الثانوي', '2': 'الصف الثاني الثانوي', '3': 'الصف الثالث الثانوي' };
  /* سطر طالب واحد: الكود — الاسم — الصف — المجموعة */
  function studentLine(s) {
    var bits = [];
    if (s && s.code) bits.push('الكود ' + String(s.code));
    bits.push((s && s.name) ? String(s.name) : 'بدون اسم');
    bits.push((s && GN[s.grade]) ? GN[s.grade] : 'من غير صف');
    bits.push((s && s.group) ? ('مجموعة ' + s.group) : 'بدون مجموعة');
    return bits.join(' — ');
  }
  /* أكتر من طالب بنفس الكود: بنسميهم كلهم ونسأل عن المجموعة */
  function manyLine(hits) {
    var lines = [];
    for (var i = 0; i < hits.length && i < 6; i++) lines.push(studentLine(hits[i]));
    return 'فيه أكتر من طالب بالكود ده: ' + lines.join('، ') + '. تحب أنهي واحد؟ قول اسم المجموعة.';
  }

  function showAnswer(a) {
    state.cmd = null;
    state.pending = false;
    state.answer = answerCard(a);
    render();
    if (a.text) speak(a.speech || a.text);
  }

  /* جملة فيها أكتر من طلب: «حضر كريم وضيف مصاريفه» */
  var VERBS = ['حضر', 'سجل حضور', 'غاب', 'دفع', 'ضيف', 'جاب', 'رصد'];
  function splitIntents(text) {
    var raw = String(text || '').trim();
    /* نقسم قبل الفعل بس، عشان «واجب» و«ولي أمر» مايتقسموش */
    var parts = raw.split(/\s+(?:ثم\s+)?(?=و?(?:حضر|غاب|دفع|ضيف|أضيف|اضيف|سجل|جاب|رصد|امتحان)(?=\s|$))/);
    parts = parts.map(function (p) { return String(p || '').replace(/^\s*و(?=[\u0621-\u064A])/, '').trim(); }).filter(Boolean);
    if (parts.length < 2) return [raw];
    var acts = parts.filter(function (p) { return VERBS.some(function (v) { return norm(p).indexOf(norm(v)) >= 0; }); });
    return acts.length >= 2 ? parts : [raw];
  }

  function handle(text) {
    var t = String(text || '').trim();
    if (!t) { resumeSoon(); return; }
    var parts = splitIntents(t);
    state.queue = parts.slice(1);
    runOne(parts[0]);
  }

  function runOne(t) {
    turn.text = t;
    turn.nums = [];
    lastText = t;
    var my = ++turn.id;
    refreshRows().then(function () {
      if (my !== turn.id) return;
      try { handleInner(t); } catch (e) {
        state.err = 'حصلت مشكلة وأنا بفهم الأمر' + ((e && e.message) ? ' (' + e.message + ')' : '') + '. جرب تاني.';
        render();
      }
      if (!awaiting() && state.queue && state.queue.length) {
        var next = state.queue.shift();
        setTimeout(function () { runOne(next); }, 350);
        return;
      }
      if (!awaiting()) resumeSoon();
    });
  }
  /* أي أمر بيكتب بيانات لازم يستنى «تمام» — والطابور بيقف وراه */
  function awaiting() {
    var k = state.cmd && state.cmd.kind;
    return !!(state.pending || k === 'att' || k === 'pay' || k === 'add' || k === 'grades');
  }
  function resumeQueue() {
    if (state.queue && state.queue.length) {
      var next = state.queue.shift();
      setTimeout(function () { runOne(next); }, 400);
    } else {
      resumeSoon();
    }
  }

  function handleInner(text) {
    state.err = '';
    state.answer = null;
    var t = norm(wordsToDigits(text));

    if (state.cmd && awaiting()) {
      if (isYes(text)) { var pend = state.cmd; state.pending = false; apply(pend); return; }
      if (isNo(text)) {
        state.cmd = null; state.pending = false;
        state.applyMsg = msg('اتلغى — مفيش أي حاجة اتسجلت.', true);
        render(); resumeQueue(); return;
      }
    }

    if (/^(?:تراجع|التراجع|ارجع|رجع)/.test(t)) { undoMark(); return; }

    /* رسالة واتساب: بتتفتح والنص جاهز — الإرسال من إيده هو */
    if (runMsgCmd(text)) return;

    /* أسئلة «إزاي أعمل كذا» — الشرح هنا مش على الشاشات */
    var hp = helpAnswer(text);
    if (hp) { showAnswer(hp); return; }

    var who = resolveStudent(text);
    if (who.hits.length === 1) remember(who.hits[0]);

    /* اسم لوحده («ومريم؟») = بيانات الطالب */
    var cmd0 = parseCommand(text, { groups: state.groups || [] });
    if (!cmd0.kind && !isQuestion(t) && who.hits.length === 1 && t.split(' ').length <= 4 && !/ضيف|اضيف|اضف|سجل/.test(t)) {
      showAnswer({ text: readTextOf(who.hits[0]), student: who.hits[0] });
      return;
    }

    /* ١) أي سؤال: الإجابة من بيانات الجهاز بس */
    if (isQuestion(t)) {
      var ans = answerLocal(text);
      if (ans) { showAnswer(ans); return; }
      if (who.hits.length === 1) {
        var s = who.hits[0];
        remember(s);
        var what = topicOf(t);
        var sa = what === 'info' ? null : studentAnswer(s, what);
        if (sa) { sa.student = s; showAnswer(sa); return; }
        showAnswer({ text: readTextOf(s), student: s });
        return;
      }
      if (who.hits.length > 1) { askWhich(who.hits, { kind: 'read', code: who.code, group: who.group, name: who.name }); return; }
      /* مش عارفين نجاوب من البيانات — الموديل بس يصنّف، ومفيش إجابة من عنده */
      if (!state.info || state.info.ai) { askAI(text); return; }
      showAnswer({ text: HONEST });
      return;
    }

    /* ٢) أوامر على المنصة */
    var cmd = parseCommand(text, { groups: state.groups || [] });
    /* جهاز مساعد: الأوامر اللي بتغيّر بيانات الطلبة لصاحب المنصة بس */
    if (ownerOnlyKind(cmd.kind) && !ownerDevice()) {
      state.cmd = null; state.pending = false;
      showAnswer({ text: 'الإضافة وتسجيل الدرجات وتعديل بيانات الطلبة دي شغل صاحب المنصة. أقدر أجاوبك على أي سؤال في بيانات المنصة.' });
      return;
    }
    if (cmd.kind === 'read') cmd.speak = /اقرا|بصوت|قولي/.test(t);

    if ((cmd.kind === 'read' || cmd.kind === 'lookup') && !cmd.name && !cmd.code) cmd.name = who.name;
    if (cmd.kind === 'read' || cmd.kind === 'lookup') {
      var hitsR = cmd.code ? findStudent(list(), cmd.code, cmd.group) : (cmd.name ? findByName(list(), cmd.name) : []);
      if (!hitsR.length) {
        state.cmd = null; state.pending = false;
        state.answer = card([note(emit(cmd.name
          ? ('مفيش طالب بالاسم «' + cmd.name + '» عندك — عايز أدور بالكود؟')
          : ('مفيش طالب بالكود ' + (cmd.code || '—') + (cmd.group ? (' في ' + cmd.group) : '') + ' — عايز أدور بالاسم؟')), P)]);
        render();
        return;
      }
    }
    if (cmd.kind === 'att' || cmd.kind === 'pay') {
      if (!cmd.name && !cmd.code) { cmd.name = who.name; cmd.code = who.code; }
      var hits = cmd.code ? findStudent(list(), cmd.code, cmd.group) : (cmd.name ? findByName(list(), cmd.name) : []);
      if (hits.length > 1 && !cmd.group) { askWhich(hits, cmd); return; }
      if (hits.length === 1) { cmd.student = hits[0]; remember(hits[0]); }
      if (!cmd.student && !cmd.group) {
        state.err = 'تقصد مين؟ قول اسم الطالب أو الكود، أو اسم المجموعة.';
        render(); return;
      }
    }
    if (cmd.kind && !cmd.code && !cmd.name) {
      state.cmd = null; state.pending = false;
      state.err = cmd.kind === 'add' ? 'اسم الطالب إيه؟'
        : cmd.kind === 'grades' ? 'درجات مين؟ قول الاسم أو الكود.'
        : 'مين الطالب؟ قول الاسم أو الكود.';
      render(); return;
    }
    if (!cmd.kind) {
      if (!state.info || state.info.ai) { askAI(text); return; }
      state.cmd = null;
      state.err = 'الجهاز ده مش مفعّل عليه المساعد الذكي. فعّله من شاشة «الأجهزة»، أو قول الأمر بالكود: «رقم ١١ في مجموعة أ جاب ١٨ في الواجب».';
      render(); return;
    }
    state.cmd = cmd;
    state.applyMsg = null;
    state.pending = (cmd.kind === 'add' || cmd.kind === 'grades');
    render();
    if (cmd.kind === 'lookup') speak('تمام');
    if (cmd.kind === 'read') { var tx = readText(cmd); if (tx) speak(tx); }
  }

  function askAI(text) {
    state.cmd = null;
    state.err = '';
    state.busy = true;
    L.hold++;
    var settled = false;
    function done() {
      if (settled) return false;
      settled = true;
      state.busy = false;
      L.hold--;
      return true;
    }
    render();
    authed({ action: 'aiPlan', text: text, hint: { groups: state.groups || [] } }).then(function (r) {
      if (!done()) return;
      if (!r) { state.err = 'مش قادر أكلم السيرفر. جرب تاني.'; render(); resumeSoon(); return; }
      if (!r.ok) {
        var why = {
          quota: 'خلصت حصة النهاردة من المساعد الذكي عند جوجل، وبترجع بكرة. ده مش غلط في كلامك.',
          daily_limit: 'وصلت لحد المساعد النهاردة. بكرة يرجع.',
          busy: 'جوجل مشغولة دلوقتي. جرب تاني بعد شوية.',
          google_error: 'جوجل مشغولة دلوقتي. جرب تاني بعد شوية.',
          google_unreachable: 'مش قادر أوصل لجوجل من السيرفر. جرب تاني بعد شوية.',
          model_missing: 'موديل الفهم مش متاح دلوقتي. جرب تاني.',
          model_failed: 'الموديل وقف وهو بيجاوب. جرب تاني.',
          bad_plan: 'الموديل رد بشكل مش مفهوم. جرب تصيغ الأمر بطريقة تانية.',
          no_key: 'مفتاح المساعد مش متسجل. اتحفظ من شاشة المساعد.',
          key_rejected: 'جوجل رفضت المفتاح. اعمله مفتاح جديد.',
          no_ai_access: 'الجهاز ده مش مفعّل عليه المساعد الذكي. فعّله من شاشة «الأجهزة».',
          unauthorized: 'الجهاز مش مربوط صح. ادخل من شاشة المزامنة.',
          no_perm: 'السيرفر مش متصرّح له يكلم جوجل. محتاج إذن جديد.',
          empty: 'مسمعتش كلام.'
        };
        state.err = why[r.error] || ('المساعد مقدرش ينفّذ الأمر (' + r.error + ').');
        render(); resumeSoon(); return;
      }
      if (!r.action || r.action.action === 'none') {
        state.err = 'مش فاهم الأمر ده. جرب: «كام طالب في مجموعة أ»، «مين مدفعش»، «بيانات كريم»، «رقم ١١ جاب ١٨ في الواجب».';
        render(); resumeSoon(); return;
      }
      var a = scrubPlan(r.action, text);
      if (a.ask && (!a.action || a.action === 'none')) {
        state.answer = card([note('محتاج أعرف حاجة صغيرة: ' + String(a.ask).slice(0, 120), P)]);
        render(); resumeSoon(); return;
      }
      if (a.action === 'answer') {
        /* الموديل مقالش أي معلومة — بنجاوب من البيانات نفسها أو نقول مش عندنا */
        var loc = answerLocal(text) || (function () {
          var w = resolveStudent(text);
          /* الكود موجود في المنصة بس التصفية بالصف ضيّقت النتيجة: بنجيب كل اللي بالكود */
          if (!w.hits.length && w.code) {
            var cc = String(w.code).replace(/^0+/, '');
            var gSaid = gradeFrom(norm(wordsToDigits(text)));
            w.hits = list().filter(function (s) {
              if (String(s.code || '').replace(/^0+/, '') !== cc) return false;
              if (gSaid && String(s.grade || '').trim() !== gSaid) return false;
              return true;
            });
          }
          if (w.hits.length === 1) {
            var sa = studentAnswer(w.hits[0], topicOf(norm(wordsToDigits(text))));
            if (sa) return sa;
            /* طالب واحد اتحدد: بنقوله مين هو بدل «مش عندي المعلومة» */
            return { text: studentLine(w.hits[0]), student: w.hits[0] };
          }
          if (w.hits.length > 1) return { text: manyLine(w.hits) };
          return null;
        })();
        if (loc) { showAnswer(loc); resumeSoon(); return; }
        showAnswer({ text: HONEST });
        resumeSoon(); return;
      }
      /* جهاز المساعد: يسأل ويقرأ بس. الإضافة/تعديل الدرجات/تعديل أو حذف طالب = صاحب المنصة */
      if (ownerOnlyKind(a.action) && !ownerDevice()) {
        showAnswer({ text: 'الإضافة وتسجيل الدرجات وتعديل بيانات الطلبة دي شغل صاحب المنصة. أقدر أجاوبك على أي سؤال في بيانات المنصة.' });
        resumeSoon(); return;
      }
      var aiCmd = {
        kind: a.action, code: String(a.code || '').replace(/[^0-9]/g, ''), name: String(a.name || ''),
        phone: String(a.phone || '').replace(/[^0-9]/g, ''), parent: String(a.parent || '').replace(/[^0-9]/g, ''),
        group: String(a.group || ''), grade: String(a.grade || ''), hw: String(a.hw || ''), exam: String(a.exam || ''),
        present: a.present !== false, raw: text.trim(), ai: true
      };
      /* خطة مش مفهومة ماينفعش تعرض كارت فيه «تمام» — بنقف هنا */
      if (!({ add: 1, grades: 1, read: 1, lookup: 1, att: 1, pay: 1 })[aiCmd.kind]) {
        state.err = 'مش فاهم الأمر ده — مقدرتش أحدد المطلوب. جرب تقوله بطريقة تانية.';
        render(); resumeSoon(); return;
      }
      if (aiCmd.kind === 'att' || aiCmd.kind === 'pay') {
        var hits1 = aiCmd.code ? findStudent(list(), aiCmd.code, aiCmd.group)
                               : (aiCmd.name ? findByName(list(), aiCmd.name) : []);
        if (hits1.length > 1 && !aiCmd.group) { askWhich(hits1, aiCmd); resumeSoon(); return; }
        if (hits1.length === 1) aiCmd.student = hits1[0];
        if (!aiCmd.student && !aiCmd.group) {
          state.err = aiCmd.kind === 'att' ? 'فهمت إنك بتسجل حضور — مين الطالب؟' : 'فهمت إنك بتسجل دفع — مين الطالب؟';
          render(); resumeSoon(); return;
        }
      }
      if ((aiCmd.kind === 'add' || aiCmd.kind === 'grades' || aiCmd.kind === 'lookup' || aiCmd.kind === 'read') && !aiCmd.code && !aiCmd.name) {
        state.err = 'فهمت إنك بتتكلم عن طالب، بس مفيش كود ولا اسم واضح في كلامك.';
        render(); resumeSoon(); return;
      }
      state.cmd = aiCmd;
      state.pending = (aiCmd.kind === 'add' || aiCmd.kind === 'grades');
      state.applyMsg = null;
      render();
      if (aiCmd.kind === 'read') { var tx2 = readText(aiCmd); if (tx2) speak(tx2); }
      resumeSoon();
    }).catch(function () {
      state.busy = false;
      L.hold--;
      state.err = 'مقدرتش أفهم الأمر (مشكلة في الاتصال).';
      render(); resumeSoon();
    }).catch(function () {
      if (!done()) return;
      state.err = 'السيرفر أخد وقت ومردّش. جرب تاني بعد شوية — أو قول الأمر بالكود: «رقم ١١ جاب ١٨ في الواجب».';
      render(); resumeSoon();
    });
  }

  function resumeSoon() {
    if (!L.want || L.hold > 0 || locked()) return;
    setTimeout(function () {
      if (!L.want || L.hold > 0 || L.rec || locked()) return;
      if (document.visibilityState !== 'visible') return;
      (function waitSpeak(n) {
        if (speaking() && n > 0) { setTimeout(function () { waitSpeak(n - 1); }, 300); return; }
        if (!L.rec && L.want && !locked()) startRec(L.wakeMode);
      })(30);
    }, 250);
  }

  /* سقف زمني: لو السيرفر ما ردّش، الشاشة ماتفضلش واقفة على «بفهم الأمر» */
  function withTimeout(p, ms, tag) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error(tag || 'timeout'));
      }, ms);
      p.then(function (v) { if (done) return; done = true; clearTimeout(t); resolve(v); },
             function (e) { if (done) return; done = true; clearTimeout(t); reject(e); });
    });
  }
  function authed(body) {
    var c = null;
    try { c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (e) {}
    if (!c || !c.url || !c.deviceId || !c.key) return Promise.reject(new Error('not-paired'));
    body.device = c.deviceId;
    body.key = c.key;
    var job = fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { return r.json(); });
    return withTimeout(job, body.action === 'aiPlan' ? 45000 : 25000, 'timeout');
  }

  /* =====================================================================
     لوحة المساعد
     ===================================================================== */
  function head() {
    return el('div', { style: 'display:flex;align-items:center;gap:8px' }, [
      el('button', { style: BTN + ';flex:none', text: '✕', onclick: close }),
      el('h2', { style: H + ';flex:1', text: 'المساعد' }),
      el('span', { style: SM + ';flex:none;font-size:11px;direction:ltr', dir: 'ltr', text: state.build || '…' })
    ]);
  }

  function open() {
    if (locked()) return;
    if (root) { render(); return; }
    root = el('div', { style: CSS, dir: 'rtl', id: 'omda-voice-screen' });
    document.body.appendChild(root);
    state.step = 'idle';
    render();
    refreshRows().then(function () { if (root) render(); });
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { state.build = String((j && j.build) || ''); if (root) render(); })
      .catch(function () {});
    if (window.OmdaSync && window.OmdaSync.cfg && window.OmdaSync.cfg()) {
      (function loadStatus(tries) {
        authed({ action: 'aiStatus' }).then(function (st) {
          if (st && st.ok) { state.info = st; if (root) render(); return; }
          if (tries > 1) setTimeout(function () { loadStatus(tries - 1); }, 1200);
        }).catch(function () { if (tries > 1) setTimeout(function () { loadStatus(tries - 1); }, 1500); });
      })(3);
    }
  }
  function close() {
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null;
  }

  function render() {
    if (!root) return;
    root.innerHTML = '';
    root.appendChild(head());
    var body = [];
    var inp0 = el('input', {
      style: INP,
      placeholder: 'كام واحد في مجموعة ب؟ مين متأخر في الفلوس؟ هاتلي طالب 30',
      value: lastText
    });
    body.push(inp0);
    body.push(el('button', {
      style: BTN, text: 'اسأل',
      onclick: function () { var v = inp0.value.trim(); if (v) { lastText = v; handle(v); } }
    }));
    inp0.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { var v2 = inp0.value.trim(); if (v2) { lastText = v2; handle(v2); } }
    });

    if (state.cmd) body.push(cmdCard(state.cmd));
    if (state.answer) body.push(state.answer);
    if (state.busy) body.push(note('بفهم الأمر… يتيمه لحظة.', SM));
    if (state.err) body.push(msg(state.err, false));
    if (state.applyMsg) body.push(state.applyMsg);
    root.appendChild(card(body));
  }

  function settingsCard() {
    var v = pickVoice();
    var body = [
      note('صوت الرد', P),
      note(v ? ('بيتكلم بصوت: ' + v.name + ' (' + v.lang + ')')
             : (voiceReady ? 'الموبايل ده مفيهوش صوت عربي. نزّل صوت عربي من إعدادات الموبايل ← الكلام / Text-to-speech ← عربي.'
                           : 'بجيب أصوات الموبايل…'), SM),
      el('button', {
        style: BTN, text: 'اسمع تجربة',
        onclick: function () {
          if (!hasArabic()) { state.err = 'مفيش صوت عربي على الموبايل — نزّله من إعدادات الكلام.'; render(); return; }
          speak('تمام');
        }
      }),
      note('السماع', P),
      note(L.want ? 'بيبدأ لوحده مع المنصة ويفضل شغال وانت بتتنقل بين شاشاتها.' : 'مقفول دلوقتي.', SM),
      note('كروم على أندرويد بيوقف السماع لو الشاشة قفلت أو المنصة راحت للخلفية — ده قيد المتصفح، والمؤشر بيقول لما يحصل.', SM),
      el('button', {
        style: L.want ? BTN + ';border-color:#fca5a5;color:#fca5a5' : BTN2,
        text: L.want ? 'اقفل السماع' : 'شغّل السماع',
        onclick: function () {
          if (L.want) { L.want = false; stopRec(); setState('idle', ''); setPrefs({ auto: false }); }
          else { L.want = true; setPrefs({ auto: true }); setState('starting', ''); startRec(true); }
          render();
        }
      }),
      el('div', { style: 'display:flex;align-items:center;gap:8px;justify-content:space-between' }, [
        el('span', { style: 'font-size:14px', text: 'مدة السكتة قبل ما ينهي كلامك' }),
        el('span', { style: SM + ';direction:ltr', dir: 'ltr', text: (pauseMs() / 1000).toFixed(1) + ' ثانية' })
      ]),
      el('input', {
        type: 'range', min: '800', max: '3000', step: '200', value: String(pauseMs()),
        style: 'width:100%', 'aria-label': 'مدة السكتة',
        oninput: function (ev) { setPrefs({ pauseMs: Number(ev.target.value) || DEF_PAUSE }); }
      })
    ];
    getPhrases().forEach(function (ph, idx) {
      body.push(el('div', { style: 'display:flex;align-items:center;gap:8px;justify-content:space-between' }, [
        el('span', { style: 'font-weight:700;font-size:15px', text: '«' + ph.label + '»' }),
        el('button', {
          style: BTN + ';min-height:40px;padding:0 12px;font-size:13px' + (ph.on ? '' : ';border-color:#64748b;color:#94a3b8'),
          text: ph.on ? 'مفعّلة' : 'مقفولة',
          onclick: function () { var arr = getPhrases(); arr[idx].on = !arr[idx].on; setPhrases(arr); render(); }
        })
      ]));
    });
    var addInp = el('input', { style: INP, placeholder: 'كلمة تنبيه جديدة (مثال: يا كبير)', maxlength: '30', 'aria-label': 'كلمة تنبيه جديدة' });
    body.push(addInp);
    body.push(el('button', {
      style: BTN, text: 'ضيف الكلمة',
      onclick: function () {
        var val = addInp.value.trim();
        if (val.length < 3) { state.err = 'الكلمة قصيرة. خليها ٣ حروف على الأقل.'; render(); return; }
        var arr = getPhrases();
        arr.push({ label: val, on: true, forms: [val] });
        setPhrases(arr);
        render();
      }
    }));
    body.push(note('الكلام بيتحول لنص عند جوجل (زي أي مايك في كروم). لو النت قطع، استخدم الكتابة.', SM));
    return card(body);
  }

  /* =====================================================================
     زر عائم + بدء تلقائي
     ===================================================================== */
  function fab() {
    return; /* زر المايك اتشال — المساعد بقى من زر ✨ بس */
    if (document.getElementById('omda-voice-fab')) return;
    var b = el('button', {
      id: 'omda-voice-fab', title: 'المساعد',
      style: 'position:fixed;left:110px;bottom:58px;z-index:2147482000;width:44px;height:44px;' +
        'border-radius:50%;border:1px solid #2dd4bf;background:rgba(6,26,29,.92);color:#5eead4;font-size:18px;cursor:pointer',
      text: '🎤', onclick: function () { open(); }
    });
    document.body.appendChild(b);
    if (window.OmdaGate) window.OmdaGate.add(b);
    paint();
  }

  function boot() {
    fab();
    paint();
    refreshRows();
    watchLock();
    /* السماع التلقائي وكلمة التنبيه اتشالوا: مفيش مايك بيشتغل لوحده */

    document.addEventListener('click', function () { setTimeout(gate, 80); }, true);
  }

  window.OmdaVoice = {
    open: open, close: close,
    ask: function (t) { open(); handle(String(t || '')); },
    answer: answerLocal, nameOf: extractName,
    _setRows: function (r) { state.rows = r || []; state.groups = groupNames(state.rows); },
    say: handle, findWake: findWake, getWake: getWake,
    getPhrases: getPhrases, setPhrases: setPhrases,
    parse: parseCommand, blockFor: blockFor,
    isWake: function () { return L.state === 'listening' && L.wakeMode; },
    _test: {
      emit: emit, scrubPlan: scrubPlan, allowN: allowN, turn: turn,
      resetTurn: function (t) { turn.text = t || ''; turn.nums = []; },
      answerLocal: answerLocal, studentAnswer: studentAnswer, readText: readText,
      popcount: popcount, toObj: toObj, findStudent: findStudent, findByName: findByName,
      setRows: function (r) { state.rows = r || []; state.groups = groupNames(state.rows); },
      state: function () { return state; },
      L: L, startRec: startRec, stopRec: stopRec, commitTurn: commitTurn,
      setPause: function (ms) { setPrefs({ pauseMs: ms }); },
      locked: locked, stateLine: stateLine, setWant: function (v) { L.want = !!v; },
      handleInner: handleInner, prefs: prefs, parseMsg: parseMsgCmd, runMsg: runMsgCmd, listNow: list
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
