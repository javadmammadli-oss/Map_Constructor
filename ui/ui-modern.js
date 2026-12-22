/* =====================================================================
   ui/ui-modern.js — Modern görünüş qatı (Phase 1)
   ---------------------------------------------------------------------
   Yalnız görünüşü dəyişir. Məlumat modeli, seçim, tarixçə, SVG və 3D
   render mexanizminə toxunmur; bütün əməliyyatlar mövcud düymələri və
   funksiyaları çağırır.

   Qaydalar:
   • Düzülüşün əsas hissəsi CSS-dədir (ui/ui-modern.css).
   • Yeri dəyişməli olan mövcud elementlər köçürülür; köhnə yerində şərh
     (yer tutucu) qalır və Classic-ə qayıdanda element ora qaytarılır.
   • Yeni elementlər bir dəfə yaradılır, dinləyiciləri bir dəfə qeydə alınır.
     Classic-də DOM-dan çıxarılır, Modern-də yenidən qoşulur (təkrar ID yoxdur).
   • Keçidi window.JCBridge (ui/ui-bridge.js) idarə edir: apply() xəta atarsa,
     revert() qismən edilmiş bütün dəyişiklikləri geri qaytarır.
   ===================================================================== */
(function(){
  'use strict';
  var doc = document;
  var byId = function(id){ return doc.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------- vahid konturlu ikon dəsti (24×24, stroke) ---------- */
  var ICON = {
    undo:'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',
    redo:'m15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',
    eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
    eyeOff:'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6a9.6 9.6 0 0 0 4.4-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2',
    cube:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
    flat:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    file:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h6',
    save:'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7',
    download:'M12 4v11m-5-5 5 5 5-5M5 20h14',
    upload:'M12 15V4m-5 5 5-5 5 5M5 20h14',
    star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
    camera:'M4 8h3l2-3h6l2 3h3v11H4zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
    fit:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    frame:'M7 3v18M17 3v18M3 7h18M3 17h18',
    pen:'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    layers:'m12 3 9 5-9 5-9-5zM3 13l9 5 9-5',
    more:'M5 12h.01M12 12h.01M19 12h.01',
    sun:'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    moon:'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z',
    globe:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3',
    folder:'M3 6h6l2 2h10v11H3z',
    panel:'M3 4h18v16H3zM15 4v16',
    close:'M6 6l12 12M18 6 6 18',
    dots:'M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01',
    plat:'M3 17h18M5 17v-6h14v6M8 11V8h8v3',
    selector:'M4 4h4M10 4h4M16 4h4v4M20 10v4M20 16v4h-4M14 20h-4M8 20H4v-4M4 14v-4M4 8V4',
    film:'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M16 9h4M4 15h4M16 15h4'
  };
  var THICK = { more: 1, dots: 1 };
  function icon(name){
    var s = doc.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'jc-ic');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', THICK[name] ? '3' : '1.85');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    var p = doc.createElementNS(SVGNS, 'path');
    p.setAttribute('d', ICON[name] || '');
    s.appendChild(p);
    return s;
  }
  function mk(tag, attrs, kids){
    var e = doc.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function(k){ e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function(k){ if (k != null) e.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k); });
    return e;
  }
  function lbl(text){ return mk('span', { 'class': 'jc-lbl' }, [text]); }

  /* ---------- tətbiq edilmiş dəyişikliklərin qeydi (geri qaytarmaq üçün) ---------- */
  var applied = false, built = false;
  var moves = [];        // { el, mark }   — köçürülmüş mövcud elementlər
  var attached = [];     // yalnız Modern-də DOM-da olan yeni elementlər
  var swaps = [];        // düymə yazılarının ikonlu variantı
  var classMarks = [];   // [element, sinif] — mövcud elementlərə əlavə edilən siniflər
  var steppers = [];     // { inp, minus, plus }
  var ui = {};

  function moveTo(el, parent, before){
    if (!el || !parent || !el.parentNode) return;
    var mark = doc.createComment('jc-modern: ' + (el.id || el.className || el.tagName));
    el.parentNode.insertBefore(mark, el);
    moves.push({ el: el, mark: mark });
    parent.insertBefore(el, before || null);
  }
  function attach(el, parent, before){
    if (!el || !parent) return;
    parent.insertBefore(el, before || null);
    if (attached.indexOf(el) < 0) attached.push(el);
  }
  function addClass(el, cls){
    if (!el || el.classList.contains(cls)) return;
    el.classList.add(cls);
    classMarks.push([el, cls]);
  }

  /* ---------- açılan menyular (mövcud .tb-dd-wrap / .tb-menu davranışı ilə eyni) ---------- */
  function closeMyMenus(){ [ui.more, ui.exp].forEach(function(d){ if (d) d.wrap.classList.remove('open'); }); }
  function closeAllMenus(){ doc.querySelectorAll('.tb-dd-wrap.open').forEach(function(w){ w.classList.remove('open'); }); }
  function dropdown(id, text, ic, once, primary){
    var wrap = mk('div', { 'class': 'tb-dd-wrap right jc-dd', id: id });
    var b = mk('button', { type: 'button', 'class': 'lt-btn tb-dd' + (primary ? ' jc-primary' : ''), id: id + '-btn', 'aria-haspopup': 'true', title: text },
      [icon(ic), lbl(text), mk('span', { 'class': 'tb-caret', 'aria-hidden': 'true' }, ['▾'])]);
    var menu = mk('div', { 'class': 'tb-menu' + (once ? ' once' : ''), id: id + '-menu' });
    wrap.appendChild(b); wrap.appendChild(menu);
    b.addEventListener('click', function(e){
      e.stopPropagation();
      var open = !wrap.classList.contains('open');
      closeAllMenus();
      if (open){ wrap.classList.add('open'); syncProxies(menu); }
    });
    return { wrap: wrap, btn: b, menu: menu };
  }
  function hdr(text, cls){ return mk('div', { 'class': 'tb-h' + (cls ? ' ' + cls : '') }, [text]); }
  // menyu bəndi mövcud düyməni çağırır (eyni funksiya, eyni yoxlamalar)
  function proxy(text, ic, targetId, cls){
    var b = mk('button', { type: 'button', 'class': 'lt-btn jc-mi' + (cls ? ' ' + cls : ''), 'data-target': targetId }, [icon(ic), lbl(text)]);
    b.addEventListener('click', function(){ var t = byId(targetId); if (t && !t.disabled) t.click(); });
    return b;
  }
  function syncProxies(menu){
    menu.querySelectorAll('.jc-mi[data-target]').forEach(function(b){
      var t = byId(b.getAttribute('data-target'));
      b.disabled = !t || !!t.disabled;
      if (t && t.title && !b.title) b.title = t.title;
    });
  }

  /* ---------- mövzu və nöqtəli tor (yalnız interfeys; localStorage) ---------- */
  var THEME_KEY = 'javadConstructor.ui.theme', GRID_KEY = 'javadConstructor.ui.grid';
  function store(k, v){ try { window.localStorage.setItem(k, v); } catch (err){} }
  function load(k){ try { return window.localStorage.getItem(k); } catch (err){ return null; } }
  function theme(){ return doc.body.getAttribute('data-ui-theme') === 'dark' ? 'dark' : 'light'; }
  function setTheme(t, save){
    t = t === 'dark' ? 'dark' : 'light';
    doc.body.setAttribute('data-ui-theme', t);
    if (ui.theme){
      ui.theme.replaceChild(icon(t === 'dark' ? 'sun' : 'moon'), ui.theme.firstChild);
      var tip = t === 'dark' ? 'Açıq mövzuya keç' : 'Tünd mövzuya keç';
      ui.theme.title = tip; ui.theme.setAttribute('aria-label', tip);
    }
    if (save) store(THEME_KEY, t);
  }
  function gridOn(){ return doc.body.getAttribute('data-ui-grid') !== 'off'; }
  function setGrid(on, save){
    doc.body.setAttribute('data-ui-grid', on ? 'on' : 'off');
    if (ui.gridBtn){ ui.gridBtn.classList.toggle('active', on); ui.gridBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    if (save) store(GRID_KEY, on ? 'on' : 'off');
  }

  /* ---------- 2D / 3D seçimi: mövcud #btn-3d düyməsini çağırır ---------- */
  function is3D(){ var b = byId('btn-3d'); return !!(b && b.classList.contains('active')); }
  function syncDim(){
    if (!ui.dim) return;
    var on = is3D();
    ui.dim2.setAttribute('aria-pressed', on ? 'false' : 'true');
    ui.dim3.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  /* ---------- rəqəm sahələri üçün [−][n][+] (yalnız sadə sayğaclar) ----------
     Klik = brauzerin öz ox düyməsi ilə eyni: stepUp/stepDown (min, max, step qorunur),
     sonra 'input' və 'change'. Yarat / Yenidən qur tələb edən sahələr (rowCount, seatsPerRow)
     özbaşına heç nə qurmur — bu sahələrin dinləyicisi yoxdur, dəyər yalnız düymə ilə tətbiq olunur. */
  var STEP_IDS = ['rowCount', 'seatsPerRow', 'startRowNum', 'startSeatNum', 'relabelStart', 'tableChairCount',
    'tableSideTop', 'tableSideBottom', 'tableSideLeft', 'tableSideRight', 'gaSeats'];
  function stepInput(inp, d){
    if (inp.disabled || inp.readOnly) return;
    var before = inp.value;
    try { if (d > 0) inp.stepUp(); else inp.stepDown(); }
    catch (err){
      var v = parseFloat(inp.value); if (!isFinite(v)) v = 0;
      var s = parseFloat(inp.step); if (!isFinite(s) || s <= 0) s = 1;
      v += d * s;
      var mn = parseFloat(inp.min), mx = parseFloat(inp.max);
      if (isFinite(mn)) v = Math.max(mn, v);
      if (isFinite(mx)) v = Math.min(mx, v);
      inp.value = String(v);
    }
    if (inp.value === before) return;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function stepBtn(inp, d){
    var name = '';
    var l = inp.id && doc.querySelector('label[for="' + inp.id + '"]');
    if (!l && inp.parentNode) l = inp.parentNode.querySelector('label');
    if (l) name = (l.textContent || '').trim();
    var b = mk('button', { type: 'button', 'class': 'jc-step-btn', 'data-d': String(d), tabindex: '-1',
      'aria-label': (name ? name + ' — ' : '') + (d < 0 ? 'azalt' : 'artır'), title: d < 0 ? 'Azalt' : 'Artır' }, [d < 0 ? '−' : '+']);
    b.addEventListener('mousedown', function(e){ e.preventDefault(); });   // fokus sahədə qalsın
    b.addEventListener('click', function(e){ e.preventDefault(); stepInput(inp, d); });
    return b;
  }

  /* ---------- düymə yazıları: emoji əvəzinə konturlu ikon (orijinal mətn yadda saxlanır) ---------- */
  var LABELS = [
    ['btn-quick-save', 'Saxla', 'save'],
    ['btn-preview', 'Alıcı kimi bax', 'eye'],
    ['btn-sel-save', 'Seçimi saxla', 'star'],
    ['btn-cam-save', 'Kameranı saxla', 'camera'],
    ['btn-plat2d', 'Platforma 2D', 'plat'],
    ['btn-hide-sel', 'Selector', 'selector'],
    ['btn-hide-bool', 'Boolean / Platforma', 'eyeOff'],
    ['btn-artboard-fit', 'Artboard', 'frame'],
    ['btn-edit-seats', 'Edit seats', 'pen'],
    ['btn-ol-2d', 'Outliner', 'layers'],
    ['btn-3d-fit', 'Sığdır', 'fit'],
    ['btn-ol-3d', 'Outliner', 'layers'],
    ['tb-dd-cam', 'Baxış', 'eye'],
    ['tb-dd-scene', 'Səhnə', 'film'],
    ['btn-zoom-reset', '', 'fit'],
    ['btn-maps-dir', 'Qovluq seç', 'folder'],
    ['btn-map-save', 'Yadda saxla', 'save'],
    ['btn-map-export', 'Fayla ixrac', 'download'],
    ['btn-map-import', 'Fayldan idxal', 'upload']
  ];
  var swapCache = {};
  function swapLabel(id, text, ic){
    var b = byId(id); if (!b) return;
    var tn = null;
    for (var n = b.firstChild; n; n = n.nextSibling){ if (n.nodeType === 3 && n.data.trim()){ tn = n; break; } }
    if (!tn) return;
    var rec = swapCache[id] || (swapCache[id] = { ic: icon(ic), span: text ? lbl(text) : null });
    rec.btn = b; rec.tn = tn; rec.data = tn.data;
    tn.data = '';
    b.insertBefore(rec.ic, tn);
    if (rec.span) b.insertBefore(rec.span, tn);
    swaps.push(rec);
  }
  function restoreLabels(){
    for (var i = swaps.length - 1; i >= 0; i--){
      var r = swaps[i];
      if (r.ic.parentNode) r.ic.parentNode.removeChild(r.ic);
      if (r.span && r.span.parentNode) r.span.parentNode.removeChild(r.span);
      if (r.tn.data === '') r.tn.data = r.data;          // proqram yazını bu vaxt dəyişibsə, yenisi qalır
    }
    swaps = [];
  }

  /* ---------- status sətri: kateqoriyalar | alət və seçim | yer sayı və zoom ---------- */
  var lightRaf = 0, heavyTimer = 0, lastRev = null, revTimer = 0;
  function revChanged(rev){ return !!rev && (!lastRev || rev.some(function(v, i){ return v !== lastRev[i]; })); }
  // klik/düymə olmadan baş verən dəyişikliklər (fayl yüklənməsi və s.): saniyədə bir dəfə ucuz yoxlama
  function pollRev(){
    if (!applied || doc.hidden) return;
    var B = window.JCBridge, rev = B && B.revision ? B.revision() : null;
    if (revChanged(rev)) scheduleLight();
  }
  function scheduleLight(){
    if (!applied || lightRaf) return;
    lightRaf = requestAnimationFrame(function(){ lightRaf = 0; refreshLight(); });
  }
  function firstPart(t){ t = (t || '').trim(); var i = t.search(/\s[—–-]\s/); return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [t, '']; }
  function visible(el){ return !!el && !el.classList.contains('hidden') && el.getClientRects().length > 0; }
  function refreshLight(){
    if (!applied || !ui.status) return;
    // aktiv alət — sol paneldəki aktiv düymənin mövcud izahından
    var a = doc.querySelector('#left-toolbar .lt-btn.active, #left-toolbar .lt-grp.active');
    var tp = firstPart(a ? (a.getAttribute('title') || a.getAttribute('aria-label')) : '');
    ui.stTool.textContent = tp[0] || 'Alət seçilməyib';
    ui.stHint.textContent = tp[1] ? tp[1].split(/[.;(]/)[0].trim() : '';
    // seçim — mövcud seçim panelinin başlığından
    var sel = '', note = byId('params-context-note');
    if (visible(note)){
      sel = firstPart(note.textContent)[0];                   // "Sektor seçilib (B2)"
    } else if (visible(byId('params-selection-panel'))){
      var h = byId('selection-hero-label'), s = byId('selection-hero-stats');
      sel = ((h && h.textContent) || '').trim();
      var st = ((s && s.textContent) || '').replace(/\s+/g, ' ').trim();
      if (st) sel += (sel ? ' · ' : '') + st;
    } else {
      ['params-table-panel', 'params-shape-panel', 'params-ga-panel', 'params-import-panel'].some(function(pid){
        var p = byId(pid); if (!visible(p)) return false;
        var t = p.querySelector('h2, .sel-hero-label, .floors-eyebrow'); sel = t ? (t.textContent || '').trim() : ''; return true;
      });
    }
    ui.stSel.textContent = sel || 'Seçim yoxdur';
    var z = byId('zoom-level');
    ui.stZoom.textContent = z ? 'Zoom ' + (z.textContent || '').trim() : '';
    // xəritə dəyişibsə (tarixçə / mərtəbə), yer sayı boş vaxtda yenidən hesablanır
    var B = window.JCBridge, rev = B && B.revision ? B.revision() : null;
    if (revChanged(rev)){ lastRev = rev; scheduleHeavy(); }
  }
  function scheduleHeavy(){
    clearTimeout(heavyTimer);
    heavyTimer = setTimeout(function(){
      var run = function(){ if (applied) refreshHeavy(); };
      if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 800 }); else run();
    }, 250);
  }
  function fmt(n){ return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F'); }   // 4 891
  function refreshHeavy(){
    var B = window.JCBridge, st = B && B.seatStats ? B.seatStats() : null;
    if (!st) return;
    ui.stSeats.textContent = fmt(st.total) + ' yer';
    ui.stSeats.title = 'Bütün mərtəbələrdə cəmi yer: ' + fmt(st.total);
    var frag = doc.createDocumentFragment();
    st.colors.slice(0, 6).forEach(function(c){
      var dot = mk('i', { 'class': 'jc-dot' }); dot.style.background = c.color;
      frag.appendChild(mk('span', { 'class': 'jc-cat', title: 'Rəng ' + c.color + ' · ' + fmt(c.count) + ' yer' }, [dot, fmt(c.count)]));
    });
    if (st.colors.length > 6) frag.appendChild(mk('span', { 'class': 'jc-cat jc-cat-more', title: (st.colors.length - 6) + ' rəng daha' }, ['+' + (st.colors.length - 6)]));
    if (!st.colors.length) frag.appendChild(mk('span', { 'class': 'jc-cat jc-cat-more' }, ['Yer yoxdur']));
    ui.stCats.replaceChildren(frag);
  }

  /* ---------- yeni elementlər: bir dəfə yaradılır ---------- */
  function build(){
    if (built) return;
    // loqo
    var lsvg = doc.createElementNS(SVGNS, 'svg');
    lsvg.setAttribute('viewBox', '0 0 28 28'); lsvg.setAttribute('fill', 'none'); lsvg.setAttribute('stroke', 'currentColor');
    lsvg.setAttribute('stroke-width', '3.3'); lsvg.setAttribute('stroke-linecap', 'round'); lsvg.setAttribute('aria-hidden', 'true');
    var lp = doc.createElementNS(SVGNS, 'path'); lp.setAttribute('d', 'M4 17Q14 26 24 17M6 12Q14 19 22 12M10 7Q14 10 18 7'); lsvg.appendChild(lp);
    ui.logo = mk('div', { id: 'jc-logo', 'aria-hidden': 'true' }, [lsvg]);

    // tarixçə qrupu (mövcud Geri al / İrəli al düymələri bura köçürülür)
    ui.hist = mk('div', { id: 'jc-hist', role: 'group', 'aria-label': 'Tarixçə' });

    // mövzu
    ui.theme = mk('button', { type: 'button', 'class': 'lt-btn jc-icon-btn', id: 'jc-theme' }, [icon('moon')]);
    ui.theme.addEventListener('click', function(){ setTheme(theme() === 'dark' ? 'light' : 'dark', true); });

    // dar ekranda xüsusiyyətlər panelini açan düymə
    ui.props = mk('button', { type: 'button', 'class': 'lt-btn jc-icon-btn', id: 'jc-props-btn', title: 'Xüsusiyyətlər paneli', 'aria-label': 'Xüsusiyyətlər paneli' }, [icon('panel')]);
    ui.props.addEventListener('click', function(){ doc.body.classList.toggle('jc-props-open'); });
    ui.propsClose = mk('button', { type: 'button', 'class': 'jc-icon-btn', id: 'jc-props-close', title: 'Paneli bağla', 'aria-label': 'Paneli bağla' }, [icon('close')]);
    ui.propsClose.addEventListener('click', function(){ doc.body.classList.remove('jc-props-open'); });
    ui.backdrop = mk('div', { id: 'jc-backdrop', 'aria-hidden': 'true' });
    ui.backdrop.addEventListener('click', function(){ doc.body.classList.remove('jc-props-open'); });
    doc.addEventListener('keydown', function(e){ if (e.key === 'Escape' && applied) doc.body.classList.remove('jc-props-open'); });

    // Digər: Yuvalar və Görünüş menyuları + nöqtəli tor
    ui.more = dropdown('jc-more', 'Digər', 'dots', false, false);
    ui.gridBtn = mk('button', { type: 'button', 'class': 'lt-btn jc-mi jc-toggle', id: 'jc-grid-toggle', 'aria-pressed': 'true', title: 'Xəritənin arxasındakı nöqtəli tor (yalnız redaktorda; ixraca düşmür)' }, [icon('dots'), lbl('Nöqtəli tor')]);
    ui.gridBtn.addEventListener('click', function(){ setGrid(!gridOn(), true); });
    ui.gridSec = mk('div', { 'class': 'jc-menu-sec' }, [hdr('REDAKTOR'), ui.gridBtn]);
    ui.more.menu.appendChild(ui.gridSec);

    // İxrac: mövcud ixrac düymələrini çağırır
    ui.exp = dropdown('jc-export', 'İxrac', 'download', true, true);
    [hdr('XƏRİTƏ'),
     proxy('JSON faylı (.seatmap.json)', 'file', 'btn-map-export'),
     proxy('SVG faylı', 'download', 'btn-export'),
     hdr('3D', 'pro-only'),
     proxy('3D POS ZIP', 'cube', 'btn-export-3d-zip-top', 'pro-only'),
     hdr('PAYLAŞIM', 'pro-only'),
     proxy('Host — şəbəkə linki', 'globe', 'btn-host', 'pro-only')
    ].forEach(function(n){ ui.exp.menu.appendChild(n); });

    // xəritə üstü: 2D / 3D (yalnız Pro) — mövcud #btn-3d
    ui.dim2 = mk('button', { type: 'button', 'aria-pressed': 'true', title: 'Yalnız 2D xəritə' }, [icon('flat'), lbl('2D')]);
    ui.dim3 = mk('button', { type: 'button', 'aria-pressed': 'false', title: '3D görünüşü yanında aç (bölünmüş görünüş)' }, [icon('cube'), lbl('3D')]);
    ui.dim = mk('div', { id: 'jc-dim', 'class': 'jc-seg pro-only', role: 'group', 'aria-label': '2D / 3D görünüş' }, [ui.dim2, ui.dim3]);
    ui.dim2.addEventListener('click', function(){ if (is3D()) byId('btn-3d').click(); syncDim(); });
    ui.dim3.addEventListener('click', function(){ if (!is3D()) byId('btn-3d').click(); syncDim(); });
    var b3 = byId('btn-3d');
    if (b3 && window.MutationObserver) new MutationObserver(syncDim).observe(b3, { attributes: true, attributeFilter: ['class'] });

    // xəritə üstü: zoom (mövcud #zoom-controls bura köçürülür)
    ui.zoom = mk('div', { id: 'jc-zoom' });
    ['mousedown', 'dblclick'].forEach(function(t){ ui.zoom.addEventListener(t, function(e){ e.stopPropagation(); }); });

    // status sətri
    ui.stCats = mk('div', { 'class': 'jc-st-cats', title: 'Xəritədəki yer rəngləri (kateqoriyalar)' });
    ui.stTool = mk('b', { 'class': 'jc-st-tool' });
    ui.stHint = mk('span', { 'class': 'jc-st-hint' });
    ui.stSel = mk('span', { 'class': 'jc-st-sel' });
    ui.stSeats = mk('span', { 'class': 'jc-st-seats' }, ['—']);
    ui.stZoom = mk('span', { 'class': 'jc-st-zoom' });
    ui.status = mk('div', { id: 'jc-status', 'aria-label': 'Status sətri' }, [
      ui.stCats,
      mk('div', { 'class': 'jc-st-mid' }, [ui.stTool, ui.stHint, mk('span', { 'class': 'jc-st-sep', 'aria-hidden': 'true' }, ['·']), ui.stSel]),
      mk('div', { 'class': 'jc-st-right' }, [ui.stSeats, ui.stZoom])
    ]);
    ['pointerup', 'keyup', 'change', 'click'].forEach(function(t){ doc.addEventListener(t, scheduleLight, true); });
    doc.addEventListener('wheel', scheduleLight, { passive: true, capture: true });

    // rəqəm sahələri
    STEP_IDS.forEach(function(id){
      var inp = byId(id);
      if (!inp || inp.type !== 'number') return;
      steppers.push({ inp: inp, minus: stepBtn(inp, -1), plus: stepBtn(inp, 1), on: false });
    });

    built = true;
  }

  function menuOf(btnId){
    var b = byId(btnId), w = b && b.parentNode;
    if (!w) return null;
    for (var i = 0; i < w.children.length; i++) if (w.children[i].classList.contains('tb-menu')) return w.children[i];
    return null;
  }

  /* ---------- Modern-i tətbiq et ---------- */
  function apply(){
    if (applied) return;
    build();
    var tb = byId('toolbar'), app = byId('app'), vp = byId('viewport'), sb = byId('sidebar');
    if (!tb || !app || !vp || !sb) throw new Error('Modern: əsas elementlər (#toolbar, #app, #viewport, #sidebar) tapılmadı');

    attach(ui.logo, tb, tb.firstChild);
    attach(ui.hist, tb);
    moveTo(byId('btn-undo'), ui.hist);
    moveTo(byId('btn-redo'), ui.hist);
    attach(ui.theme, tb);
    attach(ui.props, tb);
    attach(ui.more.wrap, tb);
    attach(ui.exp.wrap, tb);
    var mSave = menuOf('tb-dd-save'), mView = menuOf('tb-dd-view');
    if (mSave) moveTo(mSave, ui.more.menu, ui.gridSec);
    if (mView) moveTo(mView, ui.more.menu, ui.gridSec);

    var b2 = byId('view2d-bar');
    if (b2) attach(ui.dim, b2, b2.firstChild);
    attach(ui.zoom, vp);
    moveTo(byId('zoom-controls'), ui.zoom);

    attach(ui.status, app);
    attach(ui.backdrop, doc.body);
    attach(ui.propsClose, sb, sb.firstChild);

    LABELS.forEach(function(l){ swapLabel(l[0], l[1], l[2]); });

    steppers.forEach(function(s){
      var f = s.inp.parentNode;
      if (!f || !f.classList || !f.classList.contains('field')) return;
      f.insertBefore(s.minus, s.inp);
      f.insertBefore(s.plus, s.inp.nextSibling);
      addClass(f, 'jc-has-step');
      addClass(s.inp, 'jc-stepped');
      s.on = true;
    });

    applied = true;
    setTheme(theme(), false);
    setGrid(gridOn(), false);
    syncDim();
    lastRev = null;
    refreshLight();
    scheduleHeavy();
    clearInterval(revTimer); revTimer = setInterval(pollRev, 1000);
  }

  /* ---------- Classic-ə qayıt: qeydə alınan hər şey geri qaytarılır (qismən apply sonrası da) ---------- */
  function revert(){
    var errs = [];
    function safe(fn){ try { fn(); } catch (err){ errs.push(err); } }
    safe(closeMyMenus);
    safe(function(){ doc.body.classList.remove('jc-props-open'); });
    safe(restoreLabels);
    safe(function(){
      steppers.forEach(function(s){
        if (!s.on) return;
        if (s.minus.parentNode) s.minus.parentNode.removeChild(s.minus);
        if (s.plus.parentNode) s.plus.parentNode.removeChild(s.plus);
        s.on = false;
      });
    });
    safe(function(){ for (var i = classMarks.length - 1; i >= 0; i--) classMarks[i][0].classList.remove(classMarks[i][1]); classMarks = []; });
    safe(function(){
      for (var i = moves.length - 1; i >= 0; i--){
        var m = moves[i];
        if (m.mark.parentNode) m.mark.parentNode.replaceChild(m.el, m.mark);
      }
      moves = [];
    });
    safe(function(){ attached.forEach(function(n){ if (n.parentNode) n.parentNode.removeChild(n); }); attached = []; });
    clearTimeout(heavyTimer);
    clearInterval(revTimer); revTimer = 0;
    if (lightRaf){ cancelAnimationFrame(lightRaf); lightRaf = 0; }
    applied = false;
    if (errs.length) throw errs[0];
  }

  // mövzu və tor seçimi əvvəlcədən body-də qeyd olunur (Classic-də heç bir təsiri yoxdur)
  setTheme(load(THEME_KEY) === 'dark' ? 'dark' : 'light', false);
  setGrid(load(GRID_KEY) !== 'off', false);

  window.JCModern = {
    apply: apply,
    revert: revert,
    isApplied: function(){ return applied; },
    setTheme: function(t){ setTheme(t, true); },
    refresh: function(){ scheduleLight(); scheduleHeavy(); }
  };
})();
