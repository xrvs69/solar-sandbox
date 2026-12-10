# Solaris Sandbox

Symulator Układu Słonecznego w skali 1:1 (Electron + three.js).

- Prawdziwe odległości, promienie i masy; grawitacja N-ciał (integrator symplektyczny Yoshidy 4. rzędu, podwójna precyzja).
- Pozycje startowe planet, Plutona, Księżyca i księżyców galileuszowych z efemeryd (Astronomy Engine: VSOP87 / ELP / L1.2) na dowolną datę.
- Pozostałe księżyce (Fobos, Dejmos, 7 księżyców Saturna, 5 Urana, Tryton, Charon) startują z prawdziwych średnich elementów orbitalnych, ale ich faza na orbicie jest przybliżona.
- Obrót i nachylenie osi według IAU (WGCCRE).

## Uruchomienie
Windows: rozpakuj ZIP i uruchom `Solaris Sandbox.exe`.
Ze źródeł: `npm install` i `npm start`.

## Sterowanie
LPM: obrót kamery · PPM / Shift+LPM: rozglądanie · kółko: zoom · klik: wybór ciała · 0–9: planety · spacja: pauza · +/-: tempo czasu · F11: pełny ekran · F12: narzędzia deweloperskie.
Rzucanie ciał: przycisk „Rzuć ciało”, potem kliknij i przeciągnij w widoku (wektor = prędkość względem obserwowanego ciała; długość przeciągnięcia równa odległości od niego = prędkość orbity kołowej).

## Licencje
- Tekstury: Solar System Scope, https://www.solarsystemscope.com/textures/ — CC BY 4.0 (na podstawie danych NASA).
- Astronomy Engine (Don Cross) — MIT.
- three.js — MIT.
- Tekstury księżyców bez mapy (poza Księżycem) są generowane proceduralnie.
