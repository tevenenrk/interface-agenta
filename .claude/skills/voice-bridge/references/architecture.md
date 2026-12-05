# Architektura Voice Bridge

```
 Quest (przeglądarka, quest.html)        PC: panel (index.html)
   │ mowa WAV 16k / zdjęcie JPG             │ to samo + 📎/Ctrl+V/drag&drop
   ▼ HTTPS :8766 (tryb --quest)             ▼ HTTP 127.0.0.1:8765
 ┌──────────────────────── server.js (Node 18+, zero zależności) ───────────────────────┐
 │ /api/voice → Gemini STT → startPrompt()  → lib/claude.js: claude -p (stdin)           │
 │                                            --resume/--fork-session, stream-json       │
 │                                            --append-system-prompt-file voice-prompt   │
 │                                            --mcp-config data/mcp.json (narzędzie show)│
 │ odpowiedź → lib/speakable.js (<voice>…</voice> albo streszczenie Gemini) → SSE speak │
 │ urządzenie „speaker” pobiera /api/tts (Gemini TTS, PCM→WAV) i czyta                   │
 │ /api/hook ← voice-bridge-hook.js (hook Stop z VS Code / Remote Control)               │
 │ /api/show ← mcp-display.js (Claude wywołuje show) → SSE show → karta na Queście       │
 └───────────────────────────────────────────────────────────────────────────────────────┘
```

## Pliki (`voice-bridge/`)

| Plik | Rola |
|---|---|
| `server.js` | HTTP + HTTPS, SSE (`/api/events`), stan (historia 200 wiadomości w pamięci), planowanie sesji, parowanie, wybór urządzenia czytającego, `/f/` |
| `lib/config.js` | `config.json` (tworzony przy starcie, token generowany), domyślne wartości, klucz z `GEMINI_API_KEY` |
| `lib/claude.js` | `resolveClaude` (Windows: PATH, `%USERPROFILE%\.local\bin\claude.exe`, `%APPDATA%\npm\claude.cmd`), `run()` parsuje stream-json, `kill` (taskkill /T na Windows) |
| `lib/gemini.js` | `generate()` z listą modeli (fallback przy 404), `transcribe`, `toSpoken`, `tts` (PCM L16 24 kHz → WAV), `ping`; `GEMINI_API_BASE` = podmiana adresu na atrapę w testach |
| `lib/speakable.js` | tryby `auto` / `tags` / `summary` / `full`; wycina `<voice>`/`<speak>`; `plainSpeech` usuwa kod i markdown |
| `lib/transcript.js` | gdy hook nie poda `last_assistant_message`: ostatni tekst asystenta po ostatnim tool_result i ostatni prawdziwy prompt użytkownika |
| `lib/cert.js` | samopodpisany certyfikat X.509 ECDSA P-256 w czystym DER/JS (SAN: localhost, hostname, IP z sieci lokalnej) |
| `lib/files.js` | rejestr plików (adresy-capability), `saveUpload` do `data/uploads` (czyszczenie po 7 dniach), obsługa Range, CSP sandbox dla HTML/SVG |
| `mcp-display.js` | serwer MCP stdio (JSON-RPC, linie) z jednym narzędziem `show {url | path, title}` → POST `/api/show` |
| `voice-bridge-hook.js` | hook Stop: stdin JSON → POST `/api/hook` (2,5 s timeout), pomija przy `VOICE_BRIDGE_CHILD` |
| `install-hook.js` | scala hook z `~/.claude/settings.json` (kopia `.bak-voicebridge`, idempotentnie) + `claude mcp add --scope user voicebridge`; `--uninstall` |
| `voice-prompt.txt` | doklejany do system promptu: rozmowa głosowa, blok `<voice>` na końcu, narzędzie show, zdjęcia |
| `public/vb-client.js` | biblioteka kliencka `window.VB`: token/cid, `post`, `pair`, `connect` (SSE), `Speaker`, `Recorder` (ScriptProcessor → WAV 16k), `prepareImage` (maks. 1568 px, JPG 0,85), `attach`, `absUrl` |
| `public/index.html` + `app.js` + `style.css` | panel PC: historia, „Czytaj tutaj” (claim speaker), Spacja = push-to-talk, STT przeglądarki jako fallback, ustawienia, 📎 |
| `public/quest.html` + `quest.js` + `quest.css` | Quest: ekran parowania (klawiatura numeryczna), start (jeden gest odblokowuje mikrofon i audio), duży przycisk „przytrzymaj i mów”, zdjęcia (kamera/galeria → podgląd → potwierdzenie → zasobnik), karty „Claude pokazuje” → `window.open` |
| `start.bat`, `start-quest.bat`, `install-hook.bat`, `uninstall-hook.bat` | uruchamianie na Windows |
| `scripts/find-node.bat` + `get-node.ps1` | systemowy Node 18+ albo pobranie przenośnego Node LTS do `runtime\` |
| `scripts/open-firewall.bat` | (UAC) reguła netsh dla TCP 8766, `remoteip=localsubnet` |

## Ważne przepływy

**Plan sesji (`planRun`, `contextMode`):**
- `fork-latest` (domyślny): jest `lastHook`, a wątek głosowy jest starszy od niego → `--resume lastHook --fork-session`. W przeciwnym razie `--resume voiceSession`.
- `same-session`: `--resume lastHook` bez forka.
- `new`: własny wątek w `projectDir`.

`cwd` = `cwd` z hooka. Sesje są przypisane do katalogu projektu, więc `--resume` musi startować w tym samym katalogu.

**Urządzenie czytające (`speakerId`):** SSE z `cid` i `claim`. Quest łączy się z `claim=force` i przejmuje czytanie, panel PC z `auto` (czyta tylko, gdy nikt inny nie czyta). Po rozłączeniu czytającego jest 8 s karencji, potem czytanie przejmuje inne połączone urządzenie.

**Parowanie:** 6-cyfrowy kod (`crypto.randomInt`), widoczny w konsoli i w nagłówku panelu PC. Po 5 błędach powstaje nowy kod, każdy błąd ma opóźnienie 600 ms. Sukces zwraca główny token. Parowanie działa tylko w trybie `--quest`.

**Strona dla Questa:** `GET /` z User-Agentem `OculusBrowser|Quest` serwuje `quest.html`.

**`show` z `localhost`:** host jest zamieniany na pierwszy adres IP z sieci lokalnej (preferowane 192.168.*), a narzędzie dodaje notatkę, że serwer docelowy musi nasłuchiwać na 0.0.0.0.

## Konfiguracja (`config.json`)

`port 8765`, `token`, `geminiApiKey`, `geminiTextModels ["gemini-2.5-flash","gemini-flash-latest"]`,
`geminiTtsModels ["gemini-2.5-flash-preview-tts","gemini-3.1-flash-tts-preview"]`, `voiceName "Kore"`, `ttsStyle`,
`sttEngine/ttsEngine gemini|browser`, `speakMode auto`, `maxSpokenSentences 4`, `claudeCommand ""`, `claudeModel ""`,
`permissionMode acceptEdits`, `contextMode fork-latest`, `projectDir`, `forwardHookMessages true`, `phone {enabled, httpsPort 8766}`.
