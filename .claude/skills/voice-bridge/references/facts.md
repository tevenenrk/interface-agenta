# Sprawdzone fakty i to, czego nie sprawdzono

## ✅ Sprawdzone w praktyce (Linux, Claude Code 2.1.337, grudzień 2026)

**Claude Code CLI**
- `claude -p --output-format stream-json --verbose`: zdarzenia JSON, jedno w linii. Najpierw `system/init` z `session_id`, potem `assistant` (`message.content[]`: `text`/`tool_use`), na końcu `{"type":"result","result":"...","session_id":...,"is_error":...}`. Po drodze są też inne typy (`stream_event`, `rate_limit_event`, `active_goal`…), więc ignoruj nieznane.
- Prompt przez stdin, gdy nie ma argumentu: `echo "tekst" | claude -p`.
- `--resume <id> --fork-session`: nowy session_id, a pełny kontekst zostaje (test: fork pamiętał „cześć” z poprzedniej sesji).
- `--input-format stream-json` (wymaga `--output-format stream-json`): stdin = linia `{"type":"user","message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":"..."}},{"type":"text","text":"..."}]}}`. Claude widzi obraz.
- `--append-system-prompt-file <plik>`, `--mcp-config <plik.json>` i `--allowedTools mcp__voicebridge__show` działają. Narzędzia MCP są „deferred”: Claude najpierw robi `ToolSearch select:mcp__voicebridge__show`, potem wywołanie. To normalne.
- `claude mcp add --scope user NAZWA -- komenda argumenty` zapisuje do `~/.claude.json` (`mcpServers`); `claude mcp remove --scope user NAZWA` usuwa.
- Haiku nie zawsze dodaje blok `<voice>` przy bardzo krótkich odpowiedziach. Wtedy działa fallback (`plainSpeech` albo streszczenie Gemini).
- Przebiegi potomne: usuń z env `CLAUDECODE` i `CLAUDE_CODE_ENTRYPOINT`, żeby uniknąć blokady „sesja w sesji”.

**Hook Stop**
- Wejście na stdin: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `stop_hook_active` oraz (od v2.1.47) `last_assistant_message`. To ostatnie pole jest słabo udokumentowane, ale istnieje.
- Zgłoszony wyścig: hook może się odpalić, zanim ostatnia wiadomość trafi do pliku transkryptu. Dlatego najpierw `last_assistant_message`, potem transkrypt z ponawianiem (4 × 400 ms).
- Format transkryptu `.jsonl`: wpisy `type: user|assistant|attachment|...`, `isSidechain`, `message.content`. Asystent bywa rozbity na kilka linii.

**Inne**
- Certyfikat z `lib/cert.js` parsuje OpenSSL i `crypto.X509Certificate`, a podpis się weryfikuje. Node `https` go przyjmuje.
- Chromium z certyfikatem zaakceptowanym mimo ostrzeżenia ma `isSecureContext === true`, a mikrofon i kamera działają (test Playwright z `ignoreHTTPSErrors`).
- Pełne E2E (atrapa Gemini, prawdziwy claude): parowanie, nagranie, transkrypcja, Claude odpowiada, TTS pobrane na urządzeniu czytającym; zdjęcie z kamery z potwierdzeniem; `show` URL i plik; `window.open` karty działa po kliknięciu.

## ⚠️ NIESPRAWDZONE: priorytet przy pierwszym kontakcie z użytkownikiem

1. **Prawdziwy Windows:** `start.bat`, `find-node.bat` i `get-node.ps1` (pobieranie Node), `install-hook.bat` (czy hook odpala się z VS Code: komenda `"C:/…/node.exe" "C:/…/voice-bridge-hook.js"`, ukośniki `/` celowo), `claude mcp add` przez `claude.cmd`/`claude.exe`, `taskkill`, `open-firewall.bat` (UAC).
2. **Prawdziwy klucz Gemini:** nazwy modeli (`gemini-2.5-flash`, `gemini-2.5-flash-preview-tts`, `gemini-3.1-flash-tts-preview`), jakość polskiej transkrypcji, czy TTS czyta na głos instrukcję stylu (`ttsStyle`; jeśli tak, wyczyścić), opóźnienia.
3. **Prawdziwy Meta Quest:** czy przeglądarka przyjmie samopodpisany certyfikat i da mikrofon; czy `getUserMedia({video})` daje kamerę passthrough (zależy od wersji Horizon OS; fallback to zrzut ekranu i „Z galerii”); czy PDF otwiera się w oknie, czy się pobiera; jak działają wyskakujące okna i przesuwanie okien; autoodtwarzanie audio po pierwszym geście.
4. Hook przy Remote Control z claude.ai: powinien działać, bo proces claude działa lokalnie na PC, ale tego nie sprawdzono.

## Źródła użyte w rozmowie

- https://firebase.google.com/docs/ai-logic/generate-speech?hl=en (modele TTS Gemini, PCM 24 kHz)
- https://code.claude.com/docs/en/hooks
- https://claudeissues.com/issue/26710-docs-hooks-docs-missing-last-assistant-message-in-stop-and-subagentstop-input-sc
- https://claudeissues.com/issue/74340-stop-hook-fires-before-the-final-assistant-message-is-flushed-to-the-transcript
