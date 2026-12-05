'use strict';
// Atrapa API Gemini do testów (bez klucza i internetu). Uruchom: node mock-gemini.js [port]
// Serwer mostka: GEMINI_API_BASE=http://127.0.0.1:9999/v1beta/models node server.js
// GET /stats -> ile razy wywołano STT / TTS / tekst i parametry ostatniego WAV.
const http = require('http');
const port = Number(process.argv[2]) || 9999;
const STT_TEXT = process.env.MOCK_STT_TEXT || 'Co widzisz na tym zdjęciu? Odpowiedz jednym zdaniem.';
const stats = { stt: 0, tts: 0, text: 0, wav: null };
http.createServer((req, res) => {
  let b = '';
  req.on('data', (d) => { b += d; });
  req.on('end', () => {
    if (req.url === '/stats') return res.end(JSON.stringify(stats));
    const j = JSON.parse(b);
    const parts = j.contents[0].parts;
    let out;
    if (j.generationConfig && j.generationConfig.responseModalities) { // TTS: 0,5 s sinusa 440 Hz, PCM 24 kHz
      stats.tts++;
      const n = 12000, pcm = Buffer.alloc(n * 2);
      for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.sin((i * 2 * Math.PI * 440) / 24000) * 8000), i * 2);
      out = { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] };
    } else if (parts.some((p) => p.inlineData)) { // STT
      stats.stt++;
      const w = Buffer.from(parts[0].inlineData.data, 'base64');
      stats.wav = { riff: w.slice(0, 4).toString(), rate: w.readUInt32LE(24), bytes: w.length };
      out = { candidates: [{ content: { parts: [{ text: STT_TEXT }] } }] };
    } else { // streszczenie do mowy / ping
      stats.text++;
      out = { candidates: [{ content: { parts: [{ text: 'Streszczenie testowe.' }] } }] };
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
  });
}).listen(port, () => console.log(`mock gemini :${port}`));
