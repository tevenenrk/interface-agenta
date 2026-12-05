'use strict';
// Panel Voice Bridge: mikrofon -> Gemini STT -> Claude Code; odpowiedź -> Gemini TTS.
const $ = (s) => document.querySelector(s);

// ---------- token ----------
const qs = new URLSearchParams(location.search);
if (qs.get('t')) {
  localStorage.setItem('vb_token', qs.get('t'));
  history.replaceState(null, '', location.pathname);
}
const TOKEN = localStorage.getItem('vb_token') || '';

async function post(path, body, raw) {
  const r = await fetch(path, {
    method: 'POST',
    headers: raw ? { 'x-token': TOKEN, 'content-type': raw.type || 'application/octet-stream' } : { 'x-token': TOKEN, 'content-type': 'application/json' },
    body: raw || JSON.stringify(body || {}),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `HTTP ${r.status}`);
  }
  return r;
}

// ---------- ustawienia lokalne (per urządzenie) ----------
const local = {
  get autoRead() { return localStorage.getItem('vb_autoRead') !== '0'; },
  set autoRead(v) { localStorage.setItem('vb_autoRead', v ? '1' : '0'); },
  get autoSend() { return localStorage.getItem('vb_autoSend') !== '0'; },
  set autoSend(v) { localStorage.setItem('vb_autoSend', v ? '1' : '0'); },
};
$('#autoRead').checked = local.autoRead;
$('#autoSend').checked = local.autoSend;
$('#autoRead').onchange = (e) => { local.autoRead = e.target.checked; };
$('#autoSend').onchange = (e) => { local.autoSend = e.target.checked; };

let S = { settings: {} };
const msgs = new Map();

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
function esc(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function mdLite(text) {
  const parts = text.split(/```[^\n]*\n?/);
  return parts.map((p, i) => (i % 2
    ? `<pre><code>${esc(p.replace(/\n$/, ''))}</code></pre>`
    : esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>'))).join('');
}
const WHO = {
  'user:voice': 'Ty 🎤', 'user:text': 'Ty ⌨', 'user:vscode': 'Ty (VS Code)',
  'assistant:claude': 'Claude', 'assistant:vscode': 'Claude (VS Code)', 'error:undefined': 'Błąd',
};

function renderMsg(m) {
  $('#empty') && $('#empty').remove();
  const el = document.createElement('div');
  el.className = `msg ${m.role}`;
  const time = new Date(m.ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  el.innerHTML = `<div class="meta"><b>${WHO[`${m.role}:${m.source}`] || m.role}</b><span>${time}</span></div><div class="body"></div>`;
  el.querySelector('.body').innerHTML = mdLite(m.text || '');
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
      if (a === 'speak') speak(m.speak || plain(m.text));
      if (a === 'full') speak(plain(m.text));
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

function plain(t) {
  return (t || '').replace(/```[\s\S]*?```/g, ' (fragment kodu pominięty). ').replace(/[`*#>_]/g, '').replace(/\s+/g, ' ').trim();
}

function renderCtx() {
  const { voiceSession: v, lastHook: h, settings } = S;
  const mode = settings.contextMode;
  let t;
  if (mode === 'new') t = v ? `Wątek głosowy ${v.sessionId.slice(0, 8)}` : 'Nowa sesja w katalogu projektu';
  else if (h) t = `Kontekst: sesja VS Code ${h.sessionId.slice(0, 8)} · ${(h.cwd || '').split(/[\\/]/).pop()}` + (v && mode === 'fork-latest' && v.since > h.ts ? ` → wątek ${v.sessionId.slice(0, 8)}` : '');
  else if (v) t = `Wątek głosowy ${v.sessionId.slice(0, 8)}`;
  else t = 'Brak sesji z VS Code — powstanie nowa sesja';
  $('#ctx').innerHTML = `${esc(t)} <button id="btnNewThread" title="Następne polecenie zacznie nowy wątek">Nowy wątek</button>`;
  $('#btnNewThread').onclick = () => post('/api/session', { action: 'new-thread' }).catch((e) => setStatus(e.message, 'error'));
}

function setBusy(b, prompt) {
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

// ---------- SSE ----------
let es;
function connect() {
  es = new EventSource(`/api/events?t=${encodeURIComponent(TOKEN)}`);
  let initial = true;
  es.addEventListener('state', (e) => {
    S = JSON.parse(e.data);
    if (initial) {
      $('#log').querySelectorAll('.msg').forEach((n) => n.remove());
      msgs.clear();
      S.history.forEach(renderMsg);
      initial = false;
    }
    renderCtx();
    setBusy(!!S.busy);
    fillSettings();
    if (!S.settings.hasGeminiKey) setStatus('Brak klucza Gemini — wpisz go w Ustawieniach (⚙). Do tego czasu działa głos przeglądarki.', 'warn');
  });
  es.addEventListener('message', (e) => renderMsg(JSON.parse(e.data)));
  es.addEventListener('speak', (e) => {
    const d = JSON.parse(e.data);
    fillSpeak(d.id, d.speak, d.how);
    if (local.autoRead && d.speak && !rec.active) speak(d.speak);
  });
  es.addEventListener('status', (e) => { const d = JSON.parse(e.data); setStatus(d.text, d.kind); });
  es.addEventListener('busy', (e) => { const d = JSON.parse(e.data); S.busy = d.busy ? { startedAt: Date.now(), prompt: d.prompt } : null; setBusy(d.busy); });
  es.addEventListener('session', (e) => { Object.assign(S, JSON.parse(e.data)); renderCtx(); });
  es.onopen = () => $('#conn').classList.add('on');
  es.onerror = () => {
    $('#conn').classList.remove('on');
    if (!TOKEN) setStatus('Brak tokenu — otwórz adres pokazany w oknie serwera (z ?t=…).', 'error');
  };
}
connect();

// ---------- wysyłanie ----------
async function sendPrompt(text, source) {
  text = (text || '').trim();
  if (!text) return;
  try {
    await post('/api/prompt', { text, source });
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
$('#btnStop').onclick = () => post('/api/stop').catch((e) => setStatus(e.message, 'error'));

// ---------- czytanie (TTS) ----------
const player = { audio: new Audio(), gen: 0, resolve: null };
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
document.addEventListener('pointerdown', () => {
  if (player.unlocked) return;
  player.unlocked = true;
  player.audio.src = SILENT;
  player.audio.play().catch(() => {});
}, { once: false });

function chunkText(text) {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…:;])\s+/);
  const out = [];
  let cur = '';
  for (const s of sentences) {
    const limit = out.length === 0 ? 220 : 450; // pierwszy kawałek krótki = szybszy start
    if (cur && (cur + ' ' + s).length > limit) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

function stopSpeaking() {
  player.gen++;
  player.audio.pause();
  if (player.resolve) { player.resolve(); player.resolve = null; }
  if (window.speechSynthesis) speechSynthesis.cancel();
}
$('#btnHush').onclick = stopSpeaking;

async function fetchTts(text) {
  const r = await post('/api/tts', { text });
  return r.blob();
}

function playBlob(blob, gen) {
  return new Promise((resolve) => {
    if (gen !== player.gen) return resolve();
    const url = URL.createObjectURL(blob);
    const done = () => { URL.revokeObjectURL(url); player.resolve = null; resolve(); };
    player.resolve = done;
    player.audio.onended = done;
    player.audio.onerror = done;
    player.audio.src = url;
    player.audio.play().catch(() => {
      setStatus('Przeglądarka zablokowała dźwięk — kliknij w stronę i naciśnij ▶ Czytaj.', 'warn');
      done();
    });
  });
}

async function speak(text) {
  text = (text || '').trim();
  if (!text) return;
  stopSpeaking();
  const gen = player.gen;
  const chunks = chunkText(text);
  if (S.settings.ttsEngine === 'browser' || !S.settings.hasGeminiKey) return browserSpeak(chunks, gen);
  let next = fetchTts(chunks[0]);
  for (let i = 0; i < chunks.length; i++) {
    let blob;
    try {
      blob = await next;
    } catch (e) {
      if (gen !== player.gen) return;
      setStatus(`Gemini TTS: ${e.message} — czytam głosem przeglądarki`, 'warn');
      return browserSpeak(chunks.slice(i), gen);
    }
    if (gen !== player.gen) return;
    if (i + 1 < chunks.length) { next = fetchTts(chunks[i + 1]); next.catch(() => {}); }
    await playBlob(blob, gen);
    if (gen !== player.gen) return;
  }
}

function browserSpeak(chunks, gen) {
  if (!window.speechSynthesis) return setStatus('Ta przeglądarka nie ma syntezy mowy.', 'error');
  const voices = speechSynthesis.getVoices();
  const voice = voices.find((v) => /^pl/i.test(v.lang));
  for (const c of chunks) {
    const u = new SpeechSynthesisUtterance(c);
    u.lang = 'pl-PL';
    if (voice) u.voice = voice;
    if (gen === player.gen) speechSynthesis.speak(u);
  }
}

$('#btnSel').onclick = () => {
  const t = String(window.getSelection() || '').trim();
  if (!t) return setStatus('Najpierw zaznacz fragment tekstu odpowiedzi.', 'warn');
  speak(plain(t));
};
// Przycisk nie może zabierać zaznaczenia
$('#btnSel').addEventListener('mousedown', (e) => e.preventDefault());

// ---------- nagrywanie (STT) ----------
const rec = { active: false, starting: false };
const mic = $('#btnMic');

async function startRec() {
  if (rec.active || rec.starting) return;
  stopSpeaking();
  rec.starting = true;
  try {
    if (S.settings.sttEngine === 'browser' || !S.settings.hasGeminiKey) startBrowserStt();
    else await startWavRec();
    rec.active = true;
    mic.classList.add('rec');
    setStatus('Słucham… (puść Spację / kliknij mikrofon, aby zakończyć)');
    if (rec.stopAfterStart) { rec.stopAfterStart = false; setTimeout(stopRec, 0); }
  } catch (e) {
    setStatus(`Mikrofon: ${e.message}${location.protocol === 'http:' && location.hostname !== 'localhost' ? ' — na innym urządzeniu potrzebny jest adres https://' : ''}`, 'error');
  } finally {
    rec.starting = false;
  }
}

async function stopRec() {
  if (rec.starting) { rec.stopAfterStart = true; return; }
  if (!rec.active) return;
  rec.active = false;
  mic.classList.remove('rec');
  mic.style.boxShadow = '';
  if (rec.browser) return rec.browser.stop();
  const wav = finishWavRec();
  if (!wav) return setStatus('Za krótkie nagranie.', 'warn');
  mic.classList.add('wait');
  setStatus('Gemini rozpoznaje mowę…');
  try {
    const r = await post('/api/stt', null, wav);
    const { text } = await r.json();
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
  if (local.autoSend) sendPrompt(text, 'voice');
  else { $('#input').value = ($('#input').value + ' ' + text).trim(); autoGrow(); $('#input').focus(); setStatus('Sprawdź tekst i wyślij (Enter).'); }
}

async function startWavRec() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(stream);
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const buffers = [];
  node.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0);
    buffers.push(new Float32Array(d));
    let sum = 0;
    for (let i = 0; i < d.length; i += 16) sum += d[i] * d[i];
    const lvl = Math.min(1, Math.sqrt(sum / (d.length / 16)) * 6);
    mic.style.boxShadow = `0 0 0 ${Math.round(lvl * 14)}px rgba(255,107,107,.35)`;
  };
  src.connect(node);
  node.connect(ctx.destination);
  Object.assign(rec, { stream, ctx, node, src, buffers, browser: null });
}

function finishWavRec() {
  const { stream, ctx, node, src, buffers } = rec;
  try { src.disconnect(); node.disconnect(); } catch {}
  stream.getTracks().forEach((t) => t.stop());
  const rate = ctx.sampleRate;
  ctx.close();
  const len = buffers.reduce((a, b) => a + b.length, 0);
  if (len < rate * 0.4) return null;
  const all = new Float32Array(len);
  let o = 0;
  for (const b of buffers) { all.set(b, o); o += b.length; }
  // downsampling do 16 kHz (mniejszy plik, w zupełności wystarcza dla mowy)
  const target = 16000;
  const ratio = rate / target;
  const outLen = Math.floor(len / ratio);
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio), end = Math.min(len, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = start; j < end; j++) s += all[j];
    const v = Math.max(-1, Math.min(1, s / Math.max(1, end - start)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength);
  const dv = new DataView(buf);
  const w = (off, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.byteLength, true); w(8, 'WAVE'); w(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, target, true);
  dv.setUint32(28, target * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data');
  dv.setUint32(40, pcm.byteLength, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: 'audio/wav' });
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
  if (e.key === 'Escape') stopSpeaking();
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !typing()) { e.preventDefault(); setTimeout(stopRec, 250); }
});

// ---------- ustawienia ----------
const form = $('#settingsForm');
function fillSettings() {
  const s = S.settings;
  for (const el of form.elements) {
    if (!el.name || !(el.name in s)) continue;
    if (el.type === 'checkbox') el.checked = !!s[el.name];
    else el.value = s[el.name] ?? '';
  }
  $('#keyHint').textContent = s.hasGeminiKey ? `(ustawiony ${s.geminiKeyHint})` : '(brak)';
  $('#claudeCmd').textContent = s.claudeCommand || '?';
  const urls = S.phoneUrls || [];
  $('#phoneBox').hidden = !urls.length;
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
    const r = await post('/api/settings', body);
    S = { ...S, ...(await r.json()) };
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
    if (key) { const r = await post('/api/settings', { geminiApiKey: key }); S = { ...S, ...(await r.json()) }; form.elements.geminiApiKey.value = ''; fillSettings(); }
    const r = await post('/api/test-gemini');
    const j = await r.json();
    $('#testResult').textContent = `✅ Działa (${j.model})`;
  } catch (e) {
    $('#testResult').textContent = `❌ ${e.message}`;
  }
};
