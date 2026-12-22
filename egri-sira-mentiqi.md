# Əyri sıra (curve) məntiqi — "javad constructor" layihəsində necə işləyir

> Bu sənəd başqa plagində **eyni məntiqi** təkrarlamaq üçündür. Kod `index.html` (2D redaktor) və `lib/venue3d.js` (3D) fayllarından götürülüb. Funksiya adları orijinaldadır ki, axtarıb tapmaq asan olsun.
> Koordinat sistemi: **SVG, y aşağıya doğrudur**. Bucaqlar radianla, `atan2(y, x)` ilə. SVG-də müsbət fırlanma saat əqrəbi istiqamətindədir (ekranda).

---

## 0. Ümumi şəkil

Layihədə sıranın əyilməsini yaradan **üç ayrı mexanizm** var. Üçü də eyni ana prinsipə əsaslanır:

> **Sıranın əyriliyi saxlanılmır.** Hər yerin (oturacağın) mütləq koordinatı (`cx`, `cy`) SVG-də `<circle>` kimi saxlanılır. Əyrilik lazım olanda yerlərin koordinatlarından **geri ölçülür** (`readRowCurve`) və dəyişdiriləndə yerlər **yenidən hesablanıb yazılır** (`applyRowTurtle`).

| # | Mexanizm | Harada | Nə üçündür |
|---|---|---|---|
| A | **Əyri sıra aləti** (3 klik) | `computeCurvedRow`, `commitCurvedRow` | Boş yerdə yeni əyri sıra çəkmək |
| B | **Sıranın əyilməsi (°)** | `readRowCurve`, `applyRowTurtle`, `setRowCurveDeg` | Mövcud sıranın əyilməsini slayderlə dəyişmək |
| C | **Sektor əyilməsi (warp)** | `warpPoint` (generate funksiyasında) | Bütün sektoru (çoxlu sıra) mərkəz ətrafında əymək, sıralar konsentrik qalır |

3D tərəfdə əyrilik üçün **ayrıca məntiq yoxdur**: 3D yalnız yerlərin 2D koordinatlarını oxuyur. Əyri sıra aşkarlandıqda platforma blok yerinə yerlərin izi ilə gedən zolaq olur (bax §5).

Sabitlər:

```js
const RADIUS = 6;              // oturacaq radiusu (2D vahid)
const CURVED_MAX_BEND = 0.48;  // əyilmə (sagitta) chord-un maksimum 48%-i
const CURVE_LIMIT = 175;       // B mexanizmində ümumi əyilmə həddi (°)
// seat spacing standart 18 (min = RADIUS*2 = 12)
```

---

## 1. Mexanizm A — Əyri sıra aləti (3 klik)

### 1.1 İstifadəçi axını

1. **Klik 1** — birinci yer `A`.
2. **Klik 2** — sonuncu yer `B`. `A`-dan ən azı **bir yer addımı** (spacing) uzaqda olmalıdır, yoxsa qəbul olunmur.
3. **Kursoru hərəkət etdir** — sıra canlı əyilir. Ölçü: kursordan `A→B` düz xəttinə **işarəli perpendikulyar məsafə**.
4. **Klik 3** — sıra yaradılır. Alət açıq qalır, növbəti sıranın hərfi avtomatik artır (A, B, C…).

`Backspace` son nöqtəni geri alır, `Esc` ləğv edir.

Önəmli: kursor sağa-sola getdikdə **heç nə dəyişmir**, yalnız chord-a perpendikulyar məsafə rol oynayır. Qövs həmişə `A` və `B` arasında simmetrikdir.

### 1.2 Addım 1: kursordan "bend" (sagitta)

```js
// A→B chord-una işarəli perpendikulyar məsafə (2D cross product)
function bendFromPointer(A, B, P){
  const dx = B.x - A.x, dy = B.y - A.y;
  const L = Math.hypot(dx, dy) || 1;
  return ((P.x - A.x) * -dy + (P.y - A.y) * dx) / L;   // + bir tərəf, − o biri tərəf
}
```

İşarə: normal `N = (-(B.y-A.y), (B.x-A.x)) / chord`. `A=(0,0)`, `B=(200,0)` üçün `N=(0,1)`, yəni **kursor aşağı = müsbət bend** (SVG-də y aşağı).

### 1.3 Addım 2: qövs, radius və yer sayı (`computeCurvedRow`)

```js
function computeCurvedRow(A, B, bendRaw, spacing){
  const chord = Math.hypot(B.x - A.x, B.y - A.y);
  if (!(spacing > 0) || chord < spacing) return null;

  // sagitta s: chord-un ±48%-i ilə məhdudlaşdırılır (yarımdairədən bir az az)
  const s = clamp(bendRaw, -chord * CURVED_MAX_BEND, chord * CURVED_MAX_BEND);

  // radius və qövs uzunluğu (sagitta formulundan)
  let arc = chord, R = Infinity;
  if (Math.abs(s) > chord * 0.001){
    R   = (chord * chord / 4 + s * s) / (2 * Math.abs(s));
    arc = 2 * R * Math.asin(Math.min(1, chord / (2 * R)));
  }

  // yer sayı: qövs / spacing aşağı yuvarlaqlaşdırılır, +1. Sonuncu yer qövsdən çıxmır. 2..300 arası.
  const n = clamp(Math.floor(arc / spacing + 1e-6) + 1, 2, 300);

  // düz sıra (bend ≈ 0): A-dan B-yə bərabər aralıqla
  if (!isFinite(R)) return linearPoints(A, B, n);

  // mərkəz C və qövs bucaqları
  const N    = { x: -(B.y - A.y) / chord, y: (B.x - A.x) / chord };       // vahid normal
  const M0   = { x: (A.x + B.x) / 2,      y: (A.y + B.y) / 2 };           // chord-un ortası
  const apex = { x: M0.x + N.x * s,       y: M0.y + N.y * s };            // qövsün zirvəsi
  const sg   = s >= 0 ? 1 : -1;
  const C    = { x: M0.x + N.x * (s - sg * R), y: M0.y + N.y * (s - sg * R) };   // çevrənin mərkəzi

  const TAU  = Math.PI * 2;
  const wrap = x => ((x % TAU) + TAU) % TAU;
  const a0 = Math.atan2(A.y - C.y,    A.x - C.x);
  const a2 = Math.atan2(B.y - C.y,    B.x - C.x);
  const a1 = Math.atan2(apex.y - C.y, apex.x - C.x);

  // sweep: A-dan B-yə zirvədən keçən istiqamət (mütləq < π olduğundan qısa yol)
  const k     = wrap(a2 - a0);
  const sweep = wrap(a1 - a0) <= k ? k : k - TAU;

  // yerlər: ilk və son yer dəqiq A və B-yə düşür, aralarında bərabər bucaq addımı
  const pts = [];
  for (let i = 0; i < n; i++){
    const a = a0 + sweep * i / (n - 1);
    pts.push({ x: C.x + R * Math.cos(a), y: C.y + R * Math.sin(a) });
  }
  return { pts, n, arc, bend: s, R };
}
```

**Vacib məqamlar**

- **`+1e-6`** `floor`-da: 24.0/0.55 kimi tam bölünən hallarda üzən nöqtə xətası səbəbindən bir yer itməsin deyə.
- **Real spacing nominaldan bir az fərqli ola bilər.** `n` tam ədəddir, yerlər isə `A`-dan `B`-yə bərabər bucaqla bölünür, ona görə qonşular arası chord məsafəsi `≈ spacing` olur, dəqiq bərabər deyil. Aşağıdakı test vektorunda 18 istənilib, 18.379 alınıb.
- **Əgər sizdə spacing dəqiq saxlanmalıdırsa**, sonuncu yerin `B`-yə düşməsindən imtina edib `i * spacing` məsafəsi ilə qövs boyunca gedə bilərsiniz (bucaq addımı `spacing / R`).
- `|sweep| < π` təmin olunur, çünki `CURVED_MAX_BEND = 0.48` (maks sweep ≈ 175.3°). Yarımdairədən çox əyilməyə icazə vermək üçün bu limiti artırıb yuxarıdakı `sweep` seçimini yenidən yoxlamaq lazımdır.

### 1.4 Addım 3: SVG-yə yazmaq (`commitCurvedRow`)

- Hər yer üçün `circle id="SEAT_<sektor>_<hərf><n>" cx cy r=RADIUS fill=…` və üstündə `text id="SEATLABEL_…" class="seat-number-label"` (font-size 4, mərkəzdə).
- **Sıra etiketləri** (`ROWLABEL_…_Left` və `_Right`) qövsün **toxunan istiqamətində** qoyulur:
  ```js
  const tan0 = pts[0]     - pts[1];        // birinci yerdən kənara
  const tanN = pts[n - 1] - pts[n - 2];    // sonuncu yerdən kənara
  labelPos   = seatPos + unit(tan) * (RADIUS + 14);
  ```
- Sonra `growStageIfNeeded(maxX, maxY)` (artboard böyüsün), `pushHistory()`.

### 1.5 Test vektoru

`A=(0,0)`, `B=(200,0)`, `bend=40`, `spacing=18`:

| Dəyər | Nəticə |
|---|---|
| chord | 200 |
| R | 145 |
| arc | 220.694 |
| n | **13** (`floor(220.694/18)+1`) |
| sweep | −87.206° |
| mərkəz C | (100, −105) |
| birinci / orta (k=6) / sonuncu | (0,0) / (100, 40) / (200, 0) |
| qonşu yerlər arası məsafə | 18.379 |

`bend = −40` olduqda güzgü: C=(100,105), orta=(100,−40), sweep=+87.206°.
`bend = 1000` olduqda `bend` 96-ya (0.48·200) kəsilir, `n=18`, sweep ≈ −175.32°.

---

## 2. Mexanizm B — Mövcud sıranın əyilməsi (dərəcə)

Sıra seçiləndə panelde **Əyilmə (°)** slayderi (−175…+175) çıxır. Məntiq "turtle" (tısbağa) modelidir: **birinci yer və başlanğıc istiqamət sabit, hər yerdə eyni bucaq qədər dönmə**.

### 2.1 Əyriliyi koordinatlardan oxumaq (`readRowCurve`)

```js
function readRowCurve(rowGroup){
  const pts = seats.map(c => ({ x: +c.getAttribute('cx'), y: +c.getAttribute('cy') }));
  const n = pts.length;
  if (n < 2) return { n, p0: pts[0] || {x:0,y:0}, hd: 0, sp: 18, step: 0, curve: 0 };

  const ang = []; let sp = 0;
  for (let i = 0; i < n - 1; i++){
    ang.push(Math.atan2(pts[i+1].y - pts[i].y, pts[i+1].x - pts[i].x));   // hər seqmentin istiqaməti
    sp += Math.hypot(pts[i+1].x - pts[i].x, pts[i+1].y - pts[i].y);       // seqment uzunluğu
  }
  sp /= (n - 1);                                                          // orta addım

  let step = 0;                                                           // orta dönmə (rad / yer)
  if (n >= 3){
    let acc = 0;
    for (let i = 1; i < ang.length; i++){
      let d = ang[i] - ang[i-1];
      while (d >  Math.PI) d -= 2 * Math.PI;                              // [-π, π]-yə gətir
      while (d < -Math.PI) d += 2 * Math.PI;
      acc += d;
    }
    step = acc / (ang.length - 1);
  }
  return { n, p0: pts[0], hd: ang[0], sp, step, curve: step * (n - 1) * 180 / Math.PI };
}
```

Nəticə: `curve` (°) = `step · (n−1)`. Slayderin göstərdiyi dəyər budur.

### 2.2 Yerləri yenidən yerləşdirmək (`applyRowTurtle`)

> **SeatLayer modelinə uyğun (yenilənib):** sabit qalan şey birinci yer (`origin`) və **onda qövsün toxunanıdır** (`t0`, "rotation"). Seqmentin istiqaməti `h_k = t0 + step·(k + ½)`. `t0 = ang[0] − step/2` (`readRowCurve` bunu `t0` kimi qaytarır). Beləliklə əyilməni dəyişəndə sıra birinci yer və onun toxunanı ətrafında "açılır/bükülür", yarım addım yellənmir. Aşağıdakı kod nümunəsində `hd` yerinə `t0`, `a = hd + k*step` yerinə `a = t0 + step*(k + 0.5)` oxunmalıdır.

```js
function applyRowTurtle(rowGroup, p0, hd, sp, step){
  let x = p0.x, y = p0.y; const pos = [];
  for (let k = 0; k < n; k++){
    pos.push({ x, y });
    const a = hd + k * step;                 // k-cı seqmentin istiqaməti
    x += sp * Math.cos(a);
    y += sp * Math.sin(a);
  }
  // hər yerin cx/cy və SEATLABEL x/y yazılır
  // sıra etiketləri: sol = pos[0]   − (cos hd,  sin hd)            * (RADIUS + 14)
  //                  sağ = pos[n-1] + (cos(hd+(n-2)*step), …)       * (RADIUS + 14)
}

function setRowCurveDeg(rowGroup, deg){
  const cv = readRowCurve(rowGroup);
  if (cv.n < 3) return;                                   // 2 yerlə əyri olmur
  const total = clamp(deg, -CURVE_LIMIT, CURVE_LIMIT);
  const step  = (total * Math.PI / 180) / (cv.n - 1);
  applyRowTurtle(rowGroup, cv.p0, cv.hd, cv.sp, step);
}
```

- `sp` bu modeldə **qonşu yerlər arası düz (chord) məsafədir**. Qövs radiusu `R = sp / (2·sin(|step|/2))`.
- Hər dəyişiklikdən sonra (slayderi buraxanda): `fitArtboardToContent()` + `pushHistory()`.
- Slayder `input` zamanı canlı dəyişir, `change` zamanı tarixçəyə yazılır.

### 2.3 Yer sayı və ya aralıq dəyişəndə əyrilik qorunur

```js
const cv = readRowCurve(rowGroup);                     // dəyişməzdən əvvəl ölç
relayoutRow(rowGroup, newCount, newSpacing);           // düz xətt boyunca yenidən qur
if (Math.abs(cv.step) > 1e-4)
  applyRowTurtle(rowGroup, cv.p0, cv.hd, newSpacing, cv.step);   // addım bucağı saxlanır, uzunluq yeni
```

Yəni **hər yerə düşən dönmə (`step`) sabit qalır**, ümumi əyilmə (°) yer sayına görə dəyişir: yer sayı artsa sıra daha çox əyilir. Bu, SeatLayer-in `seatCount/curve` davranışına uyğundur.

### 2.4 Test vektoru

`n=10`, `sp=18`, `p0=(0,0)`, `hd=0`, ümumi `+90°` (`step = 10°`):

```
(0,0) (18,0) (35.727,3.126) (52.641,9.282) (68.229,18.282)
(82.018,29.852) (93.588,43.641) (102.588,59.229) (108.745,76.144) (111.87,93.87)
```

---

## 3. Mexanizm C — Sektor əyilməsi (warp)

Çoxlu sıralı sektoru bütövlükdə əymək: sıralar **konsentrik qövslər** olur. Sektorun "Əyilmə (°)" sahəsi (`els.sectorCurve`) ilə verilir.

```js
const curveDeg = parseFloat(els.sectorCurve.value) || 0;
const curveSgn = curveDeg >= 0 ? 1 : -1;
const curveRad = Math.abs(curveDeg) * Math.PI / 180;

const widthSpan = Math.max(seatSpacing, (seatsPerRow - 1) * seatSpacing);   // düz sıranın eni
const warpR     = curveDeg ? widthSpan / curveRad : Infinity;               // mərkəz sırasının radiusu: uzunluq / bucaq
const xc = leftX + widthSpan / 2;                                           // bükülmə mərkəzi (sektorun ortası)
const yc = topY  + (rowCount - 1) * rowSpacing / 2;

function warpPoint(x, y){                      // (x, y): düz düzülüşdəki nöqtə
  if (!curveDeg) return { x, y, phi: 0 };
  const phi = (x - xc) / warpR;                                   // hər nöqtənin bucağı
  const rad = Math.max(1, warpR - curveSgn * (y - yc));           // sıranın radiusu (y fərqi ilə dəyişir)
  return {
    x:  xc + rad * Math.sin(phi),
    y:  yc + curveSgn * (warpR - rad * Math.cos(phi)),
    phi
  };
}
```

Hər yer düz hesablanır (`x = leftX + s·seatSpacing`, `y = topY + r·rowSpacing`, tək sıralarda `stagger` varsa `+seatSpacing/2`), sonra `warpPoint`-dən keçirilir.

**Xassələr**

- Mərkəz sırasında (`y = yc`) qonşu yerlər arası məsafə dəyişmir (`rad = warpR`). Mərkəzə yaxın sıralarda yerlər bir-birinə **yaxınlaşır**, xarici sıralarda **aralanır**.
- Müsbət dərəcə = bir istiqamət, mənfi = əks. `rad` 1-dən aşağı düşməsin deyə `Math.max(1, …)`.
- Sıra etiketləri də `warpPoint` ilə yerləşdirilir (`leftX − RADIUS − 8` və son yerdən `+RADIUS + 8`, hər ikisi sıranın `cy`-sində).
- **Drift problemi və həlli:** əyilmə dəyişəndə sektor yerindən sürüşməsin deyə sektor qrupunda saxlanılır: `data-base-x`, `data-base-y` (düz düzülüşün başlanğıcı) və `data-pivot-x`, `data-pivot-y` (`xc`, `yc`). Yenidən qurmada bu dəyərlər `leftX/topY/xc/yc` üçün istifadə olunur.

Test vektoru (`seatsPerRow=20`, `spacing=18`, `rowCount=7`, `leftX=70`, `topY=46`, `curve=60°`): `widthSpan=342`, `warpR=326.586`, `xc=241`, `yc=100`.

| Düz nöqtə | warp-dan sonra | phi |
|---|---|---|
| (70, 46) | (50.707, 96.989) | −30° |
| (241, 46) | (241, 46) | 0° |
| (70, 100) | (77.707, 143.754) | −30° |
| (412, 154) | (377.293, 190.52) | +30° |

---

## 4. Əyrinin sonrakı davranışı (qısa)

- Sıra və ya sektor dəyişəndə (`move`, `rotate`, `duplicate`, `undo`) heç bir "əyrilik parametri" yenilənmir. Çünki yalnız `cx/cy` var.
- **Undo/redo və yadda saxlama**: bütün SVG sətir kimi (`svgHTML`) snapshot olur, ona görə əyrilik avtomatik qorunur.
- **Boşluq (silinmiş yer):** yer silinəndə `circle` silinir, amma 3D platforma üçün boşluq məlumatı (`gaps`) saxlanır ki, zolaq kəsilməsin.

---

## 5. 3D tərəfdə əyri sıralar (`lib/venue3d.js`)

3D yalnız yerlərin `(x, y)` koordinatlarını oxuyur.

### 5.1 2D → 3D xəritələmə

```js
// 1 vahid = m metr; kalibr: iki qonşu oturacaq arası 0.53 m
m = SEAT_GAP_M / median(bütün qonşu yer məsafələri)      // SEAT_GAP_M = 0.53
W(p) = { x: p.x * m, z: p.y * m }                         // 2D (x, y)  ->  3D (x, z); y = hündürlük
```

### 5.2 Sıranın əyri olduğunu aşkarlamaq

```js
function rowIsCurved(row, m, W){
  // ilk və son yeri birləşdirən xətdən ən uzaq yerin məsafəsi > 0.15 m
  mx = max_i | (p_i - a) × (b - a) | / |b - a|
  return mx > 0.15;
}
```

### 5.3 Platforma: düz sıra = blok, əyri sıra = zolaq (`buildRowStrip`, `addStrip`)

- Düz sıralar: bütün pillə (sıra qrupu) **bir qutu** kimi çəkilir.
- Əyri sıra varsa: **hər sıra ayrıca zolaq**. Zolaq yerlərin izi ilə gedir:
  1. Nöqtələr = yerlər (silinmiş yerlərin boşluqları da daxil olmaqla, sıranın boyuna proyeksiyaya görə sıralanır).
  2. Hər ucdan tangent istiqamətdə `pad` (0.35 m) uzadılır.
  3. Hər nöqtədə normal = qonşu nöqtələr arası tangentin 90° çevrilməsi.
  4. Normalın istiqaməti **sektorun "ön" (səhnəyə baxan) tərəfinə** yönəldilir, sonra qonşular arasında davamlılıq yoxlanılır (skalyar hasil < 0 olarsa çevrilir).
  5. Zolaq eni = pillə addımı (`pitch`), hər nöqtədə `±pitch/2` normal boyunca ofset.
  6. Üst üz, ön və arxa üz və iki uc qapağı üçbucaqlarla yığılır.

### 5.4 Sıraların istiqaməti və pillələr (əyrilikdən asılı deyil)

- Hər sıra üçün **chord normalı** hesablanır (`n = perp(b − a)`), səhnəyə (və ya fokus nöqtəsinə) tərəf yönəldilir, sıraların sayına görə çəkili cəmlənir → **sektorun `facing` vektoru**.
- Dərinlik: `depth(p) = −(p · facing)`. Hər sıranın dərinliyi = onun yerlərinin **median** dərinliyi. Fərqi `ROW_MERGE = 0.35 m`-dən az olan sıralar bir pilləyə birləşir (əyri sıranın uc yerləri dərinlik fərqi yaratsa da, median sıranı sabit saxlayır).
- Sıra nömrəsinə görə hündürlük: ən kiçik nömrə ən aşağı, artdıqca yuxarı.

### 5.5 Oturacağın fırlanması

```js
yaw = atan2(target.x - s.x, target.y - s.y);   // target = fokus nöqtəsi (və ya səhnənin ən yaxın nöqtəsi)
yaw -= seatYawDeg * RAD;                        // istifadəçinin əlavə fırlatması
```

Əyri sırada hər oturacaq fokusa **öz mövqeyindən** baxır, yəni qövsün hər nöqtəsində fərqli istiqamət alır.

---

## 6. Başqa plagində tətbiq üçün yoxlama siyahısı

1. **Saxlama modeli:** yerlərin mütləq koordinatı. Əyrilik əlavə sahə kimi saxlanılmır, lazım olanda ölçülür. (Əgər sizdə `origin/rotation/curve/count/spacing` kimi parametr modeli varsa, `computeCurvedRow`-dan sonra §A-dakı 3 nöqtə → parametr çevirməsi lazımdır. Bu, `seatlayer-curved-row-mentiqi.md` sənədində var.)
2. **Əlamət (işarə) konvensiyası:** `bend` işarəsi `N = (-(B.y−A.y), B.x−A.x)/chord` normalına nəzərən. Sektor `curveDeg` işarəsi `curveSgn`. Bunları öz y-oxu istiqamətinizə uyğunlaşdırın.
3. **Yuvarlaqlaşdırma:** yer sayı `floor(arc/spacing + 1e-6) + 1`. `+1e-6` və `clamp(2, 300)` saxlayın.
4. **Bend limiti:** `0.48·chord`. Limitsiz olsa sweep > π olur və `sweep` seçim məntiqi (qısa/uzun yol) pozulur.
5. **Çox kiçik əyilmə:** `|s| ≤ 0.001·chord` olduqda düz xətt kimi davranın (`R = ∞`). Sıfıra bölmədən qaçırsınız.
6. **Minimum yer sayı:** əyilmə (B mexanizmi) yalnız `n ≥ 3` yerdə mənalıdır.
7. **Bucaq normallaşdırması:** `readRowCurve`-da bucaq fərqini `[−π, π]`-ə gətirin, yoxsa `atan2` sıçrayışı ±2π səhv ortalama verir.
8. **Sıra etiketlərini** hər dəyişiklikdə (`applyRowTurtle`, `commitCurvedRow`) yenidən yerləşdirin: sol etiket birinci yerdən tangentin əksinə, sağ etiket sonuncu yerdən tangent boyunca, məsafə `RADIUS + 14`.
9. **Artboard:** əyri sıra sərhədi aşa bilər. Hər dəyişiklikdən sonra məzmuna uyğunlaşdırın (`fitArtboardToContent`/`growStageIfNeeded`).
10. **3D üçün yalnız koordinatlar lazımdır**: `rowIsCurved` həddi 0.15 m və zolaq yığımı (§5.3) əlavə edilməlidir ki, əyri sıranın altında düz blok qalmasın.

---

## 7. Qısa təqdim: üç düstur

```text
A) 3 klik:      R = (c²/4 + s²) / (2|s|),  arc = 2R·asin(c / 2R),  n = floor(arc / sp) + 1
                nöqtələr = çevrə üzərində a0 + sweep · i/(n−1)

B) sıra (°):    step = total / (n−1),   p_{k+1} = p_k + sp·(cos(hd + k·step), sin(hd + k·step))

C) sektor warp: phi = (x − xc) / R,  rad = R − sgn·(y − yc)
                x' = xc + rad·sin(phi),  y' = yc + sgn·(R − rad·cos(phi)),  R = width / angle
```
