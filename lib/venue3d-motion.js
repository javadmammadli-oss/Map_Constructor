/* 3D hərəkət mexanikası — seatlayer-3d-animations.md əsasında.
 *  - hədəf + yumşaq yaxınlaşma kamerası (azT/polT/distT/targetT, k = 1 - exp(-dt*7.7))
 *  - açılış animasiyası (polar 12° -> 55°, məsafə ×1.7 -> normal)
 *  - orbit/pan avtomatik rejimi, kursora zoom, pinch, klaviatura
 *  - tribuna seçimi (azimut saxlanılır, digər bölmələr 45% boza qarışır)
 *  - oturacaq seçimi: pin (650 ms enmə, halqa nəbzi, işıq şüası)
 *  - oturacağa kinematik uçuş (Catmull-Rom, smootherstep, quaternion slerp 15% öndə, FOV 35→28)
 *  - oturacaq gözündən baxış (drag ±70°/-24°/+32°)
 * venue3d.js ilə Venue3D._state üzərindən əlaqə qurur. */
(function(){
  'use strict';
  var RAD = Math.PI / 180;
  var SMOOTH_K = 7.7;                    // 60 fps-də ≈ 0.12 / kadr
  var FOV = 35, FOV_FLIGHT_END = 28, FOV_EYE = 50;
  var POL_MIN = 15 * RAD, POL_MAX = 80 * RAD, POL_DEFAULT = 48 * RAD, POL_INTRO = 12 * RAD;
  var DRAG_ROT = 0.006, EYE_DRAG = 0.0026;
  // ən yaxın məsafə: böyük zallarda (R·0.12 yüzlərlə metr) oturacaqlara heç vaxt yaxınlaşmaq olmurdu → toxunuşda sabit 3 m (oturacaq ölçüsü); kompüterdə əvvəlki kimi
  function minDistFor(R){ return touchUi ? 3 : Math.max(2, R * 0.12); }
  var MAX_DIST_K = 1.6;                 // ən uzaq məsafə = "zalı sığdır" məsafəsinin 1.6 qatı (əvvəl 4 qat: zal nöqtəyə çevrilib itirdi)
  var EYE_YAW = 70 * RAD, EYE_DOWN = 24 * RAD, EYE_UP = 32 * RAD;
  var PIN_MS = 650;
  var DIM_MIX = 0.45;
  var GREY = null;

  var S = null, T = null;          // Venue3D._state, THREE
  var camera = null, el = null;
  var raycaster = null;
  var rig = null;
  var pin = null;                  // { group, parts..., t0 }
  var pointers = new Map();
  var tapInfo = null, lastTap = null, twoTap = null, touchUi = false;
  var reduced = false;
  var barBtns = {};

  function clamp(v, a, b){ return Math.min(b, Math.max(a, v)); }
  function smootherstep(t){ t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }
  function smoothstep01(t){ t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function easeInOutCubic(t){ return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function makeRig(){
    return {
      az: -30 * RAD, pol: POL_DEFAULT, dist: 40, target: new T.Vector3(),
      azT: -30 * RAD, polT: POL_DEFAULT, distT: 40, targetT: new T.Vector3(),
      fov: FOV, fovT: FOV,
      minDist: 2, maxDist: 400,
      overview: { dist: 40, target: new T.Vector3(), pol: POL_DEFAULT },
      anchor: new T.Vector3(), radius: 10,
      flight: null, eye: null, settled: false
    };
  }

  // ---- Kamera mövqeyi ----
  function applyRig(){
    var sp = Math.sin(rig.pol);
    camera.position.set(
      rig.target.x + rig.dist * sp * Math.sin(rig.az),
      rig.target.y + rig.dist * Math.cos(rig.pol),
      rig.target.z + rig.dist * sp * Math.cos(rig.az)
    );
    camera.lookAt(rig.target);
    if (Math.abs(camera.fov - rig.fov) > 1e-4){ camera.fov = rig.fov; camera.updateProjectionMatrix(); }
  }

  function syncRigFromCamera(lookDist){
    var fwd = new T.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    var d = Math.max(3, lookDist || rig.dist);
    var target = camera.position.clone().addScaledVector(fwd, d);
    var off = camera.position.clone().sub(target);
    var dist = off.length();
    rig.target.copy(target); rig.targetT.copy(target);
    rig.dist = rig.distT = dist;
    rig.pol = rig.polT = Math.acos(clamp(off.y / dist, -1, 1));   // limit tətbiq olunmur: uçuş sonunda kamera sıçramasın
    rig.az = rig.azT = Math.atan2(off.x, off.z);
    rig.fov = rig.fovT = camera.fov;
    rig.settled = false;
  }

  function overviewFor(bounds){
    var c = bounds.center, size = bounds.size;
    var R = Math.max(0.5 * Math.sqrt(size.x * size.x + size.y * size.y + size.z * size.z), 4);
    var vfov = FOV * RAD, aspect = camera.aspect || 1;
    var hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    var half = Math.min(vfov, hfov) / 2;
    var dist = (R * 1.05) / Math.sin(half);
    return { c: c.clone(), R: R, dist: dist };
  }

  // Zala baxan başlanğıc azimut: kamera səhnənin əks tərəfində
  function defaultAzimuth(){
    if (S.focal3 && S.lastBounds){
      var c = S.lastBounds.center;
      var hx = c.x - S.focal3.x, hz = c.z - S.focal3.z;
      var off = Math.hypot(hx, hz);
      // fokus oturma sahəsinin mərkəzindən radiusun 12%-indən yaxındırsa (simmetrik arena) default -30°
      if (off > Math.max(0.12 * (S.venueRadius || 10), 1e-3)) return Math.atan2(hx, hz);
    }
    return -30 * RAD;
  }

  // ---- Əsas dövr (venue3d.js hər kadr çağırır). true = render lazımdır ----
  function step(dt, now){
    if (!rig) return false;
    var animating = false;
    if (rig.flight){
      animating = stepFlight(now);
    } else if (rig.eye){
      var k = 1 - Math.exp(-dt * SMOOTH_K), e = rig.eye;
      if (e.autoAt && now >= e.autoAt){ e.autoAt = null; startEyeTween(0, 1100, now); }     // "Sizin sıra" -> 900 ms -> oturacaq (1100 ms)
      if (e.snapAt && now >= e.snapAt){ e.snapAt = null; startEyeTween(Math.round(e.sT), 320, now); }
      if (e.tween){
        var tt = clamp((now - e.tween.t0) / e.tween.dur, 0, 1);
        e.s = e.tween.from + (e.tween.to - e.tween.from) * easeInOutCubic(tt);
        if (tt >= 1){ e.s = e.sT = e.tween.to; e.tween = null; }
        e.dirty = true; animating = true;
      }
      var dy = e.yawT - e.yaw, dp = e.pitchT - e.pitch;
      if (Math.abs(dy) > 1e-5 || Math.abs(dp) > 1e-5 || e.dirty){
        e.yaw += dy * k; e.pitch += dp * k; e.dirty = false;
        applyEye();
        animating = true;
      }
      if (e.autoAt || e.snapAt) animating = true;
      updateEyeChip();
    } else {
      var kk = 1 - Math.exp(-dt * SMOOTH_K * (touchUi ? 1.5 : 1));                 // toxunuşda kamera barmağı gecikmədən izləyir
      var d1 = rig.azT - rig.az, d2 = rig.polT - rig.pol, d3 = rig.distT - rig.dist, d5 = rig.fovT - rig.fov;
      var d4 = rig.targetT.distanceTo(rig.target);
      var moving = Math.abs(d1) > 1e-5 || Math.abs(d2) > 1e-5 || Math.abs(d3) > 1e-4 * Math.max(1, rig.dist) || d4 > 1e-4 * Math.max(1, rig.dist) || Math.abs(d5) > 1e-3;
      if (moving){
        rig.az += d1 * kk; rig.pol += d2 * kk; rig.dist += d3 * kk; rig.fov += d5 * kk;
        rig.target.lerp(rig.targetT, kk);
        rig.settled = false;
        applyRig();
        animating = true;
      } else if (!rig.settled){
        rig.az = rig.azT; rig.pol = rig.polT; rig.dist = rig.distT; rig.fov = rig.fovT; rig.target.copy(rig.targetT);
        applyRig();
        rig.settled = true;
        animating = true;
      }
    }
    var pinAnim = stepPin(now);
    return animating || pinAnim;
  }

  // ---- Oturacaq gözündən baxış ----
  var _eyeQ = null, _eyeM = null;
  function applyEye(){
    var e = rig.eye;
    var max = e.stops.length - 1;
    var s = clamp(e.s, 0, max);
    var i = Math.min(Math.floor(s), max - 1 < 0 ? 0 : max - 1);
    if (max === 0) i = 0;
    var f = max === 0 ? 0 : s - i;
    var a = e.stops[i], b = e.stops[Math.min(i + 1, max)];
    var eye = a.eye.clone().lerp(b.eye, f);
    var look = a.look.clone().lerp(b.look, f);
    var fov = a.fov + (b.fov - a.fov) * f;
    if (!_eyeQ){ _eyeQ = new T.Quaternion(); }
    // baxış istiqaməti yaw/pitch kimi: yaw dünya Y oxu ətrafında, pitch kameranın X oxu ətrafında, roll həmişə 0 (əyilmə yoxdur)
    var dx = look.x - eye.x, dy = look.y - eye.y, dz = look.z - eye.z;
    var len = Math.max(Math.hypot(dx, dy, dz), 1e-6);
    var yaw0 = Math.atan2(-dx, -dz), pitch0 = Math.asin(clamp(dy / len, -1, 1));
    _eyeQ.setFromEuler(new T.Euler(pitch0 + e.pitch, yaw0 + e.yaw, 0, 'YXZ'));
    camera.position.copy(eye);
    camera.quaternion.copy(_eyeQ);
    if (Math.abs(camera.fov - fov) > 1e-3){ camera.fov = fov; camera.updateProjectionMatrix(); }
    rig.fov = fov;
  }

  function startEyeTween(to, dur, now){
    var e = rig.eye;
    e.tween = { from: e.s, to: to, t0: now, dur: dur };
    e.sT = to;
  }

  // Oturacaq pozası: stoplar seat -> row -> section -> venue (hər növbəti əvvəlkindən ≥0.5 m geridə)
  function seatPoseStops(idx){
    var s = S.seatList[idx];
    var aspect = camera.aspect || 1, narrow = aspect < 1;
    var seatP = new T.Vector3(s.x, s.y, s.z);
    var focal = S.focal3 ? S.focal3.clone() : null;
    var dir = focal ? new T.Vector3(focal.x - s.x, 0, focal.z - s.z) : new T.Vector3(0, 0, -1);
    var fd = dir.length();
    if (fd < 1e-6) dir.set(0, 0, -1); else dir.normalize();
    var eyeH = s.chair ? 1.205 : (s.flat ? 1.6 : 1.205);   // düz döşəmədə 1.6 m
    var shift = Math.min(0.12, fd * 0.25);
    var eyeSeat = new T.Vector3(s.x + dir.x * shift, s.y + eyeH, s.z + dir.z * shift);
    var base = s.base || 0;
    var lookY = S.stageInfo ? Math.max(base + 1.5, S.stageInfo.top + 0.2, S.stageInfo.top + 1.9 * 2 / 3) : base + 1.5;
    var look = focal ? new T.Vector3(focal.x, lookY, focal.z) : new T.Vector3(s.x + dir.x * 10, eyeSeat.y, s.z + dir.z * 10);

    var fovSeat = 50;                                              // göz görünüşünün FOV-u sabit 50° (əvvəl: 65° / səhnəyə görə 45–80°)
    var stops = [{ name: 'seat', eye: eyeSeat, look: look, fov: fovSeat }];

    var away = dir.clone().multiplyScalar(-1);
    var eyeRow = new T.Vector3(s.x + away.x * 1.8, s.y + 1.2, s.z + away.z * 1.8);
    var lookRow = look.clone().add(eyeRow.clone().add(new T.Vector3(0, -0.7, 0))).multiplyScalar(0.5);
    stops.push({ name: 'row', eye: eyeRow, look: lookRow, fov: Math.min(80, fovSeat + 10) });

    function halfFov(fovDeg){
      var vf = fovDeg * RAD, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
      return Math.min(vf, hf) / 2;
    }
    var sec = S.sections && S.sections[s.sec];
    if (sec){
      var d1 = (Math.max(sec.radius, 2) * 1.15) / Math.sin(halfFov(fovSeat));
      var el1 = 35 * RAD;
      stops.push({ name: 'section', fov: fovSeat, look: sec.center.clone(),
        eye: sec.center.clone().add(new T.Vector3(away.x * d1 * Math.cos(el1), d1 * Math.sin(el1), away.z * d1 * Math.cos(el1))) });
    }
    var c = S.lastBounds ? S.lastBounds.center : seatP;
    var vr = Math.max(S.venueRadius || 10, 4);
    var d2 = (vr * 1.15) / Math.sin(halfFov(fovSeat));
    var el2 = 40 * RAD;
    var hdir = new T.Vector3(s.x - c.x, 0, s.z - c.z);
    if (hdir.lengthSq() < 1e-6) hdir.copy(away); else hdir.normalize();
    stops.push({ name: 'venue', fov: fovSeat, look: c.clone(),
      eye: c.clone().add(new T.Vector3(hdir.x * d2 * Math.cos(el2), d2 * Math.sin(el2), hdir.z * d2 * Math.cos(el2))) });

    var out = [stops[0]];
    for (var k = 1; k < stops.length; k++){
      if (stops[k].eye.distanceTo(seatP) >= out[out.length - 1].eye.distanceTo(seatP) + 0.5) out.push(stops[k]);
    }
    return out;
  }

  var eyeChip = null, eyeTitle = null, eyeInfo = null, eyeBack = null;
  var STOP_TITLES = { seat: 'Oturacaqdan görünüş', row: 'Sizin sıra', section: 'Sektor', venue: 'Zal' };
  function updateEyeChip(){
    if (!eyeChip) return;
    if (!rig.eye || rig.flight){ eyeChip.style.display = 'none'; eyeInfo.style.display = 'none'; eyeBack.style.display = 'none'; return; }
    var e = rig.eye;
    var st = e.stops[Math.round(clamp(e.s, 0, e.stops.length - 1))];
    eyeChip.textContent = STOP_TITLES[st.name] || '';
    eyeChip.style.display = 'block';
    var seat = S.seatList && S.seatList[S.selectedIdx != null ? S.selectedIdx : e.idx];
    eyeInfo.textContent = (seat ? (seat.short || seat.label || '') : '') + ' · oturacağınızdan görünüş';
    eyeInfo.style.display = 'block';
    eyeBack.style.display = 'block';
  }

  // ---- Uçuş ----
  function stepFlight(now){
    var f = rig.flight;
    var t = clamp((now - f.t0) / f.dur, 0, 1);
    var e = smootherstep(t);
    var pt = f.curve.getPoint(e);
    camera.position.copy(pt);
    camera.quaternion.copy(f.qS).slerp(f.qE, Math.min(1, e + 0.15));
    var fe = smootherstep((t - 0.66) / 0.34);
    camera.fov = f.fov0 + (f.fov1 - f.fov0) * fe;
    camera.updateProjectionMatrix();
    if (t >= 1){ finishFlight(); }
    return true;
  }

  function finishFlight(){
    var f = rig.flight;
    rig.flight = null;
    camera.position.copy(f.P2);
    camera.quaternion.copy(f.qE);
    camera.fov = f.fov1; camera.updateProjectionMatrix();
    if (f.eye){
      var di = f.destIdx || 0;
      rig.eye = { stops: f.stops, s: di, sT: di, idx: f.idx, yaw: 0, pitch: 0, yawT: 0, pitchT: 0, dirty: true, tween: null,
        autoAt: di > 0 ? performance.now() + 900 : null, snapAt: null };
      rig.fov = camera.fov;
    } else {
      syncRigFromCamera(f.P2.distanceTo(f.look));
    }
    updateButtons();
  }

  function cancelFlight(){
    if (!rig.flight) return;
    var look = rig.flight.look;
    rig.flight = null;
    syncRigFromCamera(camera.position.distanceTo(look));
  }

  function flyToSeat(idx, opts){
    opts = opts || {};
    var s = S.seatList && S.seatList[idx];
    if (!s || !rig) return;
    rig.autoFit = false;
    var seat = new T.Vector3(s.x, s.y, s.z);
    var center = S.lastBounds ? S.lastBounds.center.clone() : seat.clone();
    var R = Math.max(1, S.venueRadius || 10);
    var focal = S.focal3 ? S.focal3.clone() : center.clone();

    var away = new T.Vector3(seat.x - focal.x, 0, seat.z - focal.z);
    if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
    away.normalize();

    var P2, look, fov1, stops = null, destIdx = 0;
    if (opts.eye){
      stops = seatPoseStops(idx);
      destIdx = 0;                                              // birbaşa oturacaq gözünə (ara dayanacaq yoxdur)
      P2 = stops[destIdx].eye.clone(); look = stops[destIdx].look.clone(); fov1 = stops[destIdx].fov;
    } else {
      // oturacağın TAM ÖNÜNƏ (oturacağın baxdığı istiqamətdə) uçur, bir az yuxarıdan (14°) baxır
      var th = (s.yaw || 0) + (S.seatFrontYaw || 0);
      var frontDir = new T.Vector3(Math.sin(th), 0, Math.cos(th));
      look = seat.clone().add(new T.Vector3(0, 0.55, 0));
      var tiltEl = 14 * RAD;                                         // az yuxarıdan: yüngül əyilmə
      P2 = look.clone().addScaledVector(frontDir, 2.5 * Math.cos(tiltEl)).add(new T.Vector3(0, 2.5 * Math.sin(tiltEl), 0));
      fov1 = FOV_FLIGHT_END;
    }

    if (rig.eye) { rig.eye = null; rig.fov = camera.fov; }
    if (rig.flight) rig.flight = null;

    var qE = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(P2, look, new T.Vector3(0, 1, 0)));
    var P0 = camera.position.clone();
    // birbaşa uçuş: havaya qalxan qövs yoxdur, orta nöqtə düz xətt üzərindədir
    var P1 = P0.clone().lerp(P2, 0.5);

    var near = P0.distanceTo(P2) < Math.max(8, R * 0.4) || !!opts.quick;
    var dur = near ? 700 : 2500;

    var fl = {
      t0: performance.now(), dur: dur, curve: new T.CatmullRomCurve3([P0, P1, P2]),
      qS: camera.quaternion.clone(), qE: qE, fov0: camera.fov, fov1: fov1,
      P2: P2, look: look, eye: !!opts.eye, stops: stops, destIdx: destIdx, idx: idx
    };
    if (reduced){
      rig.flight = fl; finishFlight(); S.requestRender(); return;
    }
    rig.flight = fl;
    S.requestRender();
    updateButtons();
  }

  // ---- Zala qayıdış / fokus ----
  function exitEyeKeepPose(){
    if (!rig.eye) return;
    rig.eye = null;
    var ov = rig.overview;
    var off = camera.position.clone().sub(ov.target);
    var dist = Math.max(off.length(), 1);
    rig.target.copy(ov.target);
    rig.dist = dist;
    rig.pol = Math.acos(clamp(off.y / dist, -1, 1));
    rig.az = Math.atan2(off.x, off.z);
    rig.azT = rig.az;
    rig.fov = camera.fov;
    rig.settled = false;
  }

  function focusOverview(){
    if (!rig || !S.lastBounds) return;
    rig.autoFit = true;
    if (rig.flight) cancelFlight();
    if (rig.eye) exitEyeKeepPose();
    setFocusSection(null);
    updateEyeChip();
    var ov = overviewFor(S.lastBounds);
    rig.overview = { dist: ov.dist, target: ov.c.clone(), pol: POL_DEFAULT };
    rig.minDist = minDistFor(ov.R);
    rig.maxDist = ov.dist * MAX_DIST_K;
    rig.anchor.copy(ov.c); rig.radius = ov.R;
    rig.targetT.copy(ov.c); rig.distT = ov.dist; rig.polT = POL_DEFAULT; rig.fovT = FOV;
    rig.settled = false;
    camera.far = Math.max(3000, ov.dist * 40);
    camera.updateProjectionMatrix();
    S.requestRender();
    updateButtons();
  }

  // Açılış animasiyası: yuxarıdan (2D xəritə kimi) enir
  function introFit(){
    if (!S.lastBounds) return;
    rig.autoFit = true;
    var ov = overviewFor(S.lastBounds);
    rig.overview = { dist: ov.dist, target: ov.c.clone(), pol: POL_DEFAULT };
    rig.minDist = minDistFor(ov.R);
    rig.maxDist = ov.dist * MAX_DIST_K;
    rig.anchor.copy(ov.c); rig.radius = ov.R;
    camera.far = Math.max(3000, ov.dist * 40);
    var az = defaultAzimuth();
    rig.az = rig.azT = az;
    rig.target.copy(ov.c); rig.targetT.copy(ov.c);
    rig.fov = rig.fovT = FOV;
    rig.distT = ov.dist; rig.polT = POL_DEFAULT;
    if (reduced){
      rig.dist = ov.dist; rig.pol = POL_DEFAULT;
    } else {
      rig.pol = POL_INTRO; rig.dist = ov.dist * 1.7;
    }
    rig.settled = false;
    camera.updateProjectionMatrix();
    S.requestRender();
  }

  // Səhnə yeni əlavə olunanda: azimutu səhnəyə görə yenilə və sığdır
  function stageAdded(){
    if (!rig) return;
    rig.azT = defaultAzimuth();
    focusOverview();
  }

  function focusSection(idx){
    var sec = S.sections && S.sections[idx];
    if (!sec || !rig) return;
    rig.autoFit = false;
    if (rig.flight) cancelFlight();
    if (rig.eye){ exitEyeKeepPose(); }
    setFocusSection(idx);
    // yalnız istifadəçi 3D-də sektoru seçəndə (klik): 2D-də də seçilsin. 3D-nin yenidən qurulması / fokusun bərpası 2D seçimə toxunmur
    if (typeof sectorFocusCb === 'function'){ try { sectorFocusCb({ id: sec.id, floor: sec.floor }); } catch (err){ console.error(err); } }
    var R = Math.max(sec.radius, 2);
    var vfov = FOV * RAD, aspect = camera.aspect || 1;
    var half = Math.min(vfov, 2 * Math.atan(Math.tan(vfov / 2) * aspect)) / 2;
    var dist = clamp((R * 1.12) / Math.sin(half), rig.minDist, rig.maxDist);
    // Sektor tam kadrın mərkəzinə gəlir, kamera sektorun önünə (1-ci sıranın tərəfinə) keçib ona düz baxır
    var c = sec.center.clone();
    // ön tərəf: 1-ci sıra (və ya A) hansı tərəfdədirsə kamera ora keçir; sıra nömrəsi yoxdursa səhnəyə baxan tərəf
    var fdir = sec.frontDir ? sec.frontDir.clone() : (sec.facing && sec.facing.lengthSq() > 1e-6 ? sec.facing.clone().normalize() : null);
    if (fdir){
      var target = Math.atan2(fdir.x, fdir.z);
      var delta = ((target - rig.az + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      rig.azT = rig.az + delta;       // ən qısa fırlanma yolu
    }
    rig.targetT.copy(c); rig.distT = dist; rig.polT = 50 * RAD; rig.fovT = FOV;
    rig.settled = false;
    S.requestRender();
    updateButtons();
  }

  // General Admission zonasına fokus: sektorda olduğu kimi — zona kadrın mərkəzinə gəlir və tam sığır
  function focusGa(ga){
    if (!ga || !rig) return;
    rig.autoFit = false;
    if (rig.flight) cancelFlight();
    if (rig.eye){ exitEyeKeepPose(); }
    setFocusSection(null);
    var R = Math.max(Math.hypot(ga.w, ga.d) / 2, 2);
    var vfov = FOV * RAD, aspect = camera.aspect || 1;
    var half = Math.min(vfov, 2 * Math.atan(Math.tan(vfov / 2) * aspect)) / 2;
    var dist = clamp((R * 1.12) / Math.sin(half), rig.minDist, rig.maxDist);
    rig.targetT.set(ga.cx, ga.y, ga.cz); rig.distT = dist; rig.polT = 50 * RAD; rig.fovT = FOV;
    rig.settled = false;
    S.requestRender();
    updateButtons();
  }

  // ---- Bölmə solğunlaşdırma (seçilməyən bölmələr 45% boza qarışır) ----
  var sectorFocusCb = null;                // redaktor: 3D-də sektor seçiləndə 2D-də də seçilsin
  function setFocusSection(idx){
    S.focusSec = idx == null ? null : idx;
    S.focusSecId = (idx == null || !S.sections[idx]) ? null : S.sections[idx].id + '|' + S.sections[idx].floor;
    applyFocus();
  }

  function applyFocus(){
    if (!T) return;
    if (!GREY) GREY = new T.Color(0x7a7f89);
    var f = S.focusSec == null ? null : S.focusSec;
    (S.treadMeshes || []).forEach(function(mesh){
      var col = mesh.geometry.attributes.color, base = mesh.userData.baseCol, bs = mesh.userData.ranges;
      if (!col || !base || !bs) return;
      for (var b = 0; b < bs.length; b++){
        var dim = f != null && bs[b].sec !== f;
        for (var v = bs[b].v0; v < bs[b].v1; v++){
          var i = v * 3;
          if (dim){
            col.array[i] = base[i] * (1 - DIM_MIX) + GREY.r * DIM_MIX;
            col.array[i + 1] = base[i + 1] * (1 - DIM_MIX) + GREY.g * DIM_MIX;
            col.array[i + 2] = base[i + 2] * (1 - DIM_MIX) + GREY.b * DIM_MIX;
          } else {
            col.array[i] = base[i]; col.array[i + 1] = base[i + 1]; col.array[i + 2] = base[i + 2];
          }
        }
      }
      col.needsUpdate = true;
    });
    var tmp = new T.Color();
    var previewStates = (S.preview && S.preview.states) ? S.preview.states() : null;
    var whiten = {};
    previewPinSids.forEach(function(sid){ whiten[sid] = true; });
    var whiteC = new T.Color(0xffffff);
    (S.seatMeshes || []).forEach(function(im){
      if (!im.userData.tint || !S.seatList) return;
      for (var i = 0; i < S.seatList.length; i++){
        var s = S.seatList[i];
        tmp.set(s.color || '#eb5757');
        if (im.userData.textured) tmp.lerp(new T.Color(0xffffff), 0.45);
        if (f != null && s.sec !== f) tmp.lerp(GREY, DIM_MIX);
        if ((pin && S.selectedIdx === i) || (s.sid && whiten[s.sid])) tmp.lerp(whiteC, 0.45);    // seçilmiş seat: orta dərəcədə ağarır
        if (previewStates && s.sid && previewStates[s.sid]){        // Preview: seçilmiş / booked / held statusları
          var ps = previewStates[s.sid];
          if (ps === 'booked') tmp.set('#6b7280'); else if (ps === 'held') tmp.set('#f59e0b');
        }
        im.setColorAt(i, tmp);
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
    S.requestRender();
  }

  // ---- Pin ----
  function buildPinObj(seat, instant){
    var g = new T.Group();
    var yellow = 0xffd23f;
    var ring = new T.Mesh(new T.RingGeometry(0.26, 0.4, 40),
      new T.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
    var white = 0xffffff;
    // mərkəzdəki xətt: nazik silindr (qalınlığı pinin miqyası ilə birlikdə dəyişir)
    var stem = new T.Mesh(new T.CylinderGeometry(0.015, 0.015, 1, 10).translate(0, 0.5, 0), new T.MeshBasicMaterial({ color: 0x9aa1ad }));   // boz xətt
    var fig = new T.Group();
    var head = new T.Mesh(new T.SphereGeometry(0.09, 16, 12), new T.MeshBasicMaterial({ color: yellow }));
    head.position.y = 0.34;
    var body = new T.Mesh(new T.CylinderGeometry(0.07, 0.11, 0.28, 14).translate(0, 0.14, 0), new T.MeshBasicMaterial({ color: yellow }));
    // xəttin ucunda fiqur yoxdur: yalnız xətt (head/body əlavə olunmur)
    var beamMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      uniforms: { uFade: { value: 0 }, uColor: { value: new T.Color(0x5fb0ff) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform float uFade; uniform vec3 uColor; void main(){ float a = 0.3 * pow(1.0 - vUv.y, 1.8) * uFade; gl_FragColor = vec4(uColor, a); }'
    });
    var beam = new T.Mesh(new T.CylinderGeometry(0.42, 0.22, 6, 32, 1, true).translate(0, 3, 0), beamMat);
    g.add(ring); g.add(stem); g.add(fig); g.add(beam);
    g.position.set(seat.x, seat.y, seat.z);
    S.dynamic.add(g);
    // hint: "5-16" formatında ağ qəpik + aşağıya kiçik ox; xəttin ucunda durur, xətt qalxdıqca görünür
    var lab = document.createElement('div');
    lab.style.cssText = 'position:absolute;left:0;top:0;display:none;pointer-events:none;z-index:6;background:#fff;color:#0f172a;' +
      'font:800 13px Segoe UI,Arial,sans-serif;padding:5px 11px;border-radius:999px;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,.45);';
    lab.textContent = seat.tag || seat.short || seat.label || '';
    var arrow = document.createElement('div');
    arrow.style.cssText = 'position:absolute;left:50%;bottom:-4px;width:9px;height:9px;background:#fff;transform:translateX(-50%) rotate(45deg);border-radius:1px;';
    lab.appendChild(arrow);
    S.container.appendChild(lab);
    return { group: g, ring: ring, stem: stem, fig: fig, beam: beam, beamMat: beamMat, labelEl: lab, land: 0, t0: instant ? performance.now() - 10000 : performance.now(), done: false };
  }

  /* ---- General Admission zonası seçiləndə: yer pinindəki eyni işıq effekti, lakin düzbucaqlının PERİMETRİ boyunca ----
     yerdə perimetr zolağı (açıq mavi), ondan yuxarı qalxan işıq "pərdəsi" (additive, yuxarı doğru solan), mərkəzdə boz xətt + hint */
  var gaPin = null, gaSelId = null;

  function roundedRectLoop(w, d, r, seg){
    var hw = w / 2, hd = d / 2;
    r = Math.min(r, hw, hd);
    var pts = [];
    var corners = [[hw - r, hd - r, 0], [-hw + r, hd - r, Math.PI / 2], [-hw + r, -hd + r, Math.PI], [hw - r, -hd + r, Math.PI * 1.5]];
    corners.forEach(function(c){
      for (var i = 0; i <= seg; i++){
        var a = c[2] + (Math.PI / 2) * i / seg;
        pts.push({ x: c[0] + Math.cos(a) * r, z: c[1] + Math.sin(a) * r });
      }
    });
    return pts;
  }

  function buildGaPin(ga, instant){
    var g = new T.Group();
    var seg = 8, band = 0.3;
    var A = roundedRectLoop(ga.w, ga.d, ga.rad, seg);
    var B = roundedRectLoop(ga.w + band * 2, ga.d + band * 2, ga.rad + band, seg);
    var n = A.length;
    // yerdəki perimetr zolağı (yer pinindəki "ring" kimi)
    var pos = [], idx = [];
    for (var i = 0; i < n; i++){ pos.push(A[i].x, 0, A[i].z, B[i].x, 0, B[i].z); }
    for (var j = 0; j < n; j++){
      var a0 = j * 2, a1 = ((j + 1) % n) * 2;
      idx.push(a0, a0 + 1, a1, a1, a0 + 1, a1 + 1);
    }
    var gb = new T.BufferGeometry();
    gb.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); gb.setIndex(idx);
    var ring = new T.Mesh(gb, new T.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false }));
    ring.position.y = 0.02;
    // işıq pərdəsi: perimetr boyunca şaquli divar (hündürlük 1, sonra miqyaslanır); yuxarı doğru solur
    var cp = [], cu = [], ci = [];
    for (var k = 0; k <= n; k++){
      var P = A[k % n];
      cp.push(P.x, 0, P.z, P.x, 1, P.z); cu.push(0, 0, 0, 1);
    }
    for (var q = 0; q < n; q++){ var b0 = q * 2; ci.push(b0, b0 + 1, b0 + 2, b0 + 2, b0 + 1, b0 + 3); }
    var cg = new T.BufferGeometry();
    cg.setAttribute('position', new T.Float32BufferAttribute(cp, 3)); cg.setAttribute('uv', new T.Float32BufferAttribute(cu, 2)); cg.setIndex(ci);
    var beamMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      uniforms: { uFade: { value: 0 }, uColor: { value: new T.Color(0x5fb0ff) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform float uFade; uniform vec3 uColor; void main(){ float a = 0.3 * pow(1.0 - vUv.y, 1.8) * uFade; gl_FragColor = vec4(uColor, a); }'
    });
    var beam = new T.Mesh(cg, beamMat);
    var stem = new T.Mesh(new T.CylinderGeometry(0.015, 0.015, 1, 10).translate(0, 0.5, 0), new T.MeshBasicMaterial({ color: 0x9aa1ad }));
    g.add(ring); g.add(beam); g.add(stem);
    g.position.set(ga.cx, ga.y, ga.cz);
    g.rotation.y = ga.rotY;
    S.dynamic.add(g);
    var lab = document.createElement('div');
    lab.style.cssText = 'position:absolute;left:0;top:0;display:none;pointer-events:none;z-index:6;background:#fff;color:#0f172a;' +
      'font:800 13px Segoe UI,Arial,sans-serif;padding:5px 11px;border-radius:999px;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,.45);';
    lab.textContent = ga.name + (ga.seats ? ' · ' + ga.seats : '');
    var arrow = document.createElement('div');
    arrow.style.cssText = 'position:absolute;left:50%;bottom:-4px;width:9px;height:9px;background:#fff;transform:translateX(-50%) rotate(45deg);border-radius:1px;';
    lab.appendChild(arrow);
    S.container.appendChild(lab);
    return { group: g, ring: ring, stem: stem, beam: beam, beamMat: beamMat, labelEl: lab, land: 0, isGa: true, t0: instant ? performance.now() - 10000 : performance.now(), done: false };
  }

  function stepGaPinObj(p, now){
    if (!p || !p.group.parent) return false;
    var t = (now - p.t0) / PIN_MS;
    var camDist = camera.position.distanceTo(p.group.position);
    var sc = clamp(camDist * 0.055, 0.28, 2.6);
    var H = 6 * sc;
    var land = t >= 1 ? 1 : pinLand(t);
    p.land = land;
    p.group.visible = !rig.eye;
    p.stem.scale.set(Math.max(0.35, sc), Math.max(0.001, H * 0.38 * land), Math.max(0.35, sc));
    p.ring.material.opacity = 0.5;
    var appear = smoothstep01(t);
    p.beam.scale.set(1, Math.max(0.001, H * land), 1);
    p.beamMat.uniforms.uFade.value = (0.6 + 0.4 * clamp((camDist - 16) / 24, 0, 1)) * appear;
    return t < 1;
  }

  function disposeGaPin(){ disposePinObj(gaPin); gaPin = null; }
  function selectGa(idx){
    var ga = S.gaList && S.gaList[idx];
    if (!ga) return;
    gaSelId = ga.id; S.gaSelId = gaSelId; if (S.updateCrowds) S.updateCrowds();
    disposeGaPin();
    gaPin = buildGaPin(ga, false);
    S.requestRender();
  }
  function clearGa(){
    if (gaSelId == null && !gaPin) return;
    gaSelId = null; S.gaSelId = null; if (S.updateCrowds) S.updateCrowds(); disposeGaPin(); S.requestRender();
  }
  function rebuildGaPin(){
    disposeGaPin();
    if (gaSelId == null || !S.gaList) return;
    for (var i = 0; i < S.gaList.length; i++){
      if (S.gaList[i].id === gaSelId){ gaPin = buildGaPin(S.gaList[i], true); return; }
    }
    gaSelId = null;
  }

  function buildPin(seat, instant){
    disposePin();
    pin = buildPinObj(seat, instant);
  }

  function disposePinObj(p){
    if (!p) return;
    if (p.group.parent) p.group.parent.remove(p.group);
    p.group.traverse(function(o){ if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    if (p.labelEl && p.labelEl.parentNode) p.labelEl.parentNode.removeChild(p.labelEl);
  }

  function disposePin(){ disposePinObj(pin); pin = null; }

  // Preview: səbətdəki (və təsdiq gözləyən) yerlərin hamısında pin effekti qalır
  var extraPins = [];          // [{ sid, obj }]
  var previewPinSids = [];
  var previewHintSids = [];
  function setPreviewPins(sids, hintSids){
    previewPinSids = (sids || []).slice();
    previewHintSids = (hintSids || []).slice();
    var keep = {};
    previewPinSids.forEach(function(sid){ keep[sid] = true; });
    extraPins = extraPins.filter(function(e){
      if (keep[e.sid] && e.obj.group.parent) return true;
      disposePinObj(e.obj); return false;
    });
    var have = {};
    extraPins.forEach(function(e){ have[e.sid] = true; });
    previewPinSids.forEach(function(sid){
      if (have[sid]) return;
      var idx = (S.seatList || []).findIndex(function(sd){ return sd.sid === sid; });
      if (idx < 0 || !S.dynamic) return;
      extraPins.push({ sid: sid, obj: buildPinObj(S.seatList[idx], false) });
    });
    extraPins.forEach(function(e){ e.obj.showHint = previewHintSids.indexOf(e.sid) !== -1; });
    applyFocus();
    S.requestRender();
  }
  function disposeAllPins(){
    disposeGaPin();
    disposePin();
    extraPins.forEach(function(e){ disposePinObj(e.obj); });
    extraPins = [];
  }
  function rebuildExtraPins(){
    var sids = previewPinSids.slice();
    extraPins.forEach(function(e){ disposePinObj(e.obj); });
    extraPins = [];
    sids.forEach(function(sid){
      var idx = (S.seatList || []).findIndex(function(sd){ return sd.sid === sid; });
      if (idx >= 0 && S.dynamic){ var po = buildPinObj(S.seatList[idx], true); po.showHint = previewHintSids.indexOf(sid) !== -1; extraPins.push({ sid: sid, obj: po }); }
    });
  }

  function pinLand(t){
    if (t >= 1) return 1;
    if (t < 0.72){ var n = t / 0.72; return 1 - (1 - n) * (1 - n); }
    var k = (t - 0.72) / 0.28;
    return 1 - 0.08 * Math.sin(k * Math.PI);
  }

  function stepPin(now){
    var anim = false;
    if (pin && stepPinObj(pin, now)) anim = true;
    if (gaPin && stepGaPinObj(gaPin, now)) anim = true;
    extraPins.forEach(function(e){ if (stepPinObj(e.obj, now)) anim = true; });
    return anim;
  }

  function stepPinObj(pin, now){
    if (!pin || !pin.group.parent) return false;
    var t = (now - pin.t0) / PIN_MS;
    var camDist = camera.position.distanceTo(pin.group.position);
    var sc = clamp(camDist * 0.055, 0.28, 2.6);       // məsafəyə görə miqyas: uzaqda böyük şüa, yaxınlaşdıqca kiçilir
    var H = 6 * sc;
    var land = t >= 1 ? 1 : pinLand(t);
    pin.land = land;
    var hidden = camDist < 2.5 || !!rig.eye;
    pin.group.visible = !hidden;
    pin.stem.scale.set(Math.max(0.35, sc), Math.max(0.001, H * 0.38 * land), Math.max(0.35, sc));      // mərkəzdəki xətt şüadan xeyli qısadır
    pin.fig.position.y = H * land;
    pin.fig.scale.setScalar(H * 0.8);
    pin.fig.visible = camDist < 90;
    pin.ring.scale.setScalar(clamp(sc, 0.7, 2.2));
    pin.ring.material.opacity = 0.5;
    // şüa animasiyası: yuxarı doğru böyüyür (sap ilə eyni enmə əyrisi) və yumşaq görünür
    var appear = smoothstep01(t);
    pin.beam.scale.set(sc, Math.max(0.001, land * sc), sc);
    pin.beamMat.uniforms.uFade.value = (0.6 + 0.4 * clamp((camDist - 16) / 24, 0, 1)) * appear;
    return t < 1;
  }

  // ---- Seçim ----
  function onSeatSelected(idx){
    if (idx != null) clearGa();
    if (idx == null){
      disposePin();
      setFocusSection(null);
    } else {
      var s = S.seatList[idx];
      buildPin(s);
      setFocusSection(s.sec != null && s.sec >= 0 ? s.sec : null);
      applyFocus();
    }
    updateButtons();
  }

  function pickTargets(){
    var out = [];
    (S.treadMeshes || []).forEach(function(m){ out.push(m); });
    (S.seatMeshes || []).forEach(function(m){ out.push(m); });
    (S.gaMeshes || []).forEach(function(m){ out.push(m); });
    return out;
  }

  function ndcFrom(e){
    var r = el.getBoundingClientRect();
    return new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  // Telefon: barmaq dəqiq deyil — birbaşa toxunulan yerdə oturacaq yoxdursa, ekranda ən yaxın oturacaq (≈22 px radius, ən öndəkilər arasından) seçilir
  function nearestSeatAt(e){
    var list = S.seatList; if (!list || !list.length) return null;
    var r = el.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top, RAD_PX = 22;
    camera.updateMatrixWorld(); var cp = camera.position, v = new T.Vector3(), cand = [], minD = 1e9, i;
    for (i = 0; i < list.length; i++){
      var s = list[i]; if (!s) continue;
      v.set(s.x, s.y, s.z); var dz = cp.distanceTo(v); v.project(camera);
      if (v.z > 1 || v.z < -1) continue;
      var dd = Math.hypot((v.x * 0.5 + 0.5) * r.width - cx, (-v.y * 0.5 + 0.5) * r.height - cy);
      if (dd > RAD_PX) continue;
      cand.push({ i: i, dd: dd, dz: dz }); if (dz < minD) minD = dz;
    }
    var best = null;
    cand.forEach(function(c){ if (c.dz <= minD * 1.25 + 1.5 && (!best || c.dd < best.dd)) best = c; });       // arxadakı sıraların oturacaqları seçilməsin
    return best ? best.i : null;
  }
  // seçilmiş oturacağa yenidən toxunuş → ona fokuslan (uçuş); başqasına → seç
  function pickSeat(idx){
    if (touchUi && navigator.vibrate){ try { navigator.vibrate(8); } catch (err){} }       // Android: qısa titrəyiş (seçim təsdiqi)
    if (S.selectedIdx === idx){ flyToSeat(idx); return; }
    S.selectSeat(idx);
  }

  // oturacaq seçimini ləğv et. Qeyd: selectSeat(null) sektor fokusunu da silir; toxunuşda seçim yoxdursa toxunmuruq ki, eyni sektora təkrar toxunuş fokusu itirmədən yaxınlaşdırsın
  function deselect(){ if (!touchUi || S.selectedIdx != null) S.selectSeat(null); }

  function handleTap(e){
    if (window.Venue3DMove && Venue3DMove.active){ raycaster.setFromCamera(ndcFrom(e), camera); Venue3DMove.tap(raycaster); return; }       // "Köçür" rejimi: klik elementi seçir, gizmo çıxır
    var targets = pickTargets();
    raycaster.setFromCamera(ndcFrom(e), camera);
    var hits = targets.length ? raycaster.intersectObjects(targets, false) : [];
    // kitabxana asseti (stage, stadium ...): seat/tribunadan daha yaxındırsa seçilir
    if (window.Venue3DAssets){
      var ah = Venue3DAssets.pick(raycaster);
      if (ah && (!hits.length || ah.distance < hits[0].distance)){ Venue3DAssets.select(ah.uid); S.selectSeat(null); return; }
      Venue3DAssets.select(null);
    }
    // General Admission zonası: ən yaxın hədəfdirsə seçilir (yer kimi), perimetr boyunca işıq effekti
    var gaHit = hits.length ? hits[0].object.userData.gaIdx : undefined;
    if (gaHit != null){
      S.selectSeat(null);
      if (!seatsPickable()) focusGa(S.gaList[gaHit]);          // uzaqdan klik: yer kimi — zonaya fokuslanır (seat klik həddi ilə eyni məsafə)
      selectGa(gaHit);
      return;
    }
    clearGa();
    var directSeat = hits.length && hits[0].object.isInstancedMesh && hits[0].instanceId != null;
    if (!directSeat && e.pointerType === 'touch' && seatsPickable()){
      var tapSeat = nearestSeatAt(e);
      if (tapSeat != null){ pickSeat(tapSeat); return; }
    }
    if (!directSeat && touchUi && e.pointerType === 'touch' && !seatsPickable()){          // uzaq məsafə: barmaq oturacaqlar arasına dəysə də ən yaxın oturacağın sektoru işləyir
      var farSeat = nearestSeatAt(e);
      var fs = farSeat != null ? S.seatList[farSeat] : null;
      if (fs && fs.sec != null && fs.sec >= 0){
        deselect();
        if (S.focusSec === fs.sec) dollyAt(0.5, e.clientX, e.clientY); else focusSection(fs.sec);
        return;
      }
    }
    if (!hits.length){
      // heç nə vurulmadı: görünməz SELECTOR zonası (sektor / masa sektoru) — uzaq məsafədə ora yaxınlaşır (GA-dakı kimi), yaxından təsir etmir
      var zh = (S.zoneMeshes && S.zoneMeshes.length) ? raycaster.intersectObjects(S.zoneMeshes, false) : [];
      if (zh.length && !seatsPickable()){
        var zn = null;                                                       // üst-üstə düşən zonalardan ən kiçiyi (ən dəqiq sektor) seçilir
        zh.forEach(function(hh){ var zz = S.zoneList[hh.object.userData.zoneIdx]; if (zz && (!zn || zz.w * zz.d < zn.w * zn.d)) zn = zz; });
        deselect();
        if (zn){
          if (zn.sec != null){ if (S.focusSec === zn.sec){ if (touchUi) dollyAt(0.5, e.clientX, e.clientY); else setFocusSection(null); } else focusSection(zn.sec); }
          else focusGa(zn);
        }
        return;
      }
      if (targets.length) S.selectSeat(null);
      return;
    }
    var h = hits[0];
    if (h.object.isInstancedMesh && h.instanceId != null){
      if (!seatsPickable()){
        // uzaq məsafə: seat-ə klik = onun sektoruna klik
        var sd = S.seatList[h.instanceId];
        deselect();
        if (sd && sd.sec != null && sd.sec >= 0){
          if (S.focusSec === sd.sec){ if (touchUi) dollyAt(0.5, e.clientX, e.clientY); else setFocusSection(null); } else focusSection(sd.sec);       // telefon: eyni sektora yenidən toxunuş fokusu söndürmür, toxunulan yerə yaxınlaşdırır
        }
        return;
      }
      pickSeat(h.instanceId);
      return;
    }
    // tribuna (pillə bloku)
    var bs = h.object.userData.ranges;
    var sec = null;
    if (bs){
      var vtx = h.faceIndex * 3;
      for (var ri = 0; ri < bs.length; ri++){ if (vtx >= bs[ri].v0 && vtx < bs[ri].v1){ sec = bs[ri].sec; break; } }
    }
    deselect();
    if (sec == null && touchUi){                                                     // telefon: pillə səthinə (oturacaqlar arasına) toxunuş — ən yaxın oturacağın sektoru götürülür
      var ns = nearestSeatAt(e);
      if (ns != null && S.seatList[ns] && S.seatList[ns].sec >= 0) sec = S.seatList[ns].sec;
    }
    if (sec == null) return;
    if (S.focusSec === sec){ if (touchUi) dollyAt(0.5, e.clientX, e.clientY); else setFocusSection(null); return; }
    focusSection(sec);
  }

  // ---- Zoom (kursora doğru) ----
  function pickPoint(clientX, clientY){
    var r = el.getBoundingClientRect();
    var ndc = new T.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects(pickTargets(), false);
    if (hits.length) return hits[0].point.clone();
    var plane = new T.Plane(new T.Vector3(0, 1, 0), -rig.anchor.y);
    var p = new T.Vector3();
    return raycaster.ray.intersectPlane(plane, p) ? p : rig.target.clone();
  }

  function dollyAt(factor, clientX, clientY, P0){
    rig.autoFit = false;
    var minD = clientX == null ? rig.minDist : Math.max(rig.minDist, 3);
    var newDist = clamp(rig.distT * factor, minD, rig.maxDist);
    var P = clientX == null ? rig.targetT.clone() : (P0 ? P0.clone() : pickPoint(clientX, clientY));       // pinch: nöqtə bir dəfə tapılır (hər hərəkətdə 51 min oturacağa raycast telefonu dondururdu)
    // toxunulan nöqtə baxışdan çox uzaqdadırsa (arxadakı / başqa obyekt vurulub) ona doğru zoom etmə: kamera həmin obyektə "ilişib" bloklanırdı
    if (P.distanceTo(rig.targetT) > Math.max(rig.distT * 1.6, 6)) P = rig.targetT.clone();
    var ratio = newDist / rig.distT;
    rig.targetT.copy(P).add(rig.targetT.clone().sub(P).multiplyScalar(ratio));
    rig.distT = newDist;
    clampPan();
    rig.settled = false;
    S.requestRender();
  }

  function clampPan(){
    var a = rig.anchor, r = rig.radius * 1.5;
    rig.targetT.x = clamp(rig.targetT.x, a.x - r, a.x + r);
    rig.targetT.z = clamp(rig.targetT.z, a.z - r, a.z + r);
    rig.targetT.y = clamp(rig.targetT.y, a.y - r * 0.5, a.y + r);
  }

  function panBy(dx, dy){
    rig.autoFit = false;
    var h = el.clientHeight || 1;
    var wpp = (2 * rig.dist * Math.tan((rig.fov * RAD) / 2)) / h;
    camera.updateMatrixWorld();
    var m = camera.matrixWorld.elements;
    var right = new T.Vector3(m[0], m[1], m[2]), up = new T.Vector3(m[4], m[5], m[6]);
    rig.targetT.addScaledVector(right, -dx * wpp).addScaledVector(up, dy * wpp);
    clampPan();
    rig.settled = false;
    S.requestRender();
  }

  function orbitBy(dx, dy){
    rig.autoFit = false;
    rig.azT -= dx * DRAG_ROT;
    rig.polT = clamp(rig.polT - dy * DRAG_ROT, POL_MIN, POL_MAX);
    rig.settled = false;
    S.requestRender();
  }

  // ---- Telefon: ətalət (barmaq buraxıldıqdan sonra yumşaq davam edən sürüşmə) ----
  var TOUCH_PAN_GAIN = 2.1, TOUCH_ORBIT_GAIN = 1.7;
  var inertia = null;
  function stopInertia(){ if (inertia){ cancelAnimationFrame(inertia.raf); inertia = null; } }
  // hərəkət zamanı müvəqqəti aşağı həllətmə (telefonda 3x ekran = çox piksel): jest bitəndən 0.25 san sonra tam keyfiyyət qayıdır
  var resLow = false, resTimer = 0, basePR = 0;
  function applyPR(v){
    var Rr = S && S.renderer; if (!Rr || !el) return;
    Rr.setPixelRatio(v); Rr.setSize(el.clientWidth, el.clientHeight, false);
    if (S.scene && camera) Rr.render(S.scene, camera);                                // ağ kadr olmasın
    S.requestRender();
  }
  function gestureRes(on){
    if (!touchUi || !S || !S.renderer) return;
    clearTimeout(resTimer);
    if (on){
      if (!resLow){ basePR = S.renderer.getPixelRatio(); if (basePR > 1.3){ resLow = true; applyPR(1.2); } }
    } else {
      resTimer = setTimeout(function(){ if (resLow){ resLow = false; applyPR(basePR); } }, 250);
    }
  }
  // toxunuş yeri: kiçik dairə (barmağın dəyib-dəymədiyini göstərir)
  function tapRipple(x, y){
    if (!S.container) return;
    var r = S.container.getBoundingClientRect(), d = document.createElement('div');
    d.style.cssText = 'position:absolute;left:' + (x - r.left - 20) + 'px;top:' + (y - r.top - 20) + 'px;width:40px;height:40px;border-radius:50%;pointer-events:none;z-index:6;border:2px solid rgba(255,255,255,.85);background:rgba(255,255,255,.18);transform:scale(.4);opacity:1;transition:transform .35s ease-out,opacity .35s ease-out;';
    S.container.appendChild(d);
    requestAnimationFrame(function(){ d.style.transform = 'scale(1.25)'; d.style.opacity = '0'; });
    setTimeout(function(){ if (d.parentNode) d.parentNode.removeChild(d); }, 420);
  }
  function startInertia(vx, vy, pan){
    stopInertia();
    var st = { vx: vx, vy: vy, pan: pan, raf: 0 }; inertia = st;
    (function loop(){
      if (inertia !== st) return;
      st.vx *= 0.93; st.vy *= 0.93;
      if (Math.hypot(st.vx, st.vy) < 0.25 || rig.eye || rig.flight){ inertia = null; gestureRes(false); return; }
      if (st.pan) panBy(st.vx, st.vy); else orbitBy(st.vx, st.vy);
      st.raf = requestAnimationFrame(loop);
    })();
  }

  // ---- Giriş hadisələri ----
  function setupInput(){
    el.tabIndex = 0;
    touchUi = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || document.body.classList.contains('v3-only');
    el.style.outline = 'none';
    el.style.touchAction = 'none';
    el.style.webkitUserSelect = 'none'; el.style.userSelect = 'none'; el.style.webkitTouchCallout = 'none';
    // iOS Safari: iki barmaq jesti səhifəni böyüdürdü (viewport-un maximum-scale-i nəzərə alınmır) — kameraya getməsi üçün söndürülür
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(function(g){ document.addEventListener(g, function(e){ e.preventDefault(); }, { passive: false }); });
    el.addEventListener('touchstart', function(e){ if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', function(e){ e.preventDefault(); }, { passive: false });
    // "ilişən" barmaq: pointerup itirilibsə (sistem jesti, ekran kənarı) köhnə barmaq siyahıda qalıb hər sürüşdürməni pinch sayırdı → təmizlənir
    function clearStale(e){ if (!e.touches || e.touches.length === 0){ pointers.clear(); pinch = null; tapInfo = null; } }
    document.addEventListener('touchend', clearStale, { passive: true });
    document.addEventListener('touchcancel', clearStale, { passive: true });
    window.addEventListener('blur', function(){ pointers.clear(); pinch = null; tapInfo = null; stopInertia(); });

    el.addEventListener('pointerdown', function(e){
      el.focus({ preventScroll: true });
      if (window.Venue3DAssets && Venue3DAssets.gizmoBusy()) return;      // gizmo sürüklənir — kamera hərəkət etməsin
      if (window.Venue3DMove && Venue3DMove.gizmoBusy()) return;
      if (rig.flight) cancelFlight();
      try { el.setPointerCapture(e.pointerId); } catch (err){}
      stopInertia();
      if (e.pointerType === 'touch') gestureRes(true);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, touch: e.pointerType === 'touch', vx: 0, vy: 0, t: performance.now(), pan: false });
      if (pointers.size === 1){
        tapInfo = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, button: e.button, touch: e.pointerType === 'touch' };
      } else {
        tapInfo = null;
        pinchInit();
      }
    });

    var pinch = null;
    function pinchInit(){
      var pts = Array.from(pointers.values());
      if (pts.length < 2) return;
      var pcx = (pts[0].x + pts[1].x) / 2, pcy = (pts[0].y + pts[1].y) / 2;
      pinch = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), a: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x),
        cx: pcx, cy: pcy, P: rig.eye ? null : pickPoint(pcx, pcy), tw: 0, rot: false };
      twoTap = { t: performance.now(), moved: false, d0: pinch.d, cx0: pcx, cy0: pcy };
    }

    el.addEventListener('pointermove', function(e){
      var p = pointers.get(e.pointerId);
      if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (tapInfo && Math.hypot(e.clientX - tapInfo.x, e.clientY - tapInfo.y) > (tapInfo.touch ? 14 : 6)) tapInfo.moved = true;       // barmaq titrəyir: toxunuş üçün tolerans böyükdür

      if (pointers.size >= 2){
        var pts = Array.from(pointers.values());
        var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        var a = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        var cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
        if (twoTap && (Math.abs(d - twoTap.d0) > 12 || Math.hypot(cx - twoTap.cx0, cy - twoTap.cy0) > 14)) twoTap.moved = true;
        if (pinch && rig.eye){                                                        // oturacaq gözündən baxış: iki barmağı yığmaq = zala qayıt (əvvəl pinch burada heç nə etmirdi, kamera "bloklanırdı")
          pinch.acc = (pinch.acc || 1) * (d / Math.max(pinch.d, 1));
          if (pinch.acc < 0.8){ pinch.acc = 1; focusOverview(); pointers.clear(); pinch = null; return; }
        }
        if (pinch && !rig.eye){
          var pf = clamp(pinch.d / Math.max(d, 1), 0.6, 1.7);                          // nisbi pinch: barmaqlar nə qədər açılırsa o qədər yaxınlaşır
          dollyAt(pf, cx, cy, pf > 1 ? rig.targetT : pinch.P);                          // uzaqlaşarkən pivot yoxdur: kamera baxış oxu boyunca düz geri çəkilir (başqa obyektə ilişmir)
          var da = a - pinch.a;
          if (Math.abs(da) < 0.5){                                                       // iki barmaq burulması: ≈10° həddi keçəndən sonra 1:1 fırlanır (pinch zamanı təsadüfi fırlanma olmasın)
            pinch.tw = (pinch.tw || 0) + da;
            if (!pinch.rot && Math.abs(pinch.tw) > 0.17) pinch.rot = true;
            if (pinch.rot) rig.azT += da;
          }
          panBy(cx - pinch.cx, cy - pinch.cy);
        }
        pinch = { d: d, a: a, cx: cx, cy: cy, P: pinch ? pinch.P : null, acc: pinch ? pinch.acc : 1, tw: pinch ? pinch.tw : 0, rot: pinch ? pinch.rot : false };
        return;
      }

      if (rig.eye){
        var eye = rig.eye;
        eye.yawT = clamp(eye.yawT + dx * EYE_DRAG, -EYE_YAW, EYE_YAW);
        eye.pitchT = clamp(eye.pitchT + dy * EYE_DRAG, -EYE_DOWN, EYE_UP);
        eye.dirty = true;
        S.requestRender();
        return;
      }
      var zoomedIn = rig.dist < rig.overview.dist * 0.6;
      var alt = e.shiftKey || (tapInfo && tapInfo.button !== 0 && tapInfo.button != null);
      var panMode = alt ? !zoomedIn : zoomedIn;
      // telefon: bir barmaqla sürüşdürmə sürətləndirilir (pan ×2.1, fırlatma ×1.7) və buraxanda ətalətlə davam edir
      var gain = p.touch ? (panMode ? TOUCH_PAN_GAIN : TOUCH_ORBIT_GAIN) : 1, now2 = performance.now(), dtm = Math.max(1, now2 - p.t);
      var gx = dx * gain, gy = dy * gain;
      p.vx = p.vx * 0.6 + (gx / dtm * 16) * 0.4; p.vy = p.vy * 0.6 + (gy / dtm * 16) * 0.4; p.t = now2; p.pan = panMode;
      if (panMode) panBy(gx, gy); else orbitBy(gx, gy);
    });

    function up(e){
      var wasTap = tapInfo && !tapInfo.moved && (performance.now() - tapInfo.t) <= (tapInfo.touch ? 700 : 500) && pointers.size === 1 && tapInfo.button === 0;
      var wasTwo = e.pointerType === 'touch' && pointers.size === 2 && twoTap && !twoTap.moved && performance.now() - twoTap.t < 320 && !rig.eye;
      var pu = pointers.get(e.pointerId);
      var inertiaStarted = false;
      if (pu && pu.touch && pointers.size === 1 && !wasTap && !rig.eye && !rig.flight && performance.now() - pu.t < 80 && Math.hypot(pu.vx, pu.vy) > 1.2){ startInertia(pu.vx, pu.vy, pu.pan); inertiaStarted = true; }
      pointers.delete(e.pointerId);
      try { el.releasePointerCapture(e.pointerId); } catch (err){}
      if (pointers.size < 2) pinch = null;
      if (wasTwo){                                                                   // iki barmaqla qısa toxunuş = bir addım uzaqlaş (xəritə proqramlarında standart jest)
        twoTap = null; if (rig.flight) cancelFlight();
        if (rig.distT >= rig.maxDist * 0.92) focusOverview(); else dollyAt(2);
      }
      if (pointers.size === 0){ twoTap = null; if (!inertiaStarted) gestureRes(false); }
      if (wasTap && e.pointerType === 'touch') tapRipple(e.clientX, e.clientY);
      if (wasTap){
        // telefonda cüt toxunuş: toxunulan yerə yaxınlaş (yaxında isə geri çəkil)
        var now = performance.now();
        // oturacaq seçmə məsafəsindədirsə cüt toxunuş zoom etmir: hər toxunuş adi seçimdir (seçilmişə yenidən toxunuş = fokus)
        if (e.pointerType === 'touch' && lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 32 && !rig.eye && !seatsPickable()){
          lastTap = null;
          if (rig.flight) cancelFlight();
          if (rig.distT <= Math.max(rig.minDist, 3) * 1.4) focusOverview();
          else dollyAt(0.42, e.clientX, e.clientY);
        } else {
          lastTap = { t: now, x: e.clientX, y: e.clientY };
          handleTap(e);
        }
      }
      if (pointers.size === 0) tapInfo = null;
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', function(e){ pointers.delete(e.pointerId); pinch = null; tapInfo = null; twoTap = null; if (pointers.size === 0) gestureRes(false); });
    el.addEventListener('contextmenu', function(e){ e.preventDefault(); });

    el.addEventListener('wheel', function(e){
      e.preventDefault();
      if (rig.flight) cancelFlight();
      if (rig.eye){
        if (e.deltaY > 0) focusOverview();   // geri çəkilmə: oturacaq → zal
        return;
      }
      var unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 100 : 1);
      var stp = clamp(e.deltaY * unit / 100, -2, 2);
      dollyAt(Math.exp(stp * 0.22), e.clientX, e.clientY);
    }, { passive: false });

    el.addEventListener('dblclick', function(e){
      if (S.selectedIdx != null) flyToSeat(S.selectedIdx);
    });

    el.addEventListener('keydown', function(e){
      if (rig.eye || rig.flight) return;
      var k = e.key, handled = true;
      if (e.shiftKey && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown')){
        var d = 32;
        panBy(k === 'ArrowLeft' ? d : (k === 'ArrowRight' ? -d : 0), k === 'ArrowUp' ? d : (k === 'ArrowDown' ? -d : 0));
      } else if (k === 'ArrowLeft'){ rig.azT -= 7 * RAD; }
      else if (k === 'ArrowRight'){ rig.azT += 7 * RAD; }
      else if (k === 'ArrowUp'){ rig.polT = clamp(rig.polT - 7 * RAD, POL_MIN, POL_MAX); }
      else if (k === 'ArrowDown'){ rig.polT = clamp(rig.polT + 7 * RAD, POL_MIN, POL_MAX); }
      else if (k === '+' || k === '='){ dollyAt(0.82); }
      else if (k === '-' || k === '_'){ dollyAt(1.22); }
      else handled = false;
      if (handled){ e.preventDefault(); rig.settled = false; S.requestRender(); }
    });
  }

  // ---- Etiketlər: yaxında sıra nömrələri (kameraya yaxın kənarda), uzaqda sektor adı (mərkəzdə) ----
  var labelLayer = null, hoverTip = null, labelEls = [], tableLabelEls = [], gaLabelEls = [], hoverIdx = null;

  function setupLabels(){
    var host = S.container;
    labelLayer = document.createElement('div');
    labelLayer.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;overflow:hidden;pointer-events:none;z-index:4;';
    host.appendChild(labelLayer);
    hoverTip = document.createElement('div');
    hoverTip.style.cssText = 'position:absolute;display:none;left:0;top:0;pointer-events:none;background:#fff;color:#111;' +
      'font:700 12px Segoe UI,Arial,sans-serif;padding:4px 9px;border-radius:999px;white-space:nowrap;' +
      'box-shadow:0 2px 8px rgba(0,0,0,.45);z-index:5;';
    host.appendChild(hoverTip);
  }

  function buildLabels(){
    if (!labelLayer) return;
    labelEls.forEach(function(g){ if (g.nameEl.parentNode) g.nameEl.parentNode.removeChild(g.nameEl); g.rowEls.forEach(function(re){ if (re.el.parentNode) re.el.parentNode.removeChild(re.el); }); });
    labelEls = [];
    tableLabelEls.forEach(function(t){ if (t.el.parentNode) t.el.parentNode.removeChild(t.el); });
    gaLabelEls.forEach(function(t){ if (t.el.parentNode) t.el.parentNode.removeChild(t.el); });
    gaLabelEls = (S.gaList || []).map(function(ga){
      var el = document.createElement('div');
      el.textContent = ga.name;
      el.style.cssText = 'position:absolute;left:0;top:0;display:none;background:#ffffff;color:#111;' +
        'font:600 12px Segoe UI,Arial,sans-serif;padding:3px 10px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 6px rgba(0,0,0,.35);';
      labelLayer.appendChild(el);
      return { el: el, ga: ga, pos: new T.Vector3(ga.cx, ga.y + 0.4, ga.cz), R: Math.max(ga.w, ga.d) / 2 };
    });
    tableLabelEls = (S.tableLabels || []).map(function(tl){
      var el = document.createElement('div');
      el.textContent = tl.text;
      el.style.cssText = 'position:absolute;left:0;top:0;display:none;background:#ffffff;color:#111;' +
        'font:700 11px Segoe UI,Arial,sans-serif;padding:2px 9px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 6px rgba(0,0,0,.35);';
      labelLayer.appendChild(el);
      return { el: el, pos: tl.pos };
    });
    (S.sections || []).forEach(function(sec){
      var nameEl = document.createElement('div');
      nameEl.textContent = sec.id;
      nameEl.style.cssText = 'position:absolute;left:0;top:0;display:none;background:#ffffff;color:#111;' +
        'font:600 12px Segoe UI,Arial,sans-serif;padding:3px 10px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 6px rgba(0,0,0,.35);';
      labelLayer.appendChild(nameEl);
      var rowEls = sec.rows.map(function(rw){
        var el = document.createElement('div');
        el.textContent = rw.text;
        el.style.cssText = 'position:absolute;left:0;top:0;display:none;min-width:18px;height:18px;box-sizing:border-box;padding:0 5px;' +
          'background:rgba(20,22,26,.85);color:#fff;font:700 11px Segoe UI,Arial,sans-serif;line-height:18px;text-align:center;border-radius:999px;';
        labelLayer.appendChild(el);
        return { el: el, rw: rw };
      });
      labelEls.push({ sec: sec, nameEl: nameEl, rowEls: rowEls });
    });
  }

  var _v = null;
  function screenPos(p){
    if (!_v) _v = new T.Vector3();
    _v.copy(p).project(camera);
    if (_v.z > 1 || _v.z < -1) return null;
    var w = S.container.clientWidth, h = S.container.clientHeight;
    return { x: (_v.x * 0.5 + 0.5) * w, y: (-_v.y * 0.5 + 0.5) * h };
  }

  // Pinin etiketi (hint) xəttin ucundadır və xətt qalxdıqca peyda olur
  function updatePinLabels(){
    var list = [];
    if (pin) list.push(pin);
    if (gaPin) list.push(gaPin);
    extraPins.forEach(function(e){ list.push(e.obj); });
    var w = S.container.clientWidth, h = S.container.clientHeight;
    var v = new T.Vector3();
    list.forEach(function(p){
      if (!p.labelEl) return;
      if (p.showHint === false){ p.labelEl.style.display = 'none'; return; }     // səbətə əlavə olunmuş yerdə hint göstərilmir (pin qalır)
      if (!p.group.parent || !p.group.visible || rig.eye){ p.labelEl.style.display = 'none'; return; }
      v.copy(p.group.position); v.y += p.stem.scale.y;
      v.project(camera);
      if (v.z > 1 || v.z < -1){ p.labelEl.style.display = 'none'; return; }
      var op = clamp((p.land - 0.55) / 0.4, 0, 1);                 // xətt hint-ə çatanda görünür
      var x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      p.labelEl.style.display = op > 0.01 ? 'block' : 'none';
      p.labelEl.style.opacity = op;
      p.labelEl.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%) translateY(' + (-7 - (1 - op) * 6) + 'px)';
    });
  }

  function updateLabels(){
    if (!labelLayer || !rig) return;
    updateDistPanel();
    updatePinLabels();
    var eye = !!rig.eye;
    labelEls.forEach(function(g){
      var sec = g.sec;
      var d = camera.position.distanceTo(sec.center);
      var R = Math.max(sec.radius, 2);
      var rowOp = eye ? 0 : 1 - clamp((d - R * 2.2) / (R * 1.0), 0, 1);   // yaxında görünür, uzaqlaşdıqca itir
      var nameOp = eye ? 0 : clamp((d - R * 2.6) / (R * 1.0), 0, 1);       // uzaqda mərkəzdə sektor adı
      // sektor adı
      var np = nameOp > 0.02 ? screenPos(sec.center.clone().setY(sec.center.y + 0.4)) : null;
      if (np){
        g.nameEl.style.display = 'block';
        g.nameEl.style.opacity = nameOp;
        g.nameEl.style.transform = 'translate(' + np.x + 'px,' + np.y + 'px) translate(-50%,-50%)';
      } else g.nameEl.style.display = 'none';
      // sıra nömrələri: kameraya daha yaxın kənarda
      var useLeft = camera.position.distanceToSquared(sec.leftMid) <= camera.position.distanceToSquared(sec.rightMid);
      g.rowEls.forEach(function(re){
        if (rowOp < 0.02){ re.el.style.display = 'none'; return; }
        var sp = screenPos(useLeft ? re.rw.L : re.rw.R);
        if (!sp){ re.el.style.display = 'none'; return; }
        re.el.style.display = 'block';
        re.el.style.opacity = rowOp;
        re.el.style.transform = 'translate(' + sp.x + 'px,' + sp.y + 'px) translate(-50%,-50%)';
      });
    });
    // General Admission adı: sektor adı kimi (uzaqdan görünür), seçiləndə hint onun yerinə keçir
    gaLabelEls.forEach(function(t){
      var d = camera.position.distanceTo(t.pos);
      var op = eye || (gaPin && gaSelId === t.ga.id) ? 0 : clamp((d - Math.max(t.R * 1.6, 4)) / Math.max(t.R, 3), 0, 1);
      var sp = op > 0.02 ? screenPos(t.pos) : null;
      if (!sp){ t.el.style.display = 'none'; return; }
      t.el.style.display = 'block';
      t.el.style.opacity = op;
      t.el.style.transform = 'translate(' + sp.x + 'px,' + sp.y + 'px) translate(-50%,-50%)';
    });
    // masa nömrələri: masanın mərkəzində (yaxında görünür, çox uzaqda itir)
    tableLabelEls.forEach(function(t){
      var d = camera.position.distanceTo(t.pos);
      var op = eye ? 0 : 1 - clamp((d - 70) / 70, 0, 1);
      var sp = op > 0.02 ? screenPos(t.pos) : null;
      if (!sp){ t.el.style.display = 'none'; return; }
      t.el.style.display = 'block';
      t.el.style.opacity = op;
      t.el.style.transform = 'translate(' + sp.x + 'px,' + sp.y + 'px) translate(-50%,-50%)';
    });
    // hover hint
    if (hoverTip){
      if (hoverIdx != null && S.seatList && S.seatList[hoverIdx] && !rig.flight){
        var s = S.seatList[hoverIdx];
        var hp = screenPos(new T.Vector3(s.x, s.y + 0.7, s.z));
        if (hp){
          hoverTip.textContent = s.short || s.label || '';
          hoverTip.style.display = 'block';
          hoverTip.style.transform = 'translate(' + hp.x + 'px,' + hp.y + 'px) translate(-50%,-100%)';
        } else hoverTip.style.display = 'none';
      } else hoverTip.style.display = 'none';
    }
  }

  // ---- Kameradan fokus nöqtəsinə məsafə göstəricisi + "seat klik həddi" ----
  // Məsafə həddən böyükdürsə seat-ə klik edilmir, yalnız sektor seçilir (kamera sektora fokuslanır).
  var distPanel = null, distVal = null, distMode = null, distInput = null;
  var SEAT_CLICK_KEY = 'venue3d.seatClickMaxM';
  var seatClickMax = 60;
  try { var sv = parseFloat(localStorage.getItem(SEAT_CLICK_KEY)); if (!isNaN(sv) && sv > 0) seatClickMax = sv; } catch (err){}

  function focalDistance(){
    var ref = S.focal3 || (S.lastBounds ? S.lastBounds.center : null);
    return ref ? camera.position.distanceTo(ref) : null;
  }
  function seatsPickable(){
    var d = focalDistance();
    if (d == null || d <= seatClickMax) return true;
    // telefon: səhnədən uzaq sektorda da yaxınlaşdıqda (kamera baxdığı nöqtəyə ≤ 40 m) oturacaq seçilsin — məsafə paneli telefonda gizlidir
    return document.body.classList.contains('v3-only') && rig && rig.dist <= 40;
  }

  function setupDistPanel(){
    distPanel = document.createElement('div'); distPanel.id = 'view3d-dist';
    distPanel.style.cssText = 'position:absolute;right:10px;top:10px;z-index:7;background:rgba(20,22,26,.86);color:#fff;' +
      'font:600 12px Segoe UI,Arial,sans-serif;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.16);min-width:190px;';
    distVal = document.createElement('div');
    distVal.style.cssText = 'font-size:13px;font-weight:700;margin-bottom:6px;';
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;color:#c7cad1;font-weight:500;';
    var lbl = document.createElement('span'); lbl.textContent = 'Seat klik həddi';
    distInput = document.createElement('input');
    distInput.type = 'number'; distInput.min = '1'; distInput.step = '1'; distInput.value = String(seatClickMax);
    distInput.style.cssText = 'width:58px;background:#1c1d20;color:#fff;border:1px solid #3a3b3e;border-radius:6px;padding:3px 5px;font-size:12px;';
    var unit = document.createElement('span'); unit.textContent = 'm';
    row.appendChild(lbl); row.appendChild(distInput); row.appendChild(unit);
    distMode = document.createElement('div');
    distMode.style.cssText = 'margin-top:6px;font-size:11px;font-weight:700;';
    distPanel.appendChild(distVal); distPanel.appendChild(row); distPanel.appendChild(distMode);
    S.container.appendChild(distPanel);
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick'].forEach(function(ev){ distPanel.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    distInput.addEventListener('input', function(){
      var v = parseFloat(distInput.value);
      if (isNaN(v) || v <= 0) return;
      seatClickMax = v;
      try { localStorage.setItem(SEAT_CLICK_KEY, String(v)); } catch (err){}
      updateDistPanel();
      if (!seatsPickable()){ hoverIdx = null; }
      S.requestRender();
    });
  }

  function updateDistPanel(){
    if (!distPanel) return;
    var d = focalDistance();
    if (d == null){ distVal.textContent = 'Fokusa məsafə: —'; distMode.textContent = ''; return; }
    var viaFocal = !!S.focal3;
    distVal.textContent = (viaFocal ? 'Fokusa məsafə: ' : 'Zalın mərkəzinə məsafə: ') + d.toFixed(1) + ' m';
    var ok = d <= seatClickMax;
    distMode.textContent = ok ? 'Klik: oturacaq seçilir' : 'Klik: yalnız sektor (uzaq məsafə)';
    distMode.style.color = ok ? '#7bd88f' : '#f4b73f';
  }

  function setupEyeChip(){
    var host = S.container;
    eyeChip = document.createElement('div');
    eyeChip.style.cssText = 'position:absolute;left:50%;top:14px;transform:translateX(-50%);display:none;pointer-events:none;z-index:6;' +
      'background:rgba(20,22,26,.82);color:#fff;font:700 12px Segoe UI,Arial,sans-serif;padding:6px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.18);';
    eyeInfo = document.createElement('div');
    eyeInfo.style.cssText = 'position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:none;pointer-events:none;z-index:6;' +
      'background:rgba(20,22,26,.82);color:#fff;font:600 12px Segoe UI,Arial,sans-serif;padding:7px 14px;border-radius:10px;white-space:nowrap;';
    eyeBack = document.createElement('button');
    eyeBack.type = 'button'; eyeBack.textContent = '← Zala qayıt';
    eyeBack.style.cssText = 'position:absolute;left:12px;bottom:14px;display:none;z-index:7;width:auto;margin:0;padding:7px 12px;font-size:12px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(42,43,46,.92);color:#fff;cursor:pointer;';
    eyeBack.addEventListener('click', function(){ focusOverview(); });
    host.appendChild(eyeChip); host.appendChild(eyeInfo); host.appendChild(eyeBack);
  }

  var hoverBusy = false;
  function setupHover(){
    el.addEventListener('pointermove', function(e){
      if (pointers.size > 0 || hoverBusy || rig.flight) return;
      if (!seatsPickable()){ if (hoverIdx != null){ hoverIdx = null; S.requestRender(); } return; }
      hoverBusy = true;
      setTimeout(function(){ hoverBusy = false; }, 40);
      if (!S.seatMeshes || !S.seatMeshes.length) return;
      raycaster.setFromCamera(ndcFrom(e), camera);
      var hits = raycaster.intersectObjects(S.seatMeshes, false), idx = null;
      for (var i = 0; i < hits.length; i++){ if (hits[i].instanceId != null){ idx = hits[i].instanceId; break; } }
      if (idx !== hoverIdx){ hoverIdx = idx; el.style.cursor = idx != null ? 'pointer' : ''; S.requestRender(); }
    });
    el.addEventListener('pointerleave', function(){
      if (hoverIdx != null){ hoverIdx = null; S.requestRender(); }
    });
    el.addEventListener('pointerdown', function(){
      if (hoverIdx != null){ hoverIdx = null; S.requestRender(); }
    });
  }

  // ---- Telefon: ekranda + / − / ⌂ düymələri və ilk dəfə qısa göstəriş ----
  function setupTouchUi(){
    var touch = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || document.body.classList.contains('v3-only');
    if (!touch || !S.container) return;
    var box = document.createElement('div'); box.id = 'view3d-zoom';
    box.style.cssText = 'position:absolute;right:12px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:8px;z-index:8;';
    function mk(txt, label, fn){
      var b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.setAttribute('aria-label', label);
      b.style.cssText = 'width:46px;height:46px;margin:0;padding:0;font:600 22px/1 -apple-system,Segoe UI,Arial,sans-serif;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(30,32,38,.88);color:#fff;touch-action:manipulation;-webkit-tap-highlight-color:transparent;';
      b.addEventListener('click', function(e){ e.stopPropagation(); if (rig.flight) cancelFlight(); fn(); });
      box.appendChild(b);
    }
    mk('+', 'Yaxınlaş', function(){ if (rig.eye) return; dollyAt(0.6); });
    mk('−', 'Uzaqlaş', function(){ if (rig.eye){ focusOverview(); return; } dollyAt(1 / 0.6); });
    mk('⌂', 'Zala qayıt', function(){ focusOverview(); });
    ['pointerdown', 'pointerup', 'wheel', 'touchstart', 'touchmove', 'dblclick'].forEach(function(ev){ box.addEventListener(ev, function(e){ e.stopPropagation(); }, { passive: true }); });
    S.container.appendChild(box);
    // xəritə faylındakı saxlanmış işıqlar: ikon düyməsi → siyahıdan seçim (yalnız fayl işıq saxlayıbsa görünür)
    var bar = document.getElementById('view3d-bar');
    if (bar && document.body.classList.contains('v3-only')){
      var lb = document.createElement('button'); lb.type = 'button'; lb.setAttribute('data-k', 'lights'); lb.setAttribute('aria-label', 'İşıqlar'); lb.style.display = 'none';
      var lp = document.createElement('div');
      lp.style.cssText = 'position:absolute;left:70px;top:50%;transform:translateY(-50%);display:none;flex-direction:column;gap:6px;max-height:60%;overflow:auto;min-width:150px;max-width:70%;padding:8px;z-index:10;border-radius:14px;background:rgba(24,26,32,.96);border:1px solid rgba(255,255,255,.18);-webkit-overflow-scrolling:touch;';
      ['pointerdown', 'pointerup', 'wheel', 'touchstart', 'touchmove', 'dblclick'].forEach(function(ev){ lp.addEventListener(ev, function(e){ e.stopPropagation(); }, { passive: true }); });
      S.container.appendChild(lp);
      function renderLights(){
        var F = window.Venue3DFx; if (!F || !F.mapPresetNames) return;
        var names = F.mapPresetNames(), cur = F.mapPresetActive();
        lb.style.display = names.length ? 'block' : 'none';
        lp.innerHTML = '';
        names.forEach(function(n){
          var it = document.createElement('button'); it.type = 'button'; it.textContent = n;
          var on = n === cur;
          it.style.cssText = 'display:block;width:100%;margin:0;min-height:42px;padding:8px 14px;text-align:left;font:600 14px/1.2 -apple-system,Segoe UI,Arial,sans-serif;border-radius:10px;border:1px solid ' + (on ? '#6366f1' : 'rgba(255,255,255,.14)') + ';background:' + (on ? 'rgba(79,70,229,.45)' : 'rgba(255,255,255,.06)') + ';color:#fff;touch-action:manipulation;';
          it.addEventListener('click', function(e){ e.stopPropagation(); F.applyMapPreset(n); renderLights(); lp.style.display = 'none'; });
          lp.appendChild(it);
        });
      }
      lb.addEventListener('click', function(e){ e.stopPropagation(); renderLights(); lp.style.display = lp.style.display === 'flex' ? 'none' : 'flex'; });
      bar.appendChild(lb);
      document.addEventListener('v3-lights', renderLights);
      el.addEventListener('pointerdown', function(){ lp.style.display = 'none'; });         // kətanda toxunanda siyahı bağlanır
      renderLights();
    }
    var seen = false; try { seen = localStorage.getItem('v3hintSeen') === '1'; } catch (err){}
    if (!seen){
      var tip = document.createElement('div');
      tip.style.cssText = 'position:absolute;left:50%;top:16px;transform:translateX(-50%);max-width:88%;z-index:9;pointer-events:none;text-align:center;background:rgba(20,22,26,.9);color:#fff;font:600 13px/1.45 -apple-system,Segoe UI,Arial,sans-serif;padding:10px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.18);transition:opacity .5s;';
      tip.innerHTML = '☝ 1 barmaq – fırlat / sürüşdür<br>✌ 2 barmaq – yaxınlaş, uzaqlaş<br>2× toxun – həmin yerə yaxınlaş';
      S.container.appendChild(tip);
      setTimeout(function(){ tip.style.opacity = '0'; setTimeout(function(){ if (tip.parentNode) tip.parentNode.removeChild(tip); }, 600); }, 5500);
      try { localStorage.setItem('v3hintSeen', '1'); } catch (err){}
    }
  }

  // ---- Düymələr ----
  function setupButtons(){
    var bar = document.getElementById('view3d-bar');
    if (!bar) return;
    function mk(key, text, title, fn){
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = text; b.title = title; b.setAttribute('data-k', key);
      b.addEventListener('click', fn);
      bar.appendChild(b);
      barBtns[key] = b;
    }
    mk('fly', '✈ Oturacağa uç', 'Seçilmiş oturacağa kinematik uçuş (və ya oturacağa cüt klik)', function(){ if (S.selectedIdx != null) flyToSeat(S.selectedIdx); });
    mk('eye', '👁 Göz görünüşü', 'Seçilmiş oturacağın gözündən baxış (sürüşdürüb ətrafa baxın)', function(){ if (S.selectedIdx != null) flyToSeat(S.selectedIdx, { eye: true }); });
    mk('grid', '▦ Grid', '3D-də grid xətlərini gizlət / göstər', function(){
      var on = !Venue3D.isGridVisible(); Venue3D.setGridVisible(on); syncGridBtn();
    });
    function syncGridBtn(){ var b = barBtns.grid; if (!b) return; var on = Venue3D.isGridVisible(); b.style.opacity = on ? '1' : '0.55'; b.textContent = on ? '▦ Grid' : '▢ Grid yoxdur'; }
    syncGridBtn();
    mk('light', '💡 İşıq', 'İşıqlandırma ayarları (ambient, əsas işıq, doldurucu işıq)', function(){ toggleLightPanel(); });
    mk('mat', '🎨 Material', 'Yer səthi materialı və divar teksturası (akustik panel, perforasiya, beton, taxta)', function(){ if (window.Venue3DMat) Venue3DMat.togglePanel(); });
    updateButtons();
  }

  // ---- İşıqlandırma paneli: real vaxtda, yadda saxla / sıfırla ----
  var lightPanel = null;
  var LIGHT_ROWS = [
    { key: 'hemi', title: 'Ambient (HemisphereLight)', fields: [
      { p: 'sky', label: 'Göy rəngi', type: 'color' }, { p: 'ground', label: 'Yer rəngi', type: 'color' },
      { p: 'intensity', label: 'Güc', type: 'range', min: 0, max: 2, step: 0.01 } ] },
    { key: 'sun', title: 'Əsas işıq (Directional)', fields: [
      { p: 'color', label: 'Rəng', type: 'color' }, { p: 'intensity', label: 'Güc', type: 'range', min: 0, max: 2, step: 0.01 },
      { p: 'az', label: 'Azimut (°)', type: 'range', min: -180, max: 180, step: 1 }, { p: 'el', label: 'Yüksəklik (°)', type: 'range', min: 0, max: 90, step: 1 } ] },
    { key: 'fill', title: 'Doldurucu işıq (Fill)', fields: [
      { p: 'color', label: 'Rəng', type: 'color' }, { p: 'intensity', label: 'Güc', type: 'range', min: 0, max: 2, step: 0.01 },
      { p: 'az', label: 'Azimut (°)', type: 'range', min: -180, max: 180, step: 1 }, { p: 'el', label: 'Yüksəklik (°)', type: 'range', min: 0, max: 90, step: 1 } ] }
  ];

  function buildLightPanel(){
    lightPanel = document.createElement('div');
    lightPanel.style.cssText = 'position:absolute;left:10px;top:48px;z-index:9;width:280px;max-height:calc(100% - 70px);overflow-y:auto;display:none;' +
      'background:rgba(20,22,26,.94);color:#e6e6e6;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);';
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick', 'keydown'].forEach(function(ev){ lightPanel.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    var head = document.createElement('div');
    head.style.cssText = 'font-weight:800;font-size:13px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;';
    head.innerHTML = '<span>💡 İşıqlandırma</span>';
    var x = document.createElement('button');
    x.type = 'button'; x.textContent = '✕';
    x.style.cssText = 'width:auto;margin:0;padding:2px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#fff;cursor:pointer;font-size:12px;';
    x.addEventListener('click', function(){ lightPanel.style.display = 'none'; });
    head.appendChild(x);
    lightPanel.appendChild(head);
    if (window.Venue3DFx) Venue3DFx.buildUI(lightPanel, head);                  // hazır işıqlar, kölgə, spot şüaları, duman, köhnəyə qayıt
    var inputs = [];
    LIGHT_ROWS.forEach(function(row){
      var box = document.createElement('div');
      box.style.cssText = 'border:1px solid rgba(255,255,255,.12);border-radius:9px;padding:8px 9px;margin-bottom:9px;background:rgba(255,255,255,.03);';
      var t = document.createElement('div'); t.textContent = row.title; t.style.cssText = 'font-weight:700;margin-bottom:6px;color:#93c5fd;';
      box.appendChild(t);
      row.fields.forEach(function(f){
        var line = document.createElement('label');
        line.style.cssText = 'display:flex;align-items:center;gap:8px;margin:5px 0;';
        var lab = document.createElement('span'); lab.textContent = f.label; lab.style.cssText = 'flex:0 0 86px;color:#c7cad1;';
        var inp = document.createElement('input');
        inp.type = f.type;
        if (f.type === 'range'){ inp.min = f.min; inp.max = f.max; inp.step = f.step; inp.style.cssText = 'flex:1;min-width:0;'; }
        else { inp.style.cssText = 'width:44px;height:24px;padding:0;border:none;background:none;'; }
        var val = document.createElement('span'); val.style.cssText = 'flex:0 0 38px;text-align:right;color:#fff;font-variant-numeric:tabular-nums;';
        line.appendChild(lab); line.appendChild(inp); if (f.type === 'range') line.appendChild(val);
        box.appendChild(line);
        inp.addEventListener('input', function(){
          var value = f.type === 'range' ? parseFloat(inp.value) : inp.value;
          var patch = {}; patch[row.key] = {}; patch[row.key][f.p] = value;
          Venue3D.setLighting(patch);
          val.textContent = f.type === 'range' ? (f.step < 1 ? value.toFixed(2) : String(Math.round(value))) : '';
          setLightStatus('Dəyişdi — yadda saxlanmayıb');
        });
        inputs.push({ row: row.key, f: f, inp: inp, val: val });
      });
      lightPanel.appendChild(box);
    });
    var status = document.createElement('div');
    status.style.cssText = 'font-size:11px;color:#f4b73f;min-height:14px;margin-bottom:8px;';
    var acts = document.createElement('div'); acts.style.cssText = 'display:flex;gap:8px;';
    function btn(text, bg, fn){
      var b = document.createElement('button'); b.type = 'button'; b.textContent = text;
      b.style.cssText = 'flex:1;width:auto;margin:0;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:' + bg + ';color:#fff;font-weight:700;cursor:pointer;font-size:12px;';
      b.addEventListener('click', fn); acts.appendChild(b); return b;
    }
    function sync(){
      if (window.Venue3DFx) Venue3DFx.refreshUI();
      var L = Venue3D.getLighting();
      inputs.forEach(function(it){
        var value = L[it.row][it.f.p];
        it.inp.value = value;
        if (it.f.type === 'range') it.val.textContent = it.f.step < 1 ? Number(value).toFixed(2) : String(Math.round(value));
      });
    }
    function setLightStatus(t){ status.textContent = t; }
    btn('💾 Yadda saxla', '#2f9e57', function(){
      if (window.Venue3DFx && Venue3DFx.askAndSave){ Venue3DFx.askAndSave(setLightStatus); return; }          // ad verib saxla (işıq + effekt parametrləri)
      setLightStatus(Venue3D.saveLighting() ? 'Yadda saxlanıldı (bu brauzerdə)' : 'Saxlamaq mümkün olmadı');
    });
    btn('↺ Sıfırla', '#3a3b3e', function(){ Venue3D.resetLighting(); sync(); setLightStatus('Standart işıqlandırma bərpa olundu (saxlanmış silindi)'); });
    lightPanel.appendChild(status); lightPanel.appendChild(acts);
    lightPanel._sync = sync;
    lightPanel._status = setLightStatus;
    S.container.appendChild(lightPanel);
  }

  /* ---- Kamera yerləri (set camera): cari perspektivi yadda saxla, siyahıdan seçib ora uç ---- */
  var cams = [];                     // { id, name, pos:[x,y,z], quat:[x,y,z,w], fov, dist }
  var camPanel = null, camSeq = 0;
  function capturePose(){
    var dist = (rig.eye || rig.flight) ? 10 : (rig.dist || 10);
    return { pos: [camera.position.x, camera.position.y, camera.position.z], quat: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w], fov: camera.fov, dist: dist };
  }
  function goPose(p){
    if (!rig || !p) return;
    rig.autoFit = false;
    if (rig.eye){ rig.eye = null; rig.fov = camera.fov; updateEyeChip(); }
    var P2 = new T.Vector3(p.pos[0], p.pos[1], p.pos[2]);
    var qE = new T.Quaternion(p.quat[0], p.quat[1], p.quat[2], p.quat[3]).normalize();
    var fwd = new T.Vector3(0, 0, -1).applyQuaternion(qE);
    var look = P2.clone().addScaledVector(fwd, p.dist || 10);
    var P0 = camera.position.clone();
    var fl = {
      t0: performance.now(), dur: P0.distanceTo(P2) < Math.max(8, (S.venueRadius || 10) * 0.4) ? 800 : 1500,
      curve: new T.CatmullRomCurve3([P0, P0.clone().lerp(P2, 0.5), P2]),
      qS: camera.quaternion.clone(), qE: qE, fov0: camera.fov, fov1: p.fov || FOV,
      P2: P2, look: look, eye: false, stops: null, destIdx: 0, idx: null
    };
    if (P0.distanceTo(P2) < 1e-4 && camera.quaternion.angleTo(qE) < 1e-4 && Math.abs(camera.fov - fl.fov1) < 1e-3){ return; }
    rig.flight = fl;
    if (reduced){ finishFlight(); }
    S.requestRender();
    updateButtons();
  }
  function renderCamList(){
    if (!camPanel) return;
    var box = camPanel._list; box.innerHTML = '';
    if (!cams.length){
      var e = document.createElement('div'); e.textContent = 'Hələ kamera yoxdur. Görünüşü istədiyiniz kimi qurub «Saxla» basın.';
      e.style.cssText = 'color:#9aa0aa;padding:6px 2px;'; box.appendChild(e); return;
    }
    cams.forEach(function(c, i){
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:5px 0;padding:6px 8px;border:1px solid rgba(255,255,255,.12);border-radius:8px;background:rgba(255,255,255,.04);';
      var num = document.createElement('span'); num.textContent = String(i + 1);
      num.style.cssText = 'flex:0 0 20px;height:20px;border-radius:50%;background:#2f6fd6;color:#fff;font-weight:800;font-size:11px;display:flex;align-items:center;justify-content:center;';
      var nm = document.createElement('span'); nm.textContent = c.name; nm.title = 'Klik: bu kameraya qayıt · cüt klik: adı dəyiş';
      nm.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;font-weight:600;';
      nm.addEventListener('click', function(){ goPose(c); });
      nm.addEventListener('dblclick', function(ev){
        ev.stopPropagation();
        var inp = document.createElement('input'); inp.type = 'text'; inp.value = c.name;
        inp.style.cssText = 'flex:1;min-width:0;margin:0;padding:2px 6px;font-size:12px;';
        row.replaceChild(inp, nm); inp.focus(); inp.select();
        var done = false;
        var fin = function(save){ if (done) return; done = true; if (save && inp.value.trim()) c.name = inp.value.trim(); renderCamList(); fireCamChange(); };
        inp.addEventListener('keydown', function(k){ k.stopPropagation(); if (k.key === 'Enter') fin(true); else if (k.key === 'Escape') fin(false); });
        inp.addEventListener('blur', function(){ fin(true); });
      });
      function ib(txt, title, fn){
        var b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = title;
        b.style.cssText = 'width:auto;margin:0;padding:2px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#fff;cursor:pointer;font-size:12px;';
        b.addEventListener('click', function(ev){ ev.stopPropagation(); fn(); }); return b;
      }
      row.appendChild(num); row.appendChild(nm);
      row.appendChild(ib('↻', 'Bu kameranı cari görünüşlə əvəz et', function(){ var p = capturePose(); c.pos = p.pos; c.quat = p.quat; c.fov = p.fov; c.dist = p.dist; fireCamChange(); flash(row); }));
      row.appendChild(ib('🗑', 'Sil', function(){ cams = cams.filter(function(x){ return x !== c; }); renderCamList(); fireCamChange(); }));
      box.appendChild(row);
    });
  }
  function flash(el){ var o = el.style.background; el.style.background = 'rgba(47,111,214,.35)'; setTimeout(function(){ el.style.background = o; }, 350); }
  var camChangeCb = null;
  function fireCamChange(){ if (camChangeCb) try { camChangeCb(); } catch (err){} }
  function buildCamPanel(){
    camPanel = document.createElement('div');
    camPanel.style.cssText = 'position:absolute;left:10px;top:48px;z-index:9;width:280px;max-height:calc(100% - 70px);overflow-y:auto;display:none;' +
      'background:rgba(20,22,26,.94);color:#e6e6e6;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);';
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick', 'keydown'].forEach(function(ev){ camPanel.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    var head = document.createElement('div');
    head.style.cssText = 'font-weight:800;font-size:13px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;';
    head.innerHTML = '<span>📷 Kameralar</span>';
    var x = document.createElement('button'); x.type = 'button'; x.textContent = '✕';
    x.style.cssText = 'width:auto;margin:0;padding:2px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#fff;cursor:pointer;font-size:12px;';
    x.addEventListener('click', function(){ camPanel.style.display = 'none'; });
    head.appendChild(x); camPanel.appendChild(head);
    var add = document.createElement('div'); add.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
    var nameInp = document.createElement('input'); nameInp.type = 'text'; nameInp.placeholder = 'Ad (ixtiyari)'; nameInp.style.cssText = 'flex:1;min-width:0;margin:0;padding:6px 8px;font-size:12px;';
    var save = document.createElement('button'); save.type = 'button'; save.textContent = '＋ Saxla'; save.title = 'Cari kamera görünüşünü yadda saxla';
    save.style.cssText = 'width:auto;margin:0;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#2f9e57;color:#fff;font-weight:700;cursor:pointer;font-size:12px;';
    var doSave = function(){
      var p = capturePose(); camSeq++;
      var used = {}; cams.forEach(function(c){ used[c.name] = 1; });
      var nm = nameInp.value.trim(), k = cams.length + 1;
      if (!nm){ do { nm = 'Kamera ' + k; k++; } while (used[nm]); }
      cams.push({ id: camSeq, name: nm, pos: p.pos, quat: p.quat, fov: p.fov, dist: p.dist });
      nameInp.value = ''; renderCamList(); fireCamChange();
      camPanel._list.lastChild && flash(camPanel._list.lastChild);
    };
    save.addEventListener('click', doSave);
    nameInp.addEventListener('keydown', function(e){ e.stopPropagation(); if (e.key === 'Enter') doSave(); });
    add.appendChild(nameInp); add.appendChild(save); camPanel.appendChild(add);
    var list = document.createElement('div'); camPanel._list = list; camPanel.appendChild(list);
    var hint = document.createElement('div'); hint.style.cssText = 'font-size:11px;color:#9aa0aa;margin-top:8px;';
    hint.textContent = 'Klik: kameraya qayıt · cüt klik: adı dəyiş · ↻ cari görünüşlə əvəz et. Kameralar xəritə faylı ilə birlikdə saxlanır.';
    camPanel.appendChild(hint);
    S.container.appendChild(camPanel);
    renderCamList();
  }
  function toggleCamPanel(){
    if (lightPanel) lightPanel.style.display = 'none';
    if (!camPanel) buildCamPanel();
    camPanel.style.display = camPanel.style.display === 'none' ? 'block' : 'none';
    if (camPanel.style.display === 'block') renderCamList();
  }

  function toggleLightPanel(){
    if (camPanel) camPanel.style.display = 'none';
    if (!lightPanel) buildLightPanel();
    var show = lightPanel.style.display === 'none';
    lightPanel.style.display = show ? 'block' : 'none';
    if (show){ lightPanel._sync(); lightPanel._status(Venue3D.hasSavedLighting() ? 'Yadda saxlanmış ayarlar tətbiq olunur' : 'Standart işıqlandırma'); }
  }

  function updateButtons(){
    var has = S && S.selectedIdx != null;
    ['fly', 'eye'].forEach(function(k){
      if (!barBtns[k]) return;
      barBtns[k].disabled = !has;
      barBtns[k].style.opacity = has ? '1' : '0.45';
      barBtns[k].style.cursor = has ? 'pointer' : 'not-allowed';
    });
  }

  // ---- Başlanğıc ----
  function init(){
    S = Venue3D._state; T = THREE;
    camera = S.camera; el = S.renderer.domElement;
    raycaster = new T.Raycaster();
    reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    rig = makeRig();
    S.rig = rig;
    applyRig();
    setupInput();
    setupLabels();
    setupDistPanel();
    setupEyeChip();
    setupHover();
    setupButtons();
    setupTouchUi();
  }

  // venue3d.js update() sonunda çağırır
  function onUpdate(opts){
    if (!rig) return;
    if (S.focusSecId != null){
      var idx = -1;
      (S.sections || []).forEach(function(s, i){ if (s.id + '|' + s.floor === S.focusSecId) idx = i; });
      S.focusSec = idx >= 0 ? idx : null;
      if (idx < 0) S.focusSecId = null;
    }
    applyFocus();
    rebuildExtraPins();
    rebuildGaPin();
    buildLabels();
    updateButtons();
    if (opts && opts.first) introFit();
    else if (opts && opts.stageAdded) stageAdded();
    else {
      // sığdırma sərhədlərini yenilə (kameraya toxunma)
      if (S.lastBounds){
        var ov = overviewFor(S.lastBounds);
        rig.overview = { dist: ov.dist, target: ov.c.clone(), pol: POL_DEFAULT };
        rig.minDist = minDistFor(ov.R); rig.maxDist = ov.dist * MAX_DIST_K;
        rig.anchor.copy(ov.c); rig.radius = ov.R;
      }
    }
  }

  // Pəncərə/panel ölçüsü dəyişəndə: istifadəçi kameraya toxunmayıbsa zalı yenidən sığdır
  function onResize(){
    if (!rig || !S.lastBounds) return;
    if (rig.autoFit && !rig.flight && !rig.eye){ focusOverview(); }
    else {
      var ov = overviewFor(S.lastBounds);
      rig.overview = { dist: ov.dist, target: ov.c.clone(), pol: POL_DEFAULT };
      rig.minDist = minDistFor(ov.R); rig.maxDist = ov.dist * MAX_DIST_K;
    }
  }

  window.Venue3DMotion = {
    syncLightPanel: function(){ if (lightPanel && lightPanel._sync) lightPanel._sync(); },
    onResize: onResize,
    onSectorFocus: function(fn){ sectorFocusCb = fn; },
    init: init, step: step, onUpdate: onUpdate, updateLabels: updateLabels,
    onSeatSelected: onSeatSelected, refreshStates: function(){ applyFocus(); }, focusOverview: focusOverview, focusSection: focusSection,
    flyToSeat: flyToSeat, disposePin: disposePin, disposeAllPins: disposeAllPins, setPreviewPins: setPreviewPins, rebuildPin: function(){ if (S.selectedIdx != null) buildPin(S.seatList[S.selectedIdx], true); },
    capturePose: function(){ return rig ? capturePose() : null; },
    goPose: function(p){ goPose(p); },
    getCameras: function(){ return cams.map(function(c){ return { id: c.id, name: c.name, pos: c.pos.slice(), quat: c.quat.slice(), fov: c.fov, dist: c.dist }; }); },
    setCameras: function(list){ cams = (list || []).map(function(c){ return { id: c.id, name: c.name, pos: c.pos.slice(), quat: c.quat.slice(), fov: c.fov, dist: c.dist }; }); camSeq = cams.reduce(function(m, c){ return Math.max(m, c.id || 0); }, camSeq); renderCamList(); },
    onCamerasChange: function(fn){ camChangeCb = fn; },
    goCamera: function(i){ if (cams[i]) goPose(cams[i]); },
    get rig(){ return rig; }
  };
})();
