(function(){
if(!("serviceWorker" in navigator))return;
/* نفس قاعدة البناء: الـ?v= اللي في index.html */
var BUILD=(function(){
  try{
    var s=document.currentScript;
    if(!s){ var all=document.getElementsByTagName("script");
      for(var i=all.length-1;i>=0;i--){ if(/app-core\.js/.test(all[i].src||"")){ s=all[i]; break; } } }
    var m=s&&/[?&]v=([^&]+)/.exec(s.src||"");
    if(m&&m[1]) return decodeURIComponent(m[1]);
  }catch(e){}
  return "2026-12-28T28-00Z";
})();
var had=!!navigator.serviceWorker.controller,once=false;
/* النسخة الجديدة بتاخد مكان القديمة من غير ما نعيد تحميل الصفحة اللي قدامه.
   اللي بيقرر يعمل تحديث دلوقتي هو شريط «في تحديث جديد للمنصة — دوس هنا»،
   والنسخة الجديدة بتشتغل لوحدها من أول فتحة جاية. */
navigator.serviceWorker.addEventListener("controllerchange",function(){
  if(!had)return;
  once=true;
});
window.addEventListener("load",function(){try{if(window.OmdaStore&&window.OmdaStore.boot)window.OmdaStore.boot().catch(function(){})}catch(e0z){}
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
    if((!last||Date.now()-last>WEEK)&&(get("sc-students.v4.0")||get("sc-students.v5.idx")))showBar(true);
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
    var st=kv["sc-students.v4.0"]||"",st5=kv["sc-students.v5.idx"]||"";
    if(n<120||(st.length<10&&st5.length<10))return null;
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
  /* البناء اللي الصفحة شايلاه = الـ?v= اللي في index.html، مش رقم مكتوب هنا.
     قبل كده كان رقم ثابت محدش بيغيّره، فالصفحة تفضل فاكرة نفسها نسخة قديمة
     مهما مسحنا الكاش، وشريط «في تحديث جديد» يفضل راجع كل مرة. */
  var BUILD=(function(){
    try{
      var s=document.currentScript;
      if(!s){ var all=document.getElementsByTagName("script");
        for(var i=all.length-1;i>=0;i--){ if(/app-core\.js/.test(all[i].src||"")){ s=all[i]; break; } } }
      var m=s&&/[?&]v=([^&]+)/.exec(s.src||"");
      if(m&&m[1]) return decodeURIComponent(m[1]);
    }catch(e){}
    return "2026-12-28T28-00Z";
  })();
  var pill=null;
  function hidePill(keepOff){
    try{ if(pill&&pill.parentNode) pill.parentNode.removeChild(pill); }catch(e){}
    pill=null;
    if(keepOff){ try{ sessionStorage.setItem("omda-pill-off",BUILD); }catch(e){} }
  }
  function showPill(build){
    var label = (typeof build === "string" && build.indexOf("—") >= 0) ? build : "في تحديث جديد للمنصة — دوس هنا";
    if(pill) return;
    try{ if(sessionStorage.getItem("omda-pill-off")===BUILD) return; }catch(e){}
    pill=document.createElement("div");
    pill.setAttribute("dir","rtl");
    pill.style.cssText="position:relative;margin:8px 12px 0 12px;z-index:2147483000;background:#0e6b5f;color:#eaf7f4;border:1px solid #14897a;border-radius:14px;padding:10px 44px 10px 14px;font:inherit;font-size:15px;font-weight:700;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer";
    var txt=document.createElement("span");
    txt.textContent=label;
    var x=document.createElement("button");
    x.type="button";
    x.setAttribute("aria-label","قفل التنبيه");
    x.textContent="\u00d7";
    x.style.cssText="position:absolute;left:6px;top:50%;transform:translateY(-50%);width:32px;height:32px;border-radius:50%;border:1px solid #14897a;background:rgba(0,0,0,.25);color:#eaf7f4;font:inherit;font-size:19px;line-height:1;cursor:pointer";
    x.onclick=function(ev){ try{ ev.stopPropagation(); }catch(e){} hidePill(true); };
    pill.appendChild(txt);
    pill.appendChild(x);
    pill.onclick=function(){ try{ txt.textContent="بحدّث…"; }catch(e){} hardReload(); };
    try{ document.body.insertBefore(pill, document.body.firstChild); }catch(e){ document.body.appendChild(pill); }
    setTimeout(function(){ hidePill(false); },20000);
  }
  try{ window.omdaUpdateNotice = showPill; }catch(e){}
  try{ window.__omdaBuild = BUILD; document.documentElement.setAttribute("data-build", BUILD); }catch(e){}

  /* تحديث حقيقي: بنمسح الكاش وبنشيل الـservice worker القديم قبل ما نعيد التحميل،
     وبعدها بنفتح الصفحة ببارامتر جديد عشان السيرفر والكاش ميرجعوش النسخة القديمة. */
  var reloading=false;
  function lastReloadAt(){ try{ return Number(sessionStorage.getItem("omda-reload-at")||0)||0; }catch(e){ return 0; } }
  function markReload(){ try{ sessionStorage.setItem("omda-reload-at",String(Date.now())); }catch(e){} }
  function hardReload(){
    if(reloading) return;
    /* دوسة تانية ورا الأولى بثانية: مفيش إعادة تحميل تانية */
    if(Date.now()-lastReloadAt()<6000) return;
    reloading=true;
    markReload();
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
        /* المقارنة على رقم البناء نفسه (اللي بعد آخر T) مش على التاريخ اللي قبله:
           لو التاريخ اختلف لوحده، الصفحة كانت بتفضل شايفة «فيه تحديث» للأبد. */
        var idOf=function(b){ b=String(b||""); var i=b.lastIndexOf("T"); return i>=0?b.slice(i+1):b; };
        if(!j||!j.build||idOf(j.build)===idOf(BUILD)){ try{ sessionStorage.removeItem("omda-update-tries"); }catch(e){} return; }
        /* تحديث واحد صامت أول ما التطبيق يفتح: نمسح الكاش ونعيد التحميل مرة واحدة لكل بناء.
           لو بعدها لسه فيه فرق، بنعرض الزرار وبس — مفيش ريفريش تاني، فمفيش لوب. */
        var g="omda-auto-"+String(j.build);
        var tried=false;
        try{ tried=sessionStorage.getItem(g)==="1"; }catch(e){}
        if(!tried){
          try{ sessionStorage.setItem(g,"1"); }catch(e){}
          var go=function(){
            var p=null;
            try{ p=caches.keys().then(function(ks){ return Promise.all(ks.map(function(k){ return caches.delete(k); })); }); }catch(e){}
            Promise.resolve(p).catch(function(){}).then(function(){
              try{
                var u=new URL(location.href);
                u.searchParams.set("b",String(j.build));
                u.searchParams.set("t",String(Date.now()));
                location.replace(u.toString());
              }catch(e){ try{ location.reload(); }catch(e2){} }
            });
          };
          try{
            if(navigator.serviceWorker&&navigator.serviceWorker.getRegistrations){
              navigator.serviceWorker.getRegistrations().then(function(rs){
                rs.forEach(function(r){ try{ r.update&&r.update(); }catch(e){} });
                go();
              }).catch(go);
              return;
            }
          }catch(e){}
          go();
          return;
        }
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

  /* زرار صغير لجهاز المساعد: كلمة سر الجهاز من غير ما يفتح شاشة المالك */
  function keyFab() {
    var b = document.getElementById('omda-key-fab');
    if (b) return b;
    b = document.createElement('button');
    b.id = 'omda-key-fab';
    b.type = 'button';
    b.setAttribute('aria-label', 'كلمة سر الجهاز');
    b.title = 'كلمة سر الجهاز';
    b.textContent = '🔑';
    b.style.cssText = 'position:fixed;left:14px;bottom:150px;z-index:2147482000;width:52px;height:52px;border-radius:50%;border:1px solid rgba(94,234,212,.45);background:#0b2f2d;color:#5eead4;font-size:22px;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,.35)';
    b.onclick = function () {
      try {
        var S = window.OmdaSync;
        if (S && S.open) { S.open(); if (S.joinPw) S.joinPw(); }
      } catch (e) {}
    };
    document.body.appendChild(b);
    return b;
  }

  function apply() {
    var off = locked();
    try {
      var kf = keyFab();
      var c0 = cfg();
      var helper = !!(c0 && c0.url && c0.deviceId && c0.key) && !isOwner();
      kf.style.display = (off || !helper) ? 'none' : 'flex';
    } catch (e0) {}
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
    hideMsg();
  }

  /* جهاز المساعد مبيوصلش لرسالة لطالب ولا لولي أمر: الأزرار بتتشال من الشاشة */
  var MSG_TXT = /رسالة لولي الأمر|رسالة للطالب|ابعت الكارت|رسايل المجموعة|افتح واتساب/;
  /* شاشة المزامنة على جهاز المساعد: زامن الآن وبس */
  var HIDE_EXACT = ['تغيير السيرفر', 'انسخ كود السيرفر', 'فصل الجهاز ده', 'دعوة جهاز جديد', 'الأجهزة', 'استيراد طلبة'];
  var hid = [];
  function hideMsg() {
    if (isOwner()) {
      for (var k = 0; k < hid.length; k++) { if (hid[k] && hid[k].style) hid[k].style.removeProperty('display'); }
      hid.length = 0;
      return;
    }
    if (!MSG_TXT) return;
    var n = document.querySelectorAll('a[href],button,[role="button"]');
    for (var i = 0; i < n.length; i++) {
      var el = n[i];
      var href = (el.getAttribute && el.getAttribute('href')) || '';
      var hit = /^(https?:\/\/)?(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp:)/i.test(href);
      if (!hit) {
        var t = (el.textContent || '').trim();
        hit = !!t && t.length <= 40 && (MSG_TXT.test(t) || HIDE_EXACT.indexOf(t) >= 0);
      }
      if (hit) { el.style.setProperty('display', 'none', 'important'); if (hid.indexOf(el) < 0) hid.push(el); }
    }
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
  var BLOCK = /نسخة احتياطية|نسخ احتياطي|استرجاع|استعادة|الأجهزة|الاجهزه|جهاز جديد|دعوة|كود دعوة|المزامنة|مزامنة|السحابة|الخادم|المفتاح|امسح كل الطلبة|مسح الطلبة|رسالة لولي الأمر|رسالة للطالب|ابعت الكارت|رسايل المجموعة|افتح واتساب|استيراد طلبة/;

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
  /* جهاز المساعد: بيفتح رابط الدعوة ويلاقي شاشة باسورد بس، من غير كود جهاز ولا سحابة */
  function joinTarget() {
    try {
      var m = String(location.hash || '').match(/[#&]join=([^&]+)/);
      if (!m) return '';
      return decodeURIComponent(atob(decodeURIComponent(m[1])));
    } catch (e) { return ''; }
  }
  /* رابط الجهاز نفسه: #d=<deviceId> — بيفتح المنصة على طول ويسأل على كلمة سر
     الجهاز بس. ده رابط المساعد الدائم بعد أول دخول. */
  function devTarget() {
    try {
      var m = String(location.hash || '').match(/[#&]d=([^&]+)/);
      return m ? decodeURIComponent(m[1]) : '';
    } catch (e) { return ''; }
  }
  function stripHash() {
    try { history.replaceState(null, '', location.pathname + location.search); }
    catch (e) { try { location.hash = ''; } catch (e2) {} }
  }
  function joinGate() {
    var dv = devTarget();
    if (dv) {
      var c2 = cfg();
      if (c2 && c2.deviceId && String(c2.deviceId) === String(dv)) { stripHash(); return; }
      if (c2 && c2.deviceId) { stripHash(); toast('الرابط ده لجهاز تاني — افتح رابط جهازك.'); return; }
      stripHash();
      /* المتصفح اتمسح: مفيش مفتاح على الجهاز، فالرابط لوحده مش كفاية */
      var w0 = document.createElement('div');
      w0.id = 'omda-device-gone';
      w0.setAttribute('dir', 'rtl');
      w0.style.cssText = 'position:fixed;inset:0;z-index:2147483700;background:#061a1d;color:#f2fbfa;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;line-height:1.9';
      w0.innerHTML = '<div style="max-width:360px"><div style="font-size:1.3rem;font-weight:800;margin-bottom:10px">الجهاز ده محتاج يدخل من جديد</div>' +
        '<div style="color:#a9c9c6;font-size:14px">بيانات المتصفح على الجهاز ده اتمسحت، ومفتاح الجهاز كان عليها. اطلب من صاحب المنصة دعوة جديدة (رابط + باسورد) وهتدخل في دقيقة.</div></div>';
      document.body.appendChild(w0);
      return;
    }
    var target = joinTarget();
    if (!target) return;
    /* الجهاز مربوط خلاص: رابط الدعوة مفتاح دخول لمرة واحدة بس. بعد الربط
       الرابط بيفتح المنصة عادي ويسأل على كلمة سر الجهاز نفسه، ومش بيرجع
       لشاشة «ربط الجهاز» ولا بيطلب باسورد من محمد تاني. */
    var paired = cfg();
    var wasRevoked = false;
    try { wasRevoked = localStorage.getItem('omda-revoked.v1') === '1'; } catch (e) {}
    if (paired && paired.url && paired.deviceId && paired.key && !wasRevoked) {
      try { history.replaceState(null, '', location.pathname + location.search); }
      catch (e) { try { location.hash = ''; } catch (e2) {} }
      return;
    }
    var oldRev = document.getElementById('omda-revoked');
    if (oldRev && oldRev.parentNode) oldRev.parentNode.removeChild(oldRev);
    var wrap = document.createElement('div');
    wrap.id = 'omda-join';
    wrap.setAttribute('dir', 'rtl');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483700;background:#061a1d;color:#f2fbfa;display:flex;align-items:center;justify-content:center;padding:24px';
    var card = document.createElement('div');
    card.style.cssText = 'width:100%;max-width:380px;display:flex;flex-direction:column;gap:14px';
    var h = document.createElement('div');
    h.style.cssText = 'font-size:1.6rem;font-weight:800;text-align:center';
    h.textContent = 'ربط الجهاز';
    var p1 = document.createElement('p');
    p1.style.cssText = 'text-align:center;color:#a9c9c6;margin:0';
    p1.textContent = 'اكتب الباسورد اللي وصلك';
    var inp = document.createElement('input');
    inp.type = 'password';
    inp.dir = 'ltr';
    inp.setAttribute('aria-label', 'الباسورد');
    inp.setAttribute('placeholder', 'الباسورد');
    inp.style.cssText = 'height:48px;border-radius:10px;border:1px solid rgba(94,234,212,.35);background:rgba(255,255,255,.08);color:#f2fbfa;font-size:1.2rem;text-align:center;letter-spacing:4px';
    var err = document.createElement('p');
    err.style.cssText = 'color:#ff8a80;text-align:center;margin:0;min-height:20px';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'دخول';
    btn.style.cssText = 'height:52px;border-radius:12px;border:0;background:#2dd4bf;color:#04211f;font-size:1.15rem;font-weight:800';
    var busy = false;
    btn.onclick = function () {
      if (busy) return;
      var S = window.OmdaSync;
      if (!S || !S.joinVault) { err.textContent = 'الصفحة لسه بتحمل، جرب تاني.'; return; }
      busy = true;
      err.textContent = '';
      var nm = '';
      try { var _n = String(location.hash || '').match(/[#&]n=([^&]+)/); if (_n) nm = decodeURIComponent(_n[1]); } catch (e) {}
      S.joinVault(target, String(inp.value || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), nm || 'جهاز مساعد')
        .then(function () {
          var nm = '';
          try { var _n2 = String(location.hash || '').match(/[#&]n=([^&]+)/); if (_n2) nm = decodeURIComponent(_n2[1]); } catch (e) {}
          if (!nm) { try { nm = String((cfg() || {}).label || ''); } catch (e) {} }
          card.innerHTML = '';
          var g = document.createElement('div');
          g.style.cssText = 'font-size:1.5rem;font-weight:800;text-align:center;line-height:1.9';
          g.textContent = 'أهلا' + (nm ? ' ' + nm : '');
          card.appendChild(g);
          /* رابط الجهاز: يتفتح بعد كده ويسأل على كلمة سر الجهاز بس */
          try {
            var cj = cfg();
            if (cj && cj.deviceId) {
              var myLink = location.origin + location.pathname + '#d=' + encodeURIComponent(cj.deviceId);
              var lb = document.createElement('div');
              lb.style.cssText = 'margin-top:14px;padding:12px;border:1px solid #14524d;border-radius:12px;background:#08282a;text-align:right';
              lb.innerHTML = '<div style="font-size:13px;color:#9fc4bf;margin-bottom:6px">رابط الجهاز ده — احفظه، ده اللي هتدخل بيه بعد كده:</div>' +
                '<div style="font-size:11px;direction:ltr;text-align:left;word-break:break-all;color:#5eead4">' + myLink.replace(/</g, '&lt;') + '</div>';
              card.appendChild(lb);
            }
          } catch (e) {}
          setTimeout(function () {
            try { sessionStorage.setItem('omda-unlocked', '1'); } catch (e) {}
            /* بعد الربط لازم خطوة كلمة سر الجهاز — من غيرها الرجوع بعد مسح المتصفح مستحيل.
               لو الشاشة مش متاحة لأي سبب، بنفتح لوحة المزامنة اللي فيها نفس الخانة. */
            var went = false;
            try {
              var S2 = window.OmdaSync;
              if (S2 && S2.open && S2.joinPw) { wrap.parentNode && wrap.parentNode.removeChild(wrap); S2.open(); S2.joinPw(); went = true; }
            } catch (e) {}
            if (went) return;
            try {
              if (window.OmdaSync && window.OmdaSync.open) { window.OmdaSync.open(); return; }
            } catch (e) {}
            try { location.replace(location.pathname + location.search); } catch (e) { location.hash = ''; location.reload(); }
          }, 1400);
        })
        .catch(function (e) {
          busy = false;
          var m = (e && e.message) || '';
          err.textContent = m === 'invite_invalid' ? 'الباسورد مش صح أو مستعمل.'
            : m === 'invite_expired' ? 'الباسورد انتهى — اطلب واحد جديد من محمد.'
            : m === 'invite_required' ? 'اكتب الباسورد.'
            : 'مقدرتش أربط الجهاز، جرب تاني.';
        });
    };
    inp.onkeydown = function (ev) { if (ev.key === 'Enter') btn.onclick(); };
    card.appendChild(h); card.appendChild(p1); card.appendChild(inp); card.appendChild(err); card.appendChild(btn);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  /* جهاز اتلغى: مفيش بيانات ومفيش شاشات، رسالة وخلاص */
  function revokedOut() {
    try { if (typeof window.__omdaWipeAll === 'function') window.__omdaWipeAll(); } catch (e) {}
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (/^sc-students\./.test(k)) localStorage.removeItem(k);
      });
    } catch (e) {}
    var w = document.getElementById('omda-revoked');
    if (!w) {
      w = document.createElement('div');
      w.id = 'omda-revoked';
      w.setAttribute('dir', 'rtl');
      w.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:#061a1d;color:#f2fbfa;display:flex;align-items:center;justify-content:center;padding:28px;text-align:center;font-size:1.15rem;line-height:1.9';
      document.body.appendChild(w);
    }
    w.textContent = 'الجهاز ده اتلغى من عند صاحب المنصة، ومش هيفتح المنصة تاني. لو محتاجه، اطلب منه يبعتلك دعوة جديدة.';
  }
  function revokedGate() {
    /* رابط دعوة جديد بياخد الأولوية: الجهاز اللي اتلغى قبل كده لازم يقدر يدخل من جديد */
    if (joinTarget()) {
      var old = document.getElementById('omda-revoked');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      return;
    }
    var c = cfg();
    if (!c || !c.url || !c.deviceId || !c.key) return;
    if (c.admin === true) return;
    fetch(c.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
      body: JSON.stringify({ action: 'aiStatus', device: c.deviceId, key: c.key })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok === false) {
        try { localStorage.setItem('omda-revoked.v1', '1'); } catch (e0) {}
        revokedOut();
        setTimeout(function () { try { if (typeof window.__omdaWipeAll === 'function') window.__omdaWipeAll(); } catch (e) {} }, 1500);
        setTimeout(function () { try { if (typeof window.__omdaWipeAll === 'function') window.__omdaWipeAll(); } catch (e) {} }, 4000);
      }
    }).catch(function () {});
  }

  /* هل الطالب كان غايب في آخر حصة اتسجلت لمجموعته؟ (المتأخر بيتحسب حاضر)
     آخر حصة = أكبر أسبوع مسجل قبل الحصة اللي بنسجلها، والطالب لازم يكون له
     تاريخ حضور قبل كده، وإلا مفيش «سابق» أصلاً. */
  window.omdaPrevAbsent = function (students, st, curWeek) {
    try {
      curWeek = Number(curWeek) || 0;
      if (!st || !(curWeek > 0)) return false;
      var att = Number(st.att || 0);
      var late = st.attLate || {};
      function presentAt(w) {
        if (Math.floor(att / Math.pow(2, w - 1)) % 2 === 1) return true;
        return Number(late[String(w)] || 0) > 0;
      }
      var grp = String(st.group || '').trim();
      var seen = {};
      (students || []).forEach(function (x) {
        if (String(x.group || '').trim() !== grp) return;
        Object.keys(x.attDates || {}).forEach(function (k) { var w = Number(k); if (w >= 1) seen[w] = 1; });
        Object.keys(x.attLate || {}).forEach(function (k) { var w = Number(k); if (w >= 1) seen[w] = 1; });
      });
      var weeks = Object.keys(seen).map(Number).filter(function (w) { return w < curWeek; }).sort(function (a, b) { return b - a; });
      if (!weeks.length) return false;
      var own = Object.keys(st.attDates || {}).map(Number).filter(function (w) { return w >= 1 && w < curWeek; });
      if (!own.length) return false;
      return !presentAt(weeks[0]);
    } catch (e) { return false; }
  };
  window.OmdaGate = { add: add, apply: apply, locked: locked, isOwner: isOwner, refreshOwner: refreshOwner, toast: toast };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(joinGate, 400); setTimeout(revokedGate, 1400); setTimeout(refreshOwner, 900); });
  setTimeout(refreshOwner, 1600);
})();
