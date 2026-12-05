#!/usr/bin/env node
'use strict';
// Serwer MCP (stdio) dla Claude Code: narzędzie "show" wyświetla użytkownikowi
// stronę WWW, PDF, obraz lub wideo na Meta Quest (i w panelu na PC) przez Voice Bridge.
// Bez zależności: JSON-RPC 2.0, jedna wiadomość w linii.
const fs = require('fs');
const path = require('path');
const http = require('http');
const readline = require('readline');

function bridgeConfig() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8').replace(/^﻿/, ''));
}

const TOOL = {
  name: 'show',
  description:
    'Wyświetla użytkownikowi materiał w goglach Meta Quest (i w panelu Voice Bridge na PC): stronę internetową (url), ' +
    'albo lokalny plik z tego komputera (path): PDF, obraz (png/jpg/gif/webp/svg), wideo (mp4/webm), HTML lub tekst. ' +
    'Użytkownik otworzy go w osobnym oknie, które może przesuwać jak ekran. Używaj, gdy użytkownik prosi, żeby coś mu pokazać, ' +
    'albo gdy obraz/dokument wyraźnie pomoże. Podaj url ALBO path (ścieżka bezwzględna).',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'Adres strony lub pliku w internecie (http/https).' },
      path: { type: 'string', description: 'Bezwzględna ścieżka do lokalnego pliku na tym komputerze.' },
      title: { type: 'string', description: 'Krótki tytuł okna, np. "Schemat bazy danych".' },
    },
  },
};

function callBridge(body) {
  return new Promise((resolve) => {
    let cfg;
    try { cfg = bridgeConfig(); } catch (e) { return resolve({ error: `Brak config.json Voice Bridge: ${e.message}` }); }
    const data = Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port: cfg.port || 8765, path: '/api/show', method: 'POST', timeout: 5000,
      headers: { 'content-type': 'application/json', 'content-length': data.length, 'x-token': cfg.token },
    }, (res) => {
      let out = '';
      res.on('data', (d) => { out += d; });
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch { resolve({ error: `HTTP ${res.statusCode}` }); } });
    });
    req.on('error', () => resolve({ error: 'Voice Bridge nie działa (uruchom start-quest.bat).' }));
    req.on('timeout', () => { req.destroy(); resolve({ error: 'Voice Bridge nie odpowiada.' }); });
    req.end(data);
  });
}

function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
function fail(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'); }

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params = {} } = msg;
  if (id === undefined) return; // powiadomienia (np. notifications/initialized)
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'voice-bridge-display', version: '1.0.0' },
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: [TOOL] });
  if (method === 'tools/call') {
    if (params.name !== 'show') return fail(id, -32602, `Nieznane narzędzie: ${params.name}`);
    const r = await callBridge(params.arguments || {});
    if (r.error) return reply(id, { content: [{ type: 'text', text: `Nie udało się wyświetlić: ${r.error}` }], isError: true });
    return reply(id, { content: [{ type: 'text', text: `Wyświetlono użytkownikowi: ${r.title} (${r.kind}). ${r.viewers ? '' : 'Uwaga: żadne urządzenie nie jest teraz połączone – zobaczy to po połączeniu.'}` }] });
  }
  return fail(id, -32601, `Nieobsługiwana metoda: ${method}`);
});
