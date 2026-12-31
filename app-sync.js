
/* منصة العمدة — مزامنة الأجهزة
   المفتاح بيتولد على الجهاز ده وبيفضل عليه، والسيرفر بيخزن بصمته بس.
   الشغل كله على بيانات الطلبة المحفوظة على الجهاز: بنقرا، بنقارن، بنرفع اللي ناقص،
   بننزّل اللي اتغير، وبعدها بنعيد تحميل الصفحة عشان التطبيق يشوف الجديد. */
(function () {
  'use strict';

  var CFG_KEY = 'omda-sync.v1';
  var TS_KEY = 'omda-sync-ts.v1';
  var CONF_KEY = 'omda-sync-conflicts.v1';
  var IDS_KEY = 'omda-sync-ids.v1';
  var LAST_KEY = 'omda-sync-last.v1';
  var CHUNK = ['sc-students.v4.0', 'sc-students.v4.1', 'sc-students.v4.2', 'sc-students.v4.3'];
  var MAX_CHUNK = 200000;
  var PLATFORM_URL = 'https://el-omda-eg.github.io/omda-platform/';
  /* سيرفر المنصة: بنحطه جاهز في شاشة الرجوع، عشان الجهاز اللي بياناته اتمسحت
     ميكونش محتاج غير كلمة السر. الحقل بيفضل قابل للتعديل. */
  var DEFAULT_GW = 'https://script.google.com/macros/s/AKfycbxYLysBYHM3tZIDX_IGaI1hAzYr7vxe8A0FLGNb9w9oZjYyr_xvnVbUazvbF5iYSnd3/exec';
  function encUrl(u) { try { return btoa(unescape(encodeURIComponent(String(u || '')))); } catch (e) { return ''; } }
  function decUrl(b) { try { return decodeURIComponent(escape(atob(String(b || '')))); } catch (e) { return ''; } }
  var GATEWAY = "/**\n * منصة العمدة — بوابة المزامنة\n * ------------------------------------------------------------\n * الكود ده بيتحط في مشروع Apps Script مستقل (script.google.com) وبينشر كـ Web App.\n * الشيت بتاعه بيعمله بنفسه أول مرة — مش محتاج تعمل شيت ولا تفتح تطبيق Sheets.\n * بيبني كل التابات اللي محتاجها بنفسه أول مرة — مش محتاج تعمل تاب بيدك.\n *\n * قواعد الأمان:\n *  - مفيش أي مفتاح مكتوب هنا ولا في الشيت.\n *  - كل جهاز بيعمل مفتاحه بنفسه على الجهاز، والشيت بيخزن بصمة (SHA-256) بس.\n *  - إلغاء جهاز = تعليم صفه إنه ملغي، وباقي الأجهزة بتكمل عادي.\n */\n\nvar T_DEV = '_omda_devices';\nvar T_INV = '_omda_invites';\nvar T_STU = '_omda_students';\nvar T_META = '_omda_meta';\nvar SCHEMA = 1;\n/* رقم نسخة البوابة: الصفحة بتقارنه عشان تعرف إن السيرفر عنده المساعد الذكي */\nvar GW_VER = 'ai-10';\n\nfunction doPost(e) {\n  var res;\n  try {\n    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');\n    res = handle_(req);\n  } catch (err) {\n    res = { ok: false, error: 'bad_request' };\n  }\n  return ContentService.createTextOutput(JSON.stringify(res))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\nfunction doGet() {\n  return ContentService.createTextOutput(JSON.stringify({ ok: true, schema: SCHEMA, note: 'omda-gateway' }))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\n/* ------------------------------------------------------------------ helpers */\n\n/* الشيت بيتعمل من السكربت نفسه أول مرة، وبنحفظ رقمه في خصائص السكربت.\n   يعني مش محتاج تعمل شيت بيدك ولا تحتاج تطبيق Sheets على الموبايل. */\nfunction book_() {\n  var props = PropertiesService.getScriptProperties();\n  var id = props.getProperty('SHEET_ID');\n  if (!id) {\n    var ss = SpreadsheetApp.create('خزنة منصة العمدة');\n    props.setProperty('SHEET_ID', ss.getId());\n    return ss;\n  }\n  return SpreadsheetApp.openById(id);\n}\n\nfunction sheetUrl() {\n  try { return book_().getUrl(); } catch (e) { return ''; }\n}\n\nfunction sheet_(name, header) {\n  var b = book_();\n  var s = b.getSheetByName(name);\n  if (!s) {\n    s = b.insertSheet(name);\n    if (header && header.length) s.appendRow(header);\n    s.setFrozenRows(1);\n  } else if (header && s.getLastRow() === 0) {\n    s.appendRow(header);\n  }\n  return s;\n}\n\nfunction setup_() {\n  sheet_(T_DEV, ['deviceId', 'label', 'verifier', 'createdAt', 'revokedAt', 'ai', 'salt', 'pwHash']);\n  healDev_();\n  sheet_(T_INV, ['codeHash', 'createdAt', 'usedAt']);\n  sheet_(T_STU, ['sid', 'json', 't', 'rev', 'deviceId', 'deletedAt']);\n  sheet_(T_META, ['key', 'value']);\n}\n\nfunction rows_(name) {\n  var s = sheet_(name);\n  var last = s.getLastRow();\n  if (last < 2) return [];\n  return s.getRange(2, 1, last - 1, s.getLastColumn()).getValues();\n}\n\nfunction metaGet_(k, def) {\n  var r = rows_(T_META);\n  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === k) return r[i][1];\n  return def;\n}\n\nfunction metaSet_(k, v) {\n  var s = sheet_(T_META);\n  var r = rows_(T_META);\n  for (var i = 0; i < r.length; i++) {\n    if (String(r[i][0]) === k) { s.getRange(i + 2, 2).setValue(v); return; }\n  }\n  s.appendRow([k, v]);\n}\n\nfunction nextRev_() {\n  var v = Number(metaGet_('rev', 0)) + 1;\n  metaSet_('rev', v);\n  return v;\n}\n\nfunction sha_(s) {\n  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);\n  var out = '';\n  for (var i = 0; i < d.length; i++) {\n    var b = (d[i] < 0 ? d[i] + 256 : d[i]).toString(16);\n    out += (b.length === 1 ? '0' : '') + b;\n  }\n  return out;\n}\n\nfunction rand_(n) {\n  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';\n  var out = '';\n  for (var i = 0; i < n; i++) out += abc.charAt(Math.floor(Math.random() * abc.length));\n  return out;\n}\n\nfunction devices_() { return rows_(T_DEV); }\n\nfunction findDevice_(id) {\n  var r = devices_();\n  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(id)) return { row: i, v: r[i] };\n  return null;\n}\n\nfunction auth_(req) {\n  if (!req.device || !req.key) return null;\n  var d = findDevice_(req.device);\n  if (!d) return null;\n  if (String(d.v[4] || '') !== '') return null;             // ملغي\n  if (sha_(req.key) !== String(d.v[2] || '')) return null;  // بصمة مش مطابقة\n  return { deviceId: String(d.v[0]), label: String(d.v[1] || ''), isAdmin: d.row === 0, ai: String(d.v[5] || '') === '1' };\n}\n\nfunction students_() {\n  var r = rows_(T_STU);\n  var map = {};\n  for (var i = 0; i < r.length; i++) {\n    if (!r[i][0]) continue;\n    map[String(r[i][0])] = { row: i + 2, json: String(r[i][1] || ''), t: Number(r[i][2] || 0), rev: Number(r[i][3] || 0), dev: String(r[i][4] || ''), del: String(r[i][5] || '') };\n  }\n  return map;\n}\n\n/* ------------------------------------------------------------------- actions */\n\nfunction handle_(req) {\n  /* المساعد الذكي بيتكلم مع جوجل وممكن ياخد ٣٠ ثانية، فمش بنمسك القفل بتاع\n     المزامنة وهو شغال — وإلا باقي الأجهزة كانت هتستنى. */\n  var aiAction = String(req.action || '');\n  if (aiAction === 'aiStatus') return aiStatus_(req);\n  if (aiAction === 'aiKey') return aiSetKey_(req);\n  if (aiAction === 'aiRead') return aiRead_(req);\n  if (aiAction === 'aiGrant') return aiGrant_(req);\n  if (aiAction === 'aiPlan') return aiPlan_(req);\n\n  setup_();\n  var lock = LockService.getScriptLock();\n  lock.waitLock(20000);\n  try {\n    var a = String(req.action || '');\n    if (a === 'hello') return hello_();\n    if (a === 'enroll') return enroll_(req);\n    if (a === 'invite') return invite_(req);\n    if (a === 'devices') return devicesAction_(req);\n    if (a === 'revoke') return revoke_(req);\n    if (a === 'groupLink') return groupLink_(req);\n    if (a === 'cardGet') return cardGet_(req);\n    if (a === 'sync') return sync_(req);\n    if (a === 'push') return push_(req);\n    if (a === 'pwSet') return pwSet_(req);\n    if (a === 'pwSalt') return pwSalt_(req);\n    if (a === 'pwList') return pwList_(req);\n    if (a === 'pwState') return pwState_(req);\n    if (a === 'pwRecover') return pwRecover_(req);\n    return { ok: false, error: 'unknown_action' };\n  } finally {\n    lock.releaseLock();\n  }\n}\n\n/* لينك كارت المجموعة: توكن عشوائي مربوط باسم المجموعة، بيتجدد من جهاز المالك */\nfunction groupLink_(req) {\n  var me = auth_(req);\n  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };\n  var g = String(req.group || '').replace(/\\s+/g, ' ').trim();\n  var tok = String(req.token || '').replace(/[^A-Za-z0-9]/g, '');\n  if (!g || tok.length < 16) return { ok: false, error: 'bad_request' };\n  var oldTok = String(metaGet_('gl:' + g, '') || '');\n  if (oldTok) metaSet_('gl_tok:' + oldTok, '');\n  metaSet_('gl:' + g, tok);\n  metaSet_('gl_tok:' + tok, g);\n  return { ok: true, token: tok };\n}\n\n/* سؤال واحد عن طالب واحد: الأربعة لازم يطابقوا، وإلا مفيش أي حاجة ترجع */\nfunction cardGet_(req) {\n  var tok = String(req.token || '').replace(/[^A-Za-z0-9]/g, '');\n  if (!tok) return { ok: true, card: null };\n  var g = String(metaGet_('gl_tok:' + tok, '') || '');\n  if (!g) return { ok: true, card: null };\n  var dig = function (v) { return String(v == null ? '' : v).replace(/[^0-9]/g, '').replace(/^0+/, ''); };\n  var nm = function (v) {\n    return String(v == null ? '' : v)\n      .replace(/[\\u064B-\\u065F\\u0670]/g, '')\n      .replace(/[\\u0622\\u0623\\u0625]/g, '\\u0627')\n      .replace(/\\u0649/g, '\\u064A')\n      .replace(/\\u0629/g, '\\u0647')\n      .replace(/\\s+/g, ' ')\n      .trim();\n  };\n  var roll = dig(req.roll), phone = dig(req.phone), parent = dig(req.parent), name = nm(req.name);\n  if (!roll || !phone || !parent || !name) return { ok: true, card: null };\n  var r = rows_(T_STU);\n  for (var i = 0; i < r.length; i++) {\n    if (String(r[i][5] || '') !== '') continue;\n    var j;\n    try { j = JSON.parse(String(r[i][1] || '{}')); } catch (e) { continue; }\n    if (!j || typeof j !== 'object') continue;\n    if (String(j.group || '').replace(/\\s+/g, ' ').trim() !== g) continue;\n    if (dig(j.roll || j.code) !== roll) continue;\n    if (dig(j.phone) !== phone) continue;\n    if (dig(j.parent) !== parent) continue;\n    if (nm(j.name) !== name) continue;\n    return { ok: true, card: { name: String(j.name || ''), roll: String(j.roll || ''), code: String(j.code || j.roll || ''), grade: String(j.grade || ''), group: String(j.group || ''), sid: String(j.sid || '') } };\n  }\n  return { ok: true, card: null };\n}\n\nfunction hello_() {\n  return { ok: true, schema: SCHEMA, gw: GW_VER, hasVault: devices_().length > 0, rev: Number(metaGet_('rev', 0)), store: sheetUrl() };\n}\n\nfunction enroll_(req) {\n  var label = String(req.label || '').slice(0, 40) || 'جهاز';\n  var verifier = String(req.verifier || '');\n  if (!/^[0-9a-f]{64}$/.test(verifier)) return { ok: false, error: 'bad_verifier' };\n  var devs = devices_();\n\n  if (devs.length === 0) {\n    if (!req.bootstrap) return { ok: false, error: 'vault_missing' };\n    var id0 = 'dev-' + rand_(10);\n    sheet_(T_DEV).appendRow([id0, label, verifier, new Date().toISOString(), '']);\n    return { ok: true, deviceId: id0, admin: true };\n  }\n\n  var code = String(req.invite || '').toUpperCase().replace(/[^A-Z0-9]/g, '');\n  if (!code) return { ok: false, error: 'invite_required' };\n  var ch = sha_(code);\n  var inv = rows_(T_INV);\n  var found = -1;\n  for (var i = 0; i < inv.length; i++) {\n    if (String(inv[i][0]) === ch && String(inv[i][2] || '') === '') { found = i; break; }\n  }\n  if (found < 0) return { ok: false, error: 'invite_invalid' };\n  var made = new Date(String(inv[found][1])).getTime();\n  if (isFinite(made) && Date.now() - made > 30 * 60 * 1000) return { ok: false, error: 'invite_expired' };\n\n  var id = 'dev-' + rand_(10);\n  sheet_(T_DEV).appendRow([id, label, verifier, new Date().toISOString(), '']);\n  sheet_(T_INV).getRange(found + 2, 3).setValue(new Date().toISOString());\n  return { ok: true, deviceId: id, admin: false };\n}\n\nfunction invite_(req) {\n  var me = auth_(req);\n  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };\n  var code = rand_(6);\n  sheet_(T_INV).appendRow([sha_(code), new Date().toISOString(), '']);\n  return { ok: true, code: code, minutes: 30 };\n}\n\nfunction devicesAction_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!me.isAdmin) return { ok: false, error: 'not_admin' };\n  var r = devices_();\n  var out = [];\n  for (var i = 0; i < r.length; i++) {\n    out.push({ id: String(r[i][0]), label: String(r[i][1] || ''), created: String(r[i][3] || ''), revoked: String(r[i][4] || '') !== '', me: String(r[i][0]) === me.deviceId, ai: String(r[i][5] || '') === '1' });\n  }\n  return { ok: true, devices: out };\n}\n\nfunction revoke_(req) {\n  var me = auth_(req);\n  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };\n  var d = findDevice_(req.id);\n  if (!d) return { ok: false, error: 'not_found' };\n  if (String(d.v[0]) === me.deviceId) return { ok: false, error: 'cannot_revoke_self' };\n  sheet_(T_DEV).getRange(d.row + 2, 5).setValue(new Date().toISOString());\n  return { ok: true };\n}\n\n/* ============================================================================\n   كلمة سر المالك — طريق الرجوع لو بيانات المتصفح اتمسحت\n   ----------------------------------------------------------------------------\n   المشكلة: مفتاح الجهاز عشوائي وبيتعمل على الموبايل، والسيرفر مش عنده غير\n   بصمته. لو المستخدم مسح بيانات الموقع، المفتاح بيمسح معاها، ومفيش أي طريقة\n   تانية للجهاز ده يرجع لنفس صفه في الشيت.\n\n   الحل: كلمة سر بيعملها المالك بنفسه. السيرفر بيخزن salt + PBKDF2(كلمة السر, salt)\n   في صف المالك. أي جهاز بيسأل السيرفر عن الـ salt (ده مش سر)، وبعدين يبعت\n   PBKDF2(كلمة السر, salt) — لو طابق، السيرفر بيعمل مفتاح جديد لصف المالك\n   وبيرجّعه، والجهاز يكمل مزامنة عادي ويجيب كل الطلبة.\n\n   اللي بيسرب من الشيت: salt + بصمة بطيئة. مش كلمة السر.\n   ========================================================================== */\n\nvar PW_ITER = 150000;          /* عدد تكرارات PBKDF2 — الجهاز بيحسبها، السيرفر بيطابق بس */\nvar PW_MAX_FAIL = 10;          /* محاولات غلط مسموحة */\nvar PW_LOCK_MS = 15 * 60 * 1000;\n\n/* الشيت القديم اتعمل قبل ما نضيف العمودين — بنكتب عناوينهم مرة واحدة */\nfunction healDev_() {\n  try {\n    var s = sheet_(T_DEV);\n    if (s.getLastRow() < 1) return;\n    var head = s.getRange(1, 1, 1, 8).getValues()[0];\n    if (String(head[6] || '') !== 'salt' || String(head[7] || '') !== 'pwHash') {\n      s.getRange(1, 7, 1, 2).setValues([['salt', 'pwHash']]);\n    }\n  } catch (e) {}\n}\n\nfunction ownerRow_() {\n  var r = devices_();\n  if (!r.length) return null;\n  return { row: 0, v: r[0] };\n}\n\n/* المالك بيعمل كلمة السر أو بيغيرها من جهازه */\nfunction pwSet_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  /* أي جهاز بيعمل كلمة سر لصفه هو — المالك والمساعد بنفس الشكل */\n  var salt = String(req.salt || '');\n  var pw = String(req.pw || '');\n  if (!/^[0-9a-f]{32}$/.test(salt)) return { ok: false, error: 'bad_salt' };\n  if (!/^[0-9a-f]{64}$/.test(pw)) return { ok: false, error: 'bad_pw' };\n  var d = findDevice_(me.deviceId);\n  if (!d) return { ok: false, error: 'not_found' };\n  healDev_();\n  var sh = sheet_(T_DEV);\n  sh.getRange(d.row + 2, 7, 1, 2).setValues([[salt, pw]]);\n  metaSet_('pw_fail', 0);\n  metaSet_('pw_fail_at', '');\n  return { ok: true };\n}\n\n/* من غير دخول: بنقول للجهاز الـ salt بتاع صف المالك، ولو فيه كلمة سر أصلًا */\nfunction pwSalt_() {\n  var o = ownerRow_();\n  if (!o) return { ok: false, error: 'vault_missing' };\n  var salt = String(o.v[6] || '');\n  if (!salt || !String(o.v[7] || '')) return { ok: false, error: 'no_password' };\n  if (String(o.v[4] || '') !== '') return { ok: false, error: 'revoked' };\n  return { ok: true, salt: salt, iter: PW_ITER };\n}\n\n/* كل جهاز بيعمل كلمة سر لصفه. pwList بيرجّع الـ salts بس، من غير أي أسماء\n   أو معرّفات — الجهاز بيدوّر على صفه بنفسه، والسيرفر مايعرفش مين صاحب الكلمة\n   غير وقت المطابقة. الأجهزة الملغية مش بتظهر هنا خالص. */\nfunction pwList_() {\n  var r = devices_();\n  var out = [];\n  for (var i = 0; i < r.length; i++) {\n    if (String(r[i][4] || '') !== '') continue;\n    var salt = String(r[i][6] || ''), hash = String(r[i][7] || '');\n    if (!salt || !hash) continue;\n    out.push({ i: i, salt: salt, iter: PW_ITER });\n  }\n  if (!out.length) return { ok: false, error: 'no_password' };\n  return { ok: true, rows: out };\n}\n\n/* حالة كلمة سر الجهاز اللي بيسأل: بيعرف بس صفه هو */\nfunction pwState_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  var d = findDevice_(me.deviceId);\n  if (!d) return { ok: false, error: 'not_found' };\n  return { ok: true, set: !!(String(d.v[6] || '') && String(d.v[7] || '')), admin: !!me.isAdmin };\n}\n\n/* من غير دخول: كلمة السر -> مفتاح جديد لصف المالك */\nfunction pwRecover_(req) {\n  var hashes = req.hashes || null;\n  if (hashes && hashes.length) return pwRecoverAny_(hashes);\n  var pw = String(req.pw || '');\n  if (!/^[0-9a-f]{64}$/.test(pw)) return { ok: false, error: 'bad_pw' };\n  var o = ownerRow_();\n  if (!o) return { ok: false, error: 'vault_missing' };\n  var salt = String(o.v[6] || ''), hash = String(o.v[7] || '');\n  if (!salt || !hash) return { ok: false, error: 'no_password' };\n  if (String(o.v[4] || '') !== '') return { ok: false, error: 'revoked' };\n\n  /* حاجز ضد التخمين: ١٠ محاولات غلط، وبعدها ربع ساعة قفل */\n  var fails = Number(metaGet_('pw_fail', 0) || 0);\n  var at = new Date(String(metaGet_('pw_fail_at', '') || '')).getTime();\n  if (fails >= PW_MAX_FAIL && isFinite(at) && (Date.now() - at) < PW_LOCK_MS) {\n    return { ok: false, error: 'locked', minutes: Math.ceil((PW_LOCK_MS - (Date.now() - at)) / 60000) };\n  }\n  if (fails >= PW_MAX_FAIL) { fails = 0; }\n\n  if (!sameHex_(pw, hash)) {\n    metaSet_('pw_fail', fails + 1);\n    metaSet_('pw_fail_at', new Date().toISOString());\n    return { ok: false, error: 'wrong', left: Math.max(0, PW_MAX_FAIL - (fails + 1)) };\n  }\n\n  var key = rand_(43);\n  sheet_(T_DEV).getRange(o.row + 2, 3).setValue(sha_(key));\n  metaSet_('pw_fail', 0);\n  metaSet_('pw_fail_at', '');\n  return { ok: true, deviceId: String(o.v[0]), key: key, label: String(o.v[1] || ''), admin: true };\n}\n\n/* مقارنة ثابتة الوقت (مش بنقطع أول ما نلاقي حرف مختلف) */\n/* كلمة السر بتاعة أي جهاز: بنطابق البصمة مع صف واحد بس — الصف اللي بصمته\n   هي هي. الجهاز التاني مايقدرش يفتح صف مش بتاعه، والمالك مايتلمسش من هنا\n   إلا لو الكلمة اللي اتكتبت هي كلمة صفه هو. */\nfunction pwRecoverAny_(hashes) {\n  var r = devices_();\n  var fails = Number(metaGet_('pw_fail', 0) || 0);\n  var at = new Date(String(metaGet_('pw_fail_at', '') || '')).getTime();\n  if (fails >= PW_MAX_FAIL && isFinite(at) && (Date.now() - at) < PW_LOCK_MS) {\n    return { ok: false, error: 'locked', minutes: Math.ceil((PW_LOCK_MS - (Date.now() - at)) / 60000) };\n  }\n  if (fails >= PW_MAX_FAIL) fails = 0;\n  for (var k = 0; k < hashes.length; k++) {\n    var h = hashes[k] || {};\n    var idx = Number(h.i);\n    if (!isFinite(idx) || idx < 0 || idx >= r.length) continue;\n    var row = r[idx];\n    if (String(row[4] || '') !== '') continue;                 /* ملغي */\n    var hash = String(row[7] || '');\n    if (!hash) continue;\n    if (sameHex_(String(h.h || ''), hash)) {\n      var nk = rand_(43);\n      sheet_(T_DEV).getRange(idx + 2, 3).setValue(sha_(nk));\n      metaSet_('pw_fail', 0);\n      metaSet_('pw_fail_at', '');\n      return { ok: true, deviceId: String(row[0]), key: nk, label: String(row[1] || ''), admin: idx === 0 };\n    }\n  }\n  metaSet_('pw_fail', fails + 1);\n  metaSet_('pw_fail_at', new Date().toISOString());\n  return { ok: false, error: 'wrong', left: Math.max(0, PW_MAX_FAIL - (fails + 1)) };\n}\n\nfunction sameHex_(a, b) {\n  a = String(a || ''); b = String(b || '');\n  if (a.length !== b.length) return false;\n  var diff = 0;\n  for (var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));\n  return diff === 0;\n}\n\nfunction sync_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  var since = Number(req.since || 0);\n  var local = req.local || [];\n  /* الرفع بقى جوه المزامنة نفسها: طلب واحد بدل اتنين. */\n  var pushed = null;\n  if (req.rows && req.rows.length) pushed = pushRows_(req.rows.slice(0, 400), me);\n  var server = students_();\n  var rev = Number(metaGet_('rev', 0));\n  var need = [], rejects = [], seen = {};\n\n  for (var i = 0; i < local.length; i++) {\n    var L = local[i], sid = String(L.sid || '');\n    if (!sid) continue;\n    seen[sid] = 1;\n    var S = server[sid];\n    if (!S) { need.push(sid); continue; }\n    if (Number(L.t || 0) > S.t) need.push(sid);\n    else if (Number(L.t || 0) < S.t) { /* هنجيبه في pull */ }\n    else if (String(L.h || '') !== sha_(S.json)) rejects.push({ sid: sid, t: S.t });\n  }\n\n  var want = {};\n  (req.want || []).forEach(function (sid) { want[String(sid)] = 1; });\n\n  var pull = [];\n  for (var sid2 in server) {\n    if (!server.hasOwnProperty(sid2)) continue;\n    if (server[sid2].rev > since || want[sid2]) {\n      pull.push({ sid: sid2, json: server[sid2].json, t: server[sid2].t, del: server[sid2].del || '' });\n    }\n  }\n  /* العدد اللي بيتعرض = طلبة حقيقيين: من غير المحذوفين ومن غير الصفوف المكررة */\n  var seenFp = {}, live = 0;\n  for (var k2 in server) {\n    if (!server.hasOwnProperty(k2)) continue;\n    if (server[k2].del) continue;\n    var f2 = fpOf_(server[k2].json) || server[k2].json;\n    if (seenFp[f2]) continue;\n    seenFp[f2] = 1;\n    live++;\n  }\n  var out = { ok: true, rev: rev, need: need, rejects: rejects, pull: pull, serverCount: live, serverRows: Object.keys(server).length };\n  if (pushed) { out.applied = pushed.applied; out.pushRejects = pushed.rejects; out.rev = pushed.rev; }\n  return out;\n}\n\n/* بصمة الطالب من بياناته، عشان نعرف إن الصفين لنفس الشخص حتى لو المعرف اتغير */\nfunction fpOf_(json) {\n  try {\n    var a = JSON.parse(json);\n    return JSON.stringify([a[1], a[2], a[15], a[9], a[4], a[3], a[14], a[5]]);\n  } catch (e) { return ''; }\n}\n\n/* دمج أول-يفوز لكل حقل: الحقل المسجّل على السيرفر مايتغيّرش، والفاضي بيتاخد\n   من الوارد. بيرجع null لو مفيش أي حقل جديد يتاخد. */\nfunction mergeFirst_(serverJson, incomingJson) {\n  try {\n    var A = JSON.parse(serverJson), B = JSON.parse(incomingJson);\n    if (!Array.isArray(A) || !Array.isArray(B)) return null;\n    var out = A.slice(), changed = false;\n    for (var i = 0; i < out.length; i++) {\n      if (String(out[i] == null ? '' : out[i]).trim() !== '') continue;\n      var nv = B[i];\n      if (nv == null) continue;\n      if (String(nv) !== String(out[i] == null ? '' : out[i])) { out[i] = nv; changed = true; }\n    }\n    return changed ? JSON.stringify(out) : null;\n  } catch (e) { return null; }\n}\n\nfunction push_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  var rows = req.rows || [];\n  if (rows.length > 400) return { ok: false, error: 'too_many' };\n  var out = pushRows_(rows, me);\n  return { ok: true, rev: out.rev, applied: out.applied, rejects: out.rejects };\n}\n\n/* رفع الصفوف: قراءة واحدة للجدول، وكتابة واحدة في الآخر.\n   قبل كده كان كل صف بياخد قراءة وكتابة لخلية العداد + كتابة لصفه،\n   فـ ١٥٠ صف كانوا حوالي ٤٥٠ عملية على الشيت. دلوقتي ٣ عمليات. */\nfunction pushRows_(rows, me) {\n  var server = students_();\n  var sh = sheet_(T_STU);\n  var applied = 0, rejects = [], devWrite = String(me.deviceId || '');\n  var rev = Number(metaGet_('rev', 0));\n  var updates = {};      // رقم الصف -> القيم\n  var newRows = [];      // صفوف جديدة تتضاف في الآخر\n\n  for (var i = 0; i < rows.length; i++) {\n    var r = rows[i], sid = String(r.sid || '');\n    if (!sid) continue;\n    var t = Number(r.t || 0);\n    var S = server[sid];\n    if (!S) {\n      var want = fpOf_(String(r.json || ''));\n      for (var k in server) {\n        if (!server.hasOwnProperty(k)) continue;\n        if (want && fpOf_(server[k].json) === want) { S = server[k]; break; }\n      }\n    }\n    if (S && S.t > t) { rejects.push({ sid: sid, t: S.t }); continue; }\n    if (S && String(S.dev || '') && String(S.dev) !== String(me.deviceId) && (t - S.t) <= 90000 && String(r.json || '') !== S.json) {\n      var keep = mergeFirst_(S.json, r.json);\n      if (keep === null) { rejects.push({ sid: sid, t: S.t, first: true }); continue; }\n      r = { sid: sid, json: keep, t: S.t, del: S.del || '' };\n      t = S.t; devWrite = String(S.dev || me.deviceId || '');\n    }\n    rev++;\n    var vals = [sid, String(r.json || ''), t, rev, devWrite || me.deviceId, String(r.del || '')];\n    if (S) updates[S.row] = vals;\n    else { newRows.push(vals); server[sid] = { row: -1, json: String(r.json || ''), t: t, rev: rev, dev: String(me.deviceId || ''), del: String(r.del || '') }; }\n    applied++; devWrite = String(me.deviceId || '');\n  }\n\n  /* الصفوف المعدّلة: كل مجموعة صفوف متتالية بكتابة واحدة */\n  var keys = Object.keys(updates).map(Number).sort(function (a, b) { return a - b; });\n  var bi = 0;\n  while (bi < keys.length) {\n    var start = keys[bi], block = [updates[start]], bj = bi + 1;\n    while (bj < keys.length && keys[bj] === keys[bj - 1] + 1) { block.push(updates[keys[bj]]); bj++; }\n    sh.getRange(start, 1, block.length, 6).setValues(block);\n    bi = bj;\n  }\n\n  /* الصفوف الجديدة: بتتضاف ورا آخر صف، فكتابة واحدة */\n  if (newRows.length) {\n    var last = sh.getLastRow();\n    sh.getRange(last + 1, 1, newRows.length, 6).setValues(newRows);\n  }\n\n  if (applied) metaSet_('rev', rev);\n  return { rev: rev, applied: applied, rejects: rejects };\n}\n\n/* ============================================================================\n   المساعد الذكي — قراءة صور الكشوف وتحويلها لجدول\n   ----------------------------------------------------------------------------\n   المفتاح بيتخزن في خصائص السكربت (Script Properties) على سيرفر محمد،\n   ومش بيرجع للصفحة ولا بيتكتب في الكود. الصفحة بتبعت الصورة هنا، وهنا بس\n   بنكلم جوجل.\n   ========================================================================== */\n\nvar AI_BASE = 'https://generativelanguage.googleapis.com/v1beta';\nvar AI_MAX_PER_DAY = 150;   /* حاجز أمان ضد الاستهلاك الغير متوقع — مش حد المنتج */\nvar AI_DEFAULT_MODEL = 'gemini-3-flash';\n/* الترتيب اللي بنجرب بيه لما الموديل الأساسي يبقى مشغول أو حصته خلصت.\n   اللي اتجرب ٢٢/١٢ وردّ فعلًا: 3.1-flash-lite و 3.5-flash-lite و flash-lite-latest و 3-flash-preview. */\nvar AI_CHAIN = ['gemini-3-flash', 'gemini-3.1-flash', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];\nvar AI_DEFAULT_MODELS = AI_CHAIN.slice();\n\nfunction aiProps_() { return PropertiesService.getScriptProperties(); }\nfunction aiKey_() { return String(aiProps_().getProperty('AI_KEY') || ''); }\nfunction aiModel_() { return String(aiProps_().getProperty('AI_MODEL') || AI_DEFAULT_MODEL); }\nfunction aiDay_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd'); }\nfunction aiUsed_() { return Number(aiProps_().getProperty('AI_USED_' + aiDay_()) || 0); }\nfunction aiBump_() { aiProps_().setProperty('AI_USED_' + aiDay_(), String(aiUsed_() + 1)); }\n/* آخر موديل اتكلم فعلًا — بيتسجل في تاب _omda_meta عشان يتقرأ من غير ما نلمس تليفونه */\nfunction aiNote_(model, err) {\n  try {\n    metaSet_('ai_model_last', String(model || ''));\n    metaSet_('ai_model_at', new Date().toISOString());\n    if (err) metaSet_('ai_model_last_error', String(err));\n    else metaSet_('ai_model_last_error', '');\n  } catch (e) {}\n}\n/* كل محاولة بتتسجل لوحدها: عشان نعرف بالظبط جوجل قالت إيه للموديل اللي اترفض */\nfunction aiTry_(n, model, out) {\n  try {\n    var tag = 'ai_try' + String(n);\n    metaSet_(tag + '_model', String(model || ''));\n    var e = '';\n    if (out && !out.ok) {\n      e = String(out.error || 'failed');\n      if (out.code) e += ' ' + String(out.code);\n      if (out.detail) e += ' | ' + String(out.detail).slice(0, 200);\n    }\n    metaSet_(tag + '_error', e);\n  } catch (err) {}\n}\nfunction aiTriesReset_() {\n  for (var i = 1; i <= 6; i++) {\n    try { metaSet_('ai_try' + String(i) + '_model', ''); metaSet_('ai_try' + String(i) + '_error', ''); } catch (e) {}\n  }\n}\n\n/* قايمة الموديلات من جوجل. بترجع null لو الشبكة/المفتاح مش سامحين. */\nfunction aiListModels_(key) {\n  var res;\n  try {\n    res = UrlFetchApp.fetch(AI_BASE + '/models?pageSize=200', {\n      method: 'get',\n      headers: { 'x-goog-api-key': key },\n      muteHttpExceptions: true\n    });\n  } catch (e) {\n    return { error: 'no_perm' };\n  }\n  var code = res.getResponseCode();\n  if (code !== 200) return { error: code };\n  var j = {};\n  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { error: code }; }\n  return { models: j.models || [] };\n}\n\n/* بنختار أسرع موديل فلاش متاح: أعلى رقم إصدار، ومن غير image/tts/live/preview */\nfunction aiPickModel_(models) {\n  var best = '', bestV = -1;\n  for (var i = 0; i < models.length; i++) {\n    var name = String((models[i] && models[i].name) || '').replace(/^models\\//, '');\n    if (!name) continue;\n    var methods = models[i].supportedGenerationMethods || models[i].supportedActions || [];\n    if (methods.length && methods.indexOf('generateContent') < 0 && methods.indexOf('interactions.create') < 0) continue;\n    if (!/^gemini-[0-9.]+-flash$/.test(name)) continue;\n    var v = parseFloat(name.slice(7, name.length - 6));\n    if (isFinite(v) && v > bestV) { bestV = v; best = name; }\n  }\n  if (best) return best;\n  for (var k = 0; k < models.length; k++) {\n    var n2 = String((models[k] && models[k].name) || '').replace(/^models\\//, '');\n    if (/flash/.test(n2) && !/image|tts|live|transcribe|omni|nano|preview/.test(n2)) return n2;\n  }\n  return '';\n}\n\nfunction aiPrompt_(mode) {\n  if (mode === 'grades') {\n    return [\n      'انت بتقرأ صورة كشف درجات مكتوب بخط اليد لمدرس رياضيات مصري.',\n      'اكتب النتيجة سطور بس، سطر لكل طالب، ومفيش أي كلام تاني قبل أو بعد، ولا ماركداون ولا ترقيم.',\n      'كل سطر بالشكل ده بالظبط: كود | درجة الواجب | درجة امتحان الحصة',\n      'قواعد:',\n      '- الكود أرقام إنجليزي بس.',\n      '- الدرجة تتكتب كده 18/20 (الدرجة اللي كتبها / الدرجة النهائية). لو الدرجة النهائية مش مكتوبة اكتب الرقم لوحده.',\n      '- لو الطالب محلش الواجب اكتب - (شرطة). ولو مش ممتحن اكتب لم يمتحن.',\n      '- ممنوع تخمن أي رقم. لو مش قادر تقرأ الدرجة سيب الخانة فاضية بين العلامتين.',\n      '- لو فوق الجدول مكتوب اسم مجموعة أو صف، اكتبه في أول سطر كده: مجموعة | الاسم',\n      '- لو في سطر مش قادر تفهمه، اكتبه كده: ؟ | النص اللي شفته',\n      'ممنوع أي شرح أو تعليق.'\n    ].join('\\n');\n  }\n  return [\n    'انت بتقرأ صورة ورقة بيانات طلبة مكتوبة بخط اليد لمدرس رياضيات مصري.',\n    'اكتب النتيجة سطور بس، سطر لكل طالب، ومفيش أي كلام تاني قبل أو بعد، ولا ماركداون ولا ترقيم.',\n    'كل سطر بالشكل ده بالظبط وبالترتيب: كود | اسم الطالب | تليفون الطالب | تليفون ولي الأمر | المجموعة | ميعاد المجموعة',\n    'قواعد:',\n    '- الكود أرقام إنجليزي بس.',\n    '- التليفونات أرقام إنجليزي بس، من غير مسافات ولا شرطات.',\n    '- الأسماء زي ما هي مكتوبة بالعربي، من غير تصحيح إملائي.',\n    '- لو خانة مش موجودة أو مش مقروءة سيبها فاضية بين العلامتين.',\n    '- ممنوع تخمن أي حرف أو رقم. لو مش متأكد سيب الخانة فاضية.',\n    '- لو فوق الجدول مكتوب اسم الصف، اكتبه في أول سطر كده: صف | اسم الصف',\n    '- ولو مكتوب اسم مجموعة، اكتبه في سطر كده: مجموعة | اسم المجموعة',\n    '- لو في سطر مش قادر تفهمه، اكتبه كده: ؟ | النص اللي شفته',\n    'ممنوع أي شرح أو تعليق.'\n  ].join('\\n');\n}\n\n/* نداء جوجل. بيرجع { ok, text, model } أو { ok:false, error } */\nfunction aiCall_(key, model, mode, data, mime) {\n  var body = {\n    model: model,\n    store: false,\n    system_instruction: 'انت مساعد بيدوّن بيانات من صور كشوف. بتكتب سطور بس بالشكل المطلوب، ومبتخمنش أبدًا.',\n    input: [\n      { type: 'text', text: aiPrompt_(mode) },\n      { type: 'image', data: data, mime_type: mime }\n    ],\n    generation_config: { thinking_level: 'low' }\n  };\n  var res;\n  try {\n    res = UrlFetchApp.fetch(AI_BASE + '/interactions', {\n      method: 'post',\n      contentType: 'application/json',\n      headers: { 'x-goog-api-key': key },\n      payload: JSON.stringify(body),\n      muteHttpExceptions: true\n    });\n  } catch (e) {\n    var em = String((e && e.message) || e || '');\n    if (em.indexOf('script.external_request') >= 0 || em.indexOf('UrlFetchApp') >= 0) {\n      return { ok: false, error: 'no_perm' };\n    }\n    return { ok: false, error: 'google_unreachable' };\n  }\n  var code = res.getResponseCode();\n  var txt = res.getContentText() || '';\n  if (code === 404) return { ok: false, error: 'model_missing' };\n  if (code === 401 || code === 403) return { ok: false, error: 'key_rejected' };\n  if (code === 429) return { ok: false, error: 'quota' };\n  if (code < 200 || code >= 300) {\n    return { ok: false, error: 'google_error', code: code, detail: txt.slice(0, 300) };\n  }\n  var j = {};\n  try { j = JSON.parse(txt); } catch (e) { return { ok: false, error: 'bad_json' }; }\n  if (j.status === 'failed') return { ok: false, error: 'model_failed', detail: String(j.error || '').slice(0, 200) };\n  var out = '';\n  var steps = j.steps || [];\n  for (var i = 0; i < steps.length; i++) {\n    var st = steps[i] || {};\n    if (String(st.type) === 'thought') continue;\n    var c = st.content || [];\n    for (var k = 0; k < c.length; k++) {\n      var part = c[k] || {};\n      var pt = String(part.type || 'text');\n      if (pt !== 'text') continue;\n      out += String(part.text || '');\n    }\n  }\n  if (!out && j.candidates) {\n    for (var c2 = 0; c2 < j.candidates.length; c2++) {\n      var parts = (j.candidates[c2].content || {}).parts || [];\n      for (var p = 0; p < parts.length; p++) out += String(parts[p].text || '');\n    }\n  }\n  out = String(out).trim();\n  if (!out) return { ok: false, error: 'empty' };\n  return { ok: true, text: out, model: model };\n}\n\n/* مين مسموح له يستخدم الذكاء الاصطناعي: المالك، أو جهاز المالك فعّله له */\nfunction aiAllowed_(me) { return !!(me && (me.isAdmin || me.ai)); }\n\nfunction aiGrant_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!me.isAdmin) return { ok: false, error: 'not_admin' };\n  var d = findDevice_(req.id);\n  if (!d) return { ok: false, error: 'not_found' };\n  if (String(d.v[0]) === me.deviceId) return { ok: false, error: 'owner_always' };\n  var on = req.on === true || req.on === 'true' || req.on === 1;\n  sheet_(T_DEV).getRange(d.row + 2, 6).setValue(on ? '1' : '');\n  return { ok: true, id: String(d.v[0]), ai: on };\n}\n\n/* كلام حر -> أمر على المنصة. بيرجع JSON للصفحة تراجعه وتستأذن. */\nfunction aiPlan_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!aiAllowed_(me)) return { ok: false, error: 'no_ai_access' };\n  var key = aiKey_();\n  if (!key) return { ok: false, error: 'no_key' };\n  var used = aiUsed_();\n  if (used >= AI_MAX_PER_DAY) return { ok: false, error: 'daily_limit', limit: AI_MAX_PER_DAY };\n  var text = String(req.text || '').slice(0, 500).trim();\n  if (!text) return { ok: false, error: 'empty' };\n  var first = aiPlanCall_(key, aiModel_(), text, req.hint || {});\n  var out = first;\n  if (!first.ok) out = aiCallChain_(key, aiPlanCall_, text, req.hint || {}, first);\n  if (!out.ok) { aiNote_('', out.error || 'failed'); return out; }\n  aiBump_();\n  aiNote_(out.model, '');\n  return { ok: true, model: out.model, action: out.action, used: aiUsed_(), limit: AI_MAX_PER_DAY };\n}\n\n/* سلسلة الموديلات لكل نداء: بنبدأ من الموديل المختار بعناية، وبعدين نجرب الباقي\n   لو اتقفل أو حصته خلصت. الموديل المختار (AI_MODEL) مابيتغيّرش هنا خالص —\n   اللي بيرد بيتسجل في AI_MODEL_LAST للمتابعة بس. */\nfunction aiChain_() {\n  var start = String(aiModel_() || '');\n  var list = [start].concat(AI_CHAIN);\n  var seen = {}, out = [];\n  for (var i = 0; i < list.length; i++) {\n    var m = String(list[i] || '').trim();\n    if (!m || seen[m]) continue;\n    seen[m] = 1;\n    out.push(m);\n  }\n  return out;\n}\nfunction aiCallChain_(key, fn, text, hint, firstOut) {\n  var models = aiChain_();\n  var out = firstOut || null;\n  aiTriesReset_();\n  var startIdx = 0;\n  if (out) {\n    /* أول محاولة اتعملت برة — بنسجلها وبنكمل من التاني */\n    aiTry_(1, aiModel_(), out);\n    if (out.ok) { aiNote_(out.model, ''); return out; }\n    if (out.error === 'key_rejected' || out.error === 'no_perm') { aiNote_('', out.error); return out; }\n    startIdx = 1;\n  }\n  for (var i = startIdx; i < models.length; i++) {\n    var m = models[i];\n    if (out && m === aiModel_() && startIdx === 1) continue;\n    out = fn(key, m, text, hint);\n    aiTry_(i + 1, m, out);\n    if (out.ok) {\n      try { aiProps_().setProperty('AI_MODEL_LAST', m); } catch (e0) {}\n      aiNote_(m, '');\n      return out;\n    }\n    if (out.error === 'key_rejected' || out.error === 'no_perm') { aiNote_('', out.error); return out; }\n  }\n  aiNote_('', out && out.error ? out.error : 'failed');\n  return out;\n}\n\nfunction aiPlanCall_(key, model, text, hint) {\n  var groups = (hint.groups || []).slice(0, 40).join(' | ');\n  var prompt = [\n    'انت بتحوّل كلام مدرس رياضيات مصري (عامية) لأمر على منصة تسجيل طلبة.\\n    الكلام بييجي بالعامية المصرية اليومية زي ما المدرس بيتكلم عادي: «كام واحد في مجموعة ب»، «مين متأخر في الفلوس»، «هاتلي طالب ٣٠»، «مين مدفعش»، «بيانات كريم».\\n    افهم العامية زي ما هي، وماتطلبش من المدرس يعيد صياغة كلامه بالفصحى ولا بصيغة معينة.',\n    'رجّع JSON بس، من غير أي كلام قبله أو بعده، بالشكل ده بالظبط:',\n    '{\"action\":\"add|grades|lookup|read|att|pay|answer|none\",\"code\":\"\",\"name\":\"\",\"phone\":\"\",\"parent\":\"\",\"group\":\"\",\"grade\":\"\",\"hw\":\"\",\"exam\":\"\",\"present\":true,\"ask\":\"\"}',\n    'المعاني:',\n    '- add: إضافة طالب جديد. املأ name و code و group و phone و parent لو اتقالوا.',\n    '- grades: تسجيل درجات طالب موجود. املأ code و group و hw و exam (كل درجة زي \"18/20\").',\n    '- read: طلب بيانات طالب معيّن. املأ code لو اتقال، أو name لو الطالب اتسمى.',\n    '- lookup: سؤال «الكود ده بتاع مين». املأ code.',\n    '- att: تسجيل حضور أو غياب. present=true للحضور و false للغياب. املأ name أو code أو group.',\n    '- pay: تسجيل دفع مصاريف. املأ name أو code أو group.',\n    '- answer: سؤال عن المنصة نفسها (عدد طلبة، متأخرين في المصاريف، محتاجين متابعة). متجاوبش انت، سيبها لنا.',\n    '- ask: الكلام ناقص ومحتاج سؤال واحد قصير — حط السؤال في ask.',\n    '- none: الكلام مش أمر على المنصة ولا سؤال عنها.',\n    'أمثلة من كلامه هو بالحرف:',\n    '- «بيانات الطالب رقم ٤٢ في الصف الأول الثانوي» = read + code 42 + grade 1.',\n    '- «عايز اسم الطالب رقم ٣٠ في الصف الأول الثانوي» = lookup + code 30 + grade 1.',\n    '- «هاتلي طالب ٣٠» = read + code 30، من غير grade.',\n    '- «كام واحد في مجموعة قياس؟» = answer.',\n    '- «مين متأخر في الفلوس؟» = answer.',\n    'أمثلة:',\n\n    '- «هات لي المعلومات عن الطالب أحمد» / «قولي بيانات أحمد» / «عايز أعرف حاجة عن أحمد» = read + name.',\n    '- «أحمد جاب ١٨ في الواجب» = grades + name + hw.',\n    '- «الكود ٢٠٥ ده بتاع مين» = lookup + code.',\n    '- «ضيف طالب اسمه كريم» = add + name.',\n    '- «حضر النهاردة كريم مصطفى» = att + name + present true.',\n    '- «غاب كريم» = att + name + present false.',\n    '- «كريم دفع المصاريف» = pay + name.',\n    '- «كام طالب في مجموعة ب» = answer.',\n    '- «مين متأخر في المصاريف» = answer.',\n    'لو الطالب اتسمى بالاسم بس: حط الاسم في name وسيب code فاضي — متخمنش كود.',\n    'grade: \"1\" أو \"2\" أو \"3\" لو الصف اتقال (الأول/الثاني/الثالث الثانوي).',\n    'المجموعات الموجودة: ' + (groups || '(مفيش)'),\n    'قواعد: متخمنش اسم أو رقم مش متقال. لو الكلام مش واضح رجّع none.',\n    'الصف والمجموعة الصفحة بتقراهم من كلامه بنفسها، فلو مش متأكد منهم سيبهم فاضيين — متخمنهمش.',\n    'كلام المدرس: \"' + text + '\"'\n  ].join('\\n');\n  var body = {\n    model: model,\n    store: false,\n    system_instruction: 'انت بتحول كلام لمخطط JSON بس. مفيش شرح.',\n    input: [{ type: 'text', text: prompt }],\n    generation_config: { thinking_level: 'low' }\n  };\n  var res;\n  try {\n    res = UrlFetchApp.fetch(AI_BASE + '/interactions', {\n      method: 'post', contentType: 'application/json',\n      headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body), muteHttpExceptions: true\n    });\n  } catch (e) { return { ok: false, error: 'google_unreachable' }; }\n  var code = res.getResponseCode();\n  if (code === 404) return { ok: false, error: 'model_missing' };\n  if (code === 401 || code === 403) return { ok: false, error: 'key_rejected' };\n  if (code === 429) return { ok: false, error: 'quota' };\n  if (code < 200 || code >= 300) return { ok: false, error: 'google_error', code: code, detail: String(res.getContentText() || '').slice(0, 300) };\n  var j = {};\n  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { ok: false, error: 'bad_json' }; }\n  var raw = '';\n  var steps = j.steps || [];\n  for (var i = 0; i < steps.length; i++) {\n    if (String(steps[i] && steps[i].type) !== 'model_output') continue;\n    var c = steps[i].content || [];\n    for (var k = 0; k < c.length; k++) if (String(c[k] && c[k].type) === 'text') raw += String(c[k].text || '');\n  }\n  raw = String(raw).replace(/```json/gi, '').replace(/```/g, '').trim();\n  var a = null;\n  try { a = JSON.parse(raw); } catch (e) {\n    var m = /\\{[\\s\\S]*\\}/.exec(raw);\n    if (m) { try { a = JSON.parse(m[0]); } catch (e2) { a = null; } }\n  }\n  if (!a || typeof a !== 'object') return { ok: false, error: 'bad_plan' };\n  return { ok: true, model: model, action: a };\n}\n\nfunction aiStatus_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  return {\n    ok: true,\n    hasKey: !!aiKey_(),\n    model: aiKey_() ? aiModel_() : '',\n    used: aiUsed_(),\n    limit: AI_MAX_PER_DAY,\n    admin: !!me.isAdmin,\n    ai: aiAllowed_(me),\n    stored: String(aiProps_().getProperty('AI_MODEL') || ''),\n    lastAnswered: String(aiProps_().getProperty('AI_MODEL_LAST') || ''),\n    lastModel: String(metaGet_('ai_model_last', '') || ''),\n    lastAt: String(metaGet_('ai_model_at', '') || ''),\n    lastError: String(metaGet_('ai_model_last_error', '') || '')\n  };\n}\n\nfunction aiSetKey_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!me.isAdmin) return { ok: false, error: 'not_admin' };\n  var k = String(req.apiKey || '').replace(/\\s+/g, '');\n  if (!k) {\n    aiProps_().deleteProperty('AI_KEY');\n    aiProps_().deleteProperty('AI_MODEL');\n    return { ok: true, hasKey: false };\n  }\n  if (k.length < 20 || k.length > 200 || !/^[A-Za-z0-9_\\-]+$/.test(k)) return { ok: false, error: 'bad_key' };\n  var list = aiListModels_(k);\n  if (list.error) {\n    if (list.error === 400 || list.error === 401 || list.error === 403) return { ok: false, error: 'key_rejected' };\n    return { ok: false, error: 'google_unreachable', code: list.error };\n  }\n  var pick = aiPickModel_(list.models) || AI_DEFAULT_MODEL;\n  aiProps_().setProperty('AI_KEY', k);\n  aiProps_().setProperty('AI_MODEL', pick);\n  return { ok: true, hasKey: true, model: pick };\n}\n\n/* لو جوجل قالت «مشغول» بنجرب موديل تاني بدل ما نقول للمدرس فشل */\nfunction aiCallBusy_(key, mode, data, mime, first) {\n  var list = AI_CHAIN;\n  var out = first;\n  for (var i = 0; i < list.length; i++) {\n    var m = String(list[i] || '');\n    if (!m || m === aiModel_()) continue;\n    out = aiCall_(key, m, mode, data, mime);\n    if (out.ok) { try { aiProps_().setProperty('AI_MODEL_LAST', m); } catch (e1) {} return out; }\n    if (out.error === 'key_rejected' || out.error === 'no_perm') return out;\n  }\n  return out;\n}\n\n/* نفس فكرة aiCallBusy_ بس لكلام حر (aiPlan) */\nfunction aiPlanBusy_(key, text, hint, first) {\n  var list = AI_CHAIN;\n  var out = first;\n  var n = 1;\n  aiTriesReset_();\n  aiTry_(n, aiModel_(), first);\n  for (var i = 0; i < list.length; i++) {\n    var m = String(list[i] || '');\n    if (!m || m === aiModel_()) continue;\n    n++;\n    out = aiPlanCall_(key, m, text, hint);\n    aiTry_(n, m, out);\n    if (out.ok) { try { aiProps_().setProperty('AI_MODEL_LAST', m); } catch (e2) {} return out; }\n    /* المفتاح نفسه مرفوض: مفيش فايدة من موديل تاني */\n    if (out.error === 'key_rejected' || out.error === 'no_perm') return out;\n    /* أي رفض تاني للموديل (مش موجود، مش متاح، 400، حصة، مشغول، رد فاضي) = جرّب اللي بعده */\n  }\n  return out;\n}\n\nfunction aiRead_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!aiAllowed_(me)) return { ok: false, error: 'no_ai_access' };\n  var key = aiKey_();\n  if (!key) return { ok: false, error: 'no_key' };\n  var used = aiUsed_();\n  if (used >= AI_MAX_PER_DAY) return { ok: false, error: 'daily_limit', limit: AI_MAX_PER_DAY };\n  var mode = String(req.mode || 'students') === 'grades' ? 'grades' : 'students';\n  var data = String(req.image || '');\n  if (data.indexOf(',') >= 0 && data.indexOf('base64') >= 0) data = data.slice(data.indexOf(',') + 1);\n  if (data.length < 2000) return { ok: false, error: 'image_too_small' };\n  if (data.length > 9000000) return { ok: false, error: 'image_too_big' };\n  var mime = String(req.mime || 'image/jpeg');\n  if (!/^image\\/(jpeg|png|webp)$/.test(mime)) mime = 'image/jpeg';\n\n  var out = aiCall_(key, aiModel_(), mode, data, mime);\n  if (!out.ok && out.error !== 'key_rejected' && out.error !== 'no_perm') {\n    out = aiCallBusy_(key, mode, data, mime, out);\n  }\n  if (!out.ok) { aiNote_('', out.error || 'failed'); return out; }\n  aiBump_();\n  aiNote_(out.model, '');\n  return { ok: true, model: out.model, text: out.text, used: aiUsed_(), limit: AI_MAX_PER_DAY };\n}\n"
  /* زر «انسخ كود السيرفر» في شاشة المساعد بيقرا window.GATEWAY */
  try { window.GATEWAY = GATEWAY; } catch (e) {}
  var busy = false;
  var busyAt = 0;

  /* ---------------------------------------------------------------- helpers */
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  function b64(buf) {
    var x = new Uint8Array(buf), s = '';
    for (var i = 0; i < x.length; i++) s += String.fromCharCode(x[i]);
    return btoa(s);
  }
  function unb64(str) {
    var s = atob(str), x = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) x[i] = s.charCodeAt(i);
    return x;
  }
  var canZip = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

  function pack(text) {
    if (!canZip) return Promise.resolve('j:' + text);
    try {
      var blob = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Response(blob).arrayBuffer().then(function (ab) { return 'z:' + b64(ab); });
    } catch (e) { return Promise.resolve('j:' + text); }
  }
  function unpack(str) {
    if (!str) return Promise.resolve('');
    if (str.slice(0, 2) === 'j:') return Promise.resolve(str.slice(2));
    if (str.slice(0, 2) !== 'z:') return Promise.resolve(str);
    if (!canZip) return Promise.reject(new Error('no-zip'));
    try {
      var blob = new Blob([unb64(str.slice(2))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(blob).text();
    } catch (e) { return Promise.reject(e); }
  }

  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (d) {
      var x = new Uint8Array(d), out = '';
      for (var i = 0; i < x.length; i++) out += ('0' + x[i].toString(16)).slice(-2);
      return out;
    });
  }

  function newKey() {
    var k = new Uint8Array(32);
    crypto.getRandomValues(k);
    return b64(k).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /* ---- كلمة سر المالك: PBKDF2 على الجهاز، والسيرفر بيطابق البصمة بس ---- */
  function hexOf(buf) {
    var x = new Uint8Array(buf), out = '';
    for (var i = 0; i < x.length; i++) out += ('0' + x[i].toString(16)).slice(-2);
    return out;
  }
  function bytesOfHex(h) {
    var str = String(h || ''), out = new Uint8Array(str.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(str.substr(i * 2, 2), 16);
    return out;
  }
  /* ------------------------------------------------------------------ قفل الجهاز
     القفل بيتخزن على الجهاز نفسه بالهاش ده بالظبط (نفس اللي شاشة القفل بتحسبه)،
     فجهاز المساعد اللي عمل كلمة سر بيقفل بكلمته هو — وكلمة سر صاحب المنصة مش بتفتحه. */
  function lockDc(s) {
    var x = 3735928559, t = 1103547991, r = 'scorpion:' + s, i, o;
    function im(a, b) { return Math.imul ? Math.imul(a, b) : (((a | 0) * (b | 0)) | 0); }
    for (i = 0; i < r.length; i++) {
      o = r.charCodeAt(i);
      x = im(x ^ o, 2654435761);
      t = im(t ^ o, 1597334677);
    }
    x = im(x ^ (x >>> 16), 2246822507) ^ im(t ^ (t >>> 13), 3266489909);
    t = im(t ^ (t >>> 16), 2246822507) ^ im(x ^ (x >>> 13), 3266489909);
    return (4294967296 * (2097151 & t) + (x >>> 0)).toString(36);
  }
  function lockDigits(s) {
    return String(s).replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 1632); })
                    .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 1776); });
  }
  /* جهاز مساعد: القفل بقى كلمة السر بتاعته. جهاز المالك مبيتلمسش. */
  function lockToDevicePw(pw) {
    try {
      var c = cfg();
      if (!c || c.admin !== false) return;
      localStorage.setItem('sc-lock.v1', JSON.stringify(lockDc(lockDigits(String(pw).trim()))));
    } catch (e) {}
  }

  function newSalt() {
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return hexOf(b);
  }
  /* كلمة السر -> ٦٤ حرف hex. ١٥٠ ألف تكرار: بطيئة على اللي بيخمن، سريعة على المالك. */
  function pwHash(pw, saltHex, iter) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(String(pw)), { name: 'PBKDF2' }, false, ['deriveBits'])
      .then(function (k) {
        return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytesOfHex(saltHex), iterations: iter || 150000, hash: 'SHA-256' }, k, 256);
      })
      .then(hexOf);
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

  function rowFp(row) {
    /* بصمة الطالب من الحقول اللي بتعرفه، مش من الـsid */
    return JSON.stringify([row[1], row[2], row[15], row[9], row[4], row[3], row[14], row[5]]);
  }

  function newSid() {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* ------------------------------------------------------------ local rows */
  function readRows() {
    var storeRead = null;
    try {
      if (window.OmdaStore && window.OmdaStore.active && window.OmdaStore.active()) {
        storeRead = window.OmdaStore.load().then(function (r) { return (r && r.rows) || []; });
      }
    } catch (e0) { storeRead = null; }
    var old = readOldStores();
    if (storeRead) return storeRead.then(function (rr) { return (rr && rr.length) ? rr : old; });
    return old;
  }

  /* ملفات v4 والنسخ القديمة: بتتقرا لما المخزن يبقى فاضي، عشان العدد
     والقايمة والمزامنة ما يقولوش صفر وفيه طلبة. */
  function readOldStores() {
    var jobs = CHUNK.map(function (k) {
      var raw = localStorage.getItem(k);
      if (!raw) return Promise.resolve([]);
      var val;
      try { val = JSON.parse(raw); } catch (e) { val = raw; }
      return unpack(String(val || '')).then(function (txt) {
        if (!txt) return [];
        try { var arr = JSON.parse(txt); return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
      }).catch(function () { return []; });
    });
    return Promise.all(jobs).then(function (parts) {
      var out = [];
      parts.forEach(function (p) { out = out.concat(p); });
      if (out.length) return out;
      var legacy = ['sc-students.v3.0', 'sc-students.v3.1', 'sc-students.v3.2', 'sc-students.v3.3', 'sc-students.v2'];
      var o2 = [];
      for (var li = 0; li < legacy.length; li++) {
        var raw2 = null;
        try { raw2 = localStorage.getItem(legacy[li]); } catch (e5) { raw2 = null; }
        if (!raw2) continue;
        try { var a2 = JSON.parse(raw2); if (Array.isArray(a2) && a2.length) o2 = o2.concat(a2); } catch (e6) {}
      }
      return o2;
    });
  }

  function packChunks(rows) {
    var out = [], i = 0;
    function step() {
      if (i >= rows.length) {
        while (out.length < CHUNK.length) out.push('');
        return Promise.resolve(out);
      }
      if (out.length >= CHUNK.length) return Promise.resolve(null);
      var left = rows.length - i;
      var slots = CHUNK.length - out.length;
      var take = Math.ceil(left / slots);
      function tryTake(n) {
        return pack(JSON.stringify(rows.slice(i, i + n))).then(function (enc) {
          if (enc.length > MAX_CHUNK && n > 1) return tryTake(Math.ceil(n / 2));
          if (enc.length > MAX_CHUNK) return null;
          out.push(enc); i += n; return step();
        });
      }
      return tryTake(take);
    }
    return step();
  }

  function writeRows(rows) {
    try {
      if (window.OmdaStore && window.OmdaStore.active && window.OmdaStore.active()) {
        return window.OmdaStore.saveAll(rows).then(function (r) { return !!(r && r.ok); });
      }
    } catch (e0) {}
    return packChunks(rows).then(function (chunks) {
      if (!chunks) return false;
      for (var i = 0; i < CHUNK.length; i++) {
        try { localStorage.setItem(CHUNK[i], JSON.stringify(chunks[i] || '')); } catch (e) { return false; }
      }
      return true;
    });
  }

  /* بيمسح المخزنين مع بعض: المخزن الجديد (OmdaStore) والملفات القديمة.
     بعد مسح شامل أو تنضيف من السيرفر، مفيش نسخة قديمة تفضل وتغلّط عدّاد
     أو ترجّع طلبة اتمسحوا. */
  function clearAllStores() {
    var jobs = [];
    /* النسخ القديمة كمان: sc-students.v2 و sc-students.v3.x — التطبيق بيرجع
       ليها لما ملفات v4 تبقى فاضية، فلو فضلت فيها طلبة العدّاد بيفضل يقول ١٥٠. */
    try {
      var kill = [], k;
      for (var i0 = 0; i0 < localStorage.length; i0++) {
        k = localStorage.key(i0);
        if (k && k.indexOf('sc-students.') === 0) kill.push(k);
      }
      for (var j0 = 0; j0 < kill.length; j0++) { try { localStorage.removeItem(kill[j0]); } catch (e3) {} }
    } catch (e4) {}
    /* المخزن الجديد بيمسح اللي يعرفه من فهرسه — فلازم نقراه الأول، وإلا
       saveAll([]) مبيشيلش حاجة وسكّان الشاشة يفضلوا ١٥٠. */
    try {
      if (window.OmdaStore && window.OmdaStore.saveAll) {
        jobs.push(Promise.resolve(window.OmdaStore.load ? window.OmdaStore.load() : null)
          .then(function () { window.__omdaAllowEmptySave = true; return window.OmdaStore.saveAll([]); })
          .then(function (r) { window.__omdaAllowEmptySave = false; return r; }, function (e) { window.__omdaAllowEmptySave = false; throw e; })
          .catch(function () { return false; }));
      }
    } catch (e0) {}
    try {
      jobs.push(packChunks([]).then(function (chunks) {
        if (!chunks) return false;
        for (var i = 0; i < CHUNK.length; i++) {
          try { localStorage.setItem(CHUNK[i], JSON.stringify(chunks[i] || '')); } catch (e) { return false; }
        }
        return true;
      }).catch(function () { return false; }));
    } catch (e1) {}
    return Promise.all(jobs).then(function () { return true; });
  }

  /* -------------------------------------------------------------- transport */
  function cfg() { return lsGet(CFG_KEY, null); }
  function saveCfg(c) { lsSet(CFG_KEY, c); }

  function post(body, url) {
    var target = url || (cfg() && cfg().url);
    if (!target) return Promise.reject(new Error('no-url'));
    /* مهلة: لو الطلب اتعلق على شبكة وحشة، مايمسكش المزامنة للأبد */
    var opt = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    };
    var ctl = null, to = 0;
    try {
      if (typeof AbortController === 'function') { ctl = new AbortController(); opt.signal = ctl.signal; }
    } catch (e) { ctl = null; }
    if (ctl) to = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 25000);
    function done() { if (to) { clearTimeout(to); to = 0; } }
    return fetch(target, opt).then(function (r) { done(); return r.json(); }, function (e) { done(); throw e; });
  }

  function authed(body) {
    var c = cfg();
    if (!c || !c.deviceId || !c.key) return Promise.reject(new Error('not-paired'));
    body.device = c.deviceId;
    body.key = c.key;
    return post(body);
  }

  /* ------------------------------------------------------------------- sync */
  function ar0(n) {
    return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[Number(d)]; });
  }

  /* الثواني بمنزلة عشرية واحدة وبفاصلة عربية */
  function arSec(ms) {
    return ar0((Math.max(0, ms || 0) / 1000).toFixed(1)).replace('.', '٫');
  }

  /* النسخ القديمة: قراءة ومسح */
  function readLegacyRows() {
    var legacy = ['sc-students.v3.0', 'sc-students.v3.1', 'sc-students.v3.2', 'sc-students.v3.3', 'sc-students.v2'];
    var out = [];
    for (var i = 0; i < legacy.length; i++) {
      var raw = null;
      try { raw = localStorage.getItem(legacy[i]); } catch (e) { raw = null; }
      if (!raw) continue;
      try { var arr = JSON.parse(raw); if (Array.isArray(arr) && arr.length) out = out.concat(arr); } catch (e2) {}
    }
    return out;
  }
  function dropLegacyRows() {
    var legacy = ['sc-students.v3.0', 'sc-students.v3.1', 'sc-students.v3.2', 'sc-students.v3.3', 'sc-students.v2'];
    for (var i = 0; i < legacy.length; i++) { try { localStorage.removeItem(legacy[i]); } catch (e) {} }
  }
  /* المخزن الحقيقي بس — من غير أي رجوع للنسخ القديمة. مهم: القارئ العادي
     بيرجع صفوف القديم لو المخزن فاضي، فلو استخدمنا هنا كان الترحيل هيفتكر
     إن الصفوف اتحفظت وهي لسه في القديم، وبعدها يمسحها. */
  function readStoreRows() {
    try {
      if (window.OmdaStore && window.OmdaStore.active && window.OmdaStore.active() && window.OmdaStore.load) {
        return Promise.resolve(window.OmdaStore.load()).then(function (r) { return (r && r.rows) || []; }).catch(function () { return []; });
      }
    } catch (e0) {}
    var jobs = CHUNK.map(function (k) {
      var raw = null;
      try { raw = localStorage.getItem(k); } catch (e1) { raw = null; }
      if (!raw) return Promise.resolve([]);
      var val;
      try { val = JSON.parse(raw); } catch (e2) { val = raw; }
      return unpack(String(val || '')).then(function (txt) {
        if (!txt) return [];
        try { var arr = JSON.parse(txt); return Array.isArray(arr) ? arr : []; } catch (e3) { return []; }
      }).catch(function () { return []; });
    });
    return Promise.all(jobs).then(function (parts) {
      var out = [];
      parts.forEach(function (x) { out = out.concat(x); });
      return out;
    });
  }
  /* ترحيل مرة واحدة: اللي في النسخ القديمة بيتحول للمخزن، وبعد ما نتأكد
     إنه بقى فيه فعلًا بنمسح القديم. لو الكتابة فشلت، القديم بيفضل مكانه. */
  function ensureMigrated() {
    return readStoreRows().then(function (rows) {
      if (rows && rows.length) { dropLegacyRows(); return { ok: true, why: 'have', n: rows.length }; }
      var legacy = readLegacyRows();
      if (!legacy.length) return { ok: true, why: 'empty' };
      return writeRows(legacy).then(function (ok) {
        if (!ok) return { ok: false, why: 'write-failed', n: legacy.length };
        return readStoreRows().then(function (back) {
          if (!back || !back.length) return { ok: false, why: 'not-stored', n: legacy.length };
          dropLegacyRows();
          return { ok: true, why: 'legacy', n: back.length };
        });
      });
    }).catch(function () { return { ok: false, why: 'failed' }; });
  }

  function syncOnce() {
    var c = cfg();
    if (!c || !c.deviceId || !c.key || !c.url) return Promise.resolve({ skipped: 'not-configured' });
    /* لو مزامنة علقت أكتر من ٤٥ ثانية، مسموح نبدأ واحدة جديدة بدالها */
    if (busy && (Date.now() - busyAt) < 45000) return Promise.resolve({ skipped: 'busy' });
    busy = true;
    busyAt = Date.now();
    return ensureMigrated().then(function (m) {
      /* لو الترحيل فشل، الصفوف لسه في القديم والمخزن فاضي — أي مزامنة هنا
         معناها تنضيف يمسحها. بنقف لحد ما الترحيل ينجح. */
      if (m && m.ok === false) { busy = false; return { skipped: 'migrate-failed', why: m.why }; }
      return doSync();
    }).catch(function (e) { busy = false; throw e; });
  }

  function doSync() {
    var c = cfg();
    var ts = lsGet(TS_KEY, {});
    var now = Date.now();
    var t0 = now;
    var rows, manifest = [], byId = {}, dirty = {};

    return readRows().then(function (list) {
      rows = list;
      var changed = false;
      var ids = lsGet(IDS_KEY, {});
      rows.forEach(function (row) {
        if (!Array.isArray(row)) return;
        var fp = rowFp(row);
        if (!row[22]) {
          /* التطبيق نفسه بيعمل sid؛ لو شفناه قبل كده نستخدمه هو، ومش نعمل واحد تاني
             لنفس الطالب عشان مايتسجلش مرتين على السيرفر */
          row[22] = ids[fp] || newSid();
          changed = true;
        }
        ids[fp] = row[22];
        byId[row[22]] = row;
      });
      lsSet(IDS_KEY, ids);
      var jobs = rows.map(function (row) {
        var sid = row[22];
        var json = JSON.stringify(row);
        return sha256(json).then(function (h) {
          if (ts[sid] !== h) { ts[sid] = h; dirty[sid] = true; /* تغير محلي لازم يترفع */ }
          manifest.push({ sid: sid, h: h, t: ts[sid + ':t'] || 0 });
        });
      });
      return Promise.all(jobs).then(function () { return changed; });
    }).then(function (changed) {
      return authed({ action: 'sync', since: c.since || 0, local: manifest }).then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'sync-failed');
        var serverRows = {};
        (res.pull || []).forEach(function (r) { serverRows[r.sid] = r; });
        var rejectedSids = (res.rejects || []).map(function (r) { return r.sid; });

        /* اللي السيرفر محتاجه مننا */
        var need = {};
        (res.need || []).forEach(function (sid) { need[sid] = true; });

        /* تعارض بنفس التوقيت: نحتفظ بنسختنا كنسخة متعارضة، ونجيب نسخة السيرفر */
        var conflicts = lsGet(CONF_KEY, []);
        (res.rejects || []).forEach(function (r) {
          var local = byId[r.sid];
          if (!local) return;
          conflicts.unshift({ sid: r.sid, t: r.t, at: new Date().toISOString(), json: JSON.stringify(local) });
          if (conflicts.length > 40) conflicts.length = 40;
          need[r.sid] = false;
        });

        /* الصفوف اللي اتغيرت على الجهاز ده لازم تترفع. من غير كده الدفع
           والحضور يفضلوا على الجهاز لوحده وميوصلوش للسيرفر ولا لجهاز تاني. */
        var pushSet = {};
        Object.keys(dirty).forEach(function (sid) {
          var s0 = serverRows[sid], loc = byId[sid];
          if (s0 && Number(s0.t || 0) > (ts[sid + ':t'] || 0)) {
            /* السيرفر أحدث من اللي إحنا عارفينه: بناخد نسخته وبنسدّ الحقول
               الفاضية من نسختنا، وبعدين نرفع المدمج — مش بنرمي تغييرنا. */
            if (!loc) return;
            var srv = null;
            try { srv = JSON.parse(s0.json); } catch (e) { srv = null; }
            if (!Array.isArray(srv)) return;
            var out0 = srv.slice();
            for (var q = 0; q < out0.length; q++) {
              if (String(out0[q] == null ? '' : out0[q]).trim() === '' && String(loc[q] == null ? '' : loc[q]).trim() !== '') out0[q] = loc[q];
            }
            out0[22] = sid; out0[23] = s0.del || '';
            byId[sid] = out0;
            changed = true;
          }
          need[sid] = true;
          pushSet[sid] = true;
        });


        function merge() {
        /* دمج اللي جاي من السيرفر */
        var merged = rows.slice();
        var index = {};
        merged.forEach(function (row, i) { if (Array.isArray(row) && row[22]) index[row[22]] = i; });
        var pulled = 0;
        var addedRows = [];
        Object.keys(serverRows).forEach(function (sid) {
          if (pushSet[sid]) { /* بنرفع نسختنا (أو المدمجة)، فمش بنستبدلها بنسخة السيرفر */
            if (index[sid] !== undefined && byId[sid]) merged[index[sid]] = byId[sid];
            return;
          }
          var s = serverRows[sid];
          var localT = ts[sid + ':t'] || 0;
          if (s.t < localT && index[sid] !== undefined) return; /* نسختنا أحدث، هترفع */
          /* صف عليه علامة حذف على السيرفر: الطالب ده مش موجود. بنحط العلامة على
             نسختنا المحلية (بدل ما نسيبها حيّة) عشان تختفي من الشاشة والعدد.
             صف الحذف نفسه json فاضي مش مصفوفة، وده اللي كان بيرجّع الطالب حيّ. */
          if (s.del) {
            if (index[sid] !== undefined) {
              var lr = merged[index[sid]];
              if (Array.isArray(lr)) {
                var cp = lr.slice();
                cp[23] = s.del;
                merged[index[sid]] = cp;
                byId[sid] = cp;
                changed = true;
                ts[sid + ':t'] = s.t;
                pulled++;
              }
            }
            return;
          }
          var row;
          try { row = JSON.parse(s.json); } catch (e) { return; }
          if (!Array.isArray(row)) return;
          row[22] = sid;
          row[23] = s.del || '';
          if (index[sid] === undefined) { merged.push(row); index[sid] = merged.length - 1; addedRows.push(row); }
          else merged[index[sid]] = row;
          ts[sid] = s.json ? null : ts[sid];
          ts[sid + ':t'] = s.t;
          pulled++;
        });

        var pushRows = [];
        Object.keys(need).forEach(function (sid) {
          if (!need[sid]) return;
          var row = byId[sid];
          if (!row) return;
          var t = Math.max(now, (ts[sid + ':t'] || 0) + 1);
          pushRows.push({ sid: sid, json: JSON.stringify(row), t: t, del: row[23] || '' });
        });

        /* السيرفر فاضي تمامًا (مفيش أي صف) والجهاز لسه شايل طلبة: الصفوف دي
           مش موجودة على السيرفر، فبتتشال من الجهاز من غير أي زرار. مش بنعمل
           كده لو فيه أي تغيير محلي مستني يترفع — شغل الأوفلاين مبيتضيعش. */
        var pruned = 0;
        /* البوابة الحالية بترجّع serverRows أصلًا، فالتنضيف بيشتغل من غير أي تحديث
           للسيرفر. pruneAll بييجي من البوابة الجديدة لما تتنشر. */
        var serverEmpty = !!res.pruneAll || Number(res.serverRows) === 0;
        /* التنضيف بيمسح صفوف مش على السيرفر — فممنوع يشتغل وفيه أي صف
           محلي لسه ما اترفعش (مالوش وقت سيرفر). من غير الشرط ده، طالب
           لسه مضاف بيتمسح قبل ما يوصل السيرفر. */
        var localOnly = 0;
        for (var pi = 0; pi < pushRows.length; pi++) { if (!ts[pushRows[pi].sid + ':t']) localOnly++; }
        var legacyLeft = 0;
        try {
          var lk = ['sc-students.v3.0', 'sc-students.v3.1', 'sc-students.v3.2', 'sc-students.v3.3', 'sc-students.v2'];
          for (var li = 0; li < lk.length; li++) {
            var lraw = localStorage.getItem(lk[li]);
            if (!lraw) continue;
            try { var larr = JSON.parse(lraw); if (Array.isArray(larr) && larr.length) legacyLeft += larr.length; } catch (eL) {}
          }
        } catch (eL2) {}
        /* شغل المساعد اللي بيتعمل من غير نت: أي صف اتغير على الجهاز ولسه ما
           وصلش السيرفر (بصمته مختلفة عن آخر واحدة اترفعت) معناه إن فيه شغل
           حقيقي هنا. التنضيف ممنوع يمسحه، حتى لو السيرفر بقى فاضي. */
        var dirtyCount = 0;
        try { dirtyCount = Object.keys(dirty).length; } catch (eD) { dirtyCount = 0; }
        var canPrune = serverEmpty && !localOnly && !legacyLeft && !dirtyCount && (Number(c.since || 0) > 0 || !!c.lastSync);
        if (canPrune) {
          /* السيرفر فاضي تمامًا: مفيش حاجة المفروض تفضل على الجهاز. بنمسح كل
             المخازن (حتى لو القارئ اللي هنا شايف صفر) عشان مفيش عدّاد يفضل
             يقول ١٥٠. بنمنع الدفع كمان، وإلا كنا رجّعنا الصفوف للسيرفر. */
          pruned = merged.length;
          merged.length = 0;
          addedRows.length = 0;
          pushRows.length = 0;
          changed = true;
          var prunedRev = '';
          try { prunedRev = localStorage.getItem('omda-pruned.v1') || ''; } catch (e6) {}
          if (String(prunedRev) !== String(res.rev)) {
            try { localStorage.setItem('omda-pruned.v1', String(res.rev)); } catch (e7) {}
            setTimeout(function () {
              try { clearAllStores(); } catch (e8) {}
              setTimeout(function () { try { location.reload(); } catch (e9) {} }, 500);
            }, 0);
          }
        }
        var out = { pulled: pulled, pushed: 0, conflicts: (res.rejects || []).length, changed: changed || pulled > 0 };
        if (pruned) out.pruned = pruned;
        var chain = Promise.resolve({ rev: res.rev });
        if (pushRows.length) {
          /* البوابة بترفض أكتر من ٤٠٠ سطر في الطلب الواحد، فبنرفع على دفعات */
          var batches = [];
          for (var bi = 0; bi < pushRows.length; bi += 400) batches.push(pushRows.slice(bi, bi + 400));
          chain = batches.reduce(function (prev, batch) {
            return prev.then(function (acc) {
              return authed({ action: 'push', rows: batch }).then(function (pr) {
                /* النجاح = السيرفر قال إنه كتب الصفوف. ok لوحده مش كفاية:
                   ممكن يرجع ok ومطبقش حاجة، وده اللي كان بيخلي الشاشة تقول «تم». */
                if (pr && pr.ok) {
                  var applied = Number(pr.applied || 0);
                  var rejN = (pr.rejects || []).length;
                  out.pushed = (out.pushed || 0) + applied;
                  out.sent = (out.sent || 0) + batch.length;
                  if (rejN) out.rejected = (out.rejected || 0) + rejN;
                  if (applied < batch.length) out.short = (out.short || 0) + (batch.length - applied);
                  batch.forEach(function (r) { ts[r.sid + ':t'] = r.t; });
                  return { rev: pr.rev || acc.rev, rejected: pr.rejects || [] };
                }
                out.sent = (out.sent || 0) + batch.length;
                out.short = (out.short || 0) + batch.length;
                return { rev: acc.rev, failed: true };
              });
            });
          }, Promise.resolve({ rev: res.rev }));
        }
        return chain.then(function (after) {
          if (out.sent && out.pushed < out.sent) out.failed = true;
          lsSet(TS_KEY, ts);
          lsSet(CONF_KEY, conflicts);
          var next = cfg();
          next.since = after.rev || res.rev || 0;
          next.lastSync = new Date().toISOString();
          next.serverCount = res.serverCount || 0;
          saveCfg(next);
          if (!out.changed) return out;
          /* الصفوف اللي جت من السيرفر ومش في ذاكرة الصفحة: بنسجلها هنا عشان
             أي حفظ من التطبيق قبل الريفريش ما يمسحهاش من المخزن. */
          try {
            if (addedRows.length) window.__omdaPulledRows = (window.__omdaPulledRows || []).concat(addedRows);
          } catch (e) {}
          return writeRows(merged).then(function (ok) {
            out.written = ok;
            if (pruned) {
              try { clearAllStores(); } catch (e2) {}
              /* الشاشة لازم تتبني تاني من نفس المصدر، وإلا العدّاد يفضل على القديم */
              setTimeout(function () { try { location.reload(); } catch (e5) {} }, 900);
            }
            /* ريفريش بس لما حاجة نزلت من السيرفر. لو إحنا اللي رفعنا بس،
               الصفحة عندها البيانات أصلاً والريفريش بيضيّع ثانية أو اتنين. */
            if (ok && (out.pulled > 0 || out.pruned)) out.reload = true;
            return out;
          });
        });
        }
        if (!rejectedSids.length) return merge();
        return authed({ action: 'sync', since: c.since || 0, local: [], want: rejectedSids }).then(function (r2) {
          ((r2 && r2.pull) || []).forEach(function (r) { serverRows[r.sid] = r; });
          return merge();
        });
      });
    }).then(function (out) { busy = false; if (out && !out.skipped) out.ms = Date.now() - t0; return out; }, function (err) { busy = false; throw err; });
  }

  /* ---------------------------------------------------------------- pairing */
  function testUrl(url) {
    return post({ action: 'hello' }, url).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || 'bad');
      return r;
    });
  }

  function createVault(url, label) {
    var key = newKey();
    return sha256(key).then(function (verifier) {
      return post({ action: 'enroll', bootstrap: true, label: label || 'جهاز محمد', verifier: verifier }, url);
    }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || 'enroll-failed');
      saveCfg({ url: url, deviceId: r.deviceId, key: key, label: label || 'جهاز محمد', since: 0, lastSync: '', admin: true });
      return r;
    });
  }

  function joinVault(url, code, label) {
    var key = newKey();
    return sha256(key).then(function (verifier) {
      return post({ action: 'enroll', invite: code, label: label || 'جهاز مساعد', verifier: verifier }, url);
    }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || 'enroll-failed');
      saveCfg({ url: url, deviceId: r.deviceId, key: key, label: label || 'جهاز مساعد', since: 0, lastSync: '', admin: false });
      /* الجهاز بقى مربوط من جديد: الرابط مبقاش مطلوب تاني */
      try { localStorage.removeItem('omda-revoked.v1'); } catch (e0) {}
      return r;
    });
  }

  function grantAI(id, on) { return authed({ action: 'aiGrant', id: id, on: on }); }
  function makeInvite() { return authed({ action: 'invite' }); }
  function listDevices() { return authed({ action: 'devices' }); }
  function revokeDevice(id) { return authed({ action: 'revoke', id: id }); }
  function forgetDevice() { try { localStorage.removeItem(CFG_KEY); localStorage.removeItem(TS_KEY); } catch (e) {} }

  /* --------------------------------------------------------------------- UI */
  var root = null, step = 'home';

  function el(tag, attrs, kids) {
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
  }

  var CSS = 'position:fixed;inset:0;z-index:2147483000;background:#061a1d;color:#eaf7f4;' +
    'font-family:inherit;direction:rtl;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:12px';
  var BTN = 'min-height:48px;border-radius:14px;border:1px solid #2dd4bf;background:rgba(45,212,191,.12);' +
    'color:#5eead4;font:inherit;font-weight:700;padding:0 16px;cursor:pointer';
  var BTN2 = BTN + ';background:#14b8a6;color:#04211f';
  var INP = 'min-height:48px;border-radius:12px;border:1px solid #1f5f59;background:#0b2f2d;color:#eaf7f4;' +
    'font:inherit;padding:0 12px;direction:ltr;text-align:left';
  var P = 'margin:0;line-height:1.7;font-size:15px;color:#cfe9e4';
  var H = 'margin:0;font-size:18px;font-weight:800';

  function close() { if (root && root.parentNode) root.parentNode.removeChild(root); root = null; }

  function open() {
    close();
    root = el('div', { style: CSS, dir: 'rtl' });
    document.body.appendChild(root);
    render();
  }

  function note(txt) { return el('p', { style: P, text: txt }); }
  function head(txt, back) {
    var row = el('div', { style: 'display:flex;align-items:center;gap:8px' }, [
      el('button', { style: BTN + ';flex:none', text: '✕', onclick: close }),
      el('h2', { style: H + ';flex:1', text: txt })
    ]);
    if (back) row.insertBefore(el('button', { style: BTN + ';flex:none', text: '‹', onclick: back }), row.firstChild);
    return row;
  }
  function msg(txt, ok) {
    return el('p', { style: P + ';color:' + (ok ? '#5eead4' : '#fca5a5'), text: txt });
  }

  function render() {
    if (!root) return;
    root.innerHTML = '';
    var c = cfg();
    if (!c || !c.url) return renderSetup();
    if (!c.deviceId) return renderSetup();
    return renderHome(c);
  }

  /* جهاز المساعد: يدخل بكود الدعوة بس، من غير ما يعرف حاجة عن Apps Script */
  /* جهاز اتمسحت بياناته: كلمة سر المالك بترجّعه لصفه في الخزنة بمفتاح جديد */
  function renderRecover() {
    root.innerHTML = '';
    root.appendChild(head('رجوع جهاز المالك', render));
    root.appendChild(note('اكتب كلمة سر المالك اللي عملتها من جهازك. لو مفيش كلمة سر متسجلة على الخزنة، مفيش طريق من غير مسح أجهزة الخزنة.'));
    root.appendChild(note('لو اللينك اللي فوق مش معاك: افتح script.google.com من نفس حساب جوجل، افتح مشروع المنصة، ومن «النشر» (Deploy) هتلاقي لينك الـ Web app — انسخه والصقه فوق.'));
    var c = cfg() || {};
    var url = el('input', { style: INP, placeholder: 'https://script.google.com/macros/s/.../exec', value: c.url || DEFAULT_GW });
    root.appendChild(url);
    var pw = el('input', { type: 'password', style: INP + ';direction:rtl;text-align:right', placeholder: 'كلمة سر المالك' });
    root.appendChild(pw);
    var out = el('div');
    root.appendChild(out);
    root.appendChild(el('button', {
      style: BTN2, text: 'ادخل بكلمة السر',
      onclick: function () {
        out.innerHTML = '';
        var u = url.value.trim(), p = pw.value;
        if (!u) { out.appendChild(msg('اكتب رابط السيرفر الأول.', false)); return; }
        if (String(p).length < 6) { out.appendChild(msg('كلمة السر قصيرة.', false)); return; }
        out.appendChild(note('بجرب…'));
        /* كل جهاز عنده كلمته: بنجيب الـ salts، وبنحسب لكل واحد، والسيرفر
           بيطابق مع الصف اللي بصمته هي هي بس. */
        post({ action: 'pwList' }, u).then(function (r) {
          if (r && r.ok && r.rows && r.rows.length) {
            return Promise.all(r.rows.map(function (row) {
              return pwHash(p, row.salt, row.iter).then(function (h) { return { i: row.i, h: h }; });
            })).then(function (hashes) {
              return post({ action: 'pwRecover', hashes: hashes }, u);
            });
          }
          if (r && r.error === 'unknown_action') {
            /* سيرفر قديم: صف المالك بس */
            return post({ action: 'pwSalt' }, u).then(function (r2) {
              if (!r2 || !r2.ok) throw new Error((r2 && r2.error) || 'bad');
              return pwHash(p, r2.salt, r2.iter).then(function (h) {
                return post({ action: 'pwRecover', pw: h }, u);
              }).then(function (r3) {
                /* السيرفر القديم بيرجّع صف المالك بس ومش بيقول admin — الصف ده مالك بطبيعته */
                if (r3 && r3.ok && r3.admin === undefined) r3.admin = true;
                return r3;
              });
            });
          }
          throw new Error((r && r.error) || 'no_password');
        }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || 'bad');
          saveCfg({ url: u, deviceId: r.deviceId, key: r.key, label: r.label || 'جهاز', since: 0, lastSync: '', admin: !!r.admin });
          out.innerHTML = '';
          out.appendChild(msg('رجعت ✓ — بجيب الطلبة من الخزنة.', true));
          setTimeout(function () { render(); syncOnce().catch(function () {}); }, 1800);
        }).catch(function (e) {
          out.innerHTML = '';
          var m = String((e && e.message) || '');
          if (m === 'no_password') {
            out.appendChild(msg('الخزنة دي مفيهاش كلمة سر متسجلة.', false));
            out.appendChild(note('يعني كلمة السر ما اتعملتش قبل المسح. الحل الوحيد دلوقتي: افتح تاب _omda_devices في الشيت وامسح الصفوف اللي تحت العنوان، وبعدها اعمل الخزنة من جديد. طلبة السيرفر (_omda_students) مش هيتمسحوا.'));
          } else if (m === 'wrong') {
            out.appendChild(msg('كلمة السر مش مطابقة.', false));
          } else if (m === 'locked') {
            out.appendChild(msg('محاولات غلط كتير. استنى ربع ساعة وجرب تاني.', false));
          } else if (m === 'revoked') {
            out.appendChild(msg('صف المالك في الخزنة ملغي.', false));
          } else if (m === 'unknown_action') {
            out.appendChild(msg('السيرفر ده قديم — مش عنده طريق الرجوع ده.', false));
            out.appendChild(note('الصق كود السيرفر الجديد من شاشة «مزامنة الأجهزة» وبعدها جرب تاني.'));
          } else {
            out.appendChild(msg('مش عارف أدخل (' + m + ').', false));
          }
        });
      }
    }));
    root.appendChild(el('button', { style: BTN + ';margin-top:10px', text: 'رجوع', onclick: render }));
  }

  /* أول ما الجهاز يتربط: كلمة سر ليه هو، عشان لو بياناته اتمسحت يرجع لوحده */
  function renderJoinPw() {
    root.innerHTML = '';
    root.appendChild(head('كلمة سر الجهاز ده', render));
    root.appendChild(note('الجهاز بقى مربوط ✓. اعمل كلمة سر للجهاز ده — لو بيانات المتصفح اتمسحت، هترجع بيها من غير ما تطلب كود جديد من محمد.'));
    var pw1 = el('input', { type: 'password', style: INP + ';display:block;width:100%;box-sizing:border-box;direction:rtl;text-align:right;margin-top:8px', placeholder: 'كلمة سر الجهاز (٨ حروف على الأقل)' });
    var pw2 = el('input', { type: 'password', style: INP + ';display:block;width:100%;box-sizing:border-box;direction:rtl;text-align:right;margin-top:8px', placeholder: 'اكتبها تاني' });
    var out = el('div');
    root.appendChild(pw1); root.appendChild(pw2);
    root.appendChild(el('button', {
      style: BTN2 + ';display:block;width:100%;margin-top:8px', text: 'احفظ كلمة السر',
      onclick: function () {
        out.innerHTML = '';
        var a = pw1.value, b = pw2.value;
        if (String(a).length < 8) { out.appendChild(msg('٨ حروف على الأقل.', false)); return; }
        if (a !== b) { out.appendChild(msg('الكلمتين مش زي بعض.', false)); return; }
        out.appendChild(note('بحفظ…'));
        var salt = newSalt();
        pwHash(a, salt, 150000).then(function (h) {
          return authed({ action: 'pwSet', salt: salt, pw: h });
        }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || 'bad');
          lockToDevicePw(a);
          out.innerHTML = '';
          out.appendChild(msg('اتحفظت ✓ — من دلوقتي القفل على الجهاز ده بكلمتك دي، وكلمة سر محمد مش هتفتحه.', true));
          setTimeout(function () { render(); }, 1200);
        }).catch(function (e) {
          out.innerHTML = '';
          out.appendChild(msg('مقدرتش أحفظها (' + String((e && e.message) || '') + ').', false));
        });
      }
    }));
    root.appendChild(out);
    root.appendChild(el('button', { style: BTN + ';display:block;width:100%;margin-top:10px', text: 'بعدين', onclick: render }));
  }

  function renderJoin() {
    root.innerHTML = '';
    root.appendChild(head('ربط الجهاز بالخزنة'));
    root.appendChild(note('الصق هنا الرسالة اللي وصلك من جهاز صاحب المنصة — فيها الرابط والكود مع بعض.'));
    var ta = el('textarea', { style: INP + ';min-height:84px;font-size:13px;direction:rtl;text-align:right', placeholder: 'الصق الدعوة هنا' });
    root.appendChild(ta);
    var codeIn = el('input', { style: INP + ';text-align:center;letter-spacing:4px', placeholder: 'أو اكتب الكود لوحده' });
    root.appendChild(codeIn);
    var out = el('div');
    root.appendChild(out);
    root.appendChild(el('button', {
      style: BTN, text: 'ربط الجهاز',
      onclick: function () {
        var text = String(ta.value || '');
        var mm = text.match(/https:\/\/script\.google\.com\/[^\s"'<>]+/i);
        var url = mm ? mm[0] : '';
        if (!url) {
          var mb = text.match(/[A-Za-z0-9+/=]{24,}/g);
          if (mb) { for (var bi = 0; bi < mb.length; bi++) { var du = decUrl(mb[bi]); if (/^https:\/\//i.test(du)) { url = du; break; } } }
        }
        var code = String(codeIn.value || '').trim().toUpperCase();
        if (!code) {
          var mc = text.match(/\b[A-Za-z0-9]{6,8}\b/g);
          if (mc && mc.length) code = String(mc[mc.length - 1]).toUpperCase();
        }
        out.innerHTML = '';
        if (!url) { out.appendChild(msg('مفيش رابط في الرسالة. اطلب من صاحب المنصة يبعتلك الدعوة تاني من شاشة المزامنة عنده.', false)); return; }
        if (!code) { out.appendChild(msg('مفيش كود في الرسالة. اكتب الكود اللي في آخرها في الخانة التانية.', false)); return; }
        out.appendChild(note('بجرّب الرابط…'));
        testUrl(url).then(function () {
          out.innerHTML = ''; out.appendChild(note('بدخل بالكود…'));
          return joinVault(url, code, 'جهاز مساعد');
        }).then(function () {
          out.innerHTML = ''; out.appendChild(msg('تم. الجهاز ده بقى مربوط، وهيشوف الطلبة ويسجل حضور وواجب ودرجات ومدفوعات.', true));
          setTimeout(function () { renderJoinPw(); }, 900);
        }).catch(function (e) {
          out.innerHTML = '';
          var m3 = { invite_required: 'الكود مطلوب.', invite_invalid: 'الكود مش صح أو مستعمل.', invite_expired: 'الكود قديم — هات كود جديد من جهاز صاحب المنصة.' };
          out.appendChild(msg(m3[e.message] || ('مقدرتش أربط الجهاز (' + e.message + ').'), false));
        });
      }
    }));
    root.appendChild(el('button', { style: BTN2, text: 'رجوع', onclick: function () { render(); } }));
  }

  function renderSetup() {
    root.appendChild(head('مزامنة الأجهزة'));
    root.appendChild(el('button', {
      style: BTN2 + ';margin-bottom:12px',
      text: 'الجهاز ده كان فيه بياناتي — الدخول بكلمة السر',
      onclick: function () { renderRecover(); }
    }));
    root.appendChild(note('لو بيانات المتصفح اتمسحت من الجهاز ده، كلمة سر المالك بترجّعه لنفس الخزنة ولنفس الطلبة. مفيش حاجة بتتمسح من السيرفر.'));
    /* ده اللي المساعد بيدوس عليه: كود الدعوة بس، من غير خطوات السيرفر */
    root.appendChild(el('button', {
      style: BTN2 + ';margin-bottom:12px',
      text: 'عندي كود دعوة — أربط الجهاز ده',
      onclick: function () { renderJoin(); }
    }));
    root.appendChild(note('لو جهازك جديد ومحمد بعتلك دعوة، دوس الزرار ده والصق الرسالة. مش محتاج تعمل سيرفر ولا تعرف حاجة عن Apps Script.'));
    var c = cfg() || {};
    root.appendChild(note('الخطوة ١ من ٣: الرابط'));
    root.appendChild(note('مش محتاج شيت ولا تطبيق Sheets. افتح script.google.com من كروم، اعمل مشروع جديد، الصق الكود اللي هتنسخه من الزرار اللي تحت، احفظه، وانشره كـ Web app. وبعدها الصق اللينك هنا.'));
    root.appendChild(note('قبل اللصق: في المحرر اختار الكل (Select all) وامسح أي كود قديم الأول، وبعدها الصق. آخر سطر لازم يكون }. ولو شاشة المساعد الذكي قالتلك «السيرفر قديم» يبقى اللصق مش كامل.'));
    var copyOut = el('div');
    root.appendChild(el('button', {
      style: BTN2, text: 'انسخ كود السيرفر',
      onclick: function () {
        copyOut.innerHTML = '';
        copyText(GATEWAY).then(function () {
          copyOut.appendChild(msg('اتنسخ ✓ — الصقه في محرر Apps Script.', true));
        }).catch(function () {
          copyOut.appendChild(msg('مقدرتش أنسخ لوحدي. افتح اللينك اللي تحت وانسخ الكود بإيدك.', false));
        });
      }
    }));
    root.appendChild(note('الكود ده مش سر، ومفتاح جهازك مابيطلعش من الموبايل ومش بيتكتب في أي مكان.'));
    root.appendChild(copyOut);
    var url = el('input', { style: INP, placeholder: 'https://script.google.com/macros/s/.../exec', value: c.url || '' });
    root.appendChild(url);
    var out = el('div');
    root.appendChild(out);
    root.appendChild(el('button', {
      style: BTN2, text: 'اتأكد من الرابط',
      onclick: function () {
        out.innerHTML = '';
        out.appendChild(note('بجرّب…'));
        testUrl(url.value.trim()).then(function (r) {
          out.innerHTML = '';
          var next = cfg() || {};
          next.url = url.value.trim();
          if (r.store) next.store = r.store;
          saveCfg(next);
          out.appendChild(msg(r.hasVault ? 'الرابط شغال، والخزنة موجودة. كمّل للخطوة ٢.' : 'الرابط شغال، ودي أول مرة. كمّل للخطوة ٢.', true));
          setTimeout(render, 900);
        }).catch(function (e) {
          out.innerHTML = '';
          out.appendChild(msg('الرابط مش شغال (' + e.message + '). اتأكد إنك نشرت السكربت كـ Web App وسمحت بالدخول.', false));
        });
      }
    }));
    if (c.url) {
      root.appendChild(note('الخطوة ٢ من ٣: الخزنة'));
      root.appendChild(note('لو ده أول جهاز: اضغط «إنشاء الخزنة». لو جهاز تاني: هات كود الدخول من جهاز محمد واكتبه هنا.'));
      var code = el('input', { style: INP + ';text-align:center;letter-spacing:4px', placeholder: 'كود الدخول (٦ حروف)' });
      root.appendChild(code);
      var out2 = el('div');
      root.appendChild(out2);
      root.appendChild(el('button', {
        style: BTN2, text: 'إنشاء الخزنة على الجهاز ده',
        onclick: function () {
          out2.innerHTML = ''; out2.appendChild(note('بجهز المفتاح على الجهاز…'));
          createVault(c.url, 'جهاز محمد').then(function () {
            out2.innerHTML = ''; out2.appendChild(msg('اتعملت الخزنة والمفتاح محفوظ على الجهاز ده بس.', true));
            setTimeout(function () { render(); }, 800);
          }).catch(function (e) {
            out2.innerHTML = '';
            if (e.message === 'invite_required') {
              var cc = cfg() || {};
              out2.appendChild(msg('السيرفر ده فيه خزنة بالفعل وجهاز متسجل عليها — يعني ده نفس السيرفر القديم مش سيرفر فاضي.', false));
              out2.appendChild(note('لو ده جهاز المالك: ارجع من «الدخول بكلمة السر» في أول الشاشة — ده بيرجّعك لصفك في الخزنة من غير ما تمسح حاجة.'));
              out2.appendChild(note('بيانات جهازك اتمسحت وقت «فصل الجهاز»، عشان كده مش عارف يدخل. الحل: افتح تاب _omda_devices في خزنة السيرفر وامسح الصفوف اللي تحت العنوان، وبعدها اضغط «إنشاء الخزنة» تاني. طلبة السيرفر (_omda_students) مش هيتمسحوا.'));
              if (cc.store) out2.appendChild(el('a', { href: cc.store, target: '_blank', rel: 'noopener', style: BTN + ';text-decoration:none;text-align:center;display:block', text: 'افتح خزنة السيرفر' }));
              out2.appendChild(note('بديل: Apps Script ← Project Settings ← Script Properties ← امسح SHEET_ID، وبعدها «إنشاء الخزنة» هيعمل خزنة جديدة فاضية، والطلبة هترفع من الموبايل في أول مزامنة.'));
            } else {
              out2.appendChild(msg('مقدرتش أنشئ الخزنة (' + e.message + ').', false));
            }
          });
        }
      }));
      root.appendChild(el('button', {
        style: BTN, text: 'دخول بكود جهاز موجود',
        onclick: function () {
          out2.innerHTML = ''; out2.appendChild(note('بدخل…'));
          joinVault(c.url, code.value.trim(), 'جهاز مساعد').then(function () {
            out2.innerHTML = ''; out2.appendChild(msg('الجهاز دخل، ومفتاحه محفوظ عليه هو بس.', true));
            setTimeout(function () { render(); }, 800);
          }).catch(function (e) {
            out2.innerHTML = '';
            var m = { invite_required: 'الكود مطلوب.', invite_invalid: 'الكود مش صح أو مستعمل.', invite_expired: 'الكود قديم، هات كود جديد.' };
            out2.appendChild(msg(m[e.message] || ('مقدرتش أدخل (' + e.message + ').'), false));
          });
        }
      }));
    }
  }

  function renderHome(c) {
    root.appendChild(head('مزامنة الأجهزة'));
    root.appendChild(note('الجهاز: ' + (c.label || '—')));
    var lastLine = note(c.lastSync ? ('آخر مزامنة: ' + new Date(c.lastSync).toLocaleString('ar-EG')) : 'لسه ما اتعملتش مزامنة.');
    root.appendChild(lastLine);
    var statusBox = el('div');
    root.appendChild(statusBox);
    /* كلمة سر الجهاز — طريق الرجوع لو بيانات المتصفح اتمسحت.
       المالك والمساعد بنفس الشكل: كل جهاز كلمته على صفه هو. */
    (function () {
      var isOwner = !!c.admin;
      var pwBox = el('div', { style: 'margin-top:14px;border-top:1px solid #1f5f59;padding-top:12px' });
      root.appendChild(pwBox);
      pwBox.appendChild(note(isOwner ? 'كلمة سر المالك' : 'كلمة سر الجهاز'));
      var pwState = note('بسأل…');
      pwBox.appendChild(pwState);
      var pwOut = el('div');
      var pw1 = el('input', { type: 'password', style: INP + ';display:block;width:100%;box-sizing:border-box;direction:rtl;text-align:right;margin-top:8px', placeholder: (isOwner ? 'كلمة سر المالك' : 'كلمة سر الجهاز') + ' (٨ حروف على الأقل)' });
      var pw2 = el('input', { type: 'password', style: INP + ';display:block;width:100%;box-sizing:border-box;direction:rtl;text-align:right;margin-top:8px', placeholder: 'اكتبها تاني' });
      var pwBtn = el('button', {
        style: BTN2 + ';display:block;width:100%;margin-top:8px', text: 'احفظ كلمة السر',
        onclick: function () {
          pwOut.innerHTML = '';
          var a = pw1.value, b = pw2.value;
          if (String(a).length < 8) { pwOut.appendChild(msg('٨ حروف على الأقل.', false)); return; }
          if (a !== b) { pwOut.appendChild(msg('الكلمتين مش زي بعض.', false)); return; }
          pwOut.appendChild(note('بحفظ…'));
          var salt = newSalt();
          pwHash(a, salt, 150000).then(function (h) {
            return authed({ action: 'pwSet', salt: salt, pw: h });
          }).then(function (r) {
            if (!r || !r.ok) throw new Error((r && r.error) || 'bad');
            if (!isOwner) lockToDevicePw(a);
            pwOut.innerHTML = '';
            pwOut.appendChild(msg(isOwner ? 'اتحفظت ✓ — من دلوقتي لو بيانات المتصفح اتمسحت، الجهاز يرجع بكلمة السر دي.' : 'اتحفظت ✓ — القفل على الجهاز ده بقى بكلمتك دي، ولو بيانات المتصفح اتمسحت هترجع بيها من غير كود جديد من محمد.', true));
            pw1.value = ''; pw2.value = '';
            refreshPw();
          }).catch(function (e) {
            pwOut.innerHTML = '';
            pwOut.appendChild(msg('مقدرتش أحفظها (' + String((e && e.message) || '') + ').', false));
          });
        }
      });
      function refreshPw() {
        pwState.textContent = 'بسأل…';
        authed({ action: 'pwState' }).then(function (r) {
          if (r && r.ok && r.set) pwState.textContent = 'فيه كلمة سر متسجلة للجهاز ده. تقدر تغيرها من هنا في أي وقت.';
          else if (r && r.ok) pwState.textContent = isOwner
            ? 'مفيش كلمة سر لسه. اعملها دلوقتي — من غيرها لو بيانات المتصفح اتمسحت مش هتقدر ترجع الجهاز.'
            : 'مفيش كلمة سر للجهاز ده لسه. اعملها دلوقتي — من غيرها لو بيانات المتصفح اتمسحت هتحتاج كود جديد من محمد.';
          else if (r && r.error === 'unknown_action') {
            pwState.textContent = 'السيرفر القديم مش فيه كلمة السر — الصق كود السيرفر الجديد.';
            pwBtn.style.display = 'none'; pw1.style.display = 'none'; pw2.style.display = 'none';
          } else pwState.textContent = 'مش عارف أقرا حالة كلمة السر دلوقتي.';
        }).catch(function () { pwState.textContent = 'مش عارف أقرا حالة كلمة السر دلوقتي.'; });
      }
      refreshPw();
      pwBox.appendChild(pw1); pwBox.appendChild(pw2); pwBox.appendChild(pwBtn); pwBox.appendChild(pwOut);
    })();
    var out = el('div');
    var prev = lsGet(LAST_KEY, null);
    if (prev) out.appendChild(msg('آخر مزامنة: رفعت ' + ar0(prev.p || 0) + ' ونزّلت ' + ar0(prev.q || 0) + ' في ' + arSec(prev.ms) + ' ثانية.', true));
    checkEnrolled(c, statusBox);
    root.appendChild(out);
    var conf = lsGet(CONF_KEY, []);
    if (conf.length) {
      root.appendChild(note('نسخ متعارضة محفوظة: ' + conf.length + '. دي نسخ من عندك السيرفر كان عنده نسخة تانية لنفس الطالب في نفس اللحظة، فاتحفظت هنا بدل ما تتلغي. لو الأرقام اللي على المنصة دلوقتي صح، دي مجرد بقايا ومسحها مش بيضيّع حاجة.'));
      root.appendChild(el('button', {
        style: BTN2, text: 'امسح النسخ المتعارضة',
        onclick: function () {
          if (!confirm('تمسح ' + conf.length + ' نسخة متعارضة؟ النسخة اللي على المنصة هي اللي هتفضل.')) return;
          lsSet(CONF_KEY, []);
          out.innerHTML = '';
          out.appendChild(note('اتمسحت. النسخة اللي على المنصة هي اللي فضلت.', true));
        }
      }));
    }

    root.appendChild(el('button', {
      style: BTN2, text: 'زامن الآن',
      onclick: function () {
        out.innerHTML = ''; out.appendChild(note('بزامن…'));
        syncOnce().then(function (r) {
          out.innerHTML = '';
          if (r && r.skipped) { out.appendChild(note(r.skipped === 'busy' ? 'بيزامن دلوقتي… استنى لحظة وجرب تاني.' : 'مش متظبط بعد.')); return; }
          lsSet(LAST_KEY, { p: r.pushed || 0, q: r.pulled || 0, ms: r.ms || 0, at: Date.now() });
          if (r.failed) {
            out.appendChild(msg('السيرفر رفض ' + ar0((r.sent || 0) - (r.pushed || 0)) + ' تغيير من ' + ar0(r.sent || 0) + ' — مش اترفعوا. جرّب تاني.', false));
            return;
          }
          out.appendChild(msg('تم. رفعت ' + ar0(r.pushed || 0) + ' ونزّلت ' + ar0(r.pulled || 0) + ' في ' + arSec(r.ms) + ' ثانية.', true));
          var cc = cfg() || {};
          lastLine.textContent = 'آخر مزامنة: ' + new Date(cc.lastSync || Date.now()).toLocaleString('ar-EG');
          if (statusBox) checkEnrolled(cc, statusBox);
          if (r.reload) setTimeout(function () { location.reload(); }, 600);
        }).catch(function (e) {
          out.innerHTML = '';
          out.appendChild(msg(e.message === 'unauthorized' ? 'الجهاز ده ملغي أو مفتاحه مش مطابق. لازم تدخل من جديد.' : ('مقدرتش أزامن (' + e.message + '). البيانات محفوظة على الجهاز زي ما هي.'), false));
        });
      }
    }));

    var nameIn = null;
    if (c.admin !== false) {
      nameIn = el('input', { style: INP, placeholder: 'اسم الجهاز (مثال: تليفون سارة)', maxLength: 40 });
      root.appendChild(nameIn);
    }
    if (c.admin !== false) root.appendChild(el('button', {
      style: BTN, text: 'إضافة جهاز',
      onclick: function () {
        out.innerHTML = ''; out.appendChild(note('بجيب كود…'));
        makeInvite().then(function (r) {
          out.innerHTML = '';
          if (!r.ok) { out.appendChild(msg('الكود بيتعمل من جهاز محمد الأساسي بس.', false)); return; }
          var devName = String((nameIn && nameIn.value) || '').trim() || 'جهاز مساعد';
          var link = '';
          try { link = PLATFORM_URL + '#join=' + encodeURIComponent(btoa(String((cfg() || {}).url || ''))) + '&n=' + encodeURIComponent(devName); } catch (e) { link = PLATFORM_URL; }
          out.appendChild(note('الرابط:'));
          out.appendChild(el('div', { style: 'font-size:12px;direction:ltr;text-align:left;word-break:break-all;color:#9fe8dc', text: link }));
          out.appendChild(el('button', { style: BTN2, text: 'انسخ الرابط', onclick: function () { copyText(link).then(function () { out.appendChild(msg('اتنسخ ✓', true)); }).catch(function () { out.appendChild(msg('مقدرتش أنسخ — انسخه بإيدك من فوق.', false)); }); } }));
          out.appendChild(note('الباسورد:'));
          out.appendChild(el('div', { style: 'font-size:34px;font-weight:800;letter-spacing:8px;text-align:center;color:#5eead4', text: r.code }));
          out.appendChild(el('button', { style: BTN2, text: 'انسخ الباسورد', onclick: function () { copyText(String(r.code || '')).then(function () { out.appendChild(msg('اتنسخ ✓', true)); }).catch(function () { out.appendChild(msg('مقدرتش أنسخ.', false)); }); } }));
          out.appendChild(note('الرابط يفتح على جهاز واحد بس، والباسورد صالح ' + (r.minutes || 30) + ' دقيقة. ابعتهم للجهاز التاني: يفتح الرابط، ويكتب الباسورد، ويبقى جوه المنصة.'));
        }).catch(function (e) { out.innerHTML = ''; out.appendChild(msg('مقدرتش أجيب كود (' + e.message + ').', false)); });
      }
    }));

    if (c.admin !== false) root.appendChild(el('button', {
      style: BTN, text: 'الأجهزة',
      onclick: function () {
        out.innerHTML = ''; out.appendChild(note('بجيب الأجهزة…'));
        listDevices().then(function (r) {
          out.innerHTML = '';
          if (!r.ok) { out.appendChild(msg('قايمة الأجهزة بتظهر على جهاز محمد الأساسي.', false)); return; }
          /* الجهاز الملغي بيتشال من القايمة هنا بس. الإلغاء نفسه على السيرفر
             ما بيتغيّرش: الجهاز لسه مرفوض وبيتمسح من عنده أول ما يتصل. */
          (r.devices || []).filter(function (d) { return !d.revoked; }).forEach(function (d) {
            var row = el('div', { style: 'display:flex;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid #123' }, [
              el('div', { style: 'flex:1' }, [
                el('div', { style: 'font-weight:700', text: d.label || d.id }),
                el('div', { style: 'font-size:12px;color:#8fb8b2', text: (d.revoked ? 'ملغي' : (d.me ? 'الجهاز ده' : 'شغال')) })
              ])
            ]);
            if (!d.revoked && !d.me) {
              row.appendChild(el('button', {
                style: BTN + (d.ai ? ';background:#14b8a6;color:#04211f' : ';border-color:#64748b;color:#94a3b8'),
                text: d.ai ? 'AI مفعّل' : 'تفويض AI',
                onclick: function () {
                  grantAI(d.id, !d.ai).then(function (x) {
                    out.innerHTML = '';
                    out.appendChild(msg(x && x.ok ? (x.ai ? 'الجهاز ده بقى يقدر يستخدم المساعد الذكي.' : 'اتقفل — الجهاز ده مابقاش يستخدم المساعد.') : 'مقدرتش أغيّر التفويض.', !!(x && x.ok)));
                  });
                }
              }));
              row.appendChild(el('button', {
                style: BTN + ';border-color:#fca5a5;color:#fca5a5', text: 'إلغاء',
                onclick: function () {
                  revokeDevice(d.id).then(function (x) {
                    out.innerHTML = '';
                    out.appendChild(msg(x.ok ? 'اتلغى. الجهاز ده مابقاش يقدر يزامن، وباقي الأجهزة زي ما هي.' : 'مقدرتش ألغي.', !!x.ok));
                  });
                }
              }));
            }
            out.appendChild(row);
          });
        }).catch(function (e) { out.innerHTML = ''; out.appendChild(msg('مقدرتش أجيب الأجهزة (' + e.message + ').', false)); });
      }
    }));

    var srvOut = el('div');
    root.appendChild(el('button', {
      style: BTN, text: 'تغيير السيرفر',
      onclick: function () {
        srvOut.innerHTML = '';
        var urlInp = el('input', { style: INP, value: c.url || '', placeholder: 'https://script.google.com/macros/s/.../exec' });
        var srvBox = el('div', { style: 'display:flex;flex-direction:column;gap:8px;margin-top:8px' });
        srvBox.appendChild(note('السيرفر الجديد بيبدأ فاضي. أول مزامنة هترفع طلبة الجهاز ده عليه. بيانات الطلبة على الجهاز ومفتاحه مش هيتمسحوا.'));
        srvBox.appendChild(urlInp);
        srvBox.appendChild(el('button', {
          style: BTN2, text: 'اتأكد من الرابط الجديد',
          onclick: function () {
            var u = urlInp.value.trim();
            if (!u) { srvBox.appendChild(msg('اكتب رابط السيرفر الأول.', false)); return; }
            srvBox.appendChild(note('بجرّب…'));
            testUrl(u).then(function () {
              var next = cfg() || {};
              next.url = u;
              next.since = 0;
              next.lastSync = '';
              next.serverCount = 0;
              saveCfg(next);
              srvBox.innerHTML = '';
              srvBox.appendChild(msg('الرابط اتغير ✓ — والسيرفر الجديد لسه محتاج تسجيل الجهاز ده:', true));
              srvBox.appendChild(el('button', {
                style: BTN2, text: 'إنشاء الخزنة على السيرفر الجديد',
                onclick: function () {
                  createVault(u, (cfg() && cfg().label) || 'جهاز محمد').then(function () {
                    srvBox.innerHTML = '';
                    srvBox.appendChild(msg('اتعملت الخزنة على السيرفر الجديد. أول مزامنة هترفع طلبة الجهاز.', true));
                    setTimeout(render, 900);
                  }).catch(function (e) { srvBox.appendChild(msg('مقدرتش أنشئ الخزنة (' + e.message + ').', false)); });
                }
              }));
              var joinCode = el('input', { style: INP + ';text-align:center;letter-spacing:4px', placeholder: 'كود الدخول (٦ حروف)' });
              srvBox.appendChild(joinCode);
              srvBox.appendChild(el('button', {
                style: BTN, text: 'دخول بكود جهاز موجود',
                onclick: function () {
                  joinVault(u, joinCode.value.trim(), (cfg() && cfg().label) || 'جهاز مساعد').then(function () {
                    srvBox.innerHTML = '';
                    srvBox.appendChild(msg('الجهاز دخل على السيرفر الجديد.', true));
                    setTimeout(render, 900);
                  }).catch(function (e) {
                    var m = { invite_required: 'الكود مطلوب.', invite_invalid: 'الكود مش صح أو مستعمل.', invite_expired: 'الكود قديم، هات كود جديد.' };
                    srvBox.appendChild(msg(m[e.message] || ('مقدرتش أدخل (' + e.message + ').'), false));
                  });
                }
              }));
            }).catch(function (e) {
              srvBox.appendChild(msg('الرابط مش شغال (' + e.message + '). اتأكد إنك نشرت السكربت كـ Web App.', false));
            });
          }
        }));
        srvOut.appendChild(srvBox);
      }
    }));
    root.appendChild(srvOut);
    var copyOut2 = el('div');
    root.appendChild(el('button', {
      style: BTN, text: 'انسخ كود السيرفر',
      onclick: function () {
        copyOut2.innerHTML = '';
        copyText(GATEWAY).then(function () {
          copyOut2.appendChild(msg('اتنسخ ✓ — الصقه في محرر Apps Script بدل الكود القديم كله، وبعدها Deploy → Manage deployments → ✏️ → New version.', true));
        }).catch(function () {
          copyOut2.appendChild(msg('مقدرتش أنسخ لوحدي. جرب من كروم على الكمبيوتر.', false));
        });
      }
    }));
    
    root.appendChild(copyOut2);
    root.appendChild(el('button', {
      style: BTN + ';border-color:#64748b;color:#94a3b8', text: 'فصل الجهاز ده',
      onclick: function () {
        if (!confirm('هيتمسح مفتاح المزامنة من الجهاز ده. بيانات الطلبة هتفضل زي ما هي. تكمل؟')) return;
        forgetDevice(); render();
      }
    }));
  }

  function manualEnroll(c, box) {
    box.innerHTML = '';
    box.appendChild(msg('السيرفر ده فيه جهاز مالك بالفعل، فمش هسجّل جهازك لوحدي.', false));
    box.appendChild(el('button', {
      style: BTN2, text: 'إنشاء الخزنة هنا',
      onclick: function () {
        box.innerHTML = '';
        box.appendChild(note('بجهز المفتاح على الجهاز…'));
        createVault(c.url, c.label || 'جهاز محمد').then(function () {
          box.innerHTML = '';
          box.appendChild(msg('اتعملت الخزنة والجهاز بقى المالك. اضغط «زامن الآن» لترفع طلبة الموبايل.', true));
        }).catch(function (e) {
          box.innerHTML = '';
          box.appendChild(msg(e.message === 'invite_required' ? 'السيرفر فيه خزنة بالفعل — لازم تدخل بكود جهاز موجود.' : ('مقدرتش أنشئ الخزنة (' + e.message + ').'), false));
        });
      }
    }));
    var jc = el('input', { style: INP + ';text-align:center;letter-spacing:4px', placeholder: 'كود الدخول (٦ حروف)' });
    box.appendChild(jc);
    box.appendChild(el('button', {
      style: BTN, text: 'دخول بكود جهاز موجود',
      onclick: function () {
        joinVault(c.url, jc.value.trim(), c.label || 'جهاز مساعد').then(function () {
          box.innerHTML = '';
          box.appendChild(msg('الجهاز اتسجل على السيرفر. اضغط «زامن الآن».', true));
        }).catch(function (e) {
          box.innerHTML = '';
          box.appendChild(msg('مقدرتش أدخل (' + e.message + ').', false));
        });
      }
    }));
  }

  /* هل الجهاز ده مسجل فعلاً على السيرفر اللي في الإعدادات؟
     نداء خفيف: مزامنة بلا بيانات ومن رقم مراجعة كبير، بيرجع unauthorized لو الجهاز مش هناك. */
  function checkEnrolled(c, box) {
    box.innerHTML = '';
    box.appendChild(note('بتأكد من السيرفر…'));
    authed({ action: 'sync', since: 999999999, local: [], want: [] }).then(function (r) {
      box.innerHTML = '';
      if (r && r.ok) {
        var localN = -1;
        try { localN = (window.__omdaCount ? window.__omdaCount() : -1); } catch (e) { localN = -1; }
        box.appendChild(msg('متصل بالسيرفر ✓ — الطلبة على السيرفر: ' + (r.serverCount || 0) + (localN >= 0 ? (' · على الجهاز: ' + localN) : ''), true));
        if (localN >= 0 && Number(r.serverCount || 0) !== localN) {
          box.appendChild(note('في فرق بين الجهاز والسيرفر. اضغط «زامن الآن» تحت — ولو الفرق فضل زي ما هو، يبقى الجهاز مش بيرفع.', false));
        }
        return;
      }
      if (r && r.error === 'unauthorized') {
        box.appendChild(note('الجهاز مش مسجل على السيرفر — بتأكد لو السيرفر فاضي عشان أسجله لوحده…'));
        post({ action: 'hello' }).then(function (h) {
          if (h && h.ok && h.hasVault === false) {
            return createVault(c.url, c.label || 'جهاز محمد').then(function () {
              box.innerHTML = '';
              box.appendChild(msg('اتسجل الجهاز على السيرفر تلقائيًا ✓ — بزامن طلبة الموبايل…', true));
              return syncOnce().then(function (res) {
                if (res && res.reload) { box.appendChild(msg('خلصت — بعمل تحديث.', true)); setTimeout(function () { location.reload(); }, 800); }
                else box.appendChild(msg('المزامنة خلصت. رفعت ' + ar0((res && res.pushed) || 0) + ' ونزّلت ' + ar0((res && res.pulled) || 0) + ' في ' + arSec(res && res.ms) + ' ثانية.', true));
              }).catch(function (e) { box.appendChild(msg('اتسجل، بس المزامنة محتاجة تجرب تاني (' + e.message + ').', false)); });
            });
          }
          manualEnroll(c, box);
        }).catch(function () { manualEnroll(c, box); });
        return;
      }
      box.appendChild(msg('مش عارف أتأكد من السيرفر دلوقتي (' + ((r && r.error) || '؟') + ').', false));
    }).catch(function (e) {
      box.innerHTML = '';
      box.appendChild(msg('مش عارف أوصل للسيرفر (' + e.message + ').', false));
    });
  }

  /* ------------------------------------------------------------------ start */
  function fab() {
    if (document.getElementById('omda-sync-fab')) return;
    var b = el('button', {
      id: 'omda-sync-fab', style: 'position:fixed;left:10px;bottom:58px;z-index:2147482000;width:44px;height:44px;' +
        'border-radius:50%;border:1px solid #2dd4bf;background:rgba(6,26,29,.92);color:#5eead4;font-size:19px;cursor:pointer',
      text: '☁', title: 'مزامنة الأجهزة', onclick: open
    });
    document.body.appendChild(b); if (window.OmdaGate) window.OmdaGate.add(b);
  }

  function autoRun() {
    var c = cfg();
    if (!c || !c.deviceId || !navigator.onLine) return;
    syncOnce().then(function (r) {
      /* ممنوع نعمل ريفريش لوحدنا وانت شغال: بنقول لك وفيه زرار */
      if (r && r.reload) {
        try {
          if (window.omdaUpdateNotice) window.omdaUpdateNotice('في تحديث من جهاز تاني — دوس هنا');
          else { var b = document.getElementById('omda-crash-bar'); if (!b) { var d = document.createElement('div'); d.id = 'omda-crash-bar'; d.setAttribute('dir','rtl'); d.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483600;background:#0e6b5f;color:#fff;border-radius:12px;padding:10px 14px;font:inherit;font-weight:700;text-align:center'; d.textContent = 'في تحديث من جهاز تاني — دوس هنا'; d.onclick = function () { location.reload(); }; document.body.appendChild(d); } }
        } catch (e) {}
      }
    }).catch(function () {});
  }

  function groupLinkSet(group, token) { return authed({ action: 'groupLink', group: group, token: token }); }

  window.OmdaSync = {
    syncNow: syncOnce, cfg: cfg, createVault: createVault, joinVault: joinVault,
    makeInvite: makeInvite, listDevices: listDevices, revokeDevice: revokeDevice, groupLink: groupLinkSet,
    open: open, joinPw: renderJoinPw, readRows: readRows, writeRows: writeRows,
    /* كل صفوف السيرفر الحقيقية (مش عدد): بنسأل السيرفر من الأول (since=0)
       عشان المسح يعرف يمسح طلبة موجودين على السيرفر ومش على الجهاز. */
    clearAllStores: clearAllStores,
    serverRows: function () {
      var c = cfg();
      if (!c || !c.deviceId || !c.key) return Promise.resolve([]);
      return authed({ action: 'sync', since: 0, local: [] }).then(function (res) {
        if (!res || !res.ok) return [];
        return (res.pull || []).map(function (r) {
          return { sid: String(r.sid || ''), json: r.json, t: r.t, del: r.del || '' };
  /* الرابط اللي بيتفتح على جهاز المساعد: بيحمل عنوان الخزنة بس، والباسورد بيتكتب في الشاشة */
  function joinTarget() {
    try {
      var m = String(location.hash || '').match(/[#&]join=([^&]+)/);
      if (!m) return '';
      return decodeURIComponent(atob(decodeURIComponent(m[1])));
    } catch (e) { return ''; }
  }
  window.OmdaJoin = {
    target: joinTarget,
    run: function (pw) {
      var u = joinTarget();
      if (!u) return Promise.reject(new Error('no-target'));
      var code = String(pw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return joinVault(u, code, 'جهاز مساعد');
    }
  };

        }).filter(function (r) { return !!r.sid; });
      }).catch(function () { return []; });
    }
  };

  /* لينك كارت المجموعة: من شاشة المجموعات، للمالك بس */
  function glMsg(out, t, ok) {
    var m = el('div', { style: 'margin-top:8px;font-size:13px;color:' + (ok ? '#9fe8dc' : '#ff8a80'), text: t });
    out.appendChild(m);
  }
  window.OmdaGroupLink = function (group, names) {
    var c = cfg() || {};
    if (!c.url) return;
    var oldEl = document.getElementById('omda-gl');
    if (oldEl && oldEl.parentNode) oldEl.parentNode.removeChild(oldEl);
    var wrap = el('div', { id: 'omda-gl' });
    wrap.setAttribute('dir', 'rtl');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483500;background:rgba(4,20,24,.94);display:flex;align-items:flex-start;justify-content:center;padding:18px;overflow:auto';
    var box = el('div');
    box.style.cssText = 'width:100%;max-width:420px;background:#08262a;border:1px solid rgba(94,234,212,.3);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:10px';
    var h = el('div');
    h.style.cssText = 'font-size:1.15rem;font-weight:800;color:#f2fbfa';
    h.textContent = 'لينك كارت ' + group;
    box.appendChild(h);
    var out = el('div');
    box.appendChild(out);
    function showLink(tok) {
      var s64 = '';
      try { s64 = btoa(unescape(encodeURIComponent(String(c.url || '')))); } catch (e) {}
      var link = PLATFORM_URL + 'card.html#t=' + encodeURIComponent(tok) + '&s=' + encodeURIComponent(s64);
      out.innerHTML = '';
      var line = el('div');
      line.style.cssText = 'font-size:12px;direction:ltr;text-align:left;word-break:break-all;color:#9fe8dc';
      line.textContent = link;
      out.appendChild(line);
      var row = el('div');
      row.style.cssText = 'display:flex;gap:8px;margin-top:8px;flex-wrap:wrap';
      row.appendChild(el('button', { style: BTN2, text: 'انسخ اللينك', onclick: function () { copyText(link).then(function () { glMsg(out, 'اتنسخ ✓', true); }).catch(function () { glMsg(out, 'مقدرتش أنسخ', false); }); } }));
      row.appendChild(el('button', { style: BTN2, text: 'جدّد اللينك', onclick: function () { make(); } }));
      out.appendChild(row);
    }
    function make() {
      var tok = '';
      try {
        var a = new Uint8Array(12);
        (window.crypto || window.msCrypto).getRandomValues(a);
        tok = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      } catch (e) { tok = 'T' + String(Date.now()) + String(Math.random()).slice(2, 10); }
      out.innerHTML = '';
      glMsg(out, 'بجيب اللينك…', true);
      groupLinkSet(group, tok).then(function (r) {
        if (!r || !r.ok) { out.innerHTML = ''; glMsg(out, r && r.error === 'not_admin' ? 'اللينك بيتعمل من جهاز صاحب المنصة بس.' : 'مقدرتش أعمل اللينك.', false); return; }
        showLink(r.token || tok);
      }).catch(function () { out.innerHTML = ''; glMsg(out, 'مقدرتش أعمل اللينك. اتأكد إن النت شغال.', false); });
    }
    if (names && names.length) {
      var lst = el('div');
      lst.style.cssText = 'border-top:1px solid rgba(94,234,212,.18);padding-top:10px;font-size:13px;color:#a9c9c6;max-height:32vh;overflow:auto';
      var t = el('div');
      t.style.cssText = 'font-weight:700;color:#f2fbfa;margin-bottom:6px';
      t.textContent = 'الطلبة (' + names.length + ')';
      lst.appendChild(t);
      names.forEach(function (n) { var d = el('div'); d.textContent = '• ' + n; lst.appendChild(d); });
      box.appendChild(lst);
    }
    box.appendChild(el('button', { style: BTN2, text: 'إغلاق', onclick: function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); } }));
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    make();
  };

  function boot() {
    fab();
    setTimeout(autoRun, 9000);
    setInterval(autoRun, 60000);
    window.addEventListener('online', function () { setTimeout(autoRun, 1500); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(autoRun, 1500); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* =====================================================================
   كل تغيير على الجهاز بيتبعت على طول
   ---------------------------------------------------------------------
   الحفظ المحلي فوري زي ما هو، وبعد ما يخلص بنطلب مزامنة فورًا (مش
   بنستنى التايمر). لو النت واقع أو الطلب فشل، التايمر العادي (٦٠ ثانية)
   وبوابة الاتصال بيرجعوا يبعتوا لوحدهم. مفيش حاجة بتستنى الشبكة.
   ===================================================================== */
(function () {
  'use strict';
  var t = 0, running = 0;
  function go() {
    var S = window.OmdaSync;
    if (!S || !S.syncNow) return;
    if (running) { if (t) clearTimeout(t); t = setTimeout(go, 1500); return; }
    running = 1;
    try {
      var p = S.syncNow();
      if (p && p.then) p.then(function () { running = 0; }, function () { running = 0; });
      else running = 0;
    } catch (e) { running = 0; }
  }
  function soon() {
    if (running) return;              /* الكتابة اللي جوه المزامنة نفسها مش بتعمل مزامنة تانية */
    if (t) clearTimeout(t);
    t = setTimeout(go, 700);
  }
  function wrap(obj, key) {
    if (!obj || typeof obj[key] !== 'function') return;
    var f = obj[key];
    obj[key] = function () {
      var out = f.apply(obj, arguments);
      try {
        if (out && out.then) out.then(function (r) { if (!r || r.ok !== false) soon(); }, function () {});
        else soon();
      } catch (e) {}
      return out;
    };
  }
  function install() {
    wrap(window.OmdaStore, 'saveAll');
    wrap(window.OmdaStore, 'saveStudents');
    wrap(window.OmdaSync, 'writeRows');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();
