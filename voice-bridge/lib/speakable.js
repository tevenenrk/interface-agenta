'use strict';
// Wybór fragmentu odpowiedzi Claude'a, który nadaje się do przeczytania na głos.
const gemini = require('./gemini');

const TAG_RE = /<(voice|speak)>([\s\S]*?)<\/\1>/gi;

function extractTags(text) {
  const out = [];
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(text))) out.push(m[2].trim());
  return out.length ? out.join(' ') : null;
}

function stripTags(text) {
  return text.replace(TAG_RE, '').trim();
}

// Usuwa to, czego nie ma sensu czytać: kod, markdown, tabele, linki.
function plainSpeech(text) {
  let t = text.replace(TAG_RE, '$2');
  t = t.replace(/```[\s\S]*?(```|$)/g, ' (fragment kodu pominięty). ');
  t = t.split('\n').filter((l) => !/^\s*\|.*\|\s*$/.test(l) && !/^\s*[-|: ]{3,}\s*$/.test(l)).join('\n');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  t = t.replace(/https?:\/\/\S+/g, 'link');
  t = t.replace(/`([^`]+)`/g, '$1');
  t = t.replace(/^\s{0,3}#{1,6}\s*/gm, '');
  t = t.replace(/^\s*[-*+]\s+/gm, '');
  t = t.replace(/(\*\*|__|\*|_|~~)(\S[\s\S]*?)\1/g, '$2');
  t = t.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  return t;
}

function looksTechnical(text) {
  return /```|^\s*\|/m.test(text) || text.length > 350;
}

// Zwraca { speak, how } – how: tags | summary | plain
async function makeSpeakable(text, cfg, key) {
  if (!text || !text.trim()) return { speak: '', how: 'plain' };
  const mode = cfg.speakMode || 'auto';
  const tags = extractTags(text);
  if ((mode === 'auto' || mode === 'tags') && tags) return { speak: tags, how: 'tags' };
  if (mode === 'full') return { speak: plainSpeech(text), how: 'plain' };
  const wantSummary = mode === 'summary' || (mode === 'auto' && looksTechnical(text));
  if (wantSummary && key) {
    try {
      const s = await gemini.toSpoken(stripTags(text), cfg, key);
      if (s) return { speak: s, how: 'summary' };
    } catch (e) {
      console.warn('[speakable] Gemini summary failed:', e.message);
    }
  }
  let p = plainSpeech(text);
  if (wantSummary && p.length > 600) p = p.slice(0, 600).replace(/\s\S*$/, '') + '… Resztę zobaczysz na ekranie.';
  return { speak: p, how: 'plain' };
}

module.exports = { makeSpeakable, extractTags, stripTags, plainSpeech };
