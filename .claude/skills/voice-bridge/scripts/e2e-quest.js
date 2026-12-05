'use strict';
// E2E: Chromium udaje Meta Questa (UA OculusBrowser, sztuczny mikrofon i kamera).
// Parowanie -> zdjęcie z potwierdzeniem -> mowa -> prawdziwy Claude -> TTS -> "show" -> nowe okno; potem panel PC + 📎.
// Wymaga env: PAIR_CODE, TOKEN, OUT (katalog na zrzuty). Uruchamiany przez run-e2e.sh.
const { chromium } = require('playwright');
const { PAIR_CODE, TOKEN, OUT } = process.env;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fs = require('fs');
// Prawdziwy PNG rysowany w przeglądarce (czerwony kwadrat + niebieskie koło).
async function makePng(page) {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 200;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 200);
    g.fillStyle = 'red'; g.fillRect(20, 20, 160, 160);
    g.fillStyle = 'blue'; g.beginPath(); g.arc(300, 100, 80, 0, 7); g.fill();
    return c.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}
const check = (ok, msg) => { console.log(`${ok ? '✅' : '❌'} ${msg}`); if (!ok) process.exitCode = 1; };

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.0 Chrome/138.0 Safari/537.36' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));

  await p.goto('https://127.0.0.1:8766/');
  await p.waitForSelector('#pairScreen:not([hidden])');
  for (const d of PAIR_CODE) await p.click(`#keypad button:text-is("${d}")`);
  await p.click('#keypad button[data-k=ok]');
  await p.click('#btnStart');
  await p.waitForSelector('#main:not([hidden])');
  check(await p.evaluate(() => isSecureContext), 'Quest: bezpieczny kontekst (https)');

  await p.click('#btnCamera');
  await p.waitForFunction(() => document.querySelector('#camVideo').videoWidth > 0);
  await p.click('#btnShoot');
  await p.waitForSelector('#btnConfirm:not([hidden])');
  await p.screenshot({ path: `${OUT}/quest-confirm.png` });
  await p.click('#btnConfirm');
  await p.waitForSelector('#tray:not([hidden])');
  check(true, 'zdjęcie potwierdzone i w zasobniku');

  const box = await p.locator('#btnTalk').boundingBox();
  await p.mouse.move(box.x + 50, box.y + 50);
  await p.mouse.down(); await wait(1500); await p.mouse.up();
  await p.waitForFunction(() => document.querySelector('#qUserImgs img'), null, { timeout: 30000 });
  await p.waitForFunction(() => !document.querySelector('#qFullBox').hidden && !/Przygotowuję/.test(document.querySelector('#qSpeak').textContent), null, { timeout: 180000 });
  const reply = await p.textContent('#qSpeak');
  console.log('   Claude:', reply);
  check(/zielon|green|koło|okrąg|circle/i.test(reply), 'Claude opisał obraz z kamery testowej');

  // Claude ma pokazać lokalny plik z PC (bez internetu w przeglądarce testowej)
  const file = `${OUT}/ksztalty.png`;
  fs.writeFileSync(file, await makePng(p));
  await fetch('http://localhost:8765/api/prompt', { method: 'POST', headers: { 'x-token': TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ text: `Pokaż mi w goglach plik ${file} (użyj narzędzia show).`, source: 'text' }) });
  await p.waitForSelector('#shown .show', { timeout: 180000 });
  await wait(1500);
  await p.screenshot({ path: `${OUT}/quest-shown.png` });
  const [popup] = await Promise.all([ctx.waitForEvent('page'), p.click('#shown .show button')]);
  await popup.waitForLoadState();
  const ctype = await popup.evaluate(() => document.contentType);
  check(/\/f\/[0-9a-f]{32}\//.test(popup.url()) && ctype === 'image/png', `„Otwórz w oknie” otworzył plik z PC (${ctype})`);

  const b2 = await chromium.launch();
  const pc = await b2.newPage({ viewport: { width: 1000, height: 900 } });
  pc.on('pageerror', (e) => errs.push('pc: ' + e.message));
  await pc.goto(`http://localhost:8765/?t=${TOKEN}`);
  await wait(1000);
  check(!(await pc.isChecked('#autoRead')), 'PC nie czyta, gdy czyta Quest');
  await pc.setInputFiles('#fileInput', { name: 'x.png', mimeType: 'image/png', buffer: await makePng(pc) });
  await pc.waitForSelector('#tray:not([hidden])');
  check(true, 'PC: 📎 dołączył zdjęcie');
  await pc.screenshot({ path: `${OUT}/pc.png` });
  check(errs.length === 0, `brak błędów JS ${errs.length ? JSON.stringify(errs) : ''}`);
  await b.close(); await b2.close();
})().catch((e) => { console.error('❌ FAIL', e.message); process.exit(1); });
