/* 2D oturacaq sxemindən avtomatik 3D zal.
 * Prinsip: 2d-to-3d-venue-spec.md (C-value görmə xətti, bölmə qatları, pilləli sıralar).
 * Oturacaq modeli: seat.fbx (lib/seat-fbx.js içində base64), InstancedMesh ilə çəkilir.
 * Giriş: Venue3D.update(data) — data formatı index.html-dəki collect3DData() ilə verilir. */
(function(){
  'use strict';

  // ---- Sabitlər (metr / dərəcə) ----
  var C_VALUE = 0.09, SEATED_EYE = 1.15, MIN_ROW_PITCH = 0.75, ROW_MERGE = 0.35;
  var RAKE_MIN = 6, RAKE_MAX = 34, GROUND_RAKE_MAX = 12, GROUND_RISE_MAX = 2.5;
  var UPPER_RAKES = [18, 24], MAX_HEIGHT = 40, TIER_GAP = 0.35, GAP_RISE_CAP = 6;
  var MIN_ROWS_SIDE = 5, LATERAL_OVERLAP = 0.4, FACING_SAME = 0.3;
  var DEFAULT_HEIGHT = 0.2;          // sektorun ön kənarının standart qalxması (m); əl ilə dəyişmək olar
  var STAGE_DECK = 1.0, FLOOR_STEP = 4, STAGE_COLOR = 0xc8912e;
  var SEAT_WIDTH_M = 0.5;          // seat.fbx bu eninə normallaşdırılır
  var SEAT_GAP_M = 0.53;           // iki yan-yana oturacaq arası real məsafə (miqyas kalibri) — yerlər arası məsafə əvvəlki kimi
  var ROW_PITCH_SCALE = 1;         // hər qurulmada avtomatik hesablanır (autoRowScale): 2D sıra addımı 3D-də ROW_PITCH_MIN_M-dən azdırsa sıralar açılır
  var ROW_PITCH_MIN_M = 0.85;      // real zalda sıralar arası minimum addım (oturacaq + ayaq yeri), metr
  // 2D-də sıralar arası median məsafə (qonşu sıranın ən yaxın yerinə) → 3D-də sıra addımı ən azı ROW_PITCH_MIN_M olsun
  function autoRowScale(sectors, m){
    var pts = [];
    sectors.forEach(function(sec){ sec.rows.forEach(function(rw, ri){ rw.seats.forEach(function(s){ if (!s.virtual) pts.push({ x: s.x, y: s.y, row: rw }); }); }); });
    if (pts.length < 4) return 1;
    // ən yaxın "başqa sıradakı" yer: bütün yerləri yoxlamaq əvəzinə bərabər şəbəkədə (grid) halqa-halqa axtarılır —
    // nəticə tam axtarışla eynidir, böyük zallarda (~67 000 yer) ~0.5 s əvəzinə bir neçə ms
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (var q = 0; q < pts.length; q++){ var pq = pts[q]; if (pq.x < x0) x0 = pq.x; if (pq.x > x1) x1 = pq.x; if (pq.y < y0) y0 = pq.y; if (pq.y > y1) y1 = pq.y; }
    var spanX = Math.max(x1 - x0, 1e-6), spanY = Math.max(y1 - y0, 1e-6);
    var cs = Math.max(Math.sqrt(spanX * spanY / pts.length) * 2, spanX / 2048, spanY / 2048, 1e-6);
    var nx = Math.floor(spanX / cs) + 1, ny = Math.floor(spanY / cs) + 1, grid = new Map();
    var cellOf = function(v, lo, n){ var c = Math.floor((v - lo) / cs); return c < 0 ? 0 : (c >= n ? n - 1 : c); };
    for (q = 0; q < pts.length; q++){
      var gk = cellOf(pts[q].y, y0, ny) * nx + cellOf(pts[q].x, x0, nx), bucket = grid.get(gk);
      if (bucket) bucket.push(pts[q]); else grid.set(gk, [pts[q]]);
    }
    var step = Math.max(1, Math.floor(pts.length / 400)), gaps = [];
    for (var i = 0; i < pts.length; i += step){
      var a = pts[i], best2 = Infinity, acx = cellOf(a.x, x0, nx), acy = cellOf(a.y, y0, ny);
      var visit = function(gx, gy){
        if (gx < 0 || gy < 0 || gx >= nx || gy >= ny) return;
        var L = grid.get(gy * nx + gx); if (!L) return;
        for (var j = 0; j < L.length; j++){ var b = L[j]; if (b.row === a.row) continue; var dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy; if (d2 < best2) best2 = d2; }
      };
      for (var r = 0; r <= nx + ny; r++){
        if (!r) visit(acx, acy);
        else {
          for (var ddx = -r; ddx <= r; ddx++){ visit(acx + ddx, acy - r); visit(acx + ddx, acy + r); }
          for (var ddy = -r + 1; ddy <= r - 1; ddy++){ visit(acx - r, acy + ddy); visit(acx + r, acy + ddy); }
        }
        if (best2 <= (r * cs) * (r * cs)) break;              // daha uzaq halqalardakı yerlər ən azı r·cs uzaqdadır
      }
      var best = Math.sqrt(best2);
      if (isFinite(best) && best > 0.01) gaps.push(best);
    }
    if (!gaps.length) return 1;
    var g = median(gaps) * m;
    return g > 0.05 ? Math.max(1, Math.min(2.2, ROW_PITCH_MIN_M / g)) : 1;
  }
  var SEAT_FRONT_YAW = 0;          // modelin "üzü" -Z olmadıqda düzəliş (radian)
  var TABLE_GLB_SHRINK = 1.0;      // Table.glb modelinin ölçü əmsalı (1.0 = masanın 3D ölçüsünə tam uyğun; əvvəl 0.5 idi)
  var TABLE_HEIGHT = 0.35;
  var TABLE_LAYOUT_SCALE = 1;      // masaların mövqeyi 2D ilə eynidir (sıralar və masalar arası boşluqlar uyğun gəlir)
  var TABLE_SCALE = 1;             // standart 3D masa ölçüsü = 2D ölçü (stul = yer ölçüsü); hər masa üçün data-3d-scale ilə dəyişir

  var RAD = Math.PI / 180;

  // ---- Kiçik riyaziyyat köməkçiləri ----
  function median(arr){
    if (!arr.length) return 0;
    var a = arr.slice().sort(function(x, y){ return x - y; });
    var h = a.length >> 1;
    return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
  }
  function clamp(v, lo, hi){ return Math.min(hi, Math.max(lo, v)); }
  function dist(a, b){ return Math.hypot(a.x - b.x, a.y - b.y); }
  function norm(v){ var l = Math.hypot(v.x, v.y); return l > 1e-9 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 }; }
  function dot(a, b){ return a.x * b.x + a.y * b.y; }

  function closestOnSegment(p, a, b){
    var abx = b.x - a.x, aby = b.y - a.y;
    var l2 = abx * abx + aby * aby;
    var t = l2 ? clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / l2, 0, 1) : 0;
    return { x: a.x + abx * t, y: a.y + aby * t };
  }
  function closestOnPolygon(p, poly){
    var best = null, bd = Infinity;
    for (var i = 0; i < poly.length; i++){
      var c = closestOnSegment(p, poly[i], poly[(i + 1) % poly.length]);
      var d = dist(p, c);
      if (d < bd){ bd = d; best = c; }
    }
    return best || p;
  }
  function centroidOf(poly){
    var x = 0, y = 0;
    poly.forEach(function(p){ x += p.x; y += p.y; });
    return { x: x / poly.length, y: y / poly.length };
  }

  // ---- Miqyas kalibri: 1 vahid neçə metr ----
  function calibrateUnitToMetre(sectors){
    var gaps = [];
    sectors.forEach(function(sec){
      sec.rows.forEach(function(row){
        for (var i = 1; i < row.seats.length; i++){
          var d = dist(row.seats[i - 1], row.seats[i]);
          if (d > 0.01) gaps.push(d);
        }
      });
    });
    if (!gaps.length) return 0.03;
    return SEAT_GAP_M / median(gaps);
  }

  // ---- Bölmənin istiqaməti və dərinlikləri (spec Addım 4) ----
  function analyseSection(sec, stagePoly, focal, m, autoFocal){
    var rowsUsed = sec.rows.filter(function(r){ return r.seats.length > 0; });
    var all = [];
    rowsUsed.forEach(function(r){ r.seats.forEach(function(s){ all.push(s); }); });

    var fx = 0, fy = 0;
    rowsUsed.forEach(function(row){
      if (row.seats.length < 2) return;
      var a = row.seats[0], b = row.seats[row.seats.length - 1];
      var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      var n = norm({ x: -(b.y - a.y), y: b.x - a.x });
      var target = stagePoly ? closestOnPolygon(mid, stagePoly) : focal;
      if (dot(n, { x: target.x - mid.x, y: target.y - mid.y }) < 0) n = { x: -n.x, y: -n.y };
      fx += n.x * row.seats.length; fy += n.y * row.seats.length;
    });
    var facing = norm({ x: fx, y: fy });
    // Səhnə / fokus yoxdursa "ön" yalnız süni uzaq nöqtəyə (yuxarıya) görə seçilir: yan sektorlarda (sıralar şaquli) bu təsadüfi olur və güzgülənmiş (simmetrik) sektorlar səhv tərəfə baxır.
    // Belə hallarda sıra nömrəsi qaydası tətbiq olunur: 1-ci sıra ön, sonuncu sıra arxa (güzgüdən asılı deyil).
    if (autoFocal && rowsUsed.length >= 2 && Math.abs(facing.y) < 0.5){
      var cFirst = centroidOf(rowsUsed[0].seats), cLast = centroidOf(rowsUsed[rowsUsed.length - 1].seats);
      var rf = norm({ x: cFirst.x - cLast.x, y: cFirst.y - cLast.y });
      if (rf.x || rf.y){
        // yalnız İSTİQAMƏT (ön/arxa) sıra nömrəsindən götürülür; OX isə sıraların real normalından (sıralara perpendikulyar) hesablanır.
        // Əks halda sıraların uc yerləri bir az fərqlidirsə (1-ci və sonuncu sıranın mərkəzi sıra oxuna perpendikulyar deyil) fırladandan sonra platforma əyilirdi.
        var nx = 0, ny = 0;
        rowsUsed.forEach(function(row){
          if (row.seats.length < 2) return;
          var a = row.seats[0], b = row.seats[row.seats.length - 1];
          var n = norm({ x: -(b.y - a.y), y: b.x - a.x });
          if (dot(n, rf) < 0) n = { x: -n.x, y: -n.y };
          nx += n.x * row.seats.length; ny += n.y * row.seats.length;
        });
        var nn = norm({ x: nx, y: ny });
        facing = (nn.x || nn.y) ? nn : rf;
      }
    }
    var cen = centroidOf(all);
    if (!facing.x && !facing.y){
      facing = norm({ x: focal.x - cen.x, y: focal.y - cen.y });
      if (!facing.x && !facing.y) facing = { x: 0, y: -1 };
    }

    function depth(p){ return -(p.x * facing.x + p.y * facing.y); }
    function lat(p){ return -p.x * facing.y + p.y * facing.x; }

    var frontD = Infinity, backD = -Infinity, latMin = Infinity, latMax = -Infinity, frontDist = Infinity;
    all.forEach(function(s){
      var d = depth(s), l = lat(s);
      if (d < frontD) frontD = d;
      if (d > backD) backD = d;
      if (l < latMin) latMin = l;
      if (l > latMax) latMax = l;
      var dd = stagePoly ? dist(s, closestOnPolygon(s, stagePoly)) : dist(s, focal);
      if (dd < frontDist) frontDist = dd;
    });

    // sıra dərinlikləri (median); ROW_MERGE-dən yaxın olanlar bir pillədir
    // Sıra dərinlikləri: sıranın öz median/xord dərinliyi əyri, yarı-əyri və fərqli uzunluqlu sıralarda yalan göstərir
    // (əyilmənin "sag"-ı və sıranın hansı hissəni tutması dərinliyə qarışır → pillə hündürlükləri sıçrayır).
    // Ona görə sıralar ardıcıllıqla düzülür və hər sıranın dərinliyi = əvvəlki sıranın dərinliyi + iki sıra arasındakı HƏQİQİ məsafə
    // (yerlərdən əvvəlki sıranın xəttinə ən yaxın məsafələrin medianı, yalnız üst-üstə düşən hissədə).
    function rowLine(r){
      return r.seats.slice().sort(function(a, b){ return lat(a) - lat(b); });
    }
    function gapBetween(prevLine, r){
      var inside = [], all = [];
      r.seats.forEach(function(s){
        var best = Infinity, bq = null, interior = false, n = prevLine.length;
        if (n === 1){ all.push(depth(s) - depth(prevLine[0])); return; }
        for (var i = 0; i + 1 < n; i++){
          var a = prevLine[i], b = prevLine[i + 1], ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
          var t = L2 > 0 ? ((s.x - a.x) * ex + (s.y - a.y) * ey) / L2 : 0;
          // uc seqmentləri xətt kimi uzadılır (sıralar yan-yana üst-üstə düşməsə də perpendikulyar məsafə ölçülür)
          var tc = Math.max(i === 0 ? -Infinity : 0, Math.min(i + 2 === n ? Infinity : 1, t));
          var q = { x: a.x + ex * tc, y: a.y + ey * tc }, dd = dist(s, q);
          if (dd < best){ best = dd; bq = q; interior = t >= 0 && t <= 1; }
        }
        var sg = depth(s) >= depth(bq) ? 1 : -1;
        all.push(sg * best);
        if (interior) inside.push(sg * best);
      });
      return median(inside.length ? inside : all);
    }
    var allNum = rowsUsed.every(function(r){ return r.num != null; });
    var rowInfos = rowsUsed.map(function(r){ return { row: r, d0: median(r.seats.map(depth)) }; });
    rowInfos.sort(allNum ? function(a, b){ return a.row.num - b.row.num || a.d0 - b.d0; } : function(a, b){ return a.d0 - b.d0; });
    if (rowInfos.length){
      rowInfos[0].d = rowInfos[0].d0;
      for (var ri = 1; ri < rowInfos.length; ri++){
        var g = gapBetween(rowLine(rowInfos[ri - 1].row), rowInfos[ri].row);       // işarəli: arxaya (+) / önə (−)
        if (!isFinite(g)) g = rowInfos[ri].d0 - rowInfos[ri - 1].d0;
        rowInfos[ri].d = rowInfos[ri - 1].d + g;
      }
    }
    rowInfos.sort(function(a, b){ return a.d - b.d; });
    var steps = [];
    rowInfos.forEach(function(ri){
      var last = steps[steps.length - 1];
      if (last && !(sec.authStepH > 0) && !ri.row.virtualRow && !last.virt && (ri.d - last.d) * m < ROW_MERGE){          // boş (seatsiz) sıra həmişə öz pilləsini alır
        last.rows.push(ri.row);
        last.d = (last.d * (last.rows.length - 1) + ri.d) / last.rows.length;
      } else {
        steps.push({ d: ri.d, rows: [ri.row], virt: !!ri.row.virtualRow });
      }
    });

    // Sıra nömrəsi: ən kiçik nömrəli sıra ən aşağıdadır, nömrə artdıqca hündürlük artır (həmişə).
    steps.forEach(function(st){
      var nums = st.rows.map(function(r){ return r.num; }).filter(function(n){ return n != null; });
      st.num = nums.length === st.rows.length ? Math.min.apply(null, nums) : null;
    });
    var byNum = steps.every(function(st){ return st.num != null; });
    var ordered = steps.slice().sort(byNum
      ? function(a, b){ return a.num - b.num; }
      : function(a, b){ return a.d - b.d; });
    // Real səhnə varsa və sıra nömrələri səhnədən UZAQLAŞMIR, əksinə səhnəyə doğru artırsa (1-ci sıra ən arxada, 2D-də aşağıda),
    // pillələr nömrəyə görə yox, fiziki yerə görə qurulur: səhnəyə ən yaxın sıra ən aşağı, arxa sıralar yuxarı (2D ilə 3D eyni istiqamətdə olsun).
    if (byNum && !autoFocal && ordered.length >= 2 && ordered[0].d - ordered[ordered.length - 1].d > 1e-6){
      ordered = steps.slice().sort(function(a, b){ return a.d - b.d; });
    }
    var baseD = ordered.length ? ordered[0].d : frontD;
    steps.forEach(function(st){ st.rel = Math.abs(st.d - baseD); });
    ordered.forEach(function(st, i){ st.idx = i; });          // pillə sırası (sabit pillə hündürlüyü üçün)

    var toStage = stagePoly ? closestOnPolygon(cen, stagePoly) : focal;
    var facesStage = dot(facing, norm({ x: toStage.x - cen.x, y: toStage.y - cen.y })) > 0.5;

    return {
      sec: sec, all: all, facing: facing, depth: depth, lat: lat,
      frontD: frontD, backD: backD, latMin: latMin, latMax: latMax,
      frontDistM: frontDist * m, steps: steps, ordered: ordered, rowCount: steps.length, facesStage: facesStage,
      height: 0, rake: 0, backHeight: 0, level: 0, stackedOn: null, centroid: cen
    };
  }

  // ---- C-value görmə xətti (spec Addım 5) ----
  function sightlineRake(stepDepths, frontDistM, sectionHeightM, focalHeightM, m){
    if (stepDepths.length < 2) return 0;
    var d = Math.max(1, frontDistM);
    var h = sectionHeightM + SEATED_EYE - focalHeightM;
    var rise = 0, run = 0;
    for (var i = 1; i < stepDepths.length; i++){
      var p = Math.max(MIN_ROW_PITCH, Math.abs(stepDepths[i] - stepDepths[i - 1]) * m);
      var next = ((h + C_VALUE) * (d + p)) / d;
      rise += next - h; run += p;
      h = next; d += p;
    }
    var deg = Math.atan(rise / run) / RAD;
    return clamp(deg, RAKE_MIN, RAKE_MAX);
  }

  // B bölməsi A-nın arxasındadırsa boşluq (vahidlə), yoxsa null
  function gapBehind(B, A){
    if (dot(A.facing, B.facing) < FACING_SAME) return null;
    var bAll = B.all, aAll = A.all;
    function dB(p){ return -(p.x * B.facing.x + p.y * B.facing.y); }
    function lB(p){ return -p.x * B.facing.y + p.y * B.facing.x; }
    var bL0 = Infinity, bL1 = -Infinity, aL0 = Infinity, aL1 = -Infinity, bFront = Infinity, aFront = Infinity, aBack = -Infinity;
    bAll.forEach(function(p){ var l = lB(p); if (l < bL0) bL0 = l; if (l > bL1) bL1 = l; bFront = Math.min(bFront, dB(p)); });
    aAll.forEach(function(p){ var l = lB(p), d = dB(p); if (l < aL0) aL0 = l; if (l > aL1) aL1 = l; aFront = Math.min(aFront, d); aBack = Math.max(aBack, d); });
    var overlap = Math.min(bL1, aL1) - Math.max(bL0, aL0);
    if (overlap < LATERAL_OVERLAP * (bL1 - bL0)) return null;
    if (bFront < aFront) return null;     // B A-dan öndə qalır
    return bFront - aBack;
  }

  // ---- Bütün bölmələr üçün hündürlük + meyl (spec Addım 6-7) ----
  function layoutFloor(floor, stage, explicitFocal, m, confident){
    var base = floor.baseY;
    var sectors = floor.sectors.filter(function(s){ return s.rows.some(function(r){ return r.seats.length; }); });
    // Fokus nöqtəsi əl ilə təyin olunubsa istiqamət və məsafə ona görə hesablanır; yoxsa səhnənin mərkəzinə
    var stagePoly = (stage && !explicitFocal) ? stage.pts : null;
    var focal = explicitFocal || (stage ? centroidOf(stage.pts) : null);
    var focalH = stage ? stage.baseY + STAGE_DECK : base;

    // sıralar arası məsafəni artır: sektorun "ön" (facing) oxu boyunca ön kənardan uzaqlaşma ROW_PITCH_SCALE qədər böyüdülür (bir dəfə)
    sectors.forEach(function(sec){
      if (sec._rowScaled || ROW_PITCH_SCALE === 1) return;
      var a0 = analyseSection(sec, stagePoly, focal || { x: 0, y: -1e6 }, m, !focal);
      var fx = a0.facing.x, fy = a0.facing.y, k1 = ROW_PITCH_SCALE - 1;
      function shift(p){
        var d = -(p.x * fx + p.y * fy), delta = (d - a0.frontD) * k1;
        p.x -= fx * delta; p.y -= fy * delta;
      }
      // sıra bütöv (rigid) sürüşür: sıra içində yerlər arası məsafə dəyişmir (əyri / maili sıralarda da), yalnız sıralar aralanır
      sec.rows.forEach(function(rw){
        if (!rw.seats.length) return;
        var cx = 0, cy = 0; rw.seats.forEach(function(p){ cx += p.x; cy += p.y; }); cx /= rw.seats.length; cy /= rw.seats.length;
        var delta = (-(cx * fx + cy * fy) - a0.frontD) * k1;
        var mv = function(p){ p.x -= fx * delta; p.y -= fy * delta; };
        rw.seats.forEach(mv);
        if (rw.gaps) rw.gaps.forEach(mv);
      });
      if (sec.selPts) sec.selPts.forEach(shift);
      if (sec.selPoly) sec.selPoly.forEach(shift);
      if (sec.customPlat) sec.customPlat.forEach(shift);
      if (sec.customPlatB) sec.customPlatB.forEach(shift);
      sec._rowScaled = true;
      sec._rowMap = { fx: fx, fy: fy, frontD: a0.frontD, k1: k1 };          // 2D əks üçün tərs çevirmə (footAdd)
    });
    var infos = sectors.map(function(sec){
      return analyseSection(sec, stagePoly, focal || { x: 0, y: -1e6 }, m, !focal);
    });

    if (!confident){
      infos.forEach(function(B){
        var a = B.sec;
        B.height = base + (a.authHeight != null ? a.authHeight : DEFAULT_HEIGHT);
        B.rake = a.authRake || 0;
        var dM = (B.backD - B.frontD) * m;
        B.backHeight = a.authStepH > 0 ? B.height + (B.rowCount - 1) * a.authStepH : B.height + dM * Math.tan(B.rake * RAD);
        B.surface = (B.rowCount >= 2 && (B.rake > 0 || a.authStepH > 0)) ? 'rakedRows' : 'flat';
      });
      return infos;
    }

    infos.sort(function(a, b){ return a.frontDistM - b.frontDistM; });
    var placed = [];
    infos.forEach(function(B){
      var height = base + DEFAULT_HEIGHT, below = null;
      placed.forEach(function(A){
        var gap = gapBehind(B, A);
        if (gap == null) return;
        var h = A.backHeight + TIER_GAP +
          Math.min(GAP_RISE_CAP, Math.max(0, gap) * m) * Math.tan(A.rake * RAD);
        if (h > height){ height = h; below = A; }
      });
      if (B.sec.authHeight != null) height = base + B.sec.authHeight;   // əl ilə təyin — toxunulmur
      B.height = Math.min(height, base + MAX_HEIGHT);
      B.level = below ? below.level + 1 : (B.height > base + DEFAULT_HEIGHT + 1e-6 ? 1 : 0);
      B.stackedOn = below;

      var stepDepths = B.ordered.map(function(s){ return s.rel; });
      B.rake = sightlineRake(stepDepths, B.frontDistM, B.height - (stage ? 0 : 0), focalH, m);
      var depthM = (B.backD - B.frontD) * m;
      if (!B.facesStage && B.rowCount < MIN_ROWS_SIDE){
        B.rake = 0;
      } else if (B.level === 0){
        var cap = depthM > 0 ? Math.atan(GROUND_RISE_MAX / depthM) / RAD : GROUND_RAKE_MAX;
        B.rake = Math.min(B.rake, GROUND_RAKE_MAX, cap);
      } else if (B.rowCount >= 2){
        B.rake = Math.max(B.rake, UPPER_RAKES[Math.min(B.level, UPPER_RAKES.length) - 1]);
      }
      if (B.sec.authRake != null) B.rake = clamp(B.sec.authRake, 0, 45);
      B.backHeight = B.sec.authStepH > 0 ? B.height + (B.rowCount - 1) * B.sec.authStepH : B.height + depthM * Math.tan(B.rake * RAD);
      B.surface = (B.rowCount >= 2 && (B.rake > 0 || B.sec.authStepH > 0)) ? 'rakedRows' : 'flat';
      placed.push(B);
    });
    return infos;
  }

  // ---- three.js səhnəsi ----
  var THREE_OK = typeof THREE !== 'undefined';
  var state = {
    container: null, renderer: null, scene: null, camera: null, controls: null,
    dynamic: null, seatParts: null, seatReady: false, pendingData: null, models: {}, seatFrontYaw: 0, lastData: null,
    needsRender: true, fitted: false, lastBounds: null, info: null, onInfo: null
  };

  // ---- İşıq parametrləri ----
  var LIGHT_KEY = 'venue3d.lighting.v1';
  // istiqamətli işıqlar azimut/elevasiya ilə (dərəcə): mövqe = (cos(el)·sin(az), sin(el), cos(el)·cos(az))
  var LIGHT_DEFAULTS = {
    hemi: { sky: '#ffffff', ground: '#3a3f4a', intensity: 0.85 },
    sun:  { color: '#ffffff', intensity: 0.75, az: -50.2, el: 51.3 },
    fill: { color: '#b8c4ff', intensity: 0.25, az: 140.2, el: 20.9 }
  };
  function cloneLighting(o){ return JSON.parse(JSON.stringify(o)); }
  function mergeLighting(base, patch){
    ['hemi', 'sun', 'fill'].forEach(function(k){
      if (patch && patch[k]) Object.keys(patch[k]).forEach(function(p){ if (patch[k][p] !== undefined && patch[k][p] !== null) base[k][p] = patch[k][p]; });
    });
    return base;
  }
  function dirFromAzEl(az, el){
    var a = az * Math.PI / 180, e = el * Math.PI / 180;
    return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
  }
  function applyLighting(){
    var L = state.lighting, T3 = state.lights;
    if (!L || !T3) return;
    var LI = (parseInt(THREE.REVISION, 10) >= 155) ? Math.PI : 1;                                 // r155+ fiziki işıq vahidi: köhnə görünüş üçün ×π
    T3.hemi.color.set(L.hemi.sky); T3.hemi.groundColor.set(L.hemi.ground); T3.hemi.intensity = L.hemi.intensity * LI;
    T3.sun.color.set(L.sun.color); T3.sun.intensity = L.sun.intensity * LI; T3.sun.position.copy(dirFromAzEl(L.sun.az, L.sun.el)).multiplyScalar(100);
    T3.fill.color.set(L.fill.color); T3.fill.intensity = L.fill.intensity * LI; T3.fill.position.copy(dirFromAzEl(L.fill.az, L.fill.el)).multiplyScalar(100);
    if (window.Venue3DFx) Venue3DFx.afterLighting();
    requestRender();
  }

  function requestRender(){
    if (state.kickLoop) state.kickLoop();
    if (state.needsRender) return;
    state.needsRender = true;
  }

  // tekstur rəngi çevrilmədən (r128: LinearEncoding, r152+: NoColorSpace)
  function setTexLinear(t){ if ('colorSpace' in t) t.colorSpace = THREE.NoColorSpace; else t.encoding = THREE.LinearEncoding; t.needsUpdate = true; }
  window.__v3SetTexLinear = setTexLinear;
  function init(container){
    if (!THREE_OK){ container.textContent = '3D üçün three.js yüklənmədi.'; return; }
    state.container = container;
    state.updateCrowds = updateCrowds;
    state.updateStageHide = updateStageHide;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch (err){
      container.textContent = 'WebGL dəstəklənmir — 3D görünüş mümkün deyil.';
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.LinearSRGBColorSpace;          // r152+: r128-dəki kimi xətti çıxış (rənglər əvvəlki kimi qalsın)
    renderer.setClearColor(0x14161a);
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    state.renderer = renderer;

    var scene = new THREE.Scene();
    state.scene = scene;
    // İşıqlandırma (istifadəçi tərəfindən dəyişdirilə bilər: venue3d-motion.js-dəki "💡 İşıq" paneli)
    state.lights = {
      hemi: new THREE.HemisphereLight(0xffffff, 0x3a3f4a, 0.85),
      sun: new THREE.DirectionalLight(0xffffff, 0.75),
      fill: new THREE.DirectionalLight(0xb8c4ff, 0.25)
    };
    scene.add(state.lights.hemi); scene.add(state.lights.sun); scene.add(state.lights.fill);
    state.lighting = cloneLighting(LIGHT_DEFAULTS);
    try {
      var savedL = JSON.parse(localStorage.getItem(LIGHT_KEY) || 'null');
      if (savedL) state.lighting = mergeLighting(state.lighting, savedL);
    } catch (err){}
    applyLighting();

    var camera = new THREE.PerspectiveCamera(35, 1, 0.1, 3000);
    camera.position.set(0, 25, 35);
    state.camera = camera;
    state.requestRender = requestRender;
    state.refreshFog = refreshFog;
    state.selectSeat = selectSeat;

    if (window.ResizeObserver){
      new ResizeObserver(resize).observe(container);
    }
    window.addEventListener('resize', resize);
    resize();

    setupPicking();
    if (window.Venue3DMotion) Venue3DMotion.init();
    if (window.Venue3DAssets) Venue3DAssets.init(state);
    if (window.Venue3DMove) Venue3DMove.init(state);
    if (window.Venue3DFx) Venue3DFx.init(state);                       // kölgə / ton xəritəsi / konsert effektləri (köhnə parametrlərə qayıtmaq olar)
    if (window.Venue3DMatCenter) Venue3DMatCenter.init(state);         // material mərkəzi: səhnədəki bütün materiallar üçün override-lar
    if (window.Venue3DAO) Venue3DAO.init(state);                       // realistik AO (GTAO): təmas, künc, kəsişmə kölgələri

    // render dövrü: 3D paneli gizlidirsə (offsetWidth 0) dayanır — boş kadr oyanışı yoxdur; requestRender / resize onu yenidən başladır
    var lastT = performance.now(), loopOn = false;
    function loop(now){
      if (container.offsetWidth === 0){ loopOn = false; return; }
      requestAnimationFrame(loop);
      now = now || performance.now();
      var dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
      lastT = now;
      var moving = window.Venue3DMotion ? Venue3DMotion.step(dt, now) : false;
      if (!state.needsRender && !moving && !(window.Venue3DAO && Venue3DAO.pending())) return;
      state.needsRender = false;
      if (updateWalls() && window.Venue3DFx) Venue3DFx.markShadow();
      updateRoofs();
      updateStageHide();
      if (!(window.Venue3DAO && Venue3DAO.render(moving))) renderer.render(scene, camera);
      updateTip();
      if (window.Venue3DMotion) Venue3DMotion.updateLabels();
    }
    state.kickLoop = function(){ if (loopOn) return; loopOn = true; lastT = performance.now(); requestAnimationFrame(loop); };
    state.kickLoop();

    loadSeatModel();
  }

  function resize(){
    if (!state.renderer) return;
    var w = state.container.clientWidth, h = state.container.clientHeight;
    if (!w || !h) return;
    if (state.kickLoop) state.kickLoop();
    state.renderer.setSize(w, h);
    state.camera.aspect = w / h;
    state.camera.updateProjectionMatrix();
    if (window.Venue3DMotion && state.rig) Venue3DMotion.onResize();
    requestRender();
  }

  // ---- Seat_1.glb: lazy yüklənir (böyük fayl), ölçüsü seat.fbx ilə proporsional uyğunlaşdırılır ----
  var GLB_FRONT_YAW = Math.PI;   // modelin "üzü" -Z/+Z uyğunsuzluğu üçün düzəliş (radian)
  function loadGlbModel(cb){
    if (state.models.glb || state.glbFailed){ cb(); return; }
    if (state.glbLoading){ state.glbCbs.push(cb); return; }
    state.glbLoading = true; state.glbCbs = [cb];
    function finish(){
      state.glbLoading = false;
      var cbs = state.glbCbs; state.glbCbs = [];
      cbs.forEach(function(f){ f(); });
    }
    function build(scene){
      scene.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(scene);
      var size = new THREE.Vector3(); box.getSize(size);
      var center = new THREE.Vector3(); box.getCenter(center);
      // seat.fbx-in oturacaq sahəsinə (en × dərinlik) bərabər miqyasla sığdırılır — nisbətlər qorunur
      var ref = state.seatSize || { x: SEAT_WIDTH_M, z: SEAT_WIDTH_M };
      var scale = Math.min(ref.x / Math.max(size.x, 1e-6), ref.z / Math.max(size.z, 1e-6));
      var norm = new THREE.Matrix4().makeScale(scale, scale, scale)
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));
      var parts = [];
      scene.traverse(function(o){
        if (!o.isMesh) return;
        var g = o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(norm, o.matrixWorld));
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        var mt = mats[0];
        if (mt.map) setTexLinear(mt.map);   // çıxış kodlaşdırması xətti olduğu üçün tekstur olduğu kimi göstərilir
        mt.needsUpdate = true;
        parts.push({ name: o.name, geometry: g, material: mt, colorHex: 0xffffff, tint: true, textured: !!mt.map });
      });
      state.models.glb = { parts: parts, frontYaw: GLB_FRONT_YAW, scale: scale, size: { x: size.x * scale, y: size.y * scale, z: size.z * scale } };
    }
    function parse(){
      try {
        var bin = atob(window.SEAT1_GLB_B64);
        var buf = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        window.SEAT1_GLB_B64 = null;
        new THREE.GLTFLoader().parse(buf.buffer, '', function(gltf){
          try { build(gltf.scene); } catch (err){ console.error('Seat_1.glb qurulmadı:', err); state.glbFailed = true; }
          finish();
        }, function(err){ console.error('Seat_1.glb oxunmadı:', err); state.glbFailed = true; finish(); });
      } catch (err){ console.error('Seat_1.glb xətası:', err); state.glbFailed = true; finish(); }
    }
    if (window.SEAT1_GLB_B64){ parse(); return; }
    var sc = document.createElement('script');
    sc.src = 'lib/seat1-glb.js';
    sc.onload = parse;
    sc.onerror = function(){ console.error('lib/seat1-glb.js yüklənmədi'); state.glbFailed = true; finish(); };
    document.head.appendChild(sc);
  }

  // ---- Table.glb: lazy yüklənir; hər masanın ölçüsünə proporsional miqyaslanır ----
  function loadTableGlb(cb){
    if (state.models.tableGlb || state.tableGlbFailed){ cb(); return; }
    if (state.tableGlbLoading){ state.tableGlbCbs.push(cb); return; }
    state.tableGlbLoading = true; state.tableGlbCbs = [cb];
    function finish(){
      state.tableGlbLoading = false;
      var cbs = state.tableGlbCbs; state.tableGlbCbs = [];
      cbs.forEach(function(f){ f(); });
    }
    function build(scene){
      scene.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(scene);
      var size = new THREE.Vector3(); box.getSize(size);
      var center = new THREE.Vector3(); box.getCenter(center);
      var norm = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);   // mərkəz xz-də, alt y=0 (əsl ölçüdə)
      var parts = [];
      scene.traverse(function(o){
        if (!o.isMesh) return;
        var g = o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(norm, o.matrixWorld));
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        var mt = mats[0];
        if (mt.map) setTexLinear(mt.map);
        mt.needsUpdate = true;
        parts.push({ geometry: g, material: mt });
      });
      state.models.tableGlb = { parts: parts, size: { x: size.x, y: size.y, z: size.z } };
    }
    function parse(){
      try {
        var bin = atob(window.TABLE_GLB_B64);
        var buf = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        window.TABLE_GLB_B64 = null;
        new THREE.GLTFLoader().parse(buf.buffer, '', function(gltf){
          try { build(gltf.scene); } catch (err){ console.error('Table.glb qurulmadı:', err); state.tableGlbFailed = true; }
          finish();
        }, function(err){ console.error('Table.glb oxunmadı:', err); state.tableGlbFailed = true; finish(); });
      } catch (err){ console.error('Table.glb xətası:', err); state.tableGlbFailed = true; finish(); }
    }
    if (window.TABLE_GLB_B64){ parse(); return; }
    var sc = document.createElement('script');
    sc.src = 'lib/table-glb.js';
    sc.onload = parse;
    sc.onerror = function(){ console.error('lib/table-glb.js yüklənmədi'); state.tableGlbFailed = true; finish(); };
    document.head.appendChild(sc);
  }

  // ---- seat.fbx -> normallaşdırılmış hissələr ----
  function loadSeatModel(){
    try {
      var b64 = window.SEAT_FBX_B64;
      if (!b64) throw new Error('seat-fbx.js tapılmadı');
      var bin = atob(b64);
      var buf = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      var group = new THREE.FBXLoader().parse(buf.buffer, '');
      group.updateMatrixWorld(true);

      var box = new THREE.Box3().setFromObject(group);
      var size = new THREE.Vector3(); box.getSize(size);
      var center = new THREE.Vector3(); box.getCenter(center);
      var scale = SEAT_WIDTH_M / Math.max(size.x, size.z, 1e-6);
      // mərkəz xz-də, alt y=0-da; ölçü metrə
      var norm = new THREE.Matrix4()
        .makeScale(scale, scale, scale)
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));

      var parts = [];
      group.traverse(function(o){
        if (!o.isMesh) return;
        var g = o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(norm, o.matrixWorld));
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        parts.push({
          name: o.name, geometry: g, material: mats[0],
          colorHex: mats[0].color ? mats[0].color.getHex() : 0xffffff,
          tint: false
        });
      });

      // Rəngləndirilən hissələr: tünd çərçivə/qolçaq (base) xaric bütün üzlük materialları
      // (oturacaq üstü, ön üz, söykənəcək) — kateqoriya rəngi hamısına verilir ki, seat vahid rəngdə görünsün.
      parts.forEach(function(p){
        var c = new THREE.Color(p.colorHex);
        var lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
        p.tint = lum > 0.1;
      });

      state.models.fbx = { parts: parts, frontYaw: 0 };
      state.seatParts = parts;
      state.seatSize = { x: size.x * scale, y: size.y * scale, z: size.z * scale };
      state.seatReady = true;
      window.__seatParts = parts.map(function(p){ return { name: p.name, hex: p.colorHex.toString(16), tint: p.tint, verts: p.geometry.attributes.position.count }; });
    } catch (err){
      console.error('seat.fbx yüklənmədi:', err);
      state.seatParts = null;
      state.seatReady = true; // ehtiyat: sadə kub
    }
    if (state.pendingData) update(state.pendingData);
  }

  // ---- Statik həndəsə yığıcısı (vertex rəngli) ----
  // Platforma nöqtələri: yerlər + silinmiş yerlərin boşluqları (silinən yer oturacaqsız boşluq kimi qalır, platforma yerində qalır)
  function platePoints(rw){
    var s = rw.seats;
    if (!rw.gaps || !rw.gaps.length || s.length < 2) return s;
    if (rw._gapsOk === undefined){                           // yalnız sıranın yerləri arasında / ucunda (yer aralığının ~2 qatı daxilində) olan boşluqlar
      var sp = [];
      for (var q = 1; q < s.length; q++) sp.push(Math.hypot(s[q].x - s[q - 1].x, s[q].y - s[q - 1].y));
      sp.sort(function(m1, n1){ return m1 - n1; });
      var lim = (sp[sp.length >> 1] || 20) * 2.2;
      rw.gaps = rw.gaps.filter(function(g){
        if (g.dummy) return true;                            // istifadəçinin qoyduğu dummy yer həmişə qalır
        var best = Infinity;
        for (var k = 0; k < s.length; k++){ var d = Math.hypot(g.x - s[k].x, g.y - s[k].y); if (d < best) best = d; }
        return best <= lim;
      });
      rw._gapsOk = true;
    }
    if (!rw.gaps.length) return s;
    var a = s[0], b = s[s.length - 1];
    var ux = b.x - a.x, uy = b.y - a.y, L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
    var all = s.concat(rw.gaps);
    var withProj = all.map(function(p, i){ return { p: p, t: (p.x - a.x) * ux + (p.y - a.y) * uy, i: i }; });
    withProj.sort(function(m, n){ return m.t - n.t; });
    return withProj.map(function(o){ return o.p; });
  }

  // Sıra əyridirmi: yerlərin birinci-sonuncu düz xəttdən maksimum kənarlaşması > 0.15 m
  function rowIsCurved(rw, m, W, facing){
    var s = platePoints(rw); if (s.length < 2) return false;
    var a = W(s[0]), b = W(s[s.length - 1]);
    var dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, mx = 0;
    // sıra "ön" oxuna perpendikulyar deyilsə (əyri olmasa da maili): düz blok pillə sıranın bir ucunda qonşu pilləyə düşür (oturacaq havada / pillənin içində qalır).
    // Belə sıralar üçün platforma sıranın real xəttini izləyən zolaq kimi qurulur.
    if (facing && L > 1e-6){
      var tilt = Math.abs(dx * facing.x + dz * facing.y);         // sıra boyu "ön" ox istiqamətində dərinlik fərqi (metr)
      if (tilt > 0.12) return true;
    }
    if (s.length < 3) return false;
    for (var i = 1; i < s.length - 1; i++){
      var p = W(s[i]);
      mx = Math.max(mx, Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / L);
    }
    return mx > 0.15;
  }

  // Platforma: ön və arxa xəttin BÜTÜN anchor nöqtələri saxlanılır — hər iki xəttin qövs uzunluğu (0..1) parametrlərinin birləşməsində hər xətt nümunələnir
  // (künclər kəsilmir / yuvarlaqlaşmır; neçə nöqtə qoyulubsa 3D ona uyğun qurulur)
  function polyCum(P){ var L = [0]; for (var i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z)); return L; }
  function polyAtT(P, L, t){
    var T = L[L.length - 1] || 1, sd = t * T, j = 1; while (j < L.length - 1 && L[j] < sd) j++;
    var seg = (L[j] - L[j - 1]) || 1, u = Math.max(0, Math.min(1, (sd - L[j - 1]) / seg));
    return { x: P[j - 1].x + (P[j].x - P[j - 1].x) * u, z: P[j - 1].z + (P[j].z - P[j - 1].z) * u };
  }
  function unionSample(F, B){
    var LF = polyCum(F), LB = polyCum(B), TF = LF[LF.length - 1] || 1, TB = LB[LB.length - 1] || 1, ts = [];
    LF.forEach(function(v){ ts.push(v / TF); }); LB.forEach(function(v){ ts.push(v / TB); });
    ts.sort(function(a, b){ return a - b; });
    var u = []; ts.forEach(function(t){ if (!u.length || t - u[u.length - 1] > 1e-4) u.push(t); });
    if (u[0] > 1e-9) u.unshift(0); if (u[u.length - 1] < 1 - 1e-9) u.push(1);
    return { fr: u.map(function(t){ return polyAtT(F, LF, t); }), br: u.map(function(t){ return polyAtT(B, LB, t); }) };
  }

  // şüanın (başlanğıc, istiqamət) çoxbucaqlı ilə ilk kəsişmə məsafəsi (yoxdursa null)
  function rayPolyHit(o, d, poly){
    var best = null;
    for (var i = 0; i < poly.length; i++){
      var a = poly[i], b = poly[(i + 1) % poly.length], ex = b.x - a.x, ez = b.z - a.z;
      var den = d.x * ez - d.z * ex;
      if (Math.abs(den) < 1e-9) continue;
      var t = ((a.x - o.x) * ez - (a.z - o.z) * ex) / den, u = ((a.x - o.x) * d.z - (a.z - o.z) * d.x) / den;
      if (t > 1e-6 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
    }
    return best;
  }
  // Sıranın yerlərindən zolaq oxu: uclar tangent boyunca pad qədər (və ya SELECTOR kənarına qədər) uzadılır, normal "ön" (facing) tərəfə yönəldilir
  // Custom platforma: istifadəçinin çəkdiyi ön xəttin (metr, plan) arxa istiqamətə "off" metr paralel (əyri xəttdə konsentrik) surəti
  function buildPolyStrip(base, off, facing){
    var n = base.length; if (n < 2) return null;
    function dir(a, b){ var dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; }
    var ns = [];
    for (var i = 0; i < n; i++){
      var t = dir(base[Math.max(0, i - 1)], base[Math.min(n - 1, i + 1)]);
      ns.push({ x: -t.z, z: t.x });
    }
    var mid = ns[n >> 1];
    if (mid.x * facing.x + mid.z * facing.y < 0) ns = ns.map(function(v){ return { x: -v.x, z: -v.z }; });          // normal "ön" (facing) tərəfə
    for (var j = 1; j < n; j++){ if (ns[j].x * ns[j - 1].x + ns[j].z * ns[j - 1].z < 0) ns[j] = { x: -ns[j].x, z: -ns[j].z }; }
    var pts = base.map(function(p, k){ return { x: p.x - ns[k].x * off, z: p.z - ns[k].z * off }; });
    return { pts: pts, ns: ns };
  }
  // Ön və arxa xətt arasında t (0..1) nisbətində ara xətt: hər iki xətt eyni sayda nöqtəyə (qövs uzunluğu üzrə) bölünür
  function resamplePoly(pts, N){
    var L = [0], i;
    for (i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    var T = L[L.length - 1] || 1, out = [];
    for (var k = 0; k < N; k++){
      var sd = T * k / (N - 1), j = 1; while (j < L.length - 1 && L[j] < sd) j++;
      var seg = (L[j] - L[j - 1]) || 1, u = Math.max(0, Math.min(1, (sd - L[j - 1]) / seg));
      out.push({ x: pts[j - 1].x + (pts[j].x - pts[j - 1].x) * u, z: pts[j - 1].z + (pts[j].z - pts[j - 1].z) * u });
    }
    return out;
  }
  function buildRowStrip(rw, m, W, facing, pad, poly3){
    var s = platePoints(rw); if (s.length < 2) return null;
    var pts = s.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; });
    var n = pts.length;
    function dir(a, b){ var dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; }
    var t0 = dir(pts[1], pts[0]), tN = dir(pts[n - 2], pts[n - 1]);
    var padA = pad, padB = pad;
    if (poly3){                                              // platformanın kənarı sektor fonunun (SELECTOR) formasını izləyir: sıra ucundan fonun sərhədinə qədər
      var hA = rayPolyHit(pts[0], t0, poly3), hB = rayPolyHit(pts[n - 1], tN, poly3);
      if (hA !== null) padA = Math.min(Math.max(hA, 0.05), 1.0);          // SELECTOR sərhədi ~0.7 m-dir; qeyri-müntəzəm çıxıntılarda uzun "iynə" yaranmasın
      if (hB !== null) padB = Math.min(Math.max(hB, 0.05), 1.0);
    }
    pts.unshift({ x: pts[0].x + t0.x * padA, z: pts[0].z + t0.z * padA });
    pts.push({ x: pts[pts.length - 1].x + tN.x * padB, z: pts[pts.length - 1].z + tN.z * padB });
    var M = pts.length, ns = [];
    for (var i = 0; i < M; i++){
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(M - 1, i + 1)];
      var t = dir(a, b);
      ns.push({ x: -t.z, z: t.x });
    }
    // yönləndirmə: ortadakı normal facing ilə uyğun, sonra davamlılıq
    var mid = ns[M >> 1];
    if (mid.x * facing.x + mid.z * facing.y < 0){ ns = ns.map(function(v){ return { x: -v.x, z: -v.z }; }); }
    for (var j = 1; j < M; j++){
      if (ns[j].x * ns[j - 1].x + ns[j].z * ns[j - 1].z < 0) ns[j] = { x: -ns[j].x, z: -ns[j].z };
    }
    return { pts: pts, ns: ns };
  }

  /* ---- Subtract (platformdan sahə çıxarmaq): konveks çoxbucaqlılardan konveks çoxbucaqlı çıxarılır (xətti-yarımmüstəvi bölgüsü) ---- */
  function polyArea2(p){ var a = 0, n = p.length; for (var i = 0; i < n; i++){ var j = (i + 1) % n; a += p[i].x * p[j].z - p[j].x * p[i].z; } return a / 2; }
  function clipPolyHalf(poly, b0, b1, sgn){
    var out = [], n = poly.length;
    function side(p){ return sgn * ((b1.x - b0.x) * (p.z - b0.z) - (b1.z - b0.z) * (p.x - b0.x)); }
    for (var i = 0; i < n; i++){
      var a = poly[i], b = poly[(i + 1) % n], sa = side(a), sb = side(b);
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sb >= 0)){ var t = sa / (sa - sb); out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); }
    }
    return out;
  }
  function subtractConvex(A, B){
    var sg = polyArea2(B) >= 0 ? 1 : -1, rest = A, out = [];
    for (var i = 0; i < B.length; i++){
      var b0 = B[i], b1 = B[(i + 1) % B.length];
      var inside = clipPolyHalf(rest, b0, b1, sg), outside = clipPolyHalf(rest, b0, b1, -sg);
      if (outside.length >= 3 && Math.abs(polyArea2(outside)) > 1e-7) out.push(outside);
      rest = inside;
      if (rest.length < 3) break;
    }
    return out;
  }
  function polyBox(p){ var b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }; p.forEach(function(q){ b.x0 = Math.min(b.x0, q.x); b.x1 = Math.max(b.x1, q.x); b.z0 = Math.min(b.z0, q.z); b.z1 = Math.max(b.z1, q.z); }); return b; }
  function boxesTouch(a, b){ return !(a.x0 > b.x1 || a.x1 < b.x0 || a.z0 > b.z1 || a.z1 < b.z0); }
  function cutPieces(A, cuts){
    var pieces = [A];
    cuts.forEach(function(C){
      var cb = C._bb || (C._bb = polyBox(C)), np = [];
      pieces.forEach(function(P){
        if (!boxesTouch(polyBox(P), cb)) np.push(P);
        else subtractConvex(P, C).forEach(function(q){ np.push(q); });
      });
      pieces = np;
    });
    return pieces;
  }
  function ptSegDist(p, a, b){
    var ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez, t = L2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2));
    return Math.hypot(p.x - (a.x + ex * t), p.z - (a.z + ez * t));
  }
  function cutOfEdge(a, b, cuts){
    if (!cuts) return null;
    for (var i = 0; i < cuts.length; i++){
      var C = cuts[i], n = C.length;
      for (var k = 0; k < n; k++){
        var c0 = C[k], c1 = C[(k + 1) % n];
        if (ptSegDist(a, c0, c1) < 2e-3 && ptSegDist(b, c0, c1) < 2e-3) return C;
      }
    }
    return null;
  }
  function anyCutTouches(box, cuts){ return cuts.some(function(C){ return boxesTouch(box, C._bb || (C._bb = polyBox(C))); }); }

  // Subtract: shape-lərin (düzbucaqlı / dairə / xətt seqmenti / çoxbucaqlı) plan konturu (metr, dünya) — konveks deyilsə null
  function isConvexPoly(p){
    var n = p.length, sg = 0; if (n < 3) return false;
    for (var i = 0; i < n; i++){
      var a = p[i], b = p[(i + 1) % n], c = p[(i + 2) % n], cr = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
      if (Math.abs(cr) < 1e-9) continue; var s2 = cr > 0 ? 1 : -1; if (sg && s2 !== sg) return false; sg = s2;
    }
    return true;
  }
  function shapePlan(sh, c3, W, m){
    var out = [], i;
    if (sh.type === 'circle'){ var Rr = sh.r * m; for (i = 0; i < 40; i++){ var an = i / 40 * Math.PI * 2; out.push({ x: c3.x + Math.cos(an) * Rr, z: c3.z + Math.sin(an) * Rr }); } }
    else if (sh.type === 'poly'){ out = sh.pts.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }); }
    else {
      var hw = sh.w * m / 2, hd = sh.h * m / 2, r = sh.rot || 0, co = Math.cos(r), si = Math.sin(r);
      [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].forEach(function(q){ out.push({ x: c3.x + q[0] * co - q[1] * si, z: c3.z + q[0] * si + q[1] * co }); });
    }
    return isConvexPoly(out) ? out : null;
  }
  // Subtract kəsən shape-in yeni mesh-i: kəsilmiş hissələr + kəsik kənarlarında divar (çuxur boş qalmır)
  function buildCutShapeMesh(sh, c3, W, m, y0, H, cuts, colorHex, texInfo){
    var A = shapePlan(sh, c3, W, m); if (!A) return null;
    if (!anyCutTouches(polyBox(A), cuts)) return null;
    var pieces = cutPieces(A, cuts); if (pieces.length === 1 && pieces[0].length === A.length && polyArea2(pieces[0]) === polyArea2(A)) return null;
    var col = new THREE.Color(colorHex || '#8b909b'), cc = { top: texInfo ? new THREE.Color(1, 1, 1) : col.clone(), side: shade(col, 0.85), front: col, back: col, bottom: col };
    var acc = new GeoAcc(); acc._cuts = cuts;
    pieces.forEach(function(P){ acc.addPrism(P, y0, y0 + H, cc, -1); });
    acc._cuts = null;
    if (!acc.pos.length) return new THREE.Group();                                  // tamamilə kəsilib
    var mesh = acc.toMesh(texInfo);
    mesh.userData.ranges = null;
    return mesh;
  }

  function GeoAcc(){ this.pos = []; this.nor = []; this.col = []; this.ranges = []; }
  // Çox yüngül oriyentasiyalı qutu (BoxGeometry yaratmadan): handrail dəmirləri üçün. c = THREE.Color (tək rəng)
  GeoAcc.prototype.addOBB = function(cx, cy, cz, sx, sy, sz, rotY, col){
    var co = Math.cos(rotY), si = Math.sin(rotY), hx = sx / 2, hy = sy / 2, hz = sz / 2, self = this;
    function P(x, y, z){ return [cx + x * co + z * si, cy + y, cz - x * si + z * co]; }
    var c = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    var faces = [[1, 5, 6, 2, [co, 0, -si]], [4, 0, 3, 7, [-co, 0, si]], [3, 2, 6, 7, [0, 1, 0]], [0, 4, 5, 1, [0, -1, 0]], [5, 4, 7, 6, [si, 0, co]], [0, 1, 2, 3, [-si, 0, -co]]];
    var v0 = this.pos.length / 3;
    faces.forEach(function(fc){
      var a = c[fc[0]], b = c[fc[1]], d = c[fc[2]], e = c[fc[3]], n = fc[4];
      [[a, b, d], [a, d, e]].forEach(function(t){
        t.forEach(function(p){ self.pos.push(p[0], p[1], p[2]); self.nor.push(n[0], n[1], n[2]); self.col.push(col.r, col.g, col.b); });
      });
    });
    this.ranges.push({ v0: v0, v1: this.pos.length / 3, sec: -1 });
  };
  // Handrail: nöqtələr (plan, metr) boyu — şaquli dəmirlər + üfüqi dəmirlər (üst dəmir daha qalın). Hamısı BİR birləşdirilmiş mesh-dir (yüngül).
  function buildRailGeometry(acc, rl, baseY, col){
    var pts = rl.pts, H = Math.max(0.3, rl.height || 1.1), nH = Math.max(1, Math.min(12, rl.h | 0)), nV = Math.max(0, Math.min(400, rl.v | 0)), y0 = baseY + (rl.lift || 0);
    var segs = [], total = 0;
    for (var i = 0; i + 1 < pts.length; i++){
      var dx = pts[i + 1].x - pts[i].x, dz = pts[i + 1].z - pts[i].z, len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      segs.push({ a: pts[i], b: pts[i + 1], dx: dx, dz: dz, len: len, start: total });
      total += len;
    }
    if (!segs.length) return 0;
    var T = 0.035, TOP = 0.06;
    // üfüqi dəmirlər: yuxarıdan (üst dəmir) aşağıya bərabər aralıqla
    for (var j = 0; j < nH; j++){
      var yy = nH === 1 ? H : (0.12 + (H - 0.12) * j / (nH - 1)), thick = (j === nH - 1) ? TOP : T;
      segs.forEach(function(sg){
        acc.addOBB((sg.a.x + sg.b.x) / 2, y0 + yy, (sg.a.z + sg.b.z) / 2, sg.len + T, thick, thick, -Math.atan2(sg.dz, sg.dx), col);
      });
    }
    // künc dirəkləri (hər nöqtədə) + bərabər paylanmış şaquli dəmirlər
    var pos = [];
    pts.forEach(function(p){ pos.push({ x: p.x, z: p.z, post: true }); });
    if (nV > 0){
      for (var k = 0; k < nV; k++){
        var d = nV === 1 ? total / 2 : total * k / (nV - 1), sg2 = null;
        for (var q = 0; q < segs.length; q++){ if (d <= segs[q].start + segs[q].len + 1e-6){ sg2 = segs[q]; break; } }
        if (!sg2) sg2 = segs[segs.length - 1];
        var t = Math.max(0, Math.min(1, (d - sg2.start) / sg2.len));
        pos.push({ x: sg2.a.x + sg2.dx * t, z: sg2.a.z + sg2.dz * t, post: false });
      }
    }
    pos.forEach(function(p){ var w = p.post ? 0.06 : T; acc.addOBB(p.x, y0 + H / 2, p.z, w, H, w, 0, col); });
    return pos.length + nH * segs.length;
  }

  // konveks plan çoxbucaqlısının prizması (üst + yan üzlər)
  GeoAcc.prototype.addPrism = function(poly, y0, y1, c, sec){
    var self = this, v0 = this.pos.length / 3, n = poly.length;
    if (n < 3) return;
    var cx = 0, cz = 0; poly.forEach(function(p){ cx += p.x; cz += p.z; }); cx /= n; cz /= n;
    function tri(a, b, c2, col, ex){
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c2[0] - a[0], vy = c2[1] - a[1], vz = c2[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nx * ex[0] + ny * ex[1] + nz * ex[2] < 0){ var t = b; b = c2; c2 = t; nx = -nx; ny = -ny; nz = -nz; }
      [a, b, c2].forEach(function(p){ self.pos.push(p[0], p[1], p[2]); self.nor.push(nx, ny, nz); self.col.push(col.r, col.g, col.b); });
    }
    for (var i = 1; i < n - 1; i++) tri([poly[0].x, y1, poly[0].z], [poly[i].x, y1, poly[i].z], [poly[i + 1].x, y1, poly[i + 1].z], c.top, [0, 1, 0]);
    for (var k = 0; k < n; k++){
      var a = poly[k], b = poly[(k + 1) % n];
      var mx = (a.x + b.x) / 2 - cx, mz = (a.z + b.z) / 2 - cz;
      var ex = [mx, 0, mz];
      var cutC = cutOfEdge(a, b, this._cuts);
      if (cutC){                                                                  // Subtract kənarı: kəsilmiş yerin divarı (platformanın tam qalınlığı), çuxura baxır → görünən boşluq qalmır
        var ccx = 0, ccz = 0; cutC.forEach(function(q){ ccx += q.x; ccz += q.z; }); ccx /= cutC.length; ccz /= cutC.length;
        var hx = [ccx - (a.x + b.x) / 2, 0, ccz - (a.z + b.z) / 2];
        tri([a.x, y1, a.z], [b.x, y1, b.z], [b.x, y0, b.z], c.side, hx);
        tri([a.x, y1, a.z], [b.x, y0, b.z], [a.x, y0, a.z], c.side, hx);
        continue;
      }
      var y0f = this.rs != null ? Math.max(y0, y1 - this.rs - 0.005) : y0;
      if (this.fd){
        var el = Math.hypot(mx, mz) || 1, dd = (mx * this.fd.x + mz * this.fd.z) / el;
        if (this.rb != null && dd < -0.5){                                                       // arxa qalxan üz
          var y0b = Math.max(y0, y1 - this.rb - 0.005);
          tri([a.x, y1, a.z], [b.x, y1, b.z], [b.x, y0b, b.z], c.side, ex);
          tri([a.x, y1, a.z], [b.x, y0b, b.z], [a.x, y0b, a.z], c.side, ex);
          continue;
        }
        if (dd < 0.5) continue;                                                                  // LOW-POLY: yalnız ön üz
      }
      var exr = ex;                                          // qalxan ön üz: normal tərsinə
      tri([a.x, y1, a.z], [b.x, y1, b.z], [b.x, y0f, b.z], c.side, exr);
      tri([a.x, y1, a.z], [b.x, y0f, b.z], [a.x, y0f, a.z], c.side, exr);
    }
    this.ranges.push({ v0: v0, v1: this.pos.length / 3, sec: sec == null ? -1 : sec });
  };
  // pillə bloku (çıxarılacaq sahələr varsa onlarsız): cuts = [[{x,z}]] (metr, plan)
  GeoAcc.prototype.addBoxCut = function(cx, cy, cz, w, h, d, rotY, c, sec, cuts){
    if (!cuts || !cuts.length) return this.addBox(cx, cy, cz, w, h, d, rotY, c, sec);
    var co = Math.cos(rotY), si = Math.sin(rotY), hx = w / 2, hz = d / 2;
    var A = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(function(q){ return { x: cx + q[0] * co + q[1] * si, z: cz - q[0] * si + q[1] * co }; });
    if (!anyCutTouches(polyBox(A), cuts)) return this.addBox(cx, cy, cz, w, h, d, rotY, c, sec);
    var self = this;
    self._cuts = cuts;
    cutPieces(A, cuts).forEach(function(P){ self.addPrism(P, cy - h / 2, cy + h / 2, c, sec); });
    self._cuts = null;
  };
  // əyri sıra zolağı: hər seqment (F/B kənarlar) ayrıca konveks dördbucaqlı kimi kəsilir
  GeoAcc.prototype.addStripCut = function(pts, ns, w, y0, y1, c, sec, cuts){
    if (!cuts || !cuts.length) return this.addStrip(pts, ns, w, y0, y1, c, sec);
    var hw = w / 2, all = [];
    pts.forEach(function(p){ all.push(p); });
    var gb = polyBox(all); gb.x0 -= hw; gb.x1 += hw; gb.z0 -= hw; gb.z1 += hw;
    if (!anyCutTouches(gb, cuts)) return this.addStrip(pts, ns, w, y0, y1, c, sec);
    var self = this;
    for (var k = 0; k < pts.length - 1; k++){
      var Q = [
        { x: pts[k].x + ns[k].x * hw, z: pts[k].z + ns[k].z * hw }, { x: pts[k + 1].x + ns[k + 1].x * hw, z: pts[k + 1].z + ns[k + 1].z * hw },
        { x: pts[k + 1].x - ns[k + 1].x * hw, z: pts[k + 1].z - ns[k + 1].z * hw }, { x: pts[k].x - ns[k].x * hw, z: pts[k].z - ns[k].z * hw }
      ];
      self._cuts = cuts;
      cutPieces(Q, cuts).forEach(function(P){ self.addPrism(P, y0, y1, c, sec); });
      self._cuts = null;
    }
  };
  GeoAcc.prototype.addBox = function(cx, cy, cz, w, h, d, rotY, c, sec){
    var rangeStart = this.pos.length / 3;
    var g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.rotateY(rotY);
    g.translate(cx, cy, cz);
    var p = g.attributes.position.array, n = g.attributes.normal.array;
    // üz sırası: +x, -x, +y, -y, +z, -z (hər biri 6 vertex)
    // LOW-POLY: yalnız üst (+y) və ön (-z, səhnəyə baxan) üz saxlanılır; yan / arxa / alt üzlər qurulmur
    var faceCols = [c.side, c.side, c.top, c.bottom, c.front, c.front], keepFace = [false, false, true, false, false, true];
    var yTopBox = cy + h / 2, yBotBox = cy - h / 2;
    if (this.rb != null) keepFace[4] = true;                                         // arxa qalxan üz (aşağı qonşu arxadadırsa)
    for (var v = 0; v < p.length / 3; v++){
      var fi = Math.min(5, Math.floor(v / 6));
      if (!keepFace[fi]) continue;
      var flip = false, vs = flip ? (v - v % 6 + [0, 2, 1, 3, 5, 4][v % 6]) : v;           // pillənin qalxan (ön) üzü: sarğı və normal tərsinə
      var py = p[vs * 3 + 1];
      if (fi === 5 && this.rs != null && py < yTopBox - 1e-6) py = Math.max(yBotBox, yTopBox - this.rs - 0.005);          // ön üz: yalnız pillənin öz hündürlüyü
      if (fi === 4 && py < yTopBox - 1e-6) py = Math.max(yBotBox, yTopBox - this.rb - 0.005);                              // arxa üz: yalnız pillənin öz hündürlüyü
      this.pos.push(p[vs * 3], py, p[vs * 3 + 2]); this.nor.push(flip ? -n[v * 3] : n[v * 3], flip ? -n[v * 3 + 1] : n[v * 3 + 1], flip ? -n[v * 3 + 2] : n[v * 3 + 2]);
      var fc = faceCols[fi]; this.col.push(fc.r, fc.g, fc.b);
    }
    g.dispose();
    this.ranges.push({ v0: rangeStart, v1: this.pos.length / 3, sec: sec == null ? -1 : sec });
  };

  // Əyri sıra üçün platforma zolağı: sıranın yerlərini izləyən zolaq (üst + ön/arxa üz + uc qapaqlar).
  // pts: [{x,z}] (metr), ns: hər nöqtədə "ön" (səhnəyə baxan) vahid normal, w: zolağın eni (sıra addımı), y0..y1: alt və üst.
  GeoAcc.prototype.addStrip = function(pts, ns, w, y0, y1, c, sec){
    var self = this, v0 = this.pos.length / 3, hw = w / 2, m = pts.length;
    var Fp = [], Bp = [];
    for (var i = 0; i < m; i++){
      Fp.push({ x: pts[i].x + ns[i].x * hw, z: pts[i].z + ns[i].z * hw });
      Bp.push({ x: pts[i].x - ns[i].x * hw, z: pts[i].z - ns[i].z * hw });
    }
    function tri(a, b, c2, col, ex){
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c2[0] - a[0], vy = c2[1] - a[1], vz = c2[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nx * ex[0] + ny * ex[1] + nz * ex[2] < 0){ var t = b; b = c2; c2 = t; nx = -nx; ny = -ny; nz = -nz; }
      [a, b, c2].forEach(function(p){ self.pos.push(p[0], p[1], p[2]); self.nor.push(nx, ny, nz); self.col.push(col.r, col.g, col.b); });
    }
    function quad(a, b, c2, d, col, ex){ tri(a, b, c2, col, ex); tri(a, c2, d, col, ex); }
    for (var k = 0; k < m - 1; k++){
      var f0 = [Fp[k].x, y1, Fp[k].z], f1 = [Fp[k + 1].x, y1, Fp[k + 1].z];
      var b0 = [Bp[k].x, y1, Bp[k].z], b1 = [Bp[k + 1].x, y1, Bp[k + 1].z];
      var f0d = [Fp[k].x, y0, Fp[k].z], f1d = [Fp[k + 1].x, y0, Fp[k + 1].z];
      var b0d = [Bp[k].x, y0, Bp[k].z], b1d = [Bp[k + 1].x, y0, Bp[k + 1].z];
      var nxm = (ns[k].x + ns[k + 1].x) / 2, nzm = (ns[k].z + ns[k + 1].z) / 2;
      quad(f0, f1, b1, b0, c.top, [0, 1, 0]);                       // LOW-POLY: yalnız üst + ön üz (arxa üz, yan qapaqlar və alt qurulmur)
      if (this.rs != null){ var yf = Math.max(y0, y1 - this.rs - 0.005); f0d[1] = yf; f1d[1] = yf; }          // yalnız pillənin öz pilləsi qədər ön üz
      quad(f0, f1, f1d, f0d, c.front, [nxm, 0, nzm]);
      if (this.rb != null){ var yb = Math.max(y0, y1 - this.rb - 0.005); b0d[1] = yb; b1d[1] = yb; quad(b0, b1, b1d, b0d, c.front, [-nxm, 0, -nzm]); }          // arxa qalxan üz
    }
    this.ranges.push({ v0: v0, v1: this.pos.length / 3, sec: sec == null ? -1 : sec });
  };
  // Platforma pilləsi: A (ön) və B (arxa) xətt arasında zolaq — üst + ön üz (yalnız pillənin ön tərəfi, yBot-dan yTop-a). Hər seqment öz eni ilə: xətlər paralel olmasa da uyğunlaşır.
  GeoAcc.prototype.addBand = function(A, B, yTop, yBot, c, sec){
    var self = this, v0 = this.pos.length / 3, m = Math.min(A.length, B.length);
    function tri(a, b, c2, col, ex){
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c2[0] - a[0], vy = c2[1] - a[1], vz = c2[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nx * ex[0] + ny * ex[1] + nz * ex[2] < 0){ var t = b; b = c2; c2 = t; nx = -nx; ny = -ny; nz = -nz; }
      [a, b, c2].forEach(function(p){ self.pos.push(p[0], p[1], p[2]); self.nor.push(nx, ny, nz); self.col.push(col.r, col.g, col.b); });
    }
    function quad(a, b, c2, d, col, ex){ tri(a, b, c2, col, ex); tri(a, c2, d, col, ex); }
    for (var k = 0; k < m - 1; k++){
      quad([A[k].x, yTop, A[k].z], [A[k + 1].x, yTop, A[k + 1].z], [B[k + 1].x, yTop, B[k + 1].z], [B[k].x, yTop, B[k].z], c.top, [0, 1, 0]);
      if (yTop - yBot > 1e-4){
        var ex = [A[k].x + A[k + 1].x - B[k].x - B[k + 1].x, 0, A[k].z + A[k + 1].z - B[k].z - B[k + 1].z];          // ön istiqamət: arxadan öngə
        quad([A[k].x, yTop, A[k].z], [A[k + 1].x, yTop, A[k + 1].z], [A[k + 1].x, yBot, A[k + 1].z], [A[k].x, yBot, A[k].z], c.front, ex);
      }
    }
    this.ranges.push({ v0: v0, v1: this.pos.length / 3, sec: sec == null ? -1 : sec });
  };
  GeoAcc.prototype.toMesh = function(texInfo){
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    var mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (texInfo && texInfo.tex && texInfo.id && window.Venue3DMat && Venue3DMat.isPbr(texInfo.id)){ mat = Venue3DMat.make(texInfo.id, { vertexColors: true }); }          // PBR (normal + roughness xəritələri)
    if (texInfo && texInfo.tex){                                                       // tekstura: metrlə təkrarlanır — üst üzlər (x, z), şaquli üzlər (üfüq, y); vertex rəngi tint kimi qalır
      var P = this.pos, N = this.nor, uv = new Float32Array(P.length / 3 * 2), tl = Math.max(0.05, texInfo.tile);
      for (var i = 0; i < P.length / 3; i++){
        var x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], ny = Math.abs(N[i * 3 + 1]);
        if (ny > 0.5){ uv[i * 2] = x / tl; uv[i * 2 + 1] = z / tl; }
        else { uv[i * 2] = (x * Math.abs(N[i * 3 + 2]) + z * Math.abs(N[i * 3])) / tl; uv[i * 2 + 1] = y / tl; }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); mat.map = texInfo.tex;
    }
    var mesh = new THREE.Mesh(g, mat);
    mesh.userData.ranges = this.ranges;
    mesh.userData.baseCol = new Float32Array(this.col);
    return mesh;
  };

  function shade(hex, k){
    var c = new THREE.Color(hex);
    return new THREE.Color(c.r * k, c.g * k, c.b * k);
  }

  // Kameranın hansı tərəfdən baxdığına görə divarlar: kamera divarın xaric tərəfindədirsə həmin divar gizlənir (daxildəki masa / yerlər görünsün)
  var _wv1 = null, _wv2 = null;
  function updateWalls(){
    var W = state.walls; if (!W || !W.length || !state.camera) return;
    if (!_wv1){ _wv1 = new THREE.Vector3(); _wv2 = new THREE.Vector3(); }
    var cam = state.camera.position, changed = false;
    for (var i = 0; i < W.length; i++){
      var w = W[i]; if (!w.grp.parent) continue;
      _wv1.copy(w.c); w.grp.localToWorld(_wv1);
      _wv2.copy(w.n).transformDirection(w.grp.matrixWorld);
      var hide = ((cam.x - _wv1.x) * _wv2.x + (cam.z - _wv1.z) * _wv2.z) > 0;
      if (w.mesh.visible === hide){ w.mesh.visible = !hide; changed = true; if (w.fx) for (var q = 0; q < w.fx.length; q++) w.fx[q].visible = !hide; if (w.cols) for (var q3 = 0; q3 < w.cols.length; q3++) w.cols[q3].visible = !hide; }
    }
    return changed;
  }
  // ---- Shape üzərində yazı (3D): üst səthdə canvas teksturalı düz lövhə, 2D-dəki mətnin eyni nisbəti ----
  function buildShapeText(sh, c3, topY, m, root){
    var T0 = sh.text, wpx = sh.type === 'circle' ? sh.r * 2 : sh.w, hpx = sh.type === 'circle' ? sh.r * 2 : sh.h; if (!(wpx > 0 && hpx > 0)) return;
    var cw, ch; if (wpx >= hpx){ cw = 1024; ch = Math.max(32, Math.round(1024 * hpx / wpx)); } else { ch = 1024; cw = Math.max(32, Math.round(1024 * wpx / hpx)); }
    var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; var c = cv.getContext('2d');
    var fpx = Math.max(8, T0.size * cw / wpx), lines = String(T0.s).split('\n'), lh = fpx * 1.15;
    c.fillStyle = T0.color || '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold ' + fpx + 'px Arial, sans-serif';
    for (var i = 0; i < lines.length; i++) c.fillText(lines[i], cw / 2, ch / 2 + (i - (lines.length - 1) / 2) * lh);
    var tex = new THREE.CanvasTexture(cv); tex.needsUpdate = true; (state.textTex = state.textTex || []).push(tex);
    var geo = new THREE.PlaneGeometry(wpx * m, hpx * m); geo.rotateX(-Math.PI / 2);
    var mt = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    var mesh = new THREE.Mesh(geo, mt); mesh.raycast = function(){}; mesh.renderOrder = 7; mesh.userData.noShadow = true;
    var g = new THREE.Group(); g.position.set(c3.x, topY, c3.z); g.rotation.y = (sh.type !== 'circle' && sh.rot) ? -sh.rot : 0; g.add(mesh); root.add(g);
  }

  // ---- Tamaşaçı siluetləri (GA üzərində): 2D insan siluetləri (SketchUp-dakı "face-me" insan kimi, həmişə kameraya dönük), tək InstancedMesh, yalnız GA seçiləndə görünür ----
  var _silTex = null;
  function silhouetteTexture(){
    if (_silTex) return _silTex;
    // çox sadə siluetlər (baş + gövdə + qollar): konsert izdihamı — durmuş, hər iki əl yuxarıda, bir əl yuxarıda
    var cv = document.createElement('canvas'); cv.width = 288; cv.height = 256; var c = cv.getContext('2d'); c.fillStyle = '#ffffff'; c.strokeStyle = '#ffffff'; c.lineCap = 'round';
    function head(ox, y){ c.beginPath(); c.arc(ox + 48, y, 14, 0, 6.2832); c.fill(); }
    function body(ox, x0, x1, y0){ var r = (x1 - x0) / 2; c.beginPath(); c.moveTo(ox + x0, y0 + r); c.arc(ox + x0 + r, y0 + r, r, Math.PI, 0); c.lineTo(ox + x1 - 7, 252); c.lineTo(ox + x0 + 7, 252); c.closePath(); c.fill(); }
    function arm(ox, x0, y0, x1, y1){ c.lineWidth = 12; c.beginPath(); c.moveTo(ox + x0, y0); c.lineTo(ox + x1, y1); c.stroke(); }
    body(0, 27, 69, 48); head(0, 30);                                                       // 0: durmuş
    body(96, 30, 66, 74); head(96, 56); arm(96, 33, 84, 14, 14); arm(96, 63, 84, 82, 14);     // 1: iki əl yuxarı
    body(192, 28, 68, 74); head(192, 56); arm(192, 66, 84, 78, 10); arm(192, 30, 90, 22, 150);  // 2: bir əl yuxarı
    var tex = new THREE.CanvasTexture(cv); tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    _silTex = tex; return tex;
  }
  var CROWD_VS = 'attribute float aTone; attribute float aVar; varying vec2 vUv; varying float vTone; void main(){ vec4 base = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float sx = length(instanceMatrix[0].xyz); float sy = length(instanceMatrix[1].xyz); vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); right = normalize(vec3(right.x, 0.0, right.z)); vec3 wp = base.xyz + right * position.x * sx + vec3(0.0, 1.0, 0.0) * position.y * sy; vUv = vec2((uv.x + aVar) / 3.0, uv.y); vTone = aTone; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); }';
  var CROWD_FS = 'uniform sampler2D uMap; uniform float uOpacity; varying vec2 vUv; varying float vTone; void main(){ vec4 t = texture2D(uMap, vUv); float a = smoothstep(0.3, 0.7, t.a); a *= smoothstep(0.0, 0.22, vUv.y); if (a < 0.02) discard; vec3 col = mix(vec3(0.05, 0.055, 0.075), vec3(0.16, 0.17, 0.21), vTone); gl_FragColor = vec4(col, a * uOpacity); }';          // sadə düz siluet, 50% şəffaflıq
  function seededRand(seed){ var h = 2166136261; String(seed).split('').forEach(function(ch){ h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; }); return function(){ h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; }; }
  function buildCrowd(sh, c3, topY, m, root){
    var W = sh.w * m - 0.8, D = sh.h * m - 0.8; if (W < 1 || D < 1) return;
    var n = Math.max(10, Math.min(4000, sh.crowd.n | 0)), cap = Math.floor(W * D / 0.3); n = Math.min(n, Math.max(10, cap));
    var size = Math.max(0.4, Math.min(3, sh.crowd.size || 1)), hh = 1.75 * size, ww = hh * 0.38;
    var cols = Math.max(1, Math.ceil(Math.sqrt(n * W / D))), rows = Math.max(1, Math.ceil(n / cols)), cw = W / cols, cd = D / rows;
    var rnd = seededRand(sh.crowd.seed || 'ga'), idx = [], i;
    for (i = 0; i < cols * rows; i++) idx.push(i);
    for (i = idx.length - 1; i > 0; i--){ var j = Math.floor(rnd() * (i + 1)), t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    var geo = new THREE.PlaneGeometry(1, 1); geo.translate(0, 0.5, 0);
    var tone = new Float32Array(n), vr = new Float32Array(n);
    var mat = new THREE.ShaderMaterial({ uniforms: { uMap: { value: silhouetteTexture() }, uOpacity: { value: 0.5 } }, vertexShader: CROWD_VS, fragmentShader: CROWD_FS, transparent: true, depthWrite: false });
    var im = new THREE.InstancedMesh(geo, mat, n), d = new THREE.Object3D();
    for (i = 0; i < n; i++){
      var cell = idx[i], cx = cell % cols, cz = (cell / cols) | 0, sc = 0.9 + rnd() * 0.22;
      d.position.set(-W / 2 + (cx + 0.5 + (rnd() - 0.5) * 0.7) * cw, 0, -D / 2 + (cz + 0.5 + (rnd() - 0.5) * 0.7) * cd);
      d.rotation.set(0, 0, 0); d.scale.set(ww * sc, hh * sc * (0.96 + rnd() * 0.1), 1); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      tone[i] = rnd(); vr[i] = Math.floor(rnd() * 3);
    }
    geo.setAttribute('aTone', new THREE.InstancedBufferAttribute(tone, 1)); geo.setAttribute('aVar', new THREE.InstancedBufferAttribute(vr, 1));
    im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.raycast = function(){}; im.userData.noShadow = true; im.renderOrder = 6;
    var g = new THREE.Group(); g.position.set(c3.x, topY, c3.z); g.rotation.y = sh.rot ? -sh.rot : 0; g.add(im); g.visible = false; root.add(g);   // yalnız GA seçiləndə görünür
    (state.crowds = state.crowds || []).push({ id: sh.ga.id, grp: g });
  }
  function updateCrowds(){
    var L = state.crowds || [], sel = state.crowdSel2D || {};
    for (var i = 0; i < L.length; i++) L[i].grp.visible = (state.gaSelId === L[i].id) || !!sel[L[i].id];
    requestRender();
  }

  // ---- Dam: az poliqonlu frame (bir InstancedMesh) + örtük paneli; düz və ya ortadan maili (gable) ----
  function buildRoofGroup(sh, c3, baseY, m, root, bounds, platTop){
    var r = sh.roof; if (!r) return;
    var circ = sh.type === 'circle';
    var Wm = circ ? sh.r * m * 2 : sh.w * m, Dm = circ ? sh.r * m * 2 : sh.h * m;
    var over = Math.max(0, r.over || 0), hx = Wm / 2 + over, hz = Dm / 2 + over;
    var h0 = Math.max(1, r.h || 4), rise = Math.max(0.3, r.rise || 2.5), gable = r.type === 'gable' && !circ;
    var grp = new THREE.Group(); grp.position.set(c3.x, baseY, c3.z); if (!circ) grp.rotation.y = sh.rot ? -sh.rot : 0;
    var mem = [], T0 = 0.14;
    function add(ax, ay, az, bx, by, bz, t){ mem.push([ax, ay, az, bx, by, bz, t || T0]); }
    var ents = [], cover = null, covers = [], layout = { kind: circ ? 'circle' : (gable ? 'gable' : 'flat'), hx: hx, hz: hz, h0: h0, rise: rise, alongX: true, La: hx, Sb: hz, top: platTop || 0.5 };
    var coverMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(r.color || '#4a505c').lerp(new THREE.Color('#1c1f24'), 0.35), side: THREE.DoubleSide });          // işıqlandırma təsir edir
    var noPick = function(o){ o.raycast = function(){}; return o; };
    if (circ){
      var R0 = hx, N = 16, i;
      for (i = 0; i < N; i++){ var a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2; add(Math.cos(a0) * R0, h0, Math.sin(a0) * R0, Math.cos(a1) * R0, h0, Math.sin(a1) * R0); }
      for (i = 0; i < 8; i++){ var as = i / 8 * Math.PI * 2; add(0, h0, 0, Math.cos(as) * R0, h0, Math.sin(as) * R0, 0.12); }
      for (i = 0; i < 8; i++){ var b0 = i / 8 * Math.PI * 2, b1 = (i + 1) / 8 * Math.PI * 2; add(Math.cos(b0) * R0 * 0.5, h0, Math.sin(b0) * R0 * 0.5, Math.cos(b1) * R0 * 0.5, h0, Math.sin(b1) * R0 * 0.5, 0.1); }
      if (r.cover){ var cg = new THREE.CircleGeometry(R0, 24); cg.rotateX(-Math.PI / 2); cover = noPick(new THREE.Mesh(cg, coverMat)); cover.position.set(0, h0 + 0.07, 0); grp.add(cover); }
      ents.push({ c: new THREE.Vector3(0, h0, 0), n: new THREE.Vector3(0, 1, 0), mesh: cover });
    } else if (!gable){
      add(-hx, h0, -hz, hx, h0, -hz); add(-hx, h0, hz, hx, h0, hz); add(-hx, h0, -hz, -hx, h0, hz); add(hx, h0, -hz, hx, h0, hz);
      var nx = Math.max(1, Math.round(Wm / 3)), nz = Math.max(1, Math.round(Dm / 4)), k;
      for (k = 1; k < nx; k++){ var xx = -hx + k / nx * hx * 2; add(xx, h0, -hz, xx, h0, hz, 0.12); }
      for (k = 1; k < nz; k++){ var zz = -hz + k / nz * hz * 2; add(-hx, h0, zz, hx, h0, zz, 0.1); }
      if (r.cover){ var fg = new THREE.PlaneGeometry(hx * 2, hz * 2); fg.rotateX(-Math.PI / 2); cover = noPick(new THREE.Mesh(fg, coverMat)); cover.position.set(0, h0 + 0.08, 0); grp.add(cover); }
      ents.push({ c: new THREE.Vector3(0, h0, 0), n: new THREE.Vector3(0, 1, 0), mesh: cover });
    } else {
      var alongX = r.dir === 'x' ? true : (r.dir === 'z' ? false : Wm >= Dm), La = alongX ? hx : hz, Sb = alongX ? hz : hx; layout.alongX = alongX; layout.La = La; layout.Sb = Sb;
      var P = function(u, y, v){ return alongX ? [u, y, v] : [v, y, u]; };            // u = ridge boyunca, v = ridge-ə perpendikulyar
      var seg = function(u0, y0, v0, u1, y1, v1, t){ var p = P(u0, y0, v0), q = P(u1, y1, v1); add(p[0], p[1], p[2], q[0], q[1], q[2], t); };
      seg(-La, h0, -Sb, La, h0, -Sb); seg(-La, h0, Sb, La, h0, Sb);                    // saçaq tirləri
      seg(-La, h0, -Sb, -La, h0, Sb); seg(La, h0, -Sb, La, h0, Sb);                    // gable uc tirləri
      seg(-La, h0 + rise, 0, La, h0 + rise, 0, 0.18);                                 // ridge
      var tieY = Math.max(h0, Math.min(h0 + rise - 0.3, r.tie > 0 ? r.tie : h0)), sT = Sb * (1 - (tieY - h0) / rise);          // fermanın alt tiri: hündürlüyü təyin olunur (saçaqdan çərpələngə qədər)
      var nr = Math.max(2, Math.round(La * 2 / 2.5)), j;
      for (j = 0; j <= nr; j++){
        var u = -La + j / nr * La * 2;
        seg(u, h0, Sb, u, h0 + rise, 0, 0.12); seg(u, h0, -Sb, u, h0 + rise, 0, 0.12);   // çəpərlər (rafters)
        if (j % 2 === 0){ seg(u, tieY, -sT, u, tieY, sT, 0.1); seg(u, tieY, 0, u, h0 + rise, 0, 0.1); }      // fermanın alt tiri + orta dayaq
      }
      seg(-La, h0 + rise / 2, Sb / 2, La, h0 + rise / 2, Sb / 2, 0.1); seg(-La, h0 + rise / 2, -Sb / 2, La, h0 + rise / 2, -Sb / 2, 0.1);     // purlin-lər
      var Ls = Math.hypot(Sb, rise);
      [1, -1].forEach(function(sg){
        var mk = null;
        if (r.cover){
          var p0 = P(-La, h0 + 0.05, sg * Sb), p1 = P(La, h0 + 0.05, sg * Sb), p2 = P(La, h0 + rise + 0.05, 0), p3 = P(-La, h0 + rise + 0.05, 0);
          var bg = new THREE.BufferGeometry();
          bg.setAttribute('position', new THREE.Float32BufferAttribute([].concat(p0, p1, p2, p3), 3)); bg.setIndex([0, 1, 2, 0, 2, 3]); bg.computeVertexNormals();
          mk = noPick(new THREE.Mesh(bg, coverMat)); grp.add(mk);
        }
        var cc = P(0, h0 + rise / 2, sg * Sb / 2), nn = alongX ? [0, Sb / Ls, sg * rise / Ls] : [sg * rise / Ls, Sb / Ls, 0];
        ents.push({ c: new THREE.Vector3(cc[0], cc[1], cc[2]), n: new THREE.Vector3(nn[0], nn[1], nn[2]), mesh: mk });
      });
    }
    var frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: new THREE.Color(r.color || '#4a505c') }), mem.length);
    var d = new THREE.Object3D(), a = new THREE.Vector3(), b = new THREE.Vector3();
    mem.forEach(function(e, i2){
      a.set(e[0], e[1], e[2]); b.set(e[3], e[4], e[5]); var len = Math.max(0.05, a.distanceTo(b));
      d.position.copy(a).add(b).multiplyScalar(0.5);
      d.lookAt(d.position.x + (b.x - a.x), d.position.y + (b.y - a.y), d.position.z + (b.z - a.z)); d.scale.set(e[6], e[6], len); d.updateMatrix(); frame.setMatrixAt(i2, d.matrix);
    });
    frame.instanceMatrix.needsUpdate = true; frame.frustumCulled = false; noPick(frame); grp.add(frame);
    root.add(grp); grp.updateMatrixWorld(true);
    state.roofs.push({ grp: grp, ents: ents, frame: frame, layout: layout, fx: [] });
    if (bounds) bounds.expandByPoint(new THREE.Vector3(c3.x, baseY + h0 + (gable ? rise : 0.2), c3.z));
  }
  // Səhnə arxadan baxılanda gizlənir (kamera səhnənin arxa tərəfindədirsə): səhnə görünüşü bağlamasın
  function updateStageHide(){
    var AR = state.assetsRoot; if (!AR || !state.camera) return;
    var cam = state.camera.position;
    for (var i = 0; i < AR.children.length; i++){
      var w = AR.children[i], t = w.userData && w.userData.assetType;
      if (t !== 'stage' && t !== 'stage-svg') continue;
      var fp = w.userData.fp || [20, 10], ry = w.rotation.y, fx = -Math.sin(ry), fz = -Math.cos(ry);
      var behind = ((cam.x - w.position.x) * fx + (cam.z - w.position.z) * fz) < -(fp[1] * Math.abs(w.scale.z) * 0.5);
      var vis = !w.userData.h3 && !behind;
      if (w.visible !== vis) w.visible = vis;
    }
  }
  var _rv1 = null, _rv2 = null;
  function updateRoofs(){
    var Rf = state.roofs; if (!Rf || !Rf.length || !state.camera) return false;
    if (!_rv1){ _rv1 = new THREE.Vector3(); _rv2 = new THREE.Vector3(); }
    var cam = state.camera.position, changed = false;
    for (var i = 0; i < Rf.length; i++){
      var r = Rf[i]; if (!r.grp.parent) continue;
      var hidden = 0;
      for (var k = 0; k < r.ents.length; k++){
        var e = r.ents[k];
        _rv1.copy(e.c); r.grp.localToWorld(_rv1); _rv2.copy(e.n).transformDirection(r.grp.matrixWorld);
        var hide = ((cam.x - _rv1.x) * _rv2.x + (cam.y - _rv1.y) * _rv2.y + (cam.z - _rv1.z) * _rv2.z) > 0;        // kamera damın xarici tərəfindədir (yuxarıdan / kənardan)
        if (hide) hidden++;
        if (e.mesh && e.mesh.visible === hide){ e.mesh.visible = !hide; changed = true; }
      }
      var fh = hidden >= r.ents.length;                                         // bütün tərəflər gizlidirsə frame də gizlənir
      if (r.frame.visible === fh){ r.frame.visible = !fh; changed = true; if (r.fx) for (var q2 = 0; q2 < r.fx.length; q2++) r.fx[q2].visible = !fh; }          // damdakı spotlar da dam gizlənəndə gizlənir
    }
    return changed;
  }
  function disposeDynamic(){
    if (!state.dynamic) return;
    state.scene.remove(state.dynamic);
    state.dynamic.traverse(function(o){
      if (o.geometry && (!o.userData.shared || o.userData.ownGeometry)) o.geometry.dispose();
      if (o.material && !o.userData.shared){
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(mt){ mt.dispose(); });
      }
    });
    state.dynamic = null;
  }

  // asset-lərin ən uzaq nöqtəsinə qədər məsafəni nəzərə alan radius (duman / yer üçün)
  function assetAwareRadius(ctr, vR){
    var ab = window.Venue3DAssets && Venue3DAssets.bounds ? Venue3DAssets.bounds() : null;
    if (!ab) return vR;
    var far = 0;
    [ab.min.x, ab.max.x].forEach(function(x){ [ab.min.z, ab.max.z].forEach(function(z){ far = Math.max(far, Math.hypot(x - ctr.x, z - ctr.z)); }); });
    return Math.max(vR, far * 0.9);
  }
  function refreshFog(){
    if (!state.scene || !state.scene.fog || !state.lastBounds) return;
    var vR = assetAwareRadius(state.lastBounds.center, state.baseR || 10);
    state.scene.fog.near = vR * 5; state.scene.fog.far = vR * 14 + 40;
    if (window.Venue3DFx) Venue3DFx.afterFog();
    requestRender();
  }

  // ---- Əsas giriş ----
  // lite = true: yalnız 2D-nin ehtiyacı olan nəticələr hesablanır (ölçü miqyası, sıra miqyası, sektor layout-u, platformanın 2D əksi).
  // WebGL lazım deyil; oturacaq / masa / shape mesh-ləri, pillə həndəsəsi və mətn teksturaları qurulmur — 3D bağlı olanda 2D yüngül işləsin.
  function update(data, lite){
    if (!lite){
      if (!state.renderer) return;
      if (!state.seatReady){ state.pendingData = data; return; }
      state.pendingData = null;
      state.lastData = data;
    }
    if (!lite){
    // oturacaq modeli (istifadəçi seçimi): 'fbx' (standart) və ya 'glb' (Seat_1)
    var modelKey = data.seatModel === 'glb' ? 'glb' : 'fbx';
    if (modelKey === 'glb' && !state.models.glb && !state.glbFailed){
      loadGlbModel(function(){ if (state.lastData) update(state.lastData); });
    }
    var mdl = state.models[modelKey] || state.models.fbx;
    state.seatParts = mdl ? mdl.parts : null;
    state.seatFrontYaw = mdl ? (mdl.frontYaw || 0) : 0;
    state.activeModelKey = state.models[modelKey] ? modelKey : 'fbx';
    // masa modeli: 'proc' (standart) və ya 'glb' (Table.glb)
    if (data.tableModel === 'glb' && !state.models.tableGlb && !state.tableGlbFailed){
      loadTableGlb(function(){ if (state.lastData) update(state.lastData); });
    }
    var useTableGlb = data.tableModel === 'glb' && !!state.models.tableGlb;
    state.activeTableModel = useTableGlb ? 'glb' : 'proc';
    if (window.Venue3DMotion) Venue3DMotion.disposeAllPins();
    disposeDynamic();
    (state.textTex || []).forEach(function(t){ t.dispose(); }); state.textTex = [];
    state.treadMeshes = [];
    state.planMap = null;                         // 3D hərəkətini 2D vahidlərinə çevirmək üçün (sıra məsafəsi miqyası)
    state.zoneList = []; state.zoneMeshes = [];  // görünməz SELECTOR zonaları: uzaqdan klik = həmin sektora / zonaya yaxınlaşma
    state.gaList = []; state.gaMeshes = [];       // General Admission zonaları (klik: perimetr boyunca işıq effekti)
    state.crowds = [];                            // GA siluetləri (yalnız seçilmiş GA-da görünür)
    state.roofs = [];                             // shape damları: kamera yuxarıdan / xaricdən baxanda gizlədilir
    state.walls = [];                             // shape divarları: kameraya baxan tərəf gizlədilir
    state.tableLabels = [];                       // masa nömrələri (masanın mərkəzində, venue3d-motion.js göstərir)
    }
    state.planMap = null;
    var sections = [];

    var root = new THREE.Group();
    if (!lite){ state.dynamic = root; state.scene.add(root); }

    var allSectors = [];
    data.floors.forEach(function(f){ f.sectors.forEach(function(s){ allSectors.push(s); }); });
    var m = calibrateUnitToMetre(allSectors);
    if (data._rowScale == null) data._rowScale = autoRowScale(allSectors, m);      // sıralar 2D-də sıxdırsa 3D-də açılır (bir dəfə hesablanır, data ilə saxlanır)
    ROW_PITCH_SCALE = data._rowScale;
    var platFoot = {}; state.platFoot = platFoot;               // sektor indeksi -> [pillə çoxbucaqlıları] (plan vahidi, 2D-də platformanın əksi üçün)
    // 2D platforma əksi: 3D-də sıralar açılıbsa (ROW_PITCH_SCALE) nöqtə 2D plana geri sıxılır — platforma 2D-də sektorun öz sıralarına düşür
    var footMaps = {};
    function footAdd(si, pts){
      var rm = footMaps[si];
      (platFoot[si] = platFoot[si] || []).push(pts.map(function(p){
        var x = p.x / m, y = p.z / m;
        if (rm && rm.k1){
          var d = -(x * rm.fx + y * rm.fy), d0 = rm.frontD + (d - rm.frontD) / (1 + rm.k1), dl = d - d0;
          x += rm.fx * dl; y += rm.fy * dl;
        }
        return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
      }));
    }
    function footStrip(si, pts, ns, w){
      var hw = w / 2, F = [], B = [];
      for (var i = 0; i < pts.length; i++){ F.push({ x: pts[i].x + ns[i].x * hw, z: pts[i].z + ns[i].z * hw }); B.push({ x: pts[i].x - ns[i].x * hw, z: pts[i].z - ns[i].z * hw }); }
      footAdd(si, F.concat(B.reverse()));
    }
    // oturacağın 3D eni = 2D dairənin diametri (2D dairə = 3D oturacaq): ölçü miqyası (m) ilə eyni vahid
    // Hər oturacaq / stul öz 2D dairəsinə görə ölçülür (seatKOf); state.seatK = median (POS export-u üçün tək miqyas)
    function seatKOf(r){ return Math.max(0.25, Math.min(2, 2 * r * m / SEAT_WIDTH_M)); }
    var rList = [];
    allSectors.forEach(function(s){ s.rows.forEach(function(rw){ rw.seats.forEach(function(st){ if (st.r > 0) rList.push(st.r); }); }); });
    data.floors.forEach(function(f){ (f.tables || []).forEach(function(t){ (t.chairs || []).forEach(function(ch){ if (ch.r > 0) rList.push(ch.r); }); }); });
    state.seatK = rList.length ? seatKOf(median(rList)) : 1;
    // 3D oturacaq ölçüsü = yan-yana iki yerin 2D məsafəsi: oturacaq bu aralığı doldurur (qolçaqlar qonşu ilə demək olar toxunur).
    // Dərinlik pillənin (sıra addımının) enini keçmir. Tək yer / qonşusuz: 2D dairəyə görə (seatKOf).
    var SEAT_FILL = 0.97, ROW_SEAT_FILL = 0.99, SEAT_DEPTH_FILL = 0.92, SEAT_MAX_W = 0.60;   // ROW_SEAT_FILL: sıralı yerlərdə oturacaq aralığın 99%-ni tutur (qolçaqlar qonşu ilə toxunur, boşluq qalmır)
    function seatKByPitch(s, list, rowDepthM, fill){
      var sw = (state.seatSize && state.seatSize.x) || SEAT_WIDTH_M, sd = (state.seatSize && state.seatSize.z) || SEAT_WIDTH_M;
      var best = Infinity;
      for (var i = 0; i < list.length; i++){ var q = list[i]; if (q === s) continue; var d = Math.hypot(q.x - s.x, q.y - s.y); if (d > 0.01 && d < best) best = d; }
      if (!isFinite(best) || best * m > 1.5) return s.r > 0 ? seatKOf(s.r) : state.seatK;      // qonşu yoxdur və ya çox uzaqdadır
      var k = Math.max(0.25, Math.min(SEAT_MAX_W / sw, best * m * (fill || SEAT_FILL) / sw));   // en (və hündürlük): yan-yana məsafəni doldurur; real oturacaq eni ~0.56 m-dən böyük olmur
      // dərinlik ayrıca: sıra addımına sığmırsa yalnız dərinlik sıxılır (en dəyişmir — yanlarda boşluq qalmasın), ən azı enin 60%-i
      var kz = k;
      if (rowDepthM > 0.05) kz = Math.max(k * 0.6, Math.min(k, rowDepthM * SEAT_DEPTH_FILL / sd));
      s.__kz = kz;
      return k;
    }

    var seatInstances = [];   // {x,y,z,yaw,color}
    var bounds = new THREE.Box3();
    var info = { sectors: 0, seats: 0, tables: 0, chairs: 0, flat: false, hasStage: !!data.stage, notes: [], layout: [] };

    // səhnə (yer səviyyəsi)
    var stage = null;
    if (data.stage){
      stage = { pts: data.stage.pts, baseY: 0 };
    }
    var focalExp = data.focal || null;
    var confident = !!stage;   // meyl/hündürlük/seat koordinatları yalnız səhnəyə görədir; fokus nöqtəsi buna təsir etmir
    if (!confident) info.flat = true;
    info.hasFocal = !!focalExp;
    info.seatModel = state.activeModelKey || 'fbx';

    // 2D (x,y) -> 3D (x*m, ?, y*m)
    function W(p){ return { x: p.x * m, z: p.y * m }; }

    var focal2D = stage ? centroidOf(stage.pts) : null;          // seat istiqaməti: səhnəyə
    var viewFocal = focalExp || focal2D;                          // oturacaq görünüşü: fokus nöqtəsinə
    state.focal3 = viewFocal ? new THREE.Vector3(viewFocal.x * m, STAGE_DECK, viewFocal.y * m) : null;
    if (!lite) state.stageInfo = null;

    // Sıralar arası məsafənin artırılması BÜTÜN planda eyni oxla tətbiq olunur: sektorlar, masalar, shape-lər və səhnə arasındakı boşluqlar
    // da eyni nisbətdə böyüyür (2D ilə 3D proporsional üst-üstə düşür). Sektorların istiqaməti uyğun gəlmirsə, hər sektor ayrıca (layoutFloor-da).
    if (!data._pitchScaled && ROW_PITCH_SCALE !== 1){
      data._pitchScaled = true;
      var stPoly = stage ? stage.pts : null, fcl = focal2D || { x: 0, y: -1e6 };
      var allSec = [];
      data.floors.forEach(function(fl){ fl.sectors.forEach(function(sc){ if (sc.rows.some(function(rw){ return rw.seats.length; })) allSec.push(sc); }); });
      if (allSec.length){
        var ans = allSec.map(function(sc){ return analyseSection(sc, stPoly, fcl, m, !focal2D && !stPoly); });
        var Fx = 0, Fy = 0;
        ans.forEach(function(a){ Fx += a.facing.x; Fy += a.facing.y; });
        var Fl = Math.hypot(Fx, Fy) || 1; Fx /= Fl; Fy /= Fl;
        var aligned = Fl > 1e-6 && ans.every(function(a){ return a.facing.x * Fx + a.facing.y * Fy > 0.85; });
        if (aligned){
          var k1 = ROW_PITCH_SCALE - 1, dMin = Infinity;
          ans.forEach(function(a){ a.all.forEach(function(p){ dMin = Math.min(dMin, -(p.x * Fx + p.y * Fy)); }); });
          state.planMap = { Fx: Fx, Fy: Fy, k1: k1, dMin: dMin };
          var delta = function(p){ return (-(p.x * Fx + p.y * Fy) - dMin) * k1; };
          var shiftP = function(p, dl){ p.x -= Fx * dl; p.y -= Fy * dl; };
          allSec.forEach(function(sc){
            sc.rows.forEach(function(rw){                         // sıra bütöv sürüşür: sıra içində yerlər arası məsafə dəyişmir
              if (!rw.seats.length) return;
              var cx = 0, cy = 0; rw.seats.forEach(function(p){ cx += p.x; cy += p.y; });
              var dl = delta({ x: cx / rw.seats.length, y: cy / rw.seats.length });
              rw.seats.forEach(function(p){ shiftP(p, dl); });
              if (rw.gaps) rw.gaps.forEach(function(p){ shiftP(p, dl); });
            });
            if (sc.selPts) sc.selPts.forEach(function(p){ shiftP(p, delta(p)); });
            if (sc.selPoly) sc.selPoly.forEach(function(p){ shiftP(p, delta(p)); });
            if (sc.customPlat) sc.customPlat.forEach(function(p){ shiftP(p, delta(p)); });
            if (sc.customPlatB) sc.customPlatB.forEach(function(p){ shiftP(p, delta(p)); });
            sc._rowScaled = true;
            sc._rowMap = { fx: Fx, fy: Fy, frontD: dMin, k1: k1 };          // 2D əks üçün tərs çevirmə (footAdd)
          });
          data.floors.forEach(function(fl){
            (fl.tables || []).forEach(function(t){                  // masa: mərkəz depth-ə görə sürüşür, ölçüsü və stulların nisbi yeri dəyişmir
              var dl = delta({ x: t.cx, y: t.cy });
              t.cx -= Fx * dl; t.cy -= Fy * dl;
              (t.chairs || []).forEach(function(c){ shiftP(c, dl); });
            });
            (fl.shapes || []).forEach(function(sh){
              var dl = delta({ x: sh.cx, y: sh.cy });
              sh.cx -= Fx * dl; sh.cy -= Fy * dl;
              if (sh.pts) sh.pts.forEach(function(p){ shiftP(p, dl); });
            });
            (fl.cuts || []).forEach(function(poly){ poly.forEach(function(p){ shiftP(p, delta(p)); }); });
            (fl.rails || []).forEach(function(rl){ rl.pts.forEach(function(p){ shiftP(p, delta(p)); }); });          // handrail-lər də eyni sürüşməyə uğrayır         // Subtract sahələri də eyni sürüşməyə uğrayır
          });
          if (stage){
            var sc0 = centroidOf(stage.pts), dls = delta(sc0);       // səhnə də eyni məsafə qədər sürüşür (ölçüsü saxlanılır)
            stage.pts.forEach(function(p){ shiftP(p, dls); });
            focal2D = centroidOf(stage.pts);
            viewFocal = focalExp || focal2D;
            state.focal3 = viewFocal ? new THREE.Vector3(viewFocal.x * m, STAGE_DECK, viewFocal.y * m) : null;
          }
          if (focalExp){ var dlf = delta(focalExp); shiftP(focalExp, dlf); state.focal3 = new THREE.Vector3(focalExp.x * m, STAGE_DECK, focalExp.y * m); }
        }
      }
    }

    data.floors.forEach(function(f, fi){
      var floor = { baseY: f.baseY, sectors: f.sectors };
      var layouts = layoutFloor(floor, stage, null, m, confident);
      var treadAcc = new GeoAcc();
      var cutsW = (f.cuts || []).map(function(poly){ var arr = poly.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }); arr.targets = poly.targets || null; return arr; });          // Subtract: platformadan çıxarılacaq sahələr (metr)
      var floorMin = { x: Infinity, z: Infinity }, floorMax = { x: -Infinity, z: -Infinity };

      layouts.forEach(function(L){
        info.sectors++;
        var tan = Math.tan(L.rake * RAD);
        var perp = { x: -L.facing.y, y: L.facing.x };
        var rotY = Math.atan2(-perp.y, perp.x);
        var cols = L.sec.color || '#eb5757';
        var gMat = state.lastData && state.lastData.mat, gPlatTex = (gMat && gMat.platTex && window.Venue3DMat && Venue3DMat.has(gMat.platTex)) ? gMat.platTex : '';
        var treadHex = L.sec.platformColor ? new THREE.Color(L.sec.platformColor) : (gMat && gMat.plat ? new THREE.Color(gMat.plat) : new THREE.Color(gPlatTex ? '#ffffff' : '#b1b5be'));          // istifadəçinin seçdiyi platforma rəngi (yoxdursa standart)
        var cc = {
          top: treadHex.clone(),
          front: shade(treadHex, 0.72), back: shade(treadHex, 0.6),
          side: shade(treadHex, 0.58), bottom: shade(treadHex, 0.4)
        };
        var customBaseB = (L.sec.customPlatB && L.sec.customPlatB.length >= 2) ? L.sec.customPlatB.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }) : null;          // arxa xətt
        var customBase = (L.sec.customPlat && L.sec.customPlat.length >= 2) ? L.sec.customPlat.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }) : null;          // əl ilə çəkilmiş platforma ön xətti
        var poly3Sec = L.sec.selPoly ? L.sec.selPoly.map(function(p){ return W(p); }) : null;
        var cutsHere = cutsW.filter(function(c){ return !c.targets || c.targets.indexOf(L.sec.id) >= 0; });          // Subtract yalnız təyin edildiyi platformalara təsir edir
        var secIdx = sections.length;
        footMaps[secIdx] = L.sec._rowMap || null;
        treadAcc.fd = { x: L.facing.x, z: L.facing.y };
        var secObj = { id: L.sec.id, floor: fi, pts: [], center: new THREE.Vector3(), radius: 1, rows: [], leftMid: new THREE.Vector3(), rightMid: new THREE.Vector3(), facing: new THREE.Vector3(L.facing.x, 0, L.facing.y),
          zoneQuad: L.sec.selQuad ? L.sec.selQuad.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }) : null };
        sections.push(secObj);
        info.layout.push({ id: L.sec.id, height: +(L.height - f.baseY).toFixed(2), rake: +L.rake.toFixed(1), level: L.level, surface: L.surface });

        var steps = L.steps;
        // Sıxılmış sıra aralıqları: yalnız bir aralıq çox kiçikdirsə (< 0.45 m) həmin pillələr və qonşuları arasında dərinlik bərabər bölünür —
        // beləliklə iki pillə qısa, qalanı normal qalmır; oturacaqların yeri dəyişmir (pillənin yeri ≤ ~0.15 m sürüşür)
        (function(){
          var gMin = 0.45 / m, n = steps.length;
          for (var i = 0; i + 1 < n; i++){
            if (steps[i + 1].d - steps[i].d >= gMin) continue;
            var a = Math.max(0, i - 1), b = Math.min(n - 1, i + 2);
            if (b - a < 2) continue;
            for (var k = a + 1; k < b; k++) steps[k].d = steps[a].d + (steps[b].d - steps[a].d) * (k - a) / (b - a);
          }
        })();
        steps.forEach(function(st, si){
          var prevGap = si > 0 ? (st.d - steps[si - 1].d) * m : null;
          var nextGap = si < steps.length - 1 ? (steps[si + 1].d - st.d) * m : null;
          var pitch = Math.min(prevGap == null ? Infinity : prevGap, nextGap == null ? Infinity : nextGap);
          if (!isFinite(pitch)) pitch = 0.9;
          pitch = clamp(pitch, 0.5, 2.5);
          // Qonşu sıralar çox yaxındırsa (< 0.5 m) minimum eni (0.5 m) pillələr bir-birinin üstünə düşür və aradakı pillə qısa görünür:
          // belə pillə iki qonşusu ilə ortadakı sərhədlər arasında qalır (ən aşağı 0.15 m) — pillələr üst-üstə düşmür, kəsilmir
          var pitchW = pitch, dOff = 0;
          if ((prevGap != null && prevGap < 0.5) || (nextGap != null && nextGap < 0.5)){
            var loG = (prevGap != null ? prevGap : nextGap) / 2, hiG = (nextGap != null ? nextGap : prevGap) / 2;
            pitchW = Math.max(0.15, loG + hiG);
            dOff = (hiG - loG) / 2;                                   // mərkəz arxa tərəfə (sərhədlərin ortasına) sürüşür
          }

          var deckY = L.sec.authStepH > 0 ? L.height + st.idx * L.sec.authStepH : L.height + st.rel * m * tan;          // sabit pillə hündürlüyü təyin olunubsa meyl əvəzinə
          var l0 = Infinity, l1 = -Infinity;
          st.rows.forEach(function(r){ platePoints(r).forEach(function(s){
            var l = L.lat(s); if (l < l0) l0 = l; if (l > l1) l1 = l;
          }); });
          var padPx = 0.35 / m;
          l0 -= padPx; l1 += padPx;
          if (L.sec.selPts){                                     // platforma sektor fonunun (SELECTOR) eni qədər
            var ls = L.sec.selPts.map(function(p){ return L.lat(p); });
            l0 = Math.min.apply(null, ls); l1 = Math.max.apply(null, ls);
          }
          var Lmid = (l0 + l1) / 2, Dmid = st.d;
          var c2 = { x: -Dmid * L.facing.x + Lmid * perp.x, y: -Dmid * L.facing.y + Lmid * perp.y };
          var w3 = W(c2);
          st._w3 = w3;
          var wM = (l1 - l0) * m;
          // sıra nömrəsi lövbərləri: sektorun sol və sağ kənarında (kameraya yaxın tərəf seçilir)
          st.rows.forEach(function(rw){
            // sıra nömrəsi: sıranın ilk və son oturacağının (yanal ox üzrə ən kənar yerlər) real koordinatının yanında
            var sLo = null, sHi = null;
            rw.seats.forEach(function(s){
              var l = L.lat(s);
              if (!sLo || l < sLo.l) sLo = { l: l, s: s };
              if (!sHi || l > sHi.l) sHi = { l: l, s: s };
            });
            if (!sLo) return;
            var padE = 0.55;                                       // metr: oturacağın kənarından kənara
            function anchor(end, dir){
              var q3 = W(end.s);
              var off = (L.sec.seatOffset || 0) + dir * padE, offD = L.sec.seatOffsetD || 0;
              return new THREE.Vector3(q3.x + perp.x * off + L.facing.x * offD, deckY + 0.3, q3.z + perp.y * off + L.facing.y * offD);
            }
            secObj.rows.push({ text: rw.label != null ? String(rw.label) : '', L: anchor(sLo, -1), R: anchor(sHi, 1) });
          });
          var thick = Math.max(0.15, deckY - f.baseY);
          // ön üz (riser) hündürlüyü: ilk pillə yerdən, qalanlar əvvəlki pillənin üstündən (yerə qədər divar qurulmur)
          var riseH = null, riseB = null;
          if (L.surface !== 'flat'){                                  // düz zalda hər pillə ayrıca bloka bənzəyir: ön üz bütöv göstərilir
            var deckOf = function(q){ return L.sec.authStepH > 0 ? L.height + q.idx * L.sec.authStepH : L.height + q.rel * m * tan; };
            var prevDeck = si > 0 ? deckOf(steps[si - 1]) : null, nextDeck = si < steps.length - 1 ? deckOf(steps[si + 1]) : null;
            // qalxan üz AŞAĞI qonşunun tərəfindədir: aşağı qonşu önündədirsə ön üz, arxasındadırsa arxa üz (sıra nömrələri səhnəyə doğru artanda pillələr "tərsinə" qalxır, üz görünməz qalırdı)
            if (si > 0) riseH = Math.max(0.02, deckY - prevDeck);
            if (nextDeck != null && nextDeck < deckY - 0.02) riseB = deckY - nextDeck;
            else if (nextDeck == null && prevDeck != null && prevDeck > deckY + 0.02) riseB = Math.max(0.02, deckY - f.baseY);       // ən aşağı son pillə: arxası yerə qədər açıqdır
            if (si === 0 && riseB != null && nextDeck != null && nextDeck < deckY) riseH = null;                                 // ən yuxarı ilk pillə: ön üz bütöv (əvvəlki kimi)
          }
          treadAcc.rs = riseH; treadAcc.rb = riseB;
          // Extrude: 1-ci pillə önə, sonuncu pillə arxaya uzadılır (metr; hər ikisi eyni pillədirsə ikisi də tətbiq olunur)
          var exF = (si === 0) ? (L.sec.extrudeFront || 0) : 0, exB = (si === steps.length - 1) ? (L.sec.extrudeBack || 0) : 0;
          var exShift = (exF - exB) / 2 - dOff, exDepth = pitchW + exF + exB;
          // yan uzatmalar (sola / sağa, metr): bütün pillələr üçün; sağ = +perp
          var exL = L.sec.extrudeLeft || 0, exR = L.sec.extrudeRight || 0, exLat = (exR - exL) / 2;
          // əyri (warp edilmiş) sıralar: platforma sıranın yerlərini izləyən zolaq kimi qurulur; düz sıralar: əvvəlki kimi blok
          var curvedRows = st.rows.filter(function(rw){ return rowIsCurved(rw, m, W, L.facing); });
          var emitStrip = function(strip){
            if (!strip || L.sec.noPlatform) return;                         // "Platforma olmasın": pillə qurulmur, yalnız oturacaqlar qalır
            if (exShift) strip.pts.forEach(function(p, pi){
              var dv = strip.dirs ? { x: -strip.dirs[pi].x, z: -strip.dirs[pi].z } : strip.ns[pi];          // custom platforma: ön/arxa extrude ön↔arxa xəttin istiqaməti ilə (yan kənarlar düz qalır, ilk/son pillə qısalmır)
              p.x += dv.x * exShift; p.z += dv.z * exShift;
            });
            if ((exL || exR) && strip.pts.length >= 2){
              var sp = strip.pts, n0 = sp.length, d0 = { x: sp[0].x - sp[1].x, z: sp[0].z - sp[1].z }, dN = { x: sp[n0 - 1].x - sp[n0 - 2].x, z: sp[n0 - 1].z - sp[n0 - 2].z };
              var l0 = Math.hypot(d0.x, d0.z) || 1, lN = Math.hypot(dN.x, dN.z) || 1;
              var endRight0 = ((sp[0].x - sp[n0 - 1].x) * perp.x + (sp[0].z - sp[n0 - 1].z) * perp.y) > 0;
              var ex0 = endRight0 ? exR : exL, exN = endRight0 ? exL : exR;
              sp[0].x += d0.x / l0 * ex0; sp[0].z += d0.z / l0 * ex0;
              sp[n0 - 1].x += dN.x / lN * exN; sp[n0 - 1].z += dN.z / lN * exN;
            }
            footStrip(secIdx, strip.pts, strip.ns, exDepth);
            if (!lite) treadAcc.addStripCut(strip.pts, strip.ns, exDepth, f.baseY, f.baseY + thick, cc, secIdx, cutsHere);
          };
          if (customBase){
            if (customBaseB){                                                                 // ön + arxa xətt: pillə dərinliyinə görə aralarında bölünür (birinci pillə = ön, sonuncu = arxa)
              var spanD = steps[steps.length - 1].d - steps[0].d, tt = spanD > 1e-9 ? (st.d - steps[0].d) / spanD : 0;
              var NN = Math.max(customBase.length, customBaseB.length, 24), Fr = resamplePoly(customBase, NN), Br = resamplePoly(customBaseB, NN);
              var cstrip = buildPolyStrip(Fr.map(function(p, ii){ return { x: p.x + (Br[ii].x - p.x) * tt, z: p.z + (Br[ii].z - p.z) * tt }; }), 0, L.facing);
              if (cstrip) cstrip.dirs = Fr.map(function(p, ii){ var dx = Br[ii].x - p.x, dz = Br[ii].z - p.z, l = Math.hypot(dx, dz); return l > 1e-6 ? { x: dx / l, z: dz / l } : { x: -cstrip.ns[ii].x, z: -cstrip.ns[ii].z }; });
              emitStrip(cstrip);
            } else emitStrip(buildPolyStrip(customBase, (st.d - steps[0].d) * m, L.facing));          // yalnız ön xətt: hər pillə pillə dərinliyi qədər arxaya surəti
          } else if (!curvedRows.length){
            if (!L.sec.noPlatform){
              var bcx = w3.x + L.facing.x * exShift + perp.x * exLat, bcz = w3.z + L.facing.y * exShift + perp.y * exLat, bhx = (wM + exL + exR) / 2, bhz = exDepth / 2, bco = Math.cos(rotY), bsi = Math.sin(rotY);
              footAdd(secIdx, [[-bhx, -bhz], [bhx, -bhz], [bhx, bhz], [-bhx, bhz]].map(function(q){ return { x: bcx + q[0] * bco + q[1] * bsi, z: bcz - q[0] * bsi + q[1] * bco }; }));
            }
            if (!L.sec.noPlatform && !lite) treadAcc.addBoxCut(w3.x + L.facing.x * exShift + perp.x * exLat, f.baseY + thick / 2 - 0.0, w3.z + L.facing.y * exShift + perp.y * exLat, wM + exL + exR, thick, exDepth, rotY, cc, secIdx, cutsHere);
          } else {
            var stLoLat = l0, stHiLat = l1;                                              // pillənin ümumi yanal sərhədləri (düz blokun əhatə etdiyi eyni en)
            st.rows.forEach(function(rw){
              var strip = L.sec.noPlatform ? null : buildRowStrip(rw, m, W, L.facing, 0.35, poly3Sec);
              if (strip){
                // maili (əyri olmayan) sıra: zolaq pillənin bütün enini tutsun (qısa sıralarda platformada dəlik qalmasın)
                if (strip.pts.length >= 2 && !rowIsCurved(rw, m, W) && rowIsCurved(rw, m, W, L.facing)){
                  var spE = strip.pts, nE = spE.length;
                  var latOf = function(p){ return (p.x * perp.x + p.z * perp.y) / m; };
                  var extendEnd = function(pe, pn){
                    var dx = pe.x - pn.x, dz = pe.z - pn.z, ll = Math.hypot(dx, dz); if (ll < 1e-6) return;
                    dx /= ll; dz /= ll;
                    var cosd = dx * perp.x + dz * perp.y; if (Math.abs(cosd) < 0.2) return;
                    var target = cosd > 0 ? stHiLat : stLoLat, cur = latOf(pe);
                    var t = (target - cur) * m / cosd;
                    if (t > 0.02 && t < 60){ pe.x += dx * t; pe.z += dz * t; }
                  };
                  extendEnd(spE[0], spE[1]); extendEnd(spE[nE - 1], spE[nE - 2]);
                }
                if (exShift) strip.pts.forEach(function(p, pi){ p.x += strip.ns[pi].x * exShift; p.z += strip.ns[pi].z * exShift; });
                if ((exL || exR) && strip.pts.length >= 2){                       // zolağın uc nöqtələri sıra istiqaməti boyu uzadılır (hansı uc sol/sağdır: perp ilə müəyyən edilir)
                  var sp = strip.pts, n0 = sp.length, d0 = { x: sp[0].x - sp[1].x, z: sp[0].z - sp[1].z }, dN = { x: sp[n0 - 1].x - sp[n0 - 2].x, z: sp[n0 - 1].z - sp[n0 - 2].z };
                  var l0 = Math.hypot(d0.x, d0.z) || 1, lN = Math.hypot(dN.x, dN.z) || 1;
                  var endRight0 = ((sp[0].x - sp[n0 - 1].x) * perp.x + (sp[0].z - sp[n0 - 1].z) * perp.y) > 0;
                  var ex0 = endRight0 ? exR : exL, exN = endRight0 ? exL : exR;
                  sp[0].x += d0.x / l0 * ex0; sp[0].z += d0.z / l0 * ex0;
                  sp[n0 - 1].x += dN.x / lN * exN; sp[n0 - 1].z += dN.z / lN * exN;
                }
                if (!L.sec.noPlatform) footStrip(secIdx, strip.pts, strip.ns, exDepth);
                if (!lite) treadAcc.addStripCut(strip.pts, strip.ns, exDepth, f.baseY, f.baseY + thick, cc, secIdx, cutsHere);
              }
            });
          }

          // oturacaqlar: pillənin üstündə
          if (lite){ st.rows.forEach(function(r){ r.seats.forEach(function(s){ if (!s.virtual) info.seats++; }); }); return; }
          st.rows.forEach(function(r){
            var realSeats = r.seats.filter(function(q){ return !q.virtual; });
            r.seats.forEach(function(s){
              if (s.virtual) return;                                    // boş sıra: yalnız pillə, oturacaq yoxdur
              var sK = seatKByPitch(s, realSeats, pitchW, ROW_SEAT_FILL);
              var p3 = W(s);
              if (L.sec.seatOffset){ p3.x += perp.x * L.sec.seatOffset; p3.z += perp.y * L.sec.seatOffset; }          // platformaya görə oturacaq ofseti (sola/sağa, metr)
              if (L.sec.seatOffsetD){ p3.x += L.facing.x * L.sec.seatOffsetD; p3.z += L.facing.y * L.sec.seatOffsetD; }          // ön (+, səhnəyə doğru) / arxa (−) ofset, metr
              var yaw;
              var yawTarget = (L.sec.faceFocal && focalExp) ? focalExp : focal2D;   // "Fokal nöqtəyə bax": bu sektorun oturacaqları fokusa baxır
              if (yawTarget){
                yaw = Math.atan2(yawTarget.x - s.x, yawTarget.y - s.y);
              } else {
                yaw = Math.PI; // səhnə yoxdur: -Z (kətanın yuxarısı) istiqamətinə
              }
              seatInstances.push({ x: p3.x, y: deckY, z: p3.z, yaw: yaw - (L.sec.seatYawDeg || 0) * RAD - (s.yaw3d || 0) * RAD, color: s.color, label: s.label, short: s.short, tag: s.tag, sid: s.sid, k: sK, kz: s.__kz || sK, sec: secIdx, base: f.baseY, flat: L.rake < 0.5 && !(L.sec.authStepH > 0) });
              secObj.pts.push(new THREE.Vector3(p3.x, deckY + 0.5, p3.z));
              info.seats++;
              bounds.expandByPoint(new THREE.Vector3(p3.x, deckY + 1, p3.z));
              bounds.expandByPoint(new THREE.Vector3(p3.x, f.baseY, p3.z));
            });
          });
        });
        // sektorun ön tərəfi = ən kiçik sıra nömrəsinin (1 / A) olduğu tərəf; kamera buraya gəlir
        if (L.ordered && L.ordered.length >= 2){
          var lo = L.ordered[0]._w3, hi = L.ordered[L.ordered.length - 1]._w3;
          if (lo && hi){
            var fd = new THREE.Vector3(lo.x - hi.x, 0, lo.z - hi.z);
            if (fd.lengthSq() > 1e-8) secObj.frontDir = fd.normalize();
          }
        }
      });

      if (lite) return;
      // masalar və stullar
      // masa mərkəzlərinin ağırlıq mərkəzi: məsafələr masaların ölçüsü ilə eyni əmsalla yığılır
      var tcx = 0, tcy = 0, tn = (f.tables || []).length;
      (f.tables || []).forEach(function(t){ tcx += t.cx; tcy += t.cy; });
      if (tn){ tcx /= tn; tcy /= tn; }
      (f.tables || []).forEach(function(t){
        info.tables++;
        var ecx = tcx + (t.cx - tcx) * TABLE_LAYOUT_SCALE, ecy = tcy + (t.cy - tcy) * TABLE_LAYOUT_SCALE;
        var TS = t.scale3d || TABLE_SCALE, TH = t.height3d || TABLE_HEIGHT;
        var c3 = W({ x: ecx, y: ecy });
        var tLift = t.lift || 0;
        if (t.label != null) state.tableLabels.push({ text: String(t.label), pos: new THREE.Vector3(c3.x, f.baseY + tLift + TH + 0.25, c3.z) });
        if (useTableGlb){
          // Table.glb "responsive": masa böyüdükcə yalnız ÜST HİSSƏ (taxta) böyüyür, ayaq/altlıq öz nisbətini saxlayır
          // (sadə masada olduğu kimi). Üst: en/dərinlik masanın ölçüsünə uyğun, ayaq: bərabər miqyas.
          var tm = state.models.tableGlb;
          var topW = (t.shape === 'round' ? 2 * t.r * m * TS : t.w * m * TS) * TABLE_GLB_SHRINK;
          var topD = (t.shape === 'round' ? 2 * t.r * m * TS : t.h * m * TS) * TABLE_GLB_SHRINK;
          var sxTop = topW / Math.max(tm.size.x, 1e-6), szTop = topD / Math.max(tm.size.z, 1e-6);
          var u = Math.min(sxTop, szTop);                                   // ayaq/altlıq üçün bərabər miqyas
          var vy = TH / Math.max(tm.size.y, 1e-6);                            // hündürlük: masanın "3D hündürlük" dəyəri (standart 0.35 m)
          var yThr = tm.size.y * 0.9, edgeThr = tm.size.x * 0.375;
          var grp = new THREE.Group();
          tm.parts.forEach(function(p){
            var geo = p.geometry.clone();
            var pa = geo.attributes.position;
            for (var vi = 0; vi < pa.count; vi++){
              var px = pa.getX(vi), py = pa.getY(vi), pz = pa.getZ(vi);
              var isTop = py >= yThr && Math.max(Math.abs(px), Math.abs(pz)) > edgeThr;
              pa.setXYZ(vi, isTop ? px * sxTop : px * u, py * vy, isTop ? pz * szTop : pz * u);
            }
            pa.needsUpdate = true;
            geo.computeBoundingSphere(); geo.computeBoundingBox();
            var pmat = p.material, ownMat = false;
            if (t.color3d && pmat && pmat.color){ pmat = pmat.clone(); pmat.color.set(t.color3d); ownMat = true; }          // 3D rəng təyin olunubsa Table.glb də həmin rəngdə
            var me = new THREE.Mesh(geo, pmat);
            me.userData.shared = !ownMat;          // material paylaşılır (rəngli nüsxə masaya məxsusdur)
            me.userData.ownGeometry = true;     // həndəsə masaya məxsusdur (dispose olunur)
            grp.add(me);
          });
          grp.position.set(c3.x, f.baseY + tLift, c3.z);
          grp.rotation.y = (t.shape === 'rect' && t.rot) ? -t.rot : 0;
          grp.userData.elId = t.id; grp.userData.elFloor = fi;
          root.add(grp);
          bounds.expandByPoint(new THREE.Vector3(c3.x, f.baseY + tm.size.y * vy + 1, c3.z));
        } else {
        var mat = new THREE.MeshLambertMaterial({ color: t.color3d ? new THREE.Color(t.color3d) : new THREE.Color(t.fill || '#1f2937').lerp(new THREE.Color('#cfd3da'), 0.55) });        // color3d təyin olunubsa dəqiq həmin rəng
        var mesh;
        if (t.shape === 'round'){
          var r = t.r * m * TS;
          mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 32), mat);
        } else {
          mesh = new THREE.Mesh(new THREE.BoxGeometry(t.w * m * TS, 0.06, t.h * m * TS), mat);
          mesh.rotation.y = t.rot ? -t.rot : 0;
        }
        mesh.position.set(c3.x, f.baseY + tLift + TH, c3.z);
        mesh.userData.elId = t.id; mesh.userData.elFloor = fi;
        root.add(mesh);
        var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * TS + 0.03, 0.08 * TS + 0.03, TH, 12), new THREE.MeshLambertMaterial({ color: 0x555a63 }));
        leg.position.set(c3.x, f.baseY + tLift + TH / 2, c3.z);
        leg.userData.elId = t.id; leg.userData.elFloor = fi;
        root.add(leg);
        bounds.expandByPoint(new THREE.Vector3(c3.x, f.baseY + TH + 1, c3.z));
        }
        (t.chairs || []).forEach(function(ch){
          var p3 = W({ x: ecx + (ch.x - t.cx) * TS, y: ecy + (ch.y - t.cy) * TS });
          var yaw;
          if (t.shape === 'rect'){
            // düzbucaqlı masa: stul öz tərəfinə perpendikulyar, masaya düz baxır
            var rr = t.rot || 0, ax = { x: Math.cos(rr), y: Math.sin(rr) }, ay = { x: -Math.sin(rr), y: Math.cos(rr) };
            var dx = ch.x - t.cx, dy = ch.y - t.cy;
            var lx = dx * ax.x + dy * ax.y, ly = dx * ay.x + dy * ay.y;
            var face;
            if (Math.abs(lx) / Math.max(t.w / 2, 1e-6) > Math.abs(ly) / Math.max(t.h / 2, 1e-6)){
              face = { x: -Math.sign(lx) * ax.x, y: -Math.sign(lx) * ax.y };
            } else {
              face = { x: -Math.sign(ly) * ay.x, y: -Math.sign(ly) * ay.y };
            }
            yaw = Math.atan2(face.x, face.y);
          } else {
            yaw = Math.atan2(t.cx - ch.x, t.cy - ch.y);
          }
          seatInstances.push({ x: p3.x, y: f.baseY + tLift, z: p3.z, yaw: yaw - (t.seatYawDeg || 0) * RAD, color: ch.color, label: ch.label, short: ch.short, tag: ch.tag, sid: ch.sid, k: seatKByPitch(ch, t.chairs || [], 0), sec: -1, base: f.baseY, flat: false, chair: true });
          info.chairs++;
          bounds.expandByPoint(new THREE.Vector3(p3.x, f.baseY + 1, p3.z));
        });
      });

      // masa sektorlarının SELECTOR zonaları (görünməz): uzaqdan klik = zonaya fokus
      (f.zones || []).forEach(function(z){ var q = z.quad.map(function(p){ var w3 = W(p); return { x: w3.x, z: w3.z }; }); addZone(q, f.baseY, f.baseY + 3, null); });
      // shape-lər (2D-dəki ölçüdə eyni 3D forma, 3D rəngi ayrıdır)
      (f.shapes || []).forEach(function(sh){
        var H = Math.max(0.02, sh.height || 0.5);
        var mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(sh.color || '#8b909b') });
        var geo, mesh;
        var c3 = W({ x: sh.cx, y: sh.cy });
        if (sh.type === 'poly'){                                              // çoxbucaqlı: ExtrudeGeometry (yer səthindən H qədər), nöqtələr mərkəzə nisbətən
          var polyL = sh.pts.map(function(p){ var q = W(p); return { x: q.x - c3.x, z: q.z - c3.z }; });
          var pshape = new THREE.Shape(polyL.map(function(p){ return new THREE.Vector2(p.x, -p.z); }));
          geo = new THREE.ExtrudeGeometry(pshape, { depth: H, bevelEnabled: false, steps: 1 });
          geo.rotateX(-Math.PI / 2);
          mesh = new THREE.Mesh(geo, [mat, mat]);                           // 0: üst / alt, 1: yan
        } else if (sh.type === 'circle'){
          geo = new THREE.CylinderGeometry(sh.r * m, sh.r * m, H, 64);
          mesh = new THREE.Mesh(geo, mat);
        } else {
          geo = new THREE.BoxGeometry(sh.w * m, H, sh.h * m);
          mesh = new THREE.Mesh(geo, mat);
          mesh.rotation.y = sh.rot ? -sh.rot : 0;
        }
        var sfId = sh.floorTex, sfTex = (sfId && sfId !== 'none' && window.Venue3DMat && Venue3DMat.has(sfId)) ? Venue3DMat.tex(sfId) : null;
        if (sfTex){                                                           // yer materialı: shape-in yalnız üst səthi teksturalı, yan və alt səth 3D rənglə qalır
          var sfT = Venue3DMat.tile(sfId) * (sh.floorTexScale > 0 ? sh.floorTexScale : 1), topM = Venue3DMat.make(sfId);
          if (sh.type === 'poly'){
            var pos = geo.attributes.position, uvP = geo.attributes.uv;                // üst səth UV-si: metr / tile (dünya x, z)
            for (var ip = 0; ip < pos.count; ip++) uvP.setXY(ip, pos.getX(ip) / sfT, pos.getZ(ip) / sfT);
            uvP.needsUpdate = true; mesh.material = [topM, mat];
          }
          else if (sh.type === 'circle'){ Venue3DMat.planeUV(geo, sh.r * m * 2, sh.r * m * 2, sfT); mesh.material = [mat, topM, mat]; }
          else {
            var uvT = geo.attributes.uv;                                      // BoxGeometry: üst üz = 3-cü üz (vertex 8..11)
            for (var iu = 8; iu < 12; iu++) uvT.setXY(iu, uvT.getX(iu) * sh.w * m / sfT, uvT.getY(iu) * sh.h * m / sfT);
            uvT.needsUpdate = true; mesh.material = [mat, mat, topM, mat, mat, mat];
          }
        }
        mesh.position.set(c3.x, f.baseY + (sh.type === 'poly' ? 0 : H / 2) + (sh.order || 0) * 0.002 + (sh.lift || 0), c3.z);
        if (!sh.ga && cutsW.length){                                         // Subtract bütün platformalara təyin olunubsa shape-lər də (xətt seqmentləri daxil) kəsilir
          var cutsAll = cutsW.filter(function(cw){ return !cw.targets; });
          if (cutsAll.length){
            var cutTexInfo = sfTex ? { id: sfId, tex: sfTex, tile: Venue3DMat.tile(sfId) * (sh.floorTexScale > 0 ? sh.floorTexScale : 1) } : null;
            var cutMesh = buildCutShapeMesh(sh, c3, W, m, f.baseY + (sh.order || 0) * 0.002 + (sh.lift || 0), H, cutsAll, sh.color, cutTexInfo);
            if (cutMesh){ mesh.geometry.dispose(); (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(function(mt){ mt.dispose(); }); mesh = cutMesh; }
          }
        }   // yuxarı qat bir az yuxarıda: üst-üstə düşən shape-lərdə titrəmə olmasın
        mesh.userData.elId = sh.ga ? sh.ga.id : sh.id; mesh.userData.elFloor = fi;
        root.add(mesh);
        if (sh.wall && sh.wall.h > 0){                                   // divar: shape-in perimetri boyunca (kənar ölçü shape ilə eyni, qalınlıq içəriyə); kameraya baxan tərəfdəki divar gizlənir
          var wOff = sh.wall.off || 0, Hw = Math.max(0.1, sh.wall.h), tw = Math.max(0.03, sh.wall.t || 0.15), wy = f.baseY + (sh.lift || 0);
          var wMatCfg = state.lastData && state.lastData.mat, wTexId = sh.wall.tex ? sh.wall.tex : (wMatCfg && wMatCfg.wall) || '';
          var wTex = (wTexId && wTexId !== 'none' && window.Venue3DMat && Venue3DMat.has(wTexId)) ? Venue3DMat.tex(wTexId) : null, wTile = wTex ? Venue3DMat.tile(wTexId) * ((sh.wall.texScale > 0 ? sh.wall.texScale : (wMatCfg && wMatCfg.wallScale)) || 1) : 1;           // tekstura ölçüsü: divarın öz dəyəri, yoxdursa xəritənin standartı
          var wmat = wTex ? Venue3DMat.make(wTexId, { color: new THREE.Color(sh.wall.color || '#ffffff') })       // tekstura: rəng təyin olunubsa tint kimi
                          : new THREE.MeshLambertMaterial({ color: new THREE.Color(sh.wall.color || sh.color || '#8b909b') });
          var wg = new THREE.Group(); wg.position.set(c3.x, wy, c3.z); wg.userData.platTop = H;
          var addSeg = function(w, d, x, z, nx, nz, rotY, uOff){
            var bgeo = new THREE.BoxGeometry(w, Hw, d); if (wTex) Venue3DMat.boxUV(bgeo, w, Hw, d, wTile, uOff || 0);
            var bm = new THREE.Mesh(bgeo, wmat); bm.position.set(x, Hw / 2, z); if (rotY) bm.rotation.y = rotY; wg.add(bm);
            var isC = sh.type === 'circle', alongD = !isC && Math.abs(nx) > 0.99;
            (state.walls = state.walls || []).push({ mesh: bm, grp: wg, c: new THREE.Vector3(x, Hw / 2, z), n: new THREE.Vector3(nx, 0, nz), len: alongD ? d : w, thick: alongD ? w : d, hw: Hw, fx: [] });
          };
          if (sh.type === 'poly'){                                           // çoxbucaqlı: hər kənar üçün bir divar qutusu (içəriyə qalınlıq)
            var pw = sh.pts.map(function(p){ var q = W(p); return { x: q.x - c3.x, z: q.z - c3.z }; }), pn = pw.length, area2 = 0, uAcc = 0;
            for (var ia = 0; ia < pn; ia++){ var pa = pw[ia], pb2 = pw[(ia + 1) % pn]; area2 += pa.x * pb2.z - pb2.x * pa.z; }
            var sgn = area2 >= 0 ? 1 : -1;                                   // oriyentasiyadan asılı olmayaraq xaricə baxan normal
            if (wOff){                                                       // offset: hər təpə qonşu kənarların miter kəsişməsinə sürüşür
              var pwo = [];
              for (var iv = 0; iv < pn; iv++){
                var pp0 = pw[(iv + pn - 1) % pn], pp1 = pw[iv], pp2 = pw[(iv + 1) % pn];
                var d1x = pp1.x - pp0.x, d1z = pp1.z - pp0.z, l1 = Math.hypot(d1x, d1z) || 1, d2x = pp2.x - pp1.x, d2z = pp2.z - pp1.z, l2 = Math.hypot(d2x, d2z) || 1;
                var n1x = d1z / l1 * sgn, n1z = -d1x / l1 * sgn, n2x = d2z / l2 * sgn, n2z = -d2x / l2 * sgn, dn = Math.max(0.15, 1 + n1x * n2x + n1z * n2z);
                pwo.push({ x: pp1.x + (n1x + n2x) * wOff / dn, z: pp1.z + (n1z + n2z) * wOff / dn });
              }
              pw = pwo;
            }
            for (var ie = 0; ie < pn; ie++){
              var ea = pw[ie], eb = pw[(ie + 1) % pn], ex = eb.x - ea.x, ez = eb.z - ea.z, eL = Math.hypot(ex, ez); if (eL < 0.02) continue;
              var tx0 = ex / eL, tz0 = ez / eL, nx0 = tz0 * sgn, nz0 = -tx0 * sgn, wl = eL + tw;
              addSeg(wl, tw, (ea.x + eb.x) / 2 - nx0 * tw / 2, (ea.z + eb.z) / 2 - nz0 * tw / 2, nx0, nz0, Math.atan2(-tz0, tx0), uAcc);
              var pe = state.walls[state.walls.length - 1]; pe.len = eL; pe.thick = tw; pe.c.set((ea.x + eb.x) / 2 - nx0 * tw / 2, Hw / 2, (ea.z + eb.z) / 2 - nz0 * tw / 2);
              uAcc += eL;
            }
          } else if (sh.type === 'circle'){
            var Rw = Math.max(0.1, sh.r * m + wOff), NS = 48, seg = 2 * Math.PI * Rw / NS * 1.04;
            for (var si2 = 0; si2 < NS; si2++){
              var ang = si2 / NS * Math.PI * 2, rr2 = Math.max(0.01, Rw - tw / 2);
              addSeg(seg, tw, Math.cos(ang) * rr2, Math.sin(ang) * rr2, Math.cos(ang), Math.sin(ang), -(ang + Math.PI / 2), si2 * seg);
            }
          } else {
            var Wm = Math.max(0.2, sh.w * m + 2 * wOff), Dm = Math.max(0.2, sh.h * m + 2 * wOff), sideL = Math.max(0.01, Dm - 2 * tw);
            addSeg(Wm, tw, 0, -(Dm - tw) / 2, 0, -1, 0);
            addSeg(Wm, tw, 0, (Dm - tw) / 2, 0, 1, 0);
            addSeg(tw, sideL, -(Wm - tw) / 2, 0, -1, 0, 0);
            addSeg(tw, sideL, (Wm - tw) / 2, 0, 1, 0, 0);
            wg.rotation.y = sh.rot ? -sh.rot : 0;
          }
          if (sh.wall.cols){                                                                // divara birləşik kolonlar (pilastr): çıxıntı, en, aralıq / say
            var cc = sh.wall.cols, cp = Math.max(0.05, cc.p || 0.3), cwid = Math.max(0.1, cc.w || 0.5), cgap = Math.max(0, cc.gap === undefined ? 3 : cc.gap), cn = Math.max(0, cc.n | 0);
            var sidesC = cc.side === 'both' ? [1, -1] : (cc.side === 'out' ? [-1] : [1]);           // 1 = içəri (-n), -1 = kənar (+n)
            var ownEnts = state.walls.filter(function(e){ return e.grp === wg; });
            var addCol = function(owner, cx, cz, nx, nz){
              var cg = new THREE.BoxGeometry(cwid, Hw, cp); if (wTex) Venue3DMat.boxUV(cg, cwid, Hw, cp, wTile, 0);
              var cm = new THREE.Mesh(cg, wmat); cm.position.set(cx, Hw / 2, cz); cm.rotation.y = Math.atan2(nx, nz); wg.add(cm);
              if (owner){ (owner.cols = owner.cols || []).push(cm); }
            };
            if (sh.type === 'circle'){
              var Rin = sh.r * m + wOff - tw, nCirc = cn > 0 ? cn : Math.max(3, Math.floor((2 * Math.PI * Rin + cgap) / (cwid + cgap)));
              for (var kc = 0; kc < nCirc; kc++){
                var ac = kc / nCirc * Math.PI * 2, ncx = Math.cos(ac), ncz = Math.sin(ac), ow = ownEnts.length ? ownEnts[Math.round(kc / nCirc * ownEnts.length) % ownEnts.length] : null;
                sidesC.forEach(function(sd){ var rad = sd > 0 ? Rin - cp / 2 : sh.r * m + wOff + cp / 2; addCol(ow, ncx * rad, ncz * rad, ncx, ncz); });
              }
            } else {
              ownEnts.forEach(function(e){
                var Lc = Math.max(cwid, e.len - 2 * (cp + 0.1)), tx = -e.n.z, tz = e.n.x, nn, us = [];
                if (cn > 0){ nn = cn; for (var i1 = 0; i1 < nn; i1++) us.push(((i1 + 0.5) / nn - 0.5) * Lc); }
                else { nn = Math.max(1, Math.floor((Lc + cgap) / (cwid + cgap))); var span = nn * cwid + (nn - 1) * cgap; for (var i2 = 0; i2 < nn; i2++) us.push(-span / 2 + cwid / 2 + i2 * (cwid + cgap)); }
                us.forEach(function(u){
                  sidesC.forEach(function(sd){ var off = sd > 0 ? -(e.thick / 2 + cp / 2) : (e.thick / 2 + cp / 2); addCol(e, e.c.x + tx * u + e.n.x * off, e.c.z + tz * u + e.n.z * off, e.n.x, e.n.z); });
                });
              });
            }
          }
          root.add(wg); wg.updateMatrixWorld(true);
          bounds.expandByPoint(new THREE.Vector3(c3.x, wy + Hw, c3.z));
        }
        if (sh.roof) buildRoofGroup(sh, c3, f.baseY + (sh.lift || 0), m, root, bounds, H);
        if (sh.ga){
          mesh.userData.gaIdx = state.gaList.length;
          state.gaMeshes.push(mesh);
          state.gaList.push({ id: sh.ga.id, name: sh.ga.name, seats: sh.ga.seats, cx: c3.x, cz: c3.z, w: sh.w * m, d: sh.h * m, rotY: sh.rot ? -sh.rot : 0, y: f.baseY + H + 0.02 + (sh.lift || 0), rad: Math.max(0.05, (sh.rx || 0) * m) });
        }
        if (sh.ga && sh.crowd) buildCrowd(sh, c3, f.baseY + H + (sh.lift || 0) + 0.02, m, root);
        if (sh.text && sh.text.s && !sh.ga) buildShapeText(sh, c3, f.baseY + H + (sh.lift || 0) + 0.03, m, root);
        var halfW = (sh.type === 'circle' ? sh.r : sh.w / 2) * m, halfD = (sh.type === 'circle' ? sh.r : sh.h / 2) * m;
        bounds.expandByPoint(new THREE.Vector3(c3.x - halfW, f.baseY, c3.z - halfD));
        bounds.expandByPoint(new THREE.Vector3(c3.x + halfW, f.baseY + H + 0.5, c3.z + halfD));
        info.shapes = (info.shapes || 0) + 1;
      });

      // boş platformalar (oturacaqsız): ön və arxa xətt arasında pilləli platforma; pillə sayı dərinlik / pillə eni, hündürlük = əsas + n × pillə hündürlüyü
      (f.plats || []).forEach(function(pl){
        var Fr0 = (pl.front || []).map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }), Br0 = (pl.back || []).map(function(p){ var q = W(p); return { x: q.x, z: q.z }; });
        if (Fr0.length < 2 || Br0.length < 2) return;
        var us = unionSample(Fr0, Br0), Fr = us.fr, Br = us.br, NN = Fr.length;          // bütün anchor nöqtələri saxlanılır
        // sektorlarda sıralar arası məsafə 3D-də ROW_PITCH_SCALE qədər açılır (ön sıra sabit): platforma da eyni qaydada — pillə eni = oturacaq sırasının 3D addımı, sektor platformaları ilə eyni proporsiya
        if (ROW_PITCH_SCALE !== 1) Br = Br.map(function(b, ii){ return { x: Fr[ii].x + (b.x - Fr[ii].x) * ROW_PITCH_SCALE, z: Fr[ii].z + (b.z - Fr[ii].z) * ROW_PITCH_SCALE }; });
        var dsum = 0;
        for (var i = 0; i < NN; i++) dsum += Math.hypot(Br[i].x - Fr[i].x, Br[i].z - Fr[i].z);
        var depthM = dsum / NN;
        var stepDm = Math.max(0.15, (pl.stepD || 32) * m), stepH = Math.max(0.01, pl.stepH || 0.2);
        var Ns = Math.max(1, Math.min(200, Math.round(depthM / stepDm)));
        var hex = new THREE.Color(pl.color || '#b1b5be');
        var pc = { top: hex.clone(), front: shade(hex, 0.72), back: shade(hex, 0.6), side: shade(hex, 0.58), bottom: shade(hex, 0.4) };
        var lift = pl.lift || 0, baseH = pl.base || 0;
        var platAcc = new GeoAcc();
        var lerpLine = function(t){ return Fr.map(function(p, ii){ return { x: p.x + (Br[ii].x - p.x) * t, z: p.z + (Br[ii].z - p.z) * t }; }); };
        var prevTop = f.baseY;
        for (var k = 0; k < Ns; k++){
          var Aline = lerpLine(k / Ns), Bline = lerpLine((k + 1) / Ns);          // pillə = iki ara xətt arasındakı zolaq (ön və arxa xətt paralel olmasa da düzgün)
          var top = f.baseY + lift + baseH + (k + 1) * stepH;
          platAcc.addBand(Aline, Bline, top, k === 0 ? f.baseY : prevTop, pc, -1);
          prevTop = top;
          Aline.forEach(function(p){ bounds.expandByPoint(new THREE.Vector3(p.x, top + 0.2, p.z)); bounds.expandByPoint(new THREE.Vector3(p.x, f.baseY, p.z)); });
        }
        if (platAcc.pos.length){ var platMesh = platAcc.toMesh(); platMesh.userData.elId = pl.id; platMesh.userData.elFloor = fi; root.add(platMesh); }
        info.plats = (info.plats || 0) + 1;
      });

      if (treadAcc.pos.length){
        var gM2 = state.lastData && state.lastData.mat, tId = (gM2 && gM2.platTex && window.Venue3DMat && Venue3DMat.has(gM2.platTex)) ? gM2.platTex : '';
        var tm = treadAcc.toMesh(tId ? { id: tId, tex: Venue3DMat.tex(tId), tile: Venue3DMat.tile(tId) * ((gM2.platScale > 0) ? gM2.platScale : 1) } : null);
        tm.material.side = THREE.DoubleSide;                                       // pillənin qalxan üzü hər iki tərəfdən görünsün (səhnə tərəfindən kəsilməsin)
        root.add(tm);
        state.treadMeshes.push(tm);
      }

      // handrail-lər: hər biri bir birləşdirilmiş mesh (yüngül; minlərlə ayrıca obyekt yoxdur)
      (f.rails || []).forEach(function(rl){
        var railAcc = new GeoAcc();
        var rc = new THREE.Color(rl.color || '#2b2f36');
        var rp = { pts: rl.pts.map(function(p){ var q = W(p); return { x: q.x, z: q.z }; }), height: rl.height, h: rl.h, v: rl.v, lift: rl.lift };
        if (!buildRailGeometry(railAcc, rp, f.baseY, rc)) return;
        var rm = railAcc.toMesh();
        rm.material = new THREE.MeshLambertMaterial({ vertexColors: true });
        rm.userData.elId = rl.id; rm.userData.elFloor = fi;
        root.add(rm);
        rp.pts.forEach(function(p){ bounds.expandByPoint(new THREE.Vector3(p.x, f.baseY, p.z)); bounds.expandByPoint(new THREE.Vector3(p.x, f.baseY + (rl.lift || 0) + (rl.height || 1.1), p.z)); });
        info.rails = (info.rails || 0) + 1;
      });

      // mərtəbə plitəsi (yer səviyyəsindən yuxarıdakılar üçün)
      var fb = new THREE.Box3();
      (f.sectors || []).forEach(function(s){ s.rows.forEach(function(r){ r.seats.forEach(function(p){ fb.expandByPoint(new THREE.Vector3(p.x * m, 0, p.y * m)); }); }); });
      (f.tables || []).forEach(function(t){ fb.expandByPoint(new THREE.Vector3(t.cx * m, 0, t.cy * m)); });
      if (f.baseY > 0.01 && !fb.isEmpty()){
        var sz = new THREE.Vector3(); fb.getSize(sz);
        var ct = new THREE.Vector3(); fb.getCenter(ct);
        var slab = new THREE.Mesh(new THREE.BoxGeometry(sz.x + 4, 0.3, sz.z + 4), new THREE.MeshLambertMaterial({ color: 0x6b707b }));
        slab.position.set(ct.x, f.baseY - 0.15, ct.z);
        root.add(slab);
      }
    });

    if (lite){                                    // yüngül rejim: yalnız 2D-nin istifadə etdiyi nəticələr
      state.sections = sections;
      info.unitToMetre = m;
      state.planM = m;
      state.info = info;
      if (state.onInfo) state.onInfo(info);
      if (state.onPlatFoot) { try { state.onPlatFoot(state.platFoot || {}); } catch (err){} }
      return;
    }
    // səhnə
    if (stage){
      var p = stage.pts;
      var c = centroidOf(p);
      var c3s = W(c);
      var wv = { x: p[1].x - p[0].x, y: p[1].y - p[0].y };
      var hv = { x: p[3].x - p[0].x, y: p[3].y - p[0].y };
      var sm = new THREE.Mesh(
        new THREE.BoxGeometry(Math.hypot(wv.x, wv.y) * m, STAGE_DECK, Math.hypot(hv.x, hv.y) * m),
        new THREE.MeshLambertMaterial({ color: STAGE_COLOR, emissive: 0x3a2706 })
      );
      sm.rotation.y = -Math.atan2(wv.y, wv.x);
      sm.position.set(c3s.x, STAGE_DECK / 2, c3s.z);
      root.add(sm);
      state.stageInfo = { cx: c3s.x, cz: c3s.z, w: Math.max(Math.hypot(wv.x, wv.y), Math.hypot(hv.x, hv.y)) * m, top: STAGE_DECK };
      bounds.expandByPoint(new THREE.Vector3(c3s.x, STAGE_DECK, c3s.z));
      p.forEach(function(q){ var q3 = W(q); bounds.expandByPoint(new THREE.Vector3(q3.x, 0, q3.z)); });
    }

    // oturacaqlar (seat.fbx) — InstancedMesh
    if (seatInstances.length) state.seatK = median(seatInstances.map(function(q){ return q.k || 1; }));     // POS / export üçün tək miqyas: 3D-dəki oturacaqların median ölçüsü
    buildSeats(root, seatInstances);
    restoreSelection(root);

    // yer döşəməsi
    var size = new THREE.Vector3(), ctr = new THREE.Vector3();
    if (bounds.isEmpty()){ bounds.expandByPoint(new THREE.Vector3(-5, 0, -5)); bounds.expandByPoint(new THREE.Vector3(5, 2, 5)); }
    bounds.getSize(size); bounds.getCenter(ctr);
    // "Sonsuz" yer: dumanla (fog) kənarlar fonun rənginə qarışır, grid və döşəmə kameranın görə biləcəyindən böyükdür
    var vR = Math.max(0.5 * Math.sqrt(size.x * size.x + size.y * size.y + size.z * size.z), 4);
    state.baseR = vR;
    vR = assetAwareRadius(ctr, vR);                 // kitabxana asset-ləri (stadium ...) duman və yer daxilində qalsın
    var half = 32 * vR + 100;
    var BG = 0x14161a;
    state.scene.fog = new THREE.Fog(BG, vR * 5, vR * 14 + 40);
    var gGeo = new THREE.PlaneGeometry(half * 2, half * 2), fCfg = state.lastData && state.lastData.mat, fTexId = (fCfg && fCfg.floor) || '';
    var fTex = (fTexId && window.Venue3DMat && Venue3DMat.has(fTexId)) ? Venue3DMat.tex(fTexId) : null;
    if (fTex) Venue3DMat.planeUV(gGeo, half * 2, half * 2, Venue3DMat.tile(fTexId) * ((fCfg && fCfg.floorScale) || 1));                  // yer səthi materialı (seamless, metrlə təkrarlanır)
    var ground = new THREE.Mesh(gGeo, fTex ? Venue3DMat.make(fTexId) : new THREE.MeshLambertMaterial({ color: 0x23272e }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(ctr.x, -0.02, ctr.z);
    root.add(ground);
    var cell = Math.max(0.5, (half * 2) / 1600);   // xanalar 0.5 m (böyük zallarda xəttlərin sayı 1600-ü keçməsin)
    var divs = Math.max(1, Math.round((half * 2) / cell));
    var grid = new THREE.GridHelper(half * 2, divs, 0x3a3f4a, 0x2b2f37);
    grid.position.set(ctr.x, -0.01, ctr.z);
    grid.visible = gridWanted();
    state.grid = grid;
    root.add(grid);

    // Görünməz SELECTOR həcmi: şəffaf (opacity 0, depthWrite yox), yalnız raycast üçün. Hit olmayanda (uzaq məsafə) sektora / zonaya fokuslanır (GA kimi)
    function addZone(quad, y0, y1, secIdx){
      if (!quad || quad.length < 3) return;
      var shp = new THREE.Shape(), cx = 0, cz = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      quad.forEach(function(q, i){ if (i) shp.lineTo(q.x, -q.z); else shp.moveTo(q.x, -q.z); cx += q.x; cz += q.z; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); });
      var geo = new THREE.ExtrudeGeometry(shp, { depth: Math.max(0.5, y1 - y0), bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      var zm = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      zm.position.y = y0; zm.userData.zoneIdx = state.zoneList.length;
      root.add(zm);
      state.zoneMeshes.push(zm);
      state.zoneList.push({ cx: cx / quad.length, cz: cz / quad.length, y: y1, w: x1 - x0, d: z1 - z0, sec: secIdx == null ? null : secIdx });
    }
    sections.forEach(function(sc){
      var cc2 = new THREE.Vector3();
      if (sc.zoneQuad && sc.zoneQuad.length >= 3 && sc.pts.length){
        var yMax2 = -1e9; sc.pts.forEach(function(p){ yMax2 = Math.max(yMax2, p.y); });
        var fb2 = (data.floors && data.floors[sc.floor] && data.floors[sc.floor].baseY) || 0;
        addZone(sc.zoneQuad, fb2, Math.max(fb2 + 1, yMax2 + 1.5), sections.indexOf(sc));
      }
      sc.pts.forEach(function(p){ cc2.add(p); });
      if (sc.pts.length) cc2.multiplyScalar(1 / sc.pts.length);
      sc.center.copy(cc2);
      var rad = 1;
      sc.pts.forEach(function(p){ rad = Math.max(rad, p.distanceTo(cc2)); });
      sc.radius = rad;
      sc.pts = null;
      if (sc.rows.length){
        sc.rows.forEach(function(rw){ sc.leftMid.add(rw.L); sc.rightMid.add(rw.R); });
        sc.leftMid.multiplyScalar(1 / sc.rows.length); sc.rightMid.multiplyScalar(1 / sc.rows.length);
      }
    });
    state.sections = sections;
    state.venueRadius = Math.max(1, 0.5 * Math.sqrt(size.x * size.x + size.y * size.y + size.z * size.z));
    state.lastBounds = { size: size.clone(), center: ctr.clone() };
    if (window.Venue3DFx) Venue3DFx.onRebuild();
    if (window.Venue3DMatCenter) Venue3DMatCenter.afterBuild();         // saxlanmış material override-ları yeni qurulan səhnəyə tətbiq olunur
    // kamera: ilk dolanda və səhnə ilk dəfə əlavə olunanda sığdır; sonra istifadəçinin baxışına toxunma
    var total = info.seats + info.chairs;
    var firstFit = total > 0 && !state.fitted;
    var stageAdded = total > 0 && confident && !state.hadStage && state.fitted;
    if (firstFit) state.fitted = true;
    state.hadStage = confident;
    info.unitToMetre = m;
    state.planM = m;
    state.info = info;
    if (state.onInfo) state.onInfo(info);
    if (state.onPlatFoot) { try { state.onPlatFoot(state.platFoot || {}); } catch (err){} }
    if (window.Venue3DMotion) Venue3DMotion.onUpdate({ first: firstFit, stageAdded: stageAdded });
    if (window.Venue3DMove) Venue3DMove.afterUpdate();
    updateCrowds();
    requestRender();
  }

  function buildSeats(root, list){
    state.seatMeshes = [];
    state.seatList = list;
    if (!list.length) return;
    var parts = state.seatParts;
    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();
    if (!parts){
      parts = [{ geometry: new THREE.BoxGeometry(0.45, 0.45, 0.45).translate(0, 0.225, 0), material: new THREE.MeshLambertMaterial({ color: 0xffffff }), tint: true, fallback: true }];
    }
    parts.forEach(function(part){
      var mat = part.material.clone();
      if (part.tint && mat.color) mat.color.setRGB(1, 1, 1);
      var im = new THREE.InstancedMesh(part.geometry, mat, list.length);
      im.userData.shared = false;
      im.userData.tint = !!part.tint;
      im.userData.textured = !!part.textured;
      for (var i = 0; i < list.length; i++){
        var s = list[i];
        dummy.position.set(s.x, s.y, s.z);
        var kS = s.k || state.seatK || 1;
        dummy.scale.set(kS, kS, s.kz || kS);          // en/hündürlük = yan-yana 2D məsafə, dərinlik = sıra addımına sığan (hər yer üçün ayrıca)
        dummy.rotation.set(0, s.yaw + SEAT_FRONT_YAW + (state.seatFrontYaw || 0), 0);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        if (part.tint){
          tmpColor.set(s.color || '#eb5757');
          if (part.textured) tmpColor.lerp(new THREE.Color(0xffffff), 0.45);   // teksturlu modeldə kateqoriya rəngi tekstürü çox qaraltmasın
          im.setColorAt(i, tmpColor);
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      // geometriya hissələr arasında paylaşılır — dispose etmə
      im.geometry.userData = im.geometry.userData || {};
      im.userData.shared = true;
      im.userData.tint = !!part.tint;
      im.material.userData.own = true;
      root.add(im);
      state.seatMeshes.push(im);
    });
  }

  // ---- Oturacaq seçimi: klik -> highlight + nömrə ----
  var raycaster = null, tipEl = null, downPt = null;
  function selectSeat(idx){
    if (state.preview){                         // Preview (alıcı) rejimi: seçimi preview idarə edir, pin/etiket yoxdur
      if (idx != null && state.seatList[idx] && state.seatList[idx].sid && state.preview.onPick) state.preview.onPick(state.seatList[idx].sid, idx);
      return;
    }
    state.selectedIdx = idx;
    state.selectedLabel = idx == null ? null : state.seatList[idx].label;
    drawMarker();
    if (window.Venue3DMotion) Venue3DMotion.onSeatSelected(idx);
    requestRender();
  }
  function drawMarker(){
    if (state.marker && state.marker.parent) state.marker.parent.remove(state.marker);
    state.marker = null;
    var idx = state.selectedIdx;
    if (idx == null || !state.seatList || !state.seatList[idx]){ tipEl.style.display = 'none'; return; }
    var s = state.seatList[idx];
    // sarı highlight yoxdur: seçim yalnız pin (xətt, halqa, şüa) və etiketlə göstərilir
    tipEl.style.display = 'none';      // seçim hint-i indi pinin xəttinin ucundadır (venue3d-motion.js)
  }
  function restoreSelection(){
    if (!tipEl) return;
    var idx = null;
    if (state.selectedLabel && state.seatList){
      for (var i = 0; i < state.seatList.length; i++){
        if (state.seatList[i].label === state.selectedLabel){ idx = i; break; }
      }
    }
    state.selectedIdx = idx;
    drawMarker();
    if (idx != null && window.Venue3DMotion) Venue3DMotion.rebuildPin();
  }
  function updateTip(){
    return;
    if (!tipEl || state.selectedIdx == null) return;
    var s = state.seatList[state.selectedIdx];
    var v = new THREE.Vector3(s.x, s.y + 1.1, s.z).project(state.camera);
    var w = state.container.clientWidth, h = state.container.clientHeight;
    var visible = v.z < 1 && v.z > -1;
    tipEl.style.display = visible ? 'block' : 'none';
    tipEl.style.left = ((v.x * 0.5 + 0.5) * w) + 'px';
    tipEl.style.top = ((-v.y * 0.5 + 0.5) * h) + 'px';
  }
  function setupPicking(){
    raycaster = new THREE.Raycaster();
    tipEl = document.createElement('div');
    tipEl.style.cssText = 'position:absolute;display:none;transform:translate(-50%,-100%);pointer-events:none;' +
      'background:#ffffff;color:#111;font:700 12px Segoe UI,Arial,sans-serif;padding:4px 9px;border-radius:999px;' +
      'white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.5);z-index:6;';
    state.container.appendChild(tipEl);
  }

  // 3D grid göstər / gizlət (brauzerdə yadda qalır)
  function gridWanted(){ try { return localStorage.getItem('grid3dHidden') !== '1'; } catch (err){ return true; } }
  function setGridVisible(v){
    try { localStorage.setItem('grid3dHidden', v ? '0' : '1'); } catch (err){}
    if (state.grid) state.grid.visible = !!v;
    requestRender();
  }

  function fit(){
    if (window.Venue3DMotion) Venue3DMotion.focusOverview();
  }

  window.Venue3D = {
    init: init,
    update: update,
    fit: fit,
    resize: resize,
    rowPitchScale: function(){ return ROW_PITCH_SCALE; },
    isGridVisible: gridWanted,
    setGridVisible: setGridVisible,
    setCrowdSel: function(ids){ state.crowdSel2D = {}; (ids || []).forEach(function(id){ state.crowdSel2D[id] = true; }); updateCrowds(); },          // 2D-də seçilmiş GA-lar: siluetlər görünür
    setOnInfo: function(fn){ state.onInfo = fn; },
    setOnPlatFoot: function(fn){ state.onPlatFoot = fn; if (fn && state.platFoot) fn(state.platFoot); },
    // 3D dünya hərəkətini (metr) 2D vahidlərinə çevirir (ölçü kalibrasiyası + sıra məsafəsi miqyasının tərsi)
    // 3D dünya nöqtəsini (metr) 2D plan koordinatına çevirir (fırlanma mərkəzi üçün)
    worldPointToPlan: function(x, z){
      var m = state.planM || 1, px = x / m, py = z / m, pm = state.planMap;
      if (pm){ var u1 = px * pm.Fx + py * pm.Fy, u = (u1 - pm.dMin * pm.k1) / (1 + pm.k1); px += pm.Fx * (u - u1); py += pm.Fy * (u - u1); }
      return { x: px, y: py };
    },
    sectorLayout: function(id, floor){
      var secs = state.sections || [], lay = (state.info && state.info.layout) || [];
      for (var i = 0; i < secs.length; i++) if (secs[i].id === id && secs[i].floor === floor) return lay[i] || null;
      return null;
    },
    unitToMetre: function(){ return state.planM || 0.03; },          // hələ hesablanmayıbsa 2D-nin standart miqyası
    worldDeltaToPlan: function(dx, dz){
      var m = state.planM || 1, px = dx / m, py = dz / m, pm = state.planMap;
      if (pm){ var fcomp = px * pm.Fx + py * pm.Fy, k = 1 / (1 + pm.k1); px -= pm.Fx * fcomp * (1 - k); py -= pm.Fy * fcomp * (1 - k); }
      return { x: px, y: py };
    },
    lightingDefaults: function(){ return cloneLighting(LIGHT_DEFAULTS); },
    getLighting: function(){ return cloneLighting(state.lighting); },
    setLighting: function(patch){ state.lighting = mergeLighting(state.lighting, patch); applyLighting(); },
    saveLighting: function(){ try { localStorage.setItem(LIGHT_KEY, JSON.stringify(state.lighting)); return true; } catch (err){ return false; } },
    resetLighting: function(){ state.lighting = cloneLighting(LIGHT_DEFAULTS); try { localStorage.removeItem(LIGHT_KEY); } catch (err){} applyLighting(); },
    hasSavedLighting: function(){ try { return !!localStorage.getItem(LIGHT_KEY); } catch (err){ return false; } },
    setPreview: function(p){ state.preview = p || null; if (window.Venue3DMotion) Venue3DMotion.refreshStates(); requestRender(); },
    refreshStates: function(){ if (window.Venue3DMotion) Venue3DMotion.refreshStates(); },
    setPreviewPins: function(sids, hintSids){ if (window.Venue3DMotion) Venue3DMotion.setPreviewPins(sids, hintSids); },
    seatIndexBySid: function(sid){ var L = state.seatList || []; for (var i = 0; i < L.length; i++){ if (L[i].sid === sid) return i; } return -1; },
    get info(){ return state.info; },
    _state: state
  };
})();
