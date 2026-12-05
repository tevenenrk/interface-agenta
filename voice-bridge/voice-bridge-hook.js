#!/usr/bin/env node
'use strict';
// Hook "Stop" Claude Code: po każdej odpowiedzi agenta (VS Code, terminal, Remote Control)
// wysyła ją do lokalnego Voice Bridge. Nigdy nie blokuje Claude'a – zawsze kończy się kodem 0.
const fs = require('fs');
const path = require('path');
const http = require('http');

if (process.env.VOICE_BRIDGE_CHILD) process.exit(0); // przebieg uruchomiony przez sam mostek

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8').replace(/^﻿/, ''));
  } catch { process.exit(0); }
  const body = Buffer.from(input || '{}', 'utf8');
  const req = http.request({
    host: '127.0.0.1', port: cfg.port || 8765, path: '/api/hook', method: 'POST', timeout: 2500,
    headers: { 'content-type': 'application/json', 'content-length': body.length, 'x-token': cfg.token },
  }, (res) => { res.resume(); res.on('end', () => process.exit(0)); });
  req.on('error', () => process.exit(0));      // mostek nie działa – trudno, nic nie psujemy
  req.on('timeout', () => { req.destroy(); process.exit(0); });
  req.end(body);
});
setTimeout(() => process.exit(0), 5000).unref();
