# Voice Bridge — Claude Code × Gemini (głos)

Claude Code to **mózg** (wiedza, kontekst projektu, narzędzia), a Gemini służy jako **głos i uszy**:
lepiej rozpoznaje polską mowę i ładniej czyta.

```
 [Mikrofon: PC / telefon / Meta Quest]
        │  nagranie WAV
        ▼
   Voice Bridge (PC) ──► Gemini: mowa → tekst
        │  tekst polecenia
        ▼
   Claude Code (claude -p --resume …)  ◄── kontekst Twojej sesji z VS Code
        │  odpowiedź
        ▼
   Voice Bridge ──► fragment do przeczytania (<voice> od Claude'a albo streszczenie Gemini)
        │
        ▼
   Gemini TTS ──► głośnik urządzenia, które ma włączone „Czytaj tutaj”

 VS Code / Remote Control ──(hook „Stop”)──► Voice Bridge ──► czyta odpowiedzi na głos
```

## Pierwszy test na jednym PC z Windows (ok. 5 minut)

**Wymagania:** zainstalowany i zalogowany Claude Code (`claude` działa w terminalu) oraz
klucz Gemini API (darmowy: <https://aistudio.google.com/apikey>).
Node.js nie jest wymagany: jeśli go nie masz, `start.bat` sam pobierze przenośną wersję do folderu `runtime\`.

1. Rozpakuj ZIP, np. do `C:\voice-bridge` (najlepiej ścieżka bez polskich znaków).
2. Uruchom **`start.bat`**. Otworzy się okno serwera i przeglądarka z panelem
   (`http://localhost:8765/?t=…`, token jest w adresie).
3. W panelu kliknij **⚙ → Klucz Gemini API**, wklej klucz, **Test połączenia**, **Zapisz**.
4. W Ustawieniach wpisz **Katalog projektu**, czyli folder, w którym Claude ma pracować, gdy nie ma jeszcze sesji z VS Code.
5. Przytrzymaj **Spację** (albo kliknij 🎤) i powiedz np. *„Co jest w tym projekcie? Streść krótko.”*
   Gemini rozpozna mowę, Claude odpowie, a Gemini przeczyta odpowiedź.

### Odpowiedzi z VS Code czytane na głos (hook)

6. Uruchom **`install-hook.bat`**. Do `%USERPROFILE%\.claude\settings.json` zostanie dodany hook `Stop`
   (przedtem powstaje kopia zapasowa `settings.json.bak-voicebridge`).
7. W VS Code zrób `Ctrl+Shift+P → Developer: Reload Window`.
8. Od teraz po każdej odpowiedzi Claude Code (w VS Code, w terminalu albo przez Remote Control)
   odpowiedź trafi do panelu i zostanie przeczytana.
   Polecenia głosowe kontynuują **kontekst tej sesji**.

Usunięcie hooka: `uninstall-hook.bat`. Hook nic nie psuje, gdy mostek jest wyłączony, bo po prostu nic nie wysyła.

## Jak działa kontekst (Ustawienia → Kontekst poleceń głosowych)

| Tryb | Co robi |
|---|---|
| **Odgałęzienie ostatniej sesji z VS Code** (domyślny) | Pierwsze polecenie głosowe robi `--fork-session` z ostatniej sesji, która przyszła hookiem. Claude zna całą rozmowę z VS Code, ale ta rozmowa nie jest modyfikowana. Kolejne polecenia idą do tego samego wątku głosowego. Gdy w VS Code pojawi się nowa odpowiedź, następne polecenie zrobi świeże odgałęzienie. |
| **Dokładnie ta sama sesja** | Polecenia dopisują się do sesji z VS Code. Panel VS Code pokaże je dopiero po ponownym otwarciu sesji. Nie pisz jednocześnie w obu miejscach. |
| **Osobna sesja głosowa** | Własna sesja w „Katalogu projektu”. |

Przycisk **Nowy wątek** sprawia, że następne polecenie zaczyna od nowa.

## Co jest czytane na głos

- Do poleceń głosowych mostek dokleja instrukcję z `voice-prompt.txt`, żeby Claude kończył odpowiedź blokiem
  `<voice>…</voice>` (1–4 zdania do przeczytania). Blok jest ukrywany w treści na ekranie.
- Jeśli bloku nie ma, a odpowiedź jest długa lub zawiera kod, **Gemini robi z niej krótką wypowiedź**.
  Krótkie odpowiedzi są czytane wprost, bez kodu i markdownu.
- **▶ Całość** czyta całą odpowiedź. Żeby przeczytać tylko fragment, **zaznacz go i kliknij 🔊 Zaznaczenie**.
- Jeśli chcesz, żeby także odpowiedzi w VS Code miały blok `<voice>`, dopisz treść `voice-prompt.txt` do `CLAUDE.md` projektu.

## Telefon / Meta Quest (krok 2)

Przeglądarka daje dostęp do mikrofonu tylko przez **HTTPS** (albo na `localhost`), dlatego:

1. Uruchom `scripts\make-cert.bat`. Utworzy certyfikat i włączy tryb `phone` w `config.json`.
2. Zrestartuj `start.bat`. W oknie pojawi się adres `https://192.168.x.x:8766/?t=TOKEN`
   (jest też w Ustawieniach panelu). Windows zapyta o zaporę: zezwól na **sieć prywatną**.
3. Otwórz ten adres na telefonie lub w przeglądarce Questa (ta sama sieć Wi-Fi). Przy ostrzeżeniu o certyfikacie
   wybierz *Zaawansowane → Przejdź dalej*.
4. Na urządzeniu, które ma mówić, zaznacz **Czytaj tutaj**, a na PC je odznacz.

Poza domem możesz użyć np. Tailscale albo Cloudflare Tunnel zamiast własnego certyfikatu.

## API dla własnej aplikacji (np. WebXR na Meta Quest)

Każde żądanie wymaga nagłówka `x-token: TOKEN` (albo `?t=TOKEN`). CORS jest włączony.

| Metoda | Ścieżka | Opis |
|---|---|---|
| `POST` | `/api/voice` | Body: WAV (mono, 16 kHz zalecane). Gemini robi transkrypcję i wysyła ją do Claude'a. Zwraca `{text, sent}`. |
| `POST` | `/api/stt` | Body: WAV. Zwraca `{text}` (tylko transkrypcja). |
| `POST` | `/api/prompt` | `{"text": "...", "source": "voice"}`: polecenie dla Claude'a. |
| `GET` | `/api/events` | Strumień SSE ze zdarzeniami `message`, `speak` (`{id, speak}`, czyli tekst do przeczytania), `status`, `busy`, `session`. |
| `POST` | `/api/tts` | `{"text": "..."}`: zwraca `audio/wav` z głosem Gemini. |
| `POST` | `/api/stop` | Przerywa pracę Claude'a. |
| `GET` | `/api/state` | Stan, historia i ustawienia. |

Minimalna pętla w aplikacji XR:
1. Nagrywasz mowę i wysyłasz ją na `/api/voice`.
2. Nasłuchujesz zdarzenia `speak` w `/api/events`.
3. Tekst ze zdarzenia wysyłasz na `/api/tts` i odtwarzasz otrzymany WAV.

Jeśli zawartość panelu wystarcza, możesz go też po prostu otworzyć w przeglądarce Questa.

## Konfiguracja (`config.json`, tworzony przy pierwszym starcie)

- `geminiTextModels` / `geminiTtsModels`: listy modeli. Używany jest pierwszy działający; nazwy modeli Google zmieniają się, więc tu je podmieniasz.
- `voiceName`: głos Gemini (np. Kore, Puck, Charon, Aoede).
- `ttsStyle`: instrukcja „jak mówić” dla TTS. Możesz ją wyczyścić, jeśli lektor zacznie ją czytać na głos.
- `permissionMode`: uprawnienia Claude'a przy poleceniach głosowych. Domyślnie `acceptEdits`: może edytować pliki projektu, ale komendy powłoki wymagające zgody są blokowane. `default` pozwala tylko czytać, `bypassPermissions` pozwala na wszystko (ostrożnie!).
- `claudeCommand`: ścieżka do `claude.exe` / `claude.cmd`, jeśli autowykrywanie nie zadziała.
- `claudeModel`: np. `sonnet` lub `opus`. Puste oznacza model domyślny.

## Problemy

- **„Nie mogę uruchomić Claude Code”**: w `cmd` sprawdź `where claude` i wpisz pełną ścieżkę w `claudeCommand`.
- **Brak odpowiedzi z VS Code w panelu**: sprawdź, czy `install-hook.bat` się wykonał i czy przeładowałeś okno VS Code. Hook działa tylko dla Claude Code uruchomionego na tym PC (VS Code, terminal, Remote Control z claude.ai), a nie dla sesji w chmurze.
- **Dźwięk nie gra**: kliknij raz w stronę, bo przeglądarki blokują autoodtwarzanie.
- **Gemini HTTP 404 / model not found**: zaktualizuj nazwy modeli w `config.json`.
- **Bezpieczeństwo**: token w adresie chroni API. Domyślnie serwer słucha tylko na `localhost`; tryb telefonu otwiera port 8766 w sieci lokalnej. Klucz Gemini jest zapisany w `config.json` na Twoim dysku.
