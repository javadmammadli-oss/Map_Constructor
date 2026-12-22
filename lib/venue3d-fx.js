/* 3D işıqlandırma effektləri (2-ci versiya): kölgəsiz, "ambient occlusion" hissi + konsert atmosferi.
   - Sun kölgəsi YOXDUR (günəş kölgəsi kimi görünmür): hər obyektin ətrafı yumşaq qaralır (AO decal-ları, ucuz saxta AO).
   - Səhnə (Stage asset-i) çağırılanda spot şüaları onunla birlikdə gəlir, səhnə ilə birlikdə köçür / fırlanır / miqyaslanır.
   - Divar altından perimetr boyu kölgəsiz işıq (wall wash + yer zolağı) və divar üstündən az sayda rəngli işıq.
   - Hamısı additiv / şəffaf düzbucaqlı və konuslardır (real işıq deyil) → GPU yükü çox azdır.
   - Köhnə parametrlərə qayıt: "↩ Köhnə parametrlərə qayıt" (ilk işə düşmədə köhnə işıq yadda saxlanılıb). */
(function(){
  'use strict';
  var S = null, T = null;
  var FX_KEY = 'venue3d.fx.v3', FX_KEY_V2 = 'venue3d.fx.v2', BACKUP_KEY = 'venue3d.fx.backup.v1', LIGHT_KEY = 'venue3d.lighting.v1';
  var DEFAULT_FX = { preset: 'custom', gtao: true, gtaoIntensity: 1, gtaoRadius: 0.5, gtaoQuality: 16, gtaoScale: 0.5, beams: true, ao: true, aoStrength: 0.8, seatAO: true, seatAoStrength: 0.8, wallGlow: false, glowColor: '#ffc48c', wallLights: false, wallLightN: 4, haze: 0, exposure: 1, tone: false, fogColor: '' };
  var OLD_FX = { preset: 'old', gtao: false, gtaoIntensity: 1, gtaoRadius: 0.5, gtaoQuality: 16, beams: false, ao: false, aoStrength: 0.7, seatAO: false, seatAoStrength: 0.8, wallGlow: false, glowColor: '#ffc48c', wallLights: false, wallLightN: 4, haze: 0, exposure: 1, tone: false, fogColor: '' };
  var fx = clone(DEFAULT_FX);
  var ui = null, tracked = [], aoMats = [];
  var COLORS = ['#ff3ea5', '#38d6ff', '#ffb24a', '#9b5cff', '#4dff9a', '#ff5a4d'];

  var PRESETS = {
    old:     { name: 'Köhnə (standart)', fx: OLD_FX, light: null },
    soft:    { name: 'Yumşaq (AO + divar işığı)', fx: { beams: true, ao: true, aoStrength: 0.6, seatAO: true, seatAoStrength: 0.7, wallGlow: true, glowColor: '#ffcf9a', wallLights: false, haze: 0.15, exposure: 1.0, tone: true, fogColor: '' },
               light: { hemi: { sky: '#e8eeff', ground: '#2a2420', intensity: 0.62 }, sun: { color: '#fff1dc', intensity: 0.55, az: -45, el: 40 }, fill: { color: '#9db4ff', intensity: 0.25, az: 140, el: 18 } } },
    concert: { name: 'Konsert (duman + spotlar)', fx: { beams: true, ao: true, aoStrength: 0.75, seatAO: true, seatAoStrength: 0.85, wallGlow: true, glowColor: '#c08bff', wallLights: true, wallLightN: 5, haze: 0.6, exposure: 1.15, tone: true, fogColor: '#0b0816' },
               light: { hemi: { sky: '#3a3f78', ground: '#0c0a14', intensity: 0.4 }, sun: { color: '#8fa6ff', intensity: 0.18, az: -60, el: 35 }, fill: { color: '#ff4fa3', intensity: 0.3, az: 150, el: 15 } } }
  };

  function clone(o){ return JSON.parse(JSON.stringify(o)); }
  function save(){ try { localStorage.setItem(FX_KEY, JSON.stringify(fx)); } catch (err){} }
  function rq(){ if (S && S.requestRender) S.requestRender(); }

  // ---- Ton xəritəsi ----
  var lastTone = null;
  function recompileMaterials(){
    S.scene.traverse(function(o){ if (!o.material) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(m){ if (m && !m.isShaderMaterial) m.needsUpdate = true; }); });
    if (S.assetsRoot) S.assetsRoot.traverse(function(o){ if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(m){ if (m && !m.isShaderMaterial) m.needsUpdate = true; }); });
  }
  function applyTone(){
    var R = S.renderer; if (!R) return;
    R.shadowMap.enabled = false;                                   // kölgə xəritəsi istifadə olunmur
    if (S.lights && S.lights.sun) S.lights.sun.castShadow = false;
    R.toneMapping = fx.tone ? T.ACESFilmicToneMapping : T.NoToneMapping;
    R.toneMappingExposure = fx.exposure;
    if (lastTone !== fx.tone){ recompileMaterials(); lastTone = fx.tone; }
  }

  // ---- Duman + fon rəngi ----
  function afterFog(){
    if (!S || !S.scene || !S.scene.fog) return;
    var f = S.scene.fog, h = Math.max(0, Math.min(1, fx.haze || 0));
    f.color.set(fx.fogColor ? fx.fogColor : 0x14161a);
    if (h > 0){ f.near = f.near * (1 - 0.8 * h); f.far = f.far * (1 - 0.4 * h); }
    if (S.renderer) S.renderer.setClearColor(new T.Color(fx.fogColor ? fx.fogColor : 0x14161a));
  }

  // ---- Shader-lər ----
  var VS_UV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  var VS_BEAM = 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }';
  var FS_BEAM = 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float t = clamp(vUv.y, 0.0, 1.0); float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.4); float a = uAlpha * pow(t, 1.15) * edge; gl_FragColor = vec4(uColor * (0.6 + 0.8 * t), a); }';
  var FS_POOL = 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float d = distance(vUv, vec2(0.5)) * 2.0; float a = uAlpha * smoothstep(1.0, 0.0, d); a *= a; gl_FragColor = vec4(uColor, a); }';
  // AO: obyektin altında tam qara, kənara doğru yumşaq sönür (rx, ry = daxili düzbucaqlının uv-dəki yarı ölçüsü; round = 1 → dairəvi)
  var FS_AO = 'uniform float uStrength; uniform vec2 uInner; uniform float uRound; varying vec2 vUv; void main(){ vec2 p = abs(vUv - 0.5) * 2.0; float d; if (uRound > 0.5){ d = (length(p) - uInner.x) / max(1.0 - uInner.x, 0.001); } else { vec2 q = max(p - uInner, vec2(0.0)) / max(vec2(1.0) - uInner, vec2(0.001)); d = length(q); } float a = pow(1.0 - clamp(d, 0.0, 1.0), 2.0) * uStrength * 0.6; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }';
  var FS_WASH = 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float a = uAlpha * pow(1.0 - vUv.y, 1.7); a *= smoothstep(0.0, 0.04, vUv.x) * smoothstep(0.0, 0.04, 1.0 - vUv.x); gl_FragColor = vec4(uColor, a); }';
  var FS_STRIP = 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float a = uAlpha * pow(vUv.y, 1.9); gl_FragColor = vec4(uColor, a); }';
  function addMat(fs, vs, uniforms, blending){
    return new T.ShaderMaterial({ uniforms: uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, blending: blending || T.NormalBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  // Effekt meshləri heç vaxt klik / raycast-a mane olmasın (şüa konusları, yer ləkələri, AO və işıq zolaqları seçimi (oturacaq, masa, asset) tutmasın)
  function nopick(m){ m.raycast = function(){}; return m; }
  function track(obj){ tracked.push(obj); return obj; }
  function clearFx(){
    tracked.forEach(function(o){
      if (o.parent) o.parent.remove(o);
      o.traverse(function(c){ if (c.geometry) c.geometry.dispose(); if (c.material && !c.material.userData.keep) c.material.dispose(); });
    });
    tracked = []; aoMats = [];
    (S.walls || []).forEach(function(w){ w.fx = []; });
    (S.roofs || []).forEach(function(r){ r.fx = []; });
  }

  // ---- Ambient occlusion: hər obyektin ətrafı yumşaq qaralır ----
  function buildAO(){
    var root = S.dynamic; if (!root) return;
    var g = track(new T.Group()); g.userData.noShadow = true; root.add(g);
    var st = fx.aoStrength;
    // masa / shape / GA: hər birinin altında və ətrafında yumşaq hallo
    if (fx.ao) root.children.forEach(function(o){
      if (!o.userData || !o.userData.elId || o.userData.zoneIdx != null || o === g) return;
      var box = new T.Box3().setFromObject(o); if (box.isEmpty()) return;
      var sz = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3());
      var bw = Math.max(0.2, sz.x), bd = Math.max(0.2, sz.z), pad = Math.max(0.35, Math.min(1.4, 0.35 * Math.min(bw, bd)));
      var gt = o.geometry && o.geometry.type, round = gt === 'CylinderGeometry';
      var W = bw + pad * 2, D = bd + pad * 2, inner = [bw / W, bd / D];
      var m = addMat(FS_AO, VS_UV, { uStrength: { value: st }, uInner: { value: new T.Vector2(round ? Math.max(inner[0], inner[1]) : inner[0], inner[1]) }, uRound: { value: round ? 1 : 0 } });
      var pg = new T.PlaneGeometry(round ? Math.max(W, D) : W, round ? Math.max(W, D) : D); pg.rotateX(-Math.PI / 2);
      var q = nopick(new T.Mesh(pg, m)); q.position.set(c.x, box.min.y + 0.012, c.z); q.userData.noShadow = true; q.renderOrder = 2; g.add(q); aoMats.push(m);
    });
    // oturacaqlar və stullar: tək InstancedMesh (bir draw call)
    var list = S.seatList || [];
    if (fx.seatAO && list.length){
      var cg = new T.CircleGeometry(0.62, 20); cg.rotateX(-Math.PI / 2);          // yerə toxunan sahənin kontakt ləkəsi: stulun istiqamətinə uyğun ellips
      var sm = addMat(FS_AO, VS_UV, { uStrength: { value: fx.seatAoStrength * 1.3 }, uInner: { value: new T.Vector2(0.3, 0.3) }, uRound: { value: 1 } }); aoMats.push(sm);
      sm.userData.seatAO = true;
      var im = nopick(new T.InstancedMesh(cg, sm, list.length)), d = new T.Object3D();
      for (var i = 0; i < list.length; i++){
        var rot = (list[i].yaw || 0) + (S.seatFrontYaw || 0);                                   // stulla eyni istiqamət
        d.position.set(list[i].x + Math.sin(rot) * 0.06, list[i].y + 0.012, list[i].z + Math.cos(rot) * 0.06);   // arxalıq tərəfinə bir az sürüşmüş (arxa tərəf daha qaranlıq)
        var kk = list[i].k || S.seatK || 1;
        d.rotation.set(0, rot, 0); d.scale.set(0.85 * kk, 1, 1.08 * (list[i].kz || kk)); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      }
      im.instanceMatrix.needsUpdate = true; im.userData.noShadow = true; im.frustumCulled = false; im.renderOrder = 2; g.add(im);
    }
  }
  function setAoStrength(){ aoMats.forEach(function(m){ m.uniforms.uStrength.value = m.userData.seatAO ? fx.seatAoStrength * 1.3 : fx.aoStrength; }); applySeatBodyAO(); rq(); }

  // ---- Oturacaq AO (sadə): oturacağın gövdəsində aşağıdan yuxarı yumşaq qaralma (kölgələnməni simulyasiya edir) + altındakı kontakt ləkəsi ----
  function patchSeatBody(mesh){
    var m = mesh.material; if (!m || (Array.isArray(m)) || m.userData.seatBodyAO) return;
    var geo = mesh.geometry; if (!geo.boundingBox) geo.computeBoundingBox();
    var bb = geo.boundingBox, h = Math.max(0.05, bb.max.y - bb.min.y);
    var u = { uAoMin: { value: 1 }, uAoMinY: { value: bb.min.y }, uAoH: { value: h } };
    m.userData.seatBodyAO = u;
    m.onBeforeCompile = function(sh){
      sh.uniforms.uAoMin = u.uAoMin; sh.uniforms.uAoMinY = u.uAoMinY; sh.uniforms.uAoH = u.uAoH;
      sh.vertexShader = 'varying float vSeatAo; uniform float uAoMin; uniform float uAoMinY; uniform float uAoH;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSeatAo = mix(uAoMin, 1.0, smoothstep(0.0, 0.65, (position.y - uAoMinY) / uAoH));');
      sh.fragmentShader = 'varying float vSeatAo;\n' + (sh.fragmentShader.indexOf('#include <opaque_fragment>') >= 0
        ? sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb *= vSeatAo;')          // r154+
        : sh.fragmentShader.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', 'gl_FragColor = vec4( outgoingLight * vSeatAo, diffuseColor.a );'));
    };
    m.needsUpdate = true;
  }
  function applySeatBodyAO(){
    (S.seatMeshes || []).forEach(function(im){
      patchSeatBody(im);
      var u = im.material && im.material.userData && im.material.userData.seatBodyAO;
      if (u) u.uAoMin.value = fx.seatAO ? 1 - 0.6 * fx.seatAoStrength : 1;
    });
  }

  // ---- Konus şüa + yer ləkəsi (lokal koordinatda, parent-ə əlavə olunur) ----
  function beamAt(parent, src, tgt, color, alpha, rMin, poolParent){
    var dir = tgt.clone().sub(src), len = dir.length(); if (len < 0.5) return null; dir.normalize();
    var col = new T.Color(color), rBot = Math.max(rMin || 1.2, len * 0.1);
    var geo = new T.CylinderGeometry(0.1, rBot, len, 18, 1, true); geo.translate(0, -len / 2, 0);
    var cone = nopick(new T.Mesh(geo, new T.ShaderMaterial({ uniforms: { uColor: { value: col }, uAlpha: { value: alpha } }, vertexShader: VS_BEAM, fragmentShader: FS_BEAM, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })));
    cone.position.copy(src); cone.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), dir); cone.userData.noShadow = true; cone.renderOrder = 5; parent.add(cone);
    var pg = new T.CircleGeometry(rBot * 1.05, 26); pg.rotateX(-Math.PI / 2);
    var pool = nopick(new T.Mesh(pg, new T.ShaderMaterial({ uniforms: { uColor: { value: col }, uAlpha: { value: Math.min(0.55, alpha * 2) } }, vertexShader: VS_UV, fragmentShader: FS_POOL, transparent: true, blending: T.AdditiveBlending, depthWrite: false })));
    pool.position.copy(tgt); pool.userData.noShadow = true; pool.renderOrder = 4; (poolParent || parent).add(pool);
    return cone;
  }

  // ---- Səhnə spotları: Stage asset-inin uşağı (səhnə ilə birlikdə gəlir / köçür / fırlanır) ----
  function stageFootprint(type){
    var cat = window.Venue3DAssets && Venue3DAssets.catalog ? Venue3DAssets.catalog() : [];
    for (var i = 0; i < cat.length; i++) if (cat[i].id === type) return cat[i].footprint;
    return [22, 11.4];
  }
  // Asset (səhnə və s.) altında / ətrafında AO: asset-in uşağıdır, onunla birlikdə köçür
  function attachAssetAO(w){
    var old = w.getObjectByName('fxAssetAO'); if (old){ w.remove(old); old.geometry.dispose(); old.material.dispose(); }
    var fp = w.userData && w.userData.fp; if (!fx.ao || !fp) return;
    var pad = Math.max(1.2, Math.min(4, Math.min(fp[0], fp[1]) * 0.12)), W = fp[0] + pad * 2, D = fp[1] + pad * 2;
    var mt = addMat(FS_AO, VS_UV, { uStrength: { value: fx.aoStrength }, uInner: { value: new T.Vector2(fp[0] / W, fp[1] / D) }, uRound: { value: 0 } }); aoMats.push(mt);
    var pg = new T.PlaneGeometry(W, D); pg.rotateX(-Math.PI / 2);
    var q = nopick(new T.Mesh(pg, mt)); q.name = 'fxAssetAO'; q.position.y = 0.02; q.renderOrder = 2; q.userData.noShadow = true; w.add(q);
  }
  function attachStage(w){
    if (!w || !T || !w.userData) return;
    attachAssetAO(w);
    var old = w.getObjectByName('fxStageBeams');
    if (old){ w.remove(old); old.traverse(function(c){ if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }); }
    var type = w.userData.assetType;
    if (!fx.beams || (type !== 'stage' && type !== 'stage-svg')) return;
    var fp = stageFootprint(type), w0 = fp[0], d0 = fp[1], g = new T.Group(); g.name = 'fxStageBeams'; g.userData.noShadow = true;
    var N = 6;
    for (var i = 0; i < N; i++){
      var u = (i - (N - 1) / 2) / ((N - 1) / 2), cross = (i % 2 === 0 ? -0.5 : 0.5);
      var src = new T.Vector3(u * w0 * 0.42, 9.5, -d0 * 0.2);
      var tgt = new T.Vector3(u * w0 * 0.42 * (cross > 0 ? 0.3 : 1.1), 0.06, -(d0 * 0.5 + 14 + (i % 3) * 5));
      beamAt(g, src, tgt, COLORS[i % COLORS.length], 0.26, 1.4);
    }
    w.add(g);
    rq();
  }
  function refreshStages(){ if (S && S.assetsRoot) S.assetsRoot.children.forEach(function(w){ attachStage(w); }); }

  // ---- Divar işıqları: platforma (divarlı shape) perimetri boyu kölgəsiz işıq + divar üstündən az sayda rəngli işıq ----
  // Dam spotları: damı olan platformada divar spotlarının bir hissəsi dama keçir; divarsız damda dam spotları tam sayda qurulur
  function roofOfGroup(grp){ var rs = S.roofs || []; for (var i = 0; i < rs.length; i++){ if (rs[i].grp.parent && rs[i].grp.position.distanceTo(grp.position) < 1e-3) return rs[i]; } return null; }
  function addRoofLights(r, n){
    var L = r.layout, g = r.grp, top = L.top, cnt = 0;
    function put(src, tgt){ var cone = beamAt(g, src, tgt, COLORS[(cnt++ + 1) % COLORS.length], 0.17, 0.9); if (cone){ r.fx.push(cone); track(cone); } }
    if (L.kind === 'gable'){
      var P = function(u, y, v){ return L.alongX ? new T.Vector3(u, y, v) : new T.Vector3(v, y, u); };
      for (var i = 0; i < n; i++){ var u = ((i + 0.5) / n - 0.5) * 2 * L.La * 0.86, side = i % 2 === 0 ? 1 : -1; put(P(u, L.h0 + L.rise - 0.25, side * L.Sb * 0.08), P(u * 0.9, top + 0.06, -side * L.Sb * 0.42)); }
    } else if (L.kind === 'circle'){
      for (var j = 0; j < n; j++){ var a = j / n * Math.PI * 2, R0 = L.hx * 0.55; put(new T.Vector3(Math.cos(a) * R0, L.h0 - 0.15, Math.sin(a) * R0), new T.Vector3(Math.cos(a + 0.9) * R0 * 0.45, top + 0.06, Math.sin(a + 0.9) * R0 * 0.45)); }
    } else {
      for (var k = 0; k < n; k++){ var ux = ((Math.floor(k / 2) + 0.5) / Math.ceil(n / 2) - 0.5) * 2 * L.hx * 0.82, sd = k % 2 === 0 ? 1 : -1; put(new T.Vector3(ux, L.h0 - 0.15, sd * L.hz * 0.38), new T.Vector3(ux * 0.8, top + 0.06, -sd * L.hz * 0.12)); }
    }
  }
  function buildRoofLights(){
    var NL = Math.max(1, Math.min(8, Math.round(fx.wallLightN || 4)));
    (S.roofs || []).forEach(function(r){
      if (!r.grp.parent) return;
      var hasWall = (S.walls || []).some(function(w){ return w.grp.parent && w.grp.position.distanceTo(r.grp.position) < 1e-3; });
      addRoofLights(r, hasWall ? Math.max(2, Math.round(NL * 1.2)) : Math.max(2, NL * 2));
    });
  }
  function buildWalls(){
    var W = S.walls; if (!W || !W.length) return;
    var gc = new T.Color(fx.glowColor), groups = [];
    W.forEach(function(w){ if (w.grp.parent && groups.indexOf(w.grp) < 0) groups.push(w.grp); });
    if (fx.wallGlow){
      W.forEach(function(w){
        if (!w.grp.parent) return;
        var top = w.grp.userData.platTop || 0, h = Math.min(w.hw * 0.6, 2.4), th = Math.atan2(-w.n.x, -w.n.z), off = w.thick / 2;
        var wm = addMat(FS_WASH, VS_UV, { uColor: { value: gc }, uAlpha: { value: 0.55 } }, T.AdditiveBlending);
        var wash = nopick(new T.Mesh(new T.PlaneGeometry(w.len, h), wm));
        wash.position.set(w.c.x - w.n.x * (off + 0.012), top + h / 2, w.c.z - w.n.z * (off + 0.012)); wash.rotation.y = th; wash.userData.noShadow = true; wash.renderOrder = 3;
        w.grp.add(wash); track(wash); w.fx.push(wash);                                      // divar gizlənəndə (kamera tərəfi) onunla birlikdə gizlənir
        var sm = addMat(FS_STRIP, VS_UV, { uColor: { value: gc }, uAlpha: { value: 0.5 } }, T.AdditiveBlending);
        var strip = nopick(new T.Mesh(new T.PlaneGeometry(w.len, 1.1), sm));
        strip.rotation.order = 'YXZ'; strip.rotation.set(-Math.PI / 2, th, 0);
        strip.position.set(w.c.x - w.n.x * (off + 0.55), top + 0.02, w.c.z - w.n.z * (off + 0.55)); strip.userData.noShadow = true; strip.renderOrder = 3;
        w.grp.add(strip); track(strip);                                                     // yer zolağı həmişə görünür
      });
    }
    if (fx.wallLights){
      groups.forEach(function(grp, gi){
        var es = W.filter(function(w){ return w.grp === grp; }), top = grp.userData.platTop || 0, picks = [], circ = es.length > 8;
        var NL = Math.max(1, Math.min(8, Math.round(fx.wallLightN || 4)));
        if (roofOfGroup(grp)) NL = Math.max(1, Math.round(NL * 0.55));                            // damı olan platformada divar spotlarının bir hissəsi dama yerləşdirilir                       // uzun divar başına işıq sayı; qısa divarda yarısı; dairəvi divarda 3×
        var spread = function(n){ var a = []; for (var k = 0; k < n; k++) a.push(((k + 0.5) / n - 0.5) * 0.86); return a; };
        if (circ){ var nc = NL * 3; for (var k2 = 0; k2 < nc; k2++) picks.push({ e: es[Math.floor(k2 * es.length / nc)], off: [0] }); }
        else {
          var maxLen = 0; es.forEach(function(e){ maxLen = Math.max(maxLen, e.len); });
          es.forEach(function(e){ picks.push({ e: e, off: spread(e.len > maxLen * 0.7 ? NL : Math.max(1, Math.round(NL / 2))) }); });
        }
        var ci = 0;
        picks.forEach(function(p){
          var e = p.e, tx = -e.n.z, tz = e.n.x, opp = null;
          if (!circ) es.forEach(function(o){ if (o !== e && o.n.x * e.n.x + o.n.z * e.n.z < -0.9) opp = Math.hypot(o.c.x - e.c.x, o.c.z - e.c.z); });
          var reach = circ ? Math.hypot(e.c.x, e.c.z) * 0.5 : Math.min(9, (opp || 12) * 0.4);
          p.off.forEach(function(f){
            var tOff = f * e.len;
            var src = new T.Vector3(e.c.x + tx * tOff - e.n.x * (e.thick / 2 + 0.1), e.hw - 0.05, e.c.z + tz * tOff - e.n.z * (e.thick / 2 + 0.1));
            var tgt = new T.Vector3(src.x - e.n.x * reach - tx * tOff * 0.4, top + 0.06, src.z - e.n.z * reach - tz * tOff * 0.4);
            var cone = beamAt(grp, src, tgt, COLORS[(gi * 2 + ci++) % COLORS.length], 0.17, 0.9);
            if (cone){ e.fx.push(cone); track(cone); }
          });
        });
      });
    }
  }

  function buildAll(){
    clearFx();
    if (fx.ao || fx.seatAO) buildAO();
    applySeatBodyAO();
    if (fx.wallGlow || fx.wallLights) buildWalls();
    if (fx.wallLights) buildRoofLights();
    rq();
  }

  // ---- Hamısını tətbiq et ----
  function applyAll(){
    if (!S || !S.renderer) return;
    applyTone(); afterFog(); buildAll(); refreshStages();
    if (S.refreshFog) S.refreshFog();
    rq();
  }
  function setFx(patch){
    Object.keys(patch).forEach(function(k){ fx[k] = patch[k]; });
    fx.preset = 'custom'; save(); applyAll(); refreshUI();
  }
  function applyPreset(id){
    var p = PRESETS[id]; if (!p) return;
    if (id === 'old'){ restoreOld(); return; }
    if (window.Venue3D && p.light){ Venue3D.setLighting(p.light); Venue3D.saveLighting(); }
    fx = Object.assign(clone(DEFAULT_FX), p.fx, { preset: id });
    save(); applyAll(); refreshUI();
    if (window.Venue3DMotion && Venue3DMotion.syncLightPanel) Venue3DMotion.syncLightPanel();
  }
  // Köhnə parametrlərə qayıt: ilk işə düşmədə yadda saxlanan işıq + bütün effektlər söndürülür
  function restoreOld(){
    var raw = null;
    try { var bk = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); raw = bk && bk.savedLighting ? bk.savedLighting : null; } catch (err){}
    if (window.Venue3D){
      Venue3D.resetLighting();
      if (raw){ try { Venue3D.setLighting(JSON.parse(raw)); Venue3D.saveLighting(); } catch (err){} }
    }
    fx = clone(OLD_FX); save(); applyAll(); refreshUI();
    if (ui && ui.status) ui.status.textContent = 'Köhnə işıq və effekt parametrləri bərpa olundu.';
    if (window.Venue3DMotion && Venue3DMotion.syncLightPanel) Venue3DMotion.syncLightPanel();
  }

  // ---- İstifadəçi işıqları: ad verib yadda saxla / yüklə / sil (işıq + effekt parametrləri) ----
  var USER_KEY = 'venue3d.userLights.v1';
  function userPresets(){ try { return JSON.parse(localStorage.getItem(USER_KEY) || '{}') || {}; } catch (err){ return {}; } }
  function setUserPresets(o){ try { localStorage.setItem(USER_KEY, JSON.stringify(o)); return true; } catch (err){ return false; } }
  function saveNamed(name, statusCb){
    name = String(name || '').trim().slice(0, 40);
    if (!name){ if (statusCb) statusCb('Ad yazın.'); return false; }
    var all = userPresets(), existed = !!all[name];
    all[name] = { lighting: window.Venue3D ? Venue3D.getLighting() : null, fx: clone(fx), t: Date.now() };
    if (!setUserPresets(all)){ if (statusCb) statusCb('Saxlamaq mümkün olmadı.'); return false; }
    fx.preset = 'user:' + name; save(); if (window.Venue3D) Venue3D.saveLighting();
    renderUserList(); refreshUI();
    var msg = '"' + name + '" ' + (existed ? 'yeniləndi' : 'yadda saxlanıldı') + ' (bu brauzerdə).';
    if (statusCb) statusCb(msg); if (ui && ui.status) ui.status.textContent = msg;
    return true;
  }
  function loadNamed(name){
    var p = userPresets()[name]; if (!p) return;
    if (window.Venue3D && p.lighting){ Venue3D.setLighting(p.lighting); Venue3D.saveLighting(); }
    fx = Object.assign(clone(DEFAULT_FX), p.fx || {}, { preset: 'user:' + name });
    save(); applyAll(); refreshUI();
    if (ui && ui.status) ui.status.textContent = '"' + name + '" yükləndi.';
    if (window.Venue3DMotion && Venue3DMotion.syncLightPanel) Venue3DMotion.syncLightPanel();
  }
  var mapPresets = null;                                     // xəritə faylından gələn saxlanmış işıqlar
  function applyMapPreset(name){
    var p = mapPresets && mapPresets[name]; if (!p || !S || !S.renderer) return false;
    if (window.Venue3D && p.lighting) Venue3D.setLighting(p.lighting);
    fx = Object.assign(clone(DEFAULT_FX), p.fx || {}, { preset: 'user:' + name });
    applyAll(); refreshUI();
    if (window.Venue3DMotion && Venue3DMotion.syncLightPanel) Venue3DMotion.syncLightPanel();
    return true;
  }
  function deleteNamed(name){
    var all = userPresets(); if (!all[name]) return;
    delete all[name]; setUserPresets(all); renderUserList();
    if (ui && ui.status) ui.status.textContent = '"' + name + '" silindi.';
  }
  function renderUserList(){
    if (!ui || !ui.userList) return;
    var all = userPresets(), names = Object.keys(all).sort();
    ui.userList.innerHTML = '';
    if (!names.length){ ui.userList.appendChild(el('div', 'color:#9aa0aa;font-size:11px;', 'Hələ saxlanmış işıq yoxdur.')); return; }
    names.forEach(function(n){
      var row = el('div', 'display:flex;gap:4px;margin:3px 0;'), on = fx.preset === 'user:' + n;
      var b = el('button', 'flex:1;min-width:0;width:auto;margin:0;padding:5px 8px;border-radius:7px;border:1px solid ' + (on ? '#2f6fd6' : 'rgba(255,255,255,.2)') + ';background:' + (on ? '#2b3a55' : '#2a2d33') + ';color:#fff;cursor:pointer;font-size:11.5px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', '💡 ' + n);
      b.type = 'button'; b.title = 'Yüklə'; b.addEventListener('click', function(){ loadNamed(n); });
      var x = el('button', 'width:auto;margin:0;padding:5px 8px;border-radius:7px;border:1px solid rgba(255,255,255,.2);background:#4a2a2a;color:#fff;cursor:pointer;font-size:11px;', '✕'); x.type = 'button'; x.title = 'Sil';
      x.addEventListener('click', function(){ if (window.confirm('"' + n + '" silinsin?')) deleteNamed(n); });
      row.appendChild(b); row.appendChild(x); ui.userList.appendChild(row);
    });
  }

  // ---- Panel bölməsi ----
  function el(tag, css, text){ var e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; }
  function buildUI(panel, afterEl){
    var box = el('div', 'border:1px solid rgba(147,197,253,.35);border-radius:9px;padding:8px 9px;margin-bottom:9px;background:rgba(47,111,214,.08);');
    box.appendChild(el('div', 'font-weight:700;margin-bottom:6px;color:#93c5fd;', '🎬 Hazır işıqlar və effektlər'));
    var row = el('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;'), presetBtns = {};
    Object.keys(PRESETS).forEach(function(id){
      var b = el('button', 'flex:1 1 auto;width:auto;margin:0;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:#2a2d33;color:#fff;cursor:pointer;font-size:11.5px;font-weight:600;', PRESETS[id].name);
      b.type = 'button'; b.addEventListener('click', function(){ applyPreset(id); }); row.appendChild(b); presetBtns[id] = b;
    });
    box.appendChild(row);
    // saxlanmış (adlı) işıqlar
    box.appendChild(el('div', 'font-weight:700;margin:4px 0 4px;color:#93c5fd;font-size:11.5px;', '💾 Saxlanmış işıqlarım'));
    var userList = el('div', 'margin-bottom:6px;'); box.appendChild(userList);
    var saveRow = el('div', 'display:flex;gap:6px;margin-bottom:8px;');
    var nameIn = document.createElement('input'); nameIn.type = 'text'; nameIn.placeholder = 'İşığın adı'; nameIn.maxLength = 40; nameIn.style.cssText = 'flex:1;min-width:0;padding:5px 7px;border-radius:7px;background:#1b1d21;color:#fff;border:1px solid rgba(255,255,255,.2);font-size:12px;';
    ['keydown', 'keyup'].forEach(function(ev){ nameIn.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    var saveBtn = el('button', 'width:auto;margin:0;padding:5px 10px;border-radius:7px;border:1px solid rgba(255,255,255,.2);background:#2f9e57;color:#fff;font-weight:700;cursor:pointer;font-size:12px;', '💾 Ad ilə saxla'); saveBtn.type = 'button';
    saveBtn.addEventListener('click', function(){ if (saveNamed(nameIn.value)) nameIn.value = ''; });
    nameIn.addEventListener('keydown', function(e){ if (e.key === 'Enter'){ saveBtn.click(); } });
    saveRow.appendChild(nameIn); saveRow.appendChild(saveBtn); box.appendChild(saveRow);
    function line(label, control, extra){ var l = el('label', 'display:flex;align-items:center;gap:8px;margin:5px 0;'); l.appendChild(el('span', 'flex:0 0 118px;color:#c7cad1;', label)); l.appendChild(control); if (extra) l.appendChild(extra); return l; }
    function check(key){ var c = document.createElement('input'); c.type = 'checkbox'; c.addEventListener('change', function(){ var p = {}; p[key] = c.checked; setFx(p); }); return c; }
    function range(min, max, step, key, live){ var r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.style.cssText = 'flex:1;min-width:0;'; r.addEventListener('input', function(){ fx[key] = parseFloat(r.value); fx.preset = 'custom'; if (live) live(); else { applyTone(); afterFog(); if (S.refreshFog) S.refreshFog(); rq(); } }); r.addEventListener('change', function(){ save(); refreshUI(); }); return r; }
    var beams = check('beams'), ao = check('ao'), glow = check('wallGlow'), wl = check('wallLights'), tone = check('tone');
    box.appendChild(line('Səhnə spotları', beams));
    box.appendChild(line('AO (obyekt ətrafı)', ao));
    var aoS = range(0.2, 1, 0.05, 'aoStrength', setAoStrength); box.appendChild(line('AO gücü', aoS));
    var gtao = check('gtao'); box.appendChild(line('Real AO (təmas / künc)', gtao));
    var gtaoI = range(0, 1.5, 0.05, 'gtaoIntensity', rq); box.appendChild(line('Real AO gücü', gtaoI));
    var gtaoR = range(0.1, 2, 0.05, 'gtaoRadius', rq); box.appendChild(line('Real AO radiusu (m)', gtaoR));
    var gtaoQ = document.createElement('select'); gtaoQ.style.cssText = 'flex:1;min-width:0;';
    [[8, 'Sürətli (8)'], [16, 'Balans (16)'], [24, 'Keyfiyyət (24)'], [32, 'Yüksək (32)'], [48, 'Ultra (48)']].forEach(function(o){ var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; gtaoQ.appendChild(op); });
    gtaoQ.addEventListener('change', function(){ setFx({ gtaoQuality: parseInt(gtaoQ.value, 10) }); });
    box.appendChild(line('Real AO keyfiyyəti', gtaoQ));
    var gtaoS = document.createElement('select'); gtaoS.style.cssText = 'flex:1;min-width:0;';
    [[0.5, '50% (sürətli)'], [0.75, '75%'], [1, '100% (ən kəskin)']].forEach(function(o){ var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; gtaoS.appendChild(op); });
    gtaoS.addEventListener('change', function(){ setFx({ gtaoScale: parseFloat(gtaoS.value) }); });
    box.appendChild(line('Real AO ölçüsü', gtaoS));
    var seatAo = check('seatAO'); box.appendChild(line('Oturacaq AO', seatAo));
    var seatAoS = range(0.2, 1, 0.05, 'seatAoStrength', setAoStrength); box.appendChild(line('Oturacaq AO gücü', seatAoS));
    var glowC = document.createElement('input'); glowC.type = 'color'; glowC.style.cssText = 'width:38px;height:22px;padding:0;border:none;background:none;';
    glowC.addEventListener('input', function(){ fx.glowColor = glowC.value; fx.preset = 'custom'; buildAll(); }); glowC.addEventListener('change', function(){ save(); });
    box.appendChild(line('Divar altı işığı', glow, glowC));
    box.appendChild(line('Divar üstü işıqlar', wl));
    box.appendChild(line('Kontrast (ACES)', tone));
    var wlN = range(1, 8, 1, 'wallLightN', function(){ buildAll(); }); box.appendChild(line('Divar üstü sayı', wlN));
    var haze = range(0, 1, 0.05, 'haze'), expo = range(0.6, 1.6, 0.05, 'exposure');
    box.appendChild(line('Duman', haze)); box.appendChild(line('Parlaqlıq', expo));
    var back = el('button', 'width:100%;margin:8px 0 0;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:#5c3a20;color:#fff;font-weight:700;cursor:pointer;font-size:12px;', '↩ Köhnə parametrlərə qayıt');
    back.type = 'button'; back.title = 'İşıq və effektləri ilk işə düşmədən əvvəlki vəziyyətə qaytarır'; back.addEventListener('click', restoreOld); box.appendChild(back);
    var status = el('div', 'font-size:11px;color:#9ee6b0;min-height:14px;margin-top:6px;'); box.appendChild(status);
    if (afterEl && afterEl.nextSibling) panel.insertBefore(box, afterEl.nextSibling); else panel.appendChild(box);
    ui = { gtao: gtao, gtaoI: gtaoI, gtaoR: gtaoR, gtaoQ: gtaoQ, gtaoS: gtaoS, seatAo: seatAo, seatAoS: seatAoS, userList: userList, nameIn: nameIn, wlN: wlN, box: box, presetBtns: presetBtns, beams: beams, ao: ao, aoS: aoS, glow: glow, glowC: glowC, wl: wl, tone: tone, haze: haze, expo: expo, status: status };
    renderUserList(); refreshUI();
  }
  function refreshUI(){
    if (!ui) return;
    renderUserList();
    Object.keys(ui.presetBtns).forEach(function(id){ var on = fx.preset === id; ui.presetBtns[id].style.borderColor = on ? '#2f6fd6' : 'rgba(255,255,255,.2)'; ui.presetBtns[id].style.background = on ? '#2b3a55' : '#2a2d33'; });
    ui.gtao.checked = fx.gtao !== false; if (document.activeElement !== ui.gtaoI) ui.gtaoI.value = fx.gtaoIntensity != null ? fx.gtaoIntensity : 1; if (document.activeElement !== ui.gtaoR) ui.gtaoR.value = fx.gtaoRadius || 0.5; ui.gtaoQ.value = String(fx.gtaoQuality || 16); ui.gtaoS.value = String(fx.gtaoScale || 0.5);
    ui.beams.checked = !!fx.beams; ui.ao.checked = !!fx.ao; ui.seatAo.checked = !!fx.seatAO; if (document.activeElement !== ui.seatAoS) ui.seatAoS.value = fx.seatAoStrength; ui.glow.checked = !!fx.wallGlow; ui.wl.checked = !!fx.wallLights; ui.tone.checked = !!fx.tone;
    ui.glowC.value = /^#[0-9a-f]{6}$/i.test(fx.glowColor) ? fx.glowColor : '#ffc48c';
    if (document.activeElement !== ui.wlN) ui.wlN.value = fx.wallLightN || 4; if (document.activeElement !== ui.aoS) ui.aoS.value = fx.aoStrength; if (document.activeElement !== ui.haze) ui.haze.value = fx.haze; if (document.activeElement !== ui.expo) ui.expo.value = fx.exposure;
  }

  function init(state){
    S = state; T = THREE;
    try {
      if (!localStorage.getItem(BACKUP_KEY)) localStorage.setItem(BACKUP_KEY, JSON.stringify({ savedLighting: localStorage.getItem(LIGHT_KEY) || null, t: Date.now() }));
      var saved = JSON.parse(localStorage.getItem(FX_KEY) || 'null');
      if (!saved){ var s2 = JSON.parse(localStorage.getItem(FX_KEY_V2) || 'null'); if (s2){ saved = Object.assign({}, s2, { ao: true, aoStrength: Math.max(0.7, s2.aoStrength || 0.7) }); try { localStorage.setItem(FX_KEY, JSON.stringify(saved)); } catch (e2){} } }          // əvvəlki versiyadan keçid: AO (obyektlər arası) işə salınır
      if (saved) fx = Object.assign(clone(DEFAULT_FX), saved);
    } catch (err){}
    applyTone();
  }

  window.Venue3DFx = {
    init: init, buildUI: buildUI, refreshUI: refreshUI,
    onRebuild: function(){ if (!S) return; tracked = []; aoMats = []; afterFog(); buildAll(); refreshStages(); },
    afterLighting: function(){ /* kölgə yoxdur */ },
    afterFog: afterFog, markShadow: function(){ rq(); }, flagMeshes: function(){}, attachStage: attachStage, refreshStages: refreshStages,
    getFx: function(){ return clone(fx); }, restoreOld: restoreOld, applyPreset: applyPreset,
    // xəritə faylına yazılan işıq (işıq + effektlər): başqa cihazda (telefon) eyni görünüş üçün
    // fayla: aktiv işıq + bütün saxlanmış işıqlar (redaktorda yoxdursa faylda olanlar qorunur)
    getLights: function(){
      if (!(window.Venue3D && S && S.renderer)) return null;
      var pr = userPresets(); if (!Object.keys(pr).length && mapPresets) pr = clone(mapPresets);
      return { lighting: Venue3D.getLighting(), fx: clone(fx), active: fx.preset, presets: pr };
    },
    // fayldakı işığı tətbiq edir; saxlanmış işıqlar telefonda seçim siyahısı üçün yadda qalır (brauzerin öz yaddaşına yazılmır)
    applyLights: function(o){
      if (!o || !S || !S.renderer) return false;
      mapPresets = o.presets && typeof o.presets === 'object' ? o.presets : null;
      var act = o.active && String(o.active).indexOf('user:') === 0 ? String(o.active).slice(5) : null;
      if (act && mapPresets && mapPresets[act]) applyMapPreset(act);
      else {
        if (window.Venue3D && o.lighting) Venue3D.setLighting(o.lighting);
        fx = Object.assign(clone(DEFAULT_FX), o.fx || {});
        applyAll(); refreshUI();
        if (window.Venue3DMotion && Venue3DMotion.syncLightPanel) Venue3DMotion.syncLightPanel();
      }
      try { document.dispatchEvent(new Event('v3-lights')); } catch (err){}
      return true;
    },
    mapPresetNames: function(){ return Object.keys(mapPresets || {}).sort(); },
    mapPresetActive: function(){ return fx.preset && String(fx.preset).indexOf('user:') === 0 ? String(fx.preset).slice(5) : null; },
    applyMapPreset: function(n){ return applyMapPreset(n); },
    saveNamed: saveNamed, loadNamed: loadNamed, deleteNamed: deleteNamed, userPresets: userPresets, askAndSave: function(statusCb){ var n = window.prompt('Bu işıq parametrlərinə ad verin (məs. "Konsert 1"):', ''); if (n === null) return false; return saveNamed(n, statusCb); }
  };
})();
