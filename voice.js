/* Lyrebird — reading aloud with the voices built into the iPhone. Safari gives web apps only the built-in iOS voices
   (voices downloaded in Settings and Siri's never reach a web page). No AI or online voices. The highlight follows the voice word by word. */
'use strict';

const SYN = typeof window !== 'undefined' && window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null;
// Apple's novelty voices (Bells, Boing…) and old Mac voices are hidden unless you ask for them.
const NOVELTY = new Set(['Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Good News', 'Jester', 'Organ', 'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox', 'Junior', 'Ralph', 'Fred', 'Kathy', 'Deranged', 'Hysterical', 'Pipe Organ']);
const ELOQUENCE = new Set(['Eddy', 'Flo', 'Grandma', 'Grandpa', 'Reed', 'Rocko', 'Sandy', 'Shelley']);
const QUALITY = {
  premium: { label: 'Premium', rank: 5, note: 'The most natural voices' },
  enhanced: { label: 'Enhanced', rank: 4, note: 'Natural, smaller download' },
  siri: { label: 'Siri', rank: 4, note: '' },
  standard: { label: 'Standard', rank: 2, note: 'Built into iOS' },
  classic: { label: 'Classic', rank: 1, note: 'The original VoiceOver voices' },
  novelty: { label: 'Fun', rank: 0, note: '' },
};
let REGION_NAMES = null, LANG_NAMES = null;
try { REGION_NAMES = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { REGION_NAMES = null; }
try { LANG_NAMES = new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) { LANG_NAMES = null; }
function langLabel(lang, short) {
  const [l, r] = String(lang || '').replace('_', '-').split('-');
  let ln = l;
  try { ln = LANG_NAMES ? LANG_NAMES.of(l) : l; } catch (e) { /* unknown */ }
  if (!r || short) return ln;
  let rn = r;
  try { rn = /^[A-Z]{2}$/i.test(r) && REGION_NAMES ? REGION_NAMES.of(r.toUpperCase()) : r; } catch (e) { /* unknown */ }
  return `${ln} (${rn})`;
}
const baseLang = l => String(l || '').toLowerCase().split(/[-_]/)[0];
function voiceInfo(v) {
  const uri = v.voiceURI || v.name || '';
  const name = String(v.name || '').replace(/\s*\((Enhanced|Premium|Compact|Default)\)\s*$/i, '').trim() || 'Voice';
  let q = 'standard';
  if (/premium/i.test(uri) || /\(Premium\)/i.test(v.name)) q = 'premium';
  else if (/enhanced/i.test(uri) || /\(Enhanced\)/i.test(v.name)) q = 'enhanced';
  else if (/siri/i.test(uri)) q = 'siri';
  else if (/eloquence/i.test(uri) || ELOQUENCE.has(name)) q = 'classic';
  else if (/speech\.synthesis\.voice\.|novelty/i.test(uri) || NOVELTY.has(name)) q = 'novelty';
  const lang = String(v.lang || '').replace('_', '-');
  return { v, uri, name, lang, base: baseLang(lang), region: (lang.split('-')[1] || '').toUpperCase(), q, rank: QUALITY[q].rank };
}
const HOME_LANG = (navigator.language || 'en-AU').replace('_', '-');
// Voices on this phone, best first: your own accent, then other English, then (if you choose) other languages.
function voicesList(opts = {}) {
  if (!SYN) return [];
  let all = [];
  try { all = SYN.getVoices() || []; } catch (e) { all = []; }
  const seen = new Set();
  const out = [];
  for (const v of all) {
    // Only voices that run on the phone. (Some computers also offer online voices: those are left out.)
    if (v.localService === false) continue;
    const info = voiceInfo(v);
    if (seen.has(info.uri)) continue;
    seen.add(info.uri);
    if (info.q === 'novelty' && !(opts.novelty ?? S.prefs.novelty)) continue;
    if (opts.lang ? info.base !== opts.lang : info.base !== 'en' && !(opts.all ?? S.prefs.allLangs)) continue;
    out.push(info);
  }
  const home = HOME_LANG.toLowerCase(), homeL = baseLang(home);
  const score = i => (i.lang.toLowerCase() === home ? 3 : i.base === homeL ? 2 : 0);
  return out.sort((a, b) => score(b) - score(a) || a.lang.localeCompare(b.lang) || b.rank - a.rank || a.name.localeCompare(b.name));
}
const findVoice = uri => (uri ? voicesList({ novelty: true, all: true }).find(i => i.uri === uri) || null : null);
// The best voice for a language: quality first, but a good voice with your own accent wins over a slightly better one.
function bestVoice(lang) {
  const want = lang || baseLang(HOME_LANG) || 'en';
  let list = voicesList({ novelty: false, lang: want });
  if (!list.length && !lang) list = voicesList({ novelty: false, all: true });
  if (!list.length) return null;
  const home = HOME_LANG.toLowerCase();
  const sc = i => i.rank * 10 + (i.lang.toLowerCase() === home && i.rank >= 4 ? 15 : i.lang.toLowerCase() === home ? 5 : /^en-(au|gb|nz|ie)/i.test(i.lang) ? 3 : 0) - (i.q === 'classic' || i.q === 'novelty' ? 30 : 0) + (S.prefs.favVoices.includes(i.uri) ? 8 : 0);
  return list.slice().sort((a, b) => sc(b) - sc(a))[0];
}
// Your chosen voice, or the best one on the phone.
const mainVoice = () => findVoice(S.prefs.voiceURI) || bestVoice('');
// The voice for a text: if it's in another language and you've a voice for it, that one (your pick for the language first).
function voiceFor(lang) {
  const main = mainVoice();
  const l = baseLang(lang);
  if (!l || !S.prefs.matchLang || (main && main.base === l)) return main;
  return findVoice(S.prefs.voiceByLang[l]) || bestVoice(l) || main;
}
// The list can arrive a moment after the app opens.
const VOICES_WAIT = [];
if (SYN) {
  try { SYN.addEventListener('voiceschanged', () => { VOICES_WAIT.splice(0).forEach(f => f()); if (typeof onVoicesChanged === 'function') onVoicesChanged(); }); } catch (e) { /* old */ }
}
function voicesReady(ms = 2500) {
  return new Promise(resolve => {
    if (!SYN) { resolve([]); return; }
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(voicesList()); };
    if ((SYN.getVoices() || []).length) { finish(); return; }
    VOICES_WAIT.push(finish);
    const t0 = Date.now();
    const poll = setInterval(() => { if ((SYN.getVoices() || []).length || Date.now() - t0 > ms) { clearInterval(poll); finish(); } }, 150);
  });
}

/* ---------- speed: 1× is the voice's own normal pace. Safari passes rate 1 as normal and 2 as the voice's fastest. ---------- */
// Each voice is measured as it reads: words a minute at normal speed (k1) and at its fastest (km).
const calOf = uri => S.cal[uri] || { k1: 180, km: 480, n: 0 };
const voiceWpm = (c, r) => (r <= 1 ? c.k1 * r : c.k1 + (r - 1) * (c.km - c.k1));
function rateForX(uri, x) {
  const c = calOf(uri);
  if (x <= 1) return clamp(x, 0.3, 1);
  return clamp(1 + (x - 1) * c.k1 / Math.max(1, c.km - c.k1), 1, 2);
}
const maxX = uri => Math.max(1.5, calOf(uri).km / calOf(uri).k1);
// Words a minute at a speed, for the voice in use (the voice can't go past its fastest).
const wpmAt = (uri, x) => { const c = calOf(uri); return Math.min(x * c.k1, c.km); };
function learnRate(uri, r, measured) {
  const c = Object.assign({}, calOf(uri));
  const ratio = clamp(measured / Math.max(1, voiceWpm(c, r)), 0.5, 2);
  const lr = c.n < 4 ? 0.6 : 0.3;
  if (r <= 1) c.k1 *= Math.pow(ratio, lr);
  else {
    const w = r - 1;
    c.k1 *= Math.pow(ratio, lr * (1 - w));
    c.km *= Math.pow(ratio, lr * w);
  }
  c.k1 = clamp(c.k1, 80, 400);
  c.km = clamp(Math.max(c.km, c.k1 * 1.3), 120, 1500);
  c.n = Math.min(1e6, c.n + 1);
  S.cal[uri] = c;
}

/* ---------- the narrator ---------- */
// Speaks a sentence at a time (very long ones in parts), queues the next one early so there's no gap, and moves the
// highlight at each word the voice says. Skipped bits (citations, links…) aren't said. If a voice gives no word
// timings, the words are paced by estimate. "segs" lets it read only some parts (key points), one after another.
const NAR = { gen: 0, on: false, M: null, voice: null, x: 1, cb: null, timers: new Set(), est: '', segs: null, shown: -1, utts: [] };
let SPEECH_OK = false; // iPhone lets a page speak once you've tapped something that started speech
const PARA_MS = { none: 0, short: 220, long: 650 };
function chunkEnd(M, a, limit) {
  const [, sEnd] = sentenceRange(M, sentenceOf(M, a));
  const e = Math.min(sEnd, limit);
  if (e - a <= 45) return e;
  for (let i = a + 20; i < Math.min(e, a + 60); i++) if (M.fl[i] & F_CLAUSE) return i + 1;
  return Math.min(e, a + 60);
}
function narrLater(fn, ms) { const id = setTimeout(() => { NAR.timers.delete(id); fn(); }, Math.max(0, ms)); NAR.timers.add(id); }
function narrClearTimers() { NAR.timers.forEach(clearTimeout); NAR.timers.clear(); }
function narrStop() {
  NAR.gen++;
  NAR.on = false;
  narrClearTimers();
  if (SYN) { try { if (SYN.speaking || SYN.pending) SYN.cancel(); } catch (e) { /* ignore */ } }
  NAR.utts = [];
}
// A tap that will start the voice after something slow (opening a book): a silent word now unlocks speech.
function unlockSpeech() {
  if (!SYN || SPEECH_OK) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.rate = 2; SYN.speak(u); SPEECH_OK = true; } catch (e) { /* ignore */ }
}
// The text the voice says for words a..b-1, and where each word starts in it.
function buildChunk(M, a, b) {
  let text = '';
  const offs = [], idx = [];
  for (let i = a; i < b; i++) {
    const w = spokenToken(M, i);
    if (!w) continue;
    // Leftover punctuation joins the word before it, so the voice still pauses there.
    if (!LETTER.test(w)) { if (text) text += w; continue; }
    if (text) text += ' ';
    offs.push(text.length);
    idx.push(i);
    text += w;
  }
  return { text, offs, idx };
}
// Start reading from word `from`. o: { voice, x, segs, onWord(i), onEnd(), onFail(msg) }
function narrStart(M, from, o) {
  narrStop();
  const info = o.voice;
  if (!SYN || !info) { o.onFail(SYN ? 'No voices found on this phone yet.' : 'This browser can’t read aloud.'); return false; }
  const segs = o.segs && o.segs.length ? o.segs : [[0, M.n]];
  let k = segs.findIndex(([, b]) => from < b);
  // Nothing left to read here: say so, and don't count as started.
  if (k < 0) { o.onEnd(); return false; }
  if (from < segs[k][0]) from = segs[k][0];
  NAR.on = true;
  NAR.M = M;
  NAR.voice = info;
  NAR.x = o.x;
  NAR.cb = o;
  NAR.segs = segs;
  NAR.shown = from - 1;
  narrQueue(NAR.gen, from, k, true);
  return true;
}
function narrSetX(x) { NAR.x = x; }
// What comes after a part that ends at b: [start, segment, pause] or null at the end.
function narrNext(b, k) {
  const M = NAR.M, segs = NAR.segs;
  if (b < segs[k][1]) return [b, k, (M.fl[b - 1] & F_PARA) ? PARA_MS[S.prefs.paraPause] + ((M.fl[b - 1] & F_HEAD) ? 200 : 0) : 0];
  if (k + 1 < segs.length) return [segs[k + 1][0], k + 1, 450];
  return null;
}
function narrQueue(g, a, k, first) {
  const M = NAR.M;
  if (g !== NAR.gen) return null;
  const b = chunkEnd(M, a, NAR.segs[k][1]);
  const ch = buildChunk(M, a, b);
  const info = NAR.voice;
  const job = { a, b, k, started: 0, ended: false, next: null, gotBoundary: false };
  const showUpTo = i => {
    if (g !== NAR.gen || i <= NAR.shown) return;
    NAR.shown = i;
    NAR.cb.onWord(i);
  };
  const after = narrNext(b, k);
  const goOn = () => {
    if (g !== NAR.gen) return;
    if (!after) { NAR.on = false; NAR.gen++; NAR.cb.onEnd(); return; }
    if (!job.next) job.next = narrQueue(g, after[0], after[1], false);
  };
  // Nothing to say here (it's all skipped): move the highlight past it and carry on.
  if (!ch.text) {
    const skipOn = () => {
      if (g !== NAR.gen) return;
      if (!after) { NAR.on = false; NAR.gen++; NAR.cb.onEnd(); return; }
      job.next = narrQueue(g, after[0], after[1], first);
    };
    narrLater(() => { showUpTo(b - 1); if (after && after[2]) narrLater(skipOn, after[2]); else skipOn(); }, 0);
    return job;
  }
  const u = new SpeechSynthesisUtterance(ch.text);
  const rate = rateForX(info.uri, NAR.x);
  u.voice = info.v;
  u.lang = info.lang;
  u.rate = rate;
  u.pitch = 1;
  u.volume = 1;
  job.u = u;
  const tokenAtChar = ci => {
    let lo = 0, hi = ch.offs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ch.offs[mid] <= ci) lo = mid; else hi = mid - 1; }
    return ch.idx[lo];
  };
  const estimate = () => {
    // No word timings from this voice: pace the words across the expected length of this part, counted from when it
    // started. Longer words get a little longer, but the part as a whole takes as long as the voice is known to take.
    NAR.est = info.uri;
    const per = 60000 / Math.max(60, voiceWpm(calOf(info.uri), rate));
    const f = ch.idx.map(i => Math.min(2.2, 0.55 + (M.te[i] - M.ts[i]) * 0.09));
    const sumF = f.reduce((t, v) => t + v, 0) || 1;
    const kk = ch.idx.length / sumF;
    const elapsed = performance.now() - job.started;
    let t = 0, due = -1;
    ch.idx.forEach((i, n) => {
      if (t <= elapsed) due = i;
      else if (i > NAR.shown) { const at = t - elapsed; narrLater(() => { if (!job.gotBoundary && !job.ended) showUpTo(i); }, at); }
      t += per * f[n] * kk;
    });
    if (due > NAR.shown) showUpTo(due);
  };
  u.onstart = () => {
    if (g !== NAR.gen) return;
    SPEECH_OK = true;
    job.started = performance.now();
    showUpTo(ch.idx[0]);
    // Queue the next part now so the voice runs straight on (unless there's a pause to leave first, or the next part
    // is all skipped: that one is passed over when this one ends, so the highlight doesn't run ahead of the voice).
    if (after && !after[2] && !job.next && buildChunk(M, after[0], chunkEnd(M, after[0], NAR.segs[after[1]][1])).text) job.next = narrQueue(g, after[0], after[1], false);
    if (NAR.est === info.uri) { estimate(); return; }
    const wait = Math.max(900, 2 * 60000 / Math.max(60, voiceWpm(calOf(info.uri), rate)));
    narrLater(() => { if (g === NAR.gen && !job.gotBoundary && !job.ended) estimate(); }, wait);
  };
  u.onboundary = e => {
    if (g !== NAR.gen || (e.name && e.name !== 'word')) return;
    job.gotBoundary = true;
    if (NAR.est === info.uri) NAR.est = '';
    showUpTo(tokenAtChar(e.charIndex || 0));
  };
  u.onend = () => {
    if (g !== NAR.gen) return;
    job.ended = true;
    showUpTo(b - 1);
    const dur = performance.now() - job.started;
    // Learn how fast this voice really goes, from parts of a decent length.
    if (job.started && ch.idx.length >= 6 && dur > 400) learnRate(info.uri, rate, ch.idx.length / (dur / 60000));
    if (after && after[2]) narrLater(goOn, after[2]); else goOn();
  };
  u.onerror = e => {
    if (g !== NAR.gen) return;
    const err = e && e.error;
    if (err === 'interrupted' || err === 'canceled') return;
    narrStop();
    NAR.cb.onFail(err === 'not-allowed' ? 'Tap play to start the voice.' : 'The voice stopped unexpectedly. Tap play to carry on.');
  };
  NAR.utts.push(u);
  if (NAR.utts.length > 6) NAR.utts.splice(0, NAR.utts.length - 6);
  try { SYN.speak(u); } catch (e) { narrStop(); NAR.cb.onFail('The voice couldn’t start.'); return null; }
  if (first) {
    // Straight after stopping, iPhone sometimes drops the next thing it's asked to say: ask once more, then give up.
    narrLater(() => {
      if (g !== NAR.gen || job.started || NAR.utts[0] !== u) return;
      try { SYN.cancel(); } catch (e) { /* ignore */ }
      narrLater(() => { if (g === NAR.gen && !job.started) { try { SYN.speak(u); } catch (e) { /* ignore */ } } }, 60);
    }, 1600);
    narrLater(() => {
      if (g === NAR.gen && !job.started && NAR.utts[0] === u) { narrStop(); NAR.cb.onFail('The voice didn’t start. Tap play to try again.'); }
    }, 4500);
  }
  return job;
}

/* ---------- hear a voice ---------- */
function previewVoice(info, text, x) {
  if (!SYN || !info) return;
  narrStop();
  const u = new SpeechSynthesisUtterance(text || `Hi, I’m ${info.name}. This is how I’ll sound reading to you.`);
  u.voice = info.v;
  u.lang = info.lang;
  u.rate = rateForX(info.uri, x || S.prefs.speed);
  u.onstart = () => { SPEECH_OK = true; };
  NAR.utts = [u];
  try { SYN.speak(u); } catch (e) { /* ignore */ }
}
