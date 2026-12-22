# Seat Constructor

Brauzerdə işləyən oturacaq xəritəsi konstruktoru: zal, arena və stadion planlarını 2D-də çəkir və avtomatik 3D görünüş qurur. 3D modeli POS üçün ZIP kimi ixrac etmək də mümkündür.

**Açmaq üçün link:** https://javadmammadli-oss.github.io/Map_Constructor/

Quraşdırma lazım deyil. Linki Chrome və ya Edge-də açın.

## İstifadə

- **Simple / Pro:** başlığın yanındakı keçid. **Simple** (hər açılışda standart) yalnız 2D xəritə çəkmək üçün lazım olan alətləri göstərir. **Pro** 3D görünüşü, 3D parametrləri, platforma və fokus alətlərini, "3D Export" və "Host" düymələrini açır. Rejim dəyişəndə xəritənin datası dəyişmir.
- **Yeni xəritə:** açılış pəncərəsində "Yeni boş xəritə" seçin, ya da sektorları sol paneldəki alətlərlə çəkin.
- **Yadda saxlamaq:** "Xəritələr" → "Fayla ixrac". Xəritə `.seatmap.json` faylı kimi kompüterinizə yüklənir.
- **Açmaq:** "Xəritələr" → "Fayldan idxal" ilə əvvəl saxladığınız `.seatmap.json` faylını seçin.
- **3D (Pro):** yuxarıdakı "3D" düyməsi 3D görünüşü açır və bağlayır. 2D-də etdiyiniz dəyişikliklər orada avtomatik görünür. 3D bağlı olanda heç bir 3D hesablaması aparılmır.
- **POS ixracı (Pro):** "Paylaş" → "3D Export" `scene.gltf`, `coordinates.gltf` və `seat.fbx` olan ZIP faylı yaradır.

Xəritələr serverə yox, yalnız sizin kompüterinizə saxlanılır. Hər istifadəçi öz fayllarını özü saxlayır.

## Yerli şəbəkədə işlətmək (istəyə görə)

`paylas.bat` faylını açın (Python lazımdır). Redaktor `http://<kompüterin-IP>:8765/index.html` ünvanında açılır. `maps/` qovluğuna qoyulan xəritələr eyni şəbəkədəki telefon və kompüterlərdə də görünür. Redaktordakı "Host" düyməsi yalnız bu rejimdə hazır linklər yaradır.

## Yeniləmələri GitHub-a göndərmək (sahibi üçün)

Yerli dəyişikliklərdən sonra `github-yenile.bat` faylını iki dəfə klikləyin. Skript dəyişiklikləri commit edib GitHub-a göndərir, sayt 1-2 dəqiqəyə yenilənir. `maps/` qovluğundakı xəritələr repoya düşmür (`.gitignore`).

## Versiyalar

Hazırkı versiya başlığın yanında və açılış pəncərəsində görünür. Nömrə yalnız `index.html`-in əvvəlindəki `APP_VERSION`-da dəyişir.

- Kiçik yeniləmə (düzəliş, düymə, görünüş): 1.1, 1.2, 1.3 …
- Böyük yeniləmə (yeni sistem və ya rejim): 2, 3, 4 …

Hər yeniləmədə nömrəni artırın və aşağıya bir sətir əlavə edin.

- **V1.3** (22.12.2026): siçanla çəkilən sektorun fonu və adı dərhal görünür, ad həmişə ən üst qatdadır; maili və şaquli sıralarda ağ fon düzgün ölçüdədir.
- **V1.2** (22.12.2026): sektorun adı yerlərin arxasında qalmır, birinci sıranın üstündə yazılır.
- **V1.1** (22.12.2026): ad "iticket constructor" oldu.
- **V1** (22.12.2026): Simple / Pro rejimi, 3D yalnız açılanda yüklənir, yeni düymə düzülüşü, versiya nömrəsi.
