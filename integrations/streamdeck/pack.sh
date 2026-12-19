#!/usr/bin/env sh
# Packs the plugin folder into TheQueue.streamDeckPlugin, the file hosts
# download from Station settings and double-click to install. No Elgato
# account or Marketplace step is needed. Run after changing the plugin:
#   npm run pack:streamdeck
set -e
cd "$(dirname "$0")"
out="../../apps/web/public/downloads/TheQueue.streamDeckPlugin"
mkdir -p "$(dirname "$out")"
rm -f "$out"
# -X leaves out extra file attributes so the file only changes when the plugin does
zip -qrX "$out" com.thequeue.console.sdPlugin -x '*.DS_Store'
echo "Wrote $(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
