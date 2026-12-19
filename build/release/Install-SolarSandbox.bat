@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Solar Sandbox - instalacja
rem ======================================================================
rem  Solar Sandbox - instalator .bat, wersja uniwersalna
rem
rem  Polozcie ten plik w jednym folderze z JEDNYM z ponizszych:
rem    - wypakowane zrodla: package.json, main.js, app\ - budowanie na miejscu
rem    - wypakowana gotowa aplikacja: Solar Sandbox.exe lub Solar Sandbox-win32-x64\
rem    - SolarSandbox-win64.zip          gotowa aplikacja, takze "... (1).zip"
rem    - SolarSandbox-win64.zip.part00 .. partNN   ta sama aplikacja w czesciach
rem    - solar-sandbox-src.zip           zrodla; wtedy skrypt buduje aplikacje,
rem                                      potrzebny jest Node.js
rem  Skrypt sam rozpoznaje, czy zip zawiera gotowa aplikacje, czy zrodla.
rem
rem  ZASADY dla tego pliku, bo cmd.exe jest bardzo wrazliwy na skladnie:
rem    - zadnych blokow w nawiasach  if ... ( ... )  - tylko  if ... goto
rem    - zadnych nawiasow ani znakow specjalnych w tekstach po echo
rem    - koncowki linii CRLF, sprawdzane przez tools/lint-bat.py
rem ======================================================================

set "NPARTS=8"
rem Node.js pobierany automatycznie, gdy go brak - wersja LTS i jej SHA256
rem ze strony https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
set "NODEVER=v24.24.0"
set "NODESHA=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
set "NODEHOME=%LOCALAPPDATA%\SolarSandbox\node"
set "GOTNODE="
set /a LASTN=NPARTS-1
set "LASTIDX=0%LASTN%"
set "LASTIDX=%LASTIDX:~-2%"
set "PART=SolarSandbox-win64.zip.part"
set "DEST=%LOCALAPPDATA%\Programs\Solar Sandbox"
set "WORK=%TEMP%\SolarSandboxSetup"
set "ZIP="
set "APPDIR="
set "BUILDDIR="

cd /d "%~dp0"
echo.
echo   Solar Sandbox - instalacja
echo   ---------------------------------------------
echo   Folder z plikami: "%CD%"
echo.

rem --- Pliki z internetu maja znacznik Mark of the Web - zdejmujemy go ---
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath (Get-Location) -File | Where-Object { $_.Name -like 'SolarSandbox-win64*' -or $_.Name -like 'solar-sandbox-src*' -or $_.Name -like '*.bat' } | Unblock-File -ErrorAction SilentlyContinue" >nul 2>&1

rem --- Juz wypakowane obok tego pliku: gotowa aplikacja albo zrodla ---
if /i "%CD%"=="%DEST%" goto indest
if exist "Solar Sandbox.exe" goto localapp
if exist "Solar Sandbox-win32-x64\Solar Sandbox.exe" goto localapp2
if exist "package.json" if exist "main.js" if exist "app\index.html" goto buildhere

rem --- Szukamy pakietu ---
if exist "SolarSandbox-win64.zip" set "ZIP=SolarSandbox-win64.zip"
if not defined ZIP if exist "solar-sandbox-src.zip" set "ZIP=solar-sandbox-src.zip"
if not defined ZIP for %%F in ("SolarSandbox-win64*.zip") do set "ZIP=%%~nxF"
if not defined ZIP for %%F in ("solar-sandbox-src*.zip") do set "ZIP=%%~nxF"
if exist "%PART%00" goto join
if defined ZIP goto havezip

rem --- Ostatnia szansa: wypakowany folder obok tego pliku, np. SolarSandbox-win64\ ---
set "SUBAPP="
set "SUBSRC="
for /d %%D in (*) do if exist "%%D\Solar Sandbox.exe" set "SUBAPP=%%~fD"
for /d %%D in (*) do if exist "%%D\Solar Sandbox-win32-x64\Solar Sandbox.exe" set "SUBAPP=%%~fD\Solar Sandbox-win32-x64"
for /d %%D in (*) do if exist "%%D\package.json" if exist "%%D\main.js" if exist "%%D\app\index.html" set "SUBSRC=%%~fD"
if defined SUBAPP goto subapp
if defined SUBSRC goto subsrc
goto nozip

rem ======================================================================
:join
set /a N=0
set "LIST="
:partloop
set "IDX=0%N%"
set "IDX=%IDX:~-2%"
if not exist "%PART%%IDX%" goto partsend
if defined LIST set "LIST=%LIST%+"
set "LIST=%LIST%%PART%%IDX%"
set /a N+=1
goto partloop

:partsend
if %N% GEQ %NPARTS% goto joinparts
echo   Znalazlem tylko %N% z %NPARTS% czesci pakietu.
echo   Brakuje pliku: %PART%%IDX%
echo.
if defined ZIP echo   Uzywam zamiast tego pliku "%ZIP%".
if defined ZIP echo.
if defined ZIP goto havezip
echo   Pobierz WSZYSTKIE czesci, od %PART%00 do %PART%%LASTIDX%,
echo   czyli razem %NPARTS% plikow, do tego samego folderu co ten .bat.
goto fail

:joinparts
call :newwork
if errorlevel 1 goto workfail
echo   [1] Skladam pakiet z %N% czesci...
copy /b %LIST% "%WORK%\SolarSandbox-win64.zip" >nul
if errorlevel 1 goto joinfail
set "ZIP=%WORK%\SolarSandbox-win64.zip"
goto unpack

:havezip
for %%F in ("%ZIP%") do set "ZIP=%%~fF"
for %%F in ("%ZIP%") do set "ZIPSIZE=%%~zF"
echo   [1] Pakiet: "%ZIP%"
if "%ZIPSIZE%"=="0" goto badzip
call :newwork
if errorlevel 1 goto workfail

rem ======================================================================
:unpack
echo   [2] Rozpakowuje - to potrwa okolo minuty, nie zamykaj okna...
mkdir "%WORK%\app" >nul 2>&1
tar -xf "%ZIP%" -C "%WORK%\app" >nul 2>&1
if exist "%WORK%\app\Solar Sandbox-win32-x64\Solar Sandbox.exe" goto unpacked
if exist "%WORK%\app\package.json" goto unpacked
echo       tar nie dal rady, probuje przez PowerShell...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Force -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:WORK 'app')"

:unpacked
if exist "%WORK%\app\Solar Sandbox-win32-x64\Solar Sandbox.exe" goto prebuilt
if not exist "%WORK%\app\package.json" goto badzip
set "BUILDDIR=%WORK%\app"
goto build

:prebuilt
set "APPDIR=%WORK%\app\Solar Sandbox-win32-x64"
goto install

:localapp
echo   [1] Gotowa aplikacja jest juz wypakowana w tym folderze.
set "APPDIR=%CD%"
goto install

:localapp2
echo   [1] Gotowa aplikacja jest juz wypakowana w tym folderze.
set "APPDIR=%CD%\Solar Sandbox-win32-x64"
goto install

:subapp
echo   [1] Gotowa aplikacja jest w folderze obok:
echo   "%SUBAPP%"
set "APPDIR=%SUBAPP%"
goto install

:subsrc
echo   [1] Zrodla sa wypakowane w folderze obok - buduje tam:
echo   "%SUBSRC%"
set "BUILDDIR=%SUBSRC%"
goto build

:buildhere
echo   [1] W tym folderze sa juz wypakowane zrodla - buduje na miejscu.
set "BUILDDIR=%CD%"
goto build

rem ======================================================================
:build
echo.
echo   To sa ZRODLA programu, a nie gotowa aplikacja.
echo   Zbuduje ja teraz na tym komputerze. Potrzebny jest do tego Node.js.
echo.
rem --- Node.js przenosny - wypakowany zip ze strony nodejs.org, bez instalacji ---
set "NODEDIR="
if exist "%NODEHOME%\node-%NODEVER%-win-x64\node.exe" set "NODEDIR=%NODEHOME%\node-%NODEVER%-win-x64"
if defined NODEDIR goto havenodedir
for %%P in ("%~dp0." "%BUILDDIR%") do if exist "%%~P\node.exe" if exist "%%~P\npm.cmd" set "NODEDIR=%%~fP"
for /d %%D in ("%~dp0node*" "%~dp0..\node*" "%BUILDDIR%\node*" "%USERPROFILE%\Desktop\node*" "%USERPROFILE%\OneDrive\Desktop\node*" "%USERPROFILE%\OneDrive\Pulpit\node*" "%USERPROFILE%\Downloads\node*") do if exist "%%~D\node.exe" if exist "%%~D\npm.cmd" set "NODEDIR=%%~fD"
if defined NODEDIR goto havenodedir
for /d %%D in ("%~dp0node*" "%~dp0..\node*" "%BUILDDIR%\node*" "%USERPROFILE%\Desktop\node*" "%USERPROFILE%\OneDrive\Desktop\node*" "%USERPROFILE%\OneDrive\Pulpit\node*" "%USERPROFILE%\Downloads\node*") do for /d %%E in ("%%~D\node*") do if exist "%%~E\node.exe" if exist "%%~E\npm.cmd" set "NODEDIR=%%~fE"
if not defined NODEDIR goto nodepath
:havenodedir
if not exist "%NODEDIR%\npm.cmd" goto nodepath
echo       Uzywam Node.js z folderu:
echo       "%NODEDIR%"
set "PATH=%NODEDIR%;%PATH%"
:nodepath
where node >nul 2>&1
if errorlevel 1 goto getnode
where npm >nul 2>&1
if errorlevel 1 goto getnode
set "NODEV="
for /f "tokens=1 delims=." %%V in ('node -v 2^>nul') do set "NODEV=%%V"
if not defined NODEV set "NODEV=v0"
set "NODEV=%NODEV:v=%"
echo       Znaleziono Node.js w wersji %NODEV%.
if %NODEV% LSS 22 goto getnode
if not exist "%BUILDDIR%\node.exe" goto buildgo
echo       Node.js lezy w folderze zrodel - buduje w kopii, zeby npm go nie skasowal.
call :newwork
if errorlevel 1 goto workfail
robocopy "%BUILDDIR%" "%WORK%\src" package.json package-lock.json main.js preload.js /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto workfail
robocopy "%BUILDDIR%\app" "%WORK%\src\app" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto workfail
robocopy "%BUILDDIR%\build" "%WORK%\src\build" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto workfail
set "BUILDDIR=%WORK%\src"
:buildgo
cd /d "%BUILDDIR%"
echo   [3] Instaluje zaleznosci przez npm - kilka minut, pobiera okolo 150 MB...
call npm install --no-audit --no-fund
if errorlevel 1 goto npmfail
echo   [4] Buduje aplikacje - kilka minut...
if exist "%BUILDDIR%\dist" rmdir /s /q "%BUILDDIR%\dist" >nul 2>&1
call npm run pack:win
if exist "%BUILDDIR%\dist\Solar Sandbox-win32-x64\Solar Sandbox.exe" goto built
rem electron-packager 18 konczy sie po cichu bez efektu na Node.js 25 i nowszych
rem - jego extract-zip/yauzl 2 nie dziala; wersja 20 dziala, wymaga Node 22.12+
echo.
echo       Ta wersja Node.js nie wspolpracuje ze starym electron-packager.
echo       Probuje nowszego electron-packager 20 - pobierze sie automatycznie...
call npx --yes @electron/packager@20.3.1 . "Solar Sandbox" --platform=win32 --arch=x64 --out=dist --overwrite --no-asar --icon=build/icon.ico "--ignore=^/dist" "--ignore=^/tools" "--ignore=^/build" "--ignore=^/node_modules" "--ignore=\.zip$" "--ignore=\.bat$"
if exist "%BUILDDIR%\dist\Solar Sandbox-win32-x64\Solar Sandbox.exe" goto built
rem ostatnia droga, bez electron-packager: gotowy Electron z node_modules + pliki programu
rem (packager potrafi pasc na brakujacym pliku w swojej instalacji, np. po antywirusie lub zepsutej pamieci npm)
echo.
echo       Skladam aplikacje bez electron-packager, z gotowego Electrona...
set "OUT=%BUILDDIR%\dist\Solar Sandbox-win32-x64"
if not exist "%BUILDDIR%\node_modules\electron\dist\electron.exe" goto buildfail
if exist "%BUILDDIR%\dist" rmdir /s /q "%BUILDDIR%\dist" >nul 2>&1
robocopy "%BUILDDIR%\node_modules\electron\dist" "%OUT%" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto buildfail
ren "%OUT%\electron.exe" "Solar Sandbox.exe"
if exist "%OUT%\resources\default_app.asar" del /f /q "%OUT%\resources\default_app.asar" >nul 2>&1
robocopy "%BUILDDIR%" "%OUT%\resources\app" package.json main.js preload.js /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto buildfail
robocopy "%BUILDDIR%\app" "%OUT%\resources\app\app" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto buildfail
if exist "%BUILDDIR%\build\icon.ico" copy /y "%BUILDDIR%\build\icon.ico" "%OUT%\icon.ico" >nul
if not exist "%OUT%\Solar Sandbox.exe" goto buildfail
:built
cd /d "%~dp0"
set "APPDIR=%BUILDDIR%\dist\Solar Sandbox-win32-x64"
goto install

rem ======================================================================
rem  Brak Node.js albo za stary: pobieramy przenosny Node.js do
rem  %LOCALAPPDATA%\SolarSandbox\node - bez instalacji i bez administratora
:getnode
if defined GOTNODE goto nonode
set "GOTNODE=1"
echo.
echo   Brak Node.js w wersji 22 lub nowszej - pobieram Node.js %NODEVER%.
echo       Okolo 35 MB, bez instalowania i bez uprawnien administratora.
echo       Trafi do "%NODEHOME%"
set "NODEZIP=%NODEHOME%\node-%NODEVER%-win-x64.zip"
set "NODEURL=https://nodejs.org/dist/%NODEVER%/node-%NODEVER%-win-x64.zip"
if not exist "%NODEHOME%" mkdir "%NODEHOME%" >nul 2>&1
if not exist "%NODEHOME%" goto nodedlfail
if exist "%NODEZIP%" del /f /q "%NODEZIP%" >nul 2>&1
curl.exe -fL --retry 3 --progress-bar -o "%NODEZIP%" "%NODEURL%"
if exist "%NODEZIP%" goto nodecheck
echo       curl nie dal rady, probuje przez PowerShell...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference = 'SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri $env:NODEURL -OutFile $env:NODEZIP"
if not exist "%NODEZIP%" goto nodedlfail
:nodecheck
set "GOTSHA="
for /f "usebackq delims=" %%H in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "(Get-FileHash -Algorithm SHA256 -LiteralPath $env:NODEZIP).Hash.ToLower()"`) do set "GOTSHA=%%H"
if /i not "%GOTSHA%"=="%NODESHA%" goto nodebad
echo       Pobrano, suma kontrolna SHA256 sie zgadza. Rozpakowuje...
if exist "%NODEHOME%\node-%NODEVER%-win-x64" rmdir /s /q "%NODEHOME%\node-%NODEVER%-win-x64" >nul 2>&1
tar -xf "%NODEZIP%" -C "%NODEHOME%" >nul 2>&1
if not exist "%NODEHOME%\node-%NODEVER%-win-x64\npm.cmd" powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Force -LiteralPath $env:NODEZIP -DestinationPath $env:NODEHOME"
if not exist "%NODEHOME%\node-%NODEVER%-win-x64\npm.cmd" goto nodedlfail
del /f /q "%NODEZIP%" >nul 2>&1
set "NODEDIR=%NODEHOME%\node-%NODEVER%-win-x64"
goto havenodedir

:nodebad
del /f /q "%NODEZIP%" >nul 2>&1
echo   BLAD: pobrany plik Node.js jest uszkodzony albo niepelny -
echo   suma SHA256 sie nie zgadza. Uruchom .bat jeszcze raz.
goto fail

:nodedlfail
echo   BLAD: nie udalo sie pobrac Node.js automatycznie.
echo   Sprawdz polaczenie z internetem. Siec szkolna lub firmowa moze blokowac nodejs.org.
echo.
goto nonode

rem ======================================================================
:install
echo   [5] Zamykam Solar Sandbox, jesli jest uruchomiony...
taskkill /im "Solar Sandbox.exe" /f >nul 2>&1
ping -n 3 127.0.0.1 >nul
echo   [6] Instaluje w "%DEST%"
if exist "%DEST%" rmdir /s /q "%DEST%" >nul 2>&1
if exist "%DEST%\Solar Sandbox.exe" goto destbusy
if not exist "%LOCALAPPDATA%\Programs" mkdir "%LOCALAPPDATA%\Programs"
robocopy "%APPDIR%" "%DEST%" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto destfail
if not exist "%DEST%\Solar Sandbox.exe" goto destfail
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath $env:DEST -Recurse -File | Unblock-File -ErrorAction SilentlyContinue" >nul 2>&1
echo   [7] Tworze skroty na pulpicie i w menu Start...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$exe = Join-Path $env:DEST 'Solar Sandbox.exe'; $sh = New-Object -ComObject WScript.Shell; foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { $l = $sh.CreateShortcut((Join-Path $dir 'Solar Sandbox.lnk')); $l.TargetPath = $exe; $l.WorkingDirectory = $env:DEST; $ico = Join-Path $env:DEST 'icon.ico'; if (Test-Path $ico) { $l.IconLocation = $ico + ',0' } else { $l.IconLocation = $exe + ',0' }; $l.Description = 'Solar Sandbox - symulator Ukladu Slonecznego'; $l.Save() }"
if errorlevel 1 echo       Nie udalo sie utworzyc skrotow - program i tak jest zainstalowany.
cd /d "%~dp0"
rmdir /s /q "%WORK%" >nul 2>&1
echo.
echo   GOTOWE. Solar Sandbox jest zainstalowany w:
echo   "%DEST%"
echo   Uruchamiam program...
start "" "%DEST%\Solar Sandbox.exe"
echo.
echo   Mozesz zamknac to okno.
echo.
pause
exit /b 0

rem ======================================================================
rem  Podprogram: czysty folder roboczy w TEMP
:newwork
if exist "%WORK%" rmdir /s /q "%WORK%" >nul 2>&1
if exist "%WORK%" exit /b 1
mkdir "%WORK%" >nul 2>&1
if not exist "%WORK%" exit /b 1
exit /b 0

rem ======================================================================
rem  Komunikaty bledow - kazdy konczy sie na :fail, czyli na pause
:nozip
echo   BLAD: w tym folderze nie ma pakietu z programem.
echo.
echo   Obok tego pliku .bat musi lezec jeden z plikow:
echo     - SolarSandbox-win64.zip
echo     - SolarSandbox-win64.zip.part00, part01 i kolejne
echo     - solar-sandbox-src.zip
echo     - albo wypakowany folder z plikami package.json, main.js i app
echo.
echo   Pobierz go do TEGO SAMEGO folderu, na przyklad oba na pulpit,
echo   i uruchom ten .bat jeszcze raz. Nie uruchamiaj .bat z wnetrza zipa -
echo   najpierw wypakuj wszystko do zwyklego folderu.
goto fail

:badzip
echo.
echo   BLAD: nie udalo sie rozpakowac pliku
echo   "%ZIP%"
echo.
echo   Najczesciej to przerwane pobieranie albo blokada antywirusa.
echo   Usun ten plik, pobierz go jeszcze raz i uruchom .bat ponownie.
goto fail

:indest
echo   BLAD: ten .bat jest uruchomiony z folderu instalacji
echo   "%DEST%"
echo   Przenies go razem z pakietem do innego folderu, na przyklad na pulpit.
goto fail

:workfail
echo   BLAD: nie moge przygotowac folderu tymczasowego:
echo   "%WORK%"
echo   Zamknij inne okna instalatora i sprobuj jeszcze raz.
goto fail

:joinfail
echo   BLAD: nie udalo sie zlozyc czesci w jeden plik.
echo   Sprawdz, czy na dysku C: jest co najmniej 1 GB wolnego miejsca.
goto fail

:nonode
echo   BLAD: nie znaleziono Node.js, a jest potrzebny do zbudowania programu.
echo.
echo   Co zrobic:
echo     1. Zainstaluj Node.js w wersji LTS - zaraz otworze strone nodejs.org.
echo     2. ZAMKNIJ to okno, bo nowe okno dopiero zobaczy Node.js.
echo     3. Uruchom ten .bat jeszcze raz.
echo.
echo   Bez uprawnien administratora: pobierz z nodejs.org wersje
echo   Standalone Binary .zip dla Windows x64, kliknij na nim prawym
echo   przyciskiem i wybierz Wyodrebnij wszystkie. Folder node-v...-win-x64
echo   zostaw na Pulpicie, w Pobranych albo obok tego .bat - skrypt sam go znajdzie.
echo   Nie kopiuj plikow Node.js do folderu ze zrodlami programu.
echo.
echo   Prosciej: zamiast zrodel pobierz gotowa aplikacje,
echo   SolarSandbox-Setup-*.exe albo SolarSandbox-win64.zip - wtedy Node.js nie jest potrzebny.
start "" "https://nodejs.org/"
goto fail


:npmfail
cd /d "%~dp0"
echo.
echo   BLAD: npm install nie powiodlo sie.
echo   Sprawdz polaczenie z internetem i uruchom .bat jeszcze raz.
goto fail

:buildfail
cd /d "%~dp0"
echo.
echo   BLAD: budowanie aplikacji nie powiodlo sie - szczegoly sa wyzej w oknie.
goto fail

:destbusy
echo   BLAD: nie moge usunac starej wersji z
echo   "%DEST%"
echo   Zamknij Solar Sandbox i wszystkie okna Eksploratora otwarte w tym folderze,
echo   potem uruchom .bat jeszcze raz.
goto fail

:destfail
echo   BLAD: nie udalo sie skopiowac programu do
echo   "%DEST%"
echo   Sprawdz wolne miejsce na dysku i uruchom .bat jeszcze raz.
goto fail

:fail
echo.
echo   Instalacja NIE zostala ukonczona.
echo.
pause
exit /b 1
