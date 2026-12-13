/* Lyrebird — text: tidying, paragraphs, words, sentences, chapters, content to skip, language and key points */
'use strict';

const F_SENT = 1, F_CLAUSE = 2, F_PARA = 4, F_HEAD = 8;
const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'eg', 'ie', 'e.g', 'i.e', 'no', 'vol', 'fig', 'figs', 'approx', 'inc', 'ltd', 'co', 'corp', 'mt', 'ft', 'gen', 'gov', 'sen', 'rep', 'rev', 'col', 'lt', 'sgt', 'capt', 'cf', 'ca', 'pp', 'p', 'ed', 'eds', 'est', 'dept', 'univ', 'assn', 'ave', 'rd', 'blvd', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'u.s', 'u.k', 'a.m', 'p.m', 'ph.d', 'b.a', 'm.a', 'al']);
const LETTER = /[\p{L}\p{N}]/u;
const CLOSERS = /["'”’»)\]}*]+$/;
const CH_LEAD = /(?:\s*[.·•‧⋅∙]\s*){4,}|(?:\s*…\s*){2,}|_{4,}/g; // dot leaders between a title and its page number
const CH_LEAD1 = new RegExp(CH_LEAD.source);

// Tidy pasted or imported text: no soft hyphens, odd spaces or invisible characters.
function tidy(s) {
  return String(s || '').replace(/\r\n?/g, '\n').replace(/[\u00AD\u200B-\u200D\uFEFF\u2060]/g, '').replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g, ' ')
    .replace(/[\u2028\u2029]/g, '\n').replace(/[ ]+\n/g, '\n');
}
const squash = s => String(s || '').replace(/\s+/g, ' ').trim();

// Plain text (and light Markdown) to paragraphs. Hard-wrapped lines are joined back into paragraphs.
function textToDoc(raw, opts = {}) {
  let t = tidy(raw);
  const md = opts.md || /^#{1,6}\s|\n#{1,6}\s|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/.test(t);
  if (md) t = t.replace(/```[^\n]*\n([\s\S]*?)```/g, '$1').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  const paras = [], heads = [];
  for (const block of t.split(/\n\s*\n+/)) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const longish = lines.filter(l => l.length > 45).length;
    // Most lines long and not ending a sentence: the text was wrapped to a width, so join it up.
    const wrapped = lines.length > 1 && longish >= Math.ceil(lines.length * 0.6) && lines.slice(0, -1).filter(l => /[.!?:"”]$/.test(l)).length < lines.length * 0.5;
    const out = [];
    if (wrapped || opts.join) {
      let cur = '';
      for (const l of lines) cur = !cur ? l : /[A-Za-z]-$/.test(cur) && /^[a-z]/.test(l) ? cur.slice(0, -1) + l : `${cur} ${l}`;
      out.push(cur);
    } else out.push(...lines);
    for (let l of out) {
      let head = false, lv = 1;
      if (md) {
        const m = /^(#{1,6})\s+(.*)$/.exec(l);
        if (m) { l = m[2]; head = true; lv = Math.min(3, m[1].length); }
        l = l.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').replace(/^>\s?/, '').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|\W)[*_]([^*_\n]+)[*_](?=\W|$)/g, '$1$2').replace(/`([^`]+)`/g, '$1');
      }
      l = squash(l);
      if (!l || !LETTER.test(l)) continue;
      if (head) heads.push({ p: paras.length, t: l.slice(0, 200), h: true, lv });
      paras.push(l);
    }
  }
  return { paras, heads, hp: heads.map(h => h.p) };
}
// A title from the first line, if it looks like one.
function guessTitle(paras, fallback = 'Untitled') {
  const f = (paras[0] || '').trim();
  if (f && f.length <= 90 && !/[.,;:]$/.test(f) && f.split(' ').length <= 14) return { title: f, used: true };
  const words = f.split(' ').slice(0, 7).join(' ');
  return { title: words ? words.replace(/[.,;:!?]+$/, '') + (f.split(' ').length > 7 ? '…' : '') : fallback, used: false };
}

/* ---------- HTML (EPUB chapters, web pages, Wikipedia) to paragraphs ---------- */
const BLOCK = new Set(['P', 'DIV', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'DD', 'DT', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'UL', 'OL', 'DL', 'TR', 'TD', 'TH', 'TABLE', 'TBODY', 'BODY', 'HTML', 'FIGCAPTION', 'ADDRESS', 'CENTER', 'HR', 'CAPTION', 'DETAILS', 'SUMMARY', 'HGROUP']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'NAV', 'ASIDE', 'FIGURE', 'IMG', 'IFRAME', 'OBJECT', 'VIDEO', 'AUDIO', 'CANVAS', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'FORM', 'HEAD', 'TITLE', 'META', 'LINK', 'TABLE', 'MAP', 'RT', 'RP']);
function htmlToDoc(root, opts = {}) {
  const paras = [], heads = [], hp = [];
  let buf = '';
  const flush = lv => {
    for (const piece of buf.split('\n')) {
      const t = squash(piece);
      if (t && LETTER.test(t)) {
        if (lv) { hp.push(paras.length); heads.push({ p: paras.length, t: t.slice(0, 200), h: true, lv: Math.min(3, lv) }); }
        paras.push(t);
      }
    }
    buf = '';
  };
  const skipEl = el => {
    const n = el.nodeName.toUpperCase();
    if (SKIP_TAGS.has(n) && !(n === 'TABLE' && opts.tables)) return true;
    if (el.getAttribute && (el.getAttribute('aria-hidden') === 'true' || el.hidden)) return true;
    const t = el.getAttribute && (el.getAttribute('epub:type') || el.getAttribute('role') || '');
    if (/footnote|endnote|rearnote|noteref|pagebreak|doc-pagebreak|doc-noteref|doc-footnote/.test(t)) return true;
    if (n === 'SUP' && el.querySelector && el.querySelector('a')) return true;
    return !!(opts.skip && el.matches && el.matches(opts.skip));
  };
  const walk = node => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { buf += c.nodeValue; continue; }
      if (c.nodeType !== 1 || skipEl(c)) continue;
      const n = c.nodeName.toUpperCase();
      if (n === 'BR') { buf += '\n'; continue; }
      if (n === 'MATH') { buf += c.getAttribute('alttext') || ''; continue; }
      if (/^H[1-6]$/.test(n)) { flush(); buf = c.textContent || ''; flush(Math.max(1, +n[1] - (opts.h1Title ? 1 : 0))); continue; }
      if (BLOCK.has(n)) { flush(); walk(c); flush(); continue; }
      walk(c);
    }
  };
  walk(root);
  flush();
  return { paras, heads, hp };
}

/* ---------- the listening model: every word with where it is in its paragraph ---------- */
// Joins stray punctuation to its word, splits words glued by dashes, and breaks very long strings.
function tokenizePara(p) {
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(p))) {
    const s = m.index, e = s + m[0].length, w = m[0];
    if (/[\p{L}\p{N}][—–][\p{L}\p{N}]/u.test(w)) {
      let k = 0;
      for (const piece of w.split(/(?<=[—–])/)) { out.push([s + k, s + k + piece.length]); k += piece.length; }
      continue;
    }
    if (w.length > 26 && !/^(https?:|www\.)/i.test(w)) {
      let a = 0;
      while (a < w.length) {
        let b = Math.min(w.length, a + 18);
        if (b < w.length) { const cut = w.slice(a + 6, b).search(/[-/._](?!.*[-/._])/); if (cut >= 0) b = a + 6 + cut + 1; }
        out.push([s + a, s + b]);
        a = b;
      }
      continue;
    }
    out.push([s, e]);
  }
  // Punctuation on its own (a spaced dash, an ampersand) goes with the word before it.
  const merged = [];
  for (const t of out) {
    if (!LETTER.test(p.slice(t[0], t[1])) && t[1] - t[0] <= 3 && merged.length) { merged[merged.length - 1][1] = t[1]; continue; }
    merged.push(t);
  }
  return merged;
}
function isSentenceEnd(w, next) {
  const core = w.replace(CLOSERS, '');
  if (!/[.!?…]$/.test(core)) return false;
  if (/[!?…]$/.test(core)) return true;
  const base = core.slice(0, -1).replace(/^["'“‘(\[]+/, '').toLowerCase();
  if (ABBR.has(base)) return false;
  if (/^\p{Lu}$/u.test(core.slice(0, -1).replace(/^["'“‘(\[]+/, ''))) return false; // an initial: J.
  if (next && /^[a-z]/.test(next)) return false;
  return true;
}
// Builds the model for a document. Words are kept in flat arrays so long books stay light.
function buildModel(doc) {
  const P = doc.paras;
  let n = 0;
  const tokLists = P.map(p => { const t = tokenizePara(p); n += t.length; return t; });
  const tp = new Int32Array(n), ts = new Int32Array(n), te = new Int32Array(n), fl = new Uint8Array(n), pStart = new Int32Array(P.length + 1);
  const headParas = new Set(doc.heads.filter(h => h.h).map(h => h.p).concat(doc.hp || []));
  const sStarts = [];
  let i = 0;
  for (let p = 0; p < P.length; p++) {
    pStart[p] = i;
    const toks = tokLists[p], para = P[p];
    let open = false;
    for (let k = 0; k < toks.length; k++, i++) {
      tp[i] = p; ts[i] = toks[k][0]; te[i] = toks[k][1];
      if (!open) { sStarts.push(i); open = true; }
      const w = para.slice(toks[k][0], toks[k][1]);
      const next = k + 1 < toks.length ? para.slice(toks[k + 1][0], toks[k + 1][1]).replace(/^["'“‘(\[]+/, '') : '';
      let f = headParas.has(p) ? F_HEAD : 0;
      if (k === toks.length - 1) { f |= F_PARA | F_SENT; open = false; } else if (isSentenceEnd(w, next)) { f |= F_SENT; open = false; } else if (/[,;:—–)]["'”’)]*$/.test(w)) f |= F_CLAUSE;
      fl[i] = f;
    }
  }
  pStart[P.length] = n;
  const sent = Int32Array.from(sStarts);
  const chapters = [];
  for (const h of doc.heads) {
    if (!(h.p >= 0 && h.p < P.length)) continue;
    const at = pStart[h.p];
    if (at >= n || (chapters.length && at <= chapters[chapters.length - 1].i)) continue;
    chapters.push({ t: h.t, i: at, lv: h.lv || 1 });
  }
  // Text before the first heading gets a chapter of its own, so the contents and "end of chapter" cover it.
  if (chapters.length && chapters[0].i > 0) chapters.unshift({ t: 'Beginning', i: 0, lv: 1 });
  // Where each page of a PDF starts.
  let pages = null;
  if (doc.pages && doc.pages.length && n) {
    const wordAtChar = (p, o) => { const t = tokLists[p]; let k = 0; while (k < t.length - 1 && t[k][1] <= o) k++; return pStart[p] + k; };
    const pw = new Int32Array(doc.pages.length), pl = [];
    doc.pages.forEach(([p, o, lab], k) => { pw[k] = p >= 0 && p < P.length ? Math.min(n - 1, o ? wordAtChar(p, o) : pStart[p]) : k ? pw[k - 1] : 0; pl.push(lab || ''); });
    for (let k = 1; k < pw.length; k++) if (pw[k] < pw[k - 1]) pw[k] = pw[k - 1];
    pages = { pw, pl };
  }
  return { doc, n, tp, ts, te, fl, pStart, sent, chapters, pages, src: '', skipSig: null, skipC: new Map() };
}
const wordAt = (M, i) => M.doc.paras[M.tp[i]].slice(M.ts[i], M.te[i]);
// Which sentence a word is in (binary search over sentence starts).
function sentenceOf(M, i) {
  let lo = 0, hi = M.sent.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (M.sent[mid] <= i) lo = mid; else hi = mid - 1; }
  return lo;
}
const sentenceRange = (M, s) => [M.sent[s], s + 1 < M.sent.length ? M.sent[s + 1] : M.n];
function chapterOf(M, i) {
  let lo = 0, hi = M.chapters.length - 1, c = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (M.chapters[mid].i <= i) { c = mid; lo = mid + 1; } else hi = mid - 1; }
  return c;
}
function pageOf(M, i) {
  if (!M.pages) return -1;
  const pw = M.pages.pw;
  let lo = 0, hi = pw.length - 1, c = 0;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (pw[mid] <= i) { c = mid; lo = mid + 1; } else hi = mid - 1; }
  return c;
}
// The word at a character in a paragraph.
function tokenAt(M, p, off) {
  let lo = M.pStart[p], hi = M.pStart[p + 1] - 1;
  if (hi < lo) return Math.min(M.n - 1, lo);
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (M.ts[mid] <= off) lo = mid; else hi = mid - 1; }
  return lo;
}
const countWords = doc => doc.paras.reduce((t, p) => t + tokenizePara(p).length, 0);
// The text of words a..b-1, as written.
function spanText(M, a, b) {
  if (b <= a) return '';
  let out = '', p = -1, from = 0, to = 0;
  for (let i = a; i < b; i++) {
    if (M.tp[i] !== p) { if (p >= 0) out += (out ? ' ' : '') + M.doc.paras[p].slice(from, to); p = M.tp[i]; from = M.ts[i]; }
    to = M.te[i];
  }
  if (p >= 0) out += (out ? ' ' : '') + M.doc.paras[p].slice(from, to);
  return out;
}

/* ---------- content to skip: citations, footnote marks, links, email addresses, brackets ---------- */
const NAME = "[A-Z][\\p{L}'’-]+";
const AUTH = `${NAME}(?:(?: and | & )${NAME}| et al\\.?)?`;
const ONE_CITE = `${AUTH},? (?:1[6-9]|20)\\d{2}[a-z]?(?:,? pp?\\. ?\\d+(?:[-–]\\d+)?)?`;
const SKIP_RE = {
  cite: [/\[\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\]/g, /\[(?:citation needed|clarification needed|note \d+|[a-z])\]/gi,
    new RegExp(`\\((?:(?:see|e\\.g\\.|cf\\.),? )?${ONE_CITE}(?:; ${ONE_CITE})*\\)`, 'gu')],
  foot: [/[\u00B9\u00B2\u00B3\u2070\u2074-\u2079]+/g, /(?<=\p{Ll}[.,;:!?”"’)])\d{1,3}(?=\s|$)/gu],
  url: [/\b(?:https?:\/\/|www\.)[^\s<>()]*[^\s<>().,;:!?'"”’]/gi],
  email: [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g],
  brack: [/\[[^\]\n]{1,300}\]/g],
  paren: [/\([^()\n]{1,300}\)/g],
};
// Footnote numbers stuck to the end of a word ("evidence12") only happen in PDFs and scans.
const GLUED_FOOT = /(?<=\p{Ll}{3})\d{1,2}(?=[\s,.;:]|$)/gu;
const skipSig = () => SKIP_KEYS.filter(k => S.prefs.skip[k]).join(',');
function skipRanges(M, p) {
  const sig = skipSig();
  if (M.skipSig !== sig) { M.skipSig = sig; M.skipC = new Map(); }
  let r = M.skipC.get(p);
  if (r) return r;
  const t = M.doc.paras[p];
  const out = [];
  const add = re => { re.lastIndex = 0; let m; while ((m = re.exec(t))) { if (!m[0].length) { re.lastIndex++; continue; } out.push([m.index, m.index + m[0].length]); } };
  if (sig) {
    for (const k of SKIP_KEYS) if (S.prefs.skip[k]) for (const re of SKIP_RE[k]) add(re);
    if (S.prefs.skip.foot && ['pdf', 'scan', 'photo'].includes(M.src)) add(GLUED_FOOT);
  }
  out.sort((a, b) => a[0] - b[0]);
  r = [];
  for (const x of out) { const l = r[r.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else r.push(x.slice()); }
  M.skipC.set(p, r);
  return r;
}
/* ---------- your pronunciations ---------- */
let PRON = null, PRON_SIG = '';
function pronMap() {
  const sig = JSON.stringify(S.prefs.pron);
  if (PRON && sig === PRON_SIG) return PRON;
  PRON = new Map();
  for (const x of S.prefs.pron) { const k = x.f.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); if (k) PRON.set(k, x.t); }
  PRON_SIG = sig;
  return PRON;
}
function applyPron(w) {
  const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(w);
  if (!m) return w;
  const to = pronMap().get(m[2].toLowerCase());
  return to ? m[1] + to + m[3] : w;
}
// What the voice says for word i: the word without any skipped bits, with your pronunciations. '' = say nothing;
// punctuation left over from a skipped bit (the full stop after a citation) is returned as it is.
function spokenToken(M, i) {
  const p = M.tp[i], t = M.doc.paras[p], s = M.ts[i], e = M.te[i];
  const R = skipRanges(M, p);
  let w = '';
  if (R.length) {
    let k = s;
    for (const [a, b] of R) { if (b <= s || a >= e) continue; if (a > k) w += t.slice(k, a); k = Math.max(k, b); }
    if (k < e) w += t.slice(k, e);
  } else w = t.slice(s, e);
  w = w.trim();
  if (!LETTER.test(w)) return /[.!?…;:,]/.test(w) ? w.replace(/[^.!?…;:,”’"')]/g, '') : '';
  return pronMap().size ? applyPron(w) : w;
}

/* ---------- which language a text is in, to pick a voice that speaks it ---------- */
const LANG_WORDS = {
  en: 'the and of to is in that it was for with you he she on as are this be his her at by not have from they',
  fr: 'le la les des et est une que dans pour pas qui sur du au il elle nous vous avec mais sont ce cette',
  de: 'der die und das ist nicht ein eine zu den mit sich des auf für dem im von ich sie es auch wird',
  es: 'el la los las de que y en un una por con para es del se no lo como más pero sus le ya',
  it: 'il di che la e un una per non sono della con del gli le si è da ma ho questo anche come',
  pt: 'o a de que e do da em um uma para com não os as no na se por mais mas foi ao',
  nl: 'de het een en van is dat niet op te zijn met voor die ik je ze er maar om ook als',
  sv: 'och att det som en på är av för med till den har inte jag de om ett var men',
  da: 'og at det som en på er af for med til den har ikke jeg de om et var men',
  no: 'og at det som en på er av for med til den har ikke jeg de om et var men',
  pl: 'i w nie na że się z do to jest jak co ale po tak za od o jego',
  id: 'yang dan di ini itu dengan untuk tidak dari dalam akan pada juga ke ada',
};
const LANG_SETS = Object.fromEntries(Object.entries(LANG_WORDS).map(([k, v]) => [k, new Set(v.split(' '))]));
function detectLang(paras) {
  const sample = paras.slice(0, 80).join(' ').slice(0, 20000);
  if (!sample.trim()) return '';
  const count = re => (sample.match(re) || []).length;
  const letters = count(/\p{L}/gu) || 1;
  if (count(/[\u3040-\u30ff]/g) > letters * 0.05) return 'ja';
  if (count(/[\uac00-\ud7af]/g) > letters * 0.2) return 'ko';
  if (count(/[\u4e00-\u9fff]/g) > letters * 0.2) return 'zh';
  if (count(/[\u0400-\u04ff]/g) > letters * 0.4) return count(/[іїєґ]/gi) > letters * 0.01 ? 'uk' : 'ru';
  if (count(/[\u0370-\u03ff]/g) > letters * 0.4) return 'el';
  if (count(/[\u0600-\u06ff]/g) > letters * 0.4) return 'ar';
  if (count(/[\u0590-\u05ff]/g) > letters * 0.4) return 'he';
  if (count(/[\u0900-\u097f]/g) > letters * 0.4) return 'hi';
  if (count(/[\u0e00-\u0e7f]/g) > letters * 0.4) return 'th';
  const words = sample.toLowerCase().match(/\p{L}+/gu) || [];
  const score = {};
  for (const w of words.slice(0, 4000)) for (const [k, set] of Object.entries(LANG_SETS)) if (set.has(w)) score[k] = (score[k] || 0) + 1;
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < Math.min(8, words.length * 0.05)) return '';
  // Danish and Norwegian share most small words; the letters tell them apart a little.
  if (best[0] === 'da' || best[0] === 'no') return /\b(ikke|hvad|af)\b/.test(sample.toLowerCase()) ? 'da' : 'no';
  return best[0];
}

/* ---------- key points: the sentences that carry the most of what a text is about (worked out on the phone) ---------- */
const STOP = new Set(('a about above after again against all also am an and any are aren as at be because been before being below between both but by can cannot could did do does doing down during each even ever every few for from further get got had has have having he her here hers herself him himself his how however i if in into is it its itself just let like made make many may me might more most much must my myself no nor not now of off on once one only or other our ours ourselves out over own per quite rather really said same say says see seen she should since so some such than that the their theirs them themselves then there these they this those though through thus to too under until up upon us use used very was way we well were what when where whether which while who whom whose why will with within without would yet you your yours yourself yourselves ' +
  'mr mrs ms dr st two three first new also back still').split(/\s+/));
const normWord = w => w.toLowerCase().replace(/[’']s$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
const stemOf = w => (w.length > 4 ? w.replace(/(ies|es|s|ing|ed|ly)$/, '') : w);
function termFreq(M, a, b) {
  const f = new Map();
  for (let i = a; i < b; i++) {
    const w = normWord(wordAt(M, i));
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
    const k = stemOf(w);
    f.set(k, (f.get(k) || 0) + 1);
  }
  return f;
}
function keySentences(M, a, b, want) {
  a = clamp(a, 0, M.n); b = clamp(b, a, M.n);
  if (b - a < 20) return [];
  const f = termFreq(M, a, b);
  let maxF = 1;
  f.forEach(v => { if (v > maxF) maxF = v; });
  const s0 = sentenceOf(M, a), s1 = sentenceOf(M, b - 1);
  const cand = [];
  for (let s = s0; s <= s1; s++) {
    const [x, y] = sentenceRange(M, s);
    if (x < a || y > b) continue;
    const n = y - x;
    if (n < 6 || n > 70 || (M.fl[x] & F_HEAD)) continue;
    let sc = 0, content = 0;
    for (let i = x; i < y; i++) {
      const w = normWord(wordAt(M, i));
      if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
      const v = f.get(stemOf(w)) || 0;
      if (v > 1) sc += Math.log(1 + v) / Math.log(1 + maxF);
      content++;
    }
    if (!content) continue;
    sc /= Math.pow(content, 0.55);
    if (x === M.pStart[M.tp[x]]) sc *= 1.15; // the first sentence of a paragraph
    if (s - s0 < 2) sc *= 1.1;
    cand.push({ s, a: x, b: y, sc });
  }
  const total = s1 - s0 + 1;
  const k = want || clamp(Math.round(total * 0.07), 3, 12);
  const chosen = [];
  for (const c of cand.slice().sort((p, q) => q.sc - p.sc)) {
    if (chosen.length >= k) break;
    if (chosen.some(x => Math.abs(x.s - c.s) <= 1) && cand.length > k * 3) continue;
    chosen.push(c);
  }
  return chosen.sort((p, q) => p.s - q.s).map(c => ({ s: c.s, a: c.a, b: c.b, text: spanText(M, c.a, c.b) }));
}
/* ---------- a quick quiz: fill in the missing word, from the key points ---------- */
function makeQuiz(M, a, b, n = 5) {
  const f = termFreq(M, a, b);
  const kind = w => (/^\d{2,4}$/.test(w) ? 'num' : /^\p{Lu}/u.test(w) ? 'name' : 'word');
  // Words worth asking about: names, years, and words the text keeps coming back to.
  const pool = new Map();
  for (let i = a; i < b; i++) {
    const raw = wordAt(M, i).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const w = normWord(raw);
    if (!raw || STOP.has(w) || (raw.length < 4 && !/^\d{2,4}$/.test(raw))) continue;
    const startOfSentence = i === M.sent[sentenceOf(M, i)];
    const k = kind(raw);
    if (k === 'name' && startOfSentence) continue;
    const key = raw.toLowerCase();
    if (!pool.has(key)) pool.set(key, { raw, k, n: 0, len: raw.length });
    pool.get(key).n++;
  }
  const words = Array.from(pool.values());
  const out = [];
  const used = new Set();
  for (const ks of keySentences(M, a, b, n * 3)) {
    if (out.length >= n) break;
    let best = null;
    for (let i = ks.a; i < ks.b; i++) {
      const raw = wordAt(M, i).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      const e = pool.get(raw.toLowerCase());
      if (!e || used.has(raw.toLowerCase()) || i === ks.a) continue;
      const tf = f.get(stemOf(normWord(raw))) || 1;
      const sc = (e.k === 'name' ? 2.2 : e.k === 'num' ? 1.8 : 1) * Math.log(1 + tf) * Math.min(1.6, raw.length / 6);
      if (!best || sc > best.sc) best = { i, raw, e, sc };
    }
    if (!best) continue;
    const others = words.filter(x => x.raw.toLowerCase() !== best.raw.toLowerCase() && x.k === best.e.k && Math.abs(x.len - best.raw.length) <= 4 && !ks.text.toLowerCase().includes(x.raw.toLowerCase()));
    if (others.length < 3) continue;
    others.sort((p, q) => q.n - p.n);
    const picks = [];
    const pickFrom = others.slice(0, 14);
    while (picks.length < 3 && pickFrom.length) picks.push(pickFrom.splice(Math.floor(Math.random() * pickFrom.length), 1)[0].raw);
    const opts = picks.concat([best.raw]).sort(() => Math.random() - 0.5);
    // The sentence with the word blanked out (punctuation kept).
    const p = M.tp[best.i], para = M.doc.paras[p];
    const before = spanText(M, ks.a, best.i), after = spanText(M, best.i + 1, ks.b);
    const tok = para.slice(M.ts[best.i], M.te[best.i]);
    const blank = tok.replace(best.raw, '_____');
    out.push({ q: [before, blank, after].filter(Boolean).join(' '), opts, ans: best.raw, a: ks.a, b: ks.b });
    used.add(best.raw.toLowerCase());
  }
  return out;
}
