# Solaris Sandbox

Symulator Układu Słonecznego w skali 1:1 (Electron + three.js).

- Prawdziwe odległości, promienie i masy; grawitacja N-ciał (integrator symplektyczny Yoshidy 4. rzędu, podwójna precyzja).
- Pozycje startowe planet, Plutona, Księżyca i księżyców galileuszowych z efemeryd (Astronomy Engine: VSOP87 / ELP / L1.2) na dowolną datę.
- Pozostałe księżyce (Fobos, Dejmos, 7 księżyców Saturna, 5 Urana, Tryton, Charon) startują z prawdziwych średnich elementów orbitalnych, ale ich faza na orbicie jest przybliżona.
- Obrót i nachylenie osi według IAU (WGCCRE).

## Instalacja (Windows)
Pobierz z zakładki Releases **jeden plik** `SolarSandbox-Setup-<wersja>.exe` i uruchom go dwuklikiem.
Jeśli Windows pokaże „System Windows ochronił ten komputer”, kliknij **Więcej informacji → Uruchom mimo to** (instalator nie jest podpisany certyfikatem).
Instalacja nie wymaga uprawnień administratora, trafia do `%LOCALAPPDATA%\Programs\Solar Sandbox`, tworzy skróty na pulpicie i w menu Start oraz pozycję w „Aplikacje i funkcje” (odinstalowanie). Zapisane symulacje i ustawienia zostają przy aktualizacji.

Zapasowo: `SolarSandbox-win64.zip` + `Install-SolarSandbox.bat` w tym samym folderze.

## Budowanie
Ze źródeł: `npm install` i `npm start`.
Paczka: `npm run pack:win`, potem `tools/make-installer.sh` (wymaga NSIS 3: `apt install nsis`) → `dist/SolarSandbox-Setup-<wersja>.exe`.

## Sterowanie
LPM: obrót kamery · PPM / Shift+LPM: rozglądanie · kółko: zoom · klik: wybór ciała · 0–9: planety · spacja: pauza · +/-: tempo czasu · F11: pełny ekran · F12: narzędzia deweloperskie.
Rzucanie ciał: przycisk „Rzuć ciało”, potem kliknij i przeciągnij w widoku (wektor = prędkość względem obserwowanego ciała; długość przeciągnięcia równa odległości od niego = prędkość orbity kołowej).

## Licencje
- Tekstury: Solar System Scope, https://www.solarsystemscope.com/textures/ — CC BY 4.0 (na podstawie danych NASA).
- Astronomy Engine (Don Cross) — MIT.
- three.js — MIT.
- Tekstury księżyców bez mapy (poza Księżycem) są generowane proceduralnie.
