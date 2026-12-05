#!/usr/bin/env bash
# Buduje paczkę do pobrania: voice-bridge-windows.zip (bez config.json / runtime / certs)
set -euo pipefail
cd "$(dirname "$0")"
rm -f voice-bridge-windows.zip
zip -r -X voice-bridge-windows.zip voice-bridge -x 'voice-bridge/config.json' 'voice-bridge/runtime/*' 'voice-bridge/certs/*' 'voice-bridge/node_modules/*'
unzip -l voice-bridge-windows.zip
