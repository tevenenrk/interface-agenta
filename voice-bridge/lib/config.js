'use strict';
// Konfiguracja mostka: config.json obok server.js (tworzony przy pierwszym starcie).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const APP_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(APP_DIR, 'config.json');

const DEFAULTS = {
  port: 8765,                 // panel na tym PC: http://localhost:8765
  token: '',                  // generowany automatycznie – chroni API
  geminiApiKey: '',           // albo zmienna środowiskowa GEMINI_API_KEY
  // Lista modeli – pierwszy działający zostaje zapamiętany (Google zmienia nazwy modeli).
  geminiTextModels: ['gemini-2.5-flash', 'gemini-flash-latest'],
  geminiTtsModels: ['gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview'],
  voiceName: 'Kore',
  ttsStyle: 'Read the following Polish text aloud in a natural, calm, friendly, conversational tone:',
  sttEngine: 'gemini',        // gemini | browser
  ttsEngine: 'gemini',        // gemini | browser
  speakMode: 'auto',          // auto | tags | summary | full
  maxSpokenSentences: 4,
  // Claude Code
  claudeCommand: '',          // puste = wykryj automatycznie (claude.exe / claude.cmd)
  claudeModel: '',            // puste = domyślny model z Twojej konfiguracji
  permissionMode: 'acceptEdits', // default | acceptEdits | plan | bypassPermissions
  contextMode: 'fork-latest', // fork-latest | same-session | new
  projectDir: '',             // katalog dla nowych sesji (gdy brak sesji z VS Code)
  forwardHookMessages: true,  // odpowiedzi z VS Code / Remote Control -> panel głosowy
  // Meta Quest / telefon: HTTPS w sieci lokalnej (start-quest.bat albo node server.js --quest).
  // Certyfikat tworzy się sam w folderze certs/.
  phone: { enabled: false, httpsPort: 8766 },
};

function load() {
  let cfg = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^﻿/, ''));
    } catch (e) {
      console.error(`[config] Nie mogę odczytać ${CONFIG_PATH}: ${e.message}`);
      process.exit(1);
    }
  }
  const merged = { ...DEFAULTS, ...cfg, phone: { ...DEFAULTS.phone, ...(cfg.phone || {}) } };
  let changed = !fs.existsSync(CONFIG_PATH);
  if (!merged.token) {
    merged.token = crypto.randomBytes(8).toString('base64url').replace(/[-_]/g, 'x').slice(0, 10);
    changed = true;
  }
  if (changed) save(merged);
  return merged;
}

function save(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
}

function geminiKey(cfg) {
  return (cfg.geminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

module.exports = { load, save, geminiKey, APP_DIR, CONFIG_PATH, DEFAULTS };
