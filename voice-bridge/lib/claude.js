'use strict';
// Uruchamia Claude Code w trybie headless (claude -p) z kontynuacją sesji.
// Tekst polecenia idzie przez stdin – nigdy przez linię poleceń (bezpieczne cudzysłowy na Windows).
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

const IS_WIN = process.platform === 'win32';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveClaude(cfg) {
  if (cfg.claudeCommand) return cfg.claudeCommand;
  if (!IS_WIN) return 'claude';
  const dirs = (process.env.PATH || '').split(';').filter(Boolean);
  const home = os.homedir();
  dirs.push(path.join(home, '.local', 'bin'));
  if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
  for (const name of ['claude.exe', 'claude.cmd']) {
    for (const d of dirs) {
      const p = path.join(d.replace(/"/g, ''), name);
      if (fs.existsSync(p)) return p;
    }
  }
  return 'claude';
}

function quoteCmdArg(a) {
  return /^[\w\-.:/\\=]+$/.test(a) ? a : `"${a.replace(/"/g, '')}"`;
}

function spawnClaude(exe, args, cwd, env) {
  const needsShell = IS_WIN && !/\.exe$/i.test(exe);
  if (needsShell) {
    // .cmd/.bat wymagają powłoki; argumenty są stałe lub to ścieżki/UUID – bez tekstu użytkownika.
    const line = [exe, ...args].map(quoteCmdArg).join(' ');
    return spawn(line, { cwd, env, shell: true, windowsHide: true });
  }
  return spawn(exe, args, { cwd, env, windowsHide: true });
}

function describeTool(block) {
  const i = block.input || {};
  const arg = i.file_path || i.path || i.pattern || i.command || i.description || i.url || i.query || '';
  return `${block.name}${arg ? ': ' + String(arg).split('\n')[0].slice(0, 90) : ''}`;
}

/**
 * Uruchom jedno polecenie. callbacks: onInit(sessionId), onTool(text), onText(text), onDone({text, sessionId, error})
 * Zwraca { kill() }.
 */
function run({ cfg, prompt, images = [], cwd, resume, fork, systemPromptFile, mcpConfig, allowedTools = [] }, cb) {
  const exe = resolveClaude(cfg);
  const args = ['-p', '--output-format', 'stream-json', '--verbose'];
  // Ze zdjęciami wiadomość idzie jako JSON (obraz w treści wiadomości – Claude widzi go bezpośrednio).
  if (images.length) args.push('--input-format', 'stream-json');
  if (cfg.permissionMode) args.push('--permission-mode', cfg.permissionMode);
  if (cfg.claudeModel) args.push('--model', cfg.claudeModel);
  if (systemPromptFile) args.push('--append-system-prompt-file', systemPromptFile);
  if (mcpConfig) args.push('--mcp-config', mcpConfig);
  if (allowedTools.length) args.push('--allowedTools', allowedTools.join(','));
  if (resume) {
    if (!UUID_RE.test(resume)) throw new Error('Nieprawidłowy identyfikator sesji');
    args.push('--resume', resume);
    if (fork) args.push('--fork-session');
  }
  const env = { ...process.env, VOICE_BRIDGE_CHILD: '1' };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;

  let child;
  try {
    child = spawnClaude(exe, args, cwd, env);
  } catch (e) {
    cb.onDone({ error: `Nie mogę uruchomić Claude Code (${exe}): ${e.message}` });
    return { kill() {} };
  }

  let sessionId = null;
  let lastText = '';
  let resultText = null;
  let resultError = null;
  let stderr = '';
  let finished = false;
  const finish = (r) => { if (!finished) { finished = true; cb.onDone(r); } };

  child.on('error', (e) => finish({ error: `Nie mogę uruchomić Claude Code (${exe}): ${e.message}. Ustaw "claudeCommand" w config.json.` }));
  child.stderr.on('data', (d) => { stderr = (stderr + d.toString()).slice(-4000); });

  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.session_id && !sessionId) { sessionId = ev.session_id; cb.onInit && cb.onInit(sessionId); }
    if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content) && !ev.parent_tool_use_id) {
      for (const b of ev.message.content) {
        if (b.type === 'text' && b.text.trim()) { lastText = b.text; cb.onText && cb.onText(b.text); }
        if (b.type === 'tool_use') { lastText = ''; cb.onTool && cb.onTool(describeTool(b)); }
      }
    }
    if (ev.type === 'result') {
      if (ev.session_id) sessionId = ev.session_id;
      if (typeof ev.result === 'string') resultText = ev.result;
      if (ev.is_error) resultError = ev.result || ev.subtype || 'błąd';
    }
  });

  child.on('close', (code) => {
    const text = (resultText != null && resultText.trim()) ? resultText : lastText;
    if (resultError && !text) return finish({ error: String(resultError), sessionId });
    if (!text && code !== 0) {
      return finish({ error: `Claude Code zakończył się kodem ${code}. ${stderr.trim().slice(-800)}`, sessionId });
    }
    finish({ text, sessionId, error: resultError ? String(resultError) : null });
  });

  child.stdin.on('error', () => {});
  if (images.length) {
    const content = [
      ...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })),
      { type: 'text', text: prompt },
    ];
    child.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n', 'utf8');
  } else {
    child.stdin.end(prompt, 'utf8');
  }

  return {
    kill() {
      if (finished) return;
      if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGTERM');
    },
  };
}

module.exports = { run, resolveClaude, spawnClaude, quoteCmdArg, UUID_RE };
