/**
 * منصة العمدة — بوابة المزامنة
 * ------------------------------------------------------------
 * الكود ده بيتحط في مشروع Apps Script مستقل (script.google.com) وبينشر كـ Web App.
 * الشيت بتاعه بيعمله بنفسه أول مرة — مش محتاج تعمل شيت ولا تفتح تطبيق Sheets.
 * بيبني كل التابات اللي محتاجها بنفسه أول مرة — مش محتاج تعمل تاب بيدك.
 *
 * قواعد الأمان:
 *  - مفيش أي مفتاح مكتوب هنا ولا في الشيت.
 *  - كل جهاز بيعمل مفتاحه بنفسه على الجهاز، والشيت بيخزن بصمة (SHA-256) بس.
 *  - إلغاء جهاز = تعليم صفه إنه ملغي، وباقي الأجهزة بتكمل عادي.
 */

var T_DEV = '_omda_devices';
var T_INV = '_omda_invites';
var T_STU = '_omda_students';
var T_META = '_omda_meta';
var SCHEMA = 1;
/* رقم نسخة البوابة: الصفحة بتقارنه عشان تعرف إن السيرفر عنده المساعد الذكي */
var GW_VER = 'ai-2';

function doPost(e) {
  var res;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    res = handle_(req);
  } catch (err) {
    res = { ok: false, error: 'bad_request' };
  }
  return ContentService.createTextOutput(JSON.stringify(res))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, schema: SCHEMA, note: 'omda-gateway' }))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ helpers */

/* الشيت بيتعمل من السكربت نفسه أول مرة، وبنحفظ رقمه في خصائص السكربت.
   يعني مش محتاج تعمل شيت بيدك ولا تحتاج تطبيق Sheets على الموبايل. */
function book_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (!id) {
    var ss = SpreadsheetApp.create('خزنة منصة العمدة');
    props.setProperty('SHEET_ID', ss.getId());
    return ss;
  }
  return SpreadsheetApp.openById(id);
}

function sheetUrl() {
  try { return book_().getUrl(); } catch (e) { return ''; }
}

function sheet_(name, header) {
  var b = book_();
  var s = b.getSheetByName(name);
  if (!s) {
    s = b.insertSheet(name);
    if (header && header.length) s.appendRow(header);
    s.setFrozenRows(1);
  } else if (header && s.getLastRow() === 0) {
    s.appendRow(header);
  }
  return s;
}

function setup_() {
  sheet_(T_DEV, ['deviceId', 'label', 'verifier', 'createdAt', 'revokedAt', 'ai']);
  sheet_(T_INV, ['codeHash', 'createdAt', 'usedAt']);
  sheet_(T_STU, ['sid', 'json', 't', 'rev', 'deviceId', 'deletedAt']);
  sheet_(T_META, ['key', 'value']);
}

function rows_(name) {
  var s = sheet_(name);
  var last = s.getLastRow();
  if (last < 2) return [];
  return s.getRange(2, 1, last - 1, s.getLastColumn()).getValues();
}

function metaGet_(k, def) {
  var r = rows_(T_META);
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === k) return r[i][1];
  return def;
}

function metaSet_(k, v) {
  var s = sheet_(T_META);
  var r = rows_(T_META);
  for (var i = 0; i < r.length; i++) {
    if (String(r[i][0]) === k) { s.getRange(i + 2, 2).setValue(v); return; }
  }
  s.appendRow([k, v]);
}

function nextRev_() {
  var v = Number(metaGet_('rev', 0)) + 1;
  metaSet_('rev', v);
  return v;
}

function sha_(s) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < d.length; i++) {
    var b = (d[i] < 0 ? d[i] + 256 : d[i]).toString(16);
    out += (b.length === 1 ? '0' : '') + b;
  }
  return out;
}

function rand_(n) {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var out = '';
  for (var i = 0; i < n; i++) out += abc.charAt(Math.floor(Math.random() * abc.length));
  return out;
}

function devices_() { return rows_(T_DEV); }

function findDevice_(id) {
  var r = devices_();
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(id)) return { row: i, v: r[i] };
  return null;
}

function auth_(req) {
  if (!req.device || !req.key) return null;
  var d = findDevice_(req.device);
  if (!d) return null;
  if (String(d.v[4] || '') !== '') return null;             // ملغي
  if (sha_(req.key) !== String(d.v[2] || '')) return null;  // بصمة مش مطابقة
  return { deviceId: String(d.v[0]), label: String(d.v[1] || ''), isAdmin: d.row === 0, ai: String(d.v[5] || '') === '1' };
}

function students_() {
  var r = rows_(T_STU);
  var map = {};
  for (var i = 0; i < r.length; i++) {
    if (!r[i][0]) continue;
    map[String(r[i][0])] = { row: i + 2, json: String(r[i][1] || ''), t: Number(r[i][2] || 0), rev: Number(r[i][3] || 0), del: String(r[i][5] || '') };
  }
  return map;
}

/* ------------------------------------------------------------------- actions */

function handle_(req) {
  /* المساعد الذكي بيتكلم مع جوجل وممكن ياخد ٣٠ ثانية، فمش بنمسك القفل بتاع
     المزامنة وهو شغال — وإلا باقي الأجهزة كانت هتستنى. */
  var aiAction = String(req.action || '');
  if (aiAction === 'aiStatus') return aiStatus_(req);
  if (aiAction === 'aiKey') return aiSetKey_(req);
  if (aiAction === 'aiRead') return aiRead_(req);
  if (aiAction === 'aiGrant') return aiGrant_(req);
  if (aiAction === 'aiPlan') return aiPlan_(req);

  setup_();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var a = String(req.action || '');
    if (a === 'hello') return hello_();
    if (a === 'enroll') return enroll_(req);
    if (a === 'invite') return invite_(req);
    if (a === 'devices') return devicesAction_(req);
    if (a === 'revoke') return revoke_(req);
    if (a === 'sync') return sync_(req);
    if (a === 'push') return push_(req);
    return { ok: false, error: 'unknown_action' };
  } finally {
    lock.releaseLock();
  }
}

function hello_() {
  return { ok: true, schema: SCHEMA, gw: GW_VER, hasVault: devices_().length > 0, rev: Number(metaGet_('rev', 0)), store: sheetUrl() };
}

function enroll_(req) {
  var label = String(req.label || '').slice(0, 40) || 'جهاز';
  var verifier = String(req.verifier || '');
  if (!/^[0-9a-f]{64}$/.test(verifier)) return { ok: false, error: 'bad_verifier' };
  var devs = devices_();

  if (devs.length === 0) {
    if (!req.bootstrap) return { ok: false, error: 'vault_missing' };
    var id0 = 'dev-' + rand_(10);
    sheet_(T_DEV).appendRow([id0, label, verifier, new Date().toISOString(), '']);
    return { ok: true, deviceId: id0, admin: true };
  }

  var code = String(req.invite || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return { ok: false, error: 'invite_required' };
  var ch = sha_(code);
  var inv = rows_(T_INV);
  var found = -1;
  for (var i = 0; i < inv.length; i++) {
    if (String(inv[i][0]) === ch && String(inv[i][2] || '') === '') { found = i; break; }
  }
  if (found < 0) return { ok: false, error: 'invite_invalid' };
  var made = new Date(String(inv[found][1])).getTime();
  if (isFinite(made) && Date.now() - made > 30 * 60 * 1000) return { ok: false, error: 'invite_expired' };

  var id = 'dev-' + rand_(10);
  sheet_(T_DEV).appendRow([id, label, verifier, new Date().toISOString(), '']);
  sheet_(T_INV).getRange(found + 2, 3).setValue(new Date().toISOString());
  return { ok: true, deviceId: id, admin: false };
}

function invite_(req) {
  var me = auth_(req);
  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };
  var code = rand_(6);
  sheet_(T_INV).appendRow([sha_(code), new Date().toISOString(), '']);
  return { ok: true, code: code, minutes: 30 };
}

function devicesAction_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  if (!me.isAdmin) return { ok: false, error: 'not_admin' };
  var r = devices_();
  var out = [];
  for (var i = 0; i < r.length; i++) {
    out.push({ id: String(r[i][0]), label: String(r[i][1] || ''), created: String(r[i][3] || ''), revoked: String(r[i][4] || '') !== '', me: String(r[i][0]) === me.deviceId, ai: String(r[i][5] || '') === '1' });
  }
  return { ok: true, devices: out };
}

function revoke_(req) {
  var me = auth_(req);
  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };
  var d = findDevice_(req.id);
  if (!d) return { ok: false, error: 'not_found' };
  if (String(d.v[0]) === me.deviceId) return { ok: false, error: 'cannot_revoke_self' };
  sheet_(T_DEV).getRange(d.row + 2, 5).setValue(new Date().toISOString());
  return { ok: true };
}

function sync_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  var since = Number(req.since || 0);
  var local = req.local || [];
  var server = students_();
  var rev = Number(metaGet_('rev', 0));
  var need = [], rejects = [], seen = {};

  for (var i = 0; i < local.length; i++) {
    var L = local[i], sid = String(L.sid || '');
    if (!sid) continue;
    seen[sid] = 1;
    var S = server[sid];
    if (!S) { need.push(sid); continue; }
    if (Number(L.t || 0) > S.t) need.push(sid);
    else if (Number(L.t || 0) < S.t) { /* هنجيبه في pull */ }
    else if (String(L.h || '') !== sha_(S.json)) rejects.push({ sid: sid, t: S.t });
  }

  var want = {};
  (req.want || []).forEach(function (sid) { want[String(sid)] = 1; });

  var pull = [];
  for (var sid2 in server) {
    if (!server.hasOwnProperty(sid2)) continue;
    if (server[sid2].rev > since || want[sid2]) {
      pull.push({ sid: sid2, json: server[sid2].json, t: server[sid2].t, del: server[sid2].del || '' });
    }
  }
  /* العدد اللي بيتعرض = طلبة حقيقيين: من غير المحذوفين ومن غير الصفوف المكررة */
  var seenFp = {}, live = 0;
  for (var k2 in server) {
    if (!server.hasOwnProperty(k2)) continue;
    if (server[k2].del) continue;
    var f2 = fpOf_(server[k2].json) || server[k2].json;
    if (seenFp[f2]) continue;
    seenFp[f2] = 1;
    live++;
  }
  return { ok: true, rev: rev, need: need, rejects: rejects, pull: pull, serverCount: live, serverRows: Object.keys(server).length };
}

/* بصمة الطالب من بياناته، عشان نعرف إن الصفين لنفس الشخص حتى لو المعرف اتغير */
function fpOf_(json) {
  try {
    var a = JSON.parse(json);
    return JSON.stringify([a[1], a[2], a[15], a[9], a[4], a[3], a[14], a[5]]);
  } catch (e) { return ''; }
}

function push_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  var rows = req.rows || [];
  if (rows.length > 400) return { ok: false, error: 'too_many' };
  var server = students_();
  var sh = sheet_(T_STU);
  var applied = 0, rejects = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i], sid = String(r.sid || '');
    if (!sid) continue;
    var t = Number(r.t || 0);
    var S = server[sid];
    if (!S) {
      /* نفس الطالب ممكن يوصل بمعرف جديد (التطبيق بيعمل sid بنفسه).
         لو المحتوى مطابق لصف موجود، بنحدّث صفه بدل ما نضيف صف تاني. */
      var want = fpOf_(String(r.json || ''));
      for (var k in server) {
        if (!server.hasOwnProperty(k)) continue;
        if (want && fpOf_(server[k].json) === want) { S = server[k]; break; }
      }
    }
    if (S && S.t > t) { rejects.push({ sid: sid, t: S.t }); continue; }
    var rev = nextRev_();
    if (S) sh.getRange(S.row, 1, 1, 6).setValues([[sid, String(r.json || ''), t, rev, me.deviceId, String(r.del || '')]]);
    else sh.appendRow([sid, String(r.json || ''), t, rev, me.deviceId, String(r.del || '')]);
    applied++;
  }
  return { ok: true, rev: Number(metaGet_('rev', 0)), applied: applied, rejects: rejects };
}

/* ============================================================================
   المساعد الذكي — قراءة صور الكشوف وتحويلها لجدول
   ----------------------------------------------------------------------------
   المفتاح بيتخزن في خصائص السكربت (Script Properties) على سيرفر محمد،
   ومش بيرجع للصفحة ولا بيتكتب في الكود. الصفحة بتبعت الصورة هنا، وهنا بس
   بنكلم جوجل.
   ========================================================================== */

var AI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
var AI_MAX_PER_DAY = 150;   /* حاجز أمان ضد الاستهلاك الغير متوقع — مش حد المنتج */
var AI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';
/* الترتيب اللي بنجرب بيه لما الموديل الأساسي يبقى مشغول أو حصته خلصت.
   اللي اتجرب ٢٢/١٢ وردّ فعلًا: 3.1-flash-lite و 3.5-flash-lite و flash-lite-latest و 3-flash-preview. */
var AI_CHAIN = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-flash-latest'];
var AI_DEFAULT_MODELS = AI_CHAIN.slice();

function aiProps_() { return PropertiesService.getScriptProperties(); }
function aiKey_() { return String(aiProps_().getProperty('AI_KEY') || ''); }
function aiModel_() { return String(aiProps_().getProperty('AI_MODEL') || AI_DEFAULT_MODEL); }
function aiDay_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd'); }
function aiUsed_() { return Number(aiProps_().getProperty('AI_USED_' + aiDay_()) || 0); }
function aiBump_() { aiProps_().setProperty('AI_USED_' + aiDay_(), String(aiUsed_() + 1)); }

/* قايمة الموديلات من جوجل. بترجع null لو الشبكة/المفتاح مش سامحين. */
function aiListModels_(key) {
  var res;
  try {
    res = UrlFetchApp.fetch(AI_BASE + '/models?pageSize=200', {
      method: 'get',
      headers: { 'x-goog-api-key': key },
      muteHttpExceptions: true
    });
  } catch (e) {
    return { error: 'no_perm' };
  }
  var code = res.getResponseCode();
  if (code !== 200) return { error: code };
  var j = {};
  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { error: code }; }
  return { models: j.models || [] };
}

/* بنختار أسرع موديل فلاش متاح: أعلى رقم إصدار، ومن غير image/tts/live/preview */
function aiPickModel_(models) {
  var best = '', bestV = -1;
  for (var i = 0; i < models.length; i++) {
    var name = String((models[i] && models[i].name) || '').replace(/^models\//, '');
    if (!name) continue;
    var methods = models[i].supportedGenerationMethods || models[i].supportedActions || [];
    if (methods.length && methods.indexOf('generateContent') < 0 && methods.indexOf('interactions.create') < 0) continue;
    if (!/^gemini-[0-9.]+-flash$/.test(name)) continue;
    var v = parseFloat(name.slice(7, name.length - 6));
    if (isFinite(v) && v > bestV) { bestV = v; best = name; }
  }
  if (best) return best;
  for (var k = 0; k < models.length; k++) {
    var n2 = String((models[k] && models[k].name) || '').replace(/^models\//, '');
    if (/flash/.test(n2) && !/image|tts|live|transcribe|omni|nano|preview/.test(n2)) return n2;
  }
  return '';
}

function aiPrompt_(mode) {
  if (mode === 'grades') {
    return [
      'انت بتقرأ صورة كشف درجات مكتوب بخط اليد لمدرس رياضيات مصري.',
      'اكتب النتيجة سطور بس، سطر لكل طالب، ومفيش أي كلام تاني قبل أو بعد، ولا ماركداون ولا ترقيم.',
      'كل سطر بالشكل ده بالظبط: كود | درجة الواجب | درجة امتحان الحصة',
      'قواعد:',
      '- الكود أرقام إنجليزي بس.',
      '- الدرجة تتكتب كده 18/20 (الدرجة اللي كتبها / الدرجة النهائية). لو الدرجة النهائية مش مكتوبة اكتب الرقم لوحده.',
      '- لو الطالب محلش الواجب اكتب - (شرطة). ولو مش ممتحن اكتب لم يمتحن.',
      '- ممنوع تخمن أي رقم. لو مش قادر تقرأ الدرجة سيب الخانة فاضية بين العلامتين.',
      '- لو فوق الجدول مكتوب اسم مجموعة أو صف، اكتبه في أول سطر كده: مجموعة | الاسم',
      '- لو في سطر مش قادر تفهمه، اكتبه كده: ؟ | النص اللي شفته',
      'ممنوع أي شرح أو تعليق.'
    ].join('\n');
  }
  return [
    'انت بتقرأ صورة ورقة بيانات طلبة مكتوبة بخط اليد لمدرس رياضيات مصري.',
    'اكتب النتيجة سطور بس، سطر لكل طالب، ومفيش أي كلام تاني قبل أو بعد، ولا ماركداون ولا ترقيم.',
    'كل سطر بالشكل ده بالظبط وبالترتيب: كود | اسم الطالب | تليفون الطالب | تليفون ولي الأمر | المجموعة | ميعاد المجموعة',
    'قواعد:',
    '- الكود أرقام إنجليزي بس.',
    '- التليفونات أرقام إنجليزي بس، من غير مسافات ولا شرطات.',
    '- الأسماء زي ما هي مكتوبة بالعربي، من غير تصحيح إملائي.',
    '- لو خانة مش موجودة أو مش مقروءة سيبها فاضية بين العلامتين.',
    '- ممنوع تخمن أي حرف أو رقم. لو مش متأكد سيب الخانة فاضية.',
    '- لو فوق الجدول مكتوب اسم الصف، اكتبه في أول سطر كده: صف | اسم الصف',
    '- ولو مكتوب اسم مجموعة، اكتبه في سطر كده: مجموعة | اسم المجموعة',
    '- لو في سطر مش قادر تفهمه، اكتبه كده: ؟ | النص اللي شفته',
    'ممنوع أي شرح أو تعليق.'
  ].join('\n');
}

/* نداء جوجل. بيرجع { ok, text, model } أو { ok:false, error } */
function aiCall_(key, model, mode, data, mime) {
  var body = {
    model: model,
    store: false,
    system_instruction: 'انت مساعد بيدوّن بيانات من صور كشوف. بتكتب سطور بس بالشكل المطلوب، ومبتخمنش أبدًا.',
    input: [
      { type: 'text', text: aiPrompt_(mode) },
      { type: 'image', data: data, mime_type: mime }
    ],
    generation_config: { thinking_level: 'low' }
  };
  var res;
  try {
    res = UrlFetchApp.fetch(AI_BASE + '/interactions', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify(body),
      muteHttpExceptions: true
    });
  } catch (e) {
    var em = String((e && e.message) || e || '');
    if (em.indexOf('script.external_request') >= 0 || em.indexOf('UrlFetchApp') >= 0) {
      return { ok: false, error: 'no_perm' };
    }
    return { ok: false, error: 'google_unreachable' };
  }
  var code = res.getResponseCode();
  var txt = res.getContentText() || '';
  if (code === 404) return { ok: false, error: 'model_missing' };
  if (code === 401 || code === 403) return { ok: false, error: 'key_rejected' };
  if (code === 429) return { ok: false, error: 'quota' };
  if (code < 200 || code >= 300) {
    return { ok: false, error: 'google_error', code: code, detail: txt.slice(0, 300) };
  }
  var j = {};
  try { j = JSON.parse(txt); } catch (e) { return { ok: false, error: 'bad_json' }; }
  if (j.status === 'failed') return { ok: false, error: 'model_failed', detail: String(j.error || '').slice(0, 200) };
  var out = '';
  var steps = j.steps || [];
  for (var i = 0; i < steps.length; i++) {
    var st = steps[i] || {};
    if (String(st.type) === 'thought') continue;
    var c = st.content || [];
    for (var k = 0; k < c.length; k++) {
      var part = c[k] || {};
      var pt = String(part.type || 'text');
      if (pt !== 'text') continue;
      out += String(part.text || '');
    }
  }
  if (!out && j.candidates) {
    for (var c2 = 0; c2 < j.candidates.length; c2++) {
      var parts = (j.candidates[c2].content || {}).parts || [];
      for (var p = 0; p < parts.length; p++) out += String(parts[p].text || '');
    }
  }
  out = String(out).trim();
  if (!out) return { ok: false, error: 'empty' };
  return { ok: true, text: out, model: model };
}

/* مين مسموح له يستخدم الذكاء الاصطناعي: المالك، أو جهاز المالك فعّله له */
function aiAllowed_(me) { return !!(me && (me.isAdmin || me.ai)); }

function aiGrant_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  if (!me.isAdmin) return { ok: false, error: 'not_admin' };
  var d = findDevice_(req.id);
  if (!d) return { ok: false, error: 'not_found' };
  if (String(d.v[0]) === me.deviceId) return { ok: false, error: 'owner_always' };
  var on = req.on === true || req.on === 'true' || req.on === 1;
  sheet_(T_DEV).getRange(d.row + 2, 6).setValue(on ? '1' : '');
  return { ok: true, id: String(d.v[0]), ai: on };
}

/* كلام حر -> أمر على المنصة. بيرجع JSON للصفحة تراجعه وتستأذن. */
function aiPlan_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  if (!aiAllowed_(me)) return { ok: false, error: 'no_ai_access' };
  var key = aiKey_();
  if (!key) return { ok: false, error: 'no_key' };
  var used = aiUsed_();
  if (used >= AI_MAX_PER_DAY) return { ok: false, error: 'daily_limit', limit: AI_MAX_PER_DAY };
  var text = String(req.text || '').slice(0, 500).trim();
  if (!text) return { ok: false, error: 'empty' };
  var out = aiPlanCall_(key, aiModel_(), text, req.hint || {});
  /* الموديل مشغول أو حصته خلصت؟ نجرب اللي بعده قبل ما نقول «مش فاهم» */
  if (out.error === 'quota' || (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500))) {
    out = aiPlanBusy_(key, text, req.hint || {}, out);
  }
  if (out.error === 'model_missing') {
    var list = aiListModels_(key);
    if (!list.error) {
      var pick = aiPickModel_(list.models);
      if (pick) {
        aiProps_().setProperty('AI_MODEL', pick);
        out = aiPlanCall_(key, pick, text, req.hint || {});
      }
    }
  }
  if (!out.ok) return out;
  aiBump_();
  return { ok: true, model: out.model, action: out.action, used: aiUsed_(), limit: AI_MAX_PER_DAY };
}

function aiPlanCall_(key, model, text, hint) {
  var groups = (hint.groups || []).slice(0, 40).join(' | ');
  var prompt = [
    'انت بتحوّل كلام مدرس رياضيات مصري (عامية) لأمر على منصة تسجيل طلبة.',
    'رجّع JSON بس، من غير أي كلام قبله أو بعده، بالشكل ده بالظبط:',
    '{"action":"add|grades|lookup|read|att|pay|answer|none","code":"","name":"","phone":"","parent":"","group":"","grade":"","hw":"","exam":"","present":true,"ask":""}',
    'المعاني:',
    '- add: إضافة طالب جديد. املأ name و code و group و phone و parent لو اتقالوا.',
    '- grades: تسجيل درجات طالب موجود. املأ code و group و hw و exam (كل درجة زي "18/20").',
    '- read: طلب بيانات طالب معيّن. املأ code لو اتقال، أو name لو الطالب اتسمى.',
    '- lookup: سؤال «الكود ده بتاع مين». املأ code.',
    '- att: تسجيل حضور أو غياب. present=true للحضور و false للغياب. املأ name أو code أو group.',
    '- pay: تسجيل دفع مصاريف. املأ name أو code أو group.',
    '- answer: سؤال عن المنصة نفسها (عدد طلبة، متأخرين في المصاريف، محتاجين متابعة). متجاوبش انت، سيبها لنا.',
    '- ask: الكلام ناقص ومحتاج سؤال واحد قصير — حط السؤال في ask.',
    '- none: الكلام مش أمر على المنصة ولا سؤال عنها.',
    'أمثلة:',
    '- «هات لي المعلومات عن الطالب أحمد» / «قولي بيانات أحمد» / «عايز أعرف حاجة عن أحمد» = read + name.',
    '- «أحمد جاب ١٨ في الواجب» = grades + name + hw.',
    '- «الكود ٢٠٥ ده بتاع مين» = lookup + code.',
    '- «ضيف طالب اسمه كريم» = add + name.',
    '- «حضر النهاردة كريم مصطفى» = att + name + present true.',
    '- «غاب كريم» = att + name + present false.',
    '- «كريم دفع المصاريف» = pay + name.',
    '- «كام طالب في مجموعة ب» = answer.',
    '- «مين متأخر في المصاريف» = answer.',
    'لو الطالب اتسمى بالاسم بس: حط الاسم في name وسيب code فاضي — متخمنش كود.',
    'grade: "1" أو "2" أو "3" لو الصف اتقال (الأول/الثاني/الثالث الإعدادي).',
    'المجموعات الموجودة: ' + (groups || '(مفيش)'),
    'قواعد: متخمنش اسم أو رقم مش متقال. لو الكلام مش واضح رجّع none.',
    'كلام المدرس: "' + text + '"'
  ].join('\n');
  var body = {
    model: model,
    store: false,
    system_instruction: 'انت بتحول كلام لمخطط JSON بس. مفيش شرح.',
    input: [{ type: 'text', text: prompt }],
    generation_config: { thinking_level: 'low' }
  };
  var res;
  try {
    res = UrlFetchApp.fetch(AI_BASE + '/interactions', {
      method: 'post', contentType: 'application/json',
      headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body), muteHttpExceptions: true
    });
  } catch (e) { return { ok: false, error: 'google_unreachable' }; }
  var code = res.getResponseCode();
  if (code === 404) return { ok: false, error: 'model_missing' };
  if (code === 401 || code === 403) return { ok: false, error: 'key_rejected' };
  if (code === 429) return { ok: false, error: 'quota' };
  if (code < 200 || code >= 300) return { ok: false, error: 'google_error', code: code };
  var j = {};
  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { ok: false, error: 'bad_json' }; }
  var raw = '';
  var steps = j.steps || [];
  for (var i = 0; i < steps.length; i++) {
    if (String(steps[i] && steps[i].type) !== 'model_output') continue;
    var c = steps[i].content || [];
    for (var k = 0; k < c.length; k++) if (String(c[k] && c[k].type) === 'text') raw += String(c[k].text || '');
  }
  raw = String(raw).replace(/```json/gi, '').replace(/```/g, '').trim();
  var a = null;
  try { a = JSON.parse(raw); } catch (e) {
    var m = /\{[\s\S]*\}/.exec(raw);
    if (m) { try { a = JSON.parse(m[0]); } catch (e2) { a = null; } }
  }
  if (!a || typeof a !== 'object') return { ok: false, error: 'bad_plan' };
  return { ok: true, model: model, action: a };
}

function aiStatus_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  return {
    ok: true,
    hasKey: !!aiKey_(),
    model: aiKey_() ? aiModel_() : '',
    used: aiUsed_(),
    limit: AI_MAX_PER_DAY,
    admin: !!me.isAdmin,
    ai: aiAllowed_(me)
  };
}

function aiSetKey_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  if (!me.isAdmin) return { ok: false, error: 'not_admin' };
  var k = String(req.apiKey || '').replace(/\s+/g, '');
  if (!k) {
    aiProps_().deleteProperty('AI_KEY');
    aiProps_().deleteProperty('AI_MODEL');
    return { ok: true, hasKey: false };
  }
  if (k.length < 20 || k.length > 200 || !/^[A-Za-z0-9_\-]+$/.test(k)) return { ok: false, error: 'bad_key' };
  var list = aiListModels_(k);
  if (list.error) {
    if (list.error === 400 || list.error === 401 || list.error === 403) return { ok: false, error: 'key_rejected' };
    return { ok: false, error: 'google_unreachable', code: list.error };
  }
  var pick = aiPickModel_(list.models) || AI_DEFAULT_MODEL;
  aiProps_().setProperty('AI_KEY', k);
  aiProps_().setProperty('AI_MODEL', pick);
  return { ok: true, hasKey: true, model: pick };
}

/* لو جوجل قالت «مشغول» بنجرب موديل تاني بدل ما نقول للمدرس فشل */
function aiCallBusy_(key, mode, data, mime, first) {
  var list = AI_CHAIN;
  var out = first;
  for (var i = 0; i < list.length; i++) {
    var m = String(list[i] || '');
    if (!m || m === aiModel_()) continue;
    out = aiCall_(key, m, mode, data, mime);
    if (out.ok) { aiProps_().setProperty('AI_MODEL', m); return out; }
    if (out.error === 'model_missing' || out.error === 'quota') continue;
    if (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500)) continue;
    return out;
  }
  return out;
}

/* نفس فكرة aiCallBusy_ بس لكلام حر (aiPlan) */
function aiPlanBusy_(key, text, hint, first) {
  var list = AI_CHAIN;
  var out = first;
  for (var i = 0; i < list.length; i++) {
    var m = String(list[i] || '');
    if (!m || m === aiModel_()) continue;
    out = aiPlanCall_(key, m, text, hint);
    if (out.ok) { aiProps_().setProperty('AI_MODEL', m); return out; }
    if (out.error === 'model_missing' || out.error === 'quota') continue;
    if (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500)) continue;
    return out;
  }
  return out;
}

function aiRead_(req) {
  var me = auth_(req);
  if (!me) return { ok: false, error: 'unauthorized' };
  if (!aiAllowed_(me)) return { ok: false, error: 'no_ai_access' };
  var key = aiKey_();
  if (!key) return { ok: false, error: 'no_key' };
  var used = aiUsed_();
  if (used >= AI_MAX_PER_DAY) return { ok: false, error: 'daily_limit', limit: AI_MAX_PER_DAY };
  var mode = String(req.mode || 'students') === 'grades' ? 'grades' : 'students';
  var data = String(req.image || '');
  if (data.indexOf(',') >= 0 && data.indexOf('base64') >= 0) data = data.slice(data.indexOf(',') + 1);
  if (data.length < 2000) return { ok: false, error: 'image_too_small' };
  if (data.length > 9000000) return { ok: false, error: 'image_too_big' };
  var mime = String(req.mime || 'image/jpeg');
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) mime = 'image/jpeg';

  var out = aiCall_(key, aiModel_(), mode, data, mime);
  if (out.error === 'quota' || (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500))) {
    out = aiCallBusy_(key, mode, data, mime, out);
  }
  if (out.error === 'model_missing') {
    var list = aiListModels_(key);
    if (!list.error) {
      var pick = aiPickModel_(list.models);
      if (pick) {
        aiProps_().setProperty('AI_MODEL', pick);
        out = aiCall_(key, pick, mode, data, mime);
      }
    }
  }
  if (!out.ok) return out;
  aiBump_();
  return { ok: true, model: out.model, text: out.text, used: aiUsed_(), limit: AI_MAX_PER_DAY };
}
