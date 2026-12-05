# Testy

## Pełny E2E (jedno polecenie)
```bash
bash .claude/skills/voice-bridge/scripts/run-e2e.sh
```
Wymaga Node 18+, zalogowanego `claude` (używa modelu `haiku`, więc koszt jest mały) i Playwright z Chromium. W chmurze Claude Code `require('playwright')` działa od razu.

Co robi:
1. Uruchamia `mock-gemini.js` na :9999 i mostek z `GEMINI_API_BASE=http://127.0.0.1:9999/v1beta/models` w trybie `--quest`.
2. Tymczasowo zmienia `config.json` (model haiku, `contextMode new`, katalog tymczasowy) i na końcu przywraca oryginał.
3. Chromium z User-Agentem Questa i sztucznym mikrofonem i kamerą: parowanie, zdjęcie z potwierdzeniem, mowa (WAV trafia do atrapy STT), prawdziwy Claude opisuje obraz, TTS pobrany na urządzeniu czytającym.
4. Claude dostaje polecenie pokazania lokalnego PNG przez narzędzie `show`. Kliknięcie „Otwórz w oknie” musi otworzyć `/f/<id>/…` jako `image/png`.
5. Panel PC: nie czyta, bo czyta Quest; 📎 dołącza zdjęcie; brak błędów JS.

Wynik: linie ✅/❌. Logi serwera i zrzuty ekranu trafiają do wypisanego katalogu tymczasowego.

## Ręcznie
```bash
cd voice-bridge
node --check server.js lib/*.js public/*.js          # składnia (każdy plik osobno)
node server.js --quest                                # https://127.0.0.1:8766 (UA Questa → quest.html; inaczej /quest.html)
curl -H "x-token: $(node -p "require('./config.json').token")" localhost:8765/api/state
```
Hook: `echo '{"session_id":"<uuid>","cwd":"...","transcript_path":"...jsonl"}' | node voice-bridge-hook.js`
Instalator hooka bez dotykania prawdziwego katalogu domowego: `HOME=/tmp/h node install-hook.js` (potem `--uninstall`).

## Czego nie da się przetestować w chmurze
Windows (.bat/.ps1), prawdziwe API Gemini (brak klucza), prawdziwy Quest (certyfikat, kamera passthrough, PDF, okna).
Zobacz `facts.md` → NIESPRAWDZONE.
