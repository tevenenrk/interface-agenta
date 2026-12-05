'use strict';
// Voice Bridge na Meta Quest: rozmowa głosowa z Claude Code na PC.
// Tryb 2D (okno przeglądarki) i tryb immersyjny WebXR (panel w passthrough / VR).
// Mówienie: przytrzymaj przycisk (2D) albo spust kontrolera / szczypnięcie dłoni (XR).
const $ = (s) => document.querySelector(s);
const DEBUG = new URLSearchParams(location.search).get('debug') || '';

// ---------- stan wspólny dla 2D i XR ----------
const M = {
  user: null, reply: null, status: '', statusKind: 'info',
  busySince: null, recording: false, transcribing: false, speaking: false, level: 0, connected: false, scroll: 0,
};
let S = { settings: {} };
const isSpeaker = () => S.speakerId === VB.cid;

function changed(part = 'all') {
  render2D();
  XR.markDirty(part);
}

let statusTimer;
function setStatus(text, kind = 'info') {
  M.status = text;
  M.statusKind = kind;
  clearTimeout(statusTimer);
  if (kind === 'info' || kind === 'tool') statusTimer = setTimeout(() => { if (M.status === text) { M.status = ''; changed('head'); } }, 12000);
  changed('head');
}

// ---------- audio ----------
const speaker = new VB.Speaker({
  useGemini: () => S.settings.ttsEngine !== 'browser' && S.settings.hasGeminiKey,
  onStatus: setStatus,
  onChange: (v) => { M.speaking = v; changed('head'); },
});
const recorder = new VB.Recorder({ onLevel: (l) => { M.level = l; XR.markDirty('level'); } });

function lastSpeakText() {
  return M.reply ? (M.reply.speak || VB.plain(M.reply.text)) : '';
}

async function talkStart() {
  if (M.recording || M.transcribing) return;
  speaker.stop();
  try {
    await recorder.start();
    M.recording = true;
    setStatus('Słucham…');
  } catch (e) {
    setStatus(`Mikrofon: ${e.message}`, 'error');
  }
}

async function talkStop() {
  if (!M.recording) return;
  M.recording = false;
  changed('head');
  const wav = await recorder.stop();
  if (!wav) return setStatus('Za krótko — przytrzymaj dłużej, gdy mówisz.', 'warn');
  if (!S.settings.hasGeminiKey) return setStatus('Brak klucza Gemini — ustaw go w panelu na PC (⚙).', 'error');
  M.transcribing = true;
  setStatus('Gemini rozpoznaje mowę…');
  try {
    const r = await VB.post('/api/voice', null, wav);
    const j = await r.json();
    if (!j.text) setStatus('Nie usłyszałem mowy — spróbuj jeszcze raz.', 'warn');
    else setStatus('Wysłano do Claude’a.');
  } catch (e) {
    const heard = e.data && e.data.text ? ` („${e.data.text}”)` : '';
    setStatus(`${e.message}${heard}`, 'error');
  } finally {
    M.transcribing = false;
    changed('head');
  }
}

// ---------- widok 2D ----------
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function mdLite(text) {
  return text.split(/```[^\n]*\n?/).map((p, i) => (i % 2 ? `<pre>${esc(p.replace(/\n$/, ''))}</pre>` : esc(p).replace(/`([^`\n]+)`/g, '$1'))).join('');
}

function render2D() {
  $('#conn').classList.toggle('on', M.connected);
  $('#qUser').textContent = M.user ? M.user.text : '—';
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
}
setInterval(() => { if (M.busySince) { render2D(); XR.markDirty('head'); } }, 1000);

// ---------- przyciski 2D ----------
const talkBtn = $('#btnTalk');
talkBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); talkBtn.setPointerCapture(e.pointerId); talkStart(); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) talkBtn.addEventListener(ev, () => talkStop());
talkBtn.addEventListener('contextmenu', (e) => e.preventDefault());
$('#btnRepeat').onclick = () => speaker.speak(lastSpeakText());
$('#btnHush').onclick = () => speaker.stop();
$('#btnStop').onclick = () => VB.post('/api/stop').catch((e) => setStatus(e.message, 'error'));
$('#btnRead').onclick = () => VB.claimSpeaker(!isSpeaker()).catch((e) => setStatus(e.message, 'error'));
$('#btnXR').onclick = () => XR.enter().catch((e) => setStatus(`Tryb MR: ${e.message}`, 'error'));

// ---------- połączenie ----------
function connect() {
  VB.connect({
    claim: 'force', // Quest, który masz na głowie, przejmuje czytanie
    on: {
      state(s) {
        S = s;
        const hist = s.history || [];
        M.user = [...hist].reverse().find((m) => m.role === 'user') || null;
        const rep = [...hist].reverse().find((m) => m.role === 'assistant');
        if (!M.reply || (rep && rep.id !== M.reply.id)) { M.reply = rep || null; M.scroll = 0; }
        M.busySince = s.busy ? s.busy.startedAt : null;
        if (!s.settings.hasGeminiKey) setStatus('Brak klucza Gemini — ustaw go w panelu na PC (⚙).', 'warn');
        changed();
      },
      message(m) {
        if (m.role === 'user') M.user = m;
        else if (m.role === 'assistant') { M.reply = m; M.scroll = 0; }
        else if (m.role === 'error') setStatus(m.text, 'error');
        changed();
      },
      speak(d) {
        if (M.reply && M.reply.id === d.id) { M.reply.speak = d.speak; changed(); }
        if (isSpeaker() && d.speak && !M.recording) speaker.speak(d.speak);
      },
      status(d) { setStatus(d.text, d.kind); },
      busy(d) { M.busySince = d.busy ? Date.now() : null; changed('head'); },
      session(d) { Object.assign(S, d); render2D(); },
      speaker(d) { S.speakerId = d.speakerId; changed('head'); },
      open() { M.connected = true; changed('head'); },
      error() { M.connected = false; changed('head'); },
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
  $('#btnXR').hidden = !XR.supported();
};

async function init() {
  if (DEBUG === 'panel' || DEBUG === '3d') return XR.debug(DEBUG);
  let ok = false;
  if (VB.token) {
    const r = await fetch('/api/state', { headers: { 'x-token': VB.token } }).catch(() => null);
    ok = !!(r && r.ok);
  }
  show(ok ? '#startScreen' : '#pairScreen');
  XR.probe();
}

// =====================================================================
// WebXR: panel tekstowy unoszący się przed Tobą (czysty WebGL2, bez bibliotek)
// =====================================================================
const XR = (() => {
  const PANEL_W = 0.9;                  // szerokość panelu w metrach
  const DIST = 1.2;                     // odległość od głowy
  const body = makeCanvas(1024, 1024);
  const head = makeCanvas(1024, 256);
  const BODY_H = PANEL_W * body.height / body.width;
  const HEAD_H = PANEL_W * head.height / head.width;
  let arSupported = false, vrSupported = false;
  let session = null, mode = '', gl = null, glCanvas = null, layer = null, refSpace = null;
  let prog = null, uP, uV, uM, quads = null, model = null, needRecenter = true;
  let dirtyBody = true, dirtyHead = true, lastHead = 0, lastBody = 0, lastT = 0;
  const prevButtons = new Map();
  const selecting = new Set();

  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  async function probe() {
    if (!navigator.xr) return;
    arSupported = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
    vrSupported = await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
    if (!$('#main').hidden) $('#btnXR').hidden = !(arSupported || vrSupported);
    $('#btnXR').textContent = arSupported ? '🥽 Tryb MR (passthrough)' : '🥽 Tryb VR';
  }

  function markDirty(part) {
    if (part === 'all' || part === 'body') dirtyBody = true;
    if (part === 'all' || part === 'head' || part === 'level') dirtyHead = true;
  }

  // ---------- rysowanie paneli (Canvas 2D -> tekstura) ----------
  function roundRect(ctx, x, y, w, h, r, fill) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function wrap(ctx, text, maxW) {
    const out = [];
    for (const para of String(text).split('\n')) {
      if (!para.trim()) { out.push(''); continue; }
      let line = '';
      for (let word of para.split(/\s+/)) {
        while (ctx.measureText(word).width > maxW) { // bardzo długie słowa (ścieżki) łam po znakach
          let i = word.length;
          while (i > 1 && ctx.measureText(word.slice(0, i)).width > maxW) i--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, i));
          word = word.slice(i);
        }
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxW && line) { out.push(line); line = word; } else line = test;
      }
      if (line) out.push(line);
    }
    return out;
  }

  const FONT = 'system-ui, "Segoe UI", Roboto, sans-serif';
  const MONO = 'ui-monospace, Consolas, monospace';

  function drawHead() {
    const c = head.getContext('2d');
    c.clearRect(0, 0, head.width, head.height);
    roundRect(c, 0, 0, head.width, head.height, 36, 'rgba(22,24,29,0.94)');
    let color = '#6b7280', label = M.status || 'Gotowy — trzymaj spust (albo szczypnij) i mów';
    if (M.statusKind === 'error' && M.status) color = '#ff6b6b';
    if (M.speaking) { color = '#3ecf8e'; label = 'Czytam odpowiedź…  (B = cisza)'; }
    if (M.busySince) { color = '#d97757'; label = `Claude pracuje… ${Math.round((Date.now() - M.busySince) / 1000)} s`; }
    if (M.transcribing) { color = '#4f8cff'; label = 'Gemini rozpoznaje mowę…'; }
    if (M.recording) { color = '#ff6b6b'; label = 'Słucham… puść, gdy skończysz'; }
    if (!M.connected) { color = '#ff6b6b'; label = 'Brak połączenia z PC…'; }
    c.fillStyle = color;
    c.beginPath(); c.arc(64, 70, 22 + (M.recording ? M.level * 14 : 0), 0, Math.PI * 2); c.fill();
    c.fillStyle = '#eceef2';
    c.font = `600 44px ${FONT}`;
    const maxW = head.width - 150;
    let l = label;
    while (c.measureText(l).width > maxW && l.length > 4) l = l.slice(0, -2);
    if (l !== label) l = l.slice(0, -1) + '…';
    c.fillText(l, 110, 86);
    if (M.recording) { // pasek głośności
      roundRect(c, 110, 116, maxW, 12, 6, '#2b2f39');
      roundRect(c, 110, 116, Math.max(12, maxW * M.level), 12, 6, '#ff6b6b');
    }
    c.fillStyle = '#8f96a3';
    c.font = `30px ${FONT}`;
    c.fillText('Spust / szczypnięcie: mów   ·   A: powtórz   ·   B: cisza', 40, 186, head.width - 80);
    c.fillText('Grip: przesuń panel   ·   Gałka: przewiń   ·   wciśnij gałkę: wyjdź', 40, 228, head.width - 80);
  }

  function drawBody() {
    const c = body.getContext('2d');
    const W = body.width, H = body.height, PAD = 44, maxW = W - PAD * 2 - 16;
    c.clearRect(0, 0, W, H);
    roundRect(c, 0, 0, W, H, 40, 'rgba(22,24,29,0.92)');
    // lista linii do narysowania
    const items = [];
    const add = (text, font, color, lh, gapAfter = 0) => {
      c.font = font;
      const lines = wrap(c, text, maxW);
      lines.forEach((t, i) => items.push({ t, font, color, lh, gap: i === lines.length - 1 ? gapAfter : 0 }));
    };
    add('TY', `700 24px ${FONT}`, '#4f8cff', 34);
    let ut = M.user ? M.user.text : '—';
    if (ut.length > 260) ut = ut.slice(0, 260) + '…';
    add(ut, `32px ${FONT}`, '#b9c6e0', 44, 30);
    add('CLAUDE', `700 24px ${FONT}`, '#d97757', 34);
    if (!M.reply) add('Przytrzymaj spust i powiedz, co ma zrobić Claude.', `40px ${FONT}`, '#eceef2', 54);
    else {
      add(M.reply.speak != null ? (M.reply.speak || '—') : 'Przygotowuję odpowiedź do przeczytania…', `40px ${FONT}`, '#ffffff', 54, 30);
      add('PEŁNA ODPOWIEDŹ', `700 22px ${FONT}`, '#8f96a3', 34);
      const parts = (M.reply.text || '').split(/```[^\n]*\n?/);
      parts.forEach((p, i) => {
        if (!p.trim()) return;
        if (i % 2) add(p.replace(/\n$/, ''), `24px ${MONO}`, '#9fb0c8', 32, 10);
        else add(p.replace(/`([^`\n]+)`/g, '$1').replace(/\*\*/g, '').trim(), `28px ${FONT}`, '#c8ccd4', 38, 10);
      });
    }
    const total = items.reduce((a, it) => a + it.lh + it.gap, 0);
    const view = H - PAD * 2;
    const maxScroll = Math.max(0, total - view);
    M.scroll = Math.max(0, Math.min(M.scroll, maxScroll));
    c.save();
    c.beginPath(); c.rect(0, PAD - 6, W, view + 12); c.clip();
    let y = PAD - M.scroll;
    for (const it of items) {
      y += it.lh;
      if (y > PAD - 60 && y < H + 60) { c.font = it.font; c.fillStyle = it.color; c.fillText(it.t, PAD, y - it.lh * 0.25); }
      y += it.gap;
    }
    c.restore();
    if (maxScroll > 0) { // pasek przewijania
      const barH = Math.max(60, view * view / total);
      const barY = PAD + (view - barH) * (M.scroll / maxScroll);
      roundRect(c, W - 22, barY, 8, barH, 4, 'rgba(255,255,255,0.35)');
    }
  }

  // ---------- WebGL ----------
  const VS = `#version 300 es
in vec3 aPos; in vec2 aUv; uniform mat4 uP, uV, uM; out vec2 vUv;
void main() { vUv = aUv; gl_Position = uP * uV * uM * vec4(aPos, 1.0); }`;
  const FS = `#version 300 es
precision mediump float; in vec2 vUv; uniform sampler2D uTex; out vec4 o;
void main() { o = texture(uTex, vUv); }`;

  function initGL(canvas, xrCompatible) {
    gl = canvas.getContext('webgl2', { xrCompatible, alpha: true, antialias: true, premultipliedAlpha: false });
    if (!gl) throw new Error('brak WebGL2');
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    uP = gl.getUniformLocation(prog, 'uP'); uV = gl.getUniformLocation(prog, 'uV'); uM = gl.getUniformLocation(prog, 'uM');
    // panel: treść (body) na środku, pasek stanu (head) nad nią
    const top = BODY_H / 2;
    quads = {
      body: makeQuad(-PANEL_W / 2, -BODY_H / 2, PANEL_W / 2, top),
      head: makeQuad(-PANEL_W / 2, top + 0.02, PANEL_W / 2, top + 0.02 + HEAD_H),
    };
    dirtyBody = dirtyHead = true;
  }

  function makeQuad(x0, y0, x1, y1) {
    const data = new Float32Array([x0, y0, 0, 0, 0, x1, y0, 0, 1, 0, x0, y1, 0, 0, 1, x1, y1, 0, 1, 1]);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'aPos'), aUv = gl.getAttribLocation(prog, 'aUv');
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { vao, tex };
  }

  function upload(q, canvas) {
    gl.bindTexture(gl.TEXTURE_2D, q.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function updateTextures(t) {
    const live = M.recording || M.busySince;
    if (dirtyHead && (t - lastHead > 60 || !live)) { drawHead(); upload(quads.head, head); dirtyHead = false; lastHead = t; }
    if (dirtyBody && t - lastBody > 30) { drawBody(); upload(quads.body, body); dirtyBody = false; lastBody = t; }
  }

  function drawScene(proj, view) {
    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.uniformMatrix4fv(uP, false, proj);
    gl.uniformMatrix4fv(uV, false, view);
    gl.uniformMatrix4fv(uM, false, model);
    for (const q of [quads.body, quads.head]) {
      gl.bindVertexArray(q.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, q.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  }

  // Panel przed głową, zwrócony do użytkownika (obrót tylko wokół osi pionowej).
  function placeInFront(pos, q) {
    let fx = -2 * (q.x * q.z + q.w * q.y);
    let fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const len = Math.hypot(fx, fz);
    if (len < 1e-3) { fx = 0; fz = -1; } else { fx /= len; fz /= len; }
    const yaw = Math.atan2(-fx, -fz);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const px = pos.x + fx * DIST, py = pos.y - 0.12, pz = pos.z + fz * DIST;
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, px, py, pz, 1]);
  }

  // ---------- sesja XR ----------
  async function enter() {
    if (session) return;
    if (!(arSupported || vrSupported)) throw new Error('ta przeglądarka nie obsługuje WebXR');
    mode = arSupported ? 'immersive-ar' : 'immersive-vr';
    session = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking'] });
    try {
      glCanvas = glCanvas || document.createElement('canvas');
      if (!gl) initGL(glCanvas, true);
      else await gl.makeXRCompatible();
      layer = new XRWebGLLayer(session, gl);
      session.updateRenderState({ baseLayer: layer });
      refSpace = await session.requestReferenceSpace('local');
    } catch (e) {
      session.end();
      throw e;
    }
    needRecenter = true;
    dirtyBody = dirtyHead = true;
    session.addEventListener('selectstart', (e) => { selecting.add(e.inputSource); if (selecting.size === 1) talkStart(); });
    session.addEventListener('selectend', (e) => { selecting.delete(e.inputSource); if (selecting.size === 0) talkStop(); });
    session.addEventListener('squeezestart', () => { needRecenter = true; });
    session.addEventListener('end', () => {
      session = null;
      selecting.clear();
      prevButtons.clear();
      if (M.recording) talkStop();
    });
    session.requestAnimationFrame(onFrame);
  }

  function exit() { if (session) session.end(); }

  function pollGamepads(dt) {
    for (const src of session.inputSources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const key = src.handedness + (src.hand ? '-hand' : '');
      const now = gp.buttons.map((b) => b.pressed);
      const prev = prevButtons.get(key) || [];
      const edge = (i) => now[i] && !prev[i];
      if (!src.hand) {
        if (edge(4)) speaker.speak(lastSpeakText());   // A / X
        if (edge(5)) speaker.stop();                    // B / Y
        if (edge(3)) exit();                            // wciśnięcie gałki
        const ay = gp.axes[3] || 0;
        if (Math.abs(ay) > 0.2) { M.scroll += ay * dt * 0.9; dirtyBody = true; }
      }
      prevButtons.set(key, now);
    }
  }

  function onFrame(t, frame) {
    if (!session) return;
    session.requestAnimationFrame(onFrame);
    const dt = lastT ? Math.min(100, t - lastT) : 16;
    lastT = t;
    const pose = frame.getViewerPose(refSpace);
    if (!pose) return;
    if (needRecenter) { model = placeInFront(pose.transform.position, pose.transform.orientation); needRecenter = false; }
    pollGamepads(dt);
    updateTextures(t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    if (mode === 'immersive-ar') gl.clearColor(0, 0, 0, 0); else gl.clearColor(0.06, 0.07, 0.09, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const view of pose.views) {
      const vp = layer.getViewport(view);
      gl.viewport(vp.x, vp.y, vp.width, vp.height);
      drawScene(view.projectionMatrix, view.transform.inverse.matrix);
    }
  }

  // ---------- podgląd bez gogli (do testów: ?debug=panel lub ?debug=3d) ----------
  function debug(kind) {
    $('#pairScreen').hidden = $('#startScreen').hidden = true;
    M.connected = true;
    M.user = { text: 'Sprawdź, czy testy przechodzą, i powiedz mi krótko, co jest nie tak.' };
    M.reply = {
      id: 1,
      speak: 'Uruchomiłem testy: 41 przechodzi, 2 nie. Oba błędy dotyczą formatowania dat w module raportów. Mam je poprawić?',
      text: 'Uruchomiłem `npm test`.\n\n**Wynik:** 41 ✓, 2 ✗\n\n```\nFAIL src/report/date.test.ts\n  expected "05.12.2026" got "2026-12-05"\n```\n\nOba błędy dotyczą funkcji `formatDate` w `src/report/date.ts`, która ignoruje ustawienie locale. Mogę to poprawić, dodając parametr `locale` z domyślną wartością `pl-PL`.',
    };
    M.busySince = Date.now() - 7000;
    M.recording = true; M.level = 0.55;
    drawHead(); drawBody();
    if (kind === 'panel') {
      $('#debugBox').append(head, body);
      return;
    }
    glCanvas = makeCanvas(1000, 760);
    $('#debugBox').append(glCanvas);
    initGL(glCanvas, false);
    model = placeInFront({ x: 0, y: 0, z: 0 }, { x: 0, y: Math.sin(0.15), z: 0, w: Math.cos(0.15) }); // lekko obrócona głowa
    const f = 1 / Math.tan((80 * Math.PI) / 360), aspect = glCanvas.width / glCanvas.height, n = 0.05, far = 100;
    const proj = new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + n) / (n - far), -1, 0, 0, (2 * far * n) / (n - far), 0]);
    const yaw = 0.3; // widok: głowa obrócona o 0.3 rad -> macierz widoku = odwrotność obrotu
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const view = new Float32Array([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]);
    upload(quads.head, head); upload(quads.body, body);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.clearColor(0.2, 0.25, 0.3, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawScene(proj, view);
    document.title = 'debug-3d-ready:' + gl.getError();
  }

  return { probe, enter, exit, markDirty, debug, supported: () => arSupported || vrSupported, active: () => !!session };
})();

init();
