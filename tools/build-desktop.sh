#!/usr/bin/env bash
# Gera o app Windows (pasta portátil + zip) a partir da pasta www/ e do servidor.
# Uso: tools/build-desktop.sh [win32|linux|darwin]   (padrão: win32)
set -euo pipefail
cd "$(dirname "$0")/.."
PLAT="${1:-win32}"
STAGE=dist/desktop-src
rm -rf "$STAGE" && mkdir -p "$STAGE"
cp desktop/main.js desktop/preload.js desktop/package.json "$STAGE/"
VER=$(node -p "require('./desktop/package.json').version")
cp -r www "$STAGE/www" && mkdir "$STAGE/server" && cp server/relay.js "$STAGE/server/"
(cd "$STAGE" && npm install --omit=dev --no-audit --no-fund >/dev/null)
npx --yes @electron/packager "$STAGE" "MapGen Planner" --platform="$PLAT" --arch=x64 --electron-version=45.6.1 --out=dist --overwrite --icon=desktop/icon.ico --app-version="$VER"  2>&1 | tail -3 || true
OUT="dist/MapGen Planner-$PLAT-x64"
# Túnel (Windows): inclui o cloudflared oficial (Apache-2.0), baixado do GitHub da Cloudflare
if [ "$PLAT" = win32 ]; then
  CF=dist/cache/cloudflared.exe; mkdir -p dist/cache
  [ -s "$CF" ] || curl -fsSL -o "$CF" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
  mkdir -p "$OUT/resources/bin" && cp "$CF" "$OUT/resources/bin/cloudflared.exe"
  (cd dist/cache && sha256sum cloudflared.exe | tee cloudflared.sha256)
fi
[ -d "$OUT" ] && (cd dist && zip -qr "MapGenPlanner-v$VER-$PLAT-x64.zip" "MapGen Planner-$PLAT-x64" && echo "OK: dist/MapGenPlanner-v$VER-$PLAT-x64.zip")
