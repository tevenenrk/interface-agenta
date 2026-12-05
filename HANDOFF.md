# Przekazanie projektu: prompt dla następnego agenta

Skopiuj poniższy tekst do nowej sesji Claude Code (w tym repozytorium, na branchu `claude/claude-gemini-agent-interface-ix1rgx`).

---

Przejmujesz projekt **Voice Bridge** z repozytorium `interface-agenta` (branch `claude/claude-gemini-agent-interface-ix1rgx`). Rozmawiaj ze mną **po polsku**.

**Zanim cokolwiek zrobisz**, przeczytaj skill `.claude/skills/voice-bridge/SKILL.md` i jego pliki `references/`
(`architecture.md`, `facts.md`, `roadmap.md`, `testing.md`). Jest tam cała wiedza z poprzedniej rozmowy: moje cele,
architektura, sprawdzone fakty o Claude Code CLI i Gemini API, decyzje z uzasadnieniem, pułapki oraz lista rzeczy niesprawdzonych.

**O co chodzi:** głosowy interfejs do Claude Code. Wiedza i kontekst pochodzą z agenta Claude Code na moim PC z Windows
(używam VS Code i Remote Control z claude.ai), a **Gemini jest tylko interfejsem głosowym**: rozpoznaje polską mowę i czyta odpowiedzi.
Klientem są przeglądarka na PC i **Meta Quest**. Na Queście mówię, Claude na PC wykonuje polecenie, a Gemini czyta mi odpowiedź w goglach.
Mogę wysłać agentowi zdjęcie (z potwierdzeniem), a agent może mi pokazać na Queście stronę, PDF albo obraz w osobnym oknie.

**Zrobione (3 commity):** mostek w Node.js bez zależności (`voice-bridge/`), panel PC, hook Stop (odpowiedzi z VS Code czytane na głos),
fork sesji z VS Code dla poleceń głosowych, klient Quest (parowanie kodem, HTTPS z własnym certyfikatem, jedno urządzenie czyta),
zdjęcia jako obraz w wiadomości do Claude'a, narzędzie MCP `show` (strony, PDF, obrazy, wideo), skrypty .bat i paczka zip.
Tryb immersyjny MR został usunięty na moją prośbę. Nie przywracaj go bez pytania.

**Stan testów:** pełny E2E przechodzi w chmurze (`bash .claude/skills/voice-bridge/scripts/run-e2e.sh`: atrapa Gemini i prawdziwy claude).
**Niesprawdzone:** prawdziwy Windows, prawdziwy klucz Gemini (nazwy modeli!), prawdziwy Meta Quest (certyfikat, mikrofon, kamera, PDF, okna).

**Twoje zadanie teraz:**
1. Krótko potwierdź, że rozumiesz projekt (2–3 zdania) i uruchom test E2E, żeby sprawdzić, że środowisko działa.
2. Potem pomagaj mi w testach na Windows i Questcie: naprawiaj to, co zgłoszę. Po każdej poprawce: `./build-zip.sh`,
   wyślij mi `voice-bridge-windows.zip`, zrób commit i push na ten sam branch.
3. Kolejne funkcje bierz z `references/roadmap.md`, ale **zapytaj mnie przed** większymi zmianami
   (szczególnie czymkolwiek w WebXR i rozbudową „okienek jak ekrany”).

[Tu dopisz, co wyszło w Twoich testach albo co chcesz zrobić jako następne.]
