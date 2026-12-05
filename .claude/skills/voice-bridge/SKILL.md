---
name: voice-bridge
description: Wiedza o projekcie Voice Bridge (repo interface-agenta). To głosowy interfejs do Claude Code, w którym Gemini robi rozpoznawanie mowy i czyta odpowiedzi, a Claude Code na PC z Windows jest "mózgiem"; klientem są przeglądarka na PC i Meta Quest. Używaj zawsze, gdy praca dotyczy folderu voice-bridge/, mostka Claude↔Gemini, hooka Stop, narzędzia MCP "show", aplikacji na Meta Quest (quest.html), zdjęć wysyłanych do agenta, wyświetlania stron/PDF/obrazów w goglach, parowania, certyfikatu HTTPS albo testów E2E tego projektu. Zawiera cele użytkownika, stan prac, architekturę, sprawdzone fakty o CLI Claude Code i API Gemini, decyzje (z powodami), listę niezweryfikowanych rzeczy i plan dalszych kroków.
---

# Voice Bridge: Claude Code × Gemini × Meta Quest

## Kim jest użytkownik i czego chce

- Pisze **po polsku**, więc odpowiadaj po polsku. Pracuje na **Windows** z Claude Code w **VS Code** albo przez **Remote Control** ze strony claude.ai. Ma **Meta Questa**.
- **Idea:** wiedza i kontekst mają pochodzić z agenta Claude Code, a **„sposób mówienia” z Gemini**. Gemini jest tylko interfejsem głosowo-tekstowym, bo lepiej rozpoznaje polską mowę i ładniej czyta.
- **Cele w kolejności, w jakiej padały w rozmowie:**
  1. Odpowiedź agenta, albo fragment, który nadaje się do przeczytania, trafia na inne urządzenie i czyta ją Gemini. W drugą stronę: mowa z telefonu lub gogli → tekst → agent.
  2. Pierwszy test na **jednym PC z Windows**, z paczką zip do pobrania. ✅
  3. **Docelowo Meta Quest:** mowa → PC → Claude Code; odpowiedź → Gemini → czytanie w goglach. ✅
  4. **Zdjęcia do agenta**, a użytkownik **potwierdza** przed wysłaniem. ✅
  5. **Agent wyświetla na Queście strony WWW, PDF-y i zdjęcia w okienkach**, które użytkownik może **przesuwać i obracać jak ekrany**. ✅ w wersji podstawowej (osobne okna przeglądarki Questa), szczegóły niżej.
- Użytkownik **powiedział, że immersyjny tryb MR (panel WebXR) nie jest mu potrzebny**, więc został usunięty w commicie `690dcc2`. Kod jest w historii, w commicie `b213767` (`public/quest.js`, moduł XR w czystym WebGL2). Nie przywracaj go bez prośby.

## Stan (branch `claude/claude-gemini-agent-interface-ix1rgx`)

| Commit | Co |
|---|---|
| `037a521` | Mostek (Node.js bez zależności), panel PC, hook Stop, Gemini STT/TTS/streszczenia, skrypty .bat |
| `b213767` | Klient Quest: parowanie kodem, HTTPS z własnym certyfikatem, jedno urządzenie czyta, `vb-client.js`, tryb MR (później usunięty) |
| `690dcc2` | Zdjęcia z potwierdzeniem (Quest i PC), narzędzie MCP `show`, rejestr plików `/f/<id>`, usunięty tryb MR |

Szczegóły: `references/architecture.md`. Sprawdzone fakty techniczne: `references/facts.md`. Co dalej: `references/roadmap.md`. Testy: `references/testing.md`.

## Najważniejsze zasady i pułapki (czytaj przed zmianami)

1. **Tekst użytkownika idzie do `claude` tylko przez stdin**, nigdy jako argument. Na Windows `claude.cmd` wymaga `shell:true`, a cmd.exe ze spacjami i znakami specjalnymi w tekście to wstrzyknięcie poleceń. Argumenty muszą być stałe albo być ścieżkami lub UUID (`quoteCmdArg` w `lib/claude.js`).
2. **Pętla hooka:** przebiegi uruchamiane przez mostek mają `VOICE_BRIDGE_CHILD=1`, a hook kończy się wtedy od razu. Bez tego każda odpowiedź głosowa wracałaby drugi raz jako odpowiedź z „VS Code”.
3. **Hook nigdy nie może blokować Claude'a:** zawsze `exit 0`, krótki timeout, mostek może być wyłączony.
4. **Fork sesji:** domyślnie `--resume <id VS Code> --fork-session`, czyli kontekst z VS Code bez dopisywania do tej sesji. Gdy przyjdzie nowsza odpowiedź z VS Code, następne polecenie głosowe robi świeży fork.
5. **Zdjęcia:** z załącznikami mostek używa `--input-format stream-json` i blok `image` (base64). Sprawdzone: Claude widzi obraz.
6. **MCP `show`:** dla poleceń głosowych serwer podaje `--mcp-config data/mcp.json --allowedTools mcp__voicebridge__show`. Jeśli użytkownik ma `voicebridge` w `~/.claude.json` (po `install-hook.bat`), `--mcp-config` jest pomijane, żeby nie było duplikatu.
7. **Pliki z PC** są serwowane tylko z rejestru, pod losowym 128-bitowym adresem `/f/<id>/<nazwa>`. HTML i SVG dostają `CSP: sandbox`, bo inaczej strona z dysku na tym samym originie mogłaby odczytać token z localStorage.
8. **Mikrofon i kamera w przeglądarce działają tylko na https albo localhost**, stąd tryb `--quest` z własnym certyfikatem. **Nie wracaj do PFX z PowerShella:** Windows eksportuje PFX szyfrem RC2, którego OpenSSL 3 w Node 17+ nie czyta. Certyfikat ECDSA jest generowany w czystym JS (`lib/cert.js`).
9. **Przeglądarka blokuje `window.open` bez gestu**, więc materiały od `show` otwierają się po kliknięciu „Otwórz w oknie”. Automatycznie się nie da.
10. **Nazwy modeli Gemini się zmieniają.** W konfiguracji są listy z fallbackiem: przy 404 mostek próbuje następnego modelu i zapamiętuje działający. Nie wpisuj na sztywno jednej nazwy.
11. **Pliki `.bat` i `.ps1` mają CRLF** (`.gitattributes`) i są w samym ASCII, bez polskich znaków, bo cmd ma problemy z kodowaniem. Polskie komunikaty wypisuje dopiero Node po `chcp 65001`.
12. `config.json`, `certs/`, `data/` i `runtime/` są w `.gitignore`, bo zawierają token, klucz Gemini i zdjęcia. Nie commituj ich.
13. Nie wpisuj identyfikatorów modelu Claude do commitów ani kodu.

## Szybki start dla agenta

```bash
cd voice-bridge
node server.js            # panel: http://localhost:8765/?t=TOKEN (token w config.json)
node server.js --quest    # + HTTPS :8766 dla Questa, kod parowania w konsoli
bash ../.claude/skills/voice-bridge/scripts/run-e2e.sh   # pełny test E2E (atrapa Gemini + prawdziwy claude)
../build-zip.sh           # paczka voice-bridge-windows.zip dla użytkownika
```

Po każdej istotnej zmianie przebuduj zip (`./build-zip.sh` w katalogu głównym repo) i wyślij go użytkownikowi. Tak testuje on na Windows.
