'use strict';
// Voice Bridge na Meta Quest: rozmowa głosowa z Claude Code na PC,
// zdjęcia dla agenta (z potwierdzeniem) i materiały, które agent pokazuje (otwierane w osobnych oknach).
const $ = (s) => document.querySelector(s);

// ---------- stan ----------
const M = {
  user: null, reply: null, shown: [], pending: [], // pending = zdjęcia czekające na następne polecenie
  status: '', statusKind: 'info', busySince: null, recording: false, transcribing: false, connected: false,
};
let S = { settings: {} };
const isSpeaker = () => S.speakerId === VB.cid;

let statusTimer;
function setStatus(text, kind = 'info') {
  M.status = text;
  M.statusKind = kind;
  clearTimeout(statusTimer);
  if (kind === 'info' || kind === 'tool') statusTimer = setTimeout(() => { if (M.status === text) { M.status = ''; render(); } }, 12000);
  render();
}

// ---------- audio ----------
const speaker = new VB.Speaker({
  useGemini: () => S.settings.ttsEngine !== 'browser' && S.settings.hasGeminiKey,
  onStatus: setStatus,
});
const recorder = new VB.Recorder();
const lastSpeakText = () => (M.reply ? (M.reply.speak || VB.plain(M.reply.text)) : '');

async function talkStart() {
  if (M.recording || M.transcribing) return;
  speaker.stop();
  try {
    await recorder.start();
    M.recording = true;
    setStatus(M.pending.length ? 'Słucham… (zdjęcie zostanie dołączone)' : 'Słucham…');
  } catch (e) {
    setStatus(`Mikrofon: ${e.message}`, 'error');
  }
}

async function talkStop() {
  if (!M.recording) return;
  M.recording = false;
  render();
  const wav = await recorder.stop();
  if (!wav) return setStatus('Za krótko — przytrzymaj dłużej, gdy mówisz.', 'warn');
  if (!S.settings.hasGeminiKey) return setStatus('Brak klucza Gemini — ustaw go w panelu na PC (⚙).', 'error');
  M.transcribing = true;
  setStatus('Gemini rozpoznaje mowę…');
  try {
    const attach = M.pending.map((p) => p.id).join(',');
    const r = await VB.post(`/api/voice${attach ? `?attach=${attach}` : ''}`, null, wav);
    const j = await r.json();
    if (!j.text) setStatus('Nie usłyszałem mowy — spróbuj jeszcze raz.', 'warn');
    else { M.pending = []; setStatus('Wysłano do Claude’a.'); }
  } catch (e) {
    const heard = e.data && e.data.text ? ` („${e.data.text}”)` : '';
    setStatus(`${e.message}${heard}`, 'error');
  } finally {
    M.transcribing = false;
    render();
  }
}

async function sendPhotosOnly() {
  try {
    await VB.post('/api/prompt', { text: '', source: 'voice', attachments: M.pending.map((p) => p.id) });
    M.pending = [];
    render();
  } catch (e) { setStatus(e.message, 'error'); }
}

// ---------- widok ----------
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function mdLite(text) {
  return text.split(/```[^\n]*\n?/).map((p, i) => (i % 2 ? `<pre>${esc(p.replace(/\n$/, ''))}</pre>` : esc(p).replace(/`([^`\n]+)`/g, '$1'))).join('');
}
const KIND = { image: '🖼 obraz', pdf: '📄 PDF', video: '🎬 wideo', web: '🌐 strona', file: '📁 plik' };

function render() {
  $('#conn').classList.toggle('on', M.connected);
  $('#qUser').textContent = M.user ? M.user.text : '—';
  $('#qUserImgs').innerHTML = ((M.user && M.user.images) || []).map((u) => `<img src="${esc(u)}" alt="">`).join('');
  if (M.reply) {
    $('#qSpeak').textContent = M.reply.speak != null ? (M.reply.speak || '—') : 'Przygotowuję odpowiedź do przeczytania…';
    $('#qFullBox').hidden = false;
    if ($('#qFull').dataset.id !== String(M.reply.id)) {
      $('#qFull').innerHTML = mdLite(M.reply.text || '');
      $('#qFull').dataset.id = M.reply.id;
    }
  }
  const st = $('#qStatus');
  st.className = `status ${M.statusKind}`;
  st.textContent = M.busySince && !M.status ? `Claude pracuje… ${Math.round((Date.now() - M.busySince) / 1000)} s` : M.status;
  const talk = $('#btnTalk');
  talk.classList.toggle('rec', M.recording);
  talk.classList.toggle('wait', M.transcribing);
  $('#talkLabel').textContent = M.recording ? 'Mów… (puść, gdy skończysz)' : M.transcribing ? 'Rozpoznaję…' : 'Przytrzymaj i mów';
  $('#btnStop').disabled = !M.busySince;
  const rd = $('#btnRead');
  rd.classList.toggle('on', isSpeaker());
  rd.textContent = isSpeaker() ? '🔊 Czyta Quest' : '🔈 Czyta inne urządzenie';
  const v = S.voiceSession, h = S.lastHook;
  $('#ctx').textContent = h ? `sesja VS Code ${h.sessionId.slice(0, 8)} · ${(h.cwd || '').split(/[\\/]/).pop()}` : v ? `wątek ${v.sessionId.slice(0, 8)}` : '';
  // zdjęcia czekające na polecenie
  $('#tray').hidden = !M.pending.length;
  $('#trayCount').textContent = M.pending.length === 1 ? '1 zdjęcie gotowe' : `${M.pending.length} zdjęcia gotowe`;
  $('#trayThumbs').innerHTML = M.pending.map((p, i) => `<span class="th"><img src="${esc(p.url)}" alt=""><button data-i="${i}" title="Usuń">×</button></span>`).join('');
  renderShown();
}
setInterval(() => { if (M.busySince) render(); }, 1000);

function renderShown() {
  $('#shownBox').hidden = !M.shown.length;
  const box = $('#shown');
  if (box.dataset.n === String(M.shown.length)) return;
  box.dataset.n = M.shown.length;
  box.innerHTML = '';
  [...M.shown].reverse().slice(0, 12).forEach((it, i) => {
    const el = document.createElement('div');
    el.className = `show${i === 0 && it.fresh ? ' new' : ''}`;
    el.innerHTML = `<div class="t">${esc(it.title || it.url)}</div><div class="k">${KIND[it.kind] || ''}${it.note ? ' · ' + esc(it.note) : ''}</div>` +
      (it.kind === 'image' ? `<img src="${esc(it.url)}" alt="">` : '') +
      '<button class="primary">Otwórz w oknie</button>';
    el.querySelector('button').onclick = () => openWindow(it);
    if (it.kind === 'image') el.querySelector('img').onclick = () => openWindow(it);
    box.appendChild(el);
  });
}

// Osobne okno przeglądarki – w Quest możesz je chwycić, przesunąć i powiększyć jak ekran.
function openWindow(it) {
  it.fresh = false;
  const w = window.open(VB.absUrl(it.url), '_blank');
  if (!w) setStatus('Przeglądarka zablokowała okno — zezwól na wyskakujące okna dla tej strony.', 'warn');
  $('#shown').dataset.n = '';
  renderShown();
}

// ---------- przyciski ----------
const talkBtn = $('#btnTalk');
talkBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); talkBtn.setPointerCapture(e.pointerId); talkStart(); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) talkBtn.addEventListener(ev, () => talkStop());
talkBtn.addEventListener('contextmenu', (e) => e.preventDefault());
$('#btnRepeat').onclick = () => speaker.speak(lastSpeakText());
$('#btnHush').onclick = () => speaker.stop();
$('#btnStop').onclick = () => VB.post('/api/stop').catch((e) => setStatus(e.message, 'error'));
$('#btnRead').onclick = () => VB.claimSpeaker(!isSpeaker()).catch((e) => setStatus(e.message, 'error'));
$('#btnSendPhotos').onclick = sendPhotosOnly;
$('#trayThumbs').onclick = (e) => {
  const i = e.target.dataset && e.target.dataset.i;
  if (i != null) { M.pending.splice(Number(i), 1); render(); }
};

// ---------- zdjęcia: aparat / galeria -> podgląd -> potwierdzenie -> wysłanie ----------
const dlg = $('#photoDlg');
const video = $('#camVideo');
let camStream = null;
let candidates = []; // Blob[] czekające na potwierdzenie

function photoUi(mode, msg = '') {
  video.hidden = mode !== 'camera';
  $('#btnShoot').hidden = mode !== 'camera';
  $('#btnRetake').hidden = mode !== 'confirm' || !camStream;
  $('#btnConfirm').hidden = mode !== 'confirm';
  $('#photoMsg').textContent = msg;
  $('#photoTitle').textContent = mode === 'confirm' ? 'Wysłać to do Claude’a?' : 'Zdjęcie dla Claude’a';
  if (mode !== 'confirm') $('#photoPreview').innerHTML = '';
}

function closePhoto() {
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null;
  video.srcObject = null;
  candidates = [];
  if (dlg.open) dlg.close();
}

function showCandidates(blobs) {
  candidates = blobs;
  const pv = $('#photoPreview');
  pv.className = `preview${blobs.length > 1 ? ' multi' : ''}`;
  pv.innerHTML = '';
  for (const b of blobs) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(b);
    pv.appendChild(img);
  }
  video.hidden = true;
  photoUi('confirm', 'Po wysłaniu powiedz, co Claude ma z tym zrobić — zdjęcie dołączy się do polecenia.');
}

$('#btnCamera').onclick = async () => {
  photoUi('camera', 'Uruchamiam kamerę…');
  dlg.showModal();
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    video.srcObject = camStream;
    photoUi('camera', '');
  } catch (e) {
    photoUi('none', `Kamera niedostępna (${e.name || e.message}). Na Queście zrób zrzut ekranu (przycisk Meta + spust) i użyj „Z galerii”.`);
  }
};
$('#btnShoot').onclick = async () => {
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  showCandidates([await VB.prepareImage(c)]);
};
$('#btnRetake').onclick = () => { $('#photoPreview').innerHTML = ''; photoUi('camera', ''); };
$('#btnCancel').onclick = closePhoto;
dlg.addEventListener('cancel', closePhoto);
$('#btnGallery').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = async (e) => {
  const list = [...e.target.files].filter((f) => f.type.startsWith('image/')).slice(0, 6);
  e.target.value = '';
  if (!list.length) return;
  photoUi('none', 'Przygotowuję…');
  dlg.showModal();
  try {
    showCandidates(await Promise.all(list.map((f) => VB.prepareImage(f))));
  } catch (err) {
    photoUi('none', `Nie mogę odczytać zdjęcia: ${err.message}`);
  }
};
$('#btnConfirm').onclick = async () => {
  $('#btnConfirm').disabled = true;
  try {
    for (const b of candidates) M.pending.push(await VB.attach(b));
    closePhoto();
    setStatus('Zdjęcie gotowe — przytrzymaj „mów” i powiedz, co z nim zrobić.');
  } catch (e) {
    $('#photoMsg').textContent = `Nie udało się wysłać: ${e.message}`;
  } finally {
    $('#btnConfirm').disabled = false;
  }
};

// ---------- połączenie ----------
function connect() {
  VB.connect({
    claim: 'force', // Quest, który masz na głowie, przejmuje czytanie
    on: {
      state(s) {
        S = s;
        const hist = s.history || [];
        M.user = [...hist].reverse().find((m) => m.role === 'user') || null;
        M.reply = [...hist].reverse().find((m) => m.role === 'assistant') || null;
        M.shown = hist.filter((m) => m.role === 'show');
        M.busySince = s.busy ? s.busy.startedAt : null;
        if (!s.settings.hasGeminiKey) setStatus('Brak klucza Gemini — ustaw go w panelu na PC (⚙).', 'warn');
        render();
      },
      message(m) {
        if (m.role === 'user') M.user = m;
        else if (m.role === 'assistant') M.reply = m;
        else if (m.role === 'error') setStatus(m.text, 'error');
        render();
      },
      show(item) {
        M.shown.push({ ...item, fresh: true });
        setStatus(`📺 Claude pokazuje: ${item.title} — dotknij „Otwórz w oknie”.`);
      },
      speak(d) {
        if (M.reply && M.reply.id === d.id) { M.reply.speak = d.speak; render(); }
        if (isSpeaker() && d.speak && !M.recording) speaker.speak(d.speak);
      },
      status(d) { setStatus(d.text, d.kind); },
      busy(d) { M.busySince = d.busy ? Date.now() : null; render(); },
      session(d) { Object.assign(S, d); render(); },
      speaker(d) { S.speakerId = d.speakerId; render(); },
      open() { M.connected = true; render(); },
      error() { M.connected = false; render(); },
    },
  });
}

// ---------- ekrany: parowanie -> start -> rozmowa ----------
function show(id) {
  for (const s of ['#pairScreen', '#startScreen', '#main']) $(s).hidden = s !== id;
}

let pairDigits = '';
$('#keypad').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const k = b.dataset.k;
  if (k === 'del') pairDigits = pairDigits.slice(0, -1);
  else if (k === 'ok') {
    try {
      await VB.pair(pairDigits);
      show('#startScreen');
    } catch (err) {
      $('#pairError').textContent = err.message;
      pairDigits = '';
    }
  } else if (pairDigits.length < 6) pairDigits += b.textContent;
  $('#pairDisplay').textContent = pairDigits.padEnd(6, '_');
});

$('#btnStart').onclick = async () => {
  speaker.unlock();
  try {
    await recorder.open();
  } catch (e) {
    $('#startError').textContent = `Mikrofon: ${e.message}. Możesz dalej słuchać odpowiedzi.`;
    await new Promise((r) => setTimeout(r, 1800));
  }
  show('#main');
  connect();
};

(async function init() {
  let ok = false;
  if (VB.token) {
    const r = await fetch('/api/state', { headers: { 'x-token': VB.token } }).catch(() => null);
    ok = !!(r && r.ok);
  }
  show(ok ? '#startScreen' : '#pairScreen');
})();
