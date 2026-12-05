'use strict';
// Samopodpisany certyfikat HTTPS (ECDSA P-256) generowany w czystym Node.js – bez OpenSSL/PowerShell.
// Potrzebny, bo przeglądarka Questa/telefonu daje dostęp do mikrofonu i WebXR tylko przez https://.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function derLen(n) {
  if (n < 128) return Buffer.from([n]);
  const b = [];
  while (n) { b.unshift(n & 255); n >>= 8; }
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag, ...parts) => { const v = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), derLen(v.length), v]); };
const seq = (...p) => tlv(0x30, ...p);
const set = (...p) => tlv(0x31, ...p);
const int = (buf) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
function oid(str) {
  const p = str.split('.').map(Number);
  const out = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) {
    const st = [n & 127];
    let x = Math.floor(n / 128);
    while (x) { st.unshift((x & 127) | 128); x = Math.floor(x / 128); }
    out.push(...st);
  }
  return tlv(0x06, Buffer.from(out));
}
const utcTime = (d) => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const name = (cn) => seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(cn, 'utf8')))));

function createSelfSigned({ commonName = 'Voice Bridge', dnsNames = [], ips = [], years = 5 } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const sigAlg = seq(oid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  const now = new Date(Date.now() - 24 * 3600 * 1000);
  const until = new Date(now.getTime() + years * 365 * 24 * 3600 * 1000);
  const san = seq(
    ...dnsNames.map((d) => tlv(0x82, Buffer.from(d, 'ascii'))),
    ...ips.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number)))),
  );
  const extensions = tlv(0xa3, seq(
    seq(oid('2.5.29.19'), tlv(0x04, seq())),                                     // basicConstraints: CA=false
    seq(oid('2.5.29.37'), tlv(0x04, seq(oid('1.3.6.1.5.5.7.3.1')))),             // extKeyUsage: serverAuth
    seq(oid('2.5.29.17'), tlv(0x04, san)),                                        // subjectAltName
  ));
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))), // v3
    int(serial),
    sigAlg,
    name(commonName),
    seq(utcTime(now), utcTime(until)),
    name(commonName),
    publicKey.export({ type: 'spki', format: 'der' }),
    extensions,
  );
  const signature = crypto.sign('sha256', tbs, privateKey); // DER (r,s)
  const cert = seq(tbs, sigAlg, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const pem = `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { cert: pem, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

// Zwraca { key, cert }; tworzy pliki w certs/ przy pierwszym uruchomieniu.
function ensureCert(dir, { hostnames = [], ips = [] } = {}) {
  const keyPath = path.join(dir, 'bridge-key.pem');
  const certPath = path.join(dir, 'bridge-cert.pem');
  if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    fs.mkdirSync(dir, { recursive: true });
    const { key, cert } = createSelfSigned({ dnsNames: ['localhost', ...hostnames], ips: ['127.0.0.1', ...ips] });
    fs.writeFileSync(keyPath, key);
    fs.writeFileSync(certPath, cert);
    console.log(`   [Quest] Utworzono certyfikat HTTPS: ${certPath}`);
  }
  return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

module.exports = { createSelfSigned, ensureCert };
