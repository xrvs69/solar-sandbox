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

Zapasowo: `Install-SolarSandbox.bat` (z `build/release/`) w jednym folderze z `SolarSandbox-win64.zip` albo z częściami `SolarSandbox-win64.zip.part00..partNN`. Jeśli zamiast gotowej aplikacji obok leży zip ze źródłami (`solar-sandbox-src.zip`), skrypt sam ją zbuduje (wymaga Node.js 18+). Ten sam plik pod nazwą `Zbuduj-i-uruchom.bat` służy do budowania ze źródeł.

Po każdej zmianie w plikach `.bat`: `python3 tools/lint-bat.py build/release/*.bat` (sprawdza CRLF i błędy typu „... was unexpected at this time.”, których bez Windowsa nie da się wyłapać uruchomieniem).

## Budowanie
Ze źródeł: `npm install` i `npm start`.
Paczka: `npm run pack:win`, potem `tools/make-installer.sh` (wymaga NSIS 3: `apt install nsis`) → `dist/SolarSandbox-Setup-<wersja>.exe`.

## Sterowanie
LPM: obrót kamery · PPM / Shift+LPM: rozglądanie · kółko: zoom · klik: wybór ciała · 0–9: planety · spacja: pauza · +/-: tempo czasu · F11: pełny ekran · F12: narzędzia deweloperskie.
Rzucanie ciał: przycisk „Rzuć ciało”, potem kliknij i przeciągnij w widoku (wektor = prędkość względem obserwowanego ciała; długość przeciągnięcia równa odległości od niego = prędkość orbity kołowej).

## Powierzchnie planet (Księżyc, Merkury, Wenus, Mars)
Prawdziwa rzeźba terenu i kolory z danych misji NASA/USGS (LRO LOLA, Clementine, MESSENGER, Magellan, MGS MOLA, Viking, TES), więc kratery, wulkany, kaniony i góry są dokładnie tam, gdzie w rzeczywistości, a ta sama mapa wysokości daje ich kształt w 3D i kolor na teksturze.
- Silnik terenu: kula z sześcianu z drzewem czwórkowym (do ~15 cm między wierzchołkami), fragmenty budowane w osobnym wątku, cienie gór i krawędzi kraterów liczone po prawdziwej mapie wysokości.
- Poniżej rozdzielczości danych (0,5–5 km) szczegóły są generowane: kratery według zmierzonych rozkładów rozmiarów, głazy, zmarszczki piasku, płyty skorupy, warstwy osadów. To nie są prawdziwe dane, ale trzymają się klas powierzchni z map (gęstość kraterów, morza, pył, piasek, lód, tessery).
- 37 modeli materiałów (Księżyc 9, Merkury 9, Wenus 8, Mars 11), mieszanych według map klas, nachylenia, wysokości i szerokości geograficznej.
- Chodzenie: ikona ludzika na górnym pasku („Stań na powierzchni”) przy wybranym ciele, lista znanych miejsc (lądowiska Apollo, Gale, Jezero, Olympus Mons, Maxwell Montes, Caloris…) albo wpisane współrzędne.
- Łazik: przy łaziku na Marsie (Curiosity, Perseverance, Spirit, Opportunity, Sojourner, Zhurong) przycisk „Steruj łazikiem” w panelu obiektu albo „Łazik” w trybie spaceru. W/S jazda, A/D skręt, X hamulec, przeciąganie myszą obraca kamerę, kółko oddala. Koła trzymają się terenu (pochylenie i przechył z sześciu punktów styku), łazik zostawia ślady kół.
- Źródła i przetwarzanie: `app/textures/NOTICE-surfaces.txt`, skrypt `tools/planet-data/build.py` (wymaga `pip install rasterio scipy pillow`).

## Licencje
- Tekstury: Solar System Scope, https://www.solarsystemscope.com/textures/ — CC BY 4.0 (na podstawie danych NASA).
- Astronomy Engine (Don Cross) — MIT.
- three.js — MIT.
- Tekstury księżyców bez mapy (poza Księżycem) są generowane proceduralnie.
- Powierzchnie Księżyca, Merkurego, Wenus i Marsa: NASA / USGS Astrogeology (LRO LOLA, Clementine, MESSENGER MDIS, Magellan, MGS MOLA i TES, Viking), domena publiczna. Szczegóły w `app/textures/NOTICE-surfaces.txt`.
