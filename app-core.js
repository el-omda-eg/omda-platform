(function(){
if(!("serviceWorker" in navigator))return;
var BUILD="2026-12-26T15-10Z";
var had=!!navigator.serviceWorker.controller,once=false;
navigator.serviceWorker.addEventListener("controllerchange",function(){
  if(once||!had)return;
  var k="omda-sw-reloaded-for",done="";
  try{done=sessionStorage.getItem(k)||""}catch(e3){}
  if(done===BUILD)return;
  once=true;
  try{sessionStorage.setItem(k,BUILD)}catch(e4){}
  try{location.replace("./?b="+encodeURIComponent(BUILD))}catch(e){try{location.reload()}catch(e2){}}
});
window.addEventListener("load",function(){
  navigator.serviceWorker.register("./sw.js?v="+encodeURIComponent(BUILD),{scope:"./",updateViaCache:"none"})
    .then(function(reg){try{reg.update()}catch(e){}}).catch(function(){});
});
})();
;

(function(){
  var NUDGE="sc-backup-nudge.v1", WEEK=7*24*60*60*1000;
  function get(k){try{return localStorage.getItem(k)||""}catch(e){return ""}}
  function set(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  function showBar(on){
    var b=document.getElementById("omda-bk-bar");
    if(!b)return;
    b.hidden=!on;
    b.style.setProperty("display",on?"flex":"none","important");
  }
  window.OmdaSaveBackupFile=function(text){
    try{
      var d=new Date();
      var pad=function(n){return ("0"+n).slice(-2)};
      var name="omda-backup-"+d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+".txt";
      var blob=new Blob([text],{type:"text/plain;charset=utf-8"});
      var url=URL.createObjectURL(blob);
      var a=document.createElement("a");
      a.href=url;a.download=name;a.rel="noopener";
      document.body.appendChild(a);a.click();
      setTimeout(function(){URL.revokeObjectURL(url);if(a.parentNode)a.parentNode.removeChild(a)},2000);
      set(NUDGE,String(Date.now()));
      showBar(false);
    }catch(e){alert("مقدرتش أنزّل الملف. جرب «نسخ النسخة».")}
  };
  function wire(){
    var last=Number(get(NUDGE)||0);
    if((!last||Date.now()-last>WEEK)&&get("sc-students.v4.0"))showBar(true);
    var x=document.getElementById("omda-bk-x");
    if(x)x.onclick=function(){set(NUDGE,String(Date.now()));showBar(false)};
    var o=document.getElementById("omda-bk-open");
    if(o)o.onclick=function(){
      showBar(false);
      var gear=null;
      var btns=document.querySelectorAll("button");
      for(var i=0;i<btns.length;i++){if((btns[i].textContent||"").indexOf("\u2699")>=0){gear=btns[i];break}}
      if(gear)gear.click();
    };
    try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}catch(e){}
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wire);else wire();
})();

;

(function(){
  var last=0, shown=false;
  function show(){
    var now=Date.now();
    if(now-last<20000) return;
    last=now; shown=true;
    var el=document.getElementById("omda-fail");
    if(!el) return;
    el.hidden=false;
    el.style.setProperty("display","flex","important");
  }
  window.OmdaStorageFail=function(){
    try{
      var b=document.getElementById("omda-bk-bar");
      if(b){b.hidden=true;b.style.setProperty("display","none","important");}
    }catch(e){}
    show();
  };
  // every write that the browser refuses ends up here
  try{
    var orig=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      try{ return orig.apply(this,arguments); }
      catch(e){ try{ window.OmdaStorageFail(); }catch(_){} throw e; }
    };
  }catch(e){}
  function wire(){
    var x=document.getElementById("omda-fail-x");
    if(x)x.onclick=function(){var el=document.getElementById("omda-fail");el.hidden=true;el.style.setProperty("display","none","important")};
    var o=document.getElementById("omda-fail-open");
    if(o)o.onclick=function(){
      var el=document.getElementById("omda-fail");el.hidden=true;el.style.setProperty("display","none","important");
      var gear=null,btns=document.querySelectorAll("button");
      for(var i=0;i<btns.length;i++){if((btns[i].textContent||"").indexOf("\u2699")>=0){gear=btns[i];break}}
      if(gear)gear.click();
    };
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wire);else wire();
})();

;

(function(){
  var DB="omda-snaps", STORE="snaps", MAX=4, DAY=24*3600*1000, WEEK=24*3600*1000;
  var SKIP={"sc-lock.v1":1,"sc-backup-nudge.v1":1};
  function open(){
    return new Promise(function(res,rej){
      var r=indexedDB.open(DB,1);
      r.onupgradeneeded=function(){var d=r.result;if(!d.objectStoreNames.contains(STORE))d.createObjectStore(STORE,{keyPath:"ts"});};
      r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)};
    });
  }
  function store(mode){return open().then(function(d){return d.transaction(STORE,mode).objectStore(STORE)})}
  function all(){return store("readonly").then(function(s){return new Promise(function(res,rej){var q=s.getAll();q.onsuccess=function(){res((q.result||[]).sort(function(a,b){return b.ts-a.ts}))};q.onerror=function(){rej(q.error)}})})}
  function put(rec){return store("readwrite").then(function(s){return new Promise(function(res,rej){var q=s.put(rec);q.onsuccess=function(){res(1)};q.onerror=function(){rej(q.error)}})})}
  function drop(ts){return store("readwrite").then(function(s){return new Promise(function(res,rej){var q=s.delete(ts);q.onsuccess=function(){res(1)};q.onerror=function(){rej(q.error)}})})}
  function collect(){
    var kv={},n=0;
    for(var i=0;i<localStorage.length;i++){
      var k=localStorage.key(i);
      if(k&&k.indexOf("sc-")===0&&!SKIP[k]){kv[k]=localStorage.getItem(k);n+=String(kv[k]).length}
    }
    var st=kv["sc-students.v4.0"]||"";
    if(n<120||st.length<10)return null;
    return kv;
  }
  function sizeOf(kv){var n=0;for(var k in kv)if(kv.hasOwnProperty(k))n+=String(kv[k]).length;return n}
  function snapshot(now){
    var kv=collect();
    if(!kv)return Promise.reject(new Error("empty"));
    return put({ts:Date.now(),kv:kv,bytes:sizeOf(kv)}).then(function(){
      return all().then(function(list){
        var extra=list.slice(MAX);
        return Promise.all(extra.map(function(r){return drop(r.ts)})).then(function(){return list.length});
      });
    });
  }
  function fmt(ts){
    var d=new Date(ts);
    var p=function(n){return ("0"+n).slice(-2)};
    return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+" "+p(d.getHours())+":"+p(d.getMinutes());
  }
  function kb(n){return (n/1024).toFixed(n<10240?1:0)+" كيلو"}
  function msg(t,ok){var m=document.getElementById("omda-snaps-msg");if(m){m.textContent=t;m.style.color=ok?"#7ce0b8":"#ffb4a8"}}
  function render(list){
    var box=document.getElementById("omda-snaps-list");
    if(!box)return;
    box.innerHTML="";
    if(!list.length){
      box.appendChild(document.createTextNode("مفيش نسخ داخلية لسه. المنصة هتاخد واحدة أول ما تفتح، أو دوس «خد نسخة دلوقتي»."));
      return;
    }
    list.forEach(function(r,idx){
      var row=document.createElement("div");
      row.style.cssText="display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px solid #1f5f59;border-radius:12px;padding:8px 10px;background:rgba(255,255,255,.03)";
      var info=document.createElement("div");
      info.style.cssText="flex:1;min-width:0";
      info.textContent=fmt(r.ts)+" · "+kb(r.bytes||0)+(idx===0?" · الأحدث":"");
      if(idx===0)info.style.fontWeight="700";
      var b=document.createElement("button");
      b.type="button";
      b.textContent="رجّع النسخة دي";
      b.style.cssText="background:"+(idx===0?"#134c47":"transparent")+";color:#eaf7f4;border:1px solid #2a7a72;border-radius:10px;padding:8px 12px;font-size:14px";
      b.onclick=function(){restore(r.ts)};
      row.appendChild(info);row.appendChild(b);
      box.appendChild(row);
    });
  }
  function refresh(){return all().then(function(l){l=l.filter(function(r){return (r.bytes||0)>0});render(l);return l})}
  function restore(ts){
    msg("باخد نسخة أمان من الوضع الحالي…",true);
    snapshot().then(function(){
      return all().then(function(list){
        var rec=null;
        for(var i=0;i<list.length;i++)if(list[i].ts===ts)rec=list[i];
        if(!rec)throw new Error("notfound");
        var kv=rec.kv||{};
        var doomed=[];
        for(var i2=0;i2<localStorage.length;i2++){
          var k=localStorage.key(i2);
          if(k&&k.indexOf("sc-")===0&&!SKIP[k]&&!(k in kv))doomed.push(k);
        }
        doomed.forEach(function(k){try{localStorage.removeItem(k)}catch(e){}});
        for(var k2 in kv)if(kv.hasOwnProperty(k2)){try{localStorage.setItem(k2,kv[k2])}catch(e){}}
        msg("تم الرجوع. بعمل تحديث…",true);
        setTimeout(function(){location.reload()},700);
      });
    }).catch(function(){msg("مقدرتش أرجّع النسخة. جرب تاني.",false)});
  }
  function openPanel(){
    var el=document.getElementById("omda-snaps");
    if(!el)return;
    el.hidden=false;el.style.setProperty("display","flex","important");
    refresh().catch(function(){msg("مقدرتش أقرا النسخ.",false)});
  }
  window.OmdaOpenSnaps=openPanel;
  window.OmdaShareBackup=function(text){
    try{
      var d=new Date(),p=function(n){return ("0"+n).slice(-2)};
      var name="omda-backup-"+d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+".txt";
      var f=new File([text],name,{type:"text/plain"});
      if(navigator.canShare&&navigator.canShare({files:[f]})){
        navigator.share({files:[f],title:"نسخة احتياطية - منصة العمدة"}).catch(function(){});
      }else{
        alert("المتصفح ده مش بيدعم المشاركة. استخدم «نزّل ملف نسخة احتياطية».");
      }
    }catch(e){alert("مقدرتش أشارك الملف. استخدم «نزّل ملف نسخة احتياطية».")}
  };
  function wire(){
    var x=document.getElementById("omda-snaps-close");
    if(x)x.onclick=function(){var el=document.getElementById("omda-snaps");el.hidden=true;el.style.setProperty("display","none","important")};
    var n=document.getElementById("omda-snaps-now");
    if(n)n.onclick=function(){msg("باخد نسخة…",true);snapshot().then(function(){msg("تم ✓",true);return refresh()}).catch(function(){msg("مقدرتش آخد نسخة.",false)})};
    // weekly automatic snapshot, a few seconds after the app settles
    /* آخر لمسة من المستخدم: مش بناخد النسخة واحنا في نص شاشة أو في نص كتابة */
    var lastAct=Date.now();
    ['click','keydown','input','touchstart','scroll','pointerdown'].forEach(function(t){
      document.addEventListener(t,function(){lastAct=Date.now()},true);
    });
    function busy(){
      try{
        if(document.visibilityState==='hidden')return false;
        if(Date.now()-lastAct<60000)return true;
        var a=document.activeElement;
        if(a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName))return true;
        if(document.querySelector('#omda-wipe-modal,[role="dialog"]'))return true;
      }catch(e){}
      return false;
    }
    function maybe(){
      all().then(function(list){
        list=list.filter(function(r){return (r.bytes||0)>0});
        if(!list.length||Date.now()-list[0].ts>DAY){
          if(busy()){ setTimeout(maybe, 45000); return; }   /* مشغول: نستنى دقيقة هادية */
          snapshot().catch(function(){});
        }
      }).catch(function(){});
    }
    setTimeout(maybe,6000);
    setInterval(maybe,3600000);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wire);else wire();
})();

;

(function(){
  var BUILD="2026-12-26T15-10Z";
  var pill=null;
  function showPill(build){
    var label = (typeof build === "string" && build.indexOf("—") >= 0) ? build : "في تحديث جديد للمنصة — دوس هنا";
    if(pill) return;
    pill=document.createElement("div");
    pill.setAttribute("dir","rtl");
    pill.style.cssText="position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;background:#0e6b5f;color:#eaf7f4;border:1px solid #14897a;border-radius:14px;padding:10px 14px;font:inherit;font-size:15px;font-weight:700;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer";
    pill.textContent=label;
    pill.onclick=function(){ try{ pill.textContent="بحدّث…"; }catch(e){} hardReload(); };
    document.body.appendChild(pill);
  }
  try{ window.omdaUpdateNotice = showPill; }catch(e){}
  try{ window.__omdaBuild = BUILD; document.documentElement.setAttribute("data-build", BUILD); }catch(e){}

  /* تحديث حقيقي: بنمسح الكاش وبنشيل الـservice worker القديم قبل ما نعيد التحميل،
     وبعدها بنفتح الصفحة ببارامتر جديد عشان السيرفر والكاش ميرجعوش النسخة القديمة. */
  var reloading=false;
  function hardReload(){
    if(reloading) return;
    reloading=true;
    var go=function(){
      try{
        var u=new URL(location.href);
        u.searchParams.set("b",BUILD);
        u.searchParams.set("t",String(Date.now()));
        location.replace(u.toString());
      }catch(e){ try{ location.reload(); }catch(e2){} }
    };
    var jobs=[];
    try{ if(window.caches&&caches.keys) jobs.push(caches.keys().then(function(ks){ return Promise.all(ks.map(function(k){ return caches.delete(k); })); })); }catch(e){}
    try{ if(navigator.serviceWorker&&navigator.serviceWorker.getRegistrations) jobs.push(navigator.serviceWorker.getRegistrations().then(function(rs){ return Promise.all(rs.map(function(r){ return r.unregister(); })); })); }catch(e){}
    var timer=setTimeout(go,1800);
    if(!jobs.length){ clearTimeout(timer); go(); return; }
    Promise.all(jobs).then(function(){ clearTimeout(timer); go(); }, function(){ clearTimeout(timer); go(); });
  }
  try{ window.omdaHardReload = hardReload; }catch(e){}

  /* لو دُس مرة وفاضل نفس النسخة القديمة، بنقولها بصراحة بدل ما الشاشة ترمش */
  function staleNote(serverBuild){
    var key="omda-update-tries";
    var n=0;
    try{ n=Number(sessionStorage.getItem(key)||0)||0; }catch(e){}
    try{ sessionStorage.setItem(key,String(n+1)); }catch(e){}
    if(n<1) return;
    showPill("النسخة اللي مفتوحة أقدم من اللي على السيرفر (" + String(serverBuild||"") + "). اضغط هنا: هيمسح الكاش ويعيد التحميل. لو فضلت كده، اقفل التطبيق من الخلفية وافتحه تاني.");
  }
  function check(){
    try{
      fetch("./version.json?ts="+Date.now(),{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){
        if(!j||!j.build||j.build===BUILD){ try{ sessionStorage.removeItem("omda-update-tries"); }catch(e){} return; }
        /* مش بنعمل ريفريش لوحده ابداً — بنقول له وهو اللي يدوس */
        showPill(j.build);
        staleNote(j.build);
      }).catch(function(){});
    }catch(e){}
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",check);else check();
  document.addEventListener("visibilitychange",function(){if(!document.hidden)check()});
  setInterval(check,300000);
})();

;

/* أزرار عايمة + صلاحيات الجهاز
   ------------------------------------------------------------------
   - الأزرار العايمة (المايك، المساعد، السحابة) مبتظهرش غير بعد فتح المنصة بالكود.
   - الجهاز اللي مش جهاز صاحب المنصة: مفيش زرار سحابة، ومفيش شاشة أجهزة ولا
     نسخة احتياطية — والحجب على مستوى الضغط نفسه مش على مستوى الشكل بس.
     السيرفر كمان بيرفض أوامر الأجهزة/الدعوات/المفاتيح من غير جهاز المالك. */
(function () {
  var els = [];
  var owner = null;              /* null = لسه مش عارفين */

  function locked() {
    try {
      var l = document.querySelector('.sc-lock');
      if (!l) return false;
      return !!l.querySelector('input[type="password"]');
    } catch (e) { return false; }
  }
  function cfg() {
    try { return JSON.parse(localStorage.getItem('omda-sync.v1') || 'null'); } catch (e) { return null; }
  }
  function isOwner() { return owner !== false; }
  function ownerKnown() { return owner !== null; }

  function apply() {
    var off = locked();
    for (var i = 0; i < els.length; i++) {
      var b = els[i];
      if (!b || !b.parentNode) continue;
      var hide = off || (b.id === 'omda-sync-fab' && !isOwner());
      b.style.display = hide ? 'none' : '';
    }
    var p = document.getElementById('omda-voice-state');
    if (p && off) p.style.display = 'none';
    var bar = document.getElementById('omda-bk-bar');
    if (bar) bar.style.setProperty('display', (off || !isOwner()) ? 'none' : 'flex', 'important');
  }

  function add(b) { if (b && els.indexOf(b) < 0) els.push(b); apply(); }

  function toast(t) {
    var d = document.getElementById('omda-perm-toast');
    if (!d) {
      d = document.createElement('div');
      d.id = 'omda-perm-toast';
      d.setAttribute('dir', 'rtl');
      d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:96px;z-index:2147483600;' +
        'background:#3a1d12;color:#ffe6d5;border:1px solid #b45309;border-radius:12px;' +
        'padding:10px 14px;font:inherit;font-size:14px;line-height:1.6;text-align:center';
      document.body.appendChild(d);
    }
    d.textContent = t;
    d.style.display = 'block';
    clearTimeout(d._t);
    d._t = setTimeout(function () { d.style.display = 'none'; }, 3200);
  }

  /* الشاشات اللي مبتفتحش غير على جهاز المالك */
  var BLOCK = /نسخة احتياطية|نسخ احتياطي|استرجاع|استعادة|الأجهزة|الاجهزه|جهاز جديد|دعوة|كود دعوة|المزامنة|مزامنة|السحابة|الخادم|المفتاح|امسح كل الطلبة|مسح الطلبة/;

  document.addEventListener('click', function (ev) {
    if (isOwner()) return;
    var el = ev.target && ev.target.closest ? ev.target.closest('button,a,[role="button"]') : null;
    if (!el) return;
    var txt = (el.textContent || '').trim();
    if (!txt || txt.length > 60) return;
    if (!BLOCK.test(txt)) return;
    ev.preventDefault();
    ev.stopPropagation();
    toast('ده خاص بجهاز صاحب المنصة بس.');
  }, true);

  /* مين المالك؟ لو الجهاز مربوط بالسيرفر بنسأله، ولو مش مربوط يبقى الجهاز ده لوحده */
  function refreshOwner() {
    var c = cfg();
    if (!c || !c.url || !c.deviceId || !c.key) { owner = true; apply(); return; }
    fetch(c.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
      body: JSON.stringify({ action: 'aiStatus', device: c.deviceId, key: c.key })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok) { owner = !!j.admin; } else { owner = false; }
      apply();
    }).catch(function () { /* الشبكة واقعة: منسيبش الأزرار تظهر بالغلط */ });
  }

  try { new MutationObserver(function () { setTimeout(apply, 30); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
  window.OmdaGate = { add: add, apply: apply, locked: locked, isOwner: isOwner, refreshOwner: refreshOwner, toast: toast };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(refreshOwner, 900); });
  setTimeout(refreshOwner, 1600);
})();
