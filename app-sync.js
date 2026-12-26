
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
  var CHUNK = ['sc-students.v4.0', 'sc-students.v4.1', 'sc-students.v4.2', 'sc-students.v4.3'];
  var MAX_CHUNK = 200000;
  var GATEWAY = "/**\n * منصة العمدة — بوابة المزامنة\n * ------------------------------------------------------------\n * الكود ده بيتحط في مشروع Apps Script مستقل (script.google.com) وبينشر كـ Web App.\n * الشيت بتاعه بيعمله بنفسه أول مرة — مش محتاج تعمل شيت ولا تفتح تطبيق Sheets.\n * بيبني كل التابات اللي محتاجها بنفسه أول مرة — مش محتاج تعمل تاب بيدك.\n *\n * قواعد الأمان:\n *  - مفيش أي مفتاح مكتوب هنا ولا في الشيت.\n *  - كل جهاز بيعمل مفتاحه بنفسه على الجهاز، والشيت بيخزن بصمة (SHA-256) بس.\n *  - إلغاء جهاز = تعليم صفه إنه ملغي، وباقي الأجهزة بتكمل عادي.\n */\n\nvar T_DEV = '_omda_devices';\nvar T_INV = '_omda_invites';\nvar T_STU = '_omda_students';\nvar T_META = '_omda_meta';\nvar SCHEMA = 1;\n/* رقم نسخة البوابة: الصفحة بتقارنه عشان تعرف إن السيرفر عنده المساعد الذكي */\nvar GW_VER = 'ai-2';\n\nfunction doPost(e) {\n  var res;\n  try {\n    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');\n    res = handle_(req);\n  } catch (err) {\n    res = { ok: false, error: 'bad_request' };\n  }\n  return ContentService.createTextOutput(JSON.stringify(res))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\nfunction doGet() {\n  return ContentService.createTextOutput(JSON.stringify({ ok: true, schema: SCHEMA, note: 'omda-gateway' }))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\n/* ------------------------------------------------------------------ helpers */\n\n/* الشيت بيتعمل من السكربت نفسه أول مرة، وبنحفظ رقمه في خصائص السكربت.\n   يعني مش محتاج تعمل شيت بيدك ولا تحتاج تطبيق Sheets على الموبايل. */\nfunction book_() {\n  var props = PropertiesService.getScriptProperties();\n  var id = props.getProperty('SHEET_ID');\n  if (!id) {\n    var ss = SpreadsheetApp.create('خزنة منصة العمدة');\n    props.setProperty('SHEET_ID', ss.getId());\n    return ss;\n  }\n  return SpreadsheetApp.openById(id);\n}\n\nfunction sheetUrl() {\n  try { return book_().getUrl(); } catch (e) { return ''; }\n}\n\nfunction sheet_(name, header) {\n  var b = book_();\n  var s = b.getSheetByName(name);\n  if (!s) {\n    s = b.insertSheet(name);\n    if (header && header.length) s.appendRow(header);\n    s.setFrozenRows(1);\n  } else if (header && s.getLastRow() === 0) {\n    s.appendRow(header);\n  }\n  return s;\n}\n\nfunction setup_() {\n  sheet_(T_DEV, ['deviceId', 'label', 'verifier', 'createdAt', 'revokedAt', 'ai']);\n  sheet_(T_INV, ['codeHash', 'createdAt', 'usedAt']);\n  sheet_(T_STU, ['sid', 'json', 't', 'rev', 'deviceId', 'deletedAt']);\n  sheet_(T_META, ['key', 'value']);\n}\n\nfunction rows_(name) {\n  var s = sheet_(name);\n  var last = s.getLastRow();\n  if (last < 2) return [];\n  return s.getRange(2, 1, last - 1, s.getLastColumn()).getValues();\n}\n\nfunction metaGet_(k, def) {\n  var r = rows_(T_META);\n  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === k) return r[i][1];\n  return def;\n}\n\nfunction metaSet_(k, v) {\n  var s = sheet_(T_META);\n  var r = rows_(T_META);\n  for (var i = 0; i < r.length; i++) {\n    if (String(r[i][0]) === k) { s.getRange(i + 2, 2).setValue(v); return; }\n  }\n  s.appendRow([k, v]);\n}\n\nfunction nextRev_() {\n  var v = Number(metaGet_('rev', 0)) + 1;\n  metaSet_('rev', v);\n  return v;\n}\n\nfunction sha_(s) {\n  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);\n  var out = '';\n  for (var i = 0; i < d.length; i++) {\n    var b = (d[i] < 0 ? d[i] + 256 : d[i]).toString(16);\n    out += (b.length === 1 ? '0' : '') + b;\n  }\n  return out;\n}\n\nfunction rand_(n) {\n  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';\n  var out = '';\n  for (var i = 0; i < n; i++) out += abc.charAt(Math.floor(Math.random() * abc.length));\n  return out;\n}\n\nfunction devices_() { return rows_(T_DEV); }\n\nfunction findDevice_(id) {\n  var r = devices_();\n  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(id)) return { row: i, v: r[i] };\n  return null;\n}\n\nfunction auth_(req) {\n  if (!req.device || !req.key) return null;\n  var d = findDevice_(req.device);\n  if (!d) return null;\n  if (String(d.v[4] || '') !== '') return null;             // ملغي\n  if (sha_(req.key) !== String(d.v[2] || '')) return null;  // بصمة مش مطابقة\n  return { deviceId: String(d.v[0]), label: String(d.v[1] || ''), isAdmin: d.row === 0, ai: String(d.v[5] || '') === '1' };\n}\n\nfunction students_() {\n  var r = rows_(T_STU);\n  var map = {};\n  for (var i = 0; i < r.length; i++) {\n    if (!r[i][0]) continue;\n    map[String(r[i][0])] = { row: i + 2, json: String(r[i][1] || ''), t: Number(r[i][2] || 0), rev: Number(r[i][3] || 0), del: String(r[i][5] || '') };\n  }\n  return map;\n}\n\n/* ------------------------------------------------------------------- actions */\n\nfunction handle_(req) {\n  /* المساعد الذكي بيتكلم مع جوجل وممكن ياخد ٣٠ ثانية، فمش بنمسك القفل بتاع\n     المزامنة وهو شغال — وإلا باقي الأجهزة كانت هتستنى. */\n  var aiAction = String(req.action || '');\n  if (aiAction === 'aiStatus') return aiStatus_(req);\n  if (aiAction === 'aiKey') return aiSetKey_(req);\n  if (aiAction === 'aiRead') return aiRead_(req);\n  if (aiAction === 'aiGrant') return aiGrant_(req);\n  if (aiAction === 'aiPlan') return aiPlan_(req);\n\n  setup_();\n  var lock = LockService.getScriptLock();\n  lock.waitLock(20000);\n  try {\n    var a = String(req.action || '');\n    if (a === 'hello') return hello_();\n    if (a === 'enroll') return enroll_(req);\n    if (a === 'invite') return invite_(req);\n    if (a === 'devices') return devicesAction_(req);\n    if (a === 'revoke') return revoke_(req);\n    if (a === 'sync') return sync_(req);\n    if (a === 'push') return push_(req);\n    return { ok: false, error: 'unknown_action' };\n  } finally {\n    lock.releaseLock();\n  }\n}\n\nfunction hello_() {\n  return { ok: true, schema: SCHEMA, gw: GW_VER, hasVault: devices_().length > 0, rev: Number(metaGet_('rev', 0)), store: sheetUrl() };\n}\n\nfunction enroll_(req) {\n  var label = String(req.label || '').slice(0, 40) || 'جهاز';\n  var verifier = String(req.verifier || '');\n  if (!/^[0-9a-f]{64}$/.test(verifier)) return { ok: false, error: 'bad_verifier' };\n  var devs = devices_();\n\n  if (devs.length === 0) {\n    if (!req.bootstrap) return { ok: false, error: 'vault_missing' };\n    var id0 = 'dev-' + rand_(10);\n    sheet_(T_DEV).appendRow([id0, label, verifier, new Date().toISOString(), '']);\n    return { ok: true, deviceId: id0, admin: true };\n  }\n\n  var code = String(req.invite || '').toUpperCase().replace(/[^A-Z0-9]/g, '');\n  if (!code) return { ok: false, error: 'invite_required' };\n  var ch = sha_(code);\n  var inv = rows_(T_INV);\n  var found = -1;\n  for (var i = 0; i < inv.length; i++) {\n    if (String(inv[i][0]) === ch && String(inv[i][2] || '') === '') { found = i; break; }\n  }\n  if (found < 0) return { ok: false, error: 'invite_invalid' };\n  var made = new Date(String(inv[found][1])).getTime();\n  if (isFinite(made) && Date.now() - made > 30 * 60 * 1000) return { ok: false, error: 'invite_expired' };\n\n  var id = 'dev-' + rand_(10);\n  sheet_(T_DEV).appendRow([id, label, verifier, new Date().toISOString(), '']);\n  sheet_(T_INV).getRange(found + 2, 3).setValue(new Date().toISOString());\n  return { ok: true, deviceId: id, admin: false };\n}\n\nfunction invite_(req) {\n  var me = auth_(req);\n  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };\n  var code = rand_(6);\n  sheet_(T_INV).appendRow([sha_(code), new Date().toISOString(), '']);\n  return { ok: true, code: code, minutes: 30 };\n}\n\nfunction devicesAction_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!me.isAdmin) return { ok: false, error: 'not_admin' };\n  var r = devices_();\n  var out = [];\n  for (var i = 0; i < r.length; i++) {\n    out.push({ id: String(r[i][0]), label: String(r[i][1] || ''), created: String(r[i][3] || ''), revoked: String(r[i][4] || '') !== '', me: String(r[i][0]) === me.deviceId, ai: String(r[i][5] || '') === '1' });\n  }\n  return { ok: true, devices: out };\n}\n\nfunction revoke_(req) {\n  var me = auth_(req);\n  if (!me || !me.isAdmin) return { ok: false, error: 'not_admin' };\n  var d = findDevice_(req.id);\n  if (!d) return { ok: false, error: 'not_found' };\n  if (String(d.v[0]) === me.deviceId) return { ok: false, error: 'cannot_revoke_self' };\n  sheet_(T_DEV).getRange(d.row + 2, 5).setValue(new Date().toISOString());\n  return { ok: true };\n}\n\nfunction sync_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  var since = Number(req.since || 0);\n  var local = req.local || [];\n  var server = students_();\n  var rev = Number(metaGet_('rev', 0));\n  var need = [], rejects = [], seen = {};\n\n  for (var i = 0; i < local.length; i++) {\n    var L = local[i], sid = String(L.sid || '');\n    if (!sid) continue;\n    seen[sid] = 1;\n    var S = server[sid];\n    if (!S) { need.push(sid); continue; }\n    if (Number(L.t || 0) > S.t) need.push(sid);\n    else if (Number(L.t || 0) < S.t) { /* هنجيبه في pull */ }\n    else if (String(L.h || '') !== sha_(S.json)) rejects.push({ sid: sid, t: S.t });\n  }\n\n  var want = {};\n  (req.want || []).forEach(function (sid) { want[String(sid)] = 1; });\n\n  var pull = [];\n  for (var sid2 in server) {\n    if (!server.hasOwnProperty(sid2)) continue;\n    if (server[sid2].rev > since || want[sid2]) {\n      pull.push({ sid: sid2, json: server[sid2].json, t: server[sid2].t, del: server[sid2].del || '' });\n    }\n  }\n  /* العدد اللي بيتعرض = طلبة حقيقيين: من غير المحذوفين ومن غير الصفوف المكررة */\n  var seenFp = {}, live = 0;\n  for (var k2 in server) {\n    if (!server.hasOwnProperty(k2)) continue;\n    if (server[k2].del) continue;\n    var f2 = fpOf_(server[k2].json) || server[k2].json;\n    if (seenFp[f2]) continue;\n    seenFp[f2] = 1;\n    live++;\n  }\n  return { ok: true, rev: rev, need: need, rejects: rejects, pull: pull, serverCount: live, serverRows: Object.keys(server).length };\n}\n\n/* بصمة الطالب من بياناته، عشان نعرف إن الصفين لنفس الشخص حتى لو المعرف اتغير */\nfunction fpOf_(json) {\n  try {\n    var a = JSON.parse(json);\n    return JSON.stringify([a[1], a[2], a[15], a[9], a[4], a[3], a[14], a[5]]);\n  } catch (e) { return ''; }\n}\n\nfunction push_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  var rows = req.rows || [];\n  if (rows.length > 400) return { ok: false, error: 'too_many' };\n  var server = students_();\n  var sh = sheet_(T_STU);\n  var applied = 0, rejects = [];\n  for (var i = 0; i < rows.length; i++) {\n    var r = rows[i], sid = String(r.sid || '');\n    if (!sid) continue;\n    var t = Number(r.t || 0);\n    var S = server[sid];\n    if (!S) {\n      /* نفس الطالب ممكن يوصل بمعرف جديد (التطبيق بيعمل sid بنفسه).\n         لو المحتوى مطابق لصف موجود، بنحدّث صفه بدل ما نضيف صف تاني. */\n      var want = fpOf_(String(r.json || ''));\n      for (var k in server) {\n        if (!server.hasOwnProperty(k)) continue;\n        if (want && fpOf_(server[k].json) === want) { S = server[k]; break; }\n      }\n    }\n    if (S && S.t > t) { rejects.push({ sid: sid, t: S.t }); continue; }\n    var rev = nextRev_();\n    if (S) sh.getRange(S.row, 1, 1, 6).setValues([[sid, String(r.json || ''), t, rev, me.deviceId, String(r.del || '')]]);\n    else sh.appendRow([sid, String(r.json || ''), t, rev, me.deviceId, String(r.del || '')]);\n    applied++;\n  }\n  return { ok: true, rev: Number(metaGet_('rev', 0)), applied: applied, rejects: rejects };\n}\n\n/* ============================================================================\n   المساعد الذكي — قراءة صور الكشوف وتحويلها لجدول\n   ----------------------------------------------------------------------------\n   المفتاح بيتخزن في خصائص السكربت (Script Properties) على سيرفر محمد،\n   ومش بيرجع للصفحة ولا بيتكتب في الكود. الصفحة بتبعت الصورة هنا، وهنا بس\n   بنكلم جوجل.\n   ========================================================================== */\n\nvar AI_BASE = 'https://generativelanguage.googleapis.com/v1beta';\nvar AI_MAX_PER_DAY = 150;   /* حاجز أمان ضد الاستهلاك الغير متوقع — مش حد المنتج */\nvar AI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';\n/* الترتيب اللي بنجرب بيه لما الموديل الأساسي يبقى مشغول أو حصته خلصت.\n   اللي اتجرب ٢٢/١٢ وردّ فعلًا: 3.1-flash-lite و 3.5-flash-lite و flash-lite-latest و 3-flash-preview. */\nvar AI_CHAIN = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-flash-latest'];\nvar AI_DEFAULT_MODELS = AI_CHAIN.slice();\n\nfunction aiProps_() { return PropertiesService.getScriptProperties(); }\nfunction aiKey_() { return String(aiProps_().getProperty('AI_KEY') || ''); }\nfunction aiModel_() { return String(aiProps_().getProperty('AI_MODEL') || AI_DEFAULT_MODEL); }\nfunction aiDay_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd'); }\nfunction aiUsed_() { return Number(aiProps_().getProperty('AI_USED_' + aiDay_()) || 0); }\nfunction aiBump_() { aiProps_().setProperty('AI_USED_' + aiDay_(), String(aiUsed_() + 1)); }\n\n/* قايمة الموديلات من جوجل. بترجع null لو الشبكة/المفتاح مش سامحين. */\nfunction aiListModels_(key) {\n  var res;\n  try {\n    res = UrlFetchApp.fetch(AI_BASE + '/models?pageSize=200', {\n      method: 'get',\n      headers: { 'x-goog-api-key': key },\n      muteHttpExceptions: true\n    });\n  } catch (e) {\n    return { error: 'no_perm' };\n  }\n  var code = res.getResponseCode();\n  if (code !== 200) return { error: code };\n  var j = {};\n  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { error: code }; }\n  return { models: j.models || [] };\n}\n\n/* بنختار أسرع موديل فلاش متاح: أعلى رقم إصدار، ومن غير image/tts/live/preview */\nfunction aiPickModel_(models) {\n  var best = '', bestV = -1;\n  for (var i = 0; i < models.length; i++) {\n    var name = String((models[i] && models[i].name) || '').replace(/^models\\//, '');\n    if (!name) continue;\n    var methods = models[i].supportedGenerationMethods || models[i].supportedActions || [];\n    if (methods.length && methods.indexOf('generateContent') < 0 && methods.indexOf('interactions.create') < 0) continue;\n    if (!/^gemini-[0-9.]+-flash$/.test(name)) continue;\n    var v = parseFloat(name.slice(7, name.length - 6));\n    if (isFinite(v) && v > bestV) { bestV = v; best = name; }\n  }\n  if (best) return best;\n  for (var k = 0; k < models.length; k++) {\n    var n2 = String((models[k] && models[k].name) || '').replace(/^models\\//, '');\n    if (/flash/.test(n2) && !/image|tts|live|transcribe|omni|nano|preview/.test(n2)) return n2;\n  }\n  return '';\n}\n\nfunction aiPrompt_(mode) {\n  if (mode === 'grades') {\n    return [\n      'انت بتقرأ صورة كشف درجات مكتوب بخط اليد لمدرس رياضيات مصري.',\n      'اكتب النتيجة سطور بس، سطر لكل طالب، ومفيش أي كلام تاني قبل أو بعد، ولا ماركداون ولا ترقيم.',\n      'كل سطر بالشكل ده بالظبط: كود | درجة الواجب | درجة امتحان الحصة',\n      'قواعد:',\n      '- الكود أرقام إنجليزي بس.',\n      '- الدرجة تتكتب كده 18/20 (الدرجة اللي كتبها / الدرجة النهائية). لو الدرجة النهائية مش مكتوبة اكتب الرقم لوحده.',\n      '- لو الطالب محلش الواجب اكتب - (شرطة). ولو مش ممتحن اكتب لم يمتحن.',\n      '- ممنوع تخمن أي رقم. لو مش قادر تقرأ الدرجة سيب الخانة فاضية بين العلامتين.',\n      '- لو فوق الجدول مكتوب اسم مجموعة أو صف، اكتبه في أول سطر كده: مجموعة | الاسم',\n      '- لو في سطر مش قادر تفهمه، اكتبه كده: ؟ | النص اللي شفته',\n      'ممنوع أي شرح أو تعليق.'\n    ].join('\\n');\n  }\n  return [\n    'انت بتقرأ صورة ورقة بيانات طلبة مكتوبة بخط اليد لمدرس رياضيات مصري.',\n    'اكتب النتيجة سطور بس، سطر لكل طالب، ومفيش أي كلام تاني قبل أو بعد، ولا ماركداون ولا ترقيم.',\n    'كل سطر بالشكل ده بالظبط وبالترتيب: كود | اسم الطالب | تليفون الطالب | تليفون ولي الأمر | المجموعة | ميعاد المجموعة',\n    'قواعد:',\n    '- الكود أرقام إنجليزي بس.',\n    '- التليفونات أرقام إنجليزي بس، من غير مسافات ولا شرطات.',\n    '- الأسماء زي ما هي مكتوبة بالعربي، من غير تصحيح إملائي.',\n    '- لو خانة مش موجودة أو مش مقروءة سيبها فاضية بين العلامتين.',\n    '- ممنوع تخمن أي حرف أو رقم. لو مش متأكد سيب الخانة فاضية.',\n    '- لو فوق الجدول مكتوب اسم الصف، اكتبه في أول سطر كده: صف | اسم الصف',\n    '- ولو مكتوب اسم مجموعة، اكتبه في سطر كده: مجموعة | اسم المجموعة',\n    '- لو في سطر مش قادر تفهمه، اكتبه كده: ؟ | النص اللي شفته',\n    'ممنوع أي شرح أو تعليق.'\n  ].join('\\n');\n}\n\n/* نداء جوجل. بيرجع { ok, text, model } أو { ok:false, error } */\nfunction aiCall_(key, model, mode, data, mime) {\n  var body = {\n    model: model,\n    store: false,\n    system_instruction: 'انت مساعد بيدوّن بيانات من صور كشوف. بتكتب سطور بس بالشكل المطلوب، ومبتخمنش أبدًا.',\n    input: [\n      { type: 'text', text: aiPrompt_(mode) },\n      { type: 'image', data: data, mime_type: mime }\n    ],\n    generation_config: { thinking_level: 'low' }\n  };\n  var res;\n  try {\n    res = UrlFetchApp.fetch(AI_BASE + '/interactions', {\n      method: 'post',\n      contentType: 'application/json',\n      headers: { 'x-goog-api-key': key },\n      payload: JSON.stringify(body),\n      muteHttpExceptions: true\n    });\n  } catch (e) {\n    var em = String((e && e.message) || e || '');\n    if (em.indexOf('script.external_request') >= 0 || em.indexOf('UrlFetchApp') >= 0) {\n      return { ok: false, error: 'no_perm' };\n    }\n    return { ok: false, error: 'google_unreachable' };\n  }\n  var code = res.getResponseCode();\n  var txt = res.getContentText() || '';\n  if (code === 404) return { ok: false, error: 'model_missing' };\n  if (code === 401 || code === 403) return { ok: false, error: 'key_rejected' };\n  if (code === 429) return { ok: false, error: 'quota' };\n  if (code < 200 || code >= 300) {\n    return { ok: false, error: 'google_error', code: code, detail: txt.slice(0, 300) };\n  }\n  var j = {};\n  try { j = JSON.parse(txt); } catch (e) { return { ok: false, error: 'bad_json' }; }\n  if (j.status === 'failed') return { ok: false, error: 'model_failed', detail: String(j.error || '').slice(0, 200) };\n  var out = '';\n  var steps = j.steps || [];\n  for (var i = 0; i < steps.length; i++) {\n    var st = steps[i] || {};\n    if (String(st.type) === 'thought') continue;\n    var c = st.content || [];\n    for (var k = 0; k < c.length; k++) {\n      var part = c[k] || {};\n      var pt = String(part.type || 'text');\n      if (pt !== 'text') continue;\n      out += String(part.text || '');\n    }\n  }\n  if (!out && j.candidates) {\n    for (var c2 = 0; c2 < j.candidates.length; c2++) {\n      var parts = (j.candidates[c2].content || {}).parts || [];\n      for (var p = 0; p < parts.length; p++) out += String(parts[p].text || '');\n    }\n  }\n  out = String(out).trim();\n  if (!out) return { ok: false, error: 'empty' };\n  return { ok: true, text: out, model: model };\n}\n\n/* مين مسموح له يستخدم الذكاء الاصطناعي: المالك، أو جهاز المالك فعّله له */\nfunction aiAllowed_(me) { return !!(me && (me.isAdmin || me.ai)); }\n\nfunction aiGrant_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!me.isAdmin) return { ok: false, error: 'not_admin' };\n  var d = findDevice_(req.id);\n  if (!d) return { ok: false, error: 'not_found' };\n  if (String(d.v[0]) === me.deviceId) return { ok: false, error: 'owner_always' };\n  var on = req.on === true || req.on === 'true' || req.on === 1;\n  sheet_(T_DEV).getRange(d.row + 2, 6).setValue(on ? '1' : '');\n  return { ok: true, id: String(d.v[0]), ai: on };\n}\n\n/* كلام حر -> أمر على المنصة. بيرجع JSON للصفحة تراجعه وتستأذن. */\nfunction aiPlan_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!aiAllowed_(me)) return { ok: false, error: 'no_ai_access' };\n  var key = aiKey_();\n  if (!key) return { ok: false, error: 'no_key' };\n  var used = aiUsed_();\n  if (used >= AI_MAX_PER_DAY) return { ok: false, error: 'daily_limit', limit: AI_MAX_PER_DAY };\n  var text = String(req.text || '').slice(0, 500).trim();\n  if (!text) return { ok: false, error: 'empty' };\n  var out = aiPlanCall_(key, aiModel_(), text, req.hint || {});\n  /* الموديل مشغول أو حصته خلصت؟ نجرب اللي بعده قبل ما نقول «مش فاهم» */\n  if (out.error === 'quota' || (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500))) {\n    out = aiPlanBusy_(key, text, req.hint || {}, out);\n  }\n  if (out.error === 'model_missing') {\n    var list = aiListModels_(key);\n    if (!list.error) {\n      var pick = aiPickModel_(list.models);\n      if (pick) {\n        aiProps_().setProperty('AI_MODEL', pick);\n        out = aiPlanCall_(key, pick, text, req.hint || {});\n      }\n    }\n  }\n  if (!out.ok) return out;\n  aiBump_();\n  return { ok: true, model: out.model, action: out.action, used: aiUsed_(), limit: AI_MAX_PER_DAY };\n}\n\nfunction aiPlanCall_(key, model, text, hint) {\n  var groups = (hint.groups || []).slice(0, 40).join(' | ');\n  var prompt = [\n    'انت بتحوّل كلام مدرس رياضيات مصري (عامية) لأمر على منصة تسجيل طلبة.',\n    'رجّع JSON بس، من غير أي كلام قبله أو بعده، بالشكل ده بالظبط:',\n    '{\"action\":\"add|grades|lookup|read|att|pay|answer|none\",\"code\":\"\",\"name\":\"\",\"phone\":\"\",\"parent\":\"\",\"group\":\"\",\"grade\":\"\",\"hw\":\"\",\"exam\":\"\",\"present\":true,\"ask\":\"\"}',\n    'المعاني:',\n    '- add: إضافة طالب جديد. املأ name و code و group و phone و parent لو اتقالوا.',\n    '- grades: تسجيل درجات طالب موجود. املأ code و group و hw و exam (كل درجة زي \"18/20\").',\n    '- read: طلب بيانات طالب معيّن. املأ code لو اتقال، أو name لو الطالب اتسمى.',\n    '- lookup: سؤال «الكود ده بتاع مين». املأ code.',\n    '- att: تسجيل حضور أو غياب. present=true للحضور و false للغياب. املأ name أو code أو group.',\n    '- pay: تسجيل دفع مصاريف. املأ name أو code أو group.',\n    '- answer: سؤال عن المنصة نفسها (عدد طلبة، متأخرين في المصاريف، محتاجين متابعة). متجاوبش انت، سيبها لنا.',\n    '- ask: الكلام ناقص ومحتاج سؤال واحد قصير — حط السؤال في ask.',\n    '- none: الكلام مش أمر على المنصة ولا سؤال عنها.',\n    'أمثلة:',\n    '- «هات لي المعلومات عن الطالب أحمد» / «قولي بيانات أحمد» / «عايز أعرف حاجة عن أحمد» = read + name.',\n    '- «أحمد جاب ١٨ في الواجب» = grades + name + hw.',\n    '- «الكود ٢٠٥ ده بتاع مين» = lookup + code.',\n    '- «ضيف طالب اسمه كريم» = add + name.',\n    '- «حضر النهاردة كريم مصطفى» = att + name + present true.',\n    '- «غاب كريم» = att + name + present false.',\n    '- «كريم دفع المصاريف» = pay + name.',\n    '- «كام طالب في مجموعة ب» = answer.',\n    '- «مين متأخر في المصاريف» = answer.',\n    'لو الطالب اتسمى بالاسم بس: حط الاسم في name وسيب code فاضي — متخمنش كود.',\n    'grade: \"1\" أو \"2\" أو \"3\" لو الصف اتقال (الأول/الثاني/الثالث الإعدادي).',\n    'المجموعات الموجودة: ' + (groups || '(مفيش)'),\n    'قواعد: متخمنش اسم أو رقم مش متقال. لو الكلام مش واضح رجّع none.',\n    'كلام المدرس: \"' + text + '\"'\n  ].join('\\n');\n  var body = {\n    model: model,\n    store: false,\n    system_instruction: 'انت بتحول كلام لمخطط JSON بس. مفيش شرح.',\n    input: [{ type: 'text', text: prompt }],\n    generation_config: { thinking_level: 'low' }\n  };\n  var res;\n  try {\n    res = UrlFetchApp.fetch(AI_BASE + '/interactions', {\n      method: 'post', contentType: 'application/json',\n      headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body), muteHttpExceptions: true\n    });\n  } catch (e) { return { ok: false, error: 'google_unreachable' }; }\n  var code = res.getResponseCode();\n  if (code === 404) return { ok: false, error: 'model_missing' };\n  if (code === 401 || code === 403) return { ok: false, error: 'key_rejected' };\n  if (code === 429) return { ok: false, error: 'quota' };\n  if (code < 200 || code >= 300) return { ok: false, error: 'google_error', code: code };\n  var j = {};\n  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { ok: false, error: 'bad_json' }; }\n  var raw = '';\n  var steps = j.steps || [];\n  for (var i = 0; i < steps.length; i++) {\n    if (String(steps[i] && steps[i].type) !== 'model_output') continue;\n    var c = steps[i].content || [];\n    for (var k = 0; k < c.length; k++) if (String(c[k] && c[k].type) === 'text') raw += String(c[k].text || '');\n  }\n  raw = String(raw).replace(/```json/gi, '').replace(/```/g, '').trim();\n  var a = null;\n  try { a = JSON.parse(raw); } catch (e) {\n    var m = /\\{[\\s\\S]*\\}/.exec(raw);\n    if (m) { try { a = JSON.parse(m[0]); } catch (e2) { a = null; } }\n  }\n  if (!a || typeof a !== 'object') return { ok: false, error: 'bad_plan' };\n  return { ok: true, model: model, action: a };\n}\n\nfunction aiStatus_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  return {\n    ok: true,\n    hasKey: !!aiKey_(),\n    model: aiKey_() ? aiModel_() : '',\n    used: aiUsed_(),\n    limit: AI_MAX_PER_DAY,\n    admin: !!me.isAdmin,\n    ai: aiAllowed_(me)\n  };\n}\n\nfunction aiSetKey_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!me.isAdmin) return { ok: false, error: 'not_admin' };\n  var k = String(req.apiKey || '').replace(/\\s+/g, '');\n  if (!k) {\n    aiProps_().deleteProperty('AI_KEY');\n    aiProps_().deleteProperty('AI_MODEL');\n    return { ok: true, hasKey: false };\n  }\n  if (k.length < 20 || k.length > 200 || !/^[A-Za-z0-9_\\-]+$/.test(k)) return { ok: false, error: 'bad_key' };\n  var list = aiListModels_(k);\n  if (list.error) {\n    if (list.error === 400 || list.error === 401 || list.error === 403) return { ok: false, error: 'key_rejected' };\n    return { ok: false, error: 'google_unreachable', code: list.error };\n  }\n  var pick = aiPickModel_(list.models) || AI_DEFAULT_MODEL;\n  aiProps_().setProperty('AI_KEY', k);\n  aiProps_().setProperty('AI_MODEL', pick);\n  return { ok: true, hasKey: true, model: pick };\n}\n\n/* لو جوجل قالت «مشغول» بنجرب موديل تاني بدل ما نقول للمدرس فشل */\nfunction aiCallBusy_(key, mode, data, mime, first) {\n  var list = AI_CHAIN;\n  var out = first;\n  for (var i = 0; i < list.length; i++) {\n    var m = String(list[i] || '');\n    if (!m || m === aiModel_()) continue;\n    out = aiCall_(key, m, mode, data, mime);\n    if (out.ok) { aiProps_().setProperty('AI_MODEL', m); return out; }\n    if (out.error === 'model_missing' || out.error === 'quota') continue;\n    if (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500)) continue;\n    return out;\n  }\n  return out;\n}\n\n/* نفس فكرة aiCallBusy_ بس لكلام حر (aiPlan) */\nfunction aiPlanBusy_(key, text, hint, first) {\n  var list = AI_CHAIN;\n  var out = first;\n  for (var i = 0; i < list.length; i++) {\n    var m = String(list[i] || '');\n    if (!m || m === aiModel_()) continue;\n    out = aiPlanCall_(key, m, text, hint);\n    if (out.ok) { aiProps_().setProperty('AI_MODEL', m); return out; }\n    if (out.error === 'model_missing' || out.error === 'quota') continue;\n    if (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500)) continue;\n    return out;\n  }\n  return out;\n}\n\nfunction aiRead_(req) {\n  var me = auth_(req);\n  if (!me) return { ok: false, error: 'unauthorized' };\n  if (!aiAllowed_(me)) return { ok: false, error: 'no_ai_access' };\n  var key = aiKey_();\n  if (!key) return { ok: false, error: 'no_key' };\n  var used = aiUsed_();\n  if (used >= AI_MAX_PER_DAY) return { ok: false, error: 'daily_limit', limit: AI_MAX_PER_DAY };\n  var mode = String(req.mode || 'students') === 'grades' ? 'grades' : 'students';\n  var data = String(req.image || '');\n  if (data.indexOf(',') >= 0 && data.indexOf('base64') >= 0) data = data.slice(data.indexOf(',') + 1);\n  if (data.length < 2000) return { ok: false, error: 'image_too_small' };\n  if (data.length > 9000000) return { ok: false, error: 'image_too_big' };\n  var mime = String(req.mime || 'image/jpeg');\n  if (!/^image\\/(jpeg|png|webp)$/.test(mime)) mime = 'image/jpeg';\n\n  var out = aiCall_(key, aiModel_(), mode, data, mime);\n  if (out.error === 'quota' || (out.error === 'google_error' && (out.code === 503 || out.code === 429 || out.code === 500))) {\n    out = aiCallBusy_(key, mode, data, mime, out);\n  }\n  if (out.error === 'model_missing') {\n    var list = aiListModels_(key);\n    if (!list.error) {\n      var pick = aiPickModel_(list.models);\n      if (pick) {\n        aiProps_().setProperty('AI_MODEL', pick);\n        out = aiCall_(key, pick, mode, data, mime);\n      }\n    }\n  }\n  if (!out.ok) return out;\n  aiBump_();\n  return { ok: true, model: out.model, text: out.text, used: aiUsed_(), limit: AI_MAX_PER_DAY };\n}\n";
  var busy = false;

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
      return out;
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
    return packChunks(rows).then(function (chunks) {
      if (!chunks) return false;
      for (var i = 0; i < CHUNK.length; i++) {
        try { localStorage.setItem(CHUNK[i], JSON.stringify(chunks[i] || '')); } catch (e) { return false; }
      }
      return true;
    });
  }

  /* -------------------------------------------------------------- transport */
  function cfg() { return lsGet(CFG_KEY, null); }
  function saveCfg(c) { lsSet(CFG_KEY, c); }

  function post(body, url) {
    var target = url || (cfg() && cfg().url);
    if (!target) return Promise.reject(new Error('no-url'));
    return fetch(target, {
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

  /* ------------------------------------------------------------------- sync */
  function syncOnce() {
    var c = cfg();
    if (!c || !c.deviceId || !c.key || !c.url) return Promise.resolve({ skipped: 'not-configured' });
    if (busy) return Promise.resolve({ skipped: 'busy' });
    busy = true;
    var ts = lsGet(TS_KEY, {});
    var now = Date.now();
    var rows, manifest = [], byId = {};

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
          if (ts[sid] !== h) { ts[sid] = h; /* تغير محلي */ }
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

        function merge() {
        /* دمج اللي جاي من السيرفر */
        var merged = rows.slice();
        var index = {};
        merged.forEach(function (row, i) { if (Array.isArray(row) && row[22]) index[row[22]] = i; });
        var pulled = 0;
        Object.keys(serverRows).forEach(function (sid) {
          var s = serverRows[sid];
          var localT = ts[sid + ':t'] || 0;
          if (s.t < localT && index[sid] !== undefined) return; /* نسختنا أحدث، هترفع */
          var row;
          try { row = JSON.parse(s.json); } catch (e) { return; }
          if (!Array.isArray(row)) return;
          row[22] = sid;
          row[23] = s.del || '';
          if (index[sid] === undefined) { merged.push(row); index[sid] = merged.length - 1; }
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

        var out = { pulled: pulled, pushed: 0, conflicts: (res.rejects || []).length, changed: changed || pulled > 0 };
        var chain = Promise.resolve({ rev: res.rev });
        if (pushRows.length) {
          chain = authed({ action: 'push', rows: pushRows }).then(function (pr) {
            if (pr && pr.ok) {
              out.pushed = pr.applied || 0;
              pushRows.forEach(function (r) { ts[r.sid + ':t'] = r.t; });
            }
            return { rev: (pr && pr.rev) || res.rev };
          });
        }
        return chain.then(function (after) {
          lsSet(TS_KEY, ts);
          lsSet(CONF_KEY, conflicts);
          var next = cfg();
          next.since = after.rev || res.rev || 0;
          next.lastSync = new Date().toISOString();
          next.serverCount = res.serverCount || 0;
          saveCfg(next);
          if (!out.changed) return out;
          return writeRows(merged).then(function (ok) {
            out.written = ok;
            if (ok) out.reload = true;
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
    }).then(function (out) { busy = false; return out; }, function (err) { busy = false; throw err; });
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
          setTimeout(function () { render(); }, 900);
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
    root.appendChild(note(c.lastSync ? ('آخر مزامنة: ' + new Date(c.lastSync).toLocaleString('ar-EG')) : 'لسه ما اتعملتش مزامنة.'));
    var statusBox = el('div');
    root.appendChild(statusBox);
    var out = el('div');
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
          if (r && r.skipped) { out.appendChild(note('مش متظبط بعد.')); return; }
          out.appendChild(msg('تم. رفعت ' + (r.pushed || 0) + ' ونزّلت ' + (r.pulled || 0) + '.', true));
          if (r.reload) setTimeout(function () { location.reload(); }, 600);
          else setTimeout(render, 800);
        }).catch(function (e) {
          out.innerHTML = '';
          out.appendChild(msg(e.message === 'unauthorized' ? 'الجهاز ده ملغي أو مفتاحه مش مطابق. لازم تدخل من جديد.' : ('مقدرتش أزامن (' + e.message + '). البيانات محفوظة على الجهاز زي ما هي.'), false));
        });
      }
    }));

    if (c.admin !== false) root.appendChild(el('button', {
      style: BTN, text: 'دعوة جهاز جديد',
      onclick: function () {
        out.innerHTML = ''; out.appendChild(note('بجيب كود…'));
        makeInvite().then(function (r) {
          out.innerHTML = '';
          if (!r.ok) { out.appendChild(msg('الكود بيتعمل من جهاز محمد الأساسي بس.', false)); return; }
          out.appendChild(note('كود الدخول:'));
          out.appendChild(el('div', { style: 'font-size:34px;font-weight:800;letter-spacing:8px;text-align:center;color:#5eead4', text: r.code }));
          out.appendChild(note('الكود صالح ' + (r.minutes || 30) + ' دقيقة ولمرة واحدة.'));
          var inv = 'دعوة منصة العمدة\nالرابط: ' + String(c.url || '') + '\nالكود: ' + String(r.code || '');
          var invOut = el('div');
          out.appendChild(el('button', {
            style: BTN, text: 'انسخ الدعوة (الرابط + الكود)',
            onclick: function () {
              copyText(inv).then(function () { invOut.innerHTML = ''; invOut.appendChild(msg('اتنسخت ✓ — ابعتها للجهاز التاني.', true)); })
                .catch(function () { invOut.innerHTML = ''; invOut.appendChild(note('مقدرتش أنسخ. اكتبهم بإيدك: ' + inv)); });
            }
          }));
          out.appendChild(invOut);
          out.appendChild(note('ابعت الرسالة دي للجهاز التاني على واتساب. على تليفونه: ☁ ← «عندي كود دعوة» ← الصق الرسالة ← ربط الجهاز. كده الجهاز بيشوف الطلبة ويسجل زي جهازك، من غير شاشة الأجهزة ولا النسخة الاحتياطية.'));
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
          (r.devices || []).forEach(function (d) {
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
    root.appendChild(note('لو شاشة المساعد الذكي قالتلك «السيرفر قديم»، انسخ الكود ده والصقه في Apps Script وانشر نسخة جديدة.'));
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
        box.appendChild(msg('متصل بالسيرفر ✓ — الطلبة على السيرفر: ' + (r.serverCount || 0), true));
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
                else box.appendChild(msg('المزامنة خلصت. رفعت ' + ((res && res.pushed) || 0) + '.', true));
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
      id: 'omda-sync-fab', style: 'position:fixed;left:10px;bottom:96px;z-index:2147482000;width:44px;height:44px;' +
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

  window.OmdaSync = {
    syncNow: syncOnce, cfg: cfg, createVault: createVault, joinVault: joinVault,
    makeInvite: makeInvite, listDevices: listDevices, revokeDevice: revokeDevice,
    open: open, readRows: readRows, writeRows: writeRows,
    /* كل صفوف السيرفر الحقيقية (مش عدد): بنسأل السيرفر من الأول (since=0)
       عشان المسح يعرف يمسح طلبة موجودين على السيرفر ومش على الجهاز. */
    serverRows: function () {
      var c = cfg();
      if (!c || !c.deviceId || !c.key) return Promise.resolve([]);
      return authed({ action: 'sync', since: 0, local: [] }).then(function (res) {
        if (!res || !res.ok) return [];
        return (res.pull || []).map(function (r) {
          return { sid: String(r.sid || ''), json: r.json, t: r.t, del: r.del || '' };
        }).filter(function (r) { return !!r.sid; });
      }).catch(function () { return []; });
    }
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

