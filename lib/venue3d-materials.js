/* 3D materiallar: divar teksturları və yer səthi (procedural, seamless, çox yüngül).
   - Fayl yoxdur: hər tekstura kiçik canvas-da (128–256 px) bir dəfə çəkilir, yalnız seçiləndə yaranır və paylaşılır.
   - Bütün naxışlar kənarlara görə dövrədir (tile) — təkrarlananda tikiş görünmür. Ölçü metrlə (tile) verilir, UV həndəsəyə yazılır.
   - Divar: akustik panel (qara / bənövşəyi), perforasiya, beton. Yer: açıq beton, tünd beton, taxta. */
(function(){
  'use strict';
  var cache = {};
  function rng(seed){ var s = seed >>> 0; return function(){ s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function speckle(ctx, n, rand, amt){
    var im = ctx.getImageData(0, 0, n, n), d = im.data;
    for (var i = 0; i < d.length; i += 4){ var v = (rand() - 0.5) * amt; d[i] += v; d[i + 1] += v; d[i + 2] += v; }
    ctx.putImageData(im, 0, 0);
  }
  // yumşaq ləkə: kənardan keçəndə o biri tərəfdən də çəkilir → dövrə
  function blob(ctx, n, x, y, r, rgba){
    for (var dx = -n; dx <= n; dx += n) for (var dy = -n; dy <= n; dy += n){
      var g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, rgba); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  function ribs(ctx, x0, y0, w, h, count, c1, c2){
    var rw = w / count;
    for (var i = 0; i < count; i++){
      var g = ctx.createLinearGradient(x0 + i * rw, 0, x0 + (i + 1) * rw, 0);
      g.addColorStop(0, c1); g.addColorStop(0.5, c2); g.addColorStop(1, c1);
      ctx.fillStyle = g; ctx.fillRect(x0 + i * rw, y0, rw + 0.5, h);
    }
  }
  // üfüqi qabırğalar (ribs-in 90° çevrilmişi)
  function ribsH(ctx, x0, y0, w, h, count, c1, c2){
    var rh = h / count;
    for (var i = 0; i < count; i++){
      var g = ctx.createLinearGradient(0, y0 + i * rh, 0, y0 + (i + 1) * rh);
      g.addColorStop(0, c1); g.addColorStop(0.5, c2); g.addColorStop(1, c1);
      ctx.fillStyle = g; ctx.fillRect(x0, y0 + i * rh, w, rh + 0.5);
    }
  }
  var DEFS = {
    'acoustic-foam': { kind: 'wall', name: 'Akustik köpük (şaxmat)', size: 256, tile: 0.6, thumb: '#17171a',
      draw: function(c, n, R){
        var q = n / 2, pad = 2;                                           // 2×2 plitə = bir dövr: şaxmat sırası (şaquli / üfüqi qabırğalar növbələşir) → seamless
        c.fillStyle = '#060607'; c.fillRect(0, 0, n, n);
        for (var ti = 0; ti < 2; ti++) for (var tj = 0; tj < 2; tj++){
          var x = ti * q + pad, y = tj * q + pad, w = q - pad * 2, h = q - pad * 2;
          if ((ti + tj) % 2 === 0) ribs(c, x, y, w, h, 6, '#0a0a0b', '#33343a'); else ribsH(c, x, y, w, h, 6, '#0a0a0b', '#33343a');
          var sg = c.createLinearGradient(0, y, 0, y + h);                // plitənin üst kənarı bir az işıqlı, alt kənarı kölgəli
          sg.addColorStop(0, 'rgba(255,255,255,0.06)'); sg.addColorStop(0.15, 'rgba(255,255,255,0)'); sg.addColorStop(0.85, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.35)');
          c.fillStyle = sg; c.fillRect(x, y, w, h);
        }
        speckle(c, n, R, 6);
      } },
    'acoustic-dark': { kind: 'wall', name: 'Akustik panel (qara)', size: 128, tile: 0.6, thumb: '#26282d',
      draw: function(c, n, R){ ribs(c, 0, 0, n, n, 8, '#17181c', '#2d2f35'); speckle(c, n, R, 9); } },
    'acoustic-mauve': { kind: 'wall', name: 'Akustik panel (bənövşəyi)', size: 256, tile: 2.4, thumb: '#7a5a78',
      draw: function(c, n, R){
        ribs(c, 0, 0, n, n, 16, '#17181c', '#2b2d33');
        [[8, 14, 72, 150], [96, 58, 62, 176], [168, 10, 80, 112], [168, 138, 76, 104], [12, 182, 64, 62]].forEach(function(p){
          ribs(c, p[0], p[1], p[2], p[3], Math.round(p[2] / 9), '#5b3d57', '#86637f');
          c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 1.5; c.strokeRect(p[0] + 0.5, p[1] + 0.5, p[2] - 1, p[3] - 1);
        });
        speckle(c, n, R, 8);
      } },
    'perforated': { kind: 'wall', name: 'Perforasiya (qara)', size: 128, tile: 0.5, thumb: '#2a2c31',
      draw: function(c, n, R){
        c.fillStyle = '#2a2c31'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 8; i++) for (var j = 0; j < 8; j++){
          var x = i * 16 + 8, y = j * 16 + 8;
          c.fillStyle = '#34363c'; c.beginPath(); c.arc(x, y, 4.6, 0, 6.2832); c.fill();
          c.fillStyle = '#0f1013'; c.beginPath(); c.arc(x, y, 3.2, 0, 6.2832); c.fill();
        }
        speckle(c, n, R, 8);
      } },
    'concrete-wall': { kind: 'wall', name: 'Beton (divar)', size: 128, tile: 2, thumb: '#7d8086',
      draw: function(c, n, R){
        c.fillStyle = '#7d8086'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 16; i++) blob(c, n, R() * n, R() * n, 18 + R() * 30, R() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)');
        speckle(c, n, R, 16);
      } },
    'slate-dark': { kind: 'floor', name: 'Tünd daş (bulud tonlu plitə)', size: 256, tile: 1.2, thumb: '#3a3a3f',
      draw: function(c, n, R){
        var q = n / 2;                                                    // 2×2 plitə = bir dövr (seamless). Mərmərdən fərqi: iri bulud kimi ton keçidləri, az və nazik damar, bir-iki tünd çat
        c.fillStyle = '#2b2b2f'; c.fillRect(0, 0, n, n);
        for (var ti = 0; ti < 2; ti++) for (var tj = 0; tj < 2; tj++){
          var x = ti * q, y = tj * q, tone = 42 + Math.floor(R() * 14);
          c.save(); c.beginPath(); c.rect(x, y, q, q); c.clip();
          c.fillStyle = 'rgb(' + tone + ',' + tone + ',' + (tone + 3) + ')'; c.fillRect(x, y, q, q);
          for (var b = 0; b < 7; b++){                                     // iri bulud ləkələri
            var bx = x + R() * q, by = y + R() * q, br = 40 + R() * 55, gg = c.createRadialGradient(bx, by, 0, bx, by, br);
            gg.addColorStop(0, R() < 0.5 ? 'rgba(255,255,255,0.075)' : 'rgba(0,0,0,0.16)'); gg.addColorStop(1, 'rgba(0,0,0,0)');
            c.fillStyle = gg; c.fillRect(bx - br, by - br, br * 2, br * 2);
          }
          for (var v = 0; v < 3; v++){                                     // az, nazik açıq damar
            var vx = x + R() * q, vy = y + R() * q;
            c.strokeStyle = 'rgba(215,215,222,' + (0.12 + R() * 0.22).toFixed(2) + ')'; c.lineWidth = 0.4 + R() * 0.4;
            c.beginPath(); c.moveTo(vx, vy);
            for (var k = 0; k < 3; k++){ vx += (R() - 0.5) * 55; vy += (R() - 0.5) * 55; c.lineTo(vx, vy); }
            c.stroke();
          }
          if (R() < 0.6){                                                  // tünd çat
            var wx = x + 12 + R() * (q - 24), wy = y + 12 + R() * (q - 24);
            c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 1 + R() * 0.8; c.beginPath(); c.moveTo(wx, wy); c.lineTo(wx + (R() - 0.5) * 36, wy + (R() - 0.5) * 36); c.lineTo(wx + (R() - 0.5) * 50, wy + (R() - 0.5) * 50); c.stroke();
          }
          c.restore();
          c.strokeStyle = 'rgba(120,120,130,0.2)'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, q - 1, q - 1);
        }
        speckle(c, n, R, 6);
      } },
    'marble-dark': { kind: 'floor', name: 'Tünd mərmər (plitə)', size: 256, tile: 1.2, thumb: '#3b3c41',
      draw: function(c, n, R){
        var q = n / 2;                                                    // 2×2 plitə = bir dövr; hər plitə öz tonu və damarları ilə, kənarda nazik fuqa → seamless
        c.fillStyle = '#2a2b2f'; c.fillRect(0, 0, n, n);
        for (var ti = 0; ti < 2; ti++) for (var tj = 0; tj < 2; tj++){
          var x = ti * q, y = tj * q, tone = 40 + Math.floor(R() * 20);
          c.save(); c.beginPath(); c.rect(x, y, q, q); c.clip();
          c.fillStyle = 'rgb(' + tone + ',' + (tone + 1) + ',' + (tone + 5) + ')'; c.fillRect(x, y, q, q);
          for (var b = 0; b < 4; b++){                                     // bulud kimi ton keçidləri (plitə daxilində)
            var bx = x + R() * q, by = y + R() * q, br = 30 + R() * 40, gg = c.createRadialGradient(bx, by, 0, bx, by, br);
            gg.addColorStop(0, R() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.12)'); gg.addColorStop(1, 'rgba(0,0,0,0)');
            c.fillStyle = gg; c.fillRect(bx - br, by - br, br * 2, br * 2);
          }
          for (var v = 0; v < 6; v++){                                     // açıq damarlar
            var vx = x + R() * q, vy = y + R() * q;
            c.strokeStyle = 'rgba(205,205,212,' + (0.10 + R() * 0.25).toFixed(2) + ')'; c.lineWidth = 0.4 + R() * 0.5;
            c.beginPath(); c.moveTo(vx, vy);
            c.bezierCurveTo(vx + (R() - 0.5) * 90, vy + (R() - 0.5) * 90, vx + (R() - 0.5) * 120, vy + (R() - 0.5) * 120, vx + (R() - 0.5) * 150, vy + (R() - 0.5) * 150);
            c.stroke();
          }
          for (var w = 0; w < 2; w++){                                     // tünd damarlar
            var wx = x + R() * q, wy = y + R() * q;
            c.strokeStyle = 'rgba(0,0,0,' + (0.2 + R() * 0.25).toFixed(2) + ')'; c.lineWidth = 0.5 + R() * 0.6;
            c.beginPath(); c.moveTo(wx, wy); c.lineTo(wx + (R() - 0.5) * 50, wy + (R() - 0.5) * 50); c.stroke();
          }
          c.restore();
          c.strokeStyle = 'rgba(150,150,160,0.22)'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, q - 1, q - 1);       // fuqa xətti
        }
        speckle(c, n, R, 7);
      } },
    'concrete-light': { kind: 'floor', name: 'Beton (açıq, cilalı)', size: 256, tile: 4, thumb: '#a3a6ab',
      draw: function(c, n, R){
        c.fillStyle = '#9fa2a7'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 22; i++) blob(c, n, R() * n, R() * n, 24 + R() * 50, R() < 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)');
        speckle(c, n, R, 9);
      } },
    'concrete-dark': { kind: 'floor', name: 'Beton (tünd)', size: 256, tile: 4, thumb: '#4a4d53',
      draw: function(c, n, R){
        c.fillStyle = '#44474d'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 22; i++) blob(c, n, R() * n, R() * n, 24 + R() * 50, R() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)');
        speckle(c, n, R, 9);
      } },
    'carpet-red': { kind: 'plat', name: 'Xalça (qırmızı)', size: 128, tile: 1.2, thumb: '#6b1420',
      draw: function(c, n, R){
        c.fillStyle = '#681322'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 18; i++) blob(c, n, R() * n, R() * n, 14 + R() * 26, R() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)');
        speckle(c, n, R, 34);
      } },
    'carpet-dark': { kind: 'plat', name: 'Xalça (tünd)', size: 128, tile: 1.2, thumb: '#2a2a30',
      draw: function(c, n, R){
        c.fillStyle = '#26262b'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 18; i++) blob(c, n, R() * n, R() * n, 14 + R() * 26, R() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.14)');
        speckle(c, n, R, 28);
      } },
    'rubber-dots': { kind: 'plat', name: 'Rezin (nöqtəli)', size: 128, tile: 0.6, thumb: '#222428',
      draw: function(c, n, R){
        c.fillStyle = '#1c1d20'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 8; i++) for (var j = 0; j < 8; j++){
          var x = i * 16 + 8, y = j * 16 + 8, g = c.createRadialGradient(x - 1.5, y - 1.5, 0.5, x, y, 5.6);
          g.addColorStop(0, '#3a3c42'); g.addColorStop(1, '#16171a');
          c.fillStyle = g; c.beginPath(); c.arc(x, y, 5.6, 0, 6.2832); c.fill();
        }
        speckle(c, n, R, 6);
      } },
    'tile-light': { kind: 'plat', name: 'Kafel (açıq)', size: 256, tile: 2.4, thumb: '#c9cbcf',
      draw: function(c, n, R){
        var q = n / 2;
        c.fillStyle = '#8d9096'; c.fillRect(0, 0, n, n);
        for (var ti = 0; ti < 2; ti++) for (var tj = 0; tj < 2; tj++){
          var t = 196 + Math.floor(R() * 16);
          c.fillStyle = 'rgb(' + t + ',' + (t + 2) + ',' + (t + 6) + ')'; c.fillRect(ti * q + 2, tj * q + 2, q - 4, q - 4);
          blob(c, n, ti * q + q * (0.3 + R() * 0.4), tj * q + q * (0.3 + R() * 0.4), 30 + R() * 30, 'rgba(255,255,255,0.12)');
        }
        speckle(c, n, R, 6);
      } },
    'steel-plate': { kind: 'plat', name: 'Polad lövhə (rombik)', size: 128, tile: 0.8, thumb: '#6c7078',
      draw: function(c, n, R){
        c.fillStyle = '#5f636b'; c.fillRect(0, 0, n, n);
        for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++){
          var x = i * 32 + 16, y = j * 32 + 16, a = ((i + j) % 2) ? 0.7854 : -0.7854;
          for (var dx = -n; dx <= n; dx += n) for (var dy = -n; dy <= n; dy += n){
            c.save(); c.translate(x + dx, y + dy); c.rotate(a);
            var g = c.createLinearGradient(-10, 0, 10, 0); g.addColorStop(0, '#42464d'); g.addColorStop(0.5, '#9a9ea6'); g.addColorStop(1, '#42464d');
            c.fillStyle = g; c.fillRect(-10, -3, 20, 6); c.restore();
          }
        }
        speckle(c, n, R, 8);
      } },
    'wood-dark': { kind: 'plat', name: 'Taxta (tünd)', size: 256, tile: 3, thumb: '#4a3020', pbr: { bump: 3.2, rough: [0.34, 0.62], gap: 0.95, normalScale: 1, env: 0.55 },
      draw: function(c, n, R){
        var pl = 8, ph = n / pl;
        for (var r = 0; r < pl; r++){
          var off = Math.floor(R() * n), x = -off;
          while (x < n){
            var len = 70 + Math.floor(R() * 90), t = 0.8 + R() * 0.35;
            for (var dx = -n; dx <= n; dx += n){
              c.fillStyle = 'rgb(' + Math.round(78 * t) + ',' + Math.round(50 * t) + ',' + Math.round(32 * t) + ')'; c.fillRect(x + dx, r * ph, len, ph);
              c.strokeStyle = 'rgba(10,5,2,0.6)'; c.lineWidth = 1; c.strokeRect(x + dx + 0.5, r * ph + 0.5, len - 1, ph - 1);
            }
            x += len;
          }
        }
        c.strokeStyle = 'rgba(20,10,4,0.2)'; c.lineWidth = 1;
        for (var g = 0; g < 70; g++){ var gy = R() * n, gx = R() * n, gl = 30 + R() * 80; for (var d2 = -n; d2 <= n; d2 += n){ c.beginPath(); c.moveTo(gx + d2, gy); c.lineTo(gx + d2 + gl, gy); c.stroke(); } }
        speckle(c, n, R, 8);
      } },
    'wood': { kind: 'floor', name: 'Taxta (parket)', size: 256, tile: 3, thumb: '#9a6b3f', pbr: { bump: 3.2, rough: [0.30, 0.58], gap: 0.95, normalScale: 1, env: 0.55 },
      draw: function(c, n, R){
        var pl = 8, ph = n / pl;
        for (var r = 0; r < pl; r++){
          var off = Math.floor(R() * n), x = -off, k = 0;
          while (x < n){
            var len = 70 + Math.floor(R() * 90), t = 0.85 + R() * 0.3;
            for (var dx = -n; dx <= n; dx += n){
              c.fillStyle = 'rgb(' + Math.round(150 * t) + ',' + Math.round(104 * t) + ',' + Math.round(62 * t) + ')';
              c.fillRect(x + dx, r * ph, len, ph);
              c.strokeStyle = 'rgba(40,24,10,0.5)'; c.lineWidth = 1; c.strokeRect(x + dx + 0.5, r * ph + 0.5, len - 1, ph - 1);
            }
            x += len; k++;
          }
        }
        c.strokeStyle = 'rgba(60,36,16,0.18)'; c.lineWidth = 1;
        for (var g = 0; g < 70; g++){ var gy = R() * n, gx = R() * n, gl = 30 + R() * 80; for (var d2 = -n; d2 <= n; d2 += n){ c.beginPath(); c.moveTo(gx + d2, gy); c.lineTo(gx + d2 + gl, gy); c.stroke(); } }
        speckle(c, n, R, 8);
      } }
  };
  // ---- PBR: albedo-dan procedural xəritələr (fayl yoxdur) ----
  // hündürlük = albedo parlaqlığı (taxta aralıqları qaranlıq = çuxur). Normal xəritə Sobel ilə (kənarlar dövrə). roughness G, metalness B, AO R (glTF paketi).
  var pbrCache = {}, pbrFlag = { on: true, env: 0.55 };
  try { var pf = JSON.parse(localStorage.getItem('venue3d.pbr.v1') || 'null'); if (pf){ pbrFlag.on = pf.on !== false; if (pf.env >= 0 && pf.env <= 2) pbrFlag.env = pf.env; } } catch (e0){}
  function savePbr(){ try { localStorage.setItem('venue3d.pbr.v1', JSON.stringify(pbrFlag)); } catch (e1){} }
  function pbrMaps(id){
    if (pbrCache[id]) return pbrCache[id];
    var d = DEFS[id], b = build(id); if (!d || !d.pbr || !b) return null;
    var n = b.canvas.width, src = b.canvas.getContext('2d').getImageData(0, 0, n, n).data, N = n * n, h = new Float32Array(N), i, x, y;
    for (i = 0; i < N; i++) h[i] = (0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2]) / 255;
    var blur = new Float32Array(N);                                                   // 5×5 orta (dövrə): çuxur = yerli ortalamadan aşağı
    for (y = 0; y < n; y++) for (x = 0; x < n; x++){
      var sum = 0; for (var yy = -2; yy <= 2; yy++) for (var xx = -2; xx <= 2; xx++) sum += h[((y + yy + n) % n) * n + ((x + xx + n) % n)];
      blur[y * n + x] = sum / 25;
    }
    var P = d.pbr, nrm = document.createElement('canvas'), rgh = document.createElement('canvas'); nrm.width = nrm.height = rgh.width = rgh.height = n;
    var nc = nrm.getContext('2d'), rc = rgh.getContext('2d'), ni = nc.createImageData(n, n), ri = rc.createImageData(n, n), s = P.bump || 2;
    for (y = 0; y < n; y++) for (x = 0; x < n; x++){
      var xl = (x + n - 1) % n, xr = (x + 1) % n, yu = (y + n - 1) % n, yd = (y + 1) % n;
      var dzdx = ((h[y * n + xr] - h[y * n + xl]) * 0.5), dzdy = ((h[yu * n + x] - h[yd * n + x]) * 0.5);   // v yuxarı = canvas yuxarı
      var nx = -dzdx * s * 4, ny = -dzdy * s * 4, nz = 1, l = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l;
      var o = (y * n + x) * 4;
      ni.data[o] = (nx * 0.5 + 0.5) * 255; ni.data[o + 1] = (ny * 0.5 + 0.5) * 255; ni.data[o + 2] = (nz * 0.5 + 0.5) * 255; ni.data[o + 3] = 255;
      var cav = Math.max(0, Math.min(1, (blur[y * n + x] - h[y * n + x]) * 6)), lum = h[y * n + x];
      var rough = P.rough[0] + (P.rough[1] - P.rough[0]) * (1 - lum) + (P.gap - P.rough[1]) * cav;    // lak: hamar; aralıq / dən: kobud
      ri.data[o] = 255 * (1 - 0.55 * cav); ri.data[o + 1] = Math.max(0, Math.min(1, rough)) * 255; ri.data[o + 2] = 0; ri.data[o + 3] = 255;
    }
    nc.putImageData(ni, 0, 0); rc.putImageData(ri, 0, 0);
    function mk(cv){ var t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if ('colorSpace' in t) t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; }
    pbrCache[id] = { normal: mk(nrm), rough: mk(rgh), normalCanvas: nrm, roughCanvas: rgh };
    return pbrCache[id];
  }
  function isPbr(id){ return !!(pbrFlag.on && DEFS[id] && DEFS[id].pbr); }
  // PBR mühit işığı: RoomEnvironment (PMREM) — metal / lak səthlər yalnız bununla düzgün parlayır. Yalnız PBR material işlənəndə qoşulur.
  // DİQQƏT: scene.environment qoyulmur — r183-də o, Lambert / Phong materialları da işıqlandırıb bütün səhnəni ağardır. Yalnız PBR materialın öz envMap-ı.
  var envTex = null, pbrMats = [];
  function ensureEnv(){
    var S = window.Venue3D && Venue3D._state; if (envTex || !S || !S.renderer || !THREE.RoomEnvironment) return envTex;
    var pm = new THREE.PMREMGenerator(S.renderer); envTex = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture; pm.dispose(); return envTex;
  }
  function envScaleOf(P){ return (P && P.env != null ? P.env : 1) * pbrFlag.env / 0.55; }
  function applyEnvIntensity(){ pbrMats.forEach(function(m){ m.envMapIntensity = envScaleOf(DEFS[m.userData.pbrId] && DEFS[m.userData.pbrId].pbr); }); var S = window.Venue3D && Venue3D._state; if (S) S.requestRender(); }
  function clearEnv(){}
  // Material: PBR (MeshStandardMaterial) və ya köhnə (MeshLambertMaterial + map). opts: color, vertexColors
  function make(id, opts){
    opts = opts || {};
    var tex = DEFS[id] ? build(id).tex : null;
    if (tex && isPbr(id)){
      var m = pbrMaps(id), P = DEFS[id].pbr;
      var mat = new THREE.MeshStandardMaterial({ map: tex, normalMap: m.normal, normalScale: new THREE.Vector2(P.normalScale || 1, P.normalScale || 1), roughnessMap: m.rough, metalnessMap: m.rough, roughness: 1, metalness: 1, color: opts.color != null ? opts.color : 0xffffff, vertexColors: !!opts.vertexColors });
      mat.userData.pbrId = id; mat.envMap = ensureEnv(); mat.envMapIntensity = envScaleOf(P); pbrMats.push(mat);
      return mat;
    }
    var lm = new THREE.MeshLambertMaterial({ vertexColors: !!opts.vertexColors, color: opts.color != null ? opts.color : 0xffffff });
    if (tex) lm.map = tex;
    return lm;
  }
  function seedOf(id){ var h = 7; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return h; }
  function build(id){
    var d = DEFS[id]; if (!d) return null;
    if (cache[id]) return cache[id];
    var cv = document.createElement('canvas'); cv.width = cv.height = d.size;
    var ctx = cv.getContext('2d'); d.draw(ctx, d.size, rng(seedOf(id)));
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4; tex.needsUpdate = true;
    cache[id] = { tex: tex, tile: d.tile, canvas: cv };
    return cache[id];
  }
  // BoxGeometry UV: uzun üzlər (±z) boyunca metrlə, uOff = əvvəlki hissələrin uzunluğu (halqa divarında naxış davam etsin)
  function boxUV(geo, w, h, d, tile, uOff){
    var uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (var f = 0; f < 6; f++) for (var v = 0; v < 4; v++){
      var i = f * 4 + v, a = uv.getX(i) * dims[f][0] / tile, b = uv.getY(i) * dims[f][1] / tile;
      if (f >= 4 && uOff) a += uOff / tile;
      uv.setXY(i, a, b);
    }
    uv.needsUpdate = true;
  }
  function planeUV(geo, wm, hm, tile){
    var uv = geo.attributes.uv;
    for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * wm / tile, uv.getY(i) * hm / tile);
    uv.needsUpdate = true;
  }

  // ---- Panel: yer səthi və divar teksturu (xəritə üzrə standart) ----
  var panel = null, cfgApi = { floor: '', wall: '', floorScale: 1, wallScale: 1, plat: '', platTex: '', platScale: 1 };
  function clampScale(v){ v = parseFloat(v); return isFinite(v) ? Math.max(0.25, Math.min(4, v)) : 1; }
  function thumb(id){
    var d = DEFS[id], b = build(id); if (!b) return '';
    var t = document.createElement('canvas'); t.width = t.height = 40; var c = t.getContext('2d');
    c.drawImage(b.canvas, 0, 0, 40, 40); return t.toDataURL('image/png');
  }
  function refresh(){
    if (!panel) return;
    Array.prototype.forEach.call(panel.querySelectorAll('button[data-k]'), function(b){
      var on = (cfgApi[b.getAttribute('data-k')] || '') === b.getAttribute('data-id');
      b.style.borderColor = on ? '#2f6fd6' : 'rgba(255,255,255,.16)'; b.style.background = on ? '#2b3a55' : '#24272d';
    });
    var pbOn = panel.querySelector('input[data-pbr="on"]'), pbEnv = panel.querySelector('input[data-pbr="env"]'), pbV = panel.querySelector('span[data-pbr="envv"]');
    if (pbOn) pbOn.checked = pbrFlag.on; if (pbEnv && document.activeElement !== pbEnv) pbEnv.value = pbrFlag.env; if (pbV) pbV.textContent = (Math.round(pbrFlag.env * 100) / 100);
    var pc = panel.querySelector('input[data-c="plat"]'), pt = panel.querySelector('span[data-cv="plat"]');
    if (pc && document.activeElement !== pc) pc.value = cfgApi.plat || '#b1b5be';
    if (pt) pt.textContent = cfgApi.plat || 'standart';
    ['floor', 'wall', 'plat'].forEach(function(k){
      var inp = panel.querySelector('input[data-s="' + k + '"]'), val = panel.querySelector('span[data-v="' + k + '"]'), sc = cfgApi[k + 'Scale'] || 1;
      if (inp && document.activeElement !== inp) inp.value = sc;
      if (val) val.textContent = '×' + (Math.round(sc * 100) / 100);
    });
  }
  function emit(commit){ if (window.Venue3DMat.onChange) window.Venue3DMat.onChange({ floor: cfgApi.floor, wall: cfgApi.wall, floorScale: cfgApi.floorScale, wallScale: cfgApi.wallScale, plat: cfgApi.plat, platTex: cfgApi.platTex, platScale: cfgApi.platScale }, commit); }
  function pick(k, id){ cfgApi[k] = id; refresh(); emit(true); }
  function buildPanel(){
    var S = window.Venue3D && Venue3D._state; if (!S || !S.container) return;
    panel = document.createElement('div');
    panel.style.cssText = 'position:absolute;right:10px;top:48px;z-index:9;width:300px;max-height:calc(100% - 70px);overflow-y:auto;display:none;background:rgba(20,22,26,.94);color:#e6e6e6;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);';
    ['pointerdown', 'pointerup', 'wheel', 'mousedown', 'dblclick', 'keydown', 'click'].forEach(function(ev){ panel.addEventListener(ev, function(e){ e.stopPropagation(); }); });
    var html = '<div style="font-weight:800;font-size:13px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;"><span>🎨 Material</span><button type="button" data-x="1" style="width:auto;margin:0;padding:2px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#fff;cursor:pointer;">✕</button></div>';
    function section(title, k, kind, none, sk){
      var kinds = [].concat(kind);
      var h = '<div style="font-weight:700;color:#93c5fd;margin:8px 0 6px;">' + title + '</div><div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">';
      h += '<button type="button" data-k="' + k + '" data-id="" style="margin:0;padding:6px;border:1px solid rgba(255,255,255,.16);border-radius:8px;color:#e6e6e6;cursor:pointer;font-size:11px;text-align:left;">' + none + '</button>';
      Object.keys(DEFS).forEach(function(id){
        if (kinds.indexOf(DEFS[id].kind) < 0) return;
        h += '<button type="button" data-k="' + k + '" data-id="' + id + '" style="margin:0;padding:6px;border:1px solid rgba(255,255,255,.16);border-radius:8px;color:#e6e6e6;cursor:pointer;font-size:11px;text-align:left;display:flex;gap:6px;align-items:center;"><span data-th="' + id + '" style="width:22px;height:22px;border-radius:4px;flex:0 0 22px;background:' + DEFS[id].thumb + ';"></span><span>' + DEFS[id].name + '</span></button>';
      });
      h += '</div>';
      return h + '<label style="display:flex;align-items:center;gap:8px;margin:8px 0 0;" title="Teksturanın ölçüsü: kiçik = sıx naxış, böyük = iri naxış"><span style="flex:0 0 70px;color:#c7cad1;">Ölçü (en)</span><input type="range" data-s="' + (sk || k) + '" min="0.25" max="4" step="0.05" value="1" style="flex:1;min-width:0;"><span data-v="' + (sk || k) + '" style="flex:0 0 38px;text-align:right;color:#fff;font-variant-numeric:tabular-nums;">×1</span></label>';
    }
    html += '<div style="border:1px solid rgba(147,197,253,.35);border-radius:8px;padding:6px 8px;margin:0 0 8px;background:rgba(47,111,214,.08);"><label style="display:flex;align-items:center;gap:8px;font-weight:700;color:#93c5fd;" title="PBR: taxta kimi materiallar real parıltı, mikro-relyef (normal xəritə) və kobudluq xəritəsi ilə çəkilir (MeshStandardMaterial). Export-a da yazılır."><input type="checkbox" data-pbr="on"> PBR materiallar</label><label style="display:flex;align-items:center;gap:8px;margin:6px 0 0;" title="Mühit işığı (yansıma): PBR səthlərin parıltısı"><span style="flex:0 0 70px;color:#c7cad1;">Mühit işığı</span><input type="range" min="0" max="1.5" step="0.05" data-pbr="env" style="flex:1;min-width:0;"><span data-pbr="envv" style="width:34px;text-align:right;"></span></label><div style="color:#9aa0aa;margin-top:4px;line-height:1.35;">PBR olan: Taxta (parket), Taxta (tünd). Digərləri əvvəlki kimi.</div></div>';
    html += '<div style="font-weight:700;color:#93c5fd;margin:8px 0 6px;">Sektor platformaları (hamısı)</div><label style="display:flex;align-items:center;gap:8px;margin:0 0 4px;" title="Bütün sektorların platforma rəngi (seçim etmədən). Sektor üçün ayrıca rəng seçilibsə o üstünlük təşkil edir; tekstura ilə birlikdə tint kimi işləyir"><input type="color" data-c="plat" value="#b1b5be" style="width:44px;height:26px;padding:0;border:none;background:none;"><span data-cv="plat" style="flex:1;color:#c7cad1;">standart</span><button type="button" data-cr="plat" style="width:auto;margin:0;padding:3px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#fff;cursor:pointer;font-size:11px;">↺ sıfırla</button></label>';
    html += section('Platforma teksturu (hamısı)', 'platTex', ['plat', 'floor'], 'Yoxdur (yalnız rəng)', 'plat');
    html += section('Yer səthi', 'floor', 'floor', 'Standart (tünd)');
    html += section('Divar teksturu (standart)', 'wall', 'wall', 'Yoxdur (rəng)');
    html += '<div style="color:#9aa0aa;margin-top:8px;line-height:1.4;">Divarı shape-dən yaradanda hər divar üçün tekstura və ölçünü ayrıca da seçmək olar. Tekstura canvas ilə çəkilir (fayl yoxdur), seamless və yüngüldür.</div>';
    panel.innerHTML = html;
    panel.addEventListener('input', function(e){
      var t0 = e.target; if (t0 && t0.getAttribute && t0.getAttribute('data-pbr') === 'env'){ pbrFlag.env = parseFloat(t0.value) || 0; savePbr(); applyEnvIntensity(); refresh(); return; }
      var t = e.target; if (t && t.getAttribute && t.getAttribute('data-c') === 'plat'){ cfgApi.plat = t.value; refresh(); emit(false); return; }
      if (!t || !t.getAttribute || !t.getAttribute('data-s')) return;
      cfgApi[t.getAttribute('data-s') + 'Scale'] = clampScale(t.value); refresh(); emit(false);
    });
    panel.addEventListener('change', function(e){
      var t0 = e.target; if (t0 && t0.getAttribute && t0.getAttribute('data-pbr') === 'on'){ pbrFlag.on = !!t0.checked; savePbr(); if (!pbrFlag.on) clearEnv(); emit(false); return; }
      var t = e.target; if (t && t.getAttribute && t.getAttribute('data-c') === 'plat'){ cfgApi.plat = t.value; refresh(); emit(true); return; }
      if (!t || !t.getAttribute || !t.getAttribute('data-s')) return;
      cfgApi[t.getAttribute('data-s') + 'Scale'] = clampScale(t.value); refresh(); emit(true);
    });
    panel.addEventListener('click', function(e){
      var b = e.target.closest && e.target.closest('button');
      if (!b) return;
      if (b.getAttribute('data-x')){ panel.style.display = 'none'; return; }
      if (b.getAttribute('data-cr') === 'plat'){ cfgApi.plat = ''; refresh(); emit(true); return; }
      if (b.getAttribute('data-k')) pick(b.getAttribute('data-k'), b.getAttribute('data-id'));
    });
    S.container.appendChild(panel);
    if (window.Venue3DMatCenter) Venue3DMatCenter.buildSection(panel, panel.children[1] || null);       // Bütün materiallar bölməsi (başlıqdan sonra)
  }
  function togglePanel(){
    if (window.Venue3DMatCenter && Venue3DMatCenter.toggleManager){ Venue3DMatCenter.toggleManager(); return; }          // yeni Material Manager (Blender / C4D üslubu)
    if (!panel) buildPanel(); if (!panel) return;
    var show = panel.style.display === 'none';
    panel.style.display = show ? 'block' : 'none';
    if (show && window.Venue3DMatCenter) Venue3DMatCenter.refresh();
    if (show){
      Array.prototype.forEach.call(panel.querySelectorAll('span[data-th]'), function(sp){ if (!sp.getAttribute('data-done')){ sp.setAttribute('data-done', '1'); var u = thumb(sp.getAttribute('data-th')); if (u) sp.style.background = 'url(' + u + ') center/cover'; } });
      refresh();
    }
  }

  window.Venue3DMat = {
    onChange: null,
    get cfg(){ return cfgApi; },
    set cfg(v){ if (window.Venue3DMatCenter) Venue3DMatCenter.overrides = (v && v.ov) || {}; cfgApi = { floor: (v && v.floor) || '', wall: (v && v.wall) || '', floorScale: clampScale(v && v.floorScale), wallScale: clampScale(v && v.wallScale), plat: (v && v.plat) || '', platTex: (v && v.platTex) || '', platScale: clampScale(v && v.platScale) }; refresh(); },
    list: function(kind){ return Object.keys(DEFS).filter(function(id){ return DEFS[id].kind === kind; }).map(function(id){ return { id: id, name: DEFS[id].name }; }); },
    has: function(id){ return !!DEFS[id]; },
    tex: function(id){ var b = build(id); return b ? b.tex : null; },
    tile: function(id){ return DEFS[id] ? DEFS[id].tile : 1; },
    // Material Manager üçün: tekstura siyahısı, önizləmə, seçim, ölçü, platforma rəngi, qlobal PBR
    ui: {
      defs: function(kinds){ kinds = [].concat(kinds); return Object.keys(DEFS).filter(function(id){ return kinds.indexOf(DEFS[id].kind) >= 0; }).map(function(id){ return { id: id, name: DEFS[id].name, kind: DEFS[id].kind, pbr: !!DEFS[id].pbr, swatch: DEFS[id].thumb }; }); },
      thumb: function(id){ return DEFS[id] ? thumb(id) : ''; },
      cfg: function(){ return JSON.parse(JSON.stringify(cfgApi)); },
      setTex: function(k, id){ pick(k, id || ''); },
      setScale: function(k, v, commit){ cfgApi[k + 'Scale'] = clampScale(v); emit(commit !== false); },
      setPlatColor: function(hex, commit){ cfgApi.plat = hex || ''; emit(commit !== false); },
      setEnv: function(v){ pbrFlag.env = Math.max(0, Math.min(2, parseFloat(v) || 0)); savePbr(); applyEnvIntensity(); },
      setPbrOn: function(on){ pbrFlag.on = !!on; savePbr(); emit(false); }
    },
    make: make, isPbr: isPbr, pbrMaps: pbrMaps, ensureEnv: ensureEnv,
    pbrInfo: function(){ return { on: pbrFlag.on, env: pbrFlag.env, ids: Object.keys(DEFS).filter(function(k){ return !!DEFS[k].pbr; }) }; },
    setPbr: function(on, env){ pbrFlag.on = !!on; if (env != null) pbrFlag.env = env; savePbr(); if (!pbrFlag.on) clearEnv(); emit(false); },
    boxUV: boxUV, planeUV: planeUV, togglePanel: togglePanel
  };
})();
