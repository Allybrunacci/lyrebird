/* Lyrebird — settings, choosing a voice, pronunciations, what to skip, backups, the first-run welcome, start-up */
'use strict';

/* ---------- choosing a voice ---------- */
// Safari only gives websites and Home Screen web apps the voices built into iOS. Voices downloaded in Settings
// (Enhanced, Premium) and Siri's voices never reach a web app, so this explains why they're missing.
const WHY_VOICES = app => `<details class="note-card why-voices"><summary>${icon('info')}<b>Where are the voices I downloaded?</b>${icon('chev-d', 'sm')}</summary>
  <p>Apple only lets websites and web apps like ${app} use the voices built into iOS. Voices you download in Settings (Enhanced and Premium) and Siri’s voices won’t appear here, even after they’ve downloaded. ${app} starts with the built-in voice for your accent, and you can pick any other below.</p>
  <p class="hint">To hear a downloaded voice instead, turn on <b>Speak Screen</b> in Settings › Accessibility › Spoken Content, then swipe down from the top of the screen with two fingers. Your iPhone reads what’s on screen in that voice, without ${app}’s player.</p></details>`;
let VOICE_SHEET = null;
function onVoicesChanged() {
  if (VOICE_SHEET && !VOICE_SHEET.closed) VOICE_SHEET.redraw();
  if (UI.cur === 'listen') { if (!PL.playing) PL.voice = plVoice(); plUi(); }
}
function openVoices() {
  let list = [];
  const docLang = UI.cur === 'listen' && PL.M ? baseLang(PL.M.lang) : '';
  const html = () => {
    list = [];
    const main = mainVoice();
    const docOther = !!(docLang && main && docLang !== main.base && S.prefs.matchLang);
    const using = UI.cur === 'listen' && PL.M ? plVoice() : main;
    const row = (v, withLang) => {
      const k = list.push(v) - 1;
      const on = !!using && using.uri === v.uri, fav = S.prefs.favVoices.includes(v.uri), c = S.cal[v.uri];
      const bits = [withLang ? langLabel(v.lang) : '', c && c.n > 2 ? `up to about ${fmtX(maxX(v.uri))}` : QUALITY[v.q].note].filter(Boolean);
      return `<li class="voice${on ? ' on' : ''}"><button type="button" class="v-pick" data-act="pick" data-i="${k}" role="radio" aria-checked="${on}">${voiceAvatar(v)}<span class="v-txt"><span class="v-name">${esc(v.name)}<span class="badge q-${v.q}">${QUALITY[v.q].label}</span></span><small>${esc(bits.join(' · '))}</small></span></button>
        <button type="button" class="icon-btn small${fav ? ' fav' : ''}" data-act="fav" data-i="${k}" aria-pressed="${fav}" aria-label="Favourite ${esc(v.name)}">${icon(fav ? 'star-on' : 'star')}</button>
        <button type="button" class="icon-btn small" data-act="hear" data-i="${k}" aria-label="Hear ${esc(v.name)}">${icon('play')}</button></li>`;
    };
    const all = voicesList();
    const favs = S.prefs.favVoices.map(findVoice).filter(Boolean);
    const groups = [];
    for (const v of all) { const g = groups[groups.length - 1]; if (!g || g.lang !== v.lang) groups.push({ lang: v.lang, items: [v] }); else g.items.push(v); }
    let body = '';
    if (docOther) {
      const forDoc = voicesList({ lang: docLang, all: true });
      body += `<p class="label">For this text (${esc(langLabel(docLang))})</p>${forDoc.length ? `<ul class="voices" role="radiogroup">${forDoc.map(v => row(v, true)).join('')}</ul>` : `<p class="muted pad">Your iPhone has no built-in ${esc(langLabel(docLang))} voice that web apps can use, so ${esc(main.name)} reads it.</p>`}`;
    }
    if (favs.length) body += `<p class="label">${icon('star-on', 'xs')}Favourites</p><ul class="voices" role="radiogroup">${favs.map(v => row(v, true)).join('')}</ul>`;
    body += groups.map(g => `<p class="label">${esc(langLabel(g.lang))}</p><ul class="voices" role="radiogroup" aria-label="${esc(langLabel(g.lang))}">${g.items.map(v => row(v, false)).join('')}</ul>`).join('');
    return `${sheetHead('Voice', 'The voices built into your iPhone. They work offline.')}
      ${!SYN ? `<div class="note-card warn">${icon('alert')}<div><p>This browser can’t read aloud. On your iPhone, open Lyrebird in Safari or from your Home Screen.</p></div></div>` : ''}
      ${SYN ? WHY_VOICES('Lyrebird') : ''}
      ${SYN && !all.length && !docOther ? '<p class="muted pad">No voices found yet. They can take a moment to appear: close this and open it again.</p>' : ''}
      ${body}
      ${switchRow('matchLang', 'Match the text’s language', 'A French text is read by a French voice, if you have one', S.prefs.matchLang)}
      ${switchRow('allLangs', 'Show other languages', '', S.prefs.allLangs)}
      ${switchRow('novelty', 'Show novelty voices', 'Bells, Boing, Bubbles and friends', S.prefs.novelty)}`;
  };
  const sh = openSheet(html(), {
    cls: 'tall', label: 'Voice',
    onClose: () => { VOICE_SHEET = null; if (!PL.playing) narrStop(); plUi(); },
    change: (e, s) => { const el = e.target; if (['matchLang', 'allLangs', 'novelty'].includes(el.name)) { S.prefs[el.name] = el.checked; save(); s.set(html()); if (el.name === 'matchLang' && PL.playing) plJump(PL.i, true); } },
    act: {
      pick: (a, e, s) => {
        const v = list[+a.dataset.i];
        if (!v) return;
        const main = mainVoice();
        if (docLang && main && docLang !== main.base && S.prefs.matchLang && v.base === docLang) S.prefs.voiceByLang[docLang] = v.uri;
        else { S.prefs.voiceURI = v.uri; S.prefs.voiceByLang[v.base] = v.uri; }
        save();
        if (PL.playing) plJump(PL.i, true); else previewVoice(v);
        s.set(html());
        plUi();
      },
      hear: a => { if (PL.playing) plPause(); previewVoice(list[+a.dataset.i]); },
      fav: (a, e, s) => { const v = list[+a.dataset.i]; if (!v) return; const f = S.prefs.favVoices; const k = f.indexOf(v.uri); if (k >= 0) f.splice(k, 1); else f.unshift(v.uri); save(); s.set(html()); },
    },
  });
  sh.redraw = () => sh.set(html());
  VOICE_SHEET = sh;
  if (SYN && !voicesList().length) voicesReady().then(() => { if (!sh.closed) sh.set(html()); });
}

/* ---------- pronunciations ---------- */
function openPron() {
  const html = () => `${sheetHead('Pronunciations', 'Teach the voice how to say names, abbreviations and odd words.')}
    <form class="pron-add" data-form="pron"><div class="two"><label><span class="label">Word</span><input id="pr-f" maxlength="60" placeholder="e.g. SYD05" autocapitalize="off" autocomplete="off"></label><label><span class="label">Say it as</span><input id="pr-t" maxlength="120" placeholder="e.g. Sydney oh five" autocomplete="off"></label></div>
      <p class="field-err" id="pr-err" hidden></p>
      <div class="btn-row"><button type="button" class="btn outline" data-act="hear">${icon('play')}Hear it</button><button type="submit" class="btn primary">${icon('plus')}Add</button></div></form>
    ${S.prefs.pron.length ? `<ul class="pron-list">${S.prefs.pron.map((p, k) => `<li><b>${esc(p.f)}</b>${icon('chev-r', 'xs')}<span>${esc(p.t)}</span><button type="button" class="icon-btn small" data-act="hearn" data-k="${k}" aria-label="Hear ${esc(p.f)}">${icon('play')}</button><button type="button" class="icon-btn small" data-act="del" data-k="${k}" aria-label="Remove ${esc(p.f)}">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="muted pad">None yet.</p>'}
    <p class="hint">One word at a time. Capitals don’t matter, and punctuation around the word is kept.</p>`;
  const say = t => { if (PL.playing) plPause(); previewVoice(PL.voice || plVoice() || mainVoice(), t); };
  openSheet(html(), {
    cls: 'tall', label: 'Pronunciations',
    submit: (e, sh) => {
      const f = $('#pr-f', sh.el).value.trim(), t = $('#pr-t', sh.el).value.trim(), err = $('#pr-err', sh.el);
      if (!f || !t) { err.textContent = 'Fill in both boxes.'; err.hidden = false; return; }
      if (/\s/.test(f)) { err.textContent = 'Use one word (no spaces) in the first box.'; err.hidden = false; return; }
      S.prefs.pron = S.prefs.pron.filter(p => p.f.toLowerCase() !== f.toLowerCase());
      S.prefs.pron.unshift({ f: f.slice(0, 60), t: t.slice(0, 120) });
      save();
      sh.set(html());
      toast(`${icon('check', 'sm')}The voice will say “${esc(t)}”`);
    },
    act: {
      hear: (a, e, sh) => { const t = $('#pr-t', sh.el).value.trim() || $('#pr-f', sh.el).value.trim(); if (t) say(t); },
      hearn: a => { const p = S.prefs.pron[+a.dataset.k]; if (p) say(p.t); },
      del: (a, e, sh) => { const p = S.prefs.pron[+a.dataset.k]; S.prefs.pron.splice(+a.dataset.k, 1); save(); sh.set(html()); toast('Removed', { undo: () => { S.prefs.pron.unshift(p); save(); if (!sh.closed) sh.set(html()); } }); },
    },
  });
}

/* ---------- what to skip ---------- */
const SKIP_INFO = { cite: ['Citations', '[12] and (Smith, 2020)'], foot: ['Footnote numbers', 'word¹ and end.12'], url: ['Web links', 'www.example.com/page'], email: ['Email addresses', 'name@example.com'], brack: ['Anything in square brackets', '[like this]'], paren: ['Anything in round brackets', '(like this)'] };
const skipSummary = () => { const on = SKIP_KEYS.filter(k => S.prefs.skip[k]).map(k => SKIP_INFO[k][0].toLowerCase()); return on.length ? `Skipping ${on.slice(0, 3).join(', ')}${on.length > 3 ? '…' : ''}` : 'Reading everything'; };
function openSkip() {
  openSheet(`${sheetHead('Skip content', 'Things the voice leaves out. They stay on screen, greyed out.')}
    ${SKIP_KEYS.map(k => switchRow(`skip-${k}`, SKIP_INFO[k][0], `e.g. ${esc(SKIP_INFO[k][1])}`, S.prefs.skip[k])).join('')}
    <p class="hint">Running headers, footers and page numbers in PDFs are always left out.</p>`, {
    label: 'Skip content',
    change: e => {
      const m = /^skip-(\w+)$/.exec(e.target.name || '');
      if (!m || !SKIP_KEYS.includes(m[1])) return;
      S.prefs.skip[m[1]] = e.target.checked;
      save();
      if (LV.on) { paintStatic(); if (PL.playing) plJump(PL.i, true); }
    },
  });
}

/* ---------- backups: everything, including the text of what you've added, in one file ---------- */
let RESTORING = false;
const blobToDataUrl = b => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(b); });
async function backupFile() {
  const keep = new Set(S.lib.map(x => x.id));
  const docs = (await dbAll('docs')).filter(d => keep.has(d.id));
  const covers = [];
  for (const id of await dbKeys('covers')) { if (!keep.has(id)) continue; const b = await coverGet(id); if (b) covers.push({ id, data: await blobToDataUrl(b) }); }
  const body = JSON.stringify({ app: 'lyrebird', v: 1, at: Date.now(), state: S, docs, covers });
  return new File([body], `lyrebird-backup-${todayKey()}.json`, { type: 'application/json' });
}
async function shareBackup() {
  let file;
  try { file = await backupFile(); } catch (e) { toast('Couldn’t make a backup.'); return; }
  const r = await shareFile(file, 'Lyrebird backup');
  if (r === 'cancelled') return;
  S.hide.lastBackup = Date.now();
  save();
  toast(`${icon('check', 'sm')}${r === 'downloaded' ? 'Backup saved to your downloads' : 'Backup saved'}`);
}
async function restoreFile(file) {
  let d = null;
  try { d = JSON.parse(await file.text()); } catch (e) { d = null; }
  if (!d || d.app !== 'lyrebird' || !d.state) { toast('That isn’t a Lyrebird backup. Choose a file named like lyrebird-backup-2026-12-13.json.', { ms: 6000 }); return; }
  const n = arr(d.state.lib).length;
  confirmSheet({
    title: 'Restore this backup?', body: `It replaces everything in Lyrebird on this phone with the backup (${plural(n, 'thing')}${d.at ? `, saved ${fmtDate(+d.at)}` : ''}).`, yes: 'Restore', danger: true,
    onYes: async () => {
      RESTORING = true;
      try {
        if (PL.playing) plPause();
        for (const raw of arr(d.docs)) { const doc = cleanDoc(raw); if (doc) await dbPut('docs', doc); }
        for (const c of arr(d.covers)) {
          if (!ID_RE.test(String(c && c.id)) || !/^data:image\/(jpeg|png|webp|gif);base64,/.test(String(c.data))) continue;
          try { await coverPut(String(c.id), await (await fetch(c.data)).blob()); } catch (e) { /* the text matters more than its cover */ }
        }
        const next = migrate(d.state);
        next.onboarded = true;
        const prev = S;
        S = next;
        if (!save()) { S = prev; throw new Error('save failed'); }
        MODELS.clear();
        COVER_URLS.clear();
        Object.assign(PL, { id: '', it: null, M: null, recent: false });
        applyTheme();
        go('#/library');
        render(true);
        toast(`${icon('check', 'sm')}Backup restored`);
        try {
          const keep = new Set(S.lib.map(x => x.id));
          for (const id of await dbKeys('docs')) if (!keep.has(id)) await dbDel('docs', id);
          for (const id of await dbKeys('covers')) if (!keep.has(id)) await dbDel('covers', id);
        } catch (e) { /* tidied next time */ }
      } catch (e) { toast('Couldn’t restore that backup (the phone may be short of space). Your library is as it was.', { ms: 7000 }); } finally { RESTORING = false; }
    },
  });
}

/* ---------- settings ---------- */
function openSettings() {
  let usage = '';
  const html = () => {
    const v = mainVoice();
    return `${sheetHead('Settings')}
    <section class="set"><h3>Listening</h3>
      <button type="button" class="set-link" data-act="voices">${voiceAvatar(v)}<span><b>Voice</b><small>${v ? esc(`${v.name} · ${QUALITY[v.q].label} · ${langLabel(v.lang)}`) : 'Choose a voice'}</small></span>${icon('chev-r')}</button>
      <button type="button" class="set-link" data-act="speed"><span class="set-ico">${icon('speed')}</span><span><b>Speed</b><small>${fmtX(S.prefs.speed)}${S.prefs.autoSpeed ? ' · speeds up as you listen' : ''}</small></span>${icon('chev-r')}</button>
      <button type="button" class="set-link" data-act="skip"><span class="set-ico">${icon('skip')}</span><span><b>Skip content</b><small>${esc(skipSummary())}</small></span>${icon('chev-r')}</button>
      <button type="button" class="set-link" data-act="pron"><span class="set-ico">${icon('quote')}</span><span><b>Pronunciations</b><small>${S.prefs.pron.length ? plural(S.prefs.pron.length, 'word') : 'Teach the voice odd words'}</small></span>${icon('chev-r')}</button>
      <h4>Skip buttons jump</h4>${seg('skipSecs', S.prefs.skipSecs, [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s'], [0, 'Sentence']], 'Skip buttons jump')}
      <h4>Pause between paragraphs</h4>${seg('paraPause', S.prefs.paraPause, [['none', 'None'], ['short', 'Short'], ['long', 'Long']], 'Pause between paragraphs')}
      ${switchRow('keepAwake', 'Keep the screen on while listening', 'iPhone stops web apps talking when the screen locks', S.prefs.keepAwake)}
      ${switchRow('lockScreen', 'Try listening with the screen locked', 'An experiment: Lyrebird plays silence to stay awake and shows lock-screen controls. If the voice still stops when you lock the phone, turn this off.', S.prefs.lockScreen)}
    </section>
    <section class="set"><h3>Reading</h3>${lookHtml(false)}</section>
    <section class="set"><h3>Daily goal</h3><div class="stepper" role="group" aria-label="Daily goal"><button type="button" class="icon-btn" data-act="goal" data-d="-5" aria-label="Less">${icon('minus')}</button><output class="num">${S.prefs.goalMin} min a day</output><button type="button" class="icon-btn" data-act="goal" data-d="5" aria-label="More">${icon('plus')}</button></div></section>
    <section class="set"><h3>Your data</h3>
      <p class="hint">Everything stays on this phone: nothing you add is uploaded. Back up to Files or iCloud Drive now and then${S.hide.lastBackup ? ` (last backup ${fmtDate(S.hide.lastBackup)})` : ''}.</p>
      <div class="stack"><button type="button" class="btn outline wide" data-act="backup">${icon('upload')}Back up</button>
        <label class="btn outline wide">${icon('download')}Restore a backup<input type="file" class="vh" accept="application/json,.json" data-file="restore"></label>
        <button type="button" class="btn outline wide" data-act="notes">${icon('note')}Export notes</button>
        <button type="button" class="btn ghost wide danger-text" data-act="wipe">${icon('trash')}Delete everything</button></div>
      <p class="hint" id="usage">${usage}</p></section>
    <section class="set about"><h3>About</h3>
      ${ART.small('bird')}
      <p><b>Lyrebird ${APP_VERSION}</b>. Reads anything aloud with your iPhone’s own voices. No accounts, no AI, no tracking.</p>
      ${IOS && !STANDALONE() ? `<p class="hint">${icon('share', 'xs')}To keep it handy, tap Share in Safari, then <b>Add to Home Screen</b>.</p>` : ''}
      <details><summary>Credits and licences</summary><ul class="credits">
        <li>PDF reading: pdf.js by Mozilla (Apache 2.0).</li><li>Page scanner: Tesseract OCR and tesseract.js (Apache 2.0).</li>
        <li>Fonts: Atkinson Hyperlegible by the Braille Institute and OpenDyslexic by Abbie Gonzalez (SIL Open Font Licence).</li>
        <li>Classics: public-domain texts from Project Gutenberg. Wikipedia articles: CC BY-SA 4.0.</li></ul></details>
    </section>`;
  };
  const sh = openSheet(html(), {
    cls: 'tall', label: 'Settings',
    onOpen: async s => { try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); usage = `Using about ${fmtK(Math.round((e.usage || 0) / 1e6 * 10) / 10)} MB on this phone.`; const u = $('#usage', s.el); if (u) u.textContent = usage; } } catch (e) { /* not supported */ } },
    change: (e, s) => {
      const el = e.target;
      if (el.dataset.file === 'restore' && el.files && el.files[0]) { const f = el.files[0]; el.value = ''; restoreFile(f); return; }
      if (lookChange(e)) return;
      if (['keepAwake', 'lockScreen'].includes(el.name)) {
        S.prefs[el.name] = el.checked;
        save();
        if (el.name === 'keepAwake') { if (el.checked && PL.playing) wakeOn(); else if (!el.checked) wakeOff(); }
        if (el.name === 'lockScreen') { if (el.checked && PL.playing) lockAudioOn(); else lockAudioOff(); }
      }
    },
    act: Object.assign(lookAct(s => s.set(html())), {
      voices: () => openVoices(), speed: () => openSpeed(), skip: () => openSkip(), pron: () => openPron(),
      skipSecs: (a, e, s) => { S.prefs.skipSecs = +a.dataset.id; save(); s.set(html()); },
      paraPause: (a, e, s) => { S.prefs.paraPause = a.dataset.id; save(); s.set(html()); },
      goal: (a, e, s) => { S.prefs.goalMin = clamp(S.prefs.goalMin + +a.dataset.d, 5, 240); save(); s.set(html()); if (UI.cur === 'stats') render(); },
      backup: () => shareBackup(),
      notes: () => exportNotes(),
      wipe: () => confirmSheet({
        title: 'Delete everything?', body: 'This removes everything you’ve added, your notes, bookmarks, progress and settings from this phone. It can’t be undone (unless you have a backup).', yes: 'Delete everything', danger: true,
        onYes: async () => {
          if (PL.playing) plPause();
          // Nothing may save the old library on the way out (leaving the page saves), so saving stops first.
          NO_SAVE = true;
          S = freshState();
          Object.assign(PL, { id: '', it: null, M: null, recent: false });
          try { await dbClear('docs'); await dbClear('covers'); } catch (e) { /* ignore */ }
          try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
          location.hash = '#/library';
          location.reload();
        },
      }),
    }),
  });
  return sh;
}

/* ---------- the quick guide (a short text to listen to first) ---------- */
const GUIDE = [
  ['h', 'Welcome to Lyrebird'],
  ['p', 'Lyrebird reads to you. Anything you can see as text, from a library book to a long email, it can read aloud in your iPhone’s own voice, and the words light up as they’re spoken. The sentence being read is shaded, and the word being said is marked in colour.'],
  ['p', 'Tap play at the bottom to start, and tap it again to pause. The arrows on either side jump back or ahead ten seconds. If you miss something, tap any word on the page and Lyrebird carries on from there.'],
  ['h', 'Speed and voices'],
  ['p', 'The number on the right is your speed. At one times, a voice reads at its natural pace. Many people can follow comfortably at one and a half to two times after a few days, and Lyrebird can speed up a little at a time as you listen. The circle on the left is your voice. Tap it to choose from the voices built into iOS. Apple doesn’t let web apps use downloaded voices or Siri’s.'],
  ['h', 'Adding things to listen to'],
  ['p', 'Scan pages with the camera, import PDFs, books and Word documents, paste an article, or open a free classic. Everything stays on your phone, and nothing you add is sent anywhere.'],
  ['h', 'Notes, bookmarks and key points'],
  ['p', 'Press and hold on the text to choose some words, then pick a colour to highlight them or write a note. The bookmark at the top saves your spot. The menu at the top right has the contents, search, a sleep timer, key points and a quick quiz.'],
  ['h', 'A few tips'],
  ['p', 'Web links such as www.example.com/a-long-page, citations like this one [1], and footnote numbers are skipped, so you only hear the words that matter. You can choose what’s skipped in Settings.'],
  ['p', 'The lyrebird is an Australian bird that can copy almost any sound it hears, from other birds to a camera shutter. This Lyrebird copies the words on your page instead. Happy listening.'],
];
async function addGuide(open) {
  const have = S.lib.find(x => x.src === 'sample');
  if (have) { if (open) openListen(have.id, { play: true }); return have; }
  const paras = GUIDE.map(g => g[1]);
  const heads = GUIDE.map((g, p) => (g[0] === 'h' ? { p, t: g[1], h: true, lv: p ? 2 : 1 } : null)).filter(Boolean);
  if (open) unlockSpeech();
  const it = await addText({ title: 'Lyrebird: a quick guide', author: '', src: 'sample', doc: { paras, heads, hp: heads.map(h => h.p), lang: 'en' } });
  if (open) openListen(it.id, { play: true });
  return it;
}

/* ---------- the first-run welcome ---------- */
function startOnboarding() {
  const root = $('#onboard-root');
  let step = 0;
  const speeds = [1, 1.2, 1.5, 2];
  const v = () => mainVoice();
  const steps = () => [
    `${ART.hero()}<h1>Lyrebird</h1><p class="lead">Listen to anything. Your iPhone’s own voices read your books, PDFs, articles and scanned pages aloud, and every word lights up as it’s spoken.</p>
     <ul class="ob-points"><li>${icon('scan')}Scan pages, or import PDFs, books and Word files</li><li>${icon('highlight')}Follow along word by word, at any speed</li><li>${icon('lock')}Private: everything stays on your phone, and it works offline</li></ul>`,
    `<h1>Your voice</h1><p class="lead">Lyrebird uses the voices on your iPhone. No AI voices, no internet needed.</p>
     ${v() ? `<div class="ob-voice">${voiceAvatar(v())}<div><b>${esc(v().name)}</b><small>${esc(langLabel(v().lang))} · ${QUALITY[v().q].label}</small></div><button type="button" class="btn primary small" data-ob="hear">${icon('play')}Hear it</button></div>` : `<p class="muted">${SYN ? 'Looking for voices…' : 'This browser can’t read aloud. Open Lyrebird in Safari on your iPhone.'}</p>`}
     <button type="button" class="btn outline wide" data-ob="voices">${icon('voice')}Choose another voice</button>
     <div class="note-card">${icon('info')}<div><p>Lyrebird uses the voices built into iOS. Apple doesn’t let web apps use voices you download in Settings, or Siri’s.</p></div></div>`,
    `<h1>Your speed</h1><p class="lead">Start comfortable. You can change it any time, and most people speed up within a few days.</p>
     <div class="chips wrap center big">${speeds.map(x => `<button type="button" class="chip${Math.abs(S.prefs.speed - x) < 0.05 ? ' on' : ''}" data-ob="speed" data-x="${x}">${fmtX(x)}</button>`).join('')}</div>
     <button type="button" class="btn outline wide" data-ob="hearspeed">${icon('play')}Hear this speed</button>`,
    `${ART.small('bird')}<h1>Let’s listen</h1><p class="lead">Start with a two-minute guide to how it all works, or add something of your own.</p>
     <div class="stack"><button type="button" class="btn primary wide" data-ob="guide">${icon('play')}Listen to the quick guide</button><button type="button" class="btn outline wide" data-ob="add">${icon('plus')}Add something of my own</button></div>
     ${IOS && !STANDALONE() ? `<p class="hint center">${icon('share', 'xs')}Tip: in Safari, tap Share › <b>Add to Home Screen</b> to keep Lyrebird a tap away.</p>` : ''}`,
  ];
  const draw = () => {
    const all = steps();
    root.innerHTML = `<div class="onboard" role="dialog" aria-modal="true" aria-label="Welcome to Lyrebird"><div class="ob-in">
      <div class="ob-dots" aria-hidden="true">${all.map((s, k) => `<i class="${k === step ? 'on' : ''}"></i>`).join('')}</div>
      <div class="ob-body">${all[step]}</div>
      <div class="ob-nav">${step ? `<button type="button" class="btn ghost" data-ob="back">${icon('chev-l')}Back</button>` : '<span></span>'}${step < all.length - 1 ? `<button type="button" class="btn primary" data-ob="next">Next${icon('chev-r')}</button>` : '<button type="button" class="btn ghost" data-ob="skip">Not now</button>'}</div>
    </div></div>`;
    const h = $('.ob-body h1', root);
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  };
  const finish = () => { S.onboarded = true; save(); root.innerHTML = ''; document.body.classList.remove('locked'); render(); };
  root.onclick = async e => {
    const b = e.target.closest('[data-ob]');
    if (!b) return;
    const a = b.dataset.ob;
    if (a === 'next') { step++; draw(); } else if (a === 'back') { step--; draw(); } else if (a === 'skip') finish();
    else if (a === 'hear') previewVoice(v(), `Hi, I’m ${v().name}. I’ll read to you, and the words will light up as I go.`);
    else if (a === 'voices') openVoices();
    else if (a === 'speed') { S.prefs.speed = +b.dataset.x; save(); draw(); previewVoice(v(), `This is ${String(+b.dataset.x).replace('.', ' point ')} times.`, S.prefs.speed); }
    else if (a === 'hearspeed') previewVoice(v(), 'This is how fast I’ll read. You can change my speed whenever you like, right from the player.', S.prefs.speed);
    else if (a === 'guide') { unlockSpeech(); finish(); await addGuide(true); }
    else if (a === 'add') { finish(); openAdd(); }
  };
  document.body.classList.add('locked');
  draw();
  voicesReady().then(() => { if (root.innerHTML && step === 1) draw(); });
}

/* ---------- start-up ---------- */
// When the app comes back on screen it checks for a newer version, but never reloads while it's reading to you.
let UPDATE_READY = false, lastUpdateCheck = 0;
const busy = () => PL.playing || !!SHEET || !!$('#onboard-root').innerHTML || UI.cur === 'listen';
async function checkForUpdate() {
  if (UPDATE_READY || !/^https?:$/.test(location.protocol) || /[?&]nosw/.test(location.search) || Date.now() - lastUpdateCheck < 60000) return;
  lastUpdateCheck = Date.now();
  try {
    const r = await fetch('core.js', { cache: 'no-store' });
    const m = /APP_VERSION = '([^']+)'/.exec(r.ok ? await r.text() : '');
    if (m && m[1] !== APP_VERSION) { UPDATE_READY = true; if (!busy()) location.reload(); }
  } catch (e) { /* offline */ }
}
let DAY = null;
function checkDay() {
  const t = todayKey();
  if (t === DAY) return;
  DAY = t;
  if (!SHEET && ['library', 'stats'].includes(UI.cur)) render();
}
// Things removed from the library (after Undo has passed) are cleared out of storage.
async function tidyStore() {
  if (RESTORING) return;
  try {
    const gone = id => !itemById(id) && !ADDING.has(id) && !REMOVING.has(id);
    for (const id of await dbKeys('docs')) if (!RESTORING && gone(id)) await dbDel('docs', id);
    for (const id of await dbKeys('covers')) if (!RESTORING && gone(id)) await dbDel('covers', id);
  } catch (e) { /* storage unavailable */ }
}
function boot() {
  S = load();
  applyTheme();
  DAY = todayKey();
  $('#view').addEventListener('click', onViewClick);
  document.addEventListener('click', e => { if (e.target.closest('[data-action="settings"]')) { e.preventDefault(); openSettings(); } });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && SHEET) { e.preventDefault(); closeSheet(); return; }
    const r = e.target.closest && e.target.closest('[role="button"][data-act]');
    if (r && r.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); }
  });
  window.addEventListener('hashchange', () => { closeSheet(true); render(true); if (UPDATE_READY && !busy()) location.reload(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkDay(); checkForUpdate(); } else save(); });
  setInterval(checkDay, 30000);
  window.addEventListener('storage', e => { if (e.key === STORE_KEY && UI.cur !== 'listen' && !PL.playing) { S = load(); if (!SHEET) render(); } });
  window.addEventListener('pagehide', () => { if (PL.it && PL.M) PL.it.pos = clamp(PL.i, 0, PL.M.n - 1); save(); });
  if (window.matchMedia) { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme()); } catch (e) { /* old */ } }
  voicesReady();
  render(true);
  if (!S.onboarded) startOnboarding();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !/[?&]nosw/.test(location.search)) navigator.serviceWorker.register('sw.js').catch(() => {});
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {}); } catch (e) { /* not supported */ }
  setTimeout(tidyStore, 15000);
}
document.addEventListener('DOMContentLoaded', boot);
