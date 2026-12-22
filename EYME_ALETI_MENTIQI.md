# Əymə (Bend / Warp) alətinin məntiqi

Bu sənəd seat-map konstruktorundakı iki əymə alətinin işləmə qaydasını izah edir. Məqsəd həmin məntiqi başqa alətdə eyni nəticə ilə təkrarlamaqdır.

Konstruktorda iki ayrı alət var:

| Alət | Harada | Nə edir |
|---|---|---|
| **A. Sektor əyilməsi (Warp)** | Sektor panelində "Əyilmə (°)" slayderi, −175°…+175° | Bütöv sektoru (bütün sıraları birlikdə) bir mərkəz ətrafında qövs kimi bükür |
| **B. Əyri sıra aləti** | Alət panelində "Əyri sıra" (3 klik) | Tək bir sıranı qövs üzərində çəkir: birinci yer, sonuncu yer, əyilmə |

Koordinat sistemi SVG-dəkidir: **x sağa, y aşağı** artır.

---

## A. Sektor əyilməsi (Warp)

### İdeya (sadə dillə)

Düz sektoru bir kağız parçası kimi təsəvvür edin. Onu bir mərkəz ətrafında **bükürük**, eyni bir halqa (dairəvi zolaq) parçasına çevrilir:

- Sektorun **orta sırası "neytral xətt"dir**. Burada yerlər arası məsafə **dəyişmir**.
- Bükülmə mərkəzinə **yaxın** sıralarda yerlər **sıxlaşır**.
- Mərkəzdən **uzaq** sıralarda yerlər **aralanır**.
- Nəticədə bütün sıralar konsentrik qövslər olur və bir nöqtəyə (səhnəyə) baxır.

İstifadəçi yalnız bir rəqəm verir: **əyilmə bucağı (dərəcə)**. Bu, orta sıranın bütün eninin neçə dərəcəlik qövsə çevriləcəyini göstərir. Məsələn, 90° sektorun dörddə bir dairə olması deməkdir.

İşarə istiqaməti təyin edir:
- **+** dərəcə: mərkəz sektordan yuxarıdadır, qövs aşağı qabarır.
- **−** dərəcə: əks tərəfə əyilir.

### Parametrlər

```
deg  = əyilmə bucağı (dərəcə), 0 = düz
W    = düz sektorun eni = (sırada yer sayı − 1) × yerlər arası məsafə
xc   = düz sektorun mərkəzi X
yc   = düz sektorun mərkəzi Y (orta sıra)

sgn  = deg >= 0 ? +1 : −1
θ    = |deg| × π / 180           // radian
R    = W / θ                     // neytral xəttin radiusu (orta sıranın qövs radiusu)
```

Əsas fikir **R = W / θ**-dır. Orta sıranın qövs uzunluğu (R·θ) düz enə (W) bərabər qalır. Ona görə orta sırada yerlər arası məsafə dəyişmir.

### İrəli çevirmə (düz → əyri)

Hər nöqtə (yer, etiket, boşluq markeri) üçün:

```
φ    = (x − xc) / R                      // nöqtənin qövs üzərindəki bucağı
r    = max(1, R − sgn × (y − yc))        // nöqtənin mərkəzə qədər radiusu

x'   = xc + r × sin(φ)
y'   = yc + sgn × (R − r × cos(φ))
```

Bu düsturları belə oxumaq olar:
- **X oxu → bucaq.** Düz sektorda soldan sağa getmək qövs boyunca dönməyə çevrilir. Mərkəzdəki yer (x = xc) φ = 0-dadır, yəni yerində qalır.
- **Y oxu → radius.** Sıranın orta sıradan nə qədər uzaq olduğu onun radiusunu dəyişir. Orta sıra R radiusundadır, digər sıralar R ± məsafədədir.
- `max(1, …)` sıra mərkəzdən o tərəfə keçəndə radiusun mənfi olmasının qarşısını alır.
- Bükülmə mərkəzi `(xc, yc − sgn × R)` nöqtəsidir. φ = 0-da orta sıranın nöqtəsi **yerində qalır**, sektor sürüşmür.

### Tərs çevirmə (əyri → düz)

Redaktə üçün lazımdır (aşağıda izah olunur):

```
u    = x' − xc
w    = R − sgn × (y' − yc)
φ    = atan2(u, w)
r    = hypot(u, w)

x    = xc + φ × R
y    = yc + sgn × (R − r)
```

### Kod (JavaScript, birbaşa köçürmək olar)

```js
function warpCfg(deg, W, xc, yc){
  const rad = Math.abs(deg) * Math.PI / 180;
  return { deg, sgn: deg >= 0 ? 1 : -1, R: deg ? W / rad : Infinity, xc, yc };
}

// düz → əyri
function warpFwd(p, c){
  if (!c.deg) return p;
  const phi = (p.x - c.xc) / c.R;
  const rad = Math.max(1, c.R - c.sgn * (p.y - c.yc));
  return { x: c.xc + rad * Math.sin(phi), y: c.yc + c.sgn * (c.R - rad * Math.cos(phi)) };
}

// əyri → düz
function warpInv(p, c){
  if (!c.deg) return p;
  const u = p.x - c.xc, w = c.R - c.sgn * (p.y - c.yc);
  const phi = Math.atan2(u, w), rad = Math.hypot(u, w);
  return { x: c.xc + phi * c.R, y: c.yc + c.sgn * (c.R - rad) };
}
```

### Sektor yaradılarkən

1. Düz grid qurulur. `r` sıra indeksidir (0 yuxarıdadır), `s` yer indeksidir:
   ```
   x = leftX + rowOffset + s × seatSpacing      // rowOffset: "stagger" (şahmat) varsa tək sıralarda seatSpacing/2
   y = topY  + r × rowSpacing
   ```
2. `W = max(seatSpacing, (seatsPerRow − 1) × seatSpacing)`
   `xc = leftX + W/2`, `yc = topY + (rowCount − 1) × rowSpacing / 2`.
3. Hər yer **və** sıra etiketləri (solda `leftX − radius − 8`, sağda son yer `+ radius + 8`) `warpFwd`-dan keçirilir.
4. Sektor elementində bu atributlar saxlanılır:
   ```
   data-curve-deg = deg
   data-warp-w    = W
   data-pivot-x   = xc
   data-pivot-y   = yc
   ```

### Mövcud (redaktə olunmuş) sektorda əyilməni dəyişmək

Problem belədir: sektor artıq əyridir və istifadəçi yer sayını, məsafəni və ya bucağı dəyişir. Bunu birbaşa əyri koordinatlarda etmək səhv nəticə verir. Ona görə həmişə **"aç → dəyiş → yenidən bük"** ardıcıllığı tətbiq olunur:

1. **Aç (unwarp).** Saxlanmış `data-curve-deg`, `data-warp-w`, `data-pivot-x/y` ilə köhnə konfiqurasiya qurulur və bütün nöqtələr `warpInv`-dən keçirilir. Sektor yenidən düz olur.
   Bundan əvvəl sıraların `transform="translate(...)"` dəyərləri koordinatlara "bişirilir", yəni toplanıb sıfırlanır. Belə olmasa, sürüşmüş sıralar səhv açılar.
2. **Dəyişiklikləri düz fəzada et:**
   - yer məsafəsini miqyasla;
   - sıra məsafəsini dəyiş (yuxarı sıra sabit qalır);
   - sıra əlavə et və ya çıxar;
   - sıranın sonuna yer əlavə et və ya çıxar.
3. **Yeni mərkəzi hesabla.** Düz yerlərin sərhəd qutusu `(x0, y0, x1, y1)` tapılır:
   `W = x1 − x0`, `xc = (x0 + x1)/2`, `yc = (y0 + y1)/2`.
4. **Yenidən bük.** Yeni bucaqla `warpFwd` tətbiq olunur və atributlar yenilənir. Bucaq 0-dırsa, yalnız atributlar yazılır (deg = 0).
5. Sektorun ümumi fırlanması (rotation) **ən sonda**, warp-dan sonra tətbiq olunur.

> Qayda: əyilmə **həmişə orijinal düz həndəsə üzərindən** hesablanır, heç vaxt əvvəlki əyri nəticənin üstünə əlavə edilmir. Belə olmasa, hər dəyişiklikdə xəta toplanır və sektor "sürüşür".

Çevirmədən keçməli olanlar:
- yer dairələri (`cx, cy`);
- yer nömrəsi etiketləri (`x, y`);
- sıra etiketləri;
- sırada boşluq markerləri (`data-gaps`).

### Xüsusiyyətlər və hədlər

- **Bucaq diapazonu ±175°.** 180°-yə yaxın bucaqda sektor demək olar yarımdairə olur. Bundan böyük bucaqda kənarlar bir-birinə toxunmağa başlayır.
- **Daxili sıralar.** Mərkəzə doğru sıralar R-dən kiçik radiusa düşür. Çox sıra və böyük bucaqda daxili sıralarda yerlər üst-üstə düşə bilər. `max(1, …)` yalnız riyazi qorumadır, toqquşmanı yoxlamır.
- **Fırlanma.** Etiketlər fırlanmır, yalnız mövqeləri dəyişir. Lazımdırsa, etiketə `rotate(φ)` əlavə etmək olar. φ bucağı irəli çevirmədə artıq hesablanır.

---

## B. Əyri sıra aləti (3 klik)

### İdeya

İstifadəçi qövsün üç parametrini kliklə verir:
1. **A**: birinci yerin yeri.
2. **B**: sonuncu yerin yeri.
3. **Əyilmə**: mausun A→B xəttindən nə qədər uzaq olduğu. Bu, qövsün "hündürlüyü"dür (sagitta).

Yer sayı avtomatik hesablanır: qövs uzunluğuna neçə yer məsafəsi sığırsa, o qədər. Birinci və sonuncu yer **dəqiq** A və B-yə düşür, qalanlar qövs boyunca **bərabər bucaq addımı** ilə düzülür.

### Vəziyyət maşını

```
phase 0 → klik: A qeyd olunur → phase 1
phase 1 → (önizləmə: A-dan kursora qırıq xətt)
          klik: B qeyd olunur (A-dan ən azı bir yer məsafəsi uzaqda olmalıdır) → phase 2
phase 2 → (önizləmə: canlı qövs + yerlər + "N yer · X m")
          klik: sıra yaradılır → phase 0 (alət açıq qalır, növbəti sıra)
Backspace: bir addım geri (2→1, 1→0)
Esc: alətdən çıx
```

### 1) Sagitta: kursorun chord-a perpendikulyar məsafəsi

```js
function bendFromPointer(A, B, P){
  const dx = B.x - A.x, dy = B.y - A.y;
  const L = Math.hypot(dx, dy) || 1;
  return ((P.x - A.x) * -dy + (P.y - A.y) * dx) / L;   // işarəli: hansı tərəfə əyildiyi
}
```

Bu, 2D vektor hasilidir (cross product), chord uzunluğuna bölünür. İşarə kursorun chord-un hansı tərəfində olduğunu göstərir.

### 2) Qövsün həndəsəsi

```
chord = |B − A|
s     = sagitta, ±0.48 × chord ilə məhdudlaşdırılır (yarımdairədən bir az az)

R     = (chord²/4 + s²) / (2|s|)              // çevrənin radiusu (sagitta düsturu)
arc   = 2R × asin(chord / 2R)                 // qövs uzunluğu
n     = floor(arc / spacing) + 1              // yer sayı, 2…300
```

`|s|` çox kiçikdirsə (`< 0.001 × chord`), sıra **düz xəttdir**: A-dan B-yə bərabər addımla `n` yer düzülür.

### 3) Çevrənin mərkəzi və bucaqlar

```
N    = chord-un vahid normalı = (−(B.y−A.y), B.x−A.x) / chord
M    = (A + B) / 2                       // chord-un ortası
apex = M + N × s                         // qövsün ən uca nöqtəsi
C    = M + N × (s − sign(s) × R)         // çevrənin mərkəzi

a0 = atan2(A − C),  a2 = atan2(B − C),  a1 = atan2(apex − C)
k  = wrap(a2 − a0)                       // wrap: [0, 2π) aralığına gətirir
sweep = (wrap(a1 − a0) <= k) ? k : k − 2π
```

`sweep` seçimi vacibdir. A-dan B-yə çevrə üzərində iki yol var: saat əqrəbi istiqamətində və əksinə. Hansının **apex-dən keçdiyi** yoxlanılır və o yol götürülür. Belə olmasa, qövs səhv tərəfə (çevrənin böyük hissəsinə) çəkilə bilər.

### 4) Yerlər

```
i = 0 … n−1:
  a  = a0 + sweep × i / (n − 1)
  pt = C + R × (cos a, sin a)
```

Qeyd: `n` aşağı yuvarlaqlaşdırılır, amma ilk və son yer həmişə A və B-də qalır. Ona görə real yer məsafəsi `spacing`-dən **bir qədər böyük** ola bilər (`arc / (n−1)`). Önizləmə həmin real məsafəni göstərir.

### 5) Tam kod

```js
const MAX_BEND = 0.48;

function computeCurvedRow(A, B, bendRaw, spacing){
  const chord = Math.hypot(B.x - A.x, B.y - A.y);
  if (!(spacing > 0) || chord < spacing) return null;
  const s = Math.max(-chord * MAX_BEND, Math.min(chord * MAX_BEND, bendRaw));
  let arc = chord, R = Infinity;
  if (Math.abs(s) > chord * 0.001){
    R = (chord * chord / 4 + s * s) / (2 * Math.abs(s));
    arc = 2 * R * Math.asin(Math.min(1, chord / (2 * R)));
  }
  const n = Math.max(2, Math.min(300, Math.floor(arc / spacing + 1e-6) + 1));
  const pts = [];
  if (!isFinite(R)){
    for (let i = 0; i < n; i++){ const t = i / (n - 1); pts.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t }); }
    return { pts, n, arc, bend: s, R };
  }
  const N  = { x: -(B.y - A.y) / chord, y: (B.x - A.x) / chord };
  const M  = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const apex = { x: M.x + N.x * s, y: M.y + N.y * s };
  const sg = s >= 0 ? 1 : -1;
  const C  = { x: M.x + N.x * (s - sg * R), y: M.y + N.y * (s - sg * R) };
  const TAU = Math.PI * 2, wrap = x => ((x % TAU) + TAU) % TAU;
  const a0 = Math.atan2(A.y - C.y, A.x - C.x);
  const a2 = Math.atan2(B.y - C.y, B.x - C.x);
  const a1 = Math.atan2(apex.y - C.y, apex.x - C.x);
  const k = wrap(a2 - a0);
  const sweep = wrap(a1 - a0) <= k ? k : k - TAU;
  for (let i = 0; i < n; i++){
    const a = a0 + sweep * i / (n - 1);
    pts.push({ x: C.x + R * Math.cos(a), y: C.y + R * Math.sin(a) });
  }
  return { pts, n, arc, bend: s, R };
}
```

### 6) Sıra etiketləri

Etiket ilk və son yerdən **qövsün toxunanı istiqamətində** kənara qoyulur:

```
u0 = normalize(pts[0]   − pts[1])        // birinci yerdən xaricə
uN = normalize(pts[n−1] − pts[n−2])      // sonuncu yerdən xaricə
Left  = pts[0]   + u0 × (radius + 14)
Right = pts[n−1] + uN × (radius + 14)
```

### 7) Yaradılandan sonra

- Sıra cari çəkiliş sektoruna əlavə olunur. Sektor `data-edited="1"` alır, yəni artıq parametrik grid deyil, sərbəst sıralardır.
- Sıralar yenidən nömrələnir: **1-ci sıra aşağıda**, yuxarıya doğru artır (y-yə görə sıralanır).
- Lazım olsa, səhnə (canvas) böyüdülür və tarixçəyə (undo) yazılır.

---

## Başqa alətdə tətbiq üçün yoxlama siyahısı

1. **Koordinat oxları.** y aşağı artırsa, düsturlar olduğu kimi işləyir. y yuxarı artırsa (məsələn, 3D və ya Figma olmayan sistem), `sgn` işarəsini tərsinə çevirin.
2. **Neytral xətt.** `R = W / θ` qaydasını saxlayın. Orta sırada məsafə dəyişməməlidir.
3. **Həmişə düz həndəsədən bükün.** Redaktədə əvvəl `warpInv`, sonra dəyişiklik, sonra `warpFwd`. Parametrləri (deg, W, xc, yc) obyektdə saxlayın.
4. **Transform-ları bişirin.** Çevirmədən əvvəl qrupların translate dəyərlərini koordinatlara köçürün.
5. **Bütün nöqtələr çevrilməlidir:** yerlər, nömrələr, sıra etiketləri, boşluq markerləri.
6. **Əyri sırada** `sweep`-i apex ilə yoxlayın və `s`-i ±0.48 × chord ilə məhdudlaşdırın.
7. **Yer sayı** `floor(arc/spacing) + 1`-dir. Uclar sabit qalır, real addım `arc/(n−1)`-dir.

### Sınaq nümunəsi (warp)

```
10 yer, seatSpacing = 20  →  W = 180
deg = 90°  →  θ = π/2  →  R = 180 / 1.5708 ≈ 114.6
Orta sıra: birinci yer φ = −90/114.6 = −0.785 rad (−45°), sonuncu +45° → cəmi 90° qövs ✔
Orta sırada qonşu yerlər arası qövs = R × (20/R) = 20 ✔ (dəyişmir)
Orta sıradan 20 px mərkəzə yaxın sıra: r = 94.6 → qövs addımı 94.6 × (20/114.6) ≈ 16.5 (sıxlaşır)
```
