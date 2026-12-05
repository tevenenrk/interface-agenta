'use strict';
// Dodaje (lub usuwa z --uninstall) hook "Stop" w ~/.claude/settings.json,
// żeby odpowiedzi Claude Code z VS Code / Remote Control trafiały do Voice Bridge.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARK = 'voice-bridge-hook.js';
const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
const uninstall = process.argv.includes('--uninstall');

const fwd = (p) => p.replace(/\\/g, '/');
const command = `"${fwd(process.execPath)}" "${fwd(path.join(__dirname, MARK))}"`;

let settings = {};
if (fs.existsSync(settingsPath)) {
  const raw = fs.readFileSync(settingsPath, 'utf8').replace(/^﻿/, '');
  try {
    settings = raw.trim() ? JSON.parse(raw) : {};
  } catch (e) {
    console.error(`Nie mogę odczytać ${settingsPath} (${e.message}). Popraw plik ręcznie i spróbuj ponownie.`);
    process.exit(1);
  }
  const backup = `${settingsPath}.bak-voicebridge`;
  fs.copyFileSync(settingsPath, backup);
  console.log(`Kopia zapasowa: ${backup}`);
} else {
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
}

settings.hooks = settings.hooks || {};
const stop = Array.isArray(settings.hooks.Stop) ? settings.hooks.Stop : [];
// usuń poprzednie wpisy mostka
const cleaned = stop
  .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !(h.command || '').includes(MARK)) }))
  .filter((g) => g.hooks.length > 0);

if (!uninstall) cleaned.push({ hooks: [{ type: 'command', command, timeout: 10 }] });

if (cleaned.length) settings.hooks.Stop = cleaned;
else delete settings.hooks.Stop;
if (!Object.keys(settings.hooks).length) delete settings.hooks;

fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n', 'utf8');
console.log(uninstall ? 'Hook Voice Bridge usunięty.' : `Hook Voice Bridge zainstalowany w ${settingsPath}:\n  ${command}`);
console.log('Zrestartuj Claude Code w VS Code (Developer: Reload Window), żeby wczytał zmianę.');
