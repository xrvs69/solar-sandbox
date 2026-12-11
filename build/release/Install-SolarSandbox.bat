@echo off
setlocal EnableExtensions
title Solar Sandbox - instalacja
rem Zapasowy instalator: polecany jest SolarSandbox-Setup-*.exe (jeden plik).
rem Ten skrypt dziala z calym SolarSandbox-win64.zip (takze "SolarSandbox-win64 (1).zip")
rem albo z czesciami SolarSandbox-win64.zip.part00..partNN w tym samym folderze.
rem Okno NIGDY nie zamyka sie samo bez komunikatu.
cd /d "%~dp0"
set "SRC=%~dp0"
set "DEST=%LOCALAPPDATA%\Programs\Solar Sandbox"
set "WORK=%TEMP%\SolarSandboxSetup"
set "ZIP="
echo.
echo   Solar Sandbox - instalacja
echo   -----------------------------------------
echo   Folder instalatora: %SRC%
echo.

if exist "%SRC%SolarSandbox-win64.zip" set "ZIP=%SRC%SolarSandbox-win64.zip"
if not defined ZIP for %%F in ("%SRC%SolarSandbox-win64*.zip") do set "ZIP=%%~fF"
if not defined ZIP if exist "%SRC%SolarSandbox-win64.zip.part00" goto join
if not defined ZIP goto nozip
goto havezip

:join
echo   [1/5] Skladam pakiet z czesci
if exist "%WORK%" rmdir /s /q "%WORK%"
mkdir "%WORK%" || goto fail
set "PARTS="
for %%F in ("%SRC%SolarSandbox-win64.zip.part*") do call :addpart "%%~fF"
copy /b %PARTS% "%WORK%\SolarSandbox-win64.zip" >nul || goto fail
set "ZIP=%WORK%\SolarSandbox-win64.zip"
goto unpack

:addpart
if defined PARTS (set PARTS=%PARTS%+%1) else (set PARTS=%1)
exit /b 0

:havezip
echo   [1/5] Pakiet: %ZIP%
if exist "%WORK%" rmdir /s /q "%WORK%"
mkdir "%WORK%" || goto fail

:unpack
echo   [2/5] Zamykam uruchomiona aplikacje
taskkill /im "Solar Sandbox.exe" /f >nul 2>&1
ping -n 2 127.0.0.1 >nul
echo   [3/5] Rozpakowuje (to potrwa okolo minuty, nie zamykaj okna)
mkdir "%WORK%\app"
tar -xf "%ZIP%" -C "%WORK%\app" 2>nul
if not exist "%WORK%\app\Solar Sandbox-win32-x64\Solar Sandbox.exe" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Force -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:WORK 'app')"
)
if not exist "%WORK%\app\Solar Sandbox-win32-x64\Solar Sandbox.exe" (
  echo.
  echo   BLAD: nie udalo sie rozpakowac pakietu.
  echo   Plik zip moze byc niepelny (przerwane pobieranie) albo zablokowany przez antywirusa.
  echo   Pobierz go jeszcze raz z GitHuba.
  goto fail
)
echo   [4/5] Instaluje w %DEST%
if exist "%DEST%" rmdir /s /q "%DEST%"
if not exist "%LOCALAPPDATA%\Programs" mkdir "%LOCALAPPDATA%\Programs"
move "%WORK%\app\Solar Sandbox-win32-x64" "%DEST%" >nul || goto fail
rmdir /s /q "%WORK%" 2>nul
echo   [5/5] Tworze skroty na pulpicie i w menu Start
powershell -NoProfile -ExecutionPolicy Bypass -Command "$exe = Join-Path $env:DEST 'Solar Sandbox.exe'; $sh = New-Object -ComObject WScript.Shell; foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { $l = $sh.CreateShortcut((Join-Path $dir 'Solar Sandbox.lnk')); $l.TargetPath = $exe; $l.WorkingDirectory = $env:DEST; $l.IconLocation = $exe + ',0'; $l.Description = 'Solar Sandbox - symulator Ukladu Slonecznego'; $l.Save() }"
if errorlevel 1 echo   (Nie udalo sie utworzyc skrotow - program jest zainstalowany w %DEST%)
echo.
echo   GOTOWE. Aplikacja jest w: %DEST%
echo   Uruchamiam Solar Sandbox...
start "" "%DEST%\Solar Sandbox.exe"
echo.
echo   Mozesz zamknac to okno.
pause
exit /b 0

:nozip
echo   BLAD: w tym folderze nie ma pliku SolarSandbox-win64.zip.
echo.
echo   Pobierz z GitHuba ZIP i ten plik .bat do TEGO SAMEGO folderu
echo   (np. oba na pulpit) i uruchom .bat jeszcze raz.
echo   Nie otwieraj .bat z wnetrza archiwum zip.
echo.
echo   Prosciej: pobierz SolarSandbox-Setup.exe i uruchom go dwuklikiem.
goto fail

:fail
echo.
echo   Instalacja NIE zostala ukonczona.
echo.
pause
exit /b 1
