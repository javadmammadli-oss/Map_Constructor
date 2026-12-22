# Seat Constructor

Brauzerdə işləyən oturacaq xəritəsi konstruktoru: zal, arena və stadion planlarını 2D-də çəkir və avtomatik 3D görünüş qurur. 3D modeli POS üçün ZIP kimi ixrac etmək də mümkündür.

**Açmaq üçün link:** https://javadmammadli-oss.github.io/Map_Constructor/

Quraşdırma lazım deyil. Linki Chrome və ya Edge-də açın.

## İstifadə

- **Yeni xəritə:** açılış pəncərəsində "Yeni venue" seçin, ya da sektorları sol paneldəki alətlərlə çəkin.
- **Yadda saxlamaq:** "Yadda saxla" → "Fayla ixrac". Xəritə `.seatmap.json` faylı kimi kompüterinizə yüklənir.
- **Açmaq:** "Yadda saxla" → "Fayldan aç" ilə əvvəl saxladığınız `.seatmap.json` faylını seçin.
- **3D:** sağdakı panel 2D-də etdiyiniz dəyişiklikləri avtomatik 3D-də göstərir.
- **POS ixracı:** "3D Export" düyməsi `scene.gltf`, `coordinates.gltf` və `seat.fbx` olan ZIP faylı yaradır.

Xəritələr serverə yox, yalnız sizin kompüterinizə saxlanılır. Hər istifadəçi öz fayllarını özü saxlayır.

## Yerli şəbəkədə işlətmək (istəyə görə)

`paylas.bat` faylını açın (Python lazımdır). Redaktor `http://<kompüterin-IP>:8765/index.html` ünvanında açılır. `maps/` qovluğuna qoyulan xəritələr eyni şəbəkədəki telefon və kompüterlərdə də görünür. Redaktordakı "Host" düyməsi yalnız bu rejimdə hazır linklər yaradır.

## Yeniləmələri GitHub-a göndərmək (sahibi üçün)

Yerli dəyişikliklərdən sonra `github-yenile.bat` faylını iki dəfə klikləyin. Skript dəyişiklikləri commit edib GitHub-a göndərir, sayt 1-2 dəqiqəyə yenilənir. `maps/` qovluğu, PDF-lər və `backup-*` qovluqları repoya düşmür (`.gitignore`).
