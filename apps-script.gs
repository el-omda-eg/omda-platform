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
  sheet_(T_DEV, ['deviceId', 'label', 'verifier', 'createdAt', 'revokedAt']);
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
  return { deviceId: String(d.v[0]), label: String(d.v[1] || ''), isAdmin: d.row === 0 };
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
  return { ok: true, schema: SCHEMA, hasVault: devices_().length > 0, rev: Number(metaGet_('rev', 0)), store: sheetUrl() };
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
    out.push({ id: String(r[i][0]), label: String(r[i][1] || ''), created: String(r[i][3] || ''), revoked: String(r[i][4] || '') !== '', me: String(r[i][0]) === me.deviceId });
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
