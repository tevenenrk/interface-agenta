'use strict';
// Odczyt transkryptu sesji Claude Code (.jsonl), gdy hook nie poda last_assistant_message.
const fs = require('fs');

function readLines(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* niepełna linia */ }
  }
  return out;
}

function isRealUserPrompt(entry) {
  const c = entry.message && entry.message.content;
  if (typeof c === 'string') return !/^<(command-|local-command|system-reminder)/.test(c.trim());
  if (Array.isArray(c)) return c.some((b) => b.type === 'text') && !c.some((b) => b.type === 'tool_result');
  return false;
}

function userText(entry) {
  const c = entry.message.content;
  if (typeof c === 'string') return c;
  return c.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
}

// Ostatni blok tekstu asystenta (po ostatnim użyciu narzędzia) + ostatni prompt użytkownika.
function lastExchange(file) {
  const entries = readLines(file).filter((e) => !e.isSidechain && (e.type === 'user' || e.type === 'assistant') && e.message);
  const texts = [];
  let i = entries.length - 1;
  for (; i >= 0; i--) {
    const e = entries[i];
    if (e.type === 'user') break;
    const c = e.message.content;
    if (!Array.isArray(c)) continue;
    const t = c.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (t) texts.unshift(t);
  }
  let prompt = '';
  for (; i >= 0; i--) {
    if (entries[i].type === 'user' && isRealUserPrompt(entries[i])) { prompt = userText(entries[i]).trim(); break; }
  }
  return { reply: texts.join('\n\n'), prompt };
}

module.exports = { lastExchange };
