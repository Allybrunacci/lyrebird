/* Lyrebird — core: helpers, saved state, the document store, router, sheets, toasts, screen wake lock */
'use strict';

const APP_VERSION = '1.0.1';
const STORE_KEY = 'lyrebird:v1';

/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const sum = a => a.reduce((t, n) => t + n, 0);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const dict = () => Object.create(null);
const fmtInt = n => Math.round(n).toLocaleString('en-AU');
const plural = (n, one, many) => `${fmtInt(n)} ${Math.round(n) === 1 ? one : many || one + 's'}`;
const fmtK = n => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}m` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
const icon = (id, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = () => !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone);
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const fmtX = x => `${(Math.round(x * 10) / 10).toFixed(1)}×`;

/* ---------- dates: a listening day starts at 4 am ---------- */
const pad = n => String(n).padStart(2, '0');
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dkey(d); };
const isKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
const dayKey = ts => dkey(new Date(ts - (S.prefs.dayStart || 0) * 3600e3));
const todayKey = () => dayKey(Date.now());
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = k => { const d = fromKey(k); return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`; };
const fmtDate = ts => { const d = new Date(ts); return `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`; };
// "under a minute", "12 min", "2 h 5 min"
function fmtDur(ms) {
  const m = Math.round(ms / 60000);
  if (ms < 45000) return 'under a minute';
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
// A clock: 4:05 or 1:02:09
function fmtClock(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 7 ? `${d} day${d === 1 ? '' : 's'} ago` : fmtDate(ts);
}

/* ---------- saved state (settings, library list, progress, notes). Document text lives in IndexedDB. ---------- */
const THEMES = ['auto', 'light', 'sepia', 'dark'];
const FONTS = ['serif', 'sans', 'hyper', 'dyslexic'];
const LINE_H = ['normal', 'relaxed', 'loose'];
const HL_COLORS = ['gold', 'sage', 'rose', 'sky'];
const NOTE_COLORS = ['gold', 'sage', 'rose', 'sky'];
const HL_STYLES = ['both', 'word', 'sentence', 'none'];
const PARA_PAUSE = ['none', 'short', 'long'];
const SKIP_KEYS = ['cite', 'foot', 'url', 'email', 'brack', 'paren'];
const SOURCES = ['paste', 'type', 'scan', 'photo', 'web', 'article', 'wiki', 'pdf', 'epub', 'docx', 'odt', 'rtf', 'txt', 'md', 'html', 'classic', 'sample'];
const ID_RE = /^[a-z0-9_-]{1,40}$/i;
function freshState() {
  return {
    v: 1, created: Date.now(), onboarded: false,
    prefs: {
      theme: 'auto', font: 'serif', size: 1, lineH: 'relaxed', hl: 'both', hlColor: 'gold', autoScroll: true, tapPlay: true, view: 'text',
      speed: 1.2, autoSpeed: false, autoEvery: 600, autoStep: 0.1, autoMax: 2,
      voiceURI: '', voiceByLang: dict(), favVoices: [], matchLang: true, allLangs: false, novelty: false,
      skipSecs: 10, paraPause: 'short',
      skip: { cite: true, foot: true, url: true, email: false, brack: false, paren: false },
      pron: [], keepAwake: true, lockScreen: false, goalMin: 20, dayStart: 4, sleepLast: 15,
    },
    lib: [], folders: [], notes: [], bms: [], days: dict(), cal: dict(), vu: dict(), hide: {}, savedAt: 0,
  };
}
const obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const arr = x => (Array.isArray(x) ? x : []);
const str = (x, n) => String(x == null ? '' : x).slice(0, n);
const num = (x, lo, hi, d) => (isFinite(+x) && x !== null && x !== '' && x !== true && x !== false ? clamp(+x, lo, hi) : d);
const pick = (x, list, d) => (list.includes(x) ? x : d);
const safeUrl = u => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u).slice(0, 500) : '');
const cleanLang = l => (/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(String(l || '')) ? String(l) : '');
function cleanItem(x) {
  x = obj(x);
  if (!ID_RE.test(String(x.id || ''))) return null;
  return {
    id: String(x.id), title: str(x.title, 200).trim() || 'Untitled', author: str(x.author, 120).trim(),
    src: pick(x.src, SOURCES, 'paste'), words: Math.round(num(x.words, 0, 5e6, 0)), created: num(x.created, 0, 9e15, Date.now()),
    opened: num(x.opened, 0, 9e15, 0), pos: Math.round(num(x.pos, 0, 5e6, 0)), finished: num(x.finished, 0, 9e15, 0),
    color: Math.round(num(x.color, 0, 359, hashStr(String(x.title || x.id)) % 360)), cover: !!x.cover, url: safeUrl(x.url),
    lic: str(x.lic, 60), folder: ID_RE.test(String(x.folder || '')) ? String(x.folder) : '', lang: cleanLang(x.lang),
    heads: Math.round(num(x.heads, 0, 1e5, 0)), pages: Math.round(num(x.pages, 0, 1e5, 0)),
    ms: num(x.ms, 0, 9e12, 0), heard: Math.round(num(x.heard, 0, 1e8, 0)), book: str(x.book, 40),
  };
}
function cleanNote(h) {
  h = obj(h);
  if (!ID_RE.test(String(h.id || '')) || !ID_RE.test(String(h.doc || ''))) return null;
  const a = Math.round(num(h.a, 0, 5e6, 0)), b = Math.round(num(h.b, 0, 5e6, 0));
  if (b <= a) return null;
  return { id: String(h.id), doc: String(h.doc), a, b, text: str(h.text, 4000).trim(), color: pick(h.color, NOTE_COLORS, 'gold'), note: str(h.note, 4000), at: num(h.at, 0, 9e15, Date.now()) };
}
function cleanBm(b) {
  b = obj(b);
  if (!ID_RE.test(String(b.id || '')) || !ID_RE.test(String(b.doc || ''))) return null;
  return { id: String(b.id), doc: String(b.doc), i: Math.round(num(b.i, 0, 5e6, 0)), text: str(b.text, 300).trim(), at: num(b.at, 0, 9e15, Date.now()) };
}
function migrate(d) {
  const s = freshState();
  if (!d || typeof d !== 'object') return s;
  s.created = num(d.created, 0, 9e15, s.created);
  s.onboarded = !!d.onboarded;
  const p = obj(d.prefs), q = s.prefs;
  q.theme = pick(p.theme, THEMES, q.theme);
  q.font = pick(p.font, FONTS, q.font);
  q.size = num(p.size, 0.8, 1.8, q.size);
  q.lineH = pick(p.lineH, LINE_H, q.lineH);
  q.hl = pick(p.hl, HL_STYLES, q.hl);
  q.hlColor = pick(p.hlColor, HL_COLORS, q.hlColor);
  q.autoScroll = p.autoScroll !== false;
  q.tapPlay = p.tapPlay !== false;
  q.view = pick(p.view, ['text', 'player'], q.view);
  q.speed = Math.round(num(p.speed, 0.5, 4, q.speed) * 10) / 10;
  q.autoSpeed = !!p.autoSpeed;
  q.autoEvery = pick(+p.autoEvery, [300, 600, 1000, 2000], q.autoEvery);
  q.autoStep = pick(+p.autoStep, [0.1, 0.2], q.autoStep);
  q.autoMax = Math.round(num(p.autoMax, 1, 4, q.autoMax) * 10) / 10;
  q.voiceURI = str(p.voiceURI, 300);
  for (const [k, v] of Object.entries(obj(p.voiceByLang))) if (/^[a-z]{2,3}$/i.test(k) && typeof v === 'string') q.voiceByLang[k.toLowerCase()] = v.slice(0, 300);
  q.favVoices = arr(p.favVoices).map(x => str(x, 300)).filter(Boolean).slice(0, 40);
  q.matchLang = p.matchLang !== false;
  q.allLangs = !!p.allLangs;
  q.novelty = !!p.novelty;
  q.skipSecs = pick(+p.skipSecs, [0, 5, 10, 15, 30], q.skipSecs);
  q.paraPause = pick(p.paraPause, PARA_PAUSE, q.paraPause);
  const sk = obj(p.skip);
  for (const k of SKIP_KEYS) if (own(sk, k)) q.skip[k] = !!sk[k];
  q.pron = arr(p.pron).map(obj).map(x => ({ f: str(x.f, 60).trim(), t: str(x.t, 120).trim() })).filter(x => x.f && x.t).slice(0, 300);
  q.keepAwake = p.keepAwake !== false;
  q.lockScreen = !!p.lockScreen;
  q.goalMin = Math.round(num(p.goalMin, 5, 240, q.goalMin));
  q.dayStart = Math.round(num(p.dayStart, 0, 6, q.dayStart));
  q.sleepLast = Math.round(num(p.sleepLast, 1, 120, q.sleepLast));
  const seen = new Set();
  s.lib = arr(d.lib).map(cleanItem).filter(x => x && !seen.has(x.id) && seen.add(x.id));
  const fseen = new Set();
  s.folders = arr(d.folders).map(obj).filter(f => ID_RE.test(String(f.id || '')) && str(f.name, 60).trim() && !fseen.has(f.id) && fseen.add(f.id)).map(f => ({ id: String(f.id), name: str(f.name, 60).trim() })).slice(0, 100);
  for (const it of s.lib) if (it.folder && !fseen.has(it.folder)) it.folder = '';
  s.notes = arr(d.notes).map(cleanNote).filter(Boolean).slice(0, 20000);
  s.bms = arr(d.bms).map(cleanBm).filter(Boolean).slice(0, 5000);
  for (const [k, v] of Object.entries(obj(d.days))) if (isKey(k)) { const o = obj(v); s.days[k] = { w: Math.round(num(o.w, 0, 1e7, 0)), ms: num(o.ms, 0, 864e5, 0), m1: num(o.m1, 0, 864e6, 0) }; }
  for (const [k, v] of Object.entries(obj(d.cal))) if (k.length < 300) s.cal[k] = { k1: num(obj(v).k1, 60, 600, 180), km: num(obj(v).km, 100, 1500, 480), n: num(obj(v).n, 0, 1e6, 0) };
  for (const [k, v] of Object.entries(obj(d.vu))) if (k.length < 300) s.vu[k] = num(v, 0, 9e12, 0);
  const h = obj(d.hide);
  s.hide = { install: !!h.install, lastBackup: num(h.lastBackup, 0, 9e15, 0), voiceTip: !!h.voiceTip, safari: !!h.safari, lockInfo: !!h.lockInfo, celebrated: isKey(h.celebrated) ? h.celebrated : '' };
  s.savedAt = num(d.savedAt, 0, 9e15, 0);
  return s;
}
let S = freshState();
let SAVE_OK = true;
let NO_SAVE = false; // set while everything is being deleted, so nothing writes the old state back on the way out
function load() {
  let raw = null;
  try { raw = localStorage.getItem(STORE_KEY); } catch (e) { SAVE_OK = false; }
  if (!raw) return freshState();
  try { return migrate(JSON.parse(raw)); } catch (e) {
    try { localStorage.setItem(`${STORE_KEY}:unreadable-${Date.now()}`, raw); } catch (_) { /* full */ }
    return freshState();
  }
}
function save() {
  if (NO_SAVE) return false;
  S.savedAt = Date.now();
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); SAVE_OK = true; return true; } catch (e) {
    SAVE_OK = false;
    toast('Couldn’t save on this phone. Storage may be full: back up and remove some texts in Settings.', { ms: 8000, cls: 'bad' });
    return false;
  }
}
const itemById = id => S.lib.find(x => x.id === id) || null;
const dayRec = k => S.days[k] || (S.days[k] = { w: 0, ms: 0, m1: 0 });
const minsOn = k => (S.days[k] ? S.days[k].ms / 60000 : 0);
const goalMet = k => minsOn(k) >= S.prefs.goalMin;
// Days in a row you reached your listening goal. Today still counts while it's under way.
function streak() {
  let k = todayKey(), n = 0;
  if (!goalMet(k)) k = addDays(k, -1);
  while (goalMet(k)) { n++; k = addDays(k, -1); }
  return n;
}
function bestStreak() {
  const keys = Object.keys(S.days).filter(goalMet).sort();
  let best = 0, run = 0, prev = '';
  for (const k of keys) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}

/* ---------- the document store: the text of everything you add lives in IndexedDB ---------- */
const DB = { p: null };
function dbOpen() {
  if (DB.p) return DB.p;
  DB.p = new Promise((resolve, reject) => {
    let r;
    try { r = indexedDB.open('lyrebird', 1); } catch (e) { reject(e); return; }
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers');
    };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); DB.p = null; }; resolve(db); };
    r.onerror = () => { DB.p = null; reject(r.error); };
    r.onblocked = () => { DB.p = null; reject(new Error('blocked')); };
  });
  return DB.p;
}
async function dbDo(store, mode, fn) {
  const db = await dbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    let out;
    const req = fn(tx.objectStore(store));
    if (req) req.onsuccess = () => { out = req.result; };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
  });
}
const dbGet = (store, key) => dbDo(store, 'readonly', s => s.get(key));
const dbPut = (store, val, key) => dbDo(store, 'readwrite', s => (key === undefined ? s.put(val) : s.put(val, key)));
const dbDel = (store, key) => dbDo(store, 'readwrite', s => s.delete(key));
const dbClear = store => dbDo(store, 'readwrite', s => s.clear());
const dbAll = store => dbDo(store, 'readonly', s => s.getAll());
const dbKeys = store => dbDo(store, 'readonly', s => s.getAllKeys());
// Covers are kept as raw bytes: Safari won't always store pictures (Blobs) in its database, e.g. in private browsing.
async function coverPut(id, blob) { await dbPut('covers', { t: blob.type || 'image/jpeg', b: await blob.arrayBuffer() }, id); }
async function coverGet(id) {
  const v = await dbGet('covers', id);
  if (!v) return null;
  if (v instanceof Blob) return v;
  return v.b ? new Blob([v.b], { type: v.t || 'image/jpeg' }) : null;
}
// A cleaned document: paragraphs, chapter starts {p, t, h (a heading in the text), lv}, heading paragraphs (hp),
// where each PDF page starts (pages: [paragraph, character, label]) and the language.
function cleanDoc(d) {
  d = obj(d);
  if (!ID_RE.test(String(d.id || ''))) return null;
  const paras = arr(d.paras).map(p => String(p == null ? '' : p).replace(/\s+/g, ' ').trim().slice(0, 200000)).filter(p => p);
  if (!paras.length) return null;
  const heads = arr(d.heads).map(obj).filter(h => isFinite(+h.p) && +h.p >= 0 && +h.p < paras.length).map(h => {
    const o = { p: Math.round(+h.p), t: str(h.t, 200).trim() || 'Untitled', h: !!h.h };
    const lv = Math.round(num(h.lv, 1, 3, 1));
    if (lv > 1) o.lv = lv;
    return o;
  }).sort((a, b) => a.p - b.p).filter((h, k, a) => !k || h.p > a[k - 1].p);
  const hp = Array.from(new Set(arr(d.hp).map(Number).filter(p => Number.isInteger(p) && p >= 0 && p < paras.length))).sort((a, b) => a - b).slice(0, 50000);
  const out = { id: String(d.id), paras, heads, hp, lang: cleanLang(d.lang) };
  if (Array.isArray(d.pages) && d.pages.length && d.pages.length <= 20000) out.pages = d.pages.map(x => (Array.isArray(x) ? [Math.round(num(x[0], -1, paras.length - 1, -1)), Math.round(num(x[1], 0, 200000, 0)), str(x[2], 12).trim()] : [-1, 0, '']));
  return out;
}

/* ---------- toasts ---------- */
let toastTimer = null;
function toast(msg, opts = {}) {
  const root = $('#toast-root');
  if (!root) return () => {};
  clearTimeout(toastTimer);
  root.innerHTML = '';
  const action = opts.action || (opts.undo ? { label: 'Undo', fn: opts.undo } : null);
  const el = document.createElement('div');
  el.className = 'toast' + (opts.cls ? ' ' + opts.cls : '');
  el.innerHTML = `<span>${msg}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  root.append(el);
  const hide = () => { clearTimeout(toastTimer); el.classList.add('out'); setTimeout(() => el.remove(), 250); };
  toastTimer = setTimeout(hide, opts.ms || (action ? 6500 : 3000));
  if (action) el.querySelector('button').addEventListener('click', () => { hide(); action.fn(); });
  return hide;
}

/* ---------- bottom sheets ---------- */
let SHEET = null;
function openSheet(html, opts = {}) {
  closeSheet(true);
  const root = $('#sheet-root');
  const back = document.createElement('div');
  back.className = 'backdrop';
  const el = document.createElement('div');
  el.className = 'sheet' + (opts.cls ? ' ' + opts.cls : '');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  if (opts.label) el.setAttribute('aria-label', opts.label);
  el.tabIndex = -1;
  root.append(back, el);
  document.body.classList.add('locked');
  const opener = document.activeElement;
  const sh = {
    el, back, opts, closed: false,
    close: () => { if (SHEET === sh) closeSheet(); },
    set(content) { const top = el.scrollTop; el.innerHTML = `<div class="grab" aria-hidden="true"></div>${content}`; el.scrollTop = top; if (opts.onSet) opts.onSet(sh); },
  };
  sh.set(html);
  SHEET = sh;
  sh.opener = opener;
  back.addEventListener('click', () => { if (SHEET === sh) closeSheet(); });
  el.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { e.preventDefault(); if (SHEET === sh) closeSheet(); return; }
    const a = e.target.closest('[data-act]');
    if (a && opts.act && own(opts.act, a.dataset.act) && !a.disabled) { e.preventDefault(); opts.act[a.dataset.act](a, e, sh); }
  });
  if (opts.input) el.addEventListener('input', e => opts.input(e, sh));
  if (opts.change) el.addEventListener('change', e => opts.change(e, sh));
  el.addEventListener('submit', e => { e.preventDefault(); if (opts.submit) opts.submit(e, sh); });
  el.focus({ preventScroll: true });
  if (opts.onOpen) opts.onOpen(sh);
  return sh;
}
function closeSheet(instant) {
  const sh = SHEET;
  if (!sh) return;
  SHEET = null;
  sh.closed = true;
  document.body.classList.remove('locked');
  if (sh.opts.onClose) { try { sh.opts.onClose(sh); } catch (e) { console.error(e); } }
  const done = () => { sh.el.remove(); sh.back.remove(); };
  if (instant) done(); else { sh.el.classList.add('closing'); sh.back.classList.add('closing'); setTimeout(done, 200); }
  try { if (!instant && sh.opener && document.contains(sh.opener)) sh.opener.focus({ preventScroll: true }); } catch (e) { /* gone */ }
}
const sheetHead = (title, sub) => `<div class="sheet-head"><div><h2>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}</div><button type="button" class="icon-btn" data-close aria-label="Close">${icon('close')}</button></div>`;
function confirmSheet({ title, body, yes = 'Yes', no = 'Cancel', danger = false, onYes }) {
  openSheet(`${sheetHead(title)}<p class="lead">${body}</p>
    <div class="btn-row"><button type="button" class="btn ghost" data-close>${no}</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-act="yes">${yes}</button></div>`,
  { label: title.replace(/<[^>]+>/g, ''), act: { yes: (a, e, sh) => { sh.close(); onYes(); } } });
}
const switchRow = (name, title, sub, on) => `<label class="switch-row"><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="switch"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span aria-hidden="true"></span></span></label>`;
const seg = (act, cur, opts, label) => `<div class="seg" role="radiogroup" aria-label="${esc(label)}">${opts.map(([id, name]) => `<button type="button" role="radio" aria-checked="${String(cur) === String(id)}" class="${String(cur) === String(id) ? 'on' : ''}" data-act="${act}" data-id="${esc(id)}">${name}</button>`).join('')}</div>`;

/* ---------- keep the screen on while listening ---------- */
let WL = null, WL_ASKING = false, WL_WANT = false;
async function wakeOn() {
  WL_WANT = true;
  if (WL || WL_ASKING || !('wakeLock' in navigator)) return;
  WL_ASKING = true;
  try {
    const w = await navigator.wakeLock.request('screen');
    if (!WL_WANT) { w.release().catch(() => {}); return; }
    WL = w;
    w.addEventListener('release', () => { if (WL === w) WL = null; });
  } catch (e) { WL = null; } finally { WL_ASKING = false; }
}
function wakeOff() { WL_WANT = false; const w = WL; WL = null; try { if (w) w.release().catch(() => {}); } catch (e) { /* released */ } }
const buzz = (p = 10) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* not supported */ } };

/* ---------- theme and reading look ---------- */
const themeNow = () => (S.prefs.theme === 'auto' ? (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : S.prefs.theme);
function applyTheme() {
  const t = themeNow();
  const r = document.documentElement;
  r.dataset.theme = t;
  r.dataset.hl = S.prefs.hlColor;
  r.dataset.font = S.prefs.font;
  r.dataset.lh = S.prefs.lineH;
  r.style.setProperty('--read-scale', String(S.prefs.size));
  const m = $('meta[name="theme-color"]');
  if (m) m.content = { dark: '#0F1813', light: '#ECEDE8', sepia: '#EBE1CC' }[t];
}

/* ---------- router ---------- */
const VIEWS = {};
const UI = { cleanup: null, cur: null, param: '', prev: '', prevHash: '#/library' };
function route() {
  const parts = (location.hash || '').replace(/^#\/?/, '').split('/');
  const name = own(VIEWS, parts[0]) ? parts[0] : 'library';
  let param = '';
  try { param = decodeURIComponent(parts.slice(1).join('/')); } catch (e) { param = ''; }
  return { name, param };
}
function go(hash) { if (location.hash === hash) render(true); else location.hash = hash; }
function render(fresh) {
  const { name, param } = route();
  if (name !== UI.cur || param !== UI.param) fresh = true;
  if (UI.cleanup) { const c = UI.cleanup; UI.cleanup = null; try { c(!!fresh); } catch (e) { console.error(e); } }
  if (fresh && UI.cur && UI.cur !== name) { UI.prev = UI.cur; if (!VIEWS[UI.cur].stage) UI.prevHash = `#/${UI.cur}${UI.param ? '/' + encodeURIComponent(UI.param) : ''}`; }
  UI.cur = name;
  UI.param = param;
  const v = VIEWS[name];
  const view = $('#view');
  document.body.classList.toggle('stage', !!v.stage);
  document.body.dataset.view = name;
  const keep = !fresh ? window.scrollY : 0;
  let html = '';
  try { html = v.render(param); } catch (e) { console.error(e); html = `<div class="empty"><h3>Something went wrong</h3><p>${esc(e.message)}</p><a class="btn primary" href="#/library">Go to Library</a></div>`; }
  view.innerHTML = html;
  if (fresh) { view.classList.remove('view-in'); void view.offsetWidth; view.classList.add('view-in'); window.scrollTo(0, 0); } else window.scrollTo(0, keep);
  if (v.after) { try { UI.cleanup = v.after(view, param) || null; } catch (e) { console.error(e); } }
  for (const t of $$('.tab')) {
    const on = t.dataset.tab === (v.tab || name);
    t.classList.toggle('active', on);
    if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  }
  document.title = name === 'library' ? 'Lyrebird' : `${v.title} · Lyrebird`;
  if (fresh && !v.stage) { const h = $('#view h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
  if (typeof updateMini === 'function') updateMini();
}
function onViewClick(e) {
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled || !$('#view').contains(a)) return;
  const v = VIEWS[UI.cur];
  const fn = v && v.act && own(v.act, a.dataset.act) ? v.act[a.dataset.act] : null;
  if (fn) { e.preventDefault(); fn(a, e); }
}
const pageHead = (title, sub, extra = '') => `<header class="page-head"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${extra}</header>`;
const empty = (art, title, body, action) => `<div class="empty">${typeof ART !== 'undefined' ? ART.empty(art) : ''}<h3>${title}</h3><p>${body}</p>${action || ''}</div>`;
// Downloads a file, or offers the share sheet where that's how iPhone saves files.
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function shareFile(file, title) {
  let can = false;
  try { can = !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { can = false; }
  if (can) {
    try { await navigator.share({ files: [file], title }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  download(file.name, file);
  return 'downloaded';
}
