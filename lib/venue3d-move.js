/* 3D pəncərədə elementləri seçib gizmo ilə idarə etmək: köçür (XZ + yuxarı/aşağı), fırlat, ölçü + seçilən elementə uyğun parametr paneli.
   "✥ Köçür" düyməsi açıqdırsa 3D-də klik elementi seçir (sektor, masa, shape, GA, xətt, handrail).
   Sürükləmə zamanı yalnız yüngül çərçivə (ghost) hərəkət edir; buraxanda dəyişiklik 2D-yə yazılır (onCommit) və səhnə bir dəfə yenidən qurulur — donma olmur. */
(function(){
  'use strict';

  var S = null, T = null;
  var gizmo = null, proxy = null, ghost = null, btn = null, panel = null, panelBody = null, modeBtns = {};
  var active = false, sel = null, dragging = false, mode = 'translate';
  var startPos = null, startRotY = 0, startScale = null;
  var onCommit = null, onSelect = null, onProp = null, propsProvider = null;

  function boxOf(s){
    var b = new T.Box3();
    if (!s) return b;
    if (s.kind === 'sector'){
      var idx = -1;
      (S.sections || []).forEach(function(sc, i){ if (sc.id === s.id && sc.floor === s.floor) idx = i; });
      if (idx >= 0){
        // sektorun pillə bloklarının real sərhədi (pts massivi qurulandan sonra təmizlənir)
        (S.treadMeshes || []).forEach(function(m){
          var rg = m.userData && m.userData.ranges, pa = m.geometry.attributes.position;
          if (!rg || !pa) return;
          rg.forEach(function(r){
            if (r.sec !== idx) return;
            for (var v = r.v0; v < r.v1; v++) b.expandByPoint(new T.Vector3(pa.getX(v), pa.getY(v), pa.getZ(v)));
          });
        });
        if (!b.isEmpty()) b.max.y += 0.8;
        else { var sc0 = S.sections[idx]; b.setFromCenterAndSize(sc0.center, new T.Vector3(sc0.radius * 2, 2, sc0.radius * 2)); }
      }
    } else if (S.dynamic){
      S.dynamic.traverse(function(o){
        if ((o.isMesh || o.isGroup) && o.userData && o.userData.elId === s.id && o.userData.elFloor === s.floor) b.expandByObject(o);
      });
    }
    return b;
  }

  function clearGhost(){
    if (ghost){ proxy.remove(ghost); if (ghost.geometry) ghost.geometry.dispose(); if (ghost.material) ghost.material.dispose(); ghost = null; }
  }

  function applyMode(){
    if (!gizmo) return;
    gizmo.setMode(mode);
    gizmo.showX = mode !== 'rotate';
    gizmo.showZ = mode !== 'rotate';
    gizmo.showY = mode !== 'scale';
    if (mode === 'rotate'){ gizmo.showY = true; }
    Object.keys(modeBtns).forEach(function(k){ modeBtns[k].style.background = k === mode ? '#2f6fd6' : '#2a2d33'; });
    S.requestRender();
  }

  function setSelection(s, silent){
    sel = s || null;
    clearGhost();
    if (!sel){ if (gizmo) gizmo.detach(); proxy.visible = false; if (panel) panel.style.display = 'none'; S.requestRender(); return; }
    var b = boxOf(sel);
    if (b.isEmpty()){ sel = null; if (gizmo) gizmo.detach(); proxy.visible = false; if (panel) panel.style.display = 'none'; S.requestRender(); return; }
    var size = new T.Vector3(), c = new T.Vector3();
    b.getSize(size); b.getCenter(c);
    proxy.position.set(c.x, c.y, c.z);
    proxy.rotation.set(0, 0, 0);
    proxy.scale.set(1, 1, 1);
    proxy.visible = true;
    var geo = new T.EdgesGeometry(new T.BoxGeometry(Math.max(0.2, size.x), Math.max(0.2, size.y), Math.max(0.2, size.z)));
    ghost = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0x60a5fa, depthTest: false, transparent: true, opacity: 0.95 }));
    ghost.renderOrder = 999;
    proxy.add(ghost);
    if (gizmo){ gizmo.attach(proxy); applyMode(); }
    S.requestRender();
    refreshPanel();
    if (!silent && onSelect) onSelect(sel);
  }

  function pickAt(raycaster){
    if (!S.dynamic) return null;
    var hits = raycaster.intersectObjects(S.dynamic.children, true);
    for (var i = 0; i < hits.length; i++){
      var h = hits[i], o = h.object;
      if (!o.visible) continue;
      var n = o;
      while (n && !(n.userData && n.userData.elId != null)) n = n.parent;
      if (n) return { kind: 'el', id: n.userData.elId, floor: n.userData.elFloor };
      var rg = o.userData && o.userData.ranges;
      if (rg && h.faceIndex != null){
        var v = h.faceIndex * 3;
        for (var k = 0; k < rg.length; k++){
          if (v >= rg[k].v0 && v < rg[k].v1 && rg[k].sec >= 0 && S.sections[rg[k].sec]) return { kind: 'sector', id: S.sections[rg[k].sec].id, floor: S.sections[rg[k].sec].floor };
        }
      }
      if (o.isInstancedMesh && h.instanceId != null && S.seatList){
        var sd = S.seatList[h.instanceId];
        if (sd && sd.sec != null && sd.sec >= 0 && S.sections[sd.sec]) return { kind: 'sector', id: S.sections[sd.sec].id, floor: S.sections[sd.sec].floor };
      }
    }
    return null;
  }

  function commit(){
    if (!sel) return;
    var d = {
      dx: proxy.position.x - startPos.x, dy: proxy.position.y - startPos.y, dz: proxy.position.z - startPos.z,
      rotY: proxy.rotation.y - startRotY, sx: proxy.scale.x, sy: proxy.scale.y, sz: proxy.scale.z,
      cx: startPos.x, cy: startPos.y, cz: startPos.z, mode: mode
    };
    var moved = Math.abs(d.dx) + Math.abs(d.dy) + Math.abs(d.dz) > 1e-4, rot = Math.abs(d.rotY) > 1e-4, sc = Math.abs(d.sx - 1) + Math.abs(d.sz - 1) > 1e-3;
    if (!moved && !rot && !sc) return;
    var s = sel;
    if (onCommit) onCommit(s, d);
  }

  // ---- parametr paneli (seçilən elementə uyğun sahələr; redaktor təmin edir) ----
  function refreshPanel(){
    if (!panel) return;
    if (!sel || !propsProvider){ panel.style.display = 'none'; return; }
    var info = propsProvider(sel);
    if (!info){ panel.style.display = 'none'; return; }
    panel.style.display = 'flex';
    panelBody.innerHTML = '';
    var title = document.createElement('b'); title.textContent = info.title; title.style.cssText = 'color:#93c5fd;margin-right:4px;';
    panelBody.appendChild(title);
    (info.fields || []).forEach(function(f){
      var wrap = document.createElement('label');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;font-size:10.5px;color:#9aa0aa;';
      wrap.textContent = f.label;
      var inp = document.createElement('input');
      inp.type = 'number'; inp.value = f.value; inp.min = f.min; inp.max = f.max; inp.step = f.step || 0.1;
      inp.style.cssText = 'width:74px;padding:4px 6px;border-radius:7px;border:1px solid rgba(255,255,255,.2);background:#1b1d21;color:#fff;font-size:12px;';
      function apply(){ var v = parseFloat(inp.value); if (isNaN(v)) return; if (f.min != null) v = Math.max(f.min, v); if (f.max != null) v = Math.min(f.max, v); if (onProp) onProp(sel, f.key, v); }
      inp.addEventListener('change', apply);
      inp.addEventListener('keydown', function(e){ e.stopPropagation(); if (e.key === 'Enter'){ apply(); inp.blur(); } });
      wrap.appendChild(inp);
      panelBody.appendChild(wrap);
    });
    var scaleOk = info.canScale !== false;
    modeBtns.scale.style.display = scaleOk ? '' : 'none';
    if (!scaleOk && mode === 'scale'){ mode = 'translate'; applyMode(); }
  }

  function buildPanel(){
    panel = document.createElement('div');
    panel.style.cssText = 'position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:9;display:none;align-items:flex-end;gap:10px;' +
      'background:rgba(20,22,26,.95);color:#e6e6e6;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:8px 12px;' +
      'font:12px Segoe UI,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);max-width:calc(100% - 20px);flex-wrap:wrap;justify-content:center;';
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick', 'keydown', 'click'].forEach(function(ev){ panel.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    var modes = document.createElement('div'); modes.style.cssText = 'display:flex;gap:4px;align-self:center;';
    [['translate', '↔ Köçür (W)', 'Gizmo ilə yerini dəyiş (yuxarı / aşağı da)'], ['rotate', '⟳ Fırlat (E)', 'Gizmo ilə fırlat'], ['scale', '⤢ Ölçü (R)', 'Gizmo ilə böyüt / kiçilt']].forEach(function(m){
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = m[1]; b.title = m[2];
      b.style.cssText = 'width:auto;margin:0;padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#2a2d33;color:#fff;cursor:pointer;font-size:12px;font-weight:600;';
      b.addEventListener('click', function(){ mode = m[0]; applyMode(); });
      modes.appendChild(b); modeBtns[m[0]] = b;
    });
    panel.appendChild(modes);
    panelBody = document.createElement('div'); panelBody.style.cssText = 'display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;';
    panel.appendChild(panelBody);
    var close = document.createElement('button');
    close.type = 'button'; close.textContent = '✕'; close.title = 'Seçimi bağla (Esc)';
    close.style.cssText = 'width:auto;margin:0;padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#2a2d33;color:#fff;cursor:pointer;font-size:12px;align-self:center;';
    close.addEventListener('click', function(){ setSelection(null, true); });
    panel.appendChild(close);
    S.container.appendChild(panel);
  }

  function setActive(v){
    active = !!v;
    if (btn){ btn.classList.toggle('on', active); }
    if (!active) setSelection(null, true);
    S.requestRender();
  }

  function init(state){
    S = state; T = THREE;
    proxy = new T.Object3D(); proxy.visible = false;
    S.scene.add(proxy);
    startPos = new T.Vector3(); startScale = new T.Vector3(1, 1, 1);
    if (T.TransformControls){
      gizmo = new T.TransformControls(S.camera, S.renderer.domElement);
      gizmo.setSize(0.9);
      gizmo.addEventListener('change', function(){ S.requestRender(); });
      gizmo.addEventListener('objectChange', function(){
        if (mode === 'rotate'){ proxy.rotation.x = 0; proxy.rotation.z = 0; }                 // yalnız Y oxu ətrafında
        if (mode === 'scale'){ proxy.scale.y = 1; }
      });
      gizmo.addEventListener('dragging-changed', function(e){
        dragging = !!e.value;
        if (dragging){ startPos.copy(proxy.position); startRotY = proxy.rotation.y; }
        else commit();
      });
      S.scene.add(gizmo.getHelper ? gizmo.getHelper() : gizmo);          // r169+
      S.moveGizmo = gizmo;
    }
    buildPanel();
    var bar = document.getElementById('view3d-bar');
    if (bar){
      btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = '✥ Köçür'; btn.title = '3D-də elementi (sektor, masa, shape, GA, xətt, handrail) seçib gizmo ilə köçür / fırlat / ölçüsünü dəyiş — dəyişiklik 2D-yə də yazılır';
      btn.addEventListener('click', function(){ setActive(!active); });
      bar.appendChild(btn);
    }
    S.renderer.domElement.addEventListener('keydown', function(e){
      if (!active || !sel) return;
      var k = e.key, h = true;
      if (k === 'w' || k === 'W'){ mode = 'translate'; applyMode(); }
      else if (k === 'e' || k === 'E'){ mode = 'rotate'; applyMode(); }
      else if ((k === 'r' || k === 'R') && modeBtns.scale.style.display !== 'none'){ mode = 'scale'; applyMode(); }
      else if (k === 'Escape') setSelection(null, true);
      else h = false;
      if (h){ e.preventDefault(); e.stopPropagation(); }
    });
  }

  window.Venue3DMove = {
    init: init,
    get active(){ return active; },
    setActive: setActive,
    tap: function(raycaster){ var s = pickAt(raycaster); setSelection(s); if (S.selectSeat) S.selectSeat(null); return !!s; },
    gizmoBusy: function(){ return !!(gizmo && gizmo.object && (gizmo.dragging || (gizmo.axis !== null && gizmo.axis !== undefined))); },
    afterUpdate: function(){ if (sel && !dragging) setSelection(sel, true); },     // səhnə yenidən qurulandan sonra seçim, gizmo və panel qalır
    clear: function(){ setSelection(null, true); },
    refreshPanel: refreshPanel,
    setOnCommit: function(fn){ onCommit = fn; },
    setOnSelect: function(fn){ onSelect = fn; },
    setOnProp: function(fn){ onProp = fn; },
    setPropsProvider: function(fn){ propsProvider = fn; }
  };
})();
