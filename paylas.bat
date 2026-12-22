@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Server baslayir (port 8765). Dayandirmaq ucun bu pencereni baglayin.
echo  Eyni sebekedeki cihazlar bu unvanlardan Preview-u aça bilər:
echo.
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do echo     http://%%a:8765/index.html?preview=maps/XERITE_ADI.json
echo.
echo     3D (telefon): ...:8765/index.html?view3d=maps/XERITE_ADI.json  (xerite deyisende ozu yenilenir)
echo.
echo  Redaktorda yuxaridaki "Host" duymesi hazir linkleri yaradir.
echo  (XERITE_ADI.json = redaktorda Fayla ixrac ile yukledyiniz fayl; maps qovluguna qoyun)
echo.
python host.py 8765
