/* node tools/test-decode.cjs : sanity checks for decode.js on real examples + synthetic mess */
globalThis.self = globalThis;
require('../lexicon.js');
const D = require('../decode.js');
D.setPersonal(['Rob','Riekie','Papa','Ashu','Elles','Spanje','revalidatie','cardioloog','ziekenhuis','pinpas','hartkloppingen']);
const show = t => D.analyze(t).map(x => x.status === 'ok' ? x.raw : `[${x.raw}${x.status==='foreign'?'*':''} -> ${x.cands.slice(0,4).map(c=>c.w).join(' | ')||'?'}]`).join(' ');
let t0 = Date.now();
for (const s of ['Reval idie spanje','Het was een smerge','Cardiologist geweest','Heb gescheten. Het is vannacht.','Pinpas','Ik ben blind','De duivel was hier','Rob heeft niet wie we wel zien','ikben moe','hartklopinge','dokter en zikenhuis','fysiotrapeut'])
  console.log(JSON.stringify(s).padEnd(40), '=>', show(s));
console.log('time', Date.now() - t0, 'ms (incl. index build)');
/* synthetic: corrupt common words, check top-1 / top-5 */
const words = require('../lexicon.js') && globalThis.ELLES_LEX.nl.split(' ').slice(300, 6000).filter(w => w.length >= 6);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const vow = 'aeiou';
const corrupt = w => {
  const k = Math.floor(rnd() * 4);
  if (k === 0) { const i = 1 + Math.floor(rnd() * (w.length - 3)); return w.slice(0, i) + w.slice(i + 1); }          // drop a letter
  if (k === 1) { const i = 1 + Math.floor(rnd() * (w.length - 3)); return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2); } // swap
  if (k === 2) return w.replace(/ie/g, 'i').replace(/ij/g, 'ei').replace(/oo/g, 'o').replace(/aa/g, 'a').replace(/ch/g, 'g') + (rnd() < .5 ? '' : 'e');
  const i = 1 + Math.floor(rnd() * (w.length - 2)); return w.slice(0, i) + vow[Math.floor(rnd() * 5)] + w.slice(i + 1); // wrong vowel
};
let n = 0, t1 = 0, t5 = 0; const t2 = Date.now();
for (let i = 0; i < 300; i++) {
  const w = words[Math.floor(rnd() * words.length)]; const c = corrupt(w);
  if (c === w || D.known(c)) continue; n++;
  const r = D.match(c, 5).map(x => x.w.toLowerCase());
  if (r[0] === w) t1++; if (r.includes(w)) t5++;
}
console.log(`synthetic: n=${n} top1=${(100*t1/n).toFixed(0)}% top5=${(100*t5/n).toFixed(0)}%  ${((Date.now()-t2)/n).toFixed(0)} ms/word`);
