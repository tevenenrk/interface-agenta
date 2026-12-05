'use strict';
// Pliki udostępniane urządzeniom: zdjęcia wysłane do agenta (uploads) i materiały,
// które agent pokazuje na Queście (narzędzie MCP "show").
// Każdy plik dostaje losowy, niezgadywalny adres /f/<id>/<nazwa> – serwowane są tylko pliki z rejestru.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TYPES = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8',
};
const IMAGE_UPLOAD = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

const registry = new Map(); // id -> { file, name, mime, upload }

function mimeOf(name) { return TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream'; }

function kindOf(nameOrUrl, mime = '') {
  const ext = path.extname(String(nameOrUrl).split(/[?#]/)[0]).toLowerCase();
  const m = mime || TYPES[ext] || '';
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('text/html') || !ext || /^https?:/.test(nameOrUrl)) return 'web';
  return 'file';
}

function register(file, name = path.basename(file), extra = {}) {
  const id = crypto.randomBytes(16).toString('hex');
  registry.set(id, { file, name, mime: mimeOf(name), ...extra });
  return { id, url: `/f/${id}/${encodeURIComponent(name)}` };
}

function get(id) { return registry.get(id); }

// Zapisuje zdjęcie z urządzenia w data/uploads i rejestruje je.
function saveUpload(dir, buf, mime) {
  const ext = IMAGE_UPLOAD[mime];
  if (!ext) throw Object.assign(new Error('Obsługiwane są tylko zdjęcia JPG, PNG, WEBP i GIF.'), { code: 415 });
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(dir, `zdjecie-${stamp}-${crypto.randomBytes(3).toString('hex')}${ext}`);
  fs.writeFileSync(file, buf);
  return { ...register(file, path.basename(file), { upload: true }), file };
}

function cleanupUploads(dir, maxAgeDays = 7) {
  if (!fs.existsSync(dir)) return;
  const limit = Date.now() - maxAgeDays * 86400000;
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    try { if (fs.statSync(p).mtimeMs < limit) fs.unlinkSync(p); } catch { /* trudno */ }
  }
}

// GET /f/<id>/<nazwa> – z obsługą Range (przewijanie wideo, duże PDF-y).
function serve(req, res, id) {
  const e = registry.get(id);
  if (!e || !fs.existsSync(e.file)) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Plik niedostępny'); }
  const size = fs.statSync(e.file).size;
  const headers = { 'content-type': e.mime, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' };
  // Strony HTML/SVG z dysku działają w piaskownicy – bez dostępu do tokenu mostka.
  if (/html|svg|xml/.test(e.mime)) headers['content-security-policy'] = 'sandbox allow-scripts allow-popups allow-forms';
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && size) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    let end = m[1] && m[2] ? Number(m[2]) : size - 1;
    end = Math.min(end, size - 1);
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    return fs.createReadStream(e.file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'content-length': size });
  fs.createReadStream(e.file).pipe(res);
}

module.exports = { register, get, saveUpload, cleanupUploads, serve, kindOf, mimeOf };
