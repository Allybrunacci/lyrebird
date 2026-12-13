/* Lyrebird — the listening screen: the text, with the sentence and word being read highlighted as the voice goes,
   the player, the mini player on other screens, pocket mode and (if you try it) lock-screen listening. */
'use strict';

/* ---------- documents, ready to listen to ---------- */
const MODELS = new Map();
// Quick guides saved by Lyrebird 1.0.0 told you to download Premium voices, which web apps can't use. That sentence
// is swapped for a true one with the same number of words, so your place and notes in the guide don't move.
const GUIDE_FIX = ['For the most natural sound, download a Premium or Enhanced voice in your iPhone’s Settings, under Accessibility, Spoken Content, Voices.',
  'Tap it to choose from the voices built into iOS. Apple doesn’t let web apps use downloaded voices or Siri’s.'];
function fixGuide(clean, M) {
  const k = clean.paras.findIndex(p => p.includes(GUIDE_FIX[0]));
  if (k < 0) return M;
  const fixed = Object.assign({}, clean, { paras: clean.paras.slice() });
  fixed.paras[k] = fixed.paras[k].replace(GUIDE_FIX[0], GUIDE_FIX[1]);
  const M2 = modelFor(fixed, M.src);
  if (M2.n !== M.n) return M;
  dbPut('docs', fixed).catch(() => { /* storage full: it's tried again next time */ });
  return M2;
}
async function loadModel(id) {
  if (MODELS.has(id)) { const M = MODELS.get(id); MODELS.delete(id); MODELS.set(id, M); return M; }
  let raw = null;
  try { raw = await dbGet('docs', id); } catch (e) { raw = null; }
  const clean = raw && cleanDoc(raw);
  if (!clean) return null;
  const it = itemById(id);
  let M = modelFor(clean, it ? it.src : '');
  if (it && it.src === 'sample') M = fixGuide(clean, M);
  if (!M.lang && it) M.lang = it.lang;
  MODELS.set(id, M);
  while (MODELS.size > 3) MODELS.delete(MODELS.keys().next().value);
  return M;
}

/* ---------- the player ---------- */
const PL = { id: '', it: null, M: null, i: 0, playing: false, voice: null, segs: null, lastI: -1, lastT: 0, autoAcc: 0, saveAt: 0, sleepAt: 0, sleepEnd: -1, recent: false, autoplay: '', endShown: false };
const plVoice = () => voiceFor(PL.M ? PL.M.lang : '');
const wpmNow = () => { const v = PL.voice || plVoice() || mainVoice(); return wpmAt(v ? v.uri : '', S.prefs.speed); };
function plSetDoc(id, M) {
  if (PL.id === id && PL.M === M) return;
  if (PL.playing) plPause();
  PL.id = id;
  PL.it = itemById(id);
  PL.M = M;
  PL.i = clamp(PL.it ? PL.it.pos : 0, 0, Math.max(0, M.n - 1));
  PL.segs = null;
  PL.sleepEnd = -1;
  PL.endShown = false;
  PL.voice = plVoice();
}
function plSegs() {
  const M = PL.M;
  let segs = PL.segs ? PL.segs.map(s => s.slice()) : [[0, M.n]];
  if (PL.sleepEnd > 0) segs = segs.map(([a, b]) => [a, Math.min(b, PL.sleepEnd)]).filter(([a, b]) => b > a);
  return segs;
}
function plPlay(from) {
  const M = PL.M;
  if (!M || !PL.it) return;
  // Play after the end starts again from the top; a jump to the last words just reads them.
  if (from === undefined) { from = PL.i; if (from >= M.n - 1) { from = 0; PL.it.finished = 0; } }
  from = clamp(from, 0, M.n - 1);
  if (PL.segs && from >= PL.segs[PL.segs.length - 1][1]) PL.segs = null;
  if (PL.sleepEnd > 0 && from >= PL.sleepEnd) PL.sleepEnd = -1;
  unlockSpeech();
  PL.voice = plVoice();
  if (!PL.voice) { voicesReady().then(() => { if (!plVoice()) toast(SYN ? 'No voices found on this phone yet. Try again in a moment.' : 'This browser can’t read aloud. On your iPhone, open Lyrebird in Safari or from your Home Screen.', { ms: 6000 }); }); return; }
  const ok = narrStart(M, from, { voice: PL.voice, x: S.prefs.speed, segs: plSegs(), onWord: plOnWord, onEnd: plOnEnd, onFail: plOnFail });
  if (!ok) return;
  PL.playing = true;
  PL.recent = true;
  PL.i = from;
  PL.lastI = from - 1;
  PL.lastT = performance.now();
  PL.it.opened = Date.now();
  if (S.prefs.keepAwake) wakeOn();
  lockAudioOn();
  hideRecap();
  if (LV.on) { LV.userScroll = false; paintNow(true); }
  plUi();
}
function plPause() {
  if (!PL.playing) return;
  narrStop();
  PL.playing = false;
  plFlush();
  if (!$('#pocket-root .pocket')) wakeOff();
  lockAudioOff();
  plUi();
}
const plToggle = () => (PL.playing ? plPause() : plPlay());
// Move to word i (and keep playing if it was). `spot`: you picked this exact place (tapped a word, a note, the
// scrubber…), which ends "key points only" if it's outside them; skips and next/previous keep to the key points.
function plJump(i, play, spot) {
  const M = PL.M;
  if (!M) return;
  i = clamp(Math.round(i), 0, M.n - 1);
  if (spot && PL.segs && !PL.segs.some(([a, b]) => i >= a && i < b)) PL.segs = null;
  const was = PL.playing;
  if (was) { narrStop(); PL.playing = false; }
  PL.i = i;
  PL.lastI = i - 1;
  PL.endShown = false;
  if (PL.it) { PL.it.pos = i; save(); }
  if (play === undefined ? was : play) plPlay(i);
  else { if (was) { wakeOff(); lockAudioOff(); } if (LV.on) { LV.userScroll = false; paintNow(true); } plUi(); }
}
// Back or forward: by the seconds you've chosen, or a sentence at a time.
function skipBy(dir) {
  const M = PL.M;
  if (!M) return;
  let target;
  if (!S.prefs.skipSecs) {
    const s = sentenceOf(M, PL.i);
    if (dir < 0) { const a = M.sent[s]; target = PL.i - a > 2 || s === 0 ? a : M.sent[s - 1]; } else target = s + 1 < M.sent.length ? M.sent[s + 1] : M.n - 1;
  } else {
    const w = Math.max(3, Math.round(S.prefs.skipSecs * wpmNow() / 60));
    target = clamp(PL.i + dir * w, 0, M.n - 1);
    for (let k = target; k > Math.max(0, target - 8); k--) if (M.fl[k - 1] & (F_SENT | F_CLAUSE)) { target = k; break; }
  }
  plJump(target);
}
function plOnWord(i) {
  const M = PL.M;
  PL.i = i;
  const now = performance.now();
  const dw = i - PL.lastI;
  if (dw > 0 && dw <= 80) {
    const dt = Math.min(5000, now - PL.lastT);
    const d = dayRec(todayKey());
    const c = calOf(PL.voice ? PL.voice.uri : '');
    d.w += dw; d.ms += dt; d.m1 += dw * 60000 / c.k1;
    if (PL.it) { PL.it.heard += dw; PL.it.ms += dt; }
    if (PL.voice) S.vu[PL.voice.uri] = (S.vu[PL.voice.uri] || 0) + dt;
    // Speeding up a little at a time, if you've asked for it.
    PL.autoAcc += dw;
    if (S.prefs.autoSpeed && PL.autoAcc >= S.prefs.autoEvery) {
      PL.autoAcc = 0;
      const top = Math.min(S.prefs.autoMax, PL.voice ? maxX(PL.voice.uri) : S.prefs.autoMax);
      if (S.prefs.speed < top - 0.001) { S.prefs.speed = Math.round(Math.min(top, S.prefs.speed + S.prefs.autoStep) * 10) / 10; narrSetX(S.prefs.speed); toast(`${icon('speed', 'sm')}Speed now ${fmtX(S.prefs.speed)}`, { ms: 1800 }); }
    }
  }
  PL.lastI = i;
  PL.lastT = now;
  if (Date.now() - PL.saveAt > 6000) plFlush();
  if (PL.sleepAt && Date.now() >= PL.sleepAt) { PL.sleepAt = 0; plPause(); toast(`${icon('moon', 'sm')}Sleep timer: paused`); return; }
  if (LV.on) paintNow();
  plUi(true);
}
function plOnEnd() {
  const M = PL.M;
  PL.playing = false;
  if (!$('#pocket-root .pocket')) wakeOff();
  lockAudioOff();
  if (PL.sleepEnd > 0 && PL.i >= PL.sleepEnd - 1 && PL.sleepEnd < M.n) {
    PL.sleepEnd = -1;
    PL.i = Math.min(M.n - 1, PL.i + 1);
    plFlush();
    toast(`${icon('moon', 'sm')}Sleep timer: paused at the end of the chapter`, { ms: 5000 });
    plUi();
    return;
  }
  if (PL.segs) {
    PL.segs = null;
    plFlush();
    toast('That’s all the key points.');
    plUi();
    return;
  }
  PL.i = M.n - 1;
  if (PL.it) { PL.it.finished = Date.now(); PL.it.pos = M.n - 1; }
  plFlush();
  toast(`${icon('check', 'sm')}Finished: ${esc(PL.it ? PL.it.title.slice(0, 50) : '')}`, { ms: 4000 });
  PL.endShown = true;
  if (LV.on) { paintNow(); showEnd(); }
  plUi();
}
function plOnFail(msg) {
  PL.playing = false;
  wakeOff();
  lockAudioOff();
  plFlush();
  toast(esc(msg), { ms: 5000 });
  plUi();
}
function plFlush() {
  PL.saveAt = Date.now();
  if (PL.it && PL.M) PL.it.pos = clamp(PL.i, 0, PL.M.n - 1);
  save();
}
// The voice stops when the phone locks or you switch apps, so the player pauses to keep its place.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && PL.playing && !S.prefs.lockScreen) plPause();
});

/* ---------- the listening screen ---------- */
const LV = { on: false, a: 0, b: 0, userScroll: false, touching: false, scrollT: 0, sel: null, selLock: 0, find: null, findCur: -1, scrubbing: false, painted: -1 };
const HLAPI = !!(window.CSS && CSS.highlights && typeof window.Highlight === 'function');
const HLS = {};
function hlSet(name, ranges) {
  if (!HLAPI) return;
  let h = HLS[name];
  if (!h) { h = HLS[name] = new Highlight(); CSS.highlights.set(name, h); }
  h.clear();
  for (const r of ranges) if (r) h.add(r);
}
const paraEl = p => document.querySelector(`#paras [data-p="${p}"]`);
function locate(el, off) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n, acc = 0, last = null;
  while ((n = w.nextNode())) { const L = n.nodeValue.length; if (off <= acc + L) return [n, off - acc]; acc += L; last = n; }
  return last ? [last, last.nodeValue.length] : [el, 0];
}
function textRange(p, s, e) {
  const el = paraEl(p);
  if (!el) return null;
  const r = document.createRange();
  try { const [n1, o1] = locate(el, s), [n2, o2] = locate(el, e); r.setStart(n1, o1); r.setEnd(n2, o2); } catch (err) { return null; }
  return r;
}
function offsetIn(el, node, off) {
  if (node === el) { let acc = 0; for (let k = 0; k < off && k < el.childNodes.length; k++) acc += (el.childNodes[k].textContent || '').length; return acc; }
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n, acc = 0;
  while ((n = w.nextNode())) { if (n === node) return acc + off; acc += n.nodeValue.length; }
  return acc;
}
const paraOf = node => (node && (node.nodeType === 1 ? node : node.parentElement) || document.body).closest('#paras [data-p]');
function paraHtml(p) {
  const M = PL.M, t = esc(M.doc.paras[p]);
  const lv = M.headLv.get(p);
  return lv ? `<h2 class="pa h lv${lv}" data-p="${p}">${t}</h2>` : `<p class="pa" data-p="${p}">${t}</p>`;
}
const WIN = 50000; // characters shown either side of where you are; more load as you scroll
function lvRender(center) {
  const M = PL.M, P = M.doc.paras;
  center = clamp(center, 0, P.length - 1);
  let a = center, b = center + 1, before = 0, after = P[center].length;
  while (a > 0 && before < WIN * 0.6) { a--; before += P[a].length; }
  while (b < P.length && after < WIN) { after += P[b].length; b++; }
  LV.a = a; LV.b = b;
  LV.painted = -1;
  const box = $('#paras');
  if (!box) return;
  const html = [];
  for (let p = a; p < b; p++) html.push(paraHtml(p));
  box.innerHTML = html.join('');
  const intro = $('#doc-intro');
  if (intro) intro.hidden = a > 0;
  $('#more-up').hidden = a === 0;
  paintStatic();
  showEnd();
}
// Changes the page above where you're looking without moving what you're looking at.
function keepAnchor(anchor, fn) {
  const y0 = anchor ? anchor.getBoundingClientRect().top : 0;
  fn();
  if (anchor && document.contains(anchor)) window.scrollBy(0, anchor.getBoundingClientRect().top - y0);
}
function lvGrow(dir) {
  const M = PL.M, box = $('#paras');
  if (!box || !M) return;
  const P = M.doc.paras;
  if (dir < 0) {
    if (LV.a <= 0) return;
    let a = LV.a, ch = 0;
    while (a > 0 && ch < 20000) { a--; ch += P[a].length; }
    const html = [];
    for (let p = a; p < LV.a; p++) html.push(paraHtml(p));
    keepAnchor(box.firstElementChild, () => {
      box.insertAdjacentHTML('afterbegin', html.join(''));
      LV.a = a;
      $('#doc-intro').hidden = a > 0;
      $('#more-up').hidden = a === 0;
    });
    lvTrim(1);
  } else {
    if (LV.b >= P.length) return;
    let b = LV.b, ch = 0;
    while (b < P.length && ch < 20000) { ch += P[b].length; b++; }
    const html = [];
    for (let p = LV.b; p < b; p++) html.push(paraHtml(p));
    box.insertAdjacentHTML('beforeend', html.join(''));
    LV.b = b;
    lvTrim(-1);
    showEnd();
  }
  paintStatic();
  if (LV.painted >= 0 && !paraEl(LV.painted)) LV.painted = -1;
}
// Keeps the page light: paragraphs far from where you are drop off the other end.
function lvTrim(side) {
  const M = PL.M, P = M.doc.paras, box = $('#paras');
  let total = 0;
  for (let p = LV.a; p < LV.b; p++) total += P[p].length;
  const cur = M.tp[clamp(PL.i, 0, M.n - 1)];
  if (side < 0) {
    let k = 0;
    while (total > WIN * 4 && LV.b - (LV.a + k) > 20 && cur - (LV.a + k) >= 40) { total -= P[LV.a + k].length; k++; }
    if (!k) return;
    keepAnchor(box.children[k], () => {
      for (let j = 0; j < k; j++) box.firstElementChild.remove();
      LV.a += k;
      $('#doc-intro').hidden = true;
      $('#more-up').hidden = false;
    });
  } else {
    while (total > WIN * 4 && LV.b - LV.a > 20 && LV.b - cur >= 40) { total -= P[LV.b - 1].length; box.lastElementChild.remove(); LV.b--; }
  }
}
function ensureShown(p) {
  if (p >= LV.a && p < LV.b) return;
  if (p >= LV.b && p < LV.b + 40) { while (p >= LV.b && LV.b < PL.M.doc.paras.length) lvGrow(1); if (p < LV.b) return; }
  lvRender(p);
}
// Highlights that stay put: your notes, what's being skipped, search results.
function paintStatic() {
  const M = PL.M;
  if (!M || !LV.on) return;
  const layers = new Map(); // fallback: paragraph -> [[s, e, cls]]
  const push = (p, s, e, name) => { if (HLAPI) return textRange(p, s, e); if (!layers.has(p)) layers.set(p, []); layers.get(p).push([s, e, name]); return null; };
  const notes = { gold: [], sage: [], rose: [], sky: [] };
  for (const n of S.notes) {
    if (n.doc !== PL.id || n.b > M.n) continue;
    const p0 = M.tp[n.a], p1 = M.tp[n.b - 1];
    for (let p = Math.max(p0, LV.a); p <= Math.min(p1, LV.b - 1); p++) {
      const r = push(p, p === p0 ? M.ts[n.a] : 0, p === p1 ? M.te[n.b - 1] : M.doc.paras[p].length, `n-${n.color}`);
      if (r) notes[n.color].push(r);
    }
  }
  const skips = [];
  for (let p = LV.a; p < LV.b; p++) for (const [s, e] of skipRanges(M, p)) { const r = push(p, s, e, 'skip'); if (r) skips.push(r); }
  const finds = [], cur = [];
  if (LV.find) LV.find.forEach((h, k) => { if (h.p >= LV.a && h.p < LV.b) { const r = push(h.p, h.s, h.e, k === LV.findCur ? 'findc' : 'find'); if (r) (k === LV.findCur ? cur : finds).push(r); } });
  if (HLAPI) {
    for (const c of NOTE_COLORS) hlSet(`ly-n-${c}`, notes[c]);
    hlSet('ly-skip', skips);
    hlSet('ly-find', finds);
    hlSet('ly-findc', cur);
  } else {
    LV.layers = layers;
    for (let p = LV.a; p < LV.b; p++) { const el = paraEl(p); if (el && (layers.has(p) || el.childElementCount)) paintPara(p); }
  }
}
// Without the browser's highlight feature (older iPhones), the paragraph is drawn in marked pieces.
function paintPara(p, extra) {
  const el = paraEl(p);
  if (!el) return;
  const t = PL.M.doc.paras[p];
  const ls = ((LV.layers && LV.layers.get(p)) || []).concat(extra || []);
  if (!ls.length) { el.textContent = t; return; }
  const cuts = new Set([0, t.length]);
  for (const [s, e] of ls) { cuts.add(clamp(s, 0, t.length)); cuts.add(clamp(e, 0, t.length)); }
  const pts = Array.from(cuts).sort((x, y) => x - y);
  let html = '';
  for (let k = 0; k < pts.length - 1; k++) {
    const s = pts[k], e = pts[k + 1];
    if (e <= s) continue;
    const cls = ls.filter(l => l[0] <= s && l[1] >= e).map(l => `f-${l[2]}`);
    html += cls.length ? `<span class="${cls.join(' ')}">${esc(t.slice(s, e))}</span>` : esc(t.slice(s, e));
  }
  el.innerHTML = html;
}
// The sentence and word being read.
function paintNow(scroll) {
  const M = PL.M;
  if (!M || !LV.on || !M.n) return;
  const i = clamp(PL.i, 0, M.n - 1);
  const p = M.tp[i];
  ensureShown(p);
  const [sa, sb] = sentenceRange(M, sentenceOf(M, i));
  const st = S.prefs.hl;
  const sent = st === 'both' || st === 'sentence', word = st === 'both' || st === 'word';
  if (HLAPI) {
    hlSet('ly-sent', sent ? [textRange(p, M.ts[sa], M.te[sb - 1])] : []);
    hlSet('ly-word', word ? [textRange(p, M.ts[i], M.te[i])] : []);
  } else {
    if (LV.painted >= 0 && LV.painted !== p) paintPara(LV.painted);
    paintPara(p, [].concat(sent ? [[M.ts[sa], M.te[sb - 1], 'sent']] : [], word ? [[M.ts[i], M.te[i], 'word']] : []));
  }
  LV.painted = p;
  if (S.prefs.view === 'player') paintNowCard();
  else autoScroll(scroll);
  plWhere();
  plProgress();
}
function wordRect() {
  const M = PL.M;
  if (!M) return null;
  const r = textRange(M.tp[PL.i], M.ts[PL.i], M.te[PL.i]);
  if (!r) return null;
  const rs = r.getClientRects();
  return rs.length ? rs[0] : r.getBoundingClientRect();
}
const barH = sel => { const el = $(sel); return el ? el.getBoundingClientRect().height : 0; };
function autoScroll(force) {
  if (!LV.on) return;
  if (!force && (!S.prefs.autoScroll || LV.userScroll)) { updatePill(); return; }
  const r = wordRect();
  if (!r) { updatePill(); return; }
  const top = barH('.lis-top') + 12, bottom = window.innerHeight - barH('#player') - 20;
  if (r.top < top || r.bottom > bottom) {
    const y = window.scrollY + r.top - Math.max(top + 10, (window.innerHeight - barH('#player')) * 0.3);
    LV.progAt = Date.now();
    window.scrollTo({ top: Math.max(0, y), behavior: force || reduceMotion() || Math.abs(r.top - top) > window.innerHeight * 2 ? 'auto' : 'smooth' });
  }
  updatePill();
}
function updatePill() {
  const pill = $('#jump-pill');
  if (!pill) return;
  let off = false;
  if (LV.userScroll && S.prefs.view !== 'player') {
    const r = wordRect();
    off = !r || r.bottom < barH('.lis-top') || r.top > window.innerHeight - barH('#player');
  }
  pill.hidden = !off;
}
function plWhere() {
  const el = $('#lis-where');
  const M = PL.M;
  if (!el || !M) return;
  let t;
  if (PL.segs) { const k = PL.segs.findIndex(([, b]) => PL.i < b); t = `Key points · ${Math.max(1, k + 1)} of ${PL.segs.length}`; }
  else if (M.pages) { const k = pageOf(M, PL.i); const lab = M.pages.pl[k]; t = `Page ${lab && lab !== String(k + 1) ? `${lab} (${k + 1} of ${M.pages.pw.length})` : `${k + 1} of ${M.pages.pw.length}`}`; }
  else { const c = chapterOf(M, PL.i); t = c >= 0 && M.chapters.length > 1 ? M.chapters[c].t : `${Math.floor(PL.i / Math.max(1, M.n - 1) * 100)}%`; }
  const sl = PL.sleepAt ? ` · ${icon('moon', 'xs')}${Math.max(1, Math.ceil((PL.sleepAt - Date.now()) / 60000))} min` : PL.sleepEnd > 0 ? ` · ${icon('moon', 'xs')}chapter end` : '';
  el.innerHTML = esc(t) + sl;
}
function plProgress() {
  const M = PL.M;
  if (!M) return;
  const wpm = Math.max(60, wpmNow());
  const el = $('#t-el'), left = $('#t-left'), sc = $('#scrub');
  if (el) el.textContent = fmtClock(PL.i / wpm * 60000);
  if (left) left.textContent = `−${fmtClock((M.n - 1 - PL.i) / wpm * 60000)}`;
  if (sc && !LV.scrubbing) { sc.value = String(Math.round(PL.i / Math.max(1, M.n - 1) * 1000)); sc.style.setProperty('--v', `${(PL.i / Math.max(1, M.n - 1) * 100).toFixed(2)}%`); }
}
// "Player" view: the cover, and the sentence being read, large.
function paintNowCard() {
  const M = PL.M, box = $('#now-sent');
  if (!box || !M) return;
  const i = PL.i, [sa, sb] = sentenceRange(M, sentenceOf(M, i));
  box.innerHTML = `${esc(spanText(M, sa, i))} <mark class="now-w">${esc(wordAt(M, i))}</mark> ${esc(spanText(M, i + 1, sb))}`;
  const c = chapterOf(M, i), lab = $('#now-chap');
  if (lab) lab.textContent = c >= 0 && M.chapters.length > 1 ? M.chapters[c].t : PL.it ? PL.it.author || SRC_LABEL[PL.it.src] : '';
}
function plUi(light) {
  const play = $('#btn-play');
  if (play) {
    play.disabled = !PL.M;
    play.innerHTML = icon(PL.playing ? 'pause' : 'play');
    play.setAttribute('aria-label', PL.playing ? 'Pause' : 'Play');
    play.classList.toggle('on', PL.playing);
  }
  if (!light) {
    const sp = $('#btn-speed');
    if (sp) sp.textContent = fmtX(S.prefs.speed);
    const vb = $('#voice-btn');
    if (vb) { const v = PL.voice || plVoice(); vb.innerHTML = voiceAvatar(v); vb.setAttribute('aria-label', v ? `Voice: ${v.name}` : 'Choose a voice'); }
    updateBmBtn();
    plWhere();
    plProgress();
  }
  updateMini(light);
}
const voiceAvatar = v => (v ? `<span class="av-wrap"><span class="avatar" style="--h:${hashStr(v.name) % 360}">${esc(v.name.slice(0, 1))}</span><span class="av-lang">${esc(v.region || v.base.toUpperCase())}</span></span>` : `<span class="av-wrap"><span class="avatar">${icon('voice')}</span></span>`);
function updateBmBtn() {
  const b = $('#lis-bm');
  if (!b || !PL.M) return;
  const on = !!bmHere();
  b.setAttribute('aria-pressed', String(on));
  b.innerHTML = icon(on ? 'bookmark-on' : 'bookmark');
  b.setAttribute('aria-label', on ? 'Remove bookmark' : 'Bookmark this spot');
}
const bmHere = () => { const M = PL.M, s = sentenceOf(M, PL.i); return S.bms.find(b => b.doc === PL.id && b.i < M.n && sentenceOf(M, b.i) === s) || null; };
function toggleBookmark() {
  const M = PL.M;
  if (!M) return;
  const had = bmHere();
  if (had) {
    S.bms = S.bms.filter(b => b !== had);
    save();
    updateBmBtn();
    toast('Bookmark removed', { undo: () => { S.bms.push(had); save(); updateBmBtn(); } });
    return;
  }
  const [sa, sb] = sentenceRange(M, sentenceOf(M, PL.i));
  S.bms.push({ id: uid(), doc: PL.id, i: sa, text: spanText(M, sa, Math.min(sb, sa + 30)).slice(0, 300), at: Date.now() });
  save();
  updateBmBtn();
  buzz();
  toast(`${icon('bookmark-on', 'sm')}Bookmarked`);
}
function showEnd() {
  const el = $('#doc-end');
  if (!el || !PL.M) return;
  const atEnd = LV.b >= PL.M.doc.paras.length;
  el.hidden = !atEnd;
  if (!atEnd) return;
  const it = PL.it;
  el.innerHTML = `${typeof ART !== 'undefined' ? ART.endMark() : ''}<p class="end-t">${it && it.finished ? `Finished ${fmtDate(it.finished)}` : 'The end'}</p>
    ${it && it.heard ? `<p class="muted small">You’ve listened to ${fmtK(it.heard)} words of this in ${fmtDur(it.ms)}.</p>` : ''}
    <div class="end-btns"><button type="button" class="btn outline small" data-act="restart">${icon('redo')}Start again</button><button type="button" class="btn outline small" data-act="keypoints">${icon('sparkle')}Key points</button><button type="button" class="btn outline small" data-act="quiz">${icon('quiz')}Quiz me</button></div>`;
}

/* ---------- a reminder of where you were ---------- */
function showRecap(it) {
  const M = PL.M, box = $('#recap-card');
  if (!box || !M || PL.playing || !it.pos || it.pos < 40 || it.finished) return;
  if (!it.opened || Date.now() - it.opened < 6 * 3600e3) return;
  const s = sentenceOf(M, it.pos);
  const a = M.sent[Math.max(0, s - 2)];
  let text = spanText(M, a, it.pos);
  if (text.split(' ').length > 70) text = '…' + text.split(' ').slice(-70).join(' ');
  if (!text.trim()) return;
  const back = Math.max(0, it.pos - Math.round(wpmNow()));
  box.innerHTML = `<div class="recap"><div class="recap-h"><b>${icon('clock', 'sm')}Last time, ${esc(ago(it.opened))}</b><button type="button" class="icon-btn small" data-act="recapx" aria-label="Close">${icon('close')}</button></div>
    <p>${esc(text)}</p><button type="button" class="btn outline small" data-act="recapgo" data-i="${back}">${icon('back10')}Replay the last minute</button></div>`;
  box.hidden = false;
}
function hideRecap() { const b = $('#recap-card'); if (b) { b.hidden = true; b.innerHTML = ''; } }

/* ---------- choosing text: highlight it, add a note, listen from there, copy ---------- */
let SEL_T = 0;
function onSelChange() {
  clearTimeout(SEL_T);
  SEL_T = setTimeout(() => {
    if (!LV.on) return;
    const bar = $('#sel-bar');
    if (!bar) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { if (Date.now() - LV.selLock > 700) { bar.hidden = true; LV.sel = null; } return; }
    const r = sel.getRangeAt(0);
    const e1 = paraOf(r.startContainer), e2 = paraOf(r.endContainer);
    if (!e1 || !e2) { bar.hidden = true; LV.sel = null; return; }
    const M = PL.M;
    const a = tokenAt(M, +e1.dataset.p, offsetIn(e1, r.startContainer, r.startOffset));
    const b = tokenAt(M, +e2.dataset.p, Math.max(0, offsetIn(e2, r.endContainer, r.endOffset) - 1)) + 1;
    if (b <= a) { bar.hidden = true; LV.sel = null; return; }
    LV.sel = { a, b };
    bar.hidden = false;
  }, 120);
}
function clearSel() { try { window.getSelection().removeAllRanges(); } catch (e) { /* none */ } LV.sel = null; const b = $('#sel-bar'); if (b) b.hidden = true; }
function addNote(a, b, color) {
  const M = PL.M;
  const n = { id: uid(), doc: PL.id, a, b, text: spanText(M, a, b).slice(0, 4000), color, note: '', at: Date.now() };
  S.notes.push(n);
  save();
  paintStatic();
  buzz();
  return n;
}

/* ---------- the view ---------- */
VIEWS.listen = {
  title: 'Listening', stage: true, tab: 'library',
  render(param) {
    const id = param.split('/')[0];
    const it = itemById(id);
    if (!it) return `<div class="pad-top">${empty('nest', 'That isn’t in your library', 'It may have been removed.', '<a class="btn primary" href="#/library">Go to your library</a>')}</div>`;
    const sk = S.prefs.skipSecs;
    return `<div class="lis" data-mode="${S.prefs.view}">
      <header class="lis-top"><button type="button" class="icon-btn" data-act="close" aria-label="Back to your library">${icon('chev-d')}</button>
        <div class="lis-title"><b>${esc(it.title)}</b><small id="lis-where">&nbsp;</small></div>
        <button type="button" class="icon-btn" data-act="bookmark" id="lis-bm" aria-pressed="false" aria-label="Bookmark this spot">${icon('bookmark')}</button>
        <button type="button" class="icon-btn" data-act="tools" aria-label="Contents, notes and more">${icon('list')}</button></header>
      <article class="reading" id="reading" lang="${esc(it.lang || 'en')}">
        <div class="doc-intro" id="doc-intro"><p class="eyebrow">${esc(SRC_LABEL[it.src] || '')}</p><h1 class="doc-title">${esc(it.title)}</h1>${it.author ? `<p class="doc-author">${esc(it.author)}</p>` : ''}<p class="doc-meta" id="doc-meta">${fmtInt(it.words)} words</p></div>
        <p class="more-up" id="more-up" hidden>${icon('chev-u', 'sm')}Scroll up for earlier text</p>
        <div id="paras" class="paras" aria-busy="true"><p class="loading">Opening…</p></div>
        <div class="doc-end" id="doc-end" hidden></div>
      </article>
      <section class="now-card" id="now-card">${coverHtml(it, 'huge')}<p class="now-chap" id="now-chap"></p><p class="now-sent" id="now-sent" aria-live="off"></p></section>
      <div class="recap-card" id="recap-card" hidden></div>
      <button type="button" class="jump-pill" id="jump-pill" data-act="jump" hidden>${icon('target', 'sm')}Back to the voice</button>
      <div class="sel-bar" id="sel-bar" role="toolbar" aria-label="Chosen text" hidden>
        <div class="sel-colors">${NOTE_COLORS.map(c => `<button type="button" class="dot c-${c}" data-act="hl" data-c="${c}" aria-label="Highlight in ${c}"></button>`).join('')}</div>
        <button type="button" class="sel-btn" data-act="selnote">${icon('note')}<span>Note</span></button>
        <button type="button" class="sel-btn" data-act="selplay">${icon('play')}<span>Listen</span></button>
        <button type="button" class="sel-btn" data-act="selcopy">${icon('copy')}<span>Copy</span></button></div>
      <footer class="player" id="player">
        <div class="scrub-row"><span class="t num" id="t-el">0:00</span><input type="range" id="scrub" min="0" max="1000" step="1" value="0" aria-label="Where you are in the text"><span class="t num right" id="t-left">−0:00</span></div>
        <div class="ctrls">
          <button type="button" class="voice-btn" data-act="voice" id="voice-btn" aria-label="Voice">${voiceAvatar(null)}</button>
          <button type="button" class="skip-btn" data-act="back" aria-label="${sk ? `Back ${sk} seconds` : 'Previous sentence'}">${icon(sk ? 'rew' : 'prev')}${sk ? `<span class="skip-n">${sk}</span>` : ''}</button>
          <button type="button" class="play-btn" data-act="play" id="btn-play" aria-label="Play" disabled>${icon('play')}</button>
          <button type="button" class="skip-btn" data-act="fwd" aria-label="${sk ? `Forward ${sk} seconds` : 'Next sentence'}">${icon(sk ? 'ffw' : 'next')}${sk ? `<span class="skip-n">${sk}</span>` : ''}</button>
          <button type="button" class="speed-btn" data-act="speed" id="btn-speed" aria-label="Speed">${fmtX(S.prefs.speed)}</button>
        </div></footer>
    </div>`;
  },
  after(view, param) {
    const [id, at] = param.split('/');
    const it = itemById(id);
    if (!it) return null;
    LV.on = true;
    LV.userScroll = false;
    LV.find = null;
    LV.findCur = -1;
    LV.painted = -1;
    LV.layers = null;
    let alive = true;
    const opened = it.opened;
    (async () => {
      const M = await loadModel(id);
      if (!alive) return;
      const box = $('#paras');
      if (!M) { box.innerHTML = '<p class="muted">Couldn’t open this text: it isn’t on this phone any more. Remove it from your library and add it again.</p>'; return; }
      plSetDoc(id, M);
      if (at !== undefined && at !== '' && isFinite(+at)) {
        // From a note or bookmark: go there (the voice too, if this text is playing; it also ends "key points only").
        // The spot is used once and taken out of the address, so going Back to this screen doesn't jump there again.
        plJump(+at, undefined, true);
        try { history.replaceState(null, '', `#/listen/${encodeURIComponent(id)}`); } catch (e) { /* not allowed here */ }
      }
      it.opened = Date.now();
      save();
      box.removeAttribute('aria-busy');
      lvRender(M.tp[clamp(PL.i, 0, M.n - 1)]);
      const meta = $('#doc-meta');
      if (meta) meta.textContent = `${fmtInt(M.n)} words · about ${fmtDur(M.n / Math.max(60, wpmNow()) * 60000)} at ${fmtX(S.prefs.speed)}${M.chapters.length > 1 ? ` · ${plural(M.chapters.length, 'chapter')}` : ''}`;
      paintNow(true);
      plUi();
      if (at !== undefined && at !== '') { LV.userScroll = false; autoScroll(true); }
      showRecap(Object.assign({}, it, { opened }));
      if (PL.autoplay === id) { PL.autoplay = ''; plPlay(); }
      else if (PL.endShown) showEnd();
      if (S.prefs.view === 'player') paintNowCard();
    })();
    // Scrolling yourself pauses following the voice; "Back to the voice" picks it up again.
    const onTouch = () => { LV.touching = true; LV.userScroll = true; };
    const onTouchEnd = () => { LV.touching = false; LV.scrollT = Date.now(); };
    const onWheel = () => { LV.userScroll = true; LV.scrollT = Date.now(); };
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!PL.M || S.prefs.view === 'player') return;
        if (window.scrollY < 1400) lvGrow(-1);
        if (document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) < 1600) lvGrow(1);
        if (LV.userScroll && !LV.touching && Date.now() - LV.scrollT > 1200) { const r = wordRect(); if (r && r.top > barH('.lis-top') && r.bottom < window.innerHeight - barH('#player')) LV.userScroll = false; }
        updatePill();
      });
    };
    const onTap = e => {
      if (!PL.M || e.target.closest('a,button')) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      let node = null, off = 0;
      if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(e.clientX, e.clientY); if (c) { node = c.offsetNode; off = c.offset; } }
      else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); if (r) { node = r.startContainer; off = r.startOffset; } }
      const el = paraOf(node);
      if (!el) return;
      const i = tokenAt(PL.M, +el.dataset.p, offsetIn(el, node, off));
      const n = S.notes.find(x => x.doc === PL.id && i >= x.a && i < x.b);
      if (n) { openNote(n); return; }
      plJump(i, S.prefs.tapPlay ? true : PL.playing, true);
    };
    const onKey = e => {
      if (e.defaultPrevented || SHEET || $('#onboard-root').innerHTML || e.target.closest('input,textarea,select')) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); plToggle(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); skipBy(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); skipBy(1); }
      else if (e.key === 'ArrowUp' && e.altKey) { e.preventDefault(); setSpeed(S.prefs.speed + 0.1); }
      else if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); setSpeed(S.prefs.speed - 0.1); }
      else if (e.key === 'b') toggleBookmark();
      else if (e.key === 'Escape') closeListen();
    };
    const scrub = $('#scrub');
    const scrubAt = () => { const M = PL.M; return M ? Math.round(+scrub.value / 1000 * (M.n - 1)) : 0; };
    const onScrubInput = () => {
      if (!PL.M) return;
      LV.scrubbing = true;
      const M = PL.M, i = scrubAt();
      scrub.style.setProperty('--v', `${(+scrub.value / 10).toFixed(1)}%`);
      const c = chapterOf(M, i), k = pageOf(M, i);
      $('#lis-where').textContent = M.pages ? `Page ${M.pages.pl[k] || k + 1}` : c >= 0 && M.chapters.length > 1 ? M.chapters[c].t : `${Math.round(+scrub.value / 10)}%`;
      $('#t-el').textContent = fmtClock(i / Math.max(60, wpmNow()) * 60000);
    };
    const onScrubDone = () => { if (!PL.M) return; LV.scrubbing = false; const M = PL.M, i = scrubAt(); plJump(M.sent[sentenceOf(M, i)], undefined, true); };
    const tapBox = $('#reading');
    window.addEventListener('touchstart', onTouch, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKey);
    document.addEventListener('selectionchange', onSelChange);
    tapBox.addEventListener('click', onTap);
    scrub.addEventListener('input', onScrubInput);
    scrub.addEventListener('change', onScrubDone);
    const selBar = $('#sel-bar');
    const lock = () => { LV.selLock = Date.now(); };
    selBar.addEventListener('pointerdown', lock);
    selBar.addEventListener('touchstart', lock, { passive: true });
    const tick = setInterval(() => { if (PL.sleepAt || PL.sleepEnd > 0) plWhere(); }, 20000);
    return () => {
      alive = false;
      LV.on = false;
      clearInterval(tick);
      window.removeEventListener('touchstart', onTouch);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('selectionchange', onSelChange);
      if (HLAPI) for (const h of Object.values(HLS)) h.clear();
      if (PL.it) { PL.it.pos = clamp(PL.i, 0, PL.M ? PL.M.n - 1 : 0); save(); }
    };
  },
  act: {
    close: () => closeListen(),
    play: () => plToggle(),
    back: () => skipBy(-1),
    fwd: () => skipBy(1),
    speed: () => openSpeed(),
    voice: () => openVoices(),
    tools: () => openTools(),
    bookmark: () => toggleBookmark(),
    jump: () => { LV.userScroll = false; autoScroll(true); },
    restart: () => { if (PL.it) PL.it.finished = 0; plJump(0, true, true); },
    keypoints: () => openKeyPoints(),
    quiz: () => openQuiz(),
    recapx: () => hideRecap(),
    recapgo: a => { hideRecap(); plJump(+a.dataset.i, true, true); },
    hl: a => { if (!LV.sel) return; const { a: x, b: y } = LV.sel; clearSel(); const n = addNote(x, y, a.dataset.c); toast(`${icon('highlight', 'sm')}Highlighted`, { action: { label: 'Add a note', fn: () => openNote(n) } }); },
    selnote: () => { if (!LV.sel) return; const { a: x, b: y } = LV.sel; clearSel(); openNote(addNote(x, y, 'gold'), true); },
    selplay: () => { if (!LV.sel) return; const x = LV.sel.a; clearSel(); plJump(x, true, true); },
    selcopy: async () => {
      if (!LV.sel) return;
      const t = spanText(PL.M, LV.sel.a, LV.sel.b);
      clearSel();
      try { await navigator.clipboard.writeText(t); toast(`${icon('check', 'sm')}Copied`); } catch (e) { toast('Couldn’t copy. Use the iPhone’s own Copy instead.'); }
    },
  },
};
function closeListen() {
  const back = UI.prevHash && !/^#\/listen/.test(UI.prevHash) ? UI.prevHash : '#/library';
  go(back);
}
function openListen(id, opts = {}) {
  if (opts.play) { unlockSpeech(); PL.autoplay = id; }
  go(`#/listen/${id}${opts.at !== undefined ? `/${opts.at}` : ''}`);
}
function setSpeed(x) {
  const v = PL.voice || plVoice() || mainVoice();
  const top = v ? Math.max(3, Math.ceil(maxX(v.uri) * 10) / 10) : 3;
  x = Math.round(clamp(x, 0.5, Math.min(4, top)) * 10) / 10;
  if (x === S.prefs.speed) return;
  S.prefs.speed = x;
  save();
  narrSetX(x);
  // Changing speed restarts the voice from the word it's on, after a moment (so dragging doesn't stutter).
  if (PL.playing) { clearTimeout(setSpeed.t); setSpeed.t = setTimeout(() => { if (PL.playing) plJump(PL.i, true); }, 450); }
  plUi();
}

/* ---------- the mini player, on every other screen while something's playing ---------- */
let MINI_T = 0;
function updateMini(light) {
  const root = $('#mini-root');
  if (!root) return;
  const it = PL.id ? itemById(PL.id) : null;
  const show = !!(it && PL.M && PL.recent && UI.cur !== 'listen');
  document.body.classList.toggle('has-mini', show);
  if (!show) { if (root.innerHTML) root.innerHTML = ''; return; }
  if (light && Date.now() - MINI_T < 400) return;
  MINI_T = Date.now();
  const M = PL.M;
  const [sa, sb] = sentenceRange(M, sentenceOf(M, clamp(PL.i, 0, M.n - 1)));
  const p = PL.i / Math.max(1, M.n - 1);
  if (root.dataset.id !== PL.id || !root.firstElementChild) {
    root.dataset.id = PL.id;
    root.innerHTML = `<div class="mini" role="region" aria-label="Now listening"><a class="mini-main" href="#/listen/${esc(PL.id)}">${coverHtml(it, 'tiny')}<span class="mini-txt"><b>${esc(it.title)}</b><small id="mini-sent"></small></span></a>
      <button type="button" class="mini-play" id="mini-play" aria-label="Play">${icon('play')}</button><button type="button" class="icon-btn small" id="mini-x" aria-label="Close the player">${icon('close')}</button><span class="mini-prog" aria-hidden="true"><i id="mini-bar"></i></span></div>`;
    $('#mini-play', root).addEventListener('click', () => plToggle());
    $('#mini-x', root).addEventListener('click', () => { plPause(); PL.recent = false; updateMini(); });
    fillCovers(root);
  }
  const s = $('#mini-sent', root);
  if (s) s.textContent = spanText(M, sa, Math.min(sb, sa + 24));
  const b = $('#mini-play', root);
  if (b) { b.innerHTML = icon(PL.playing ? 'pause' : 'play'); b.setAttribute('aria-label', PL.playing ? 'Pause' : 'Play'); }
  const bar = $('#mini-bar', root);
  if (bar) bar.style.transform = `scaleX(${p.toFixed(4)})`;
}

/* ---------- pocket mode: a black screen (it uses next to no battery) that stays on so the voice keeps going ---------- */
function pocketOn() {
  const root = $('#pocket-root');
  if (!root) return;
  closeSheet(true);
  root.innerHTML = `<div class="pocket" role="dialog" aria-label="Pocket mode" tabindex="-1"><p class="pk-title">${esc(PL.it ? PL.it.title : '')}</p><p class="pk-hint">Double-tap anywhere to wake the screen</p></div>`;
  document.body.classList.add('pocketed');
  wakeOn();
  const el = $('.pocket', root);
  let last = 0;
  el.addEventListener('pointerup', () => { const t = Date.now(); if (t - last < 400) pocketOff(); last = t; });
  el.addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Enter') pocketOff(); });
  el.focus();
}
function pocketOff() {
  const root = $('#pocket-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('pocketed');
  if (!PL.playing || !S.prefs.keepAwake) wakeOff();
}

/* ---------- lock-screen listening (an experiment): a silent sound keeps the page awake, with lock-screen controls ---------- */
const LOCK = { audio: null };
function silentWav() {
  const n = 8000, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, s) => { for (let k = 0; k < s.length; k++) v.setUint8(o + k, s.charCodeAt(k)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  for (let k = 0; k < n; k++) v.setUint8(44 + k, 128);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function lockAudioOn() {
  if (!S.prefs.lockScreen) return;
  try {
    if (!LOCK.audio) { LOCK.audio = new Audio(silentWav()); LOCK.audio.loop = true; }
    const p = LOCK.audio.play();
    if (p && p.catch) p.catch(() => {});
    if ('mediaSession' in navigator && typeof MediaMetadata === 'function' && PL.it) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: PL.it.title, artist: PL.voice ? `Read by ${PL.voice.name}` : 'Lyrebird', album: 'Lyrebird', artwork: [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] });
      const h = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (e) { /* not supported */ } };
      h('play', () => plPlay());
      h('pause', () => plPause());
      h('seekbackward', () => skipBy(-1));
      h('seekforward', () => skipBy(1));
      h('previoustrack', () => { const M = PL.M; if (M) { const s = sentenceOf(M, PL.i); plJump(M.sent[Math.max(0, s - 1)]); } });
      h('nexttrack', () => { const M = PL.M; if (M) { const s = sentenceOf(M, PL.i); plJump(M.sent[Math.min(M.sent.length - 1, s + 1)]); } });
      navigator.mediaSession.playbackState = 'playing';
    }
  } catch (e) { /* not available */ }
}
function lockAudioOff() {
  try { if (LOCK.audio) LOCK.audio.pause(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; } catch (e) { /* ignore */ }
}
