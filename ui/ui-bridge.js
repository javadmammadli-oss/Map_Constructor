/* =====================================================================
   ui/ui-bridge.js — Classic / Modern keçidi və görünüş qatı ilə mühərrik arasında körpü
   ---------------------------------------------------------------------
   • Seçim localStorage-də saxlanır: javadConstructor.ui.variant = "classic" | "modern".
     Dəyər yoxdursa və ya etibarsızdırsa Classic açılır. localStorage əlçatan deyilsə
     redaktor işləməyə davam edir (seçim sadəcə yadda qalmır).
   • "modern" yalnız Modern uğurla tətbiq olunduqdan sonra yazılır. Tətbiq zamanı xəta
     olarsa qismən dəyişikliklər geri qaytarılır, Classic bərpa olunur, xəta konsola yazılır.
   • UI seçimi xəritənin JSON məlumatına yazılmır; Simple / Pro (body.ui-simple) toxunulmur.
   • Keçid səhifəni yeniləmir, SVG-ni və 3D səhnəni yenidən qurmur, Fit çağırmır:
     2D baxışın mərkəzi və zoom yerində qalır (yalnız viewport ölçüsü dəyişir).
   • Mühərrikin daxili vəziyyəti yalnız oxunur: window.__jcCore (index.html).
   ===================================================================== */
(function(){
  'use strict';
  var KEY = 'javadConstructor.ui.variant';
  var VALID = { classic: true, modern: true };
  var body = document.body;
  var current = 'classic';

  function core(){ return window.__jcCore || null; }
  function readPref(){
    try { var v = window.localStorage.getItem(KEY); return VALID[v] === true ? v : 'classic'; }
    catch (err){ return 'classic'; }
  }
  function savePref(v){ try { window.localStorage.setItem(KEY, v); } catch (err){} }
  // paylaşım linkləri (?view3d=, ?preview=) öz sadə görünüşləri ilə açılır
  function shareMode(){ return body.classList.contains('v3-only') || body.classList.contains('pv-only'); }

  /* görünüş dəyişəndə 2D baxışın mərkəzi eyni dünya nöqtəsində qalsın; zoom dəyişmir */
  function keepView(fn){
    var c = core(), vp = c && c.viewport;
    var w0 = vp ? vp.clientWidth : 0, h0 = vp ? vp.clientHeight : 0;
    fn();
    if (!c || !vp || !w0 || !h0) return;
    var w1 = vp.clientWidth, h1 = vp.clientHeight;
    if (!w1 || !h1 || (w1 === w0 && h1 === h0)) return;
    try {
      c.view.x += (w1 - w0) / 2;
      c.view.y += (h1 - h0) / 2;
      c.applyView();
    } catch (err){ console.error('[UI] baxışın mərkəzini saxlamaq alınmadı', err); }
  }

  var toastEl = null, toastTimer = 0;
  function notify(msg){
    if (!toastEl){
      toastEl = document.createElement('div');
      toastEl.id = 'jc-toast';
      toastEl.setAttribute('role', 'alert');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toastEl.style.display = 'none'; }, 5000);
  }

  function syncSwitch(){
    [['classic', current === 'classic'], ['modern', current === 'modern']].forEach(function(p){
      var b = document.getElementById('ui-variant-' + p[0]); if (!b) return;
      b.classList.toggle('on', p[1]);
      b.setAttribute('aria-checked', p[1] ? 'true' : 'false');
    });
  }

  function toClassic(){
    var M = window.JCModern;
    keepView(function(){
      try { if (M) M.revert(); }
      finally { body.setAttribute('data-ui-variant', 'classic'); }
    });
  }

  function setVariant(v){
    if (VALID[v] !== true) v = 'classic';
    if (shareMode()) v = 'classic';
    if (v === current){ syncSwitch(); return true; }
    if (v === 'modern'){
      var M = window.JCModern;
      try {
        if (!M) throw new Error('ui/ui-modern.js yüklənməyib');
        keepView(function(){ M.apply(); body.setAttribute('data-ui-variant', 'modern'); });
        current = 'modern';
        savePref('modern');
      } catch (err){
        console.error('[UI] Modern görünüş açıla bilmədi — Classic bərpa olunur.', err);
        try { toClassic(); }
        catch (err2){ console.error('[UI] Classic bərpası zamanı xəta:', err2); body.setAttribute('data-ui-variant', 'classic'); }
        current = 'classic';
        savePref('classic');
        syncSwitch();
        notify('Modern görünüş açıla bilmədi, Classic bərpa olundu. Xəritə toxunulmayıb. Ətraflı məlumat konsoldadır.');
        return false;
      }
    } else {
      try { toClassic(); }
      catch (err){ console.error('[UI] Classic-ə keçid zamanı xəta:', err); }
      current = 'classic';
      savePref('classic');
    }
    syncSwitch();
    return true;
  }

  function buildSwitch(){
    var host = document.getElementById('ui-mode');
    if (!host || document.getElementById('ui-variant')) return;
    var sw = document.createElement('div');
    sw.id = 'ui-variant';
    sw.className = 'ui-mode';
    sw.setAttribute('role', 'radiogroup');
    sw.setAttribute('aria-label', 'Görünüş: Classic və ya Modern');
    [['classic', 'Classic', 'Classic — hazırkı interfeys'],
     ['modern', 'Modern', 'Modern — yeni dizayn (açıq / tünd mövzu). Seçim bu brauzerdə yadda qalır.']].forEach(function(d){
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'ui-variant-' + d[0];
      b.setAttribute('role', 'radio');
      b.title = d[2];
      b.textContent = d[1];
      b.addEventListener('click', function(){ setVariant(d[0]); });
      sw.appendChild(b);
    });
    host.parentNode.insertBefore(sw, host.nextSibling);
  }

  /* ---- görünüş qatının oxuduğu məlumat (dəyişmir) ---- */
  // xəritə dəyişibmi: tarixçənin cari addımı + aktiv mərtəbə + mərtəbə sayı
  function revision(){
    var c = core(); if (!c) return null;
    try { var s = c.floorSvgs(); return [c.historyTop(), c.activeFloor(), s.length]; } catch (err){ return null; }
  }
  // bütün mərtəbələrdə yer sayı və yer rəngləri (eyni tərif: id SEAT_ / CHAIR_ ilə başlayan elementlər)
  function seatStats(){
    var c = core(); if (!c) return null;
    var total = 0, by = Object.create(null);
    c.floorSvgs().forEach(function(svg){
      if (!svg || !svg.querySelectorAll) return;
      var ns = svg.querySelectorAll('[id^="SEAT_"],[id^="CHAIR_"]');
      total += ns.length;
      for (var i = 0; i < ns.length; i++){
        var f = (ns[i].getAttribute('fill') || '').toLowerCase();
        if (f) by[f] = (by[f] || 0) + 1;
      }
    });
    var colors = Object.keys(by).map(function(k){ return { color: k, count: by[k] }; }).sort(function(a, b){ return b.count - a.count; });
    return { total: total, colors: colors };
  }

  window.JCBridge = {
    setVariant: setVariant,
    getVariant: function(){ return current; },
    storageKey: KEY,
    revision: revision,
    seatStats: seatStats
  };

  function init(){
    if (!body.getAttribute('data-ui-variant')) body.setAttribute('data-ui-variant', 'classic');
    if (shareMode()) return;
    buildSwitch();
    syncSwitch();
    if (readPref() === 'modern') setVariant('modern');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
