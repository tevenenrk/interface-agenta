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

6. Uruchom **`install-hook.bat`**. Do `%USERPROFILE%\.claude\settings.json` zostanie dodany hook `Stop`, a do Claude Code narzędzie `show` (wyświetlanie na Queście)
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

**Rozmowa:** przytrzymaj duży przycisk **🎤 Przytrzymaj i mów** (spustem albo szczypnięciem), mów, puść.
Gemini rozpozna mowę, Claude na PC wykona polecenie, a odpowiedź przeczyta Gemini.

**Kto czyta na głos:** zawsze tylko jedno urządzenie. Quest po połączeniu przejmuje czytanie, a panel PC przestaje czytać.
Przełączysz to przyciskiem *🔊 Czyta Quest* na Queście albo *Czytaj tutaj* na PC.

**Odpowiedzi z VS Code:** jeśli masz zainstalowany hook, to gdy pracujesz w VS Code, a Quest jest połączony,
odpowiedzi Claude'a z VS Code też są czytane w goglach. Polecenia głosowe z Questa kontynuują kontekst tej sesji.

Bez Wi-Fi możesz podłączyć Questa kablem USB w trybie deweloperskim i uruchomić
`adb reverse tcp:8765 tcp:8765`. Wtedy na Queście działa zwykły `http://localhost:8765` bez certyfikatu i bez parowania
(token w adresie: `http://localhost:8765/quest.html?t=TOKEN`).

## Zdjęcia dla Claude'a

Claude widzi zdjęcie bezpośrednio, tak jak obraz wklejony do czatu, i może się do niego odnieść. Kopia zostaje na PC w `data\uploads\`
(pliki starsze niż 7 dni są usuwane), więc Claude może np. skopiować zdjęcie do projektu.

- **Quest:** kliknij **📷 Zrób zdjęcie** (kamera gogli) albo **🖼 Z galerii** (np. zrzut ekranu Questa: przycisk Meta + spust).
  Zobaczysz podgląd i pytanie **„Wysłać to do Claude'a?”**: nic nie zostanie wysłane bez Twojego potwierdzenia.
  Potem przytrzymaj **mów** i powiedz, co Claude ma z tym zrobić, np. *„co jest nie tak na tym schemacie?”*.
  Zdjęcie dołączy się do tego polecenia. Możesz też kliknąć **Wyślij bez opisu**.
- **PC:** 📎 obok pola tekstu, albo wklej (**Ctrl+V**), albo przeciągnij plik na okno panelu.

Dostęp przeglądarki do kamery Questa zależy od wersji systemu Horizon OS. Jeśli „Zrób zdjęcie” zgłosi, że kamera jest niedostępna,
zrób zrzut ekranu i użyj „Z galerii”.

## Claude pokazuje Ci rzeczy na Queście

Claude ma narzędzie **`show`**: może wyświetlić **stronę internetową, PDF, obraz albo wideo**, zarówno z internetu, jak i plik z Twojego PC.
Powiedz np. *„pokaż mi dokumentację tej biblioteki”*, *„pokaż mi ten PDF ze specyfikacją”* albo *„pokaż wykres, który wygenerowałeś”*.

Na Queście pojawia się karta **„Claude pokazuje”** z przyciskiem **Otwórz w oknie**. Materiał otwiera się w osobnym oknie
przeglądarki Questa, które możesz chwycić, przesunąć, przybliżyć i ustawić obok innych okien jak ekran. Okno nie otwiera się samo,
bo przeglądarka blokuje okna otwierane bez kliknięcia. Przy pierwszym razie zezwól na wyskakujące okna dla tej strony.

- Narzędzie działa w poleceniach głosowych. Po `install-hook.bat` działa też w sesjach w VS Code: instalator dodaje je
  komendą `claude mcp add`, a za pierwszym razem VS Code zapyta o zgodę na jego użycie.
- Pliki z PC są udostępniane pod losowym, niezgadywalnym adresem i tylko te, które Claude pokazał.
- Adres `http://localhost:3000` (np. aplikacja, którą Claude właśnie uruchomił) jest automatycznie zamieniany na IP komputera.
  Serwer tej aplikacji musi wtedy nasłuchiwać na `0.0.0.0`, nie tylko na localhost.

## API (dla własnej aplikacji, np. WebXR)

Każde żądanie wymaga nagłówka `x-token: TOKEN` (albo `?t=TOKEN`). CORS jest włączony.

| Metoda | Ścieżka | Opis |
|---|---|---|
| `POST` | `/api/voice?attach=ID,ID` | Body: WAV (mono, 16 kHz zalecane). Gemini robi transkrypcję i wysyła ją do Claude'a razem z załączonymi zdjęciami. Zwraca `{text, sent}`. |
| `POST` | `/api/attach` | Body: zdjęcie (JPG/PNG/WEBP). Zwraca `{id, url}`; `id` dołączasz do polecenia. |
| `POST` | `/api/prompt` | `{"text": "...", "source": "voice", "attachments": ["ID"]}`: polecenie dla Claude'a. |
| `POST` | `/api/stt` | Body: WAV. Zwraca `{text}` (tylko transkrypcja). |
| `GET` | `/api/events` | Strumień SSE ze zdarzeniami `message`, `speak` (`{id, speak}`, czyli tekst do przeczytania), `show` (`{title, url, kind}`), `status`, `busy`, `session`, `speaker`. Dodaj `&cid=ID_URZĄDZENIA&claim=force`, żeby to urządzenie czytało odpowiedzi. |
| `POST` | `/api/tts` | `{"text": "..."}`: zwraca `audio/wav` z głosem Gemini. |
| `POST` | `/api/show` | `{"url": "..."}` albo `{"path": "C:/plik.pdf", "title": "..."}`: pokaż coś na urządzeniach. |
| `POST` | `/api/stop` | Przerywa pracę Claude'a. |
| `GET` | `/api/state` | Stan, historia i ustawienia. |
| `POST` | `/api/pair` | `{"code":"123456"}`: zwraca `{token}` (bez tokenu; tylko w trybie Quest). |
| `POST` | `/api/speaker` | `{"cid":"…","on":true}`: to urządzenie czyta odpowiedzi. |

Gotową bibliotekę kliencką masz w **`public/vb-client.js`**: mikrofon → WAV, czytanie głosem Gemini, zdjęcia i zdarzenia.
`public/quest.js` to działający przykład jej użycia.

```html
<script src="vb-client.js"></script>
<script>
  const rec = new VB.Recorder(), speaker = new VB.Speaker();
  VB.connect({ claim: 'force', on: { speak: (d) => speaker.speak(d.speak), show: (it) => console.log(it) } });
  async function down() { await rec.start(); }
  async function up() { const wav = await rec.stop(); if (wav) await VB.post('/api/voice', null, wav); }
  // zdjęcie: const { id } = await VB.attach(await VB.prepareImage(plik)); -> /api/voice?attach=id
</script>
```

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
- **„Otwórz w oknie” nic nie robi**: zezwól stronie na wyskakujące okna (ikona w pasku adresu przeglądarki Questa).
- **PDF się pobiera zamiast wyświetlić**: otwórz go z listy pobranych plików przeglądarki Questa albo poproś Claude'a, żeby pokazał go jako obraz.
- **Na Queście nie działa mikrofon**: adres musi zaczynać się od `https://`, a w przeglądarce Questa trzeba zezwolić na mikrofon (ikona kłódki → Uprawnienia).
- **Bezpieczeństwo**: API chroni token. Domyślnie serwer słucha tylko na `localhost`. Tryb Quest otwiera port 8766 w sieci lokalnej, a urządzenie dostaje token dopiero po wpisaniu kodu parowania; po 5 błędnych próbach kod się zmienia. Klucz Gemini jest zapisany w `config.json` na Twoim dysku.
