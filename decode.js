/* Elles "Schrijven": offline decoder for messy typing.
   Idea: she usually gets the SOUNDS of a word right but the spelling, spacing or a syllable wrong.
   So we compare words by sound (Dutch-ish phonetic key) as well as by letters, try joining/splitting
   words, give her own vocabulary priority, and never change anything on its own: the app only
   offers candidates and she chooses. Works fully offline (word lists in lexicon.js). */
(function (root) {
  'use strict';
  const LEX = root.ELLES_LEX || { nl: '', en: '', es: '' };

  /* ---------- phonetic key (rough Dutch spelling-to-sound) ---------- */
  const RULES = [
    [/sch/g, 'sx'], [/ch/g, 'x'], [/ph/g, 'f'], [/qu/g, 'kw'], [/ck/g, 'k'], [/th/g, 't'],
    [/tie$/g, 'si'], [/c(?=[eiy])/g, 's'], [/c/g, 'k'], [/x/g, 'ks'],
    [/ij/g, 'Y'], [/ei/g, 'Y'], [/y/g, 'i'], [/ie/g, 'i'], [/oe/g, 'u'], [/eu/g, 'O'], [/ui/g, 'U'],
    [/ou/g, 'W'], [/au/g, 'W'], [/aa/g, 'a'], [/ee/g, 'e'], [/oo/g, 'o'], [/uu/g, 'y'],
    [/ng/g, 'N'], [/g/g, 'x'], [/v/g, 'f'], [/z/g, 's'], [/dt$/g, 't'], [/d$/g, 't'], [/b$/g, 'p'],
    [/(.)\1+/g, '$1'],
  ];
  const clean = w => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  function phon(w) { let s = clean(w); for (const [r, t] of RULES) s = s.replace(r, t); return s; }

  const VOW = 'aeiouYWOUy';
  const isV = c => VOW.indexOf(c) >= 0;
  const GROUPS = ['td', 'pb', 'kx', 'sz', 'ff', 'mn', 'lr', 'wf', 'sx', 'jY'];
  const simC = (a, b) => GROUPS.some(g => g.indexOf(a) >= 0 && g.indexOf(b) >= 0);
  const sub = (a, b) => a === b ? 0 : isV(a) && isV(b) ? 0.5 : simC(a, b) ? 0.45 : 1;
  const gap = c => c === 'h' ? 0.4 : c === 'e' ? 0.45 : isV(c) ? 0.6 : 1;

  /* weighted Damerau-Levenshtein on char codes with lookup tables (it runs ~45k times per word) */
  const SUBT = new Float32Array(128 * 128), GAPT = new Float32Array(128);
  for (let x = 0; x < 128; x++) {
    GAPT[x] = gap(String.fromCharCode(x));
    for (let y = 0; y < 128; y++) SUBT[x * 128 + y] = x === y ? 0 : sub(String.fromCharCode(x), String.fromCharCode(y));
  }
  const ONE = new Float32Array(128).fill(1), ONES = new Float32Array(128 * 128).fill(1);
  for (let x = 0; x < 128; x++) ONES[x * 128 + x] = 0;
  const codes = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 127; return u; };
  const R0 = new Float32Array(64), R1 = new Float32Array(64), R2 = new Float32Array(64);
  function dist(a, b, SB, GP, tcost) {
    const n = Math.min(a.length, 60), m = Math.min(b.length, 60);
    let p2 = R0, p1 = R1, cu = R2;
    p1[0] = 0;
    for (let j = 1; j <= m; j++) p1[j] = p1[j - 1] + GP[b[j - 1]];
    for (let i = 1; i <= n; i++) {
      const ai = a[i - 1], gi = GP[ai], base = ai * 128;
      cu[0] = p1[0] + gi;
      for (let j = 1; j <= m; j++) {
        const bj = b[j - 1];
        let v = p1[j] + gi; const w = cu[j - 1] + GP[bj], x = p1[j - 1] + SB[base + bj];
        if (w < v) v = w; if (x < v) v = x;
        if (i > 1 && j > 1 && ai === b[j - 2] && a[i - 2] === bj && ai !== bj) { const t = p2[j - 2] + tcost; if (t < v) v = t; }
        cu[j] = v;
      }
      const t = p2; p2 = p1; p1 = cu; cu = t;
    }
    return p1[m];
  }
  const pdist = (a, b) => dist(a, b, SUBT, GAPT, 0.6);
  const ldist = (a, b) => dist(a, b, ONES, ONE, 0.6);

  /* ---------- lexicon ---------- */
  const NL = LEX.nl ? LEX.nl.split(' ') : [];
  const EN = new Set(LEX.en ? LEX.en.split(' ') : []);
  const ES = new Set(LEX.es ? LEX.es.split(' ') : []);
  const NLSET = new Set(NL);
  let ENTRIES = null;           // [{w (display), l (lowercase letters), p (phon), r (rank), pers}]
  const MC = new Map();         // memo of match() results (typing re-analyses the same words often)
  const PERS = new Map();       // lowercase -> display form (names, her phrases, medical words, learned words)
  let LEARNED = {};             // normalised attempt -> chosen word

  function build() {
    const seen = new Set();
    ENTRIES = [];
    for (const [l, disp] of PERS) { seen.add(l); { const L = clean(l), P = phon(l); ENTRIES.push({ w: disp, l: L, p: P, lc: codes(L), pc: codes(P), r: 0, pers: 1 }); } }
    NL.forEach((w, i) => { if (!seen.has(w)) { const L = clean(w), P = phon(w); ENTRIES.push({ w, l: L, p: P, lc: codes(L), pc: codes(P), r: i, pers: 0 }); } });
  }
  function setPersonal(words) {
    PERS.clear();
    for (const w of words) { if (!w || typeof w !== 'string') continue; const t = w.trim(); if (t.length < 2) continue; PERS.set(t.toLowerCase(), t); }
    ENTRIES = null; MC.clear();
  }
  function setLearned(o) { LEARNED = o || {}; MC.clear(); }
  const known = c => { const l = c.toLowerCase(); return NLSET.has(l) || PERS.has(l); };
  const foreign = c => { const l = c.toLowerCase(); return EN.has(l) || ES.has(l); };

  /* ---------- matching ---------- */
  const caseLike = (orig, w) => orig && orig[0] !== orig[0].toLowerCase() && w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w;

  function match(raw, max) {
    max = max || 6;
    const q = clean(raw);
    if (q.length < 2) return [];
    const mk = raw + '|' + max;
    if (MC.has(mk)) return MC.get(mk).map(c => Object.assign({}, c));
    const res = match0(raw, q, max);
    MC.set(mk, res); if (MC.size > 400) MC.delete(MC.keys().next().value);
    return res.map(c => Object.assign({}, c));
  }
  function match0(raw, q, max) {
    if (!ENTRIES) build();
    const qp = phon(q), qpc = codes(qp), qc = codes(q), out = [];
    const lrn = LEARNED[q];
    const minLen = Math.min(3, q.length - 1);
    for (const e of ENTRIES) {
      if (e.l.length < minLen) continue;
      const mx = Math.max(qp.length, e.p.length);
      if (Math.abs(qp.length - e.p.length) > Math.max(2.5, 0.5 * mx)) continue;
      if (e.l === q && !e.pers) continue;                 // identical word: nothing to suggest
      const dp = pdist(qpc, e.pc) / mx;
      if (dp > 0.55) continue;
      const lx = Math.max(q.length, e.l.length);
      const dl = ldist(qc, e.lc) / lx;
      let d = 0.65 * dp + 0.35 * dl;
      if (d > 0.5) continue;
      let s = d - 0.1 * (1 - Math.min(1, Math.log10(e.r + 10) / 4.7));
      s += e.l[0] === q[0] ? -0.04 : 0.06;
      if (e.pers) s -= 0.15;
      out.push({ w: e.w, d, s });
    }
    out.sort((a, b) => a.s - b.s);
    const res = [], seen = new Set();
    if (lrn) { res.push({ w: lrn, d: 0, s: -9, learned: 1 }); seen.add(lrn.toLowerCase()); }
    for (const c of out) { const k = c.w.toLowerCase(); if (seen.has(k)) continue; seen.add(k); res.push(c); if (res.length >= max) break; }
    return res.map(c => Object.assign(c, { w: caseLike(raw, c.w) }));
  }

  /* "ikben" -> "ik ben" */
  function splitCand(core) {
    const l = core.toLowerCase();
    if (l.length < 5) return null;
    let best = null;
    for (let p = 2; p <= l.length - 2; p++) {
      const a = l.slice(0, p), b = l.slice(p);
      if (!known(a) || !known(b)) continue;
      const ra = PERS.has(a) ? 0 : NL.indexOf(a), rb = PERS.has(b) ? 0 : NL.indexOf(b);
      const sc = Math.max(ra, rb);
      if (!best || sc < best.sc) best = { sc, t: caseLike(core, a) + ' ' + b };
    }
    return best && best.sc < 12000 ? { w: best.t, d: 0.1, s: 0.1, split: 1 } : null;
  }

  /* ---------- text analysis ---------- */
  function tokenize(text) {
    const toks = [], re = /\S+/g; let m;
    while ((m = re.exec(text))) {
      const raw = m[0];
      const mm = raw.match(/^([^A-Za-zÀ-ÿ0-9]*)(.*?)([^A-Za-zÀ-ÿ0-9]*)$/);
      toks.push({ raw, pre: mm[1], core: mm[2], post: mm[3], start: m.index, end: m.index + raw.length });
    }
    return toks;
  }
  function statusOf(core) {
    if (!core || /\d/.test(core) || core.length < 2) return 'ok';
    if (known(core)) return 'ok';
    if (foreign(core)) return 'foreign';
    return 'unk';
  }
  /* Returns items covering all words: {i,j,start,end,raw,core,status,cands:[{w,...}]}.
     Items with j>i are suggested joins of several typed pieces. Only 'unk'/'foreign' items have candidates. */
  function analyze(text) {
    const toks = tokenize(text);
    toks.forEach(t => t.status = statusOf(t.core));
    const items = [];
    let i = 0;
    while (i < toks.length) {
      const t = toks[i];
      let join = null;
      for (const k of [3, 2]) {
        if (i + k > toks.length) continue;
        const grp = toks.slice(i, i + k);
        if (!grp.every(g => /^[A-Za-zÀ-ÿ]+$/.test(g.core))) continue;
        if (grp.some(g => g.status === 'ok')) continue;   // only glue pieces that are all unknown words
        if (grp.slice(0, -1).some(g => g.post)) continue;  // punctuation in between: not one word
        const joined = grp.map(g => g.core).join('');
        const cs = known(joined) ? [{ w: joined.toLowerCase(), d: 0 }] : match(joined, 6).filter(c => c.d <= 0.3);
        if (cs.length && (!join || cs[0].d - 0.04 * k < join.score)) join = { k, cs, score: cs[0].d - 0.04 * k };
      }
      const single = t.status === 'ok' ? null : (() => { const c = match(t.core, 6); const sp = splitCand(t.core); if (sp) c.unshift(sp); return c; })();
      if (join && (!single || !single.length || join.cs[0].d <= single[0].d + 0.1)) {
        const last = toks[i + join.k - 1];
        items.push({ i, j: i + join.k - 1, start: t.start, end: last.end, raw: text.slice(t.start, last.end), core: toks.slice(i, i + join.k).map(g => g.core).join(' '), pre: t.pre, post: last.post, status: 'unk', joined: true, cands: join.cs.map(c => Object.assign(c, { w: caseLike(t.core, c.w) })) });
        i += join.k; continue;
      }
      let cands = [];
      if (t.status === 'unk') cands = single;
      else if (t.status === 'foreign') cands = (single || match(t.core, 6)).filter(c => c.d <= 0.35).slice(0, 4);
      else if (t.status === 'ok' && LEARNED[clean(t.core)]) cands = [];
      items.push({ i, j: i, start: t.start, end: t.end, raw: t.raw, core: t.core, pre: t.pre, post: t.post, status: t.status, cands });
      i++;
    }
    return items;
  }

  const api = { analyze, match, phon, key: clean, setPersonal, setLearned, known, tokenize, _build: build };
  root.ELLES_DEC = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
