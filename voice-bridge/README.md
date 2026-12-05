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

## Meta Quest: rozmowa z agentem na PC

Quest łączy się z mostkiem na PC przez Wi-Fi. Mowa jest nagrywana na Queście, Gemini zamienia ją na tekst,
Claude Code na PC wykonuje polecenie, a odpowiedź czyta głos Gemini w goglach.

**Uruchomienie (PC):**
1. Uruchom **`start-quest.bat`** zamiast `start.bat`. Przy pierwszym starcie mostek sam tworzy certyfikat HTTPS
   (folder `certs\`). Przeglądarka daje dostęp do mikrofonu i WebXR tylko przez https.
2. Windows zapyta o zaporę: zaznacz **sieć prywatną** i kliknij *Zezwól*.
   Jeśli Quest nie może się połączyć, uruchom `scripts\open-firewall.bat`. Otworzy on port 8766 tylko dla sieci lokalnej.
3. W oknie serwera zobaczysz adres, np. `https://192.168.1.23:8766`, i **6-cyfrowy kod parowania**.
   Kod jest też w panelu na PC (🥽 w górnym pasku).

**Na Queście (raz):**
1. Otwórz **Przeglądarkę** i wpisz adres `https://192.168.1.23:8766` (Twój adres z okna serwera).
2. Pojawi się ostrzeżenie o certyfikacie. Kliknij *Zaawansowane → Przejdź do strony*: to Twój własny certyfikat z PC.
3. Wpisz kod parowania na klawiaturze na ekranie, potem **Dotknij, aby zacząć** i zezwól na mikrofon.
4. Dodaj stronę do zakładek. Następnym razem wystarczy ją otworzyć, bez parowania.

**Rozmowa:**
- **W oknie przeglądarki (2D):** przytrzymaj duży przycisk **🎤 Przytrzymaj i mów** (spustem albo szczypnięciem), mów, puść.
- **W trybie MR (passthrough):** kliknij **🥽 Tryb MR**. Przed Tobą pojawi się panel z odpowiedzią, a otoczenie zostaje widoczne.

| Akcja w trybie MR | Kontroler | Dłonie |
|---|---|---|
| Mów | przytrzymaj **spust** | przytrzymaj **szczypnięcie** |
| Powtórz ostatnią odpowiedź | **A / X** | przycisk *↻ Powtórz* w trybie 2D |
| Przerwij czytanie | **B / Y** | – |
| Przestaw panel przed siebie | **grip** | – |
| Przewijanie pełnej odpowiedzi | **gałka** góra/dół | – |
| Wyjście z MR | wciśnij **gałkę** | przycisk Meta |

**Kto czyta na głos:** zawsze tylko jedno urządzenie. Quest po połączeniu przejmuje czytanie, a panel PC przestaje czytać.
Przełączysz to przyciskiem *🔊 Czyta Quest* na Queście albo *Czytaj tutaj* na PC.

**Odpowiedzi z VS Code:** jeśli masz zainstalowany hook, to gdy pracujesz w VS Code, a Quest jest połączony,
odpowiedzi Claude'a z VS Code też są czytane w goglach. Polecenia głosowe z Questa kontynuują kontekst tej sesji.

Bez Wi-Fi możesz podłączyć Questa kablem USB w trybie deweloperskim i uruchomić
`adb reverse tcp:8765 tcp:8765`. Wtedy na Queście działa zwykły `http://localhost:8765` bez certyfikatu i bez parowania
(token w adresie: `http://localhost:8765/quest.html?t=TOKEN`).

## Własna aplikacja WebXR

Strona `public/quest.html` + `public/quest.js` to gotowy, działający przykład bez bibliotek: czysty WebGL2 i panel tekstowy.
Do własnej aplikacji (np. three.js / A-Frame / Babylon) dołącz **`public/vb-client.js`**:

```html
<script src="https://IP-PC:8766/vb-client.js"></script>
<script>
  VB.setToken('TOKEN');                                      // albo: await VB.pair('123456')
  const rec = new VB.Recorder();                             // mikrofon -> WAV 16 kHz
  const speaker = new VB.Speaker();                          // głos Gemini (fallback: przeglądarka)
  VB.connect({ claim: 'force', on: { speak: (d) => speaker.speak(d.speak) } });
  // przytrzymanie przycisku:
  async function down() { await rec.start(); }
  async function up() { const wav = await rec.stop(); if (wav) await VB.post('/api/voice', null, wav); }
</script>
```

Jeśli Twoja aplikacja jest hostowana pod innym adresem, wywołania idą bezpośrednio na `https://IP-PC:8766/api/...`.
CORS jest włączony. Przy innym originie `VB.post` wymaga pełnych adresów, więc najprościej serwować aplikację z folderu `public/` mostka.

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
- **Quest nie łączy się z PC**: oba urządzenia muszą być w tej samej sieci Wi-Fi (sieć dla gości często blokuje ruch między urządzeniami). Uruchom `scripts\open-firewall.bat` i sprawdź, czy adres IP z okna serwera to adres karty Wi-Fi lub Ethernet, a nie adaptera wirtualnego (WSL, VPN).
- **Na Queście nie działa mikrofon**: adres musi zaczynać się od `https://`, a w przeglądarce Questa trzeba zezwolić na mikrofon (ikona kłódki → Uprawnienia).
- **Bezpieczeństwo**: API chroni token. Domyślnie serwer słucha tylko na `localhost`. Tryb Quest otwiera port 8766 w sieci lokalnej, a urządzenie dostaje token dopiero po wpisaniu kodu parowania; po 5 błędnych próbach kod się zmienia. Klucz Gemini jest zapisany w `config.json` na Twoim dysku.
