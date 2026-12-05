#!/usr/bin/env bash
# Pełny test E2E Voice Bridge: atrapa Gemini + prawdziwy `claude` (model haiku) + Playwright.
# Użycie: bash .claude/skills/voice-bridge/scripts/run-e2e.sh   (wymaga: node 18+, claude zalogowany, playwright)
set -euo pipefail
S="$(cd "$(dirname "$0")" && pwd)"
VB="$(cd "$S/../../../../voice-bridge" && pwd)"
OUT="$(mktemp -d)"
[ -f "$VB/config.json" ] && cp "$VB/config.json" "$OUT/config.backup.json"
cleanup() {
  kill "${MOCK:-}" "${SRV:-}" 2>/dev/null || true
  if [ -f "$OUT/config.backup.json" ]; then cp "$OUT/config.backup.json" "$VB/config.json"; else rm -f "$VB/config.json"; fi
  echo "Logi i zrzuty: $OUT"
}
trap cleanup EXIT
node "$S/mock-gemini.js" 9999 > "$OUT/mock.log" 2>&1 & MOCK=$!
(cd "$VB" && node -e "const c=require('./lib/config');const x=c.load();Object.assign(x,{claudeModel:'haiku',projectDir:'$OUT',geminiApiKey:'test-key',contextMode:'new'});c.save(x)")
(cd "$VB" && GEMINI_API_BASE=http://127.0.0.1:9999/v1beta/models exec node server.js --quest) > "$OUT/server.log" 2>&1 & SRV=$!
for i in $(seq 1 20); do grep -q PAROWANIA "$OUT/server.log" 2>/dev/null && break; sleep 0.5; done
CODE=$(grep -oP 'PAROWANIA:\s+\K\d+' "$OUT/server.log")
TOKEN=$(node -p "require('$VB/config.json').token")
PAIR_CODE=$CODE TOKEN=$TOKEN OUT=$OUT node "$S/e2e-quest.js"
echo "Statystyki atrapy Gemini: $(curl -s localhost:9999/stats)"
