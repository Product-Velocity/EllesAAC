#!/usr/bin/env node
/* Encrypts / decrypts the private data (the medicine list) inside index.html.
   The app asks for a PIN and decrypts it in the browser (PBKDF2-SHA256 -> AES-256-GCM).

   Usage (PIN goes in an environment variable, never in a file):
     VAULT_PIN=123456 node tools/vault.mjs decrypt            -> prints the private data as JSON
     VAULT_PIN=123456 node tools/vault.mjs encrypt data.json  -> writes it back into index.html
     VAULT_PIN=123456 node tools/vault.mjs strip              -> re-encrypts the medicine list only, discards the rest
   To change the PIN: decrypt with the old PIN > data.json, then encrypt with the new PIN.
   Keep data.json OUT of git (it is plain text). Then bump VERSION in sw.js and push. */
import fs from 'node:fs';
const HTML = new URL('../index.html', import.meta.url);
const RE = /(<script id="vault" type="application\/json">)([\s\S]*?)(<\/script>)/;
const pin = process.env.VAULT_PIN;
const cmd = process.argv[2];
if (!pin || !/^\d{4,12}$/.test(pin)) { console.error('Set VAULT_PIN to 4-12 digits'); process.exit(1); }
const b64 = u8 => Buffer.from(u8).toString('base64');
const unb64 = s => new Uint8Array(Buffer.from(s, 'base64'));
const subtle = globalThis.crypto.subtle;
async function key(salt, iter, usage) {
  const base = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, usage);
}
const html = fs.readFileSync(HTML, 'utf8');
const m = html.match(RE);
if (!m) { console.error('vault tag not found'); process.exit(1); }
async function open() {
  const p = JSON.parse(m[2]);
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv) }, await key(unb64(p.salt), p.iter, ['decrypt']), unb64(p.ct));
  return new TextDecoder().decode(pt);
}
if (cmd === 'encrypt' || cmd === 'strip') {
  const plain = cmd === 'strip' ? JSON.stringify({ MEDS: JSON.parse(await open()).MEDS }) : fs.readFileSync(process.argv[3], 'utf8');
  if (!Array.isArray(JSON.parse(plain).MEDS)) { console.error('no MEDS list, nothing written'); process.exit(1); }
  const iter = 600000, salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, await key(salt, iter, ['encrypt']), new TextEncoder().encode(plain));
  const payload = { v: 1, iter, len: pin.length, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
  fs.writeFileSync(HTML, html.replace(RE, (_, a, __, c) => a + JSON.stringify(payload) + c));
  console.log('vault written (' + payload.ct.length + ' base64 chars)');
} else if (cmd === 'decrypt') {
  console.log(await open());
} else { console.error('usage: encrypt <file.json> | decrypt | strip'); process.exit(1); }
