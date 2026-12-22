/* 3D xəritə export: POS üçün ZIP (EXPORT_SPEC.md v2)
 * venue-{id}_scheme-{id}.zip (yastı): scene.gltf + scene.bin + Texture_NN.png + seat.fbx + coordinates.gltf [+ scene_config.json]
 * Yerlər Venue3D._state.seatList-dən, zalın həndəsəsi 3D səhnədən (state.dynamic) yığılır. Yerlər scene.gltf-a daxil edilmir.
 */
(function(){
  'use strict';
  var r6 = function(v){ return Math.round(v * 1e6) / 1e6; };
  var clean = function(v){ return Math.abs(v) < 1e-6 ? 0 : r6(v); };
  var lin = function(v){ return Math.pow(Math.max(0, v), 2.2); };

  // ---------- §4 yerin istiqaməti ----------
  var yawQuat = function(t){ return [0, r6(Math.sin(t / 2)), 0, r6(Math.cos(t / 2))]; };
  function shownForward(q, stageDir){
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var m13 = 2 * (x * z + w * y), m23 = 2 * (y * z - w * x), m33 = 1 - 2 * (x * x + y * y);
    var ey = Math.asin(Math.max(-1, Math.min(1, m13)));
    var ex = Math.abs(m13) < 0.9999999 ? Math.atan2(-m23, m33) : 0;
    if (stageDir && Math.sin(ey) * stageDir.x + Math.cos(ey) * stageDir.z > 0) ey += Math.PI;
    return { x: Math.sin(ey), z: Math.cos(ex) * Math.cos(ey) };
  }
  function seatRotation(facing, stageDir){
    var L = Math.hypot(facing.x, facing.z) || 1, fx = facing.x / L, fz = facing.z / L;
    var yaw = Math.atan2(fx, fz), a = yawQuat(yaw), b = yawQuat(yaw + Math.PI);
    if (!stageDir) return a;
    var score = function(q){ var v = shownForward(q, stageDir); return v.x * fx + v.z * fz; };
    return score(b) > score(a) ? b : a;
  }
  // ---------- §5 kamera ----------
  function lookAtQuat(pos, target){
    var n = function(v){ var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    var cross = function(a, b){ return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };
    var z = n([pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]]);
    var x = n(cross([0, 1, 0], z)), y = cross(z, x);
    var m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2];
    var t = m00 + m11 + m22, q, s;
    if (t > 0){ s = 0.5 / Math.sqrt(t + 1); q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
    else if (m00 > m11 && m00 > m22){ s = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22){ s = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
    else { s = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
    return q.map(r6);
  }
  function computeStageDir(gltf){
    var nodes = gltf.nodes || [], cams = gltf.cameras || [], sx = 0, sz = 0;
    var qm = function(q){ var x = q[0], y = q[1], z = q[2], w = q[3]; return [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]; };
    var mul = function(A, B){ return A.map(function(r, i){ return B[0].map(function(_, j){ var s = 0; for (var k = 0; k < 3; k++) s += A[i][k] * B[k][j]; return s; }); }); };
    var walk = function(i, R){
      var n = nodes[i]; if (!n) return;
      var L = qm(n.rotation || [0, 0, 0, 1]), W = mul(R, L), c = n.camera != null ? cams[n.camera] : null;
      if (c && c.type === 'perspective' && String(c.name || n.name || '').trim()){
        var l = Math.hypot(W[0][2], W[1][2], W[2][2]) || 1; sx += -W[0][2] / l; sz += -W[2][2] / l;
      }
      (n.children || []).forEach(function(ch){ walk(ch, W); });
    };
    var sc = gltf.scenes && gltf.scenes[gltf.scene || 0];
    (sc ? sc.nodes : nodes.map(function(_, i){ return i; })).forEach(function(r){ walk(r, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]); });
    var m = Math.hypot(sx, sz);
    return m < 1e-3 ? null : { x: sx / m, z: sz / m };
  }

  // ---------- adların təmizlənməsi ----------
  var TR = { 'ə': 'e', 'Ə': 'E', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O', 'ü': 'u', 'Ü': 'U', 'ş': 's', 'Ş': 'S', 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G' };
  function cleanName(s){ return String(s).replace(/[əƏıİöÖüÜşŞçÇğĞ]/g, function(c){ return TR[c]; }).replace(/^SECTOR_/i, '').replace(/[^A-Za-z0-9]/g, ''); }

  // ---------- yerlərin toplanması ----------
  function collectSeats(opts){
    var S = window.Venue3D && Venue3D._state;
    if (!S || !S.seatList || !S.seatList.length) throw new Error('3D-də yer yoxdur. Əvvəlcə 3D görünüşü açın (3D düyməsi).');
    var seats = [], skipped = 0, renamed = {};
    S.seatList.forEach(function(s){
      var m = /^(.*?) · Sıra (.*?) · Yer (.*)$/.exec(s.label || '');
      if (!m){ skipped++; return; }
      var sector = cleanName(m[1]); if (sector !== m[1].replace(/^SECTOR_/i, '')) renamed[m[1]] = sector;
      var row = String(m[2]).trim(); if (/^[a-z]+$/.test(row)) row = row.toUpperCase();
      seats.push({ sector: sector, row: row, seat: String(m[3]).trim(), x: s.x, y: s.y, z: s.z, yaw: s.yaw || 0, color: s.color || '' });
    });
    function reverseGroup(keyFn, getV, setV){
      var g = {};
      seats.forEach(function(s){ var k = keyFn(s); (g[k] = g[k] || []).push(s); });
      Object.keys(g).forEach(function(k){
        var vs = g[k].map(getV); if (!vs.every(function(v){ return /^\d+$/.test(v); })) return;
        var nums = vs.map(Number), lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums);
        g[k].forEach(function(s){ setV(s, String(lo + hi - Number(getV(s)))); });
      });
    }
    if (opts.reverseSeats) reverseGroup(function(s){ return s.sector + '|' + s.row; }, function(s){ return s.seat; }, function(s, v){ s.seat = v; });
    if (opts.reverseRows){
      var g = {}; seats.forEach(function(s){ (g[s.sector] = g[s.sector] || []).push(s); });
      Object.keys(g).forEach(function(k){
        var rows = Array.from(new Set(g[k].map(function(s){ return s.row; })));
        if (!rows.every(function(v){ return /^\d+$/.test(v); })) return;
        var nums = rows.map(Number), lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums);
        g[k].forEach(function(s){ s.row = String(lo + hi - Number(s.row)); });
      });
    }
    return { seats: seats, skipped: skipped, renamed: renamed };
  }
  function defaultStage(seats){
    var S = Venue3D._state;
    if (S.stageInfo) return { x: S.stageInfo.cx, z: S.stageInfo.cz, src: 'səhnə' };
    if (S.focal3) return { x: S.focal3.x, z: S.focal3.z, src: 'fokus nöqtəsi' };
    var cx = 0, cz = 0, fx = 0, fz = 0;
    seats.forEach(function(s){ cx += s.x; cz += s.z; fx += Math.sin(s.yaw); fz += Math.cos(s.yaw); });
    cx /= seats.length; cz /= seats.length; var l = Math.hypot(fx, fz) || 1;
    return { x: cx + fx / l * 15, z: cz + fz / l * 15, src: 'təxmin (yerlərin baxdığı tərəf)' };
  }
  function validate(seats){
    var errors = [], seen = {};
    seats.forEach(function(s){
      var k = 'Sector_' + s.sector + '_Row_' + s.row + '_Seat_' + s.seat;
      if (!/^[A-Za-z0-9]+$/.test(s.sector)) errors.push('Sektor adı yanlışdır: "' + s.sector + '"');
      if (!/^(\d+|[A-Z]+)$/.test(s.row)) errors.push('Sıra yanlışdır: ' + s.sector + ' / "' + s.row + '"');
      if (!/^\d+$/.test(s.seat)) errors.push('Yer nömrəsi yanlışdır: ' + k);
      if (seen[k]) errors.push('Dublikat yer: ' + k); seen[k] = 1;
      if (![s.x, s.y, s.z].every(isFinite)) errors.push('Koordinat yoxdur: ' + k);
    });
    return Array.from(new Set(errors));
  }

  // ---------- scene.gltf (hazır exporter yoxdur: sadə yazıcı) ----------
  function GB(){
    this.chunks = []; this.len = 0; this.bufferViews = []; this.accessors = []; this.meshes = []; this.materials = []; this.nodes = [];
    this.textures = []; this.images = []; this.samplers = []; this.imgJobs = []; this.matMap = new Map(); this.primMap = new Map(); this.texMap = new Map();
    this.unlit = false; this.stats = { meshes: 0, skipped: 0, tris: 0 }; this.lookMats = [];
  }
  GB.prototype.view = function(typed, target){
    var bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength), pad = (4 - this.len % 4) % 4;
    if (pad){ this.chunks.push(new Uint8Array(pad)); this.len += pad; }
    this.chunks.push(new Uint8Array(bytes)); var off = this.len; this.len += bytes.length;
    var bv = { buffer: 0, byteOffset: off, byteLength: bytes.length }; if (target) bv.target = target;
    this.bufferViews.push(bv); return this.bufferViews.length - 1;
  };
  GB.prototype.accessor = function(typed, type, comp, count, target, mm){
    var a = { bufferView: this.view(typed, target), componentType: comp, count: count, type: type };
    if (mm){ a.min = mm.min; a.max = mm.max; }
    this.accessors.push(a); return this.accessors.length - 1;
  };
  function attrArray(attr, comps){
    var n = attr.count, out;
    if (!attr.isInterleavedBufferAttribute && attr.array instanceof Float32Array && attr.itemSize === comps && !attr.normalized) return attr.array.slice(0, n * comps);
    out = new Float32Array(n * comps);
    for (var i = 0; i < n; i++){ out[i * comps] = attr.getX(i); if (comps > 1) out[i * comps + 1] = attr.getY(i); if (comps > 2) out[i * comps + 2] = attr.getZ(i); }
    return out;
  }
  GB.prototype.texIndex = function(tex){
    if (this.texMap.has(tex.uuid)) return this.texMap.get(tex.uuid);
    var img = tex.image, idx = -1;
    if (img && (img.width || img.naturalWidth)){
      var name = 'Texture_' + String(this.images.length + 1).padStart(2, '0') + '.png';
      var job = new Promise(function(res){
        try {
          var cv = document.createElement('canvas'), w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          var sc = Math.min(1, 2048 / Math.max(w, h)); cv.width = Math.max(1, Math.round(w * sc)); cv.height = Math.max(1, Math.round(h * sc));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(function(b){ if (!b) return res(null); b.arrayBuffer().then(function(ab){ res(new Uint8Array(ab)); }); }, 'image/png');
        } catch (e){ res(null); }
      });
      this.imgJobs.push({ name: name, job: job });
      this.images.push({ uri: name });
      var wr = (tex.wrapS === THREE.ClampToEdgeWrapping) ? 33071 : (tex.wrapS === THREE.MirroredRepeatWrapping ? 33648 : 10497);
      var wt = (tex.wrapT === THREE.ClampToEdgeWrapping) ? 33071 : (tex.wrapT === THREE.MirroredRepeatWrapping ? 33648 : 10497);
      this.samplers.push({ wrapS: wr, wrapT: wt });
      this.textures.push({ source: this.images.length - 1, sampler: this.samplers.length - 1 });
      idx = this.textures.length - 1;
    }
    this.texMap.set(tex.uuid, idx); return idx;
  };
  GB.prototype.material = function(m){
    if (this.matMap.has(m.uuid)) return this.matMap.get(m.uuid);
    var c = m.color || new THREE.Color(1, 1, 1);
    var pbr = { baseColorFactor: [r6(lin(c.r)), r6(lin(c.g)), r6(lin(c.b)), (m.transparent && m.opacity < 1) ? r6(m.opacity) : 1], metallicFactor: 0, roughnessFactor: 1 };
    if (m.map){ var ti = this.texIndex(m.map); if (ti >= 0) pbr.baseColorTexture = { index: ti }; }
    if (m.isMeshStandardMaterial){                                                      // PBR: faktorlar + roughness/metalness xəritəsi (G / B) + normal xəritə
      pbr.metallicFactor = r6(m.metalness); pbr.roughnessFactor = r6(m.roughness);
      var mrTex = m.roughnessMap || m.metalnessMap;
      if (mrTex){ var mi0 = this.texIndex(mrTex); if (mi0 >= 0) pbr.metallicRoughnessTexture = { index: mi0 }; }
    }
    var mat = { name: m.name || 'Material_' + (this.materials.length + 1), pbrMetallicRoughness: pbr };
    if (m.isMeshStandardMaterial && m.normalMap){ var ni0 = this.texIndex(m.normalMap); if (ni0 >= 0) mat.normalTexture = { index: ni0, scale: r6(m.normalScale ? m.normalScale.x : 1) }; }
    if (m.userData && m.userData.pbrId) mat.name = 'PBR_' + m.userData.pbrId;
    if (m.side === THREE.DoubleSide) mat.doubleSided = true;
    if (m.transparent && m.opacity < 1) mat.alphaMode = 'BLEND';
    if (m.alphaTest > 0) { mat.alphaMode = 'MASK'; mat.alphaCutoff = m.alphaTest; }
    if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.01) mat.emissiveFactor = [r6(lin(m.emissive.r)), r6(lin(m.emissive.g)), r6(lin(m.emissive.b))];
    if (m.isMeshBasicMaterial){ mat.extensions = { KHR_materials_unlit: {} }; this.unlit = true; }
    this.materials.push(mat); this.lookMats.push(matLook(m)); var i = this.materials.length - 1; this.matMap.set(m.uuid, i); return i;
  };
  GB.prototype.addMesh = function(o, M){
    var g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!g || !g.attributes || !g.attributes.position || !mats[0]) { this.stats.skipped++; return; }
    var pos = g.attributes.position, self = this;
    // Çox-materiallı mesh (məs. qutunun üstü teksturalı, yanları başqa rəngli): hər geometry qrupu ayrıca primitive + öz materialı
    var groups = (mats.length > 1 && g.groups && g.groups.length) ? g.groups : [{ start: 0, count: g.index ? g.index.count : pos.count, materialIndex: 0 }];
    var key = g.uuid + '|' + mats.map(function(m){ return m ? m.uuid : '-'; }).join(','), mi = this.primMap.get(key);
    if (mi == null){
      var acc = {}, prims = [];
      var getPos = function(){
        if (acc.P == null){
          var P = attrArray(pos, 3), mn = [1e30, 1e30, 1e30], mx = [-1e30, -1e30, -1e30];
          for (var i = 0; i < P.length; i += 3) for (var k = 0; k < 3; k++){ if (P[i + k] < mn[k]) mn[k] = P[i + k]; if (P[i + k] > mx[k]) mx[k] = P[i + k]; }
          acc.P = self.accessor(P, 'VEC3', 5126, pos.count, 34962, { min: mn, max: mx });
        }
        return acc.P;
      };
      groups.forEach(function(gr){
        var mat = mats[gr.materialIndex || 0] || mats[0];
        if (!mat || mat.visible === false || mat.isShaderMaterial) return;
        var attrs = { POSITION: getPos() };
        if (g.attributes.normal){ if (acc.N == null) acc.N = self.accessor(attrArray(g.attributes.normal, 3), 'VEC3', 5126, g.attributes.normal.count, 34962); attrs.NORMAL = acc.N; }
        if (mat.vertexColors && g.attributes.color){
          if (acc.C == null){
            var ca = g.attributes.color, comps = ca.itemSize >= 4 ? 4 : 3, C = attrArray(ca, comps);
            for (var j = 0; j < C.length; j++){ if (comps === 4 && j % 4 === 3) continue; C[j] = lin(C[j]); }
            acc.C = self.accessor(C, comps === 4 ? 'VEC4' : 'VEC3', 5126, ca.count, 34962);
          }
          attrs.COLOR_0 = acc.C;
        }
        if (mat.map && g.attributes.uv){ if (acc.UV == null) acc.UV = self.accessor(attrArray(g.attributes.uv, 2), 'VEC2', 5126, g.attributes.uv.count, 34962); attrs.TEXCOORD_0 = acc.UV; }
        var prim = { attributes: attrs, material: self.material(mat), mode: 4 };
        var whole = groups.length === 1 && gr.start === 0;
        if (g.index || !whole){
          var big = pos.count > 65535, n = Math.min(gr.count, (g.index ? g.index.count : pos.count) - gr.start);
          if (n <= 0) return;
          var I = big ? new Uint32Array(n) : new Uint16Array(n);
          for (var q = 0; q < n; q++) I[q] = g.index ? g.index.array[gr.start + q] : gr.start + q;
          prim.indices = self.accessor(I, 'SCALAR', big ? 5125 : 5123, n, 34963);
          self.stats.tris += n / 3;
        } else self.stats.tris += pos.count / 3;
        prims.push(prim);
      });
      if (!prims.length){ this.stats.skipped++; return; }
      this.meshes.push({ primitives: prims }); mi = this.meshes.length - 1; this.primMap.set(key, mi);
    }
    this.nodes.push({ name: o.name || 'Mesh_' + (this.nodes.length + 1), mesh: mi, matrix: Array.prototype.slice.call((M || o.matrixWorld).elements).map(function(v){ return Math.abs(v) < 1e-9 ? 0 : v; }) });
    this.stats.meshes++;
  };

  // ---------- Konstruktor görünüşü (scene.gltf extras.constructorLook) ----------
  // POS və glTF oxuyucuları extras-ı nəzərə almır; preview-un "Konstruktor görünüşü" rejimi bununla constructorun render qaydasını təkrarlayır.
  // Rənglər "xam" yazılır (constructorda rəng idarəsi sönülüdür, işıq hesabı sRGB dəyərləri üzərində gedir).
  var q5 = function(v){ return Math.round(v * 1e5) / 1e5; };
  function hexRaw(c){ return '#' + c.getHexString(); }
  function matLook(m){
    var o = { type: m.isMeshBasicMaterial ? 'basic' : m.isMeshPhongMaterial ? 'phong' : m.isMeshStandardMaterial ? 'standard' : 'lambert',
      color: m.color ? hexRaw(m.color) : '#ffffff', opacity: m.opacity, transparent: !!m.transparent, side: m.side, vertexColors: !!m.vertexColors, map: !!m.map,
      alphaTest: m.alphaTest || 0, depthWrite: m.depthWrite !== false };
    if (m.emissive){ o.emissive = hexRaw(m.emissive); o.emissiveIntensity = m.emissiveIntensity; }
    if (m.isMeshPhongMaterial){ o.specular = hexRaw(m.specular); o.shininess = m.shininess; }
    if (m.isMeshStandardMaterial){ o.metalness = m.metalness; o.roughness = m.roughness; o.normalMap = !!m.normalMap; o.roughnessMap = !!m.roughnessMap; o.normalScale = m.normalScale ? m.normalScale.x : 1; o.envMapIntensity = (function(){ var i = window.Venue3DMat && Venue3DMat.pbrInfo ? Venue3DMat.pbrInfo() : { env: 0.55 }; if (!m.envMap) return 0; return i.env > 0.001 ? r6(m.envMapIntensity / (i.env / 0.55)) : 1; })(); if (m.userData && m.userData.pbrId) o.pbrId = m.userData.pbrId; }
    return o;
  }
  // PBR mühit işığı və PBR siyahısı (preview oxuyur; scene_config.json → lighting.env / lighting.pbr hər venue üçün dəyişdirilə bilər)
  function envBlock(){
    var info = window.Venue3DMat && Venue3DMat.pbrInfo ? Venue3DMat.pbrInfo() : { on: false, env: 0.55 };
    return { enabled: !!info.on, intensity: r6(info.env) };                                        // intensity: PBR mühit işığı çarpanı (hər materialın envMapIntensity-si bunu 0.55-ə bölür)
  }
  function pbrBlock(){ var i = window.Venue3DMat && Venue3DMat.pbrInfo ? Venue3DMat.pbrInfo() : { on: false, ids: [] }; return { enabled: !!i.on, materials: i.ids }; }
  function collectFxLook(){
    var S = Venue3D._state, geos = [], gmap = new Map(), shaders = [], smap = {}, items = [];
    function arr(a, n){ if (!a) return null; var out = new Array(a.count * n); for (var i = 0; i < a.count; i++){ out[i * n] = q5(a.getX(i)); if (n > 1) out[i * n + 1] = q5(a.getY(i)); if (n > 2) out[i * n + 2] = q5(a.getZ(i)); } return out; }
    function geoIdx(g){
      if (gmap.has(g.uuid)) return gmap.get(g.uuid);
      var A = g.attributes, e = { p: arr(A.position, 3) };
      if (A.uv) e.uv = arr(A.uv, 2); if (A.normal) e.n = arr(A.normal, 3); if (g.index) e.i = Array.prototype.slice.call(g.index.array);
      geos.push(e); gmap.set(g.uuid, geos.length - 1); return geos.length - 1;
    }
    function shIdx(m){ var k = m.vertexShader + '\u0000' + m.fragmentShader; if (smap[k] == null){ shaders.push({ vs: m.vertexShader, fs: m.fragmentShader }); smap[k] = shaders.length - 1; } return smap[k]; }
    var M = new THREE.Matrix4(), Mi = new THREE.Matrix4();
    var mat16 = function(m){ return Array.prototype.map.call(m.elements, q5); };
    [S.dynamic, S.assetsRoot].forEach(function(root){
      if (!root) return; root.updateMatrixWorld(true);
      (function walk(o, inStage){
        if (o.userData && o.userData.h3) return;
        if (o.name === 'fxStageBeams') inStage = true;
        var m = o.material && (Array.isArray(o.material) ? o.material[0] : o.material);
        if ((o.isMesh || o.isInstancedMesh) && m && m.isShaderMaterial && o.geometry && o.geometry.attributes.position){
          var u = {};
          Object.keys(m.uniforms || {}).forEach(function(k){
            var v = m.uniforms[k].value;
            if (typeof v === 'number') u[k] = { t: 'f', v: v };
            else if (v && v.isColor) u[k] = { t: 'c', v: hexRaw(v) };
            else if (v && v.isVector2) u[k] = { t: 'v2', v: [v.x, v.y] };
            else if (v && v.isVector3) u[k] = { t: 'v3', v: [v.x, v.y, v.z] };
          });
          var inst = [];
          if (o.isInstancedMesh){ for (var i = 0; i < o.count; i++){ o.getMatrixAt(i, Mi); M.multiplyMatrices(o.matrixWorld, Mi); inst.push(mat16(M)); } }
          else inst.push(mat16(o.matrixWorld));
          var fsx = m.fragmentShader || '', cat = m.userData && m.userData.seatAO ? 'seatAO' : fsx.indexOf('uInner') >= 0 ? 'ao' : inStage ? 'beams'
            : (fsx.indexOf('pow(1.0 - vUv.y, 1.7)') >= 0 || fsx.indexOf('pow(vUv.y, 1.9)') >= 0) ? 'wallGlow' : 'wallLights';
          items.push({ cat: cat, sh: shIdx(m), g: geoIdx(o.geometry), u: u, add: m.blending === THREE.AdditiveBlending, side: m.side, dw: m.depthWrite !== false, tr: !!m.transparent,
            po: m.polygonOffset ? [m.polygonOffsetFactor, m.polygonOffsetUnits] : null, ro: o.renderOrder || 0, inst: inst });
        }
        o.children.forEach(function(c){ walk(c, inStage); });
      })(root, false);
    });
    return { geos: geos, shaders: shaders, items: items };
  }
  function buildLook(gb, seats){
    var S = Venue3D._state, R = S.renderer, L = S.lights || {}, cc = new THREE.Color(), lights = [];
    R.getClearColor(cc);
    if (L.hemi) lights.push({ type: 'hemi', sky: hexRaw(L.hemi.color), ground: hexRaw(L.hemi.groundColor), intensity: L.hemi.intensity, visible: L.hemi.visible !== false });
    ['sun', 'fill'].forEach(function(k){ var l = L[k]; if (l) lights.push({ type: 'dir', name: k, color: hexRaw(l.color), intensity: l.intensity, pos: l.position.toArray().map(q5), visible: l.visible !== false }); });
    var fxs = window.Venue3DFx && Venue3DFx.getFx ? Venue3DFx.getFx() : {};
    var parts = (S.seatParts || []).map(function(p, i){ var cm = S.seatMeshes && S.seatMeshes[i] && !Array.isArray(S.seatMeshes[i].material) ? S.seatMeshes[i].material : p.material; return { name: p.name || '', tint: !!p.tint, textured: !!p.textured, mat: matLook(cm) }; });          // oturacaq hissələri: Material mərkəzi override-ları ilə
    var colors = {};
    seats.forEach(function(st){ if (st.color) colors['Sector_' + st.sector + '_Row_' + st.row + '_Seat_' + st.seat] = st.color; });
    var fog = S.scene.fog ? { color: hexRaw(S.scene.fog.color), near: S.scene.fog.near, far: S.scene.fog.far } : null;
    return {
      version: 1, generator: 'iticket constructor (three r' + THREE.REVISION + ')',
      background: '#' + cc.getHexString(), fog: fog,
      tone: { aces: R.toneMapping === THREE.ACESFilmicToneMapping, exposure: R.toneMappingExposure },
      lights: lights, materials: gb.lookMats,
      seat: { parts: parts, aoMin: fxs.seatAO ? 1 - 0.6 * (fxs.seatAoStrength || 0.8) : 1, colors: colors, defaultColor: '#eb5757' },
      ao: window.Venue3DAO ? Venue3DAO.params() : { enabled: false },
      env: envBlock(), pbr: pbrBlock(),
      fx: collectFxLook()
    };
  }

  // ---------- scene_config.json işıq blokları ----------
  function activeLights(){
    var L = (window.Venue3DFx && Venue3DFx.getLights && Venue3DFx.getLights()) || null;
    return {
      light: (L && L.lighting) || (Venue3D.getLighting ? Venue3D.getLighting() : null),
      fx: (L && L.fx) || (window.Venue3DFx && Venue3DFx.getFx ? Venue3DFx.getFx() : {}),
      active: (L && L.active) || '', presets: (L && L.presets) || {}
    };
  }
  function azElPos(az, el){
    var a = az * Math.PI / 180, e = el * Math.PI / 180;
    return { t: 'vec3', v: { x: r6(Math.cos(e) * Math.sin(a) * 100), y: r6(Math.sin(e) * 100), z: r6(Math.cos(e) * Math.cos(a) * 100) } };
  }
  // Köhnə viewer (localhost:3168, three r106 dövrü, köhnə işıq vahidi): konstruktorun işığı ×π-siz dəyərlərlə
  function legacyLights(){
    var A = activeLights(), L = A.light;
    if (!L) return [{ type: 'AmbientLight', parameters: { color: '#ffffff', intensity: 1 } }];
    var out = [{ type: 'HemisphereLight', parameters: { color: L.hemi.sky, groundColor: L.hemi.ground, intensity: r6(L.hemi.intensity) } }];
    ['sun', 'fill'].forEach(function(k){ var d = L[k]; if (d) out.push({ type: 'DirectionalLight', parameters: { color: d.color, intensity: r6(d.intensity), position: azElPos(d.az, d.el) } }); });
    return out;
  }
  function lightingBlock(){
    var A = activeLights(), S = Venue3D._state, R = S.renderer, cc = new THREE.Color();
    R.getClearColor(cc);
    return {
      source: 'iticket constructor', units: 'light.*.intensity = konstruktor dəyəri (three r155+ üçün ×π tətbiq olunur); az/el dərəcə',
      active: A.active, light: A.light, fx: A.fx,
      background: '#' + cc.getHexString(),
      fog: S.scene.fog ? { color: '#' + S.scene.fog.color.getHexString(), near: r6(S.scene.fog.near), far: r6(S.scene.fog.far) } : null,
      tone: { aces: R.toneMapping === THREE.ACESFilmicToneMapping, exposure: R.toneMappingExposure },
      ao: window.Venue3DAO ? Venue3DAO.params() : { enabled: false },                              // realistik AO (GTAO): enabled, intensity, radius (m), quality (nümunə sayı), scale
      env: envBlock(), pbr: pbrBlock(),                                                             // PBR: mühit işığı (yansıma) və PBR material siyahısı
      materials: (S.lastData && S.lastData.mat) ? JSON.parse(JSON.stringify(S.lastData.mat)) : null,
      presets: A.presets
    };
  }

  function collectHall(gb){
    var S = Venue3D._state, skip = new Set();
    (S.seatMeshes || []).forEach(function(m){ skip.add(m); });
    [S.marker, S.grid, S.gizmo, S.moveGizmo].forEach(function(o){ if (o) skip.add(o); });
    (S.crowds || []).forEach(function(c){ if (c && c.grp) skip.add(c.grp); });                     // GA tamaşaçı siluetləri (zalın hissəsi deyil)
    var visit = function(root){
      if (!root) return; root.updateMatrixWorld(true);
      // Görünmə (visible) NƏZƏRƏ ALINMIR: divar / dam / səhnə kameraya görə avtomatik gizlənir, export-a isə hamısı düşməlidir.
      // Yalnız Outliner-də istifadəçinin özünün "3D-də gizlət" etdiyi obyektlər (userData.h3) buraxılır.
      var walk = function(o){
        if (skip.has(o) || (o.userData && (o.userData.noExport || o.userData.h3))) return;
        if (o.isSprite || o.isPoints || o.isLine || o.isLight) return;
        // İşıq effektləri (venue3d-fx): AO ləkələri (oturacaq altındakı dairələr, obyekt ətrafı), işıq konusları, divar parıltısı —
        // hamısı ShaderMaterial ilə qurulan yalnız-görüntü "decal"-lardır, export-da ağ dairə / lövhə kimi çıxırdı → buraxılır
        var fm = o.material && (Array.isArray(o.material) ? o.material[0] : o.material);
        if (fm && (fm.isShaderMaterial || fm.isRawShaderMaterial)) return;
        if (o.isInstancedMesh){                                                                     // dam karkası və s.: hər instans ayrıca node (eyni mesh)
          var mI = Array.isArray(o.material) ? o.material[0] : o.material;
          if (mI && mI.visible !== false){
            var Mi = new THREE.Matrix4(), Mw = new THREE.Matrix4();
            for (var ii = 0; ii < o.count; ii++){ o.getMatrixAt(ii, Mi); Mw.multiplyMatrices(o.matrixWorld, Mi); gb.addMesh(o, Mw); }
          }
          return;
        }
        if (o.isMesh){
          var m = Array.isArray(o.material) ? o.material[0] : o.material;
          if (m && !(m.visible === false || (m.transparent && m.opacity <= 0.01) || m.colorWrite === false)) gb.addMesh(o);
        }
        o.children.forEach(walk);
      };
      walk(root);
    };
    visit(S.dynamic); visit(S.assetsRoot);
  }

  // ---------- seat.fbx ----------
  function seatFbxBytes(){
    var b64 = window.SEAT_FBX_B64; if (!b64) throw new Error('seat.fbx tapılmadı (lib/seat-fbx.js).');
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // seat.fbx (binary FBX 7500): kreslo həndəsəsinin TÖPƏLƏRİ (Geometry > Vertices) birbaşa dəyişdirilir: v' = kf·v + T.
  // POS və preview seat.fbx-dən yalnız mesh geometriyasını götürür (node transformları nəzərə alınmır) və hər yerə sabit 0.01 miqyas verir,
  // ona görə 3D-dəki ölçü və mərkəz modelin geometriyasına yazılmalıdır.
  function parseFbxNodes(bytes){
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var u64 = function(o){ return Number(dv.getBigUint64(o, true)); };
    var all = [];
    function read(off, parent){
      var end = u64(off), np = u64(off + 8), pl = u64(off + 16), nl = bytes[off + 24];
      if (end === 0) return { nul: true, next: off + 25 };
      var name = ''; for (var i = 0; i < nl; i++) name += String.fromCharCode(bytes[off + 25 + i]);
      var node = { off: off, end: end, np: np, pl: pl, ps: off + 25 + nl, name: name, kids: [], parent: parent };
      all.push(node);
      var q = node.ps + pl;
      if (q < end){ while (q < end){ var k = read(q, node); if (k.nul){ q = k.next; break; } node.kids.push(k); q = k.end; } }
      return node;
    }
    var top = [], o = 27;
    while (o < bytes.length){ var n = read(o, null); if (n.nul) break; top.push(n); o = n.end; }
    return { all: all, top: top, dv: dv };
  }
  function patchSeatFbx(bytes, kf, T){
    var done = 0, guard = 0;
    while (guard++ < 64){
      var P = parseFbxNodes(bytes), dv = P.dv;
      var objs = P.top.filter(function(n){ return n.name === 'Objects'; })[0];
      if (!objs) throw new Error('seat.fbx quruluşu tanınmadı (Objects yoxdur).');
      var verts = [];
      objs.kids.forEach(function(g){ if (g.name === 'Geometry') g.kids.forEach(function(k){ if (k.name === 'Vertices' && k.np === 1 && bytes[k.ps] === 100) verts.push(k); }); });
      if (!verts.length) throw new Error('seat.fbx-də kreslo həndəsəsi (Vertices) tapılmadı.');
      if (done >= verts.length) break;
      var vn = verts[done], ps = vn.ps, len = dv.getUint32(ps + 1, true), enc = dv.getUint32(ps + 5, true), cl = dv.getUint32(ps + 9, true);
      var raw = bytes.subarray(ps + 13, ps + 13 + cl);
      var data = enc === 1 ? fflate.unzlibSync(raw) : raw;
      var src = new DataView(data.buffer, data.byteOffset, data.byteLength), out = new Uint8Array(len * 8), od = new DataView(out.buffer);
      for (var i = 0; i < len; i++) od.setFloat64(i * 8, src.getFloat64(i * 8, true) * kf + T[i % 3], true);
      var prop = new Uint8Array(13 + out.length), pd = new DataView(prop.buffer);
      prop[0] = 100; pd.setUint32(1, len, true); pd.setUint32(5, 0, true); pd.setUint32(9, out.length, true); prop.set(out, 13);
      var start = ps, oldLen = 13 + cl, delta = prop.length - oldLen;
      var res = new Uint8Array(bytes.length + delta);
      res.set(bytes.subarray(0, start), 0); res.set(prop, start); res.set(bytes.subarray(start + oldLen), start + prop.length);
      var rd = new DataView(res.buffer);
      P.all.forEach(function(n){
        var pos = n.off >= start + oldLen ? n.off + delta : n.off;
        if (n.end > start) rd.setBigUint64(pos, BigInt(n.end + delta), true);
      });
      rd.setBigUint64(vn.off + 16, BigInt(vn.pl + delta), true);                       // Vertices node-un xassə siyahısının uzunluğu
      bytes = res; done++;
    }
    return bytes;
  }
  function hasTag(bytes, tag){
    var t = []; for (var i = 0; i < tag.length; i++) t.push(tag.charCodeAt(i));
    outer: for (var p = 0; p + t.length < bytes.length; p++){ if (bytes[p] !== t[0]) continue; for (var k = 1; k < t.length; k++) if (bytes[p + k] !== t[k]) continue outer; return true; }
    return false;
  }

  // ---------- əsas export ----------
  function buildZip(opts){
    var warnings = [], info = collectSeats(opts), seats = info.seats;
    if (info.skipped) warnings.push(info.skipped + ' obyekt (masa stulları və s.) yer formatına uymadığı üçün buraxıldı.');
    Object.keys(info.renamed).forEach(function(k){ warnings.push('Sektor adı təmizləndi: "' + k + '" → "' + info.renamed[k] + '"'); });
    var errors = validate(seats);
    if (errors.length) throw new Error(errors.slice(0, 20).join('\n'));
    var stage = { x: opts.stageX, z: opts.stageZ };
    var cx = 0, cz = 0, cy = 0; seats.forEach(function(s){ cx += s.x; cy += s.y; cz += s.z; }); cx /= seats.length; cy /= seats.length; cz /= seats.length;

    var gb = new GB();
    collectHall(gb);
    var camPos = [r6(stage.x), 2.5, r6(stage.z)], camTarget = [cx, cy + 1.2, cz];
    var camNode = { name: 'Camera-1', camera: 0, translation: camPos, rotation: lookAtQuat(camPos, camTarget) };
    gb.nodes.push(camNode);
    var sceneNodes = gb.nodes.map(function(_, i){ return i; });
    var buf = new Uint8Array(gb.len + (4 - gb.len % 4) % 4), off = 0;
    gb.chunks.forEach(function(c){ buf.set(c, off); off += c.length; });
    var gltf = {
      asset: { generator: 'iTicket 3D Constructor', version: '2.0' }, scene: 0, scenes: [{ name: 'Scene', nodes: sceneNodes }],
      nodes: gb.nodes, meshes: gb.meshes, materials: gb.materials, accessors: gb.accessors, bufferViews: gb.bufferViews,
      buffers: [{ uri: 'scene.bin', byteLength: buf.length }],
      cameras: [{ name: 'Camera-1', type: 'perspective', perspective: { yfov: 1.0, znear: 0.1, zfar: 1000, aspectRatio: 1.78 } }]
    };
    if (gb.textures.length){ gltf.textures = gb.textures; gltf.images = gb.images; gltf.samplers = gb.samplers; }
    if (gb.unlit) gltf.extensionsUsed = ['KHR_materials_unlit'];
    if (opts.look !== false){ try { gltf.extras = { constructorLook: buildLook(gb, seats) }; } catch (e){ warnings.push('Konstruktor görünüşü yazılmadı: ' + (e && e.message || e)); } }
    if (!gb.meshes.length) warnings.push('Zalın həndəsəsi (platforma, döşəmə və s.) tapılmadı: scene.gltf yalnız kameradan ibarətdir.');
    if (gb.stats.skipped) warnings.push(gb.stats.skipped + ' obyekt (instans / xüsusi) scene.gltf-a daxil edilmədi.');

    var stageDir = computeStageDir(gltf);
    if (!stageDir) throw new Error('scene.gltf-da adı olan perspective kamera yoxdur: yerlər səhnəyə çevrilməyəcək.');

    // coordinates.gltf
    var num = function(v){ return /^\d+$/.test(v) ? +v : v; };
    var cmp = function(a, b){ var x = num(a), y = num(b); return x < y ? -1 : x > y ? 1 : 0; };
    var sectorOrder = Array.from(new Set(seats.map(function(s){ return s.sector; })));
    seats.sort(function(a, b){ return sectorOrder.indexOf(a.sector) - sectorOrder.indexOf(b.sector) || cmp(a.row, b.row) || cmp(a.seat, b.seat); });
    var nodes = seats.map(function(s){
      var facing = opts.faceMode === 'stage' ? { x: stage.x - s.x, z: stage.z - s.z } : { x: Math.sin(s.yaw), z: Math.cos(s.yaw) };
      s.q = seatRotation(facing, stageDir);
      return { name: 'Sector_' + s.sector + '_Row_' + s.row + '_Seat_' + s.seat, translation: [clean(s.x), clean(s.y), clean(s.z)], rotation: s.q, scale: [0.01, 0.01, 0.01] };
    });
    nodes.push({ name: 'Null', children: seats.map(function(_, i){ return i; }) });
    var coordinates = { asset: { generator: 'iTicket 3D Constructor', version: '2.0' }, scene: 0, scenes: [{ name: 'Scene', nodes: [seats.length] }], nodes: nodes };

    var fbx = seatFbxBytes();
    var seatFit = null;
    if (opts.fitSeat){
      var S3 = Venue3D._state, grp = new THREE.FBXLoader().parse(fbx.buffer.slice(fbx.byteOffset, fbx.byteOffset + fbx.byteLength), '');
      grp.updateMatrixWorld(true);
      var bx = new THREE.Box3(), sz = new THREE.Vector3(), ce = new THREE.Vector3();
      grp.traverse(function(o){ if (o.isMesh){ o.geometry.computeBoundingBox(); bx.union(o.geometry.boundingBox); } });          // POS kimi: yalnız mesh geometriyası
      bx.getSize(sz); bx.getCenter(ce);
      var norm = 0.5 / Math.max(sz.x, sz.z, 1e-6), kf = norm * (S3.seatK || 1) / 0.01;                         // 3D-dəki oturacaq ölçüsü / POS-un sabit 0.01 miqyası
      fbx = patchSeatFbx(fbx, kf, [-kf * ce.x, -kf * bx.min.y, -kf * ce.z]);                                  // mərkəz xz-də, alt y=0-da (3D-dəki kimi)
      seatFit = { factor: r6(kf), width: r6(sz.x * kf * 0.01), depth: r6(sz.z * kf * 0.01), height: r6(sz.y * kf * 0.01) };
    }
    if (!hasTag(fbx, 'ADD_TAG') || !hasTag(fbx, 'PRICE_TAG')) warnings.push('seat.fbx-də ADD_TAG / PRICE_TAG yoxdur: POS-da + ikonu və qiymət popup-u yerində durmaya bilər (spesifikasiyaya görə yalnız Dmt/seat.fbx-də var).');

    return Promise.all(gb.imgJobs.map(function(j){ return j.job; })).then(function(datas){
      var enc = new TextEncoder(), files = {};
      files['scene.gltf'] = enc.encode(JSON.stringify(gltf));
      files['scene.bin'] = buf;
      gb.imgJobs.forEach(function(j, i){ if (datas[i]) files[j.name] = datas[i]; else warnings.push('Tekstura ' + j.name + ' oxunmadı.'); });
      files['seat.fbx'] = fbx;
      files['coordinates.gltf'] = enc.encode(JSON.stringify(coordinates));
      if (opts.legacy){
        // köhnə viewer-in default kamerası: zalın arxasında, yerlərdən yuxarıda durub səhnəyə baxır (HAP-dakı sabit koordinat başqa zala aiddir)
        var back = 0, topY = -1e9; seats.forEach(function(s){ back = Math.max(back, (s.x - cx) * stageDir.x + (s.z - cz) * stageDir.z); topY = Math.max(topY, s.y); });
        var cp = [cx + stageDir.x * (back + 3), topY + 1.6, cz + stageDir.z * (back + 3)], ct = [stage.x, cy + 1.5, stage.z];
        var zv = [cp[0] - ct[0], cp[1] - ct[1], cp[2] - ct[2]], zl = Math.hypot(zv[0], zv[1], zv[2]) || 1; zv = zv.map(function(v){ return v / zl; });
        var xv = [zv[2], 0, -zv[0]], xl = Math.hypot(xv[0], xv[2]) || 1; xv = [xv[0] / xl, 0, xv[2] / xl];                       // cross(up, z)
        var yv = [zv[1] * xv[2] - zv[2] * xv[1], zv[2] * xv[0] - zv[0] * xv[2], zv[0] * xv[1] - zv[1] * xv[0]];
        var m13 = zv[0], ey = Math.asin(Math.max(-1, Math.min(1, m13))), ex, ez;                                                // THREE.Euler 'XYZ'
        if (Math.abs(m13) < 0.9999999){ ex = Math.atan2(-zv[1], zv[2]); ez = Math.atan2(-yv[0], xv[0]); } else { ex = Math.atan2(yv[2], yv[1]); ez = 0; }
        var cfg = {
          seat: { name: 'ordinary seat', scale: 0.01, url: 'resources/vegas/seat.fbx' }, scene: { name: 'ordinary scene', scale: 1, url: 'resources/vegas/scene.gltf' },
          camera: { far: 400, near: 0.001, fov: 75, position: { x: r6(cp[0]), y: r6(cp[1]), z: r6(cp[2]) }, rotation: { x: r6(ex), y: r6(ey), z: r6(ez), order: 'XYZ' }, up: { x: 0, y: 1, z: 0 }, seatOffset: 2.5, sceneOffset: 1.7 },
          lights: legacyLights(),                                                                    // aktiv işıq köhnə viewer formatında (three.js işıq tipi + parametrləri)
          lighting: lightingBlock(),                                                                 // konstruktorun tam işıq parametrləri: hər venue üçün ayrıca dəyişmək olar (preview oxuyur)
          seats: seats.map(function(s){ var f = shownForward(s.q, stageDir); return { sector: s.sector, row_label: s.row, seat_label: s.seat, position: { x: clean(s.x), y: clean(s.y), z: clean(s.z) }, rotation: { x: 0, y: r6(Math.atan2(f.x, f.z)), z: 0, order: 'XYZ' } }; })
        };
        files['scene_config.json'] = enc.encode(JSON.stringify(cfg, null, 2));
      }
      // uri-lər ZIP-də varmı
      (gltf.images || []).concat(gltf.buffers).forEach(function(x){ if (x.uri && !files[x.uri] && x.uri.indexOf('data:') !== 0) throw new Error('scene.gltf "' + x.uri + '" faylını istəyir, ZIP-də yoxdur.'); });
      var zipped = fflate.zipSync(files, { level: 6 });
      var name = 'venue-' + opts.venueId + '_scheme-' + opts.schemeId + '.zip';
      return { files: files, folder: name.replace(/\.zip$/, ''), blob: new Blob([zipped], { type: 'application/zip' }), name: name, warnings: warnings, summary: { seatFit: seatFit, seats: seats.length, sectors: sectorOrder, meshes: gb.stats.meshes, tris: Math.round(gb.stats.tris), textures: gb.images.length, files: Object.keys(files), bytes: zipped.length } };
    });
  }

  // ---------- panel ----------
  function el(tag, css, html){ var e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; }
  function openPanel(){
    var S = window.Venue3D && Venue3D._state;
    if (!S || !S.seatList || !S.seatList.length){ alert('Əvvəlcə 3D görünüşü açın: export 3D səhnədən götürülür.'); return; }
    var probe; try { probe = collectSeats({}); } catch (e){ alert(e.message); return; }
    var st = defaultStage(probe.seats);
    var ov = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:center;justify-content:center;');
    var box = el('div', 'width:440px;max-width:94vw;max-height:92vh;overflow:auto;background:#1b1c1f;color:#eee;border:1px solid #3a3b3e;border-radius:14px;padding:18px;font:13px/1.45 system-ui,sans-serif;');
    var inp = 'width:100%;box-sizing:border-box;background:#232427;color:#eee;border:1px solid #3a3b3e;border-radius:8px;padding:7px 9px;margin:3px 0 10px;';
    box.innerHTML = '<div style="font-size:15px;font-weight:700;margin-bottom:4px;">3D xəritəni ZIP kimi export et (POS)</div>' +
      '<div style="color:#9aa0a6;margin-bottom:12px;">' + probe.seats.length + ' yer · ' + Array.from(new Set(probe.seats.map(function(s){ return s.sector; }))).length + ' sektor. Fayl adı: venue-{id}_scheme-{id}.zip</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;"><div><label>Venue ID *</label><input id="x3Venue" type="number" min="1" style="' + inp + '"></div><div><label>Scheme ID *</label><input id="x3Scheme" type="number" min="1" style="' + inp + '"></div></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;"><div><label>Səhnə mərkəzi X (m)</label><input id="x3SX" type="number" step="0.1" value="' + r6(st.x) + '" style="' + inp + '"></div><div><label>Səhnə mərkəzi Z (m)</label><input id="x3SZ" type="number" step="0.1" value="' + r6(st.z) + '" style="' + inp + '"></div></div>' +
      '<div style="color:#9aa0a6;margin:-6px 0 10px;">Mənbə: ' + st.src + '. Kamera səhnədə durub zala baxır, yerlərin istiqaməti bundan çıxır.</div>' +
      '<label>Yerin istiqaməti</label><select id="x3Face" style="' + inp + '"><option value="view">3D-də göründüyü kimi (tövsiyə)</option><option value="stage">Hər yer səhnə mərkəzinə baxsın</option></select>' +
      '<label style="display:block;margin:2px 0 6px;"><input type="checkbox" id="x3Fit" checked> Kreslonu 3D-dəki ölçüyə və mərkəzə uyğunlaşdır (POS miqyası 0.01 sabitdir, seat.fbx dəyişdirilir)</label>' +
      '<label style="display:block;margin:2px 0 6px;"><input type="checkbox" id="x3RevSeat"> Yer nömrələrini tərsinə çevir (hər sırada)</label>' +
      '<label style="display:block;margin:2px 0 6px;"><input type="checkbox" id="x3RevRow"> Sıra nömrələrini tərsinə çevir (hər sektorda)</label>' +
      '<label style="display:block;margin:2px 0 6px;"><input type="checkbox" id="x3Legacy" checked> scene_config.json əlavə et (köhnə viewer / localhost:3168 üçün lazımdır)</label>' +
      '<label style="display:block;margin:2px 0 6px;"><input type="checkbox" id="x3Look" checked> Konstruktor görünüşünü yaz (işıq, material, AO, effektlər → preview-da eyni görünüş; POS nəzərə almır)</label>' +
      '<label style="display:block;margin:2px 0 12px;"><input type="checkbox" id="x3Sub"> Qovluğa export: seçilən qovluqda venue-{id}_scheme-{id} adlı alt qovluq yarat</label>' +
      '<div id="x3Msg" style="white-space:pre-wrap;color:#f4b73f;margin-bottom:10px;"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;"><button id="x3Cancel" style="padding:8px 14px;border-radius:8px;border:1px solid #3a3b3e;background:transparent;color:#eee;cursor:pointer;">Bağla</button><button id="x3Dir" title="ZIP-siz: fayllar birbaşa seçdiyiniz qovluğa yazılır (eyni adlı fayllar əvəz olunur)" style="padding:8px 14px;border-radius:8px;border:1px solid #2f6fd6;background:#274a7a;color:#cfe0ff;font-weight:700;cursor:pointer;">📁 Qovluğa export et</button><button id="x3Go" style="padding:8px 14px;border-radius:8px;border:0;background:#4f46e5;color:#fff;font-weight:700;cursor:pointer;">ZIP yarat</button></div>';
    ov.appendChild(box); document.body.appendChild(ov);
    var q = function(id){ return box.querySelector('#' + id); }, msg = q('x3Msg');
    q('x3Cancel').onclick = function(){ ov.remove(); };
    ov.addEventListener('mousedown', function(e){ if (e.target === ov) ov.remove(); });
    function run(toDir){
      var v = parseInt(q('x3Venue').value, 10), sc = parseInt(q('x3Scheme').value, 10);
      if (!(v > 0) || !(sc > 0)){ msg.style.color = '#f4b73f'; msg.textContent = 'Venue ID və Scheme ID məcburidir (müsbət tam ədəd).'; return; }
      var dirP = null;
      if (toDir){
        if (!window.showDirectoryPicker){ msg.style.color = '#f4b73f'; msg.textContent = 'Bu brauzer qovluğa birbaşa yazmağı dəstəkləmir (Chrome / Edge lazımdır). ZIP yaradın.'; return; }
        dirP = window.showDirectoryPicker({ id: 'v3export', mode: 'readwrite' });                // qovluq seçimi klikin özündə açılmalıdır
      }
      var btn = q(toDir ? 'x3Dir' : 'x3Go'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Hazırlanır...'; msg.textContent = '';
      var opts = { venueId: v, schemeId: sc, stageX: parseFloat(q('x3SX').value) || 0, stageZ: parseFloat(q('x3SZ').value) || 0, faceMode: q('x3Face').value, fitSeat: q('x3Fit').checked, reverseSeats: q('x3RevSeat').checked, reverseRows: q('x3RevRow').checked, legacy: q('x3Legacy').checked, look: q('x3Look').checked };
      var where = '';
      var p = (dirP || Promise.resolve(null)).then(function(dir){
        return buildZip(opts).then(function(r){
          if (!dir){
            var a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.name; document.body.appendChild(a); a.click();
            setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 4000);
            where = r.name; return r;
          }
          var target = q('x3Sub').checked ? dir.getDirectoryHandle(r.folder, { create: true }) : Promise.resolve(dir);
          return target.then(function(d){
            where = (dir.name || 'qovluq') + (d !== dir ? '/' + d.name : '');
            return Object.keys(r.files).reduce(function(chain, fname){
              return chain.then(function(){
                return d.getFileHandle(fname, { create: true }).then(function(fh){ return fh.createWritable(); }).then(function(w){ return w.write(r.files[fname]).then(function(){ return w.close(); }); });
              });
            }, Promise.resolve()).then(function(){ return r; });
          });
        });
      });
      p.then(function(r){
        var s = r.summary;
        msg.style.color = '#6ee7a1';
        msg.textContent = (toDir ? 'Qovluğa yazıldı: ' + where + ' (' + s.files.length + ' fayl: ' + s.files.join(', ') + ')' : 'Hazırdır: ' + r.name + ' (' + (s.bytes / 1048576).toFixed(2) + ' MB)') + '\n' + s.seats + ' yer · ' + s.sectors.join(', ') + (s.seatFit ? '\nkreslo: ×' + s.seatFit.factor + ' → ' + s.seatFit.width + ' × ' + s.seatFit.depth + ' m (en × dərinlik)' : '') + '\nscene.gltf: ' + s.meshes + ' mesh, ' + s.tris + ' üçbucaq, ' + s.textures + ' tekstura' + (r.warnings.length ? '\n\nXəbərdarlıq:\n- ' + r.warnings.join('\n- ') : '');
        btn.disabled = false; btn.textContent = label;
      }).catch(function(e){
        btn.disabled = false; btn.textContent = label;
        if (e && e.name === 'AbortError'){ msg.textContent = ''; return; }                          // qovluq seçimi ləğv edildi
        msg.style.color = '#f4b73f'; msg.textContent = 'Export bloklandı:\n' + (e && e.message || e);
      });
    }
    q('x3Go').onclick = function(){ run(false); };
    q('x3Dir').onclick = function(){ run(true); };
  }
  window.Venue3DExport = { _patchSeatFbx: patchSeatFbx, open: openPanel, build: buildZip, _collectSeats: collectSeats, _computeStageDir: computeStageDir, _seatRotation: seatRotation, _shownForward: shownForward };
  document.addEventListener('click', function(e){ var b = e.target && e.target.closest && e.target.closest('#btn-3d-zip, #btn-export-3d-zip, #btn-export-3d-zip-top'); if (b){ e.preventDefault(); openPanel(); } });
})();
