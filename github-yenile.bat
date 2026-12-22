@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  GitHub-a yenilemeler gonderilir...
echo.
git add -A
git diff --cached --quiet && (echo  Deyisiklik yoxdur, gonderilecek bir sey yoxdur. & goto :end)
git status --short
echo.
set "MSG=%*"
if "%MSG%"=="" set /p "MSG= Qisa qeyd yazin (bos buraxsaniz tarix yazilacaq): "
if "%MSG%"=="" set "MSG=Yenileme %date% %time:~0,5%"
git commit -q -m "%MSG%"
git push
if errorlevel 1 (echo. & echo  XETA: push alinmadi. Interneti ve GitHub girisini yoxlayin. & goto :end)
echo.
echo  Hazirdir. Sayt 1-2 deqiqe erzinde yenilenecek.
:end
echo.
pause
