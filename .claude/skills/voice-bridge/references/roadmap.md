# Plan: co dalej

## Teraz (czeka na użytkownika)
1. Użytkownik testuje `voice-bridge-windows.zip` na Windows (start.bat → klucz Gemini → mowa; install-hook.bat → odpowiedzi z VS Code czytane na głos).
2. Następnie Quest: `start-quest.bat` → adres https + kod parowania → rozmowa, zdjęcie, „pokaż mi…”.
3. Naprawiać to, co zgłosi. Lista rzeczy niesprawdzonych jest w `facts.md`. Po każdej poprawce: przebuduj zip, wyślij go, commit i push.

## Cel 5: „okienka jak ekrany” (pokazywanie stron, PDF-ów i zdjęć na Queście)
- **Jest:** karta „Claude pokazuje” i przycisk „Otwórz w oknie”, czyli osobne okno przeglądarki Questa. Przesuwanie i powiększanie zapewnia sam Horizon OS.
- **Ograniczenia:** brak automatycznego otwierania (blokada popupów), obrót okien zależy od systemu.
- **Możliwe rozszerzenia, jeśli użytkownik będzie chciał więcej:**
  - **WebXR multi-panel:** obrazy i PDF jako tekstury, a PDF renderowany przez pdf.js, który trzeba dołączyć do paczki. Chwytanie, przesuwanie i obracanie promieniem kontrolera lub dłonią. Punktem wyjścia może być moduł XR z commita `b213767`. **Stron WWW nie da się wyrenderować w WebXR** (cross-origin), więc dla stron zostają natywne okna przeglądarki.
  - **Proxy dla `localhost` z PC** (podgląd aplikacji, którą Claude uruchamia), zamiast obecnej zamiany na IP sieci lokalnej.
  - Narzędzie do zamykania i podmiany treści okna oraz lista „otwartych ekranów”.
- Użytkownik wspominał o „aplikacji XR (webowej)” jako celu ostatecznym, ale potem odrzucił tryb MR. Zapytaj go, zanim zbudujesz cokolwiek immersyjnego.

## Pozostałe pomysły (niezamówione)
- Gemini Live API albo strumieniowe TTS dla mniejszych opóźnień.
- Zgody na uprawnienia Claude'a głosem (teraz w trybie `-p` narzędzia bez zgody są odrzucane; domyślnie `acceptEdits`).
- Trwała historia (teraz jest w pamięci, a restart ją kasuje). Wybór sesji z listy w UI.
- QR kod z adresem dla Questa. Wtedy trzeba by dopisać generator QR, bo projekt jest bez zależności.
