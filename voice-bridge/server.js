'use strict';
// Voice Bridge: Claude Code (wiedza i kontekst) <-> Gemini (głos).
// Uruchom: node server.js  (albo start.bat na Windows)
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');

const config = require('./lib/config');
const gemini = require('./lib/gemini');
const claude = require('./lib/claude');
const speakable = require('./lib/speakable');
const transcript = require('./lib/transcript');
const certs = require('./lib/cert');
const files = require('./lib/files');

if (Number(process.versions.node.split('.')[0]) < 18) {
  console.error('Wymagany Node.js 18 lub nowszy.');
  process.exit(1);
}

let cfg = config.load();
const PUBLIC = path.join(config.APP_DIR, 'public');
const VOICE_PROMPT = path.join(config.APP_DIR, 'voice-prompt.txt');
const DATA = path.join(config.APP_DIR, 'data');
const UPLOADS = path.join(DATA, 'uploads');
files.cleanupUploads(UPLOADS);

// Narzędzie MCP "show" (wyświetlanie na Queście) – dostępne dla poleceń wysyłanych przez mostek.
const MCP_CONFIG = path.join(DATA, 'mcp.json');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(MCP_CONFIG, JSON.stringify({
  mcpServers: { voicebridge: { command: process.execPath, args: [path.join(config.APP_DIR, 'mcp-display.js')] } },
}, null, 2));

// ---------- stan ----------
const history = [];
const clients = new Set();
let busy = null;          // { handle, prompt, startedAt, sessionId }
let voiceSession = null;  // { sessionId, cwd, since, mode }
let lastHook = null;      // { sessionId, cwd, ts }
let seq = 0;
let speakerId = null;     // które urządzenie czyta odpowiedzi na głos (tylko jedno naraz)
const conns = new Map();  // res -> { cid, claim }
let pair = newPairCode(); // kod parowania dla Questa / telefonu

function newPairCode() {
  return { code: String(crypto.randomInt(0, 1000000)).padStart(6, '0'), fails: 0 };
}

function broadcast(type, data) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

function addMessage(msg) {
  const m = { id: ++seq, ts: Date.now(), speak: null, ...msg };
  history.push(m);
  if (history.length > 200) history.shift();
  broadcast('message', m);
  return m;
}

function status(text, kind = 'info') {
  broadcast('status', { text, kind, ts: Date.now() });
  console.log(`[${kind}] ${text}`);
}

function publicState() {
  const key = config.geminiKey(cfg);
  return {
    busy: busy ? { prompt: busy.prompt, startedAt: busy.startedAt } : null,
    voiceSession,
    speakerId,
    pairCode: phoneActive ? pair.code : null,
    lastHook,
    settings: {
      hasGeminiKey: !!key,
      geminiKeyHint: key ? '…' + key.slice(-4) : '',
      voiceName: cfg.voiceName, sttEngine: cfg.sttEngine, ttsEngine: cfg.ttsEngine,
      speakMode: cfg.speakMode, maxSpokenSentences: cfg.maxSpokenSentences, ttsStyle: cfg.ttsStyle,
      permissionMode: cfg.permissionMode, contextMode: cfg.contextMode, projectDir: cfg.projectDir,
      claudeModel: cfg.claudeModel, forwardHookMessages: cfg.forwardHookMessages,
      claudeCommand: claude.resolveClaude(cfg),
    },
    phoneUrls: phoneUrls(),
    history,
  };
}

function shortSession(s) {
  return s ? `${s.sessionId.slice(0, 8)} (${path.basename(s.cwd || '') || s.cwd})` : '';
}

// ---------- assistant -> mowa ----------
async function deliverAssistant(text, extra) {
  const display = speakable.stripTags(text) || text;
  const m = addMessage({ role: 'assistant', text: display, raw: text, ...extra });
  try {
    const r = await speakable.makeSpeakable(text, cfg, config.geminiKey(cfg));
    m.speak = r.speak;
    m.how = r.how;
  } catch (e) {
    m.speak = speakable.plainSpeech(text);
    m.how = 'plain';
  }
  broadcast('speak', { id: m.id, speak: m.speak, how: m.how });
}

// ---------- głos -> Claude ----------
function dirOk(d) {
  try { return d && fs.statSync(d).isDirectory(); } catch { return false; }
}

function planRun() {
  const mode = cfg.contextMode || 'fork-latest';
  const newDir = dirOk(cfg.projectDir) ? cfg.projectDir : (lastHook && dirOk(lastHook.cwd) ? lastHook.cwd : os.homedir());
  if (mode === 'same-session' && lastHook) {
    return { resume: lastHook.sessionId, fork: false, cwd: lastHook.cwd, label: `ta sama sesja ${shortSession(lastHook)}` };
  }
  if (mode === 'fork-latest' && lastHook && (!voiceSession || voiceSession.mode !== mode || lastHook.ts > voiceSession.since)) {
    return { resume: lastHook.sessionId, fork: true, cwd: lastHook.cwd, label: `nowy wątek z sesji ${shortSession(lastHook)}` };
  }
  if (voiceSession && voiceSession.mode === mode) {
    return { resume: voiceSession.sessionId, fork: false, cwd: voiceSession.cwd, label: `wątek głosowy ${shortSession(voiceSession)}` };
  }
  return { resume: null, fork: false, cwd: newDir, label: `nowa sesja w ${newDir}` };
}

// Czy narzędzie "show" jest już zarejestrowane globalnie (install-hook.bat)? Wtedy nie dodajemy go drugi raz.
function userHasDisplayMcp() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
    return !!(j.mcpServers && j.mcpServers.voicebridge);
  } catch { return false; }
}

function loadAttachments(ids = []) {
  const out = [];
  for (const id of ids.slice(0, 10)) {
    const e = files.get(String(id));
    if (!e || !e.upload) throw Object.assign(new Error('Załącznik wygasł – wyślij zdjęcie ponownie.'), { code: 400 });
    out.push({ id, url: `/f/${id}/${encodeURIComponent(e.name)}`, file: e.file, mime: e.mime });
  }
  return out;
}

function startPrompt(text, source, attachmentIds = []) {
  if (busy) throw Object.assign(new Error('Claude jeszcze pracuje – poczekaj albo naciśnij Stop.'), { code: 409 });
  const atts = loadAttachments(attachmentIds);
  if (!text && atts.length) text = atts.length > 1 ? 'Spójrz na załączone zdjęcia.' : 'Spójrz na załączone zdjęcie.';
  if (!text) throw Object.assign(new Error('Pusty tekst'), { code: 400 });
  const plan = planRun();
  if (!dirOk(plan.cwd)) throw new Error(`Katalog nie istnieje: ${plan.cwd}`);
  addMessage({ role: 'user', source, text, images: atts.map((a) => a.url) });
  // Ścieżki plików w treści – żeby Claude mógł później wrócić do zdjęcia (np. skopiować je do projektu).
  const prompt = atts.length ? `${text}\n\n[Załączone zdjęcia, zapisane też na dysku: ${atts.map((a) => a.file).join(', ')}]` : text;
  const images = atts.map((a) => ({ mime: a.mime, data: fs.readFileSync(a.file).toString('base64') }));
  status(`Claude: ${plan.label}`);
  const mode = cfg.contextMode;
  busy = { prompt: text, startedAt: Date.now() };
  broadcast('busy', { busy: true, prompt: text });
  busy.handle = claude.run(
    {
      cfg, prompt, images, cwd: plan.cwd, resume: plan.resume, fork: plan.fork,
      systemPromptFile: fs.existsSync(VOICE_PROMPT) ? VOICE_PROMPT : null,
      mcpConfig: userHasDisplayMcp() ? null : MCP_CONFIG, allowedTools: ['mcp__voicebridge__show'],
    },
    {
      onInit(sessionId) {
        if (!voiceSession || voiceSession.sessionId !== sessionId || plan.fork) {
          voiceSession = { sessionId, cwd: plan.cwd, since: Date.now(), mode };
          broadcast('session', { voiceSession });
        }
      },
      onTool(t) { status(`🔧 ${t}`, 'tool'); },
      onDone({ text: out, error, sessionId }) {
        busy = null;
        broadcast('busy', { busy: false });
        if (sessionId && (!voiceSession || voiceSession.sessionId !== sessionId)) {
          voiceSession = { sessionId, cwd: plan.cwd, since: Date.now(), mode };
          broadcast('session', { voiceSession });
        }
        if (error && !out) {
          addMessage({ role: 'error', text: error });
          return;
        }
        if (error) status(`Uwaga: ${error}`, 'warn');
        deliverAssistant(out || '(pusta odpowiedź)', { source: 'claude', sessionId });
      },
    },
  );
}

// ---------- hook z VS Code / Remote Control ----------
async function handleHook(input) {
  const sessionId = input.session_id;
  if (!sessionId || !claude.UUID_RE.test(sessionId)) return;
  if (voiceSession && busy && voiceSession.sessionId === sessionId) return; // nasz własny przebieg
  lastHook = { sessionId, cwd: input.cwd || '', ts: Date.now() };
  broadcast('session', { lastHook });
  if (!cfg.forwardHookMessages) return;
  let reply = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : '';
  let prompt = '';
  if (input.transcript_path && fs.existsSync(input.transcript_path)) {
    for (let i = 0; i < 4; i++) {
      try {
        const ex = transcript.lastExchange(input.transcript_path);
        prompt = ex.prompt;
        if (!reply) reply = ex.reply;
      } catch { /* plik w trakcie zapisu */ }
      if (reply) break;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (!reply.trim()) return;
  if (prompt) addMessage({ role: 'user', source: 'vscode', text: prompt });
  await deliverAssistant(reply, { source: 'vscode', sessionId });
}

// ---------- agent pokazuje coś na Queście (narzędzie MCP "show") ----------
async function showItem({ url: link, path: file, title }) {
  let item;
  if (file) {
    const abs = path.resolve(String(file));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw Object.assign(new Error(`Nie ma takiego pliku: ${abs}`), { code: 400 });
    const reg = files.register(abs);
    item = { url: reg.url, kind: files.kindOf(abs), title: title || path.basename(abs) };
  } else if (link && /^https?:\/\//i.test(String(link))) {
    let u = new URL(String(link));
    let note = '';
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname) && lanIps()[0]) {
      // Quest nie widzi "localhost" komputera – podstaw adres IP PC w sieci lokalnej
      u.hostname = lanIps()[0];
      note = 'Adres localhost zamieniono na IP komputera – serwer musi nasłuchiwać na 0.0.0.0.';
    }
    const kind = files.kindOf(u.toString());
    item = { url: u.toString(), kind: kind === 'file' ? 'web' : kind, title: title || u.hostname, note };
  } else {
    throw Object.assign(new Error('Podaj "url" (http/https) albo "path" (plik na tym komputerze).'), { code: 400 });
  }
  addMessage({ role: 'show', ...item });
  broadcast('show', item);
  status(`📺 Pokazuję: ${item.title}`);
  return { ok: true, ...item, viewers: clients.size };
}

// ---------- urządzenie czytające i parowanie ----------
function setSpeaker(cid) {
  if (speakerId === cid) return;
  speakerId = cid;
  broadcast('speaker', { speakerId });
}

function releaseSpeakerIfGone(cid) {
  if (speakerId !== cid) return;
  const conn = [...conns.values()];
  if (conn.some((c) => c.cid === cid)) return; // wróciło (np. Quest się wybudził)
  const next = conn.find((c) => c.cid && c.claim !== 'none');
  setSpeaker(next ? next.cid : null);
}

async function handlePair(req, res) {
  const { code } = await readJson(req);
  if (!phoneActive) return send(res, 403, { error: 'Parowanie jest wyłączone – uruchom mostek przez start-quest.bat.' });
  if (String(code || '').trim() === pair.code) {
    console.log(`[parowanie] Sparowano urządzenie ${req.socket.remoteAddress}`);
    return send(res, 200, { token: cfg.token });
  }
  await new Promise((r) => setTimeout(r, 600));
  if (++pair.fails >= 5) {
    pair = newPairCode();
    console.log(`[parowanie] Za dużo błędnych prób – nowy kod: ${pair.code}`);
    broadcast('state', publicState());
  }
  return send(res, 403, { error: 'Zły kod parowania (sprawdź okno serwera na PC).' });
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Za duże dane'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const b = await readBody(req, 2 * 1024 * 1024);
  return b.length ? JSON.parse(b.toString('utf8')) : {};
}

const SETTABLE = ['voiceName', 'sttEngine', 'ttsEngine', 'speakMode', 'maxSpokenSentences', 'ttsStyle', 'permissionMode', 'contextMode', 'projectDir', 'claudeModel', 'forwardHookMessages'];

async function api(req, res, url) {
  const p = url.pathname;
  // CORS – żeby zewnętrzna aplikacja (np. WebXR na Meta Quest) mogła korzystać z API
  res.setHeader('access-control-allow-origin', req.headers.origin || '*');
  res.setHeader('access-control-allow-headers', 'x-token, content-type');
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  res.setHeader('access-control-allow-private-network', 'true');
  res.setHeader('vary', 'origin');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (p === '/api/pair' && req.method === 'POST') return handlePair(req, res);
  const token = req.headers['x-token'] || url.searchParams.get('t');
  if (token !== cfg.token) return send(res, 401, { error: 'Zły lub brak tokenu – otwórz adres z ?t=TOKEN (pokazany w oknie serwera).' });

  if (p === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const cid = /^[\w-]{4,40}$/.test(url.searchParams.get('cid') || '') ? url.searchParams.get('cid') : null;
    const claim = url.searchParams.get('claim') || 'auto';
    if (cid && (claim === 'force' || (claim === 'auto' && !speakerId))) setSpeaker(cid);
    res.write(`event: state\ndata: ${JSON.stringify(publicState())}\n\n`);
    clients.add(res);
    conns.set(res, { cid, claim });
    req.on('close', () => {
      clients.delete(res);
      conns.delete(res);
      if (cid && cid === speakerId) setTimeout(() => releaseSpeakerIfGone(cid), 8000);
    });
    return;
  }
  if (p === '/api/state') return send(res, 200, publicState());

  if (req.method !== 'POST') return send(res, 405, { error: 'POST' });

  if (p === '/api/speaker') {
    const { cid, on } = await readJson(req);
    if (on) setSpeaker(cid);
    else if (speakerId === cid) setSpeaker(null);
    return send(res, 200, { speakerId });
  }
  if (p === '/api/hook') {
    const input = await readJson(req);
    send(res, 200, { ok: true });
    handleHook(input).catch((e) => console.error('[hook]', e));
    return;
  }
  if (p === '/api/prompt') {
    const { text, source, attachments } = await readJson(req);
    startPrompt(String(text || '').trim(), source === 'voice' ? 'voice' : 'text', Array.isArray(attachments) ? attachments : []);
    return send(res, 202, { ok: true });
  }
  if (p === '/api/attach') {
    // zdjęcie z urządzenia (body: JPG/PNG/WEBP) -> { id, url }; trafi do Claude'a z następnym poleceniem
    const buf = await readBody(req, 15 * 1024 * 1024);
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
    const up = files.saveUpload(UPLOADS, buf, mime);
    return send(res, 200, { id: up.id, url: up.url });
  }
  if (p === '/api/show') {
    const item = await showItem(await readJson(req));
    return send(res, 200, item);
  }
  if (p === '/api/stop') {
    if (busy && busy.handle) busy.handle.kill();
    return send(res, 200, { ok: true });
  }
  if (p === '/api/stt') {
    const wav = await readBody(req);
    const text = await gemini.transcribe(wav, cfg, config.geminiKey(cfg));
    return send(res, 200, { text });
  }
  if (p === '/api/voice') {
    // nagranie WAV -> Gemini STT -> polecenie dla Claude'a (jedno wywołanie dla aplikacji XR)
    const wav = await readBody(req);
    const text = (await gemini.transcribe(wav, cfg, config.geminiKey(cfg))).trim();
    if (!text) return send(res, 200, { text: '', sent: false });
    const attach = (url.searchParams.get('attach') || '').split(',').filter(Boolean);
    try {
      startPrompt(text, 'voice', attach);
    } catch (e) {
      return send(res, e.code === 409 || e.code === 400 ? e.code : 500, { error: e.message, text, sent: false });
    }
    return send(res, 202, { text, sent: true });
  }
  if (p === '/api/tts') {
    const { text } = await readJson(req);
    if (!text || !String(text).trim()) return send(res, 400, { error: 'Pusty tekst' });
    const wav = await gemini.tts(String(text).slice(0, 4000), cfg, config.geminiKey(cfg));
    return send(res, 200, wav, 'audio/wav');
  }
  if (p === '/api/session') {
    const { action } = await readJson(req);
    if (action === 'new-thread') { voiceSession = null; status('Następne polecenie zacznie nowy wątek.'); }
    if (action === 'forget-vscode') { lastHook = null; voiceSession = null; status('Zapomniano sesję z VS Code.'); }
    broadcast('session', { voiceSession, lastHook });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/settings') {
    const body = await readJson(req);
    for (const k of SETTABLE) if (k in body) cfg[k] = body[k];
    if (typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()) cfg.geminiApiKey = body.geminiApiKey.trim();
    if (body.clearGeminiKey) cfg.geminiApiKey = '';
    cfg.maxSpokenSentences = Math.max(1, Math.min(20, Number(cfg.maxSpokenSentences) || 4));
    config.save(cfg);
    const st = publicState();
    broadcast('state', st);
    return send(res, 200, st);
  }
  if (p === '/api/test-gemini') {
    const r = await gemini.ping(cfg, config.geminiKey(cfg));
    return send(res, 200, r);
  }
  return send(res, 404, { error: 'Nie ma takiego endpointu' });
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const fm = /^\/f\/([0-9a-f]{32})(\/|$)/.exec(url.pathname);
    if (fm) return files.serve(req, res, fm[1]);
    const isQuest = /OculusBrowser|Quest/i.test(req.headers['user-agent'] || '');
    let file = url.pathname === '/' ? (isQuest ? '/quest.html' : '/index.html') : url.pathname;
    file = path.normalize(path.join(PUBLIC, file));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    const code = [400, 409, 413, 415].includes(e.code) ? e.code : e instanceof gemini.GeminiError ? 502 : 500;
    console.error(`[${code}] ${url.pathname}: ${e.message}`);
    if (!res.headersSent) send(res, code, { error: e.message });
  }
}

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
  }
  // typowe sieci domowe na początek (pomijamy kolejność adapterów wirtualnych)
  return out.sort((a, b) => Number(!a.startsWith('192.168.')) - Number(!b.startsWith('192.168.')));
}

let phoneActive = false;
function phoneUrls() {
  if (!phoneActive) return [];
  return lanIps().map((ip) => `https://${ip}:${cfg.phone.httpsPort}`);
}

const localUrl = `http://localhost:${cfg.port}/?t=${cfg.token}`;
http.createServer(handler).listen(cfg.port, '127.0.0.1', () => {
  console.log('');
  console.log('  ==============================================');
  console.log('   Voice Bridge  —  Claude Code <-> Gemini (głos)');
  console.log('  ==============================================');
  console.log(`   Panel na tym PC:  ${localUrl}`);
  console.log(`   Claude Code:      ${claude.resolveClaude(cfg)}`);
  console.log(`   Klucz Gemini:     ${config.geminiKey(cfg) ? 'ustawiony' : 'BRAK – wpisz w panelu (Ustawienia)'}`);
  console.log('   Zamknij to okno (albo Ctrl+C), aby zatrzymać.');
  console.log('');
  if (process.argv.includes('--open')) openBrowser(localUrl);
}).on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${cfg.port} jest zajęty – może mostek już działa? Zmień "port" w config.json.` : e.message);
  process.exit(1);
});

if (process.argv.includes('--quest') || (cfg.phone && cfg.phone.enabled)) {
  const ips = lanIps();
  const creds = certs.ensureCert(path.join(config.APP_DIR, 'certs'), { hostnames: [os.hostname()], ips });
  https.createServer(creds, handler)
    .listen(cfg.phone.httpsPort, '0.0.0.0', () => {
      phoneActive = true;
      console.log('   [Quest] Otwórz w przeglądarce Meta Quest (ta sama sieć Wi-Fi co PC):');
      for (const u of phoneUrls()) console.log(`             ${u}`);
      console.log('           Ostrzeżenie o certyfikacie: "Zaawansowane" -> "Przejdź do strony".');
      console.log(`           KOD PAROWANIA:  ${pair.code}`);
      console.log('');
    })
    .on('error', (e) => console.error(`[Quest] ${e.code === 'EADDRINUSE' ? `Port ${cfg.phone.httpsPort} jest zajęty.` : e.message}`));
}

setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } catch { /* trudno */ }
}
