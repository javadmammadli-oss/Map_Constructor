/* Material mərkəzi: 3D səhnədə istifadə olunan BÜTÜN materialları tapır, qruplaşdırır (platforma, yer səthi, divar, dam, oturacaq hissələri,
   masa / stul modelləri, səhnə və digər asset-lər, shape-lər) və hər qrup üçün rəng, kobudluq, metallıq, şəffaflıq, işıqlanma (emissive), mühit
   yansıması, PBR rejimi və çəkmə parametrlərini dəyişməyə imkan verir.
   - Dəyişikliklər "override" kimi xəritə faylında saxlanır (MAT_DEF metadata → data-ov); 3D yenidən qurulanda avtomatik tətbiq olunur.
   - Override-lar ORİJİNAL materialdan hesablanır (hər tətbiqdə): "Sıfırla" dərhal əvvəlki görünüşə qaytarır.
   - Kobudluq / metallıq / PBR üçün Lambert, Phong və Basic material MeshStandardMaterial-a çevrilir (tekstura, vertex rəngi, instans rəngi saxlanılır).
   - Export (scene.gltf) real materiallardan oxuyur, ona görə override-lar ora da düşür. */
(function(){
  'use strict';
  var S = null, groups = [], ov = {}, listeners = [], sig = '', timer = 0, panelEl = null, openKey = null, applying = false;
  var HIDDEN_MAT = function(m){ return !m || m.isShaderMaterial || m.isLineBasicMaterial || m.isLineDashedMaterial || m.isSpriteMaterial || m.isPointsMaterial; };
  function arr(m){ return Array.isArray(m) ? m : [m]; }
  function hex(c){ return c && c.isColor ? '#' + c.getHexString() : '#ffffff'; }

  // ---------- qrupların tapılması ----------
  function roleOf(o, m, mi, ctx){
    var ud = o.userData || {}, mn = m.name || '';
    if (ctx.seat.has(o)){ var pi = ctx.seat.get(o); var pn = (S.seatParts && S.seatParts[pi] && S.seatParts[pi].name) || ('hissə ' + (pi + 1)); return { key: 'seat:' + pi, label: 'Oturacaq: ' + pn, cat: 'seat' }; }
    if (ctx.tread.has(o)) return { key: 'plat', label: 'Platforma pillələri', cat: 'plat' };
    if (ctx.ground === o) return { key: 'ground', label: 'Yer səthi (ground)', cat: 'ground' };
    if (ctx.wall.has(o)) return { key: 'wall', label: 'Divarlar', cat: 'wall' };
    if (ctx.roof.has(o)) return { key: 'roof', label: 'Dam / tavan', cat: 'roof' };
    if (ctx.asset.has(o)){ var at = ctx.asset.get(o); return { key: 'asset:' + at + ':' + (mn || mi), label: (at === 'stage' || at === 'stage-svg' ? 'Səhnə' : 'Asset (' + at + ')') + (mn ? ' — ' + mn : ''), cat: 'asset' }; }
    if (/^re_tb|table/i.test(mn)) return { key: 'table:' + mn, label: 'Masa modeli — ' + mn, cat: 'table' };
    if (/chair|stul/i.test(mn)) return { key: 'chair:' + mn, label: 'Stul modeli — ' + mn, cat: 'table' };
    if (ud.elId) return { key: 'el:' + ud.elId + ':' + mi, label: 'Element ' + ud.elId + (arr(o.material).length > 1 ? ' (' + (mi + 1) + ')' : ''), cat: 'el' };
    return { key: 'other:' + m.type.replace('Mesh', '').replace('Material', '') + ':' + hex(m.color) + (m.map ? ':map' : ''), label: 'Digər (' + m.type.replace('Mesh', '').replace('Material', '') + ' ' + hex(m.color) + ')', cat: 'other' };
  }
  function scan(){
    var ctx = { seat: new Map(), tread: new Set(S.treadMeshes || []), wall: new Set(), roof: new Set(), asset: new Map(), ground: null };
    (S.seatMeshes || []).forEach(function(im, i){ ctx.seat.set(im, i); });
    (S.walls || []).forEach(function(w){ if (w.mesh) ctx.wall.add(w.mesh); });
    (S.roofs || []).forEach(function(r){ if (r.frame) ctx.roof.add(r.frame); (r.ents || []).forEach(function(e){ if (e.mesh) ctx.roof.add(e.mesh); }); });
    if (S.dynamic) S.dynamic.children.forEach(function(c){ if (c.isMesh && c.geometry && c.geometry.type === 'PlaneGeometry' && Math.abs(c.position.y + 0.02) < 1e-3 && !(c.material && c.material.isShaderMaterial)) ctx.ground = c; });
    var skip = new Set(); [S.grid, S.marker, S.gizmo, S.moveGizmo].forEach(function(o){ if (o) skip.add(o); });
    var map = {}, order = [];
    function visit(root, assetType){
      if (!root) return;
      (function walk(o, at){
        if (skip.has(o)) return;
        if (o.userData && o.userData.assetType) at = o.userData.assetType;
        if (at && o.isMesh) ctx.asset.set(o, at);
        if (o.isMesh || o.isInstancedMesh){
          arr(o.material).forEach(function(m, mi){
            if (HIDDEN_MAT(m)) return;
            if (m.isMeshBasicMaterial && m.transparent && m.opacity <= 0.01) return;               // görünməz seçim həcmləri
            if (o.userData && o.userData.__origMat) m = o.userData.__origMat[mi] || m;
            var r = roleOf(o, m, mi, ctx), g = map[r.key];
            if (!g){ g = map[r.key] = { key: r.key, label: r.label, cat: r.cat, meshes: [], mats: [], n: 0, ref: m }; order.push(g); }
            g.meshes.push({ o: o, mi: mi }); if (g.mats.indexOf(m) < 0) g.mats.push(m); g.n++;
          });
        }
        o.children.forEach(function(c){ walk(c, at); });
      })(root, assetType || null);
    }
    visit(S.dynamic, null); visit(S.assetsRoot, null);
    return order;
  }

  // ---------- override-ların tətbiqi ----------
  function toStandard(old, o){
    var m = new THREE.MeshStandardMaterial({ color: old.color ? old.color.clone() : new THREE.Color(1, 1, 1), map: old.map || null, vertexColors: !!old.vertexColors, transparent: !!old.transparent, opacity: old.opacity, side: old.side, alphaTest: old.alphaTest || 0, depthWrite: old.depthWrite !== false, roughness: 0.6, metalness: 0 });
    if (old.normalMap){ m.normalMap = old.normalMap; if (old.normalScale) m.normalScale.copy(old.normalScale); }
    if (old.alphaMap) m.alphaMap = old.alphaMap;
    m.name = old.name; m.userData = old.userData || {}; if (old.onBeforeCompile && old.onBeforeCompile.toString().indexOf('vSeatAo') >= 0) m.onBeforeCompile = old.onBeforeCompile;
    return m;
  }
  function needsStandard(v){ return !!v && (v.pbr === true || v.roughness != null || v.metalness != null || v.env != null); }
  function applyTo(o, mi, orig, v){
    var cur = arr(o.material)[mi], m = cur;
    if (!v){ if (cur !== orig){ setMat(o, mi, orig); } return; }
    if (needsStandard(v) && !orig.isMeshStandardMaterial && !orig.isMeshPhysicalMaterial){ if (!cur.isMeshStandardMaterial || cur === orig){ m = toStandard(orig, o); setMat(o, mi, m); } }
    else if (cur !== orig && !(needsStandard(v))){ setMat(o, mi, orig); m = orig; }
    // başlanğıc dəyərlər orijinaldan (əvvəlki override-ı sıfırlayır)
    var base = orig;
    if (m.color && base.color) m.color.copy(base.color);
    if (v.color && m.color) m.color.set(v.color);
    m.opacity = base.opacity; m.transparent = base.transparent;
    if (v.opacity != null){ m.opacity = v.opacity; m.transparent = v.opacity < 1 || base.transparent; }
    if (m.emissive){ if (base.emissive) m.emissive.copy(base.emissive); m.emissiveIntensity = base.emissiveIntensity != null ? base.emissiveIntensity : 1; if (v.emissive){ m.emissive.set(v.emissive); m.emissiveIntensity = v.emissiveIntensity != null ? v.emissiveIntensity : 1; } }
    if (m.isMeshStandardMaterial){
      if (base.isMeshStandardMaterial){ m.roughness = base.roughness; m.metalness = base.metalness; m.envMapIntensity = base.envMapIntensity; } else { m.roughness = 0.6; m.metalness = 0; }
      if (v.roughness != null) m.roughness = v.roughness;
      if (v.metalness != null) m.metalness = v.metalness;
      if (v.env != null || v.pbr){
        var env = window.Venue3DMat && Venue3DMat.ensureEnv ? Venue3DMat.ensureEnv() : null;
        if (env){ m.envMap = env; m.envMapIntensity = v.env != null ? v.env : 0.6; }
      } else if (!base.envMap){ m.envMap = null; }
    }
    if (v.side != null) m.side = v.side;
    m.needsUpdate = true;
  }
  function setMat(o, mi, m){
    if (!o.userData.__origMat){ o.userData.__origMat = arr(o.material).slice(); }
    if (Array.isArray(o.material)){ var a = o.material.slice(); a[mi] = m; o.material = a; } else o.material = m;
  }
  function applyAll(){
    if (!S || !S.scene || applying) return;
    applying = true;
    try {
      groups = scan();
      var cache = new Map();
      groups.forEach(function(g){
        var v = ov[g.key];
        g.meshes.forEach(function(e){
          var orig = (e.o.userData.__origMat && e.o.userData.__origMat[e.mi]) || arr(e.o.material)[e.mi];
          if (!orig) return;
          if (v && needsStandard(v) && !orig.isMeshStandardMaterial){                               // paylaşılan material: hər orijinal üçün bir çevrilmiş nüsxə
            var ck = orig.uuid + '|' + g.key, c = cache.get(ck);
            if (!c){ c = toStandard(orig, e.o); cache.set(ck, c); }
            var curr = arr(e.o.material)[e.mi];
            if (curr !== c){ setMat(e.o, e.mi, c); }
            applyTo(e.o, e.mi, orig, v); return;
          }
          applyTo(e.o, e.mi, orig, v);
        });
      });
      sig = signature();
    } finally { applying = false; }
    if (S.requestRender) S.requestRender();
  }
  function signature(){
    var n = 0, a = 0;
    if (S.dynamic) S.dynamic.traverse(function(o){ if (o.isMesh || o.isInstancedMesh) n++; });
    if (S.assetsRoot) S.assetsRoot.traverse(function(o){ if (o.isMesh) a++; });
    return n + ':' + a + ':' + (S.seatMeshes ? S.seatMeshes.length : 0) + ':' + (S.dynamic ? S.dynamic.uuid : '');
  }
  function watch(){
    if (timer) return;
    timer = setInterval(function(){ if (S && S.scene && Object.keys(ov).length && signature() !== sig) applyAll(); }, 800);   // asinxron yüklənən modellər (səhnə, masa) üçün
  }

  // ---------- API ----------
  function notify(commit){ listeners.forEach(function(fn){ try { fn(clone(ov), commit); } catch (e){} }); }
  function clone(o){ return JSON.parse(JSON.stringify(o || {})); }
  function setOverride(key, patch, commit){
    var v = Object.assign({}, ov[key] || {}, patch);
    Object.keys(v).forEach(function(k){ if (v[k] === null || v[k] === undefined || v[k] === '') delete v[k]; });
    if (Object.keys(v).length) ov[key] = v; else delete ov[key];
    applyAll(); notify(commit !== false); refreshPanel();
  }
  function resetOverride(key){ delete ov[key]; applyAll(); notify(true); refreshPanel(); }

  function el(tag, css, text){ var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  // canlı dəyişiklik: tətbiq + render, saxlama yalnız buraxanda (change)
  function setOverrideLive(key, patch){ var v = Object.assign({}, ov[key] || {}, patch); Object.keys(v).forEach(function(k){ if (v[k] == null || v[k] === '') delete v[k]; }); ov[key] = v; applyAll(); }
  // ================= Material Manager (Blender / Cinema 4D üslubu) =================
  // Yuxarı: alət zolağı (axtarış, səhnədən seç, qlobal), kateqoriyalı material siyahısı (kürə önizləmə).
  // Aşağı: seçilmiş materialın xassələri — Səth, Tekstura, Şəffaflıq, Emissiya, Yansıma, Ətraflı (qatlanan bölmələr).
  var mgr = null, selKey = null, query = '', picking = false, catOpen = { hall: true, seat: true, table: true, asset: true, el: false, other: false }, secOpen = { surface: true, tex: true, alpha: false, emit: false, refl: true, adv: false, global: false };
  var CATS = [
    { id: 'hall', name: 'Zal', icon: '🏛', cats: ['plat', 'ground', 'wall', 'roof'] },
    { id: 'seat', name: 'Oturacaqlar', icon: '💺', cats: ['seat'] },
    { id: 'table', name: 'Masa və stullar', icon: '🍽', cats: ['table'] },
    { id: 'asset', name: 'Səhnə və asset-lər', icon: '🎭', cats: ['asset'] },
    { id: 'el', name: 'Shape və elementlər', icon: '⬛', cats: ['el'] },
    { id: 'other', name: 'Digər', icon: '…', cats: ['other'] }
  ];
  var HALL_ORDER = { plat: 0, ground: 1, wall: 2, roof: 3 };
  // zal materiallarının köhnə tekstura parametrləri (Venue3DMat cfg) ilə əlaqəsi
  var TEX_SLOT = { plat: { k: 'platTex', s: 'plat', kinds: ['plat', 'floor'], none: 'Yoxdur (yalnız rəng)' }, ground: { k: 'floor', s: 'floor', kinds: ['floor'], none: 'Standart (tünd)' }, wall: { k: 'wall', s: 'wall', kinds: ['wall'], none: 'Yoxdur (rəng)' } };

  var C = { bg: 'rgba(24,26,30,.97)', panel: '#1f2227', line: 'rgba(255,255,255,.09)', text: '#e6e8eb', mute: '#9aa0aa', acc: '#4c8dff', accBg: 'rgba(76,141,255,.16)', warn: '#f4b73f' };
  function css(e, s){ e.style.cssText = s; return e; }
  function niceLabel(g){
    if (g.cat === 'el'){ var m = /^Element\s+(SHAPE|GA|TABLE|ZONE)_(\w+)(.*)$/.exec(g.label); if (m) return ({ SHAPE: 'Shape ', GA: 'GA ', TABLE: 'Masa ', ZONE: 'Zona ' })[m[1]] + m[2] + m[3]; }
    return g.label.replace(/^Oturacaq:\s*/, 'Oturacaq — ');
  }
  function texIdOf(g){ var s = TEX_SLOT[g.cat]; if (!s || !window.Venue3DMat || !Venue3DMat.ui) return ''; return Venue3DMat.ui.cfg()[s.k] || ''; }
  // kürə önizləmə (CSS): rəng / tekstura + parıltı (kobudluğa görə) + metal tündlüyü + kənar kölgəsi
  function sphereCss(g, size){
    var v = ov[g.key] || {}, ref = g.ref, std = ref.isMeshStandardMaterial || needsStandard(v);
    var col = v.color || hex(ref.color), rough = v.roughness != null ? v.roughness : (ref.isMeshStandardMaterial ? ref.roughness : 0.85), metal = v.metalness != null ? v.metalness : (ref.isMeshStandardMaterial ? ref.metalness : 0);
    var hl = std ? Math.max(0.08, 0.95 * (1 - rough)) : 0.12, op = v.opacity != null ? v.opacity : ref.opacity;
    var tid = texIdOf(g), img = tid && window.Venue3DMat ? Venue3DMat.ui.thumb(tid) : '';
    var layers = ['radial-gradient(circle at 34% 30%, rgba(255,255,255,' + hl.toFixed(2) + ') 0%, rgba(255,255,255,0) ' + Math.round(14 + 30 * rough) + '%)',
      'radial-gradient(circle at 55% 60%, rgba(0,0,0,0) 45%, rgba(0,0,0,' + (0.45 + 0.35 * metal).toFixed(2) + ') 100%)'];
    if (img) layers.push('url(' + img + ')');
    var em = v.emissive && v.emissive !== '#000000' ? 'box-shadow:0 0 8px ' + v.emissive + ';' : '';
    return 'flex:0 0 ' + size + 'px;width:' + size + 'px;height:' + size + 'px;border-radius:50%;background:' + layers.join(',') + (img ? '' : ',') + (img ? ';background-size:auto,auto,cover;background-color:' + col : col) + ';opacity:' + Math.max(0.35, op) + ';' + em + 'border:1px solid rgba(255,255,255,.18);';
  }
  function btn(text, title, onClick, extra){ var b = el('button', 'width:auto;margin:0;padding:4px 8px;border-radius:6px;border:1px solid ' + C.line + ';background:#2a2d33;color:' + C.text + ';cursor:pointer;font-size:11px;' + (extra || ''), text); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', onClick); return b; }
  // Blender üslubu sahə: ad | sürüşdürücü | rəqəm
  function field(label, min, max, step, val, onLive, onCommit, fmt){
    var r = el('div', 'display:grid;grid-template-columns:86px 1fr 46px;align-items:center;gap:6px;margin:5px 0;');
    r.appendChild(el('span', 'color:' + C.mute + ';font-size:11px;', label));
    var s = document.createElement('input'); s.type = 'range'; s.min = min; s.max = max; s.step = step; s.value = val; s.style.cssText = 'width:100%;min-width:0;accent-color:' + C.acc + ';';
    var n = document.createElement('input'); n.type = 'number'; n.min = min; n.max = max; n.step = step; n.value = (fmt || function(x){ return +(+x).toFixed(2); })(val); n.style.cssText = 'width:100%;box-sizing:border-box;padding:2px 4px;border-radius:5px;border:1px solid ' + C.line + ';background:#15171a;color:' + C.text + ';font-size:11px;';
    s.addEventListener('input', function(){ n.value = (fmt || function(x){ return +(+x).toFixed(2); })(s.value); onLive(parseFloat(s.value)); });
    s.addEventListener('change', function(){ onCommit(parseFloat(s.value)); });
    n.addEventListener('change', function(){ var x = Math.max(min, Math.min(max, parseFloat(n.value) || 0)); s.value = x; onCommit(x); });
    ['keydown', 'keyup'].forEach(function(ev){ n.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    r.appendChild(s); r.appendChild(n); return r;
  }
  function colorField(label, val, onLive, onCommit, onClear, hint){
    var r = el('div', 'display:grid;grid-template-columns:86px 1fr auto;align-items:center;gap:6px;margin:5px 0;');
    r.appendChild(el('span', 'color:' + C.mute + ';font-size:11px;', label));
    var c = document.createElement('input'); c.type = 'color'; c.value = val; c.style.cssText = 'width:100%;height:24px;padding:0;border:1px solid ' + C.line + ';border-radius:5px;background:none;cursor:pointer;';
    c.addEventListener('input', function(){ onLive(c.value); }); c.addEventListener('change', function(){ onCommit(c.value); });
    r.appendChild(c); r.appendChild(onClear ? btn('↺', 'Orijinala qaytar', onClear, 'padding:3px 7px;') : el('span'));
    if (hint){ var w = el('div'); w.appendChild(r); w.appendChild(el('div', 'color:' + C.mute + ';font-size:10px;margin:-2px 0 4px 92px;', hint)); return w; }
    return r;
  }
  function section(id, title, body, badge){
    var w = el('div', 'border-top:1px solid ' + C.line + ';');
    var h = el('div', 'display:flex;align-items:center;gap:6px;padding:7px 2px;cursor:pointer;user-select:none;font-weight:700;font-size:11.5px;color:' + C.text + ';');
    h.appendChild(el('span', 'width:10px;color:' + C.mute + ';', secOpen[id] ? '▾' : '▸')); h.appendChild(el('span', 'flex:1;', title)); if (badge) h.appendChild(el('span', 'font-size:10px;color:' + C.mute + ';font-weight:500;', badge));
    h.addEventListener('click', function(){ secOpen[id] = !secOpen[id]; renderProps(); });
    w.appendChild(h); if (secOpen[id]){ var b = el('div', 'padding:0 2px 8px 16px;'); body(b); w.appendChild(b); }
    return w;
  }

  function buildManager(){
    if (mgr || !S || !S.container) return;
    mgr = el('div', 'position:absolute;right:10px;top:48px;bottom:10px;z-index:9;width:340px;display:none;flex-direction:column;background:' + C.bg + ';color:' + C.text + ';border:1px solid ' + C.line + ';border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.45);font:12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;overflow:hidden;');
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick', 'keydown', 'click'].forEach(function(ev){ mgr.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    // başlıq
    var head = el('div', 'display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid ' + C.line + ';');
    head.appendChild(el('span', 'font-weight:800;font-size:13px;flex:1;', '🎨 Material Manager'));
    head.appendChild(btn('✕', 'Bağla', function(){ toggleManager(false); }, 'padding:3px 8px;'));
    mgr.appendChild(head);
    // alət zolağı
    var tools = el('div', 'display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid ' + C.line + ';');
    var q = document.createElement('input'); q.type = 'search'; q.placeholder = 'Material axtar…'; q.style.cssText = 'flex:1;min-width:0;padding:5px 8px;border-radius:7px;border:1px solid ' + C.line + ';background:#15171a;color:' + C.text + ';font-size:12px;';
    q.addEventListener('input', function(){ query = q.value.trim().toLowerCase(); renderList(); });
    ['keydown', 'keyup'].forEach(function(ev){ q.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    var pick = btn('🎯 Seç', 'Səhnədən seç: 3D-də obyektə klikləyin, onun materialı açılır', function(){ setPicking(!picking); });
    pick.setAttribute('data-mgr', 'pick');
    tools.appendChild(q); tools.appendChild(pick);
    mgr.appendChild(tools);
    // siyahı + xassələr
    var list = el('div', 'flex:1 1 45%;min-height:120px;overflow-y:auto;padding:4px 8px 8px;'); list.setAttribute('data-mgr', 'list');
    var props = el('div', 'flex:1 1 55%;min-height:140px;overflow-y:auto;padding:0 12px 10px;border-top:1px solid ' + C.line + ';background:' + C.panel + ';'); props.setAttribute('data-mgr', 'props');
    mgr.appendChild(list); mgr.appendChild(props);
    // alt zolaq: qlobal parametrlər + hamısını sıfırla
    var foot = el('div', 'display:flex;gap:6px;align-items:center;padding:8px 12px;border-top:1px solid ' + C.line + ';');
    foot.appendChild(btn('⚙ Qlobal', 'PBR teksturalar və mühit işığı', function(){ selKey = '__global'; renderList(); renderProps(); }));
    foot.appendChild(el('span', 'flex:1;'));
    foot.appendChild(btn('Hamısını sıfırla', 'Bütün material dəyişikliklərini sil', function(){ if (!Object.keys(ov).length || window.confirm('Bütün material dəyişiklikləri sıfırlansın?')){ ov = {}; applyAll(); notify(true); renderList(); renderProps(); } }, 'background:#4a2a20;'));
    mgr.appendChild(foot);
    S.container.appendChild(mgr);
    // səhnədən seç (pipet)
    S.container.addEventListener('pointerdown', onPickDown, true);
  }
  function setPicking(on){
    picking = !!on;
    if (mgr){ var b = mgr.querySelector('[data-mgr="pick"]'); if (b){ b.style.background = picking ? C.acc : '#2a2d33'; b.style.borderColor = picking ? C.acc : C.line; } }
    if (S && S.renderer) S.renderer.domElement.style.cursor = picking ? 'crosshair' : '';
  }
  function onPickDown(e){
    if (!picking || !S || !S.renderer || e.target !== S.renderer.domElement) return;
    e.stopPropagation(); e.preventDefault();
    var r = S.renderer.domElement.getBoundingClientRect(), p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    var rc = new THREE.Raycaster(); rc.setFromCamera(p, S.camera);
    var roots = [S.dynamic, S.assetsRoot].filter(Boolean), hits = rc.intersectObjects(roots, true);
    groups = scan();
    for (var i = 0; i < hits.length; i++){
      var h = hits[i], o = h.object, mi = (h.face && Array.isArray(o.material)) ? (h.face.materialIndex || 0) : 0;
      var g = groups.filter(function(gg){ return gg.meshes.some(function(e2){ return e2.o === o && e2.mi === mi; }); })[0];
      if (g){ selKey = g.key; var cat = CATS.filter(function(c){ return c.cats.indexOf(g.cat) >= 0; })[0]; if (cat) catOpen[cat.id] = true; setPicking(false); renderList(); renderProps(); scrollToSel(); return; }
    }
  }
  function scrollToSel(){ if (!mgr) return; var it = mgr.querySelector('[data-key="' + (window.CSS && CSS.escape ? CSS.escape(selKey) : selKey) + '"]'); if (it && it.scrollIntoView) it.scrollIntoView({ block: 'nearest' }); }

  function renderList(){
    if (!mgr) return;
    var host = mgr.querySelector('[data-mgr="list"]'); host.innerHTML = '';
    groups = scan();
    CATS.forEach(function(cat){
      var gs = groups.filter(function(g){ return cat.cats.indexOf(g.cat) >= 0 && (!query || niceLabel(g).toLowerCase().indexOf(query) >= 0); });
      if (cat.id === 'hall') gs.sort(function(a, b){ return HALL_ORDER[a.cat] - HALL_ORDER[b.cat]; });
      if (!gs.length) return;
      var open = query ? true : catOpen[cat.id], changed = gs.filter(function(g){ return ov[g.key]; }).length;
      var h = el('div', 'display:flex;align-items:center;gap:6px;padding:7px 4px 4px;cursor:pointer;user-select:none;font-size:11px;font-weight:700;color:' + C.mute + ';text-transform:uppercase;letter-spacing:.04em;');
      h.appendChild(el('span', 'width:10px;', open ? '▾' : '▸')); h.appendChild(el('span', '', cat.icon)); h.appendChild(el('span', 'flex:1;', cat.name));
      if (changed) h.appendChild(el('span', 'color:' + C.warn + ';font-weight:600;text-transform:none;', changed + ' dəyişib'));
      h.appendChild(el('span', 'font-weight:500;', String(gs.length)));
      h.addEventListener('click', function(){ catOpen[cat.id] = !catOpen[cat.id]; renderList(); });
      host.appendChild(h);
      if (!open) return;
      var grid = el('div', 'display:flex;flex-direction:column;gap:2px;');
      gs.forEach(function(g){
        var on = selKey === g.key, v = ov[g.key];
        var it = el('div', 'display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:7px;cursor:pointer;background:' + (on ? C.accBg : 'transparent') + ';outline:' + (on ? '1px solid ' + C.acc : 'none') + ';');
        it.setAttribute('data-key', g.key);
        var sph = el('span'); sph.style.cssText = sphereCss(g, 22); it.appendChild(sph);
        var nm = el('div', 'flex:1;min-width:0;');
        nm.appendChild(el('div', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;', niceLabel(g)));
        var std = g.ref.isMeshStandardMaterial || needsStandard(v);
        nm.appendChild(el('div', 'font-size:10px;color:' + C.mute + ';', (std ? 'PBR' : 'Sadə') + (texIdOf(g) || g.ref.map ? ' · tekstura' : '') + ' · ' + g.n + ' obyekt'));
        it.appendChild(nm);
        if (v) it.appendChild(el('span', 'color:' + C.warn + ';font-size:10px;', '●'));
        it.addEventListener('mouseenter', function(){ if (!on) it.style.background = 'rgba(255,255,255,.05)'; });
        it.addEventListener('mouseleave', function(){ if (!on) it.style.background = 'transparent'; });
        it.addEventListener('click', function(){ selKey = g.key; renderList(); renderProps(); });
        grid.appendChild(it);
      });
      host.appendChild(grid);
    });
    if (!groups.length) host.appendChild(el('div', 'color:' + C.mute + ';padding:12px 4px;', 'Səhnədə material yoxdur — 3D görünüşü açın.'));
  }

  function renderProps(){
    if (!mgr) return;
    var host = mgr.querySelector('[data-mgr="props"]'), keepScroll = host.scrollTop; host.innerHTML = '';
    if (selKey === '__global'){ renderGlobal(host); host.scrollTop = keepScroll; return; }
    var g = groups.filter(function(x){ return x.key === selKey; })[0];
    if (!g){ host.appendChild(el('div', 'color:' + C.mute + ';padding:16px 4px;text-align:center;', 'Siyahıdan material seçin və ya "🎯 Seç" ilə 3D-də obyektə klikləyin.')); return; }
    var v = ov[g.key] || {}, ref = g.ref, std = ref.isMeshStandardMaterial || needsStandard(v), tinted = !!ref.map || !!ref.vertexColors || g.cat === 'seat' || !!texIdOf(g);
    // başlıq: böyük kürə + ad + növ
    var top = el('div', 'display:flex;align-items:center;gap:10px;padding:10px 0 8px;');
    var sph = el('span'); sph.style.cssText = sphereCss(g, 44); top.appendChild(sph);
    var tt = el('div', 'flex:1;min-width:0;');
    tt.appendChild(el('div', 'font-weight:800;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', niceLabel(g)));
    tt.appendChild(el('div', 'font-size:10.5px;color:' + C.mute + ';', (std ? 'PBR (Standard)' : 'Sadə (' + ref.type.replace('Mesh', '').replace('Material', '') + ')') + ' · ' + g.n + ' obyektdə istifadə olunur'));
    top.appendChild(tt);
    if (ov[g.key]) top.appendChild(btn('↺', 'Bu materialı sıfırla', function(){ resetOverride(g.key); renderList(); renderProps(); }, 'padding:4px 8px;'));
    host.appendChild(top);
    var commit = function(p){ setOverride(g.key, p, true); renderList(); renderProps(); };
    var live = function(p){ setOverrideLive(g.key, p); var s1 = mgr.querySelector('[data-mgr="props"] span'); if (s1) s1.style.cssText = sphereCss(g, 44); };

    host.appendChild(section('surface', 'Səth', function(b){
      // növ seçimi: Sadə | PBR (seqment düymələri)
      var seg = el('div', 'display:grid;grid-template-columns:1fr 1fr;gap:0;margin:4px 0 8px;border:1px solid ' + C.line + ';border-radius:7px;overflow:hidden;');
      [['Sadə', false], ['PBR', true]].forEach(function(o2){
        var a = o2[1] === std, b2 = el('button', 'margin:0;padding:5px;border:none;cursor:pointer;font-size:11px;font-weight:700;background:' + (a ? C.acc : '#2a2d33') + ';color:#fff;', o2[0]); b2.type = 'button';
        b2.title = o2[1] ? 'Fiziki material: kobudluq, metallıq, yansıma' : 'Sadə işıqlandırma (Lambert / Phong)';
        b2.addEventListener('click', function(){ if (o2[1] && !std) commit({ pbr: true, roughness: v.roughness != null ? v.roughness : 0.55, metalness: v.metalness != null ? v.metalness : 0, env: v.env != null ? v.env : 0.6 }); else if (!o2[1] && std && !ref.isMeshStandardMaterial) commit({ pbr: null, roughness: null, metalness: null, env: null }); });
        if (ref.isMeshStandardMaterial && !o2[1]){ b2.disabled = true; b2.style.opacity = '.45'; b2.title = 'Bu material modeldən PBR gəlir'; }
        seg.appendChild(b2);
      });
      b.appendChild(seg);
      b.appendChild(colorField(tinted ? 'Ton' : 'Əsas rəng', v.color || hex(ref.color), function(c){ live({ color: c }); }, function(c){ commit({ color: c }); }, v.color ? function(){ commit({ color: null }); } : null, tinted ? 'Tekstura / instans rəngi bu rənglə vurulur' : ''));
      if (std){
        b.appendChild(field('Kobudluq', 0, 1, 0.01, v.roughness != null ? v.roughness : (ref.isMeshStandardMaterial ? ref.roughness : 0.55), function(x){ live({ roughness: x, pbr: true }); }, function(x){ commit({ roughness: x, pbr: true }); }));
        b.appendChild(field('Metallıq', 0, 1, 0.01, v.metalness != null ? v.metalness : (ref.isMeshStandardMaterial ? ref.metalness : 0), function(x){ live({ metalness: x, pbr: true }); }, function(x){ commit({ metalness: x, pbr: true }); }));
      }
    }));

    var slot = TEX_SLOT[g.cat];
    if (slot && window.Venue3DMat && Venue3DMat.ui){
      var cfg = Venue3DMat.ui.cfg(), cur = cfg[slot.k] || '';
      host.appendChild(section('tex', 'Tekstura', function(b){
        var gridT = el('div', 'display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:4px 0 6px;');
        var none = el('button', 'margin:0;padding:0;height:58px;border-radius:7px;cursor:pointer;font-size:9.5px;color:' + C.mute + ';background:#15171a;border:2px solid ' + (!cur ? C.acc : C.line) + ';', slot.none); none.type = 'button'; none.title = slot.none;
        none.addEventListener('click', function(){ Venue3DMat.ui.setTex(slot.k, ''); });
        gridT.appendChild(none);
        Venue3DMat.ui.defs(slot.kinds).forEach(function(d){
          var t = el('button', 'position:relative;margin:0;padding:0;height:58px;border-radius:7px;cursor:pointer;background:' + d.swatch + ' center/cover no-repeat;border:2px solid ' + (cur === d.id ? C.acc : C.line) + ';'); t.type = 'button'; t.title = d.name + (d.pbr ? ' (PBR)' : '');
          var u = Venue3DMat.ui.thumb(d.id); if (u) t.style.backgroundImage = 'url(' + u + ')';
          t.appendChild(el('span', 'position:absolute;left:0;right:0;bottom:0;padding:1px 3px;font-size:9px;line-height:1.2;background:rgba(0,0,0,.6);color:#fff;border-radius:0 0 5px 5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', d.name));
          if (d.pbr) t.appendChild(el('span', 'position:absolute;top:2px;right:2px;padding:0 3px;font-size:8.5px;font-weight:800;background:' + C.acc + ';color:#fff;border-radius:4px;', 'PBR'));
          t.addEventListener('click', function(){ Venue3DMat.ui.setTex(slot.k, d.id); });
          gridT.appendChild(t);
        });
        b.appendChild(gridT);
        if (cur) b.appendChild(field('Ölçü (×)', 0.25, 4, 0.05, cfg[slot.s + 'Scale'] || 1, function(){}, function(x){ Venue3DMat.ui.setScale(slot.s, x, true); }));
        if (g.cat === 'plat') b.appendChild(colorField('Platforma rəngi', cfg.plat || '#b1b5be', function(){}, function(c){ Venue3DMat.ui.setPlatColor(c, true); }, cfg.plat ? function(){ Venue3DMat.ui.setPlatColor('', true); } : null, 'Bütün sektor platformaları (sektorun öz rəngi varsa o qalır)'));
      }, cur ? (Venue3DMat.ui.defs(slot.kinds).filter(function(d){ return d.id === cur; })[0] || {}).name : 'yoxdur'));
    }

    host.appendChild(section('alpha', 'Şəffaflıq', function(b){
      b.appendChild(field('Görünmə', 0, 1, 0.01, v.opacity != null ? v.opacity : ref.opacity, function(x){ live({ opacity: x }); }, function(x){ commit({ opacity: x >= 0.999 ? null : x }); }));
    }, (v.opacity != null ? Math.round(v.opacity * 100) : Math.round(ref.opacity * 100)) + '%'));

    if (!ref.isMeshBasicMaterial){
      host.appendChild(section('emit', 'Emissiya (öz işığı)', function(b){
        b.appendChild(colorField('Rəng', v.emissive || '#000000', function(c){ live({ emissive: c, emissiveIntensity: v.emissiveIntensity != null ? v.emissiveIntensity : 1 }); }, function(c){ commit({ emissive: c === '#000000' ? null : c, emissiveIntensity: c === '#000000' ? null : (v.emissiveIntensity != null ? v.emissiveIntensity : 1) }); }, v.emissive ? function(){ commit({ emissive: null, emissiveIntensity: null }); } : null));
        if (v.emissive) b.appendChild(field('Güc', 0, 5, 0.05, v.emissiveIntensity != null ? v.emissiveIntensity : 1, function(x){ live({ emissiveIntensity: x }); }, function(x){ commit({ emissiveIntensity: x }); }));
      }, v.emissive ? 'açıq' : ''));
    }
    if (std){
      host.appendChild(section('refl', 'Yansıma (mühit)', function(b){
        b.appendChild(field('Güc', 0, 2, 0.05, v.env != null ? v.env : (ref.isMeshStandardMaterial && ref.envMap ? ref.envMapIntensity : 0), function(x){ live({ env: x, pbr: true }); }, function(x){ commit({ env: x, pbr: true }); }));
        b.appendChild(el('div', 'color:' + C.mute + ';font-size:10px;', 'Otaq mühitinin səthdə əksi. 0 = yansıma yox. Hamar + metal materialda ən çox görünür.'));
      }));
    }
    host.appendChild(section('adv', 'Ətraflı', function(b){
      var r = el('div', 'display:grid;grid-template-columns:86px 1fr;align-items:center;gap:6px;margin:5px 0;'); r.appendChild(el('span', 'color:' + C.mute + ';font-size:11px;', 'Üzlər'));
      var sd = document.createElement('select'); sd.style.cssText = 'padding:3px;border-radius:5px;border:1px solid ' + C.line + ';background:#15171a;color:' + C.text + ';font-size:11px;';
      [[0, 'Ön üz'], [2, 'İki tərəf'], [1, 'Arxa üz']].forEach(function(o2){ var op = document.createElement('option'); op.value = o2[0]; op.textContent = o2[1]; sd.appendChild(op); });
      sd.value = String(v.side != null ? v.side : ref.side); sd.addEventListener('change', function(){ commit({ side: parseInt(sd.value, 10) === ref.side ? null : parseInt(sd.value, 10) }); });
      r.appendChild(sd); b.appendChild(r);
      b.appendChild(el('div', 'color:' + C.mute + ';font-size:10px;margin-top:4px;', 'Açar: ' + g.key));
    }));
    host.scrollTop = keepScroll;
  }
  function renderGlobal(host){
    var info = window.Venue3DMat && Venue3DMat.pbrInfo ? Venue3DMat.pbrInfo() : { on: false, env: 0.55, ids: [] };
    host.appendChild(el('div', 'font-weight:800;font-size:13px;padding:10px 0 6px;', '⚙ Qlobal material parametrləri'));
    var r = el('label', 'display:flex;align-items:center;gap:8px;margin:6px 0;cursor:pointer;');
    var c = document.createElement('input'); c.type = 'checkbox'; c.checked = info.on; c.addEventListener('change', function(){ Venue3DMat.ui.setPbrOn(c.checked); });
    r.appendChild(c); r.appendChild(el('span', 'font-weight:700;', 'PBR teksturalar')); host.appendChild(r);
    host.appendChild(el('div', 'color:' + C.mute + ';font-size:10.5px;margin:-2px 0 8px 24px;', 'Relyef və parıltı xəritəsi olan teksturalar: ' + (info.ids || []).join(', ') + '. Söndürəndə sadə tekstura kimi çəkilir.'));
    host.appendChild(field('Mühit işığı', 0, 1.5, 0.05, info.env, function(x){ Venue3DMat.ui.setEnv(x); }, function(x){ Venue3DMat.ui.setEnv(x); }));
    host.appendChild(el('div', 'color:' + C.mute + ';font-size:10.5px;', 'PBR teksturaların yansıma çarpanı (bütün səhnə üçün). Export-da scene_config.json → lighting.env.'));
  }
  function toggleManager(force){
    buildManager(); if (!mgr) return;
    var show = force != null ? !!force : mgr.style.display === 'none';
    mgr.style.display = show ? 'flex' : 'none';
    if (!show) setPicking(false);
    if (show){ renderList(); renderProps(); }
  }
  function refreshPanel(){ if (mgr && mgr.style.display !== 'none'){ var a = document.activeElement; if (a && mgr.contains(a) && a.type === 'range') return; renderList(); renderProps(); } }
  function buildSection(){ /* köhnə panel bölməsi əvəzinə Material Manager istifadə olunur */ }

  window.Venue3DMatCenter = {
    init: function(state){ S = state; watch(); },
    afterBuild: function(){ if (Object.keys(ov).length) applyAll(); else { groups = []; sig = ''; } refreshPanel(); },
    get overrides(){ return clone(ov); },
    set overrides(v){ var nv = clone(v); if (JSON.stringify(nv) === JSON.stringify(ov)) return; ov = nv; if (S && S.scene) applyAll(); refreshPanel(); },
    onChange: function(fn){ listeners.push(fn); },
    scan: function(){ return scan().map(function(g){ return { key: g.key, label: g.label, cat: g.cat, count: g.n, type: g.ref.type }; }); },
    set: setOverride, reset: resetOverride, buildSection: buildSection, refresh: refreshPanel, apply: applyAll, toggleManager: toggleManager, select: function(k){ selKey = k; refreshPanel(); }
  };
})();
