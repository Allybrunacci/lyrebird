/* Lyrebird — the player's tools: speed, contents, bookmarks and notes, search, sleep timer, key points, a quiz,
   and how the text looks. */
'use strict';

/* ---------- speed ---------- */
const speedLabel = x => (x < 0.9 ? 'Slow' : x < 1.15 ? 'Normal' : x < 1.6 ? 'Brisk' : x < 2.2 ? 'Fast' : 'Very fast');
function openSpeed() {
  const presets = [0.8, 1, 1.2, 1.5, 2, 2.5, 3];
  const html = () => {
    const v = PL.voice || plVoice() || mainVoice();
    const x = S.prefs.speed;
    const wpm = Math.round(wpmAt(v ? v.uri : '', x));
    const mx = v ? maxX(v.uri) : 2.6;
    const left = PL.M ? (PL.M.n - 1 - PL.i) / Math.max(60, wpm) * 60000 : 0;
    return `${sheetHead('Speed')}
      <div class="speed-big"><button type="button" class="icon-btn big" data-act="step" data-d="-0.1" aria-label="Slower">${icon('minus')}</button>
        <div class="sb-mid"><output class="sb-x num" aria-live="polite">${fmtX(x)}</output><small>${speedLabel(x)} · about ${wpm} words a minute</small></div>
        <button type="button" class="icon-btn big" data-act="step" data-d="0.1" aria-label="Faster">${icon('plus')}</button></div>
      <input type="range" class="speed-range" min="0.5" max="3" step="0.1" value="${x}" aria-label="Speed" style="--v:${((clamp(x, 0.5, 3) - 0.5) / 2.5 * 100).toFixed(1)}%">
      <div class="chips wrap center">${presets.map(p => `<button type="button" class="chip${Math.abs(p - x) < 0.05 ? ' on' : ''}" data-act="preset" data-x="${p}">${fmtX(p)}</button>`).join('')}</div>
      ${PL.M ? `<p class="hint center">${PL.i >= PL.M.n - 1 ? 'Finished' : `${fmtDur(left)} left at this speed`}</p>` : ''}
      ${v && x > mx + 0.05 ? `<div class="note-card warn">${icon('alert')}<div><p>${esc(v.name)} can’t go faster than about ${fmtX(mx)}, so it reads at its fastest. Some voices go faster: try another in Voice.</p></div></div>` : ''}
      ${switchRow('autoSpeed', 'Speed up as I listen', `Adds ${fmtX(S.prefs.autoStep)} every ${fmtInt(S.prefs.autoEvery)} words, up to ${fmtX(S.prefs.autoMax)}`, S.prefs.autoSpeed)}
      ${S.prefs.autoSpeed ? `<div class="set-grid"><label class="mini-field">Every<select name="autoEvery">${[300, 600, 1000, 2000].map(n => `<option value="${n}" ${n === S.prefs.autoEvery ? 'selected' : ''}>${fmtInt(n)} words</option>`).join('')}</select></label>
        <label class="mini-field">Up to<select name="autoMax">${[1.5, 2, 2.5, 3].map(n => `<option value="${n}" ${n === S.prefs.autoMax ? 'selected' : ''}>${fmtX(n)}</option>`).join('')}</select></label></div>` : ''}`;
  };
  const sh = openSheet(html(), {
    label: 'Speed',
    input: (e, s) => { if (e.target.classList.contains('speed-range')) { setSpeed(+e.target.value); const o = $('.sb-x', s.el); if (o) o.textContent = fmtX(S.prefs.speed); e.target.style.setProperty('--v', `${((S.prefs.speed - 0.5) / 2.5 * 100).toFixed(1)}%`); } },
    change: (e, s) => {
      const el = e.target;
      if (el.classList.contains('speed-range')) { s.set(html()); return; }
      if (el.name === 'autoSpeed') { S.prefs.autoSpeed = el.checked; PL.autoAcc = 0; }
      else if (el.name === 'autoEvery') S.prefs.autoEvery = +el.value;
      else if (el.name === 'autoMax') S.prefs.autoMax = +el.value;
      else return;
      save();
      s.set(html());
    },
    act: {
      step: (a, e, s) => { setSpeed(S.prefs.speed + +a.dataset.d); s.set(html()); },
      preset: (a, e, s) => { setSpeed(+a.dataset.x); s.set(html()); },
    },
  });
  return sh;
}

/* ---------- the tools menu ---------- */
function openTools() {
  const M = PL.M, it = PL.it;
  if (!M || !it) return;
  const tile = (act, ic, t, sub) => `<button type="button" class="tool" data-act="${act}">${icon(ic)}<b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</button>`;
  const nb = S.bms.filter(b => b.doc === PL.id).length, nn = S.notes.filter(n => n.doc === PL.id).length;
  openSheet(`${sheetHead(esc(it.title.length > 40 ? it.title.slice(0, 38) + '…' : it.title))}
    ${PL.segs ? `<div class="note-card">${icon('sparkle')}<div><p>Playing the key points only.</p><button type="button" class="btn outline small" data-act="stopskim">Play everything again</button></div></div>` : ''}
    <div class="tool-grid">
      ${tile('contents', 'list', 'Contents', M.chapters.length > 1 ? plural(M.chapters.length, 'chapter') : M.pages ? plural(M.pages.pw.length, 'page') : '')}
      ${tile('bms', 'bookmark', 'Bookmarks', nb ? String(nb) : '')}
      ${tile('notes', 'note', 'Highlights & notes', nn ? String(nn) : '')}
      ${tile('search', 'search', 'Search', '')}
      ${tile('keypoints', 'sparkle', 'Key points', 'The main ideas')}
      ${tile('quiz', 'quiz', 'Quiz me', 'Check what stuck')}
      ${tile('sleep', 'moon', 'Sleep timer', PL.sleepAt ? `${Math.max(1, Math.ceil((PL.sleepAt - Date.now()) / 60000))} min left` : PL.sleepEnd > 0 ? 'End of chapter' : '')}
      ${tile('look', 'type', 'Text & look', '')}
      ${tile('skip', 'skip', 'Skip content', 'Citations, links…')}
      ${tile('view', S.prefs.view === 'player' ? 'doc' : 'disc', S.prefs.view === 'player' ? 'Show the text' : 'Player view', '')}
      ${tile('pocket', 'phone', 'Pocket mode', 'Black screen')}
      ${tile('share', 'share', 'Share the text', '')}
    </div>
    <button type="button" class="btn ghost wide" data-act="about">${icon('info')}About this text</button>`, {
    cls: 'tall', label: 'Tools',
    act: {
      contents: () => openContents('toc'), bms: () => openContents('bm'), notes: () => openContents('notes'),
      search: () => openSearch(), keypoints: () => openKeyPoints(), quiz: () => openQuiz(), sleep: () => openSleep(), look: () => openLook(), skip: () => openSkip(),
      view: (a, e, s) => { s.close(); setView(S.prefs.view === 'player' ? 'text' : 'player'); },
      pocket: () => pocketOn(),
      share: () => shareText(),
      about: (a, e, s) => { s.close(); openItem(PL.id); },
      stopskim: (a, e, s) => { PL.segs = null; s.close(); if (PL.playing) plJump(PL.i, true); else plUi(); },
    },
  });
}
function setView(v) {
  S.prefs.view = v;
  save();
  const lis = $('.lis');
  if (lis) lis.dataset.mode = v;
  if (v === 'player') paintNowCard(); else { LV.userScroll = false; paintNow(true); }
  updatePill();
}

/* ---------- contents, bookmarks, highlights and notes for this text ---------- */
function whereLabel(M, i) {
  if (M.pages) { const k = pageOf(M, i); return `Page ${M.pages.pl[k] || k + 1}`; }
  const c = chapterOf(M, i);
  return c >= 0 && M.chapters.length > 1 ? M.chapters[c].t : `${Math.floor(i / Math.max(1, M.n - 1) * 100)}%`;
}
function openContents(tab = 'toc') {
  const M = PL.M;
  if (!M) return;
  const wpm = Math.max(60, wpmNow());
  const body = () => {
    if (tab === 'toc') {
      const cur = chapterOf(M, PL.i);
      let out = '';
      if (M.pages) out += `<form class="goto" data-form="page"><label class="label" for="goto-pg">Go to page</label><div class="row-input"><input id="goto-pg" type="number" inputmode="numeric" min="1" max="${M.pages.pw.length}" placeholder="1 to ${M.pages.pw.length}"><button type="submit" class="btn primary small">Go</button></div></form>`;
      if (M.chapters.length > 1) {
        out += `<ol class="toc">${M.chapters.map((c, k) => {
          const end = k + 1 < M.chapters.length ? M.chapters[k + 1].i : M.n;
          const state = k < cur ? 'done' : k === cur ? 'now' : '';
          return `<li class="lv${c.lv} ${state}"><button type="button" data-act="go" data-i="${c.i}"><span class="toc-t">${esc(c.t)}</span><small>${fmtDur((end - c.i) / wpm * 60000)}${k === cur ? ' · you’re here' : ''}</small></button></li>`;
        }).join('')}</ol>`;
      } else if (!M.pages) out += `<p class="muted pad">This text has no chapters.</p><div class="chips wrap">${[0, 25, 50, 75].map(pc => `<button type="button" class="chip" data-act="go" data-i="${Math.round(pc / 100 * (M.n - 1))}">${pc ? pc + '%' : 'Start'}</button>`).join('')}</div>`;
      return out;
    }
    if (tab === 'bm') {
      const list = S.bms.filter(b => b.doc === PL.id && b.i < M.n).sort((a, b) => a.i - b.i);
      if (!list.length) return `<p class="muted pad">No bookmarks yet. Tap ${icon('bookmark', 'sm')} at the top while you listen to mark a spot.</p>`;
      return `<ul class="mark-list">${list.map(b => `<li><button type="button" class="ml-main" data-act="go" data-i="${b.i}"><small>${esc(whereLabel(M, b.i))} · ${fmtDate(b.at)}</small><span>${esc(b.text)}</span></button><button type="button" class="icon-btn small" data-act="delbm" data-id="${esc(b.id)}" aria-label="Remove bookmark">${icon('trash')}</button></li>`).join('')}</ul>`;
    }
    const list = S.notes.filter(n => n.doc === PL.id && n.b <= M.n).sort((a, b) => a.a - b.a);
    if (!list.length) return `<p class="muted pad">No highlights yet. Press and hold on the text to choose some, then pick a colour.</p>`;
    return `<ul class="mark-list">${list.map(n => `<li class="c-${n.color}"><button type="button" class="ml-main" data-act="go" data-i="${n.a}"><small>${esc(whereLabel(M, n.a))} · ${fmtDate(n.at)}</small><span class="q">${esc(n.text.length > 280 ? n.text.slice(0, 278) + '…' : n.text)}</span>${n.note ? `<span class="n">${icon('note', 'xs')}${esc(n.note)}</span>` : ''}</button><button type="button" class="icon-btn small" data-act="editn" data-id="${esc(n.id)}" aria-label="Edit">${icon('edit')}</button></li>`).join('')}</ul>`;
  };
  const html = () => `${sheetHead(tab === 'toc' ? 'Contents' : tab === 'bm' ? 'Bookmarks' : 'Highlights & notes')}
    ${seg('tab', tab, [['toc', 'Contents'], ['bm', 'Bookmarks'], ['notes', 'Notes']], 'Show')}<div class="tab-body">${body()}</div>`;
  openSheet(html(), {
    cls: 'tall', label: 'Contents',
    onOpen: sh => { const now = $('.toc .now', sh.el); if (now) now.scrollIntoView({ block: 'center' }); },
    submit: (e, sh) => { const v = +($('#goto-pg', sh.el) || {}).value; if (M.pages && v >= 1 && v <= M.pages.pw.length) { sh.close(); plJump(M.pages.pw[v - 1], undefined, true); } },
    act: {
      tab: (a, e, sh) => { tab = a.dataset.id; sh.set(html()); },
      go: (a, e, sh) => { sh.close(); PL.segs = null; plJump(+a.dataset.i); },
      delbm: (a, e, sh) => { const b = S.bms.find(x => x.id === a.dataset.id); if (!b) return; S.bms = S.bms.filter(x => x !== b); save(); updateBmBtn(); sh.set(html()); toast('Bookmark removed', { undo: () => { S.bms.push(b); save(); updateBmBtn(); } }); },
      editn: a => { const n = S.notes.find(x => x.id === a.dataset.id); if (n) openNote(n); },
    },
  });
}

/* ---------- a highlight and its note ---------- */
function openNote(n, isNew) {
  const it = itemById(n.doc);
  let color = n.color;
  const html = () => `${sheetHead(isNew ? 'Add a note' : 'Highlight')}
    <blockquote class="quote c-${color}">${esc(n.text.length > 600 ? n.text.slice(0, 598) + '…' : n.text)}</blockquote>
    ${it ? `<p class="hint">${esc(it.title)}</p>` : ''}
    <div class="color-pick" role="radiogroup" aria-label="Colour">${NOTE_COLORS.map(c => `<button type="button" class="dot c-${c}${c === color ? ' on' : ''}" role="radio" aria-checked="${c === color}" data-act="color" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>
    <label class="label" for="nt-text">Note</label><textarea id="nt-text" rows="4" maxlength="4000" placeholder="Your thoughts">${esc(n.note)}</textarea>
    <div class="btn-row"><button type="button" class="btn ghost danger-text" data-act="del">${icon('trash')}Delete</button><button type="button" class="btn outline" data-act="play">${icon('play')}Listen</button><button type="button" class="btn primary" data-act="done">${icon('check')}Done</button></div>`;
  const commit = sh => { const t = $('#nt-text', sh.el); if (t) n.note = t.value.trim().slice(0, 4000); n.color = color; save(); if (LV.on) paintStatic(); if (UI.cur === 'notes') render(); };
  openSheet(html(), {
    label: 'Highlight',
    onOpen: sh => { if (isNew) { const t = $('#nt-text', sh.el); if (t) t.focus(); } },
    onClose: sh => { if (S.notes.includes(n)) commit(sh); },
    act: {
      color: (a, e, sh) => { const t = $('#nt-text', sh.el); if (t) n.note = t.value; color = a.dataset.c; sh.set(html()); },
      done: (a, e, sh) => sh.close(),
      play: (a, e, sh) => { commit(sh); sh.close(); if (PL.id === n.doc && LV.on) plJump(n.a, true, true); else openListen(n.doc, { at: n.a, play: true }); },
      del: (a, e, sh) => {
        const k = S.notes.indexOf(n);
        if (k >= 0) S.notes.splice(k, 1);
        save();
        sh.close();
        if (LV.on) paintStatic();
        if (UI.cur === 'notes') render();
        toast('Highlight deleted', { undo: () => { S.notes.push(n); save(); if (LV.on) paintStatic(); if (UI.cur === 'notes') render(); } });
      },
    },
  });
}

/* ---------- search this text ---------- */
function openSearch() {
  const M = PL.M;
  if (!M) return;
  let q = LV.findQ || '', hits = [];
  const run = () => {
    hits = [];
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return;
    const P = M.doc.paras;
    for (let p = 0; p < P.length && hits.length < 500; p++) {
      const t = P[p].toLowerCase();
      if (t.length !== P[p].length) continue;
      let k = t.indexOf(needle);
      while (k >= 0 && hits.length < 500) { hits.push({ p, s: k, e: k + needle.length }); k = t.indexOf(needle, k + needle.length); }
    }
  };
  const snippet = h => {
    const t = M.doc.paras[h.p];
    const a = Math.max(0, h.s - 50), b = Math.min(t.length, h.e + 70);
    return `${a > 0 ? '…' : ''}${esc(t.slice(a, h.s))}<mark>${esc(t.slice(h.s, h.e))}</mark>${esc(t.slice(h.e, b))}${b < t.length ? '…' : ''}`;
  };
  const results = () => (q.trim().length < 2 ? '<p class="muted pad">Type at least two letters.</p>' : !hits.length ? '<p class="muted pad">Not found in this text.</p>'
    : `<p class="hint">${hits.length >= 500 ? 'More than 500 places' : plural(hits.length, 'place')}</p><ul class="hits">${hits.slice(0, 200).map((h, k) => `<li><button type="button" data-act="go" data-k="${k}"><small>${esc(whereLabel(M, M.pStart[h.p]))}</small><span>${snippet(h)}</span></button></li>`).join('')}</ul>`);
  run();
  openSheet(`${sheetHead('Search this text')}<form class="search-row" data-form="find"><span class="search-ico">${icon('search')}</span><input id="find-q" type="search" enterkeyhint="search" placeholder="Words to find" value="${esc(q)}" autocomplete="off"></form><div id="find-res">${results()}</div>`, {
    cls: 'tall', label: 'Search this text',
    onOpen: sh => { const i = $('#find-q', sh.el); i.focus(); },
    input: (e, sh) => { if (e.target.id !== 'find-q') return; q = e.target.value; clearTimeout(openSearch.t); openSearch.t = setTimeout(() => { run(); const r = $('#find-res', sh.el); if (r) r.innerHTML = results(); }, 200); },
    submit: (e, sh) => { const i = $('#find-q', sh.el); if (i) i.blur(); },
    act: {
      go: (a, e, sh) => {
        const k = +a.dataset.k, h = hits[k];
        LV.find = hits;
        LV.findCur = k;
        LV.findQ = q;
        sh.close();
        PL.segs = null;
        plJump(tokenAt(M, h.p, h.s));
        paintStatic();
        toast(`${icon('search', 'sm')}${k + 1} of ${plural(hits.length, 'match', 'matches')}`, { action: { label: 'Clear', fn: () => { LV.find = null; LV.findCur = -1; paintStatic(); } } });
      },
    },
  });
}

/* ---------- sleep timer ---------- */
function openSleep() {
  const M = PL.M;
  const hasCh = M && M.chapters.length > 1;
  const on = PL.sleepAt ? `${Math.max(1, Math.ceil((PL.sleepAt - Date.now()) / 60000))} min left` : PL.sleepEnd > 0 ? 'At the end of this chapter' : '';
  openSheet(`${sheetHead('Sleep timer', on ? `On: ${on}` : 'Stop listening after a while')}
    <div class="opt-list">${[5, 10, 15, 30, 45, 60].map(m => `<button type="button" class="opt" data-act="mins" data-m="${m}">${icon('moon')}<span>${m} minutes</span></button>`).join('')}
    ${hasCh ? `<button type="button" class="opt" data-act="chap">${icon('list')}<span>End of this chapter</span></button>` : ''}
    ${on ? `<button type="button" class="opt" data-act="off">${icon('close')}<span>Turn the timer off</span></button>` : ''}</div>`, {
    label: 'Sleep timer',
    act: {
      mins: (a, e, sh) => { const m = +a.dataset.m; PL.sleepAt = Date.now() + m * 60000; PL.sleepEnd = -1; S.prefs.sleepLast = m; save(); sh.close(); toast(`${icon('moon', 'sm')}Pausing in ${m} minutes`); plWhere(); if (PL.playing) plJump(PL.i, true); },
      chap: (a, e, sh) => {
        const c = chapterOf(M, PL.i);
        const end = c + 1 < M.chapters.length ? M.chapters[c + 1].i : M.n;
        PL.sleepEnd = end;
        PL.sleepAt = 0;
        sh.close();
        toast(`${icon('moon', 'sm')}Pausing at the end of this chapter`);
        if (PL.playing) plJump(PL.i, true); else plWhere();
      },
      off: (a, e, sh) => { PL.sleepAt = 0; PL.sleepEnd = -1; sh.close(); toast('Sleep timer off'); if (PL.playing) plJump(PL.i, true); else plWhere(); },
    },
  });
}

/* ---------- key points (picked on the phone: no AI) ---------- */
function scopeRange(M, scope) {
  if (scope === 'chapter' && M.chapters.length > 1) {
    const c = Math.max(0, chapterOf(M, PL.i));
    return [M.chapters[c].i, c + 1 < M.chapters.length ? M.chapters[c + 1].i : M.n, M.chapters[c].t];
  }
  return [0, M.n, ''];
}
function openKeyPoints() {
  const M = PL.M;
  if (!M) return;
  let scope = M.chapters.length > 1 ? 'chapter' : 'all';
  let ks = [];
  const html = () => {
    const [, , name] = scopeRange(M, scope);
    return `${sheetHead('Key points', 'The sentences that carry the main ideas, picked on your phone (no AI).')}
      ${M.chapters.length > 1 ? seg('scope', scope, [['chapter', 'This chapter'], ['all', 'Whole text']], 'Key points of') : ''}
      ${name && scope === 'chapter' ? `<p class="hint">${esc(name)}</p>` : ''}
      ${ks.length ? `<ol class="kp">${ks.map((k, n) => `<li><button type="button" data-act="go" data-k="${n}">${esc(k.text)}</button></li>`).join('')}</ol>
        <div class="btn-row"><button type="button" class="btn outline" data-act="quiz">${icon('quiz')}Quiz me</button><button type="button" class="btn primary" data-act="skim">${icon('play')}Listen to these</button></div>`
        : '<p class="muted pad">There isn’t enough text here to pick key points from.</p>'}`;
  };
  const calc = () => { const [a, b] = scopeRange(M, scope); ks = keySentences(M, a, b); };
  calc();
  openSheet(html(), {
    cls: 'tall', label: 'Key points',
    act: {
      scope: (a, e, sh) => { scope = a.dataset.id; calc(); sh.set(html()); },
      go: (a, e, sh) => { sh.close(); PL.segs = null; plJump(ks[+a.dataset.k].a, true); },
      skim: (a, e, sh) => { sh.close(); PL.segs = ks.map(k => [k.a, k.b]); plJump(ks[0].a, true); toast(`${icon('sparkle', 'sm')}Playing ${plural(ks.length, 'key point')}`); },
      quiz: () => openQuiz(scope),
    },
  });
}

/* ---------- quiz: fill in the missing word ---------- */
function openQuiz(scope0) {
  const M = PL.M;
  if (!M) return;
  const scope = scope0 || (M.chapters.length > 1 ? 'chapter' : 'all');
  const [a, b] = scopeRange(M, scope);
  let qs = makeQuiz(M, a, b, 5), k = 0, score = 0, picked = null;
  const html = () => {
    if (qs.length < 2) return `${sheetHead('Quiz')}<p class="lead">There isn’t enough here for a quiz yet. Try a longer text${M.chapters.length > 1 ? ' or the whole book' : ''}.</p><button type="button" class="btn primary wide" data-close>OK</button>`;
    if (k >= qs.length) return `${sheetHead('Quiz done')}<div class="quiz-end">${typeof ART !== 'undefined' ? ART.small('bird') : ''}<p class="big num">${score} of ${qs.length}</p><p class="lead">${score === qs.length ? 'Every one right!' : score >= qs.length / 2 ? 'Nicely done.' : 'Worth another listen.'}</p></div>
      <div class="btn-row"><button type="button" class="btn outline" data-act="again">${icon('redo')}Another quiz</button><button type="button" class="btn primary" data-close>Done</button></div>`;
    const q = qs[k];
    return `${sheetHead(`Question ${k + 1} of ${qs.length}`, 'Which word is missing?')}
      <p class="quiz-q">${esc(q.q).replace('_____', '<span class="blank">_____</span>')}</p>
      <div class="quiz-opts">${q.opts.map(o => { const st = picked === null ? '' : o === q.ans ? ' right' : o === picked ? ' wrong' : ''; return `<button type="button" class="opt-btn${st}" data-act="pick" data-o="${esc(o)}" ${picked !== null ? 'disabled' : ''}>${esc(o)}</button>`; }).join('')}</div>
      ${picked !== null ? `<p class="quiz-fb ${picked === q.ans ? 'good' : 'bad'}">${picked === q.ans ? `${icon('check', 'sm')}Right!` : `${icon('close', 'sm')}It was “${esc(q.ans)}”.`}</p>
        <div class="btn-row"><button type="button" class="btn outline" data-act="hear">${icon('voice')}Hear it</button><button type="button" class="btn primary" data-act="next">${k + 1 < qs.length ? 'Next' : 'See score'}${icon('chev-r')}</button></div>` : ''}`;
  };
  openSheet(html(), {
    cls: 'tall', label: 'Quiz',
    act: {
      pick: (el, e, sh) => { if (picked !== null) return; picked = el.dataset.o; if (picked === qs[k].ans) { score++; buzz(15); } sh.set(html()); },
      next: (el, e, sh) => { k++; picked = null; sh.set(html()); },
      hear: () => { const q = qs[k]; if (PL.playing) plPause(); previewVoice(PL.voice || plVoice(), spanText(M, q.a, q.b)); },
      again: (el, e, sh) => { qs = makeQuiz(M, a, b, 5); k = 0; score = 0; picked = null; sh.set(html()); },
    },
  });
}

/* ---------- how the text looks ---------- */
function lookHtml(inPlayer) {
  const p = S.prefs;
  return `<section class="set"><h3>Theme</h3>${seg('theme', p.theme, [['auto', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']], 'Theme')}</section>
    <section class="set"><h3>Font</h3>${seg('font', p.font, [['serif', '<span class="f-serif">Serif</span>'], ['sans', '<span class="f-sans">Sans</span>'], ['hyper', '<span class="f-hyper">Clear</span>'], ['dyslexic', '<span class="f-dys">Dyslexia</span>']], 'Font')}
      <p class="hint">Clear is Atkinson Hyperlegible, made for low vision. Dyslexia is OpenDyslexic.</p></section>
    <section class="set"><h3>Text size</h3><div class="stepper" role="group" aria-label="Text size"><button type="button" class="icon-btn" data-act="size" data-d="-0.1" aria-label="Smaller">${icon('minus')}</button><output class="num">${Math.round(p.size * 100)}%</output><button type="button" class="icon-btn" data-act="size" data-d="0.1" aria-label="Bigger">${icon('plus')}</button></div></section>
    <section class="set"><h3>Line spacing</h3>${seg('lineH', p.lineH, [['normal', 'Snug'], ['relaxed', 'Roomy'], ['loose', 'Airy']], 'Line spacing')}</section>
    <section class="set"><h3>Highlight</h3>${seg('hl', p.hl, [['both', 'Word & sentence'], ['word', 'Word'], ['sentence', 'Sentence'], ['none', 'None']], 'Highlight')}
      <div class="color-pick" role="radiogroup" aria-label="Highlight colour">${HL_COLORS.map(c => `<button type="button" class="dot hl-${c}${c === p.hlColor ? ' on' : ''}" role="radio" aria-checked="${c === p.hlColor}" data-act="hlColor" data-id="${c}" aria-label="${c}"></button>`).join('')}</div></section>
    <section class="set">${switchRow('autoScroll', 'Follow the voice', 'Scrolls so the words being read stay in view', p.autoScroll)}${switchRow('tapPlay', 'Tap a word to listen from there', '', p.tapPlay)}</section>
    ${inPlayer ? `<section class="set"><h3>View</h3>${seg('view', p.view, [['text', 'Text'], ['player', 'Player']], 'View')}</section>` : ''}`;
}
function lookAct(refresh) {
  const pick = key => (a, e, sh) => { S.prefs[key] = a.dataset.id; save(); applyTheme(); if (key === 'view') setView(a.dataset.id); else if (LV.on) paintNow(); refresh(sh); };
  return {
    theme: pick('theme'), font: pick('font'), lineH: pick('lineH'), hl: pick('hl'), hlColor: pick('hlColor'), view: pick('view'),
    size: (a, e, sh) => { S.prefs.size = Math.round(clamp(S.prefs.size + +a.dataset.d, 0.8, 1.8) * 10) / 10; save(); applyTheme(); if (LV.on) paintNow(); refresh(sh); },
  };
}
function lookChange(e) {
  const el = e.target;
  if (el.name === 'autoScroll' || el.name === 'tapPlay') { S.prefs[el.name] = el.checked; save(); if (el.name === 'autoScroll' && el.checked && LV.on) { LV.userScroll = false; autoScroll(true); } return true; }
  return false;
}
function openLook() {
  const html = () => `${sheetHead('Text & look')}${lookHtml(true)}`;
  openSheet(html(), { cls: 'tall', label: 'Text and look', act: lookAct(sh => sh.set(html())), change: e => lookChange(e) });
}

/* ---------- share the text ---------- */
async function shareText(id) {
  const M = id ? await loadModel(id) : PL.M;
  const it = itemById(id || PL.id);
  if (!M || !it) return;
  const lines = [it.title, it.author ? `by ${it.author}` : '', ''];
  const heads = new Set(M.headLv.keys());
  M.doc.paras.forEach((p, k) => { lines.push(heads.has(k) ? `\n${p}\n` : p); lines.push(''); });
  const name = `${it.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'text'}.txt`;
  const r = await shareFile(new File([lines.join('\n')], name, { type: 'text/plain' }), it.title);
  if (r === 'downloaded') toast(`${icon('check', 'sm')}Saved to your downloads`);
}
