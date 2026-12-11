#!/usr/bin/env bash
# Buduje jednoplikowy instalator dist/SolarSandbox-Setup-<wersja>.exe
# z folderu dist/"Solar Sandbox-win32-x64" (po `npm run pack:win`).
# Wymaga makensis (Linux: apt install nsis; Windows: NSIS 3).
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
APPDIR="$(pwd)/dist/Solar Sandbox-win32-x64"
[ -f "$APPDIR/Solar Sandbox.exe" ] || { echo "Brak $APPDIR - najpierw npm run pack:win" >&2; exit 1; }
OUT="$(pwd)/dist/SolarSandbox-Setup-$VERSION.exe"
cd build
makensis -V2 -DVERSION="$VERSION" -DAPPDIR="$APPDIR" -DOUTFILE="$OUT" installer.nsi
ls -l "$OUT"
