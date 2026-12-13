// Key bindings: every action has up to two keys, each a "combo" such as 'KeyV', 'Shift+Period' or 'Ctrl+KeyZ'
// (physical key codes, so the bindings do not change with the keyboard layout). Settings > Klawisze edits them.
// ctx: 'global' works anywhere; 'move' is held down while walking, driving or flying (takes priority there);
// 'free' only in free flight (also before 'global').
export const ACTIONS = [
  // time
  { id: 'pause', g: 'Czas', label: 'Pauza / wznów', def: ['Space'] },
  { id: 'faster', g: 'Czas', label: 'Szybciej', def: ['Equal', 'NumpadAdd'] },
  { id: 'slower', g: 'Czas', label: 'Wolniej', def: ['Minus', 'NumpadSubtract'] },
  { id: 'reverse', g: 'Czas', label: 'Odwróć bieg czasu', def: ['KeyR'] },
  { id: 'jumpF', g: 'Czas', label: 'Skok o 1 dzień naprzód', def: ['Period'] },
  { id: 'jumpB', g: 'Czas', label: 'Skok o 1 dzień wstecz', def: ['Comma'] },
  { id: 'jumpFY', g: 'Czas', label: 'Skok o 1 rok naprzód', def: ['Shift+Period'] },
  { id: 'jumpBY', g: 'Czas', label: 'Skok o 1 rok wstecz', def: ['Shift+Comma'] },
  { id: 'now', g: 'Czas', label: 'Wróć do teraz', def: ['KeyN'] },
  // camera and modes
  { id: 'focus', g: 'Kamera i tryby', label: 'Skup kamerę na obiekcie', def: ['KeyF'] },
  { id: 'follow', g: 'Kamera i tryby', label: 'Podążaj za obiektem', def: [] },
  { id: 'freeFly', g: 'Kamera i tryby', label: 'Lot swobodny w kosmosie', def: ['KeyV'] },
  { id: 'ship', g: 'Kamera i tryby', label: 'Statek kosmiczny', def: ['KeyC'] },
  { id: 'walk', g: 'Kamera i tryby', label: 'Chodzenie po planecie', def: ['KeyM'] },
  { id: 'drive', g: 'Kamera i tryby', label: 'Jazda łazikiem', def: [] },
  { id: 'lockCam', g: 'Kamera i tryby', label: 'Blokada kamery', def: [] },
  { id: 'issCam', g: 'Kamera i tryby', label: 'Kamera na żywo (ISS)', def: ['Shift+KeyC'] },
  // movement (held)
  { id: 'mvFwd', g: 'Ruch: chodzenie, jazda, lot', label: 'Naprzód / ciąg', def: ['KeyW', 'ArrowUp'], ctx: 'move' },
  { id: 'mvBack', g: 'Ruch: chodzenie, jazda, lot', label: 'Wstecz', def: ['KeyS', 'ArrowDown'], ctx: 'move' },
  { id: 'mvLeft', g: 'Ruch: chodzenie, jazda, lot', label: 'W lewo', def: ['KeyA', 'ArrowLeft'], ctx: 'move' },
  { id: 'mvRight', g: 'Ruch: chodzenie, jazda, lot', label: 'W prawo', def: ['KeyD', 'ArrowRight'], ctx: 'move' },
  { id: 'mvUp', g: 'Ruch: chodzenie, jazda, lot', label: 'W górę', def: ['KeyE', 'PageUp'], ctx: 'move' },
  { id: 'mvDown', g: 'Ruch: chodzenie, jazda, lot', label: 'W dół', def: ['KeyQ', 'PageDown'], ctx: 'move' },
  { id: 'mvRun', g: 'Ruch: chodzenie, jazda, lot', label: 'Bieg / dopalacz', def: ['ShiftLeft', 'ShiftRight'], ctx: 'move' },
  { id: 'mvStop', g: 'Ruch: chodzenie, jazda, lot', label: 'Hamulec / ciąg zero', def: ['KeyX'], ctx: 'move' },
  { id: 'shUp', g: 'Statek: sterowanie', label: 'Nos w górę (pochylenie)', def: ['ArrowUp'], ctx: 'ship' },
  { id: 'shDown', g: 'Statek: sterowanie', label: 'Nos w dół (pochylenie)', def: ['ArrowDown'], ctx: 'ship' },
  { id: 'shYawL', g: 'Statek: sterowanie', label: 'Skręt w lewo', def: ['ArrowLeft'], ctx: 'ship' },
  { id: 'shYawR', g: 'Statek: sterowanie', label: 'Skręt w prawo', def: ['ArrowRight'], ctx: 'ship' },
  { id: 'shRollL', g: 'Statek: sterowanie', label: 'Przechył w lewo', def: ['KeyA'], ctx: 'ship' },
  { id: 'shRollR', g: 'Statek: sterowanie', label: 'Przechył w prawo', def: ['KeyD'], ctx: 'ship' },
  { id: 'shAssist', g: 'Statek: sterowanie', label: 'Asystent lotu (bezwładność wł./wył.)', def: ['KeyZ'], ctx: 'free' },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: 'speed' + n, g: 'Lot swobodny: prędkość', label: 'Prędkość ' + n, def: ['Digit' + n], ctx: 'free' })),
  { id: 'speed0', g: 'Lot swobodny: prędkość', label: 'Prędkość automatyczna', def: ['Digit0'], ctx: 'free' },
  // view
  { id: 'orbits', g: 'Widok', label: 'Orbity', def: ['KeyO'] },
  { id: 'trails', g: 'Widok', label: 'Ślady', def: ['KeyT'] },
  { id: 'labels', g: 'Widok', label: 'Etykiety', def: ['KeyL'] },
  { id: 'grid', g: 'Widok', label: 'Siatka grawitacji', def: ['KeyG'] },
  { id: 'constLines', g: 'Widok', label: 'Gwiazdozbiory', def: ['KeyY'] },
  { id: 'constNames', g: 'Widok', label: 'Nazwy gwiazdozbiorów', def: ['Shift+KeyY'] },
  { id: 'skyPlanets', g: 'Widok', label: 'Planety jako punkty na niebie', def: [] },
  { id: 'predict', g: 'Widok', label: 'Przewidywanie toru', def: ['KeyP'] },
  { id: 'hz', g: 'Widok', label: 'Strefy życia', def: ['KeyJ'] },
  { id: 'hill', g: 'Widok', label: 'Sfera Hilla i granica Roche\'a', def: ['KeyU'] },
  { id: 'vectors', g: 'Widok', label: 'Wektory prędkości i grawitacji', def: ['KeyK'] },
  { id: 'hideUi', g: 'Widok', label: 'Ukryj interfejs', def: ['KeyH'] },
  { id: 'leftPanel', g: 'Widok', label: 'Schowaj / pokaż lewy panel', def: ['Shift+Backslash'] },
  { id: 'rightPanel', g: 'Widok', label: 'Schowaj / pokaż prawy panel', def: ['Backslash'] },
  { id: 'full', g: 'Widok', label: 'Pełny ekran', def: ['F11'] },
  // objects
  { id: 'throw', g: 'Obiekty', label: 'Tryb rzucania obiektów', def: ['KeyB'] },
  { id: 'lightPulse', g: 'Obiekty', label: 'Błysk światła z obiektu', def: ['KeyI'] },
  { id: 'soundWave', g: 'Obiekty', label: 'Fala dźwiękowa z obiektu', def: ['Shift+KeyI'] },
  { id: 'burst', g: 'Obiekty', label: 'Rozbij obiekt', def: [] },
  { id: 'delete', g: 'Obiekty', label: 'Usuń zaznaczony obiekt', def: ['Delete'] },
  { id: 'dup', g: 'Obiekty', label: 'Duplikuj obiekt', def: ['Ctrl+KeyD'] },
  { id: 'selAll', g: 'Obiekty', label: 'Zaznacz dodane obiekty', def: ['Ctrl+KeyA'] },
  ...['Słońce', 'Merkury', 'Wenus', 'Ziemia', 'Mars', 'Jowisz', 'Saturn', 'Uran', 'Neptun', 'Pluton'].map((nm, i) => ({ id: 'goto' + i, g: 'Skocz do obiektu', label: nm, def: ['Digit' + i] })),
  // panels and app
  { id: 'tabObj', g: 'Panele i aplikacja', label: 'Zakładka Obiekt', def: [] },
  { id: 'tabAdd', g: 'Panele i aplikacja', label: 'Zakładka Dodaj', def: [] },
  { id: 'tabCat', g: 'Panele i aplikacja', label: 'Zakładka Katalog', def: [] },
  { id: 'tabScen', g: 'Panele i aplikacja', label: 'Zakładka Scenariusze', def: [] },
  { id: 'tabTrip', g: 'Panele i aplikacja', label: 'Zakładka Podróże', def: [] },
  { id: 'tabView', g: 'Panele i aplikacja', label: 'Zakładka Widok', def: [] },
  { id: 'settings', g: 'Panele i aplikacja', label: 'Ustawienia', def: ['F10'] },
  { id: 'layout', g: 'Panele i aplikacja', label: 'Układanie okien', def: [] },
  { id: 'undo', g: 'Panele i aplikacja', label: 'Cofnij', def: ['Ctrl+KeyZ'] },
  { id: 'redo', g: 'Panele i aplikacja', label: 'Ponów', def: ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ'] },
  { id: 'save', g: 'Panele i aplikacja', label: 'Zapisz symulację', def: ['Ctrl+KeyS'] },
  { id: 'open', g: 'Panele i aplikacja', label: 'Wczytaj symulację', def: ['Ctrl+KeyO'] },
  { id: 'real', g: 'Panele i aplikacja', label: 'Prawdziwy Układ Słoneczny', def: [] },
  { id: 'shot', g: 'Panele i aplikacja', label: 'Zrzut ekranu', def: ['F2'] },
  { id: 'help', g: 'Panele i aplikacja', label: 'Pomoc i skróty', def: ['F1'] },
];
export const ACTION = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));
const MODS = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);
export const isModifier = (code) => MODS.has(code);

// the combo of a key press; a lone modifier is its own code
export function comboOf(e) {
  if (MODS.has(e.code)) return e.code;
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + e.code;
}

const NAMES = { Space: 'Spacja', Equal: '=', Minus: '−', Period: '.', Comma: ',', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: '\'', BracketLeft: '[', BracketRight: ']',
  Backquote: '`', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'PgUp', PageDown: 'PgDn', Delete: 'Del', Insert: 'Ins', Backspace: '⌫',
  Enter: 'Enter', Tab: 'Tab', Home: 'Home', End: 'End', ShiftLeft: 'Shift', ShiftRight: 'Prawy Shift', ControlLeft: 'Ctrl', ControlRight: 'Prawy Ctrl', AltLeft: 'Alt', AltRight: 'AltGr',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadEnter: 'Num Enter', NumpadDecimal: 'Num ,' };
export function keyName(combo) {
  if (!combo) return '';
  return combo.split('+').map((p) => NAMES[p] || p.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad(\d)$/, 'Num $1')).join('+');
}

// actions in the same context must not share a key ('ship' keys may overlap walking keys: the ship reads both)
export const clash = (a, b) => (a.ctx || 'global') === (b.ctx || 'global');
