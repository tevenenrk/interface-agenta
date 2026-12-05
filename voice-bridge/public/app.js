'use strict';
// Panel Voice Bridge (PC): mikrofon -> Gemini STT -> Claude Code; odpowiedź -> Gemini TTS.
// Wspólna logika (nagrywanie, czytanie, API) jest w vb-client.js.
const $ = (s) => document.querySelector(s);

let S = { settings: {} };
const msgs = new Map();
const isSpeaker = () => S.speakerId === VB.cid;

// ---------- auto-wysyłanie (ustawienie per urządzenie) ----------
const autoSend = () => localStorage.getItem('vb_autoSend') !== '0';
$('#autoSend').checked = autoSend();
$('#autoSend').onchange = (e) => localStorage.setItem('vb_autoSend', e.target.checked ? '1' : '0');
$('#autoRead').onchange = (e) => VB.claimSpeaker(e.target.checked).catch((err) => setStatus(err.message, 'error'));

// ---------- status ----------
let statusTimer;
function setStatus(text, kind = 'info') {
  const el = $('#status');
  el.textContent = text;
  el.className = kind;
  clearTimeout(statusTimer);
  if (kind === 'info' || kind === 'tool') statusTimer = setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 15000);
}

// ---------- renderowanie ----------
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function mdLite(text) {
  const parts = text.split(/```[^\n]*\n?/);
  return parts.map((p, i) => (i % 2
    ? `<pre><code>${esc(p.replace(/\n$/, ''))}</code></pre>`
    : esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>'))).join('');
}
const WHO = {
  'user:voice': 'Ty 🎤', 'user:text': 'Ty ⌨', 'user:vscode': 'Ty (VS Code)',
  'assistant:claude': 'Claude', 'assistant:vscode': 'Claude (VS Code)', 'show:undefined': '📺 Claude pokazuje',
};
const KIND = { image: 'obraz', pdf: 'PDF', video: 'wideo', web: 'strona', file: 'plik' };

function renderMsg(m) {
  $('#empty') && $('#empty').remove();
  const el = document.createElement('div');
  el.className = `msg ${m.role}`;
  const time = new Date(m.ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  el.innerHTML = `<div class="meta"><b>${WHO[`${m.role}:${m.source}`] || (m.role === 'error' ? 'Błąd' : m.role)}</b><span>${time}</span></div><div class="body"></div>`;
  el.querySelector('.body').innerHTML = mdLite(m.text || '');
  if (m.images && m.images.length) {
    el.insertAdjacentHTML('beforeend', `<div class="thumbs">${m.images.map((u) => `<a href="${esc(u)}" target="_blank"><img src="${esc(u)}" alt=""></a>`).join('')}</div>`);
  }
  if (m.role === 'show') {
    el.querySelector('.body').innerHTML = `<a href="${esc(VB.absUrl(m.url))}" target="_blank">${esc(m.title || m.url)}</a> <span class="muted">(${KIND[m.kind] || m.kind})${m.note ? ' · ' + esc(m.note) : ''}</span>` +
      (m.kind === 'image' ? `<a href="${esc(m.url)}" target="_blank"><img src="${esc(m.url)}" alt=""></a>` : '');
  }
  if (m.role === 'assistant') {
    if ((m.text || '').length > 700) {
      el.classList.add('collapsed');
      el.querySelector('.body').onclick = () => el.classList.toggle('collapsed');
    }
    const sp = document.createElement('div');
    sp.className = 'speak pending';
    sp.textContent = 'Przygotowuję wersję do przeczytania…';
    el.appendChild(sp);
    const act = document.createElement('div');
    act.className = 'actions';
    act.innerHTML = '<button data-a="speak">▶ Czytaj</button><button data-a="full">▶ Całość</button>';
    act.onclick = (e) => {
      const a = e.target.dataset.a;
      if (a === 'speak') speaker.speak(m.speak || VB.plain(m.text));
      if (a === 'full') speaker.speak(VB.plain(m.text));
    };
    el.appendChild(act);
  }
  $('#log').appendChild(el);
  msgs.set(m.id, { m, el });
  if (m.speak != null) fillSpeak(m.id, m.speak, m.how);
  el.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

function fillSpeak(id, speakText, how) {
  const x = msgs.get(id);
  if (!x) return;
  x.m.speak = speakText;
  const sp = x.el.querySelector('.speak');
  if (!sp) return;
  sp.classList.remove('pending');
  const lbl = { tags: 'Do przeczytania (od Claude’a)', summary: 'Do przeczytania (Gemini)', plain: 'Do przeczytania' }[how] || 'Do przeczytania';
  sp.innerHTML = `<div class="lbl">🔊 ${lbl}</div>${esc(speakText || '—')}`;
}

function renderCtx() {
  const { voiceSession: v, lastHook: h, settings } = S;
  const mode = settings.contextMode;
  let t;
  if (mode === 'new') t = v ? `Wątek głosowy ${v.sessionId.slice(0, 8)}` : 'Nowa sesja w katalogu projektu';
  else if (h) t = `Kontekst: sesja VS Code ${h.sessionId.slice(0, 8)} · ${(h.cwd || '').split(/[\\/]/).pop()}` + (v && mode === 'fork-latest' && v.since > h.ts ? ` → wątek ${v.sessionId.slice(0, 8)}` : '');
  else if (v) t = `Wątek głosowy ${v.sessionId.slice(0, 8)}`;
  else t = 'Brak sesji z VS Code — powstanie nowa sesja';
  const quest = S.pairCode ? ` <span class="pairchip" title="Kod parowania dla Meta Quest / telefonu (adresy w ⚙)">🥽 kod: <b>${esc(S.pairCode)}</b></span>` : '';
  $('#ctx').innerHTML = `${esc(t)} <button id="btnNewThread" title="Następne polecenie zacznie nowy wątek">Nowy wątek</button>${quest}`;
  $('#btnNewThread').onclick = () => VB.post('/api/session', { action: 'new-thread' }).catch((e) => setStatus(e.message, 'error'));
}

function renderSpeaker() {
  $('#autoRead').checked = isSpeaker();
  const other = S.speakerId && !isSpeaker();
  $('#autoRead').parentElement.title = other ? 'Odpowiedzi czyta teraz inne urządzenie (np. Quest) — zaznacz, żeby czytał ten komputer' : 'To urządzenie czyta odpowiedzi na głos';
}

function setBusy(b) {
  $('#busy').hidden = !b;
  $('#btnStop').disabled = !b;
  clearInterval(setBusy.timer);
  if (b) {
    const t0 = (S.busy && S.busy.startedAt) || Date.now();
    const tick = () => { $('#busyText').textContent = `Claude pracuje… ${Math.round((Date.now() - t0) / 1000)} s`; };
    tick();
    setBusy.timer = setInterval(tick, 1000);
  }
}

// ---------- połączenie z mostkiem ----------
VB.connect({
  claim: 'auto',
  on: {
    state(s, initial) {
      S = s;
      if (initial) {
        $('#log').querySelectorAll('.msg').forEach((n) => n.remove());
        msgs.clear();
        S.history.forEach(renderMsg);
      }
      renderCtx();
      renderSpeaker();
      setBusy(!!S.busy);
      fillSettings();
      if (!S.settings.hasGeminiKey) setStatus('Brak klucza Gemini — wpisz go w Ustawieniach (⚙). Do tego czasu działa głos przeglądarki.', 'warn');
    },
    message: renderMsg,
    speak(d) {
      fillSpeak(d.id, d.speak, d.how);
      if (isSpeaker() && d.speak && !rec.active) speaker.speak(d.speak);
    },
    status(d) { setStatus(d.text, d.kind); },
    busy(d) { S.busy = d.busy ? { startedAt: Date.now(), prompt: d.prompt } : null; setBusy(d.busy); },
    session(d) { Object.assign(S, d); renderCtx(); },
    speaker(d) { S.speakerId = d.speakerId; renderSpeaker(); },
    show(item) { setStatus(`📺 Claude pokazuje: ${item.title}`); },
    open() { $('#conn').classList.add('on'); },
    error() {
      $('#conn').classList.remove('on');
      if (!VB.token) setStatus('Brak tokenu — otwórz adres pokazany w oknie serwera (z ?t=…).', 'error');
    },
  },
});

// ---------- wysyłanie ----------
async function sendPrompt(text, source) {
  text = (text || '').trim();
  if (!text && !pending.length) return;
  try {
    await VB.post('/api/prompt', { text, source, attachments: pending.map((p) => p.id) });
    pending = [];
    renderTray();
    $('#input').value = '';
    autoGrow();
  } catch (e) {
    setStatus(e.message, 'error');
    $('#input').value = text;
  }
}
$('#btnSend').onclick = () => sendPrompt($('#input').value, 'text');
$('#input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendPrompt($('#input').value, 'text'); }
});
function autoGrow() { const t = $('#input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; }
$('#input').addEventListener('input', autoGrow);
$('#btnStop').onclick = () => VB.post('/api/stop').catch((e) => setStatus(e.message, 'error'));

// ---------- zdjęcia dla Claude'a: 📎, Ctrl+V, przeciągnij i upuść ----------
let pending = []; // [{ id, url }] – dołączane do następnego polecenia
function renderTray() {
  $('#tray').hidden = !pending.length;
  $('#trayThumbs').innerHTML = pending.map((p, i) => `<span class="th"><img src="${esc(p.url)}" alt=""><button data-i="${i}" title="Usuń">×</button></span>`).join('');
}
$('#trayThumbs').onclick = (e) => {
  if (e.target.dataset.i != null) { pending.splice(Number(e.target.dataset.i), 1); renderTray(); }
};
async function addImages(list) {
  const imgs = [...list].filter((f) => f && f.type && f.type.startsWith('image/')).slice(0, 6);
  if (!imgs.length) return;
  setStatus('Wysyłam zdjęcie na mostek…');
  try {
    for (const f of imgs) pending.push(await VB.attach(await VB.prepareImage(f)));
    renderTray();
    setStatus('Zdjęcie dołączone — napisz albo powiedz, co Claude ma z nim zrobić.');
  } catch (e) {
    setStatus(`Zdjęcie: ${e.message}`, 'error');
  }
}
$('#btnAttach').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = (e) => { addImages(e.target.files); e.target.value = ''; };
document.addEventListener('paste', (e) => {
  const items = [...(e.clipboardData ? e.clipboardData.files : [])];
  if (items.length) { e.preventDefault(); addImages(items); }
});
document.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragover'); });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragover'); });
document.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dragover'); addImages(e.dataTransfer.files); });

// ---------- czytanie ----------
const speaker = new VB.Speaker({
  useGemini: () => S.settings.ttsEngine !== 'browser' && S.settings.hasGeminiKey,
  onStatus: setStatus,
});
document.addEventListener('pointerdown', () => speaker.unlock());
$('#btnHush').onclick = () => speaker.stop();
$('#btnSel').onclick = () => {
  const t = String(window.getSelection() || '').trim();
  if (!t) return setStatus('Najpierw zaznacz fragment tekstu odpowiedzi.', 'warn');
  speaker.speak(VB.plain(t));
};
$('#btnSel').addEventListener('mousedown', (e) => e.preventDefault()); // nie zabieraj zaznaczenia

// ---------- nagrywanie ----------
const mic = $('#btnMic');
const recorder = new VB.Recorder({ onLevel: (l) => { mic.style.boxShadow = l ? `0 0 0 ${Math.round(l * 14)}px rgba(255,107,107,.35)` : ''; } });
const rec = { active: false, starting: false, browser: null };

async function startRec() {
  if (rec.active || rec.starting) return;
  speaker.stop();
  rec.starting = true;
  try {
    if (S.settings.sttEngine === 'browser' || !S.settings.hasGeminiKey) startBrowserStt();
    else await recorder.start();
    rec.active = true;
    mic.classList.add('rec');
    setStatus('Słucham… (puść Spację / kliknij mikrofon, aby zakończyć)');
  } catch (e) {
    setStatus(`Mikrofon: ${e.message}`, 'error');
  } finally {
    rec.starting = false;
  }
  if (rec.active && rec.stopAfterStart) { rec.stopAfterStart = false; stopRec(); }
}

async function stopRec() {
  if (rec.starting) { rec.stopAfterStart = true; return; }
  if (!rec.active) return;
  rec.active = false;
  mic.classList.remove('rec');
  if (rec.browser) return rec.browser.stop();
  const wav = await recorder.stop();
  recorder.close(); // zwolnij mikrofon między nagraniami
  if (!wav) return setStatus('Za krótkie nagranie.', 'warn');
  mic.classList.add('wait');
  setStatus('Gemini rozpoznaje mowę…');
  try {
    const { text } = await (await VB.post('/api/stt', null, wav)).json();
    handleTranscript(text);
  } catch (e) {
    setStatus(`Rozpoznawanie mowy: ${e.message}`, 'error');
  } finally {
    mic.classList.remove('wait');
  }
}

function handleTranscript(text) {
  text = (text || '').trim();
  if (!text) return setStatus('Nie usłyszałem mowy.', 'warn');
  if (autoSend()) sendPrompt(text, 'voice');
  else { $('#input').value = ($('#input').value + ' ' + text).trim(); autoGrow(); $('#input').focus(); setStatus('Sprawdź tekst i wyślij (Enter).'); }
}

function startBrowserStt() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) throw new Error('ta przeglądarka nie ma rozpoznawania mowy — ustaw klucz Gemini');
  const r = new SR();
  r.lang = 'pl-PL';
  r.continuous = true;
  r.interimResults = true;
  let finalText = '';
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' ';
      else interim += e.results[i][0].transcript;
    }
    setStatus(`🎤 ${finalText}${interim}`);
  };
  r.onerror = (e) => setStatus(`Rozpoznawanie mowy: ${e.error}`, 'error');
  r.onend = () => { rec.browser = null; if (rec.active) { rec.active = false; mic.classList.remove('rec'); } handleTranscript(finalText); };
  r.start();
  rec.browser = r;
}

mic.onclick = () => (rec.active ? stopRec() : startRec());
// Spacja = push-to-talk (gdy kursor nie jest w polu tekstowym)
const typing = () => /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement && document.activeElement.tagName) || $('#settings').open;
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat && !typing()) { e.preventDefault(); startRec(); }
  if (e.key === 'Escape') speaker.stop();
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !typing()) { e.preventDefault(); stopRec(); }
});

// ---------- ustawienia ----------
const form = $('#settingsForm');
function fillSettings() {
  const s = S.settings;
  for (const el of form.elements) {
    if (!el.name || !(el.name in s)) continue;
    if (el.type === 'checkbox') el.checked = !!s[el.name];
    else if (document.activeElement !== el) el.value = s[el.name] ?? '';
  }
  $('#keyHint').textContent = s.hasGeminiKey ? `(ustawiony ${s.geminiKeyHint})` : '(brak)';
  $('#claudeCmd').textContent = s.claudeCommand || '?';
  const urls = S.phoneUrls || [];
  $('#phoneBox').hidden = !urls.length;
  $('#pairCode').textContent = S.pairCode || '—';
  $('#phoneUrls').innerHTML = urls.map((u) => `<li><code>${esc(u)}</code></li>`).join('');
}
$('#btnSettings').onclick = () => { fillSettings(); $('#settings').showModal(); };
$('#btnSave').onclick = async (e) => {
  e.preventDefault();
  const body = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    body[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  }
  try {
    S = { ...S, ...(await (await VB.post('/api/settings', body)).json()) };
    form.elements.geminiApiKey.value = '';
    fillSettings();
    renderCtx();
    $('#settings').close();
    setStatus('Zapisano ustawienia.');
  } catch (err) {
    setStatus(err.message, 'error');
  }
};
$('#btnTestGemini').onclick = async () => {
  const key = form.elements.geminiApiKey.value.trim();
  $('#testResult').textContent = 'Sprawdzam…';
  try {
    if (key) {
      S = { ...S, ...(await (await VB.post('/api/settings', { geminiApiKey: key })).json()) };
      form.elements.geminiApiKey.value = '';
      fillSettings();
    }
    const j = await (await VB.post('/api/test-gemini')).json();
    $('#testResult').textContent = `✅ Działa (${j.model})`;
  } catch (e) {
    $('#testResult').textContent = `❌ ${e.message}`;
  }
};
