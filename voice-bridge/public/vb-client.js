'use strict';
// Voice Bridge – wspólna biblioteka klienta (panel PC, Quest, Twoja własna aplikacja WebXR).
// Użycie: <script src="vb-client.js"></script>  ->  window.VB
(function () {
  const VB = {};

  // ---------- token i identyfikator urządzenia ----------
  const qs = new URLSearchParams(location.search);
  if (qs.get('t')) {
    localStorage.setItem('vb_token', qs.get('t'));
    qs.delete('t');
    history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : ''));
  }
  VB.token = localStorage.getItem('vb_token') || '';
  VB.setToken = (t) => { VB.token = t; localStorage.setItem('vb_token', t); };
  VB.cid = localStorage.getItem('vb_cid') || Math.random().toString(36).slice(2, 12);
  localStorage.setItem('vb_cid', VB.cid);

  VB.post = async function (path, body, raw) {
    const headers = { 'x-token': VB.token, 'content-type': raw ? (raw.type || 'application/octet-stream') : 'application/json' };
    const r = await fetch(path, { method: 'POST', headers, body: raw || JSON.stringify(body || {}) });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, data: j });
    }
    return r;
  };

  VB.pair = async function (code) {
    const r = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    VB.setToken(j.token);
    return j.token;
  };

  // ---------- zdarzenia z mostka (SSE) ----------
  // claim: 'auto' (czytaj, jeśli nikt inny nie czyta) | 'force' (to urządzenie czyta) | 'none'
  VB.connect = function ({ claim = 'auto', on = {} }) {
    const url = `/api/events?t=${encodeURIComponent(VB.token)}&cid=${VB.cid}&claim=${claim}`;
    const es = new EventSource(url);
    let initial = true;
    const parse = (fn) => (e) => fn && fn(JSON.parse(e.data));
    es.addEventListener('state', (e) => { const s = JSON.parse(e.data); on.state && on.state(s, initial); initial = false; });
    for (const ev of ['message', 'speak', 'status', 'busy', 'session', 'speaker', 'show']) es.addEventListener(ev, parse(on[ev]));
    es.onopen = () => { initial = true; on.open && on.open(); };
    es.onerror = () => on.error && on.error();
    return es;
  };
  VB.claimSpeaker = (on) => VB.post('/api/speaker', { cid: VB.cid, on });

  // ---------- zdjęcia dla agenta ----------
  // Zmniejsza zdjęcie (dłuższy bok max 1568 px – tyle i tak analizuje Claude) i zapisuje jako JPG.
  VB.prepareImage = async function (src, maxSide = 1568, quality = 0.85) {
    const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
  };
  // Wysyła zdjęcie na PC -> { id, url }. id przekaż w "attachments" (/api/prompt) albo ?attach= (/api/voice).
  VB.attach = async (blob) => (await VB.post('/api/attach', null, blob)).json();
  // Pełny adres materiału pokazanego przez agenta (pliki z PC mają ścieżkę względną /f/...).
  VB.absUrl = (u) => new URL(u, location.origin).toString();

  // ---------- tekst ----------
  VB.plain = (t) => (t || '').replace(/```[\s\S]*?```/g, ' (fragment kodu pominięty). ').replace(/[`*#>_]/g, '').replace(/\s+/g, ' ').trim();
  VB.chunkText = function (text) {
    const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…:;])\s+/);
    const out = [];
    let cur = '';
    for (const s of sentences) {
      const limit = out.length === 0 ? 220 : 450; // krótki pierwszy kawałek = szybszy start mowy
      if (cur && (cur + ' ' + s).length > limit) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push(cur);
    return out;
  };

  // ---------- czytanie na głos (Gemini TTS, zapasowo głos przeglądarki) ----------
  const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
  class Speaker {
    constructor({ useGemini = () => true, onStatus = () => {}, onChange = () => {} } = {}) {
      this.audio = new Audio();
      this.gen = 0;
      this.resolve = null;
      this.speaking = false;
      this.useGemini = useGemini;
      this.onStatus = onStatus;
      this.onChange = onChange;
    }
    unlock() { // wywołaj w obsłudze kliknięcia – przeglądarki blokują autoodtwarzanie
      if (this.unlocked) return;
      this.unlocked = true;
      this.audio.src = SILENT;
      this.audio.play().catch(() => {});
    }
    set(v) { if (this.speaking !== v) { this.speaking = v; this.onChange(v); } }
    stop() {
      this.gen++;
      this.audio.pause();
      if (this.resolve) { this.resolve(); this.resolve = null; }
      if (window.speechSynthesis) speechSynthesis.cancel();
      this.set(false);
    }
    async fetchTts(text) { return (await VB.post('/api/tts', { text })).blob(); }
    play(blob, gen) {
      return new Promise((resolve) => {
        if (gen !== this.gen) return resolve();
        const url = URL.createObjectURL(blob);
        const done = () => { URL.revokeObjectURL(url); this.resolve = null; resolve(); };
        this.resolve = done;
        this.audio.onended = done;
        this.audio.onerror = done;
        this.audio.src = url;
        this.audio.play().catch(() => { this.onStatus('Przeglądarka zablokowała dźwięk – kliknij w stronę i spróbuj ponownie.', 'warn'); done(); });
      });
    }
    async speak(text) {
      text = (text || '').trim();
      if (!text) return;
      this.stop();
      const gen = this.gen;
      const chunks = VB.chunkText(text);
      this.set(true);
      try {
        if (!this.useGemini()) return await this.browserSpeak(chunks, gen);
        let next = this.fetchTts(chunks[0]);
        for (let i = 0; i < chunks.length; i++) {
          let blob;
          try { blob = await next; } catch (e) {
            if (gen !== this.gen) return;
            this.onStatus(`Gemini TTS: ${e.message} – czytam głosem przeglądarki`, 'warn');
            return await this.browserSpeak(chunks.slice(i), gen);
          }
          if (gen !== this.gen) return;
          if (i + 1 < chunks.length) { next = this.fetchTts(chunks[i + 1]); next.catch(() => {}); }
          await this.play(blob, gen);
          if (gen !== this.gen) return;
        }
      } finally {
        if (gen === this.gen) this.set(false);
      }
    }
    browserSpeak(chunks, gen) {
      if (!window.speechSynthesis) { this.onStatus('Brak syntezy mowy w tej przeglądarce.', 'error'); return Promise.resolve(); }
      const voice = speechSynthesis.getVoices().find((v) => /^pl/i.test(v.lang));
      return new Promise((resolve) => {
        chunks.forEach((c, i) => {
          const u = new SpeechSynthesisUtterance(c);
          u.lang = 'pl-PL';
          if (voice) u.voice = voice;
          if (i === chunks.length - 1) { u.onend = resolve; u.onerror = resolve; }
          if (gen === this.gen) speechSynthesis.speak(u);
        });
      });
    }
  }
  VB.Speaker = Speaker;

  // ---------- nagrywanie mikrofonu do WAV 16 kHz ----------
  class Recorder {
    constructor({ onLevel = () => {} } = {}) {
      this.onLevel = onLevel;
      this.recording = false;
      this.buffers = [];
    }
    get isOpen() { return !!this.stream; }
    async open() { // pierwszy raz w obsłudze kliknięcia (pytanie o zgodę na mikrofon)
      if (this.stream) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(window.isSecureContext ? 'brak dostępu do mikrofonu' : 'mikrofon działa tylko przez https:// albo na localhost');
      }
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.src = this.ctx.createMediaStreamSource(this.stream);
      this.node = this.ctx.createScriptProcessor(4096, 1, 1);
      this.node.onaudioprocess = (e) => {
        if (!this.recording) return;
        const d = e.inputBuffer.getChannelData(0);
        this.buffers.push(new Float32Array(d));
        let sum = 0;
        for (let i = 0; i < d.length; i += 16) sum += d[i] * d[i];
        this.onLevel(Math.min(1, Math.sqrt(sum / (d.length / 16)) * 6));
      };
      this.src.connect(this.node);
      this.node.connect(this.ctx.destination);
    }
    async start() {
      await this.open();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.buffers = [];
      this.recording = true;
    }
    async stop(tailMs = 250) { // krótki "ogon", żeby nie uciąć ostatniego słowa
      if (!this.recording) return null;
      await new Promise((r) => setTimeout(r, tailMs));
      this.recording = false;
      this.onLevel(0);
      const wav = encodeWav(this.buffers, this.ctx.sampleRate);
      this.buffers = [];
      return wav;
    }
    close() {
      this.recording = false;
      if (!this.stream) return;
      try { this.src.disconnect(); this.node.disconnect(); } catch {}
      this.stream.getTracks().forEach((t) => t.stop());
      this.ctx.close();
      this.stream = null;
    }
  }
  VB.Recorder = Recorder;

  function encodeWav(buffers, rate, target = 16000) {
    const len = buffers.reduce((a, b) => a + b.length, 0);
    if (len < rate * 0.4) return null; // < 0,4 s = przypadkowe kliknięcie
    const all = new Float32Array(len);
    let o = 0;
    for (const b of buffers) { all.set(b, o); o += b.length; }
    const ratio = rate / target;
    const outLen = Math.floor(len / ratio);
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const s0 = Math.floor(i * ratio), s1 = Math.min(len, Math.floor((i + 1) * ratio));
      let s = 0;
      for (let j = s0; j < s1; j++) s += all[j];
      const v = Math.max(-1, Math.min(1, s / Math.max(1, s1 - s0)));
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
  VB.encodeWav = encodeWav;

  window.VB = VB;
})();
