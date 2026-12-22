/* Asset kitabxanası: yalnız 3D səhnədə yaşayan obyektlər (2D-də görünmür).
   - Katalog (CATALOG) genişləndirilə bilər: yeni asset = yeni sətir + build funksiyası.
   - Seçilmiş asset gizmo (TransformControls) ilə köçürülür / fırlanır / miqyaslanır.
   - Siyahı redaktorun tarixçəsində (undo/redo, yadda saxlanan xəritələr) saxlanılır: dəyişiklik olanda onChange(list) çağırılır. */
(function(){
  'use strict';

  var S = null, T = null;
  var root = null, gizmo = null, panel = null;
  var items = [];            // [{ uid, type, name, p:[x,y,z], r:[x,y,z], s:[x,y,z] }]
  var objs = {};             // uid -> wrapper Object3D
  var selected = null;       // uid
  var onChange = null, onSelectCb = null, onLiveCb = null;
  var mode = 'translate';
  var counter = 0;

  // ---- Katalog ----
  // build(cb): (inner:Object3D) -> yerə oturan (alt y=0), xz-də mərkəzlənmiş obyekt qaytarır (metr ölçüsündə)
  // SVG-dən götürülən səhnə (Elektra): 2D incəsənət (əyri xətlər + yazı) — kitabxana elementi və idxalda avtomatik istifadə olunur
  var STAGE_SVG_ART = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"232 2412 881 101\" width=\"881\" height=\"101\" fill=\"none\"><g id=\"Stage\">\n<g id=\"Group 3\">\n<text id=\"Stage &#208;&#161;&#209;&#134;&#208;&#181;&#208;&#189;&#208;&#176;\" transform=\"translate(672.5 2453.26)\" text-anchor=\"middle\" fill=\"#4D4D4D\" style=\"white-space: pre\" xml:space=\"preserve\" font-family=\"Inter, Segoe UI, Arial, sans-serif\" font-size=\"23.1969\" letter-spacing=\"0em\"><tspan x=\"0\" y=\"22.4352\">Stage &#x421;&#x446;&#x435;&#x43d;&#x430;</tspan></text>\n<text id=\"S&#201;&#153;hn&#201;&#153;\" fill=\"#4D4D4D\" style=\"white-space: pre\" xml:space=\"preserve\" font-family=\"Inter, Segoe UI, Arial, sans-serif\" font-size=\"38.6615\" font-weight=\"bold\" letter-spacing=\"0em\"><tspan x=\"672.5\" y=\"2451.56\" text-anchor=\"middle\">S&#x18f;HN&#x18f;</tspan></text>\n</g>\n<g id=\"Subtract\">\n<mask id=\"path-716-inside-1_122_935\" fill=\"white\">\n<path d=\"M1106.62 2501.39C1105.2 2506.11 1100.23 2508.78 1095.51 2507.36C1005.74 2480.41 895.867 2461.82 775.1 2455.03L775.1 2437.16C897.46 2443.97 1009.1 2462.78 1100.64 2490.27C1105.36 2491.69 1108.04 2496.67 1106.62 2501.39ZM249.492 2507.36C244.773 2508.78 239.797 2506.11 238.379 2501.39C236.962 2496.67 239.639 2491.69 244.358 2490.27C335.452 2462.92 446.451 2444.15 568.113 2437.26L568.113 2455.13C448.048 2462.01 338.813 2480.54 249.492 2507.36Z\"/>\n</mask>\n<path d=\"M1106.62 2501.39C1105.2 2506.11 1100.23 2508.78 1095.51 2507.36C1005.74 2480.41 895.867 2461.82 775.1 2455.03L775.1 2437.16C897.46 2443.97 1009.1 2462.78 1100.64 2490.27C1105.36 2491.69 1108.04 2496.67 1106.62 2501.39ZM249.492 2507.36C244.773 2508.78 239.797 2506.11 238.379 2501.39C236.962 2496.67 239.639 2491.69 244.358 2490.27C335.452 2462.92 446.451 2444.15 568.113 2437.26L568.113 2455.13C448.048 2462.01 338.813 2480.54 249.492 2507.36Z\" fill=\"white\"/>\n<path d=\"M1106.62 2501.39L1108.33 2501.9L1108.33 2501.9L1106.62 2501.39ZM1095.51 2507.36L1094.99 2509.07L1094.99 2509.07L1095.51 2507.36ZM775.1 2455.03L773.316 2455.03L773.316 2456.72L775 2456.81L775.1 2455.03ZM775.1 2437.16L775.199 2435.38L773.316 2435.27L773.316 2437.16L775.1 2437.16ZM1100.64 2490.27L1101.15 2488.57L1101.15 2488.57L1100.64 2490.27ZM249.492 2507.36L248.978 2505.66L248.978 2505.66L249.492 2507.36ZM238.379 2501.39L236.67 2501.9L236.67 2501.9L238.379 2501.39ZM244.358 2490.27L243.844 2488.56L243.844 2488.57L244.358 2490.27ZM568.113 2437.26L569.897 2437.26L569.897 2435.37L568.012 2435.47L568.113 2437.26ZM568.113 2455.13L568.215 2456.91L569.897 2456.82L569.897 2455.13L568.113 2455.13ZM1106.62 2501.39L1104.91 2500.87C1103.78 2504.65 1099.79 2506.79 1096.02 2505.66L1095.51 2507.36L1094.99 2509.07C1100.66 2510.77 1106.63 2507.56 1108.33 2501.9L1106.62 2501.39ZM1095.51 2507.36L1096.02 2505.66C1006.1 2478.65 896.081 2460.05 775.2 2453.25L775.1 2455.03L775 2456.81C895.653 2463.6 1005.39 2482.17 1094.99 2509.07L1095.51 2507.36ZM775.1 2455.03L776.884 2455.03L776.884 2437.16L775.1 2437.16L773.316 2437.16L773.316 2455.03L775.1 2455.03ZM775.1 2437.16L775.001 2438.94C897.247 2445.75 1008.74 2464.54 1100.13 2491.98L1100.64 2490.27L1101.15 2488.57C1009.46 2461.03 897.673 2442.2 775.199 2435.38L775.1 2437.16ZM1100.64 2490.27L1100.13 2491.98C1103.9 2493.12 1106.04 2497.1 1104.91 2500.87L1106.62 2501.39L1108.33 2501.9C1110.03 2496.24 1106.81 2490.27 1101.15 2488.57L1100.64 2490.27ZM249.492 2507.36L248.978 2505.66C245.203 2506.79 241.222 2504.65 240.088 2500.87L238.379 2501.39L236.67 2501.9C238.371 2507.56 244.342 2510.77 250.005 2509.07L249.492 2507.36ZM238.379 2501.39L240.088 2500.87C238.954 2497.1 241.096 2493.12 244.871 2491.98L244.358 2490.27L243.844 2488.57C238.182 2490.27 234.97 2496.24 236.67 2501.9L238.379 2501.39ZM244.358 2490.27L244.871 2491.98C335.808 2464.67 446.666 2445.93 568.214 2439.04L568.113 2437.26L568.012 2435.47C446.237 2442.38 335.096 2461.16 243.844 2488.56L244.358 2490.27ZM568.113 2437.26L566.328 2437.26L566.328 2455.13L568.113 2455.13L569.897 2455.13L569.897 2437.26L568.113 2437.26ZM568.113 2455.13L568.011 2453.35C447.832 2460.23 338.457 2478.79 248.978 2505.66L249.492 2507.36L250.005 2509.07C339.169 2482.3 448.263 2463.78 568.215 2456.91L568.113 2455.13Z\" fill=\"#DEDEDE\" mask=\"url(#path-716-inside-1_122_935)\"/>\n</g>\n</g></svg>";
  var CATALOG = [
    { id: 'stage', name: 'Stage', icon: '🎤', desc: 'Konsert səhnəsi (stage.glb) · 22 × 11 m',
      footprint: [22.02, 11.43], color2d: '#6b7280', img2d: null,   // 2D: en × dərinlik (metr); img2d = illustrativ şəkil (SVG/PNG yolu)
      build: function(cb){
        loadGlbAsset('STAGE_GLB_B64', 'lib/stage-glb.js', 22.02, function(m){ if (m) cb(m); else boxStage(cb); });
      } },
    { id: 'stage-svg', name: 'Stage (SVG)', icon: '🎭', desc: 'SVG-dən götürülən səhnə: 2D-də əyri səhnə xətti + yazı, 3D-də stage.glb · 26 × 13.5 m',
      footprint: [26.04, 13.52], color2d: '#6b7280', img2d: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(STAGE_SVG_ART), imgAspect: 881 / 101, arcTop: 23, artSvg: STAGE_SVG_ART,
      build: function(cb){
        loadGlbAsset('STAGE_GLB_B64', 'lib/stage-glb.js', 22.02, function(m){
          if (!m){ boxStage(cb); return; }
          var k = 26.04 / 22.02, w = new THREE.Group(); m.rotation.y = Math.PI; w.add(m);             // 180° çevrilib: səhnənin ön tərəfi tamaşaçıya (kətanda yuxarıya) baxır
           w.scale.setScalar(k); cb(w);        // eyni stage.glb, SVG-dəki eni (26.04 m) üçün böyüdülür
        });
      } },
    { id: 'box', name: 'Box', icon: '📦', desc: 'Sadə platforma · 12 × 1.2 × 8 m',
      footprint: [12, 8], color2d: '#6b7280', img2d: null,
      build: function(cb){ boxStage(cb); } },
    { id: 'stadium', name: 'Stadium', icon: '🏟️', desc: 'Futbol stadionu (STADİUM.glb)',
      footprint: [250, 150.6], color2d: '#2e7d32', img2d: null,
      build: function(cb){ loadGlbAsset('STADIUM_GLB_B64', 'lib/stadium-glb.js', 250, cb); } }
  ];

  function boxStage(cb){
    var geo = new THREE.BoxGeometry(12, 1.2, 8);
    geo.translate(0, 0.6, 0);
    cb(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.75, metalness: 0.05 })));
  }

  function catalogOf(id){
    for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i];
    return null;
  }

  // ---- GLB yükləyici (base64 JS -> GLTFLoader.parse), nəticə keşlənir ----
  var glbCache = {};   // key -> { tpl, failed, loading, cbs }
  function loadGlbAsset(global, src, fitXZ, cb){
    var c = glbCache[global] || (glbCache[global] = { tpl: null, failed: false, loading: false, cbs: [] });
    if (c.tpl){ cb(c.tpl.clone()); return; }
    if (c.failed){ cb(null); return; }
    c.cbs.push(cb);
    if (c.loading) return;
    c.loading = true;
    function finish(){
      c.loading = false;
      var list = c.cbs; c.cbs = [];
      list.forEach(function(f){ f(c.tpl ? c.tpl.clone() : null); });
      S.requestRender();
    }
    function build(scene){
      scene.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(scene);
      var size = new THREE.Vector3(); box.getSize(size);
      var ctr = new THREE.Vector3(); box.getCenter(ctr);
      var k = fitXZ / Math.max(size.x, size.z, 0.001);
      var inner = new THREE.Group();
      inner.add(scene);
      scene.position.set(-ctr.x, -box.min.y, -ctr.z);
      var wrap = new THREE.Group();
      wrap.add(inner);
      inner.scale.setScalar(k);
      scene.traverse(function(o){
        if (!o.isMesh) return;
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(mt){
          if (mt && mt.map){ if ('colorSpace' in mt.map) mt.map.colorSpace = THREE.NoColorSpace; else mt.map.encoding = THREE.LinearEncoding; }
          if (mt && mt.color && mt.color.convertLinearToSRGB) mt.color.convertLinearToSRGB();   // glTF rəngləri xəttidir, renderer isə sRGB dəyərləri gözləyir
          if (mt) mt.needsUpdate = true;
        });
      });
      c.tpl = wrap;
    }
    function parse(){
      try {
        var bin = atob(window[global]);
        var buf = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        window[global] = null;
        new THREE.GLTFLoader().parse(buf.buffer, '', function(gltf){
          try { build(gltf.scene); } catch (err){ console.error(global + ' qurulmadı:', err); c.failed = true; }
          finish();
        }, function(err){ console.error(global + ' oxunmadı:', err); c.failed = true; finish(); });
      } catch (err){ console.error(global + ' xətası:', err); c.failed = true; finish(); }
    }
    if (window[global]){ parse(); return; }
    var sc = document.createElement('script');
    sc.src = src;
    sc.onload = parse;
    sc.onerror = function(){ console.error(src + ' yüklənmədi'); c.failed = true; finish(); };
    document.head.appendChild(sc);
  }

  // ---- Səhnə ilə sinxronizasiya ----
  function makeWrapper(it){
    var w = new THREE.Group();
    w.userData.assetUid = it.uid;
    w.userData.assetType = it.type;
    var def = catalogOf(it.type);
    w.userData.fp = def && def.footprint ? def.footprint.slice() : null;
    if (def){
      def.build(function(inner){
        if (!inner || objs[it.uid] !== w) return;     // yüklənənədək silinibsə
        w.add(inner);
        if (window.Venue3DFx){ Venue3DFx.flagMeshes(w); if (Venue3DFx.attachStage) Venue3DFx.attachStage(w); }          // səhnə spotları səhnə ilə birlikdə gəlir
        S.requestRender();
      });
    }
    return w;
  }

  function applyTransform(w, it){
    w.position.set(it.p[0], it.p[1], it.p[2]);
    w.rotation.set(it.r[0], it.r[1], it.r[2]);
    w.scale.set(it.s[0], it.s[1], it.s[2]);
    w.userData.h3 = !!it.h3;
    w.visible = !it.h3;                                  // Outliner: 3D-də gizlət
  }

  function disposeWrapper(w){
    if (w.parent) w.parent.remove(w);
    w.traverse(function(o){
      // GLB şablonu paylaşılır — yalnız özümüzə aid (BoxGeometry) həndəsəni təmizləyirik
      if (o.isMesh && o.geometry && o.geometry.type === 'BoxGeometry'){
        o.geometry.dispose();
        if (o.material) o.material.dispose();
      }
    });
  }

  function copyItems(list){
    return (list || []).map(function(it){
      var o = { uid: it.uid, type: it.type, name: it.name, p: it.p.slice(), r: it.r.slice(), s: it.s.slice() };
      if (it.h2) o.h2 = 1;
      if (it.h3) o.h3 = 1;
      return o;
    });
  }

  function setAssets(list){
    if (!root) return;
    items = copyItems(list);
    var keep = {};
    items.forEach(function(it){
      keep[it.uid] = true;
      var w = objs[it.uid];
      if (!w){ w = objs[it.uid] = makeWrapper(it); root.add(w); }
      if (!(gizmo && gizmo.dragging && selected === it.uid)) applyTransform(w, it);
    });
    Object.keys(objs).forEach(function(uid){
      if (keep[uid]) return;
      if (selected === uid) select(null);
      disposeWrapper(objs[uid]);
      delete objs[uid];
    });
    if (selected && !objs[selected]) select(null);
    if (pendingFrame && objs[pendingFrame]){ frame(pendingFrame); pendingFrame = null; }
    if (S.refreshFog) S.refreshFog();
    refreshPanel();
    if (window.Venue3DFx) Venue3DFx.markShadow();
    S.requestRender();
  }

  // asset-lərin (footprint əsasında, yükləməni gözləmədən) təxmini sərhədi — duman / yer üçün
  function bounds(){
    if (!items.length) return null;
    var b = new THREE.Box3();
    items.forEach(function(it){
      var d = catalogOf(it.type); if (!d || !d.footprint) return;
      var rad = Math.hypot(d.footprint[0] * it.s[0], d.footprint[1] * it.s[2]) / 2;
      b.expandByPoint(new THREE.Vector3(it.p[0] - rad, 0, it.p[2] - rad));
      b.expandByPoint(new THREE.Vector3(it.p[0] + rad, 30, it.p[2] + rad));
    });
    return b.isEmpty() ? null : b;
  }

  // kamera asset-ə baxsın (yalnız kadrdan kənardadırsa / böyükdürsə)
  var pendingFrame = null;
  function frame(uid){
    var it = itemOf(uid), d = it && catalogOf(it.type), rig = window.Venue3DMotion && Venue3DMotion.rig;
    if (!it || !d || !rig) return;
    var rad = Math.hypot(d.footprint[0] * it.s[0], d.footprint[1] * it.s[2]) / 2;
    var dist = Math.max(10, rad * 2.8);
    var off = Math.hypot(it.p[0] - rig.targetT.x, it.p[2] - rig.targetT.z);
    if (off < rig.distT * 0.5 && dist < rig.distT * 1.1) return;
    rig.autoFit = false;
    rig.maxDist = Math.max(rig.maxDist, dist * 2);
    rig.targetT.set(it.p[0], rad * 0.1, it.p[2]);
    rig.distT = dist;
    rig.settled = false;
    S.requestRender();
  }

  function emit(){
    if (onChange) onChange(copyItems(items));
  }

  function itemOf(uid){
    for (var i = 0; i < items.length; i++) if (items[i].uid === uid) return items[i];
    return null;
  }

  function syncItemFromObject(uid){
    var it = itemOf(uid), w = objs[uid];
    if (!it || !w) return;
    it.p = [w.position.x, w.position.y, w.position.z];
    it.r = [w.rotation.x, w.rotation.y, w.rotation.z];
    it.s = [Math.max(0.01, w.scale.x), Math.max(0.01, w.scale.y), Math.max(0.01, w.scale.z)];
  }

  // ---- Əlavə et / sil / dublikat ----
  function newUid(){ counter++; return 'as' + Date.now().toString(36) + counter; }

  function placeAt(){
    var rig = window.Venue3DMotion && Venue3DMotion.rig;
    if (rig && rig.target) return [rig.target.x, 0, rig.target.z];
    return [0, 0, 0];
  }

  function add(typeId){
    var def = catalogOf(typeId);
    if (!def || !root) return null;
    var it = { uid: newUid(), type: def.id, name: def.name, p: placeAt(), r: [0, 0, 0], s: [1, 1, 1] };
    items.push(it);
    objs[it.uid] = makeWrapper(it);
    applyTransform(objs[it.uid], it);
    root.add(objs[it.uid]);
    select(it.uid);
    pendingFrame = it.uid;
    emit();
    if (S.refreshFog) S.refreshFog();
    S.requestRender();
    return it.uid;
  }

  function removeSelected(){
    if (!selected) return;
    var uid = selected;
    select(null);
    items = items.filter(function(it){ return it.uid !== uid; });
    if (objs[uid]){ disposeWrapper(objs[uid]); delete objs[uid]; }
    emit();
    S.requestRender();
  }

  function duplicateSelected(){
    var src = selected && itemOf(selected);
    if (!src) return;
    var it = { uid: newUid(), type: src.type, name: src.name, p: src.p.slice(), r: src.r.slice(), s: src.s.slice() };
    it.p[0] += 4; it.p[2] += 4;
    items.push(it);
    objs[it.uid] = makeWrapper(it);
    applyTransform(objs[it.uid], it);
    root.add(objs[it.uid]);
    select(it.uid);
    emit();
    S.requestRender();
  }

  // ---- Seçim + gizmo ----
  function select(uid){
    if (uid && !objs[uid]) uid = null;
    selected = uid || null;
    if (gizmo){
      if (selected){ gizmo.attach(objs[selected]); gizmo.setMode(mode); }
      else gizmo.detach();
    }
    refreshPanel();
    if (onSelectCb) onSelectCb(selected);
    if (S) S.requestRender();
  }

  function setMode(m){
    mode = m;
    if (gizmo && selected) gizmo.setMode(m);
    refreshPanel();
    S.requestRender();
  }

  function gizmoBusy(){
    return !!(gizmo && gizmo.object && (gizmo.dragging || gizmo.axis !== null && gizmo.axis !== undefined));
  }

  // raycaster artıq setFromCamera ilə qurulub
  function pick(raycaster){
    if (!root || !root.children.length) return null;
    var hits = raycaster.intersectObjects(root.children, true);
    for (var i = 0; i < hits.length; i++){
      var o = hits[i].object;
      while (o && !(o.userData && o.userData.assetUid)) o = o.parent;
      if (o && o.visible) return { uid: o.userData.assetUid, distance: hits[i].distance };
    }
    return null;
  }

  // ---- Panel (seçilmiş asset üçün alətlər) ----
  var panelBtns = {}, panelTitle = null, scaleInp = null;
  function buildPanel(){
    panel = document.createElement('div');
    panel.style.cssText = 'position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:9;display:none;align-items:center;gap:6px;' +
      'background:rgba(20,22,26,.94);color:#e6e6e6;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:8px 10px;' +
      'font:12px Segoe UI,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);white-space:nowrap;max-width:calc(100% - 20px);flex-wrap:wrap;justify-content:center;';
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick', 'keydown', 'click'].forEach(function(ev){ panel.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    panelTitle = document.createElement('b');
    panelTitle.style.cssText = 'margin-right:6px;color:#93c5fd;';
    panel.appendChild(panelTitle);
    function btn(key, text, title, fn){
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = text; b.title = title;
      b.style.cssText = 'width:auto;margin:0;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#2a2d33;color:#fff;cursor:pointer;font-size:12px;font-weight:600;';
      b.addEventListener('click', fn);
      panel.appendChild(b);
      panelBtns[key] = b;
      return b;
    }
    btn('translate', '↔ Köçür (W)', 'Gizmo ilə yerini dəyiş', function(){ setMode('translate'); });
    btn('rotate', '⟳ Fırlat (E)', 'Gizmo ilə fırlat', function(){ setMode('rotate'); });
    btn('scale', '⤢ Ölçü (R)', 'Gizmo ilə böyüt / kiçilt', function(){ setMode('scale'); });
    var lab = document.createElement('span'); lab.textContent = 'Miqyas'; lab.style.cssText = 'margin-left:6px;color:#c7cad1;';
    panel.appendChild(lab);
    scaleInp = document.createElement('input');
    scaleInp.type = 'number'; scaleInp.step = '0.1'; scaleInp.min = '0.01'; scaleInp.title = 'Vahid miqyas (hamısı birlikdə). Ayrı-ayrı oxlar üçün Ölçü gizmo-sunu istifadə edin.';
    scaleInp.style.cssText = 'width:64px;padding:5px 6px;border-radius:7px;border:1px solid rgba(255,255,255,.2);background:#1b1d21;color:#fff;font-size:12px;';
    function applyScale(){
      var v = parseFloat(scaleInp.value), it = selected && itemOf(selected), w = selected && objs[selected];
      if (!it || !w || !(v > 0)) return;
      w.scale.set(v, v, v); syncItemFromObject(selected); emit(); S.requestRender();
    }
    scaleInp.addEventListener('change', applyScale);
    scaleInp.addEventListener('keydown', function(e){ if (e.key === 'Enter'){ applyScale(); scaleInp.blur(); } });
    panel.appendChild(scaleInp);
    btn('dup', '⧉ Dublikat', 'Eyni asseti kopyala', duplicateSelected);
    var del = btn('del', '🗑 Sil', 'Asseti səhnədən sil (Delete)', removeSelected);
    del.style.background = '#5c2020';
    btn('close', '✕', 'Seçimi bağla (Esc)', function(){ select(null); });
    S.container.appendChild(panel);
  }

  function refreshPanel(){
    if (!panel) return;
    var it = selected && itemOf(selected);
    panel.style.display = it ? 'flex' : 'none';
    if (!it) return;
    panelTitle.textContent = '🧩 ' + it.name;
    if (scaleInp && document.activeElement !== scaleInp){ var sc = objs[selected] ? objs[selected].scale : null; var u = sc ? (Math.abs(sc.x - sc.y) < 1e-3 && Math.abs(sc.x - sc.z) < 1e-3) : true; scaleInp.value = sc ? sc.x.toFixed(2) : '1'; scaleInp.style.opacity = u ? 1 : 0.5; }
    ['translate', 'rotate', 'scale'].forEach(function(k){
      panelBtns[k].style.background = k === mode ? '#2f6fd6' : '#2a2d33';
    });
  }

  function init(state){
    S = state; T = THREE;
    root = new THREE.Group();
    root.name = 'assets';
    S.scene.add(root);
    S.assetsRoot = root;
    if (THREE.TransformControls){
      gizmo = new THREE.TransformControls(S.camera, S.renderer.domElement);
      gizmo.setSize(0.9);
      gizmo.addEventListener('change', function(){ S.requestRender(); });
      gizmo.addEventListener('objectChange', function(){ if (selected && onLiveCb){ syncItemFromObject(selected); onLiveCb(copyItems(items)); } if (scaleInp && document.activeElement !== scaleInp && selected && objs[selected]) scaleInp.value = objs[selected].scale.x.toFixed(2); });
      gizmo.addEventListener('dragging-changed', function(e){
        if (e.value) return;
        if (selected){ syncItemFromObject(selected); emit(); if (S.refreshFog) S.refreshFog(); if (window.Venue3DFx) Venue3DFx.markShadow(); }
      });
      S.scene.add(gizmo.getHelper ? gizmo.getHelper() : gizmo);          // r169+: TransformControls Object3D deyil, köməkçisi səhnəyə əlavə olunur
      S.gizmo = gizmo;
    }
    buildPanel();
    var dom = S.renderer.domElement;
    dom.addEventListener('keydown', function(e){
      if (!selected) return;
      var k = e.key, handled = true;
      if (k === 'w' || k === 'W') setMode('translate');
      else if (k === 'e' || k === 'E') setMode('rotate');
      else if (k === 'r' || k === 'R') setMode('scale');
      else if (k === 'Delete' || k === 'Backspace') removeSelected();
      else if (k === 'Escape') select(null);
      else handled = false;
      if (handled){ e.preventDefault(); e.stopPropagation(); }
    });
  }

  window.Venue3DAssets = {
    init: init,
    catalog: function(){ return CATALOG.map(function(c){ return { id: c.id, name: c.name, icon: c.icon, desc: c.desc, footprint: c.footprint, color2d: c.color2d, img2d: c.img2d, imgAspect: c.imgAspect || 0, arcTop: c.arcTop || 0, artSvg: c.artSvg || '' }; }); },
    removeSelected: removeSelected,
    setOnSelect: function(fn){ onSelectCb = fn; },
    setOnLive: function(fn){ onLiveCb = fn; },
    setAssets: setAssets,
    bounds: bounds,
    add: add,
    select: select,
    pick: pick,
    gizmoBusy: gizmoBusy,
    stageInfo: function(){                                    // ilk səhnə asset-i: mövqe, fırlanma, ölçü (konsert şüaları üçün)
      for (var i = 0; i < items.length; i++){ var it = items[i], d = catalogOf(it.type); if (d && (it.type === 'stage' || it.type === 'stage-svg') && !it.h3) return { p: it.p.slice(), ry: it.r[1], w: d.footprint[0] * it.s[0], d: d.footprint[1] * it.s[2] }; }
      return null;
    },
    setOnChange: function(fn){ onChange = fn; },
    get selected(){ return selected; }
  };
})();
