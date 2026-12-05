'use strict';
// Gemini jako interfejs głosowy: mowa->tekst, przeróbka odpowiedzi na wypowiedź, tekst->mowa.
// Tylko wbudowany fetch (Node 18+), bez zależności.
const API = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta/models';
const workingModel = {}; // zapamiętany działający model per lista

class GeminiError extends Error {}

async function generate(models, body, key, { timeoutMs = 60000 } = {}) {
  if (!key) throw new GeminiError('Brak klucza Gemini API (Ustawienia -> klucz Gemini).');
  const listKey = models.join('|');
  const order = workingModel[listKey]
    ? [workingModel[listKey], ...models.filter((m) => m !== workingModel[listKey])]
    : models;
  let lastErr;
  for (const model of order) {
    const b = typeof body === 'function' ? body(model) : body;
    let res;
    try {
      res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(b),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new GeminiError(`Brak połączenia z Gemini: ${e.message}`);
    }
    const txt = await res.text();
    let json;
    try { json = JSON.parse(txt); } catch { json = null; }
    if (res.ok && json) {
      workingModel[listKey] = model;
      return { json, model };
    }
    const msg = (json && json.error && json.error.message) || txt.slice(0, 300);
    lastErr = new GeminiError(`Gemini ${model}: HTTP ${res.status} ${msg}`);
    // 404 / model nieobsługiwany -> próbuj następny model z listy; inne błędy zwracaj od razu
    if (!(res.status === 404 || (res.status === 400 && /model|not supported|not found/i.test(msg)))) throw lastErr;
  }
  throw lastErr;
}

function textOf(json) {
  const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
  return parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
}

function fastConfig(model, extra = {}) {
  const gc = { ...extra };
  if (/2\.5-flash/.test(model)) gc.thinkingConfig = { thinkingBudget: 0 }; // szybciej, bez "myślenia"
  return gc;
}

async function transcribe(wav, cfg, key) {
  const prompt =
    'Transkrybuj dokładnie to nagranie mowy. Język: polski; mogą pojawić się angielskie terminy ' +
    'programistyczne (np. commit, endpoint, React, branch) – zapisz je poprawnie. ' +
    'Zwróć wyłącznie transkrypcję, bez komentarzy i cudzysłowów. Jeśli nie ma mowy, zwróć pusty tekst.';
  const { json } = await generate(
    cfg.geminiTextModels,
    (model) => ({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }, { text: prompt }] }],
      generationConfig: fastConfig(model, { temperature: 0 }),
    }),
    key,
  );
  return textOf(json);
}

async function toSpoken(text, cfg, key) {
  const n = cfg.maxSpokenSentences || 4;
  const prompt =
    `Jesteś głosowym interfejsem agenta programistycznego Claude Code. Poniżej jest jego odpowiedź. ` +
    `Przerób ją na krótką wypowiedź do przeczytania na głos po polsku (maksymalnie ${n} zdania): ` +
    `naturalnie, jak kolega mówiący co zrobił lub co ustalił i czego potrzebuje od użytkownika. ` +
    `Bez kodu, bez markdown, bez list, bez długich ścieżek i identyfikatorów. ` +
    `Nie dodawaj informacji, których nie ma w odpowiedzi. Zwróć tylko tekst wypowiedzi.\n\n` +
    `--- ODPOWIEDŹ AGENTA ---\n${text.slice(0, 30000)}`;
  const { json } = await generate(
    cfg.geminiTextModels,
    (model) => ({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: fastConfig(model, { temperature: 0.4 }) }),
    key,
  );
  return textOf(json);
}

function pcmToWav(pcm, sampleRate = 24000, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * channels * bits / 8, 28);
  h.writeUInt16LE(channels * bits / 8, 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function tts(text, cfg, key) {
  const style = (cfg.ttsStyle || '').trim();
  const { json } = await generate(
    cfg.geminiTtsModels,
    {
      contents: [{ role: 'user', parts: [{ text: style ? `${style}\n\n${text}` : text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voiceName || 'Kore' } } },
      },
    },
    key,
    { timeoutMs: 90000 },
  );
  const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
  const audio = parts.find((p) => p.inlineData && p.inlineData.data);
  if (!audio) throw new GeminiError('Gemini TTS nie zwrócił dźwięku.');
  const mime = audio.inlineData.mimeType || '';
  const data = Buffer.from(audio.inlineData.data, 'base64');
  if (/wav/i.test(mime)) return data;
  const rate = Number((mime.match(/rate=(\d+)/) || [])[1]) || 24000;
  return pcmToWav(data, rate);
}

async function ping(cfg, key) {
  const { json, model } = await generate(
    cfg.geminiTextModels,
    (m) => ({ contents: [{ role: 'user', parts: [{ text: 'Odpowiedz jednym słowem: działa' }] }], generationConfig: fastConfig(m) }),
    key,
    { timeoutMs: 20000 },
  );
  return { model, reply: textOf(json) };
}

module.exports = { transcribe, toSpoken, tts, ping, pcmToWav, GeminiError };
