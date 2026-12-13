/* Lyrebird — your library: what you're listening to, adding things (scan, files, paste, links), folders */
'use strict';

const SRC_LABEL = { paste: 'Pasted text', type: 'Written', scan: 'Scanned pages', photo: 'Photo', web: 'Web page', article: 'Article', wiki: 'Wikipedia', pdf: 'PDF', epub: 'Book', docx: 'Word document', odt: 'Document', rtf: 'Rich text', txt: 'Text file', md: 'Markdown', html: 'Web page', classic: 'Classic', sample: 'Guide' };
const SRC_ICON = { paste: 'clipboard', type: 'edit', scan: 'scan', photo: 'image', web: 'globe', article: 'globe', wiki: 'globe', pdf: 'file', epub: 'book', docx: 'doc', odt: 'doc', rtf: 'doc', txt: 'doc', md: 'doc', html: 'globe', classic: 'feather', sample: 'bird' };
const libWpm = () => { const v = mainVoice(); return Math.max(60, wpmAt(v ? v.uri : '', S.prefs.speed)); };
const progressOf = it => (it.finished ? 1 : it.words > 1 ? clamp(it.pos / (it.words - 1), 0, 1) : 0);
const timeLeft = it => fmtDur(Math.max(0, it.words - 1 - (it.finished ? it.words : it.pos)) / libWpm() * 60000);
const COVER_URLS = new Map();
function coverHtml(it, cls = '') {
  const t = esc(it.title.length > 60 ? it.title.slice(0, 58) + '…' : it.title);
  return `<span class="cover cv${it.color % 6} ${cls}" ${it.cover ? `data-cover="${esc(it.id)}"` : ''} aria-hidden="true"><span class="c-title">${t}</span><span class="c-mark">${icon(SRC_ICON[it.src] || 'doc', 'sm')}</span></span>`;
}
// Book covers are pictures kept on the phone; they're filled in after the page draws.
async function fillCovers(root) {
  for (const el of $$('[data-cover]', root)) {
    const id = el.dataset.cover;
    let url = COVER_URLS.get(id);
    if (!url) { try { const b = await coverGet(id); if (b) { url = URL.createObjectURL(b); COVER_URLS.set(id, url); } } catch (e) { url = null; } }
    if (url && document.contains(el)) { el.style.backgroundImage = `url("${url}")`; el.classList.add('img'); }
  }
}
// Builds a document's model with what the listening screen needs to know about it.
function modelFor(clean, src) {
  const M = buildModel(clean);
  M.src = src || '';
  M.lang = clean.lang || '';
  M.headLv = new Map();
  for (const h of clean.heads) if (h.h) M.headLv.set(h.p, h.lv || 1);
  for (const p of clean.hp) if (!M.headLv.has(p)) M.headLv.set(p, 2);
  return M;
}
// Saves something new: its words go into the phone's storage, its details into your library.
const ADDING = new Set();
const REMOVING = new Set();
async function addText({ title, author = '', src = 'paste', doc, cover = null, url = '', lic = '', book = '' }) {
  const id = uid();
  const lang = cleanLang(doc.lang) || detectLang(doc.paras || []);
  const clean = cleanDoc({ id, paras: doc.paras, heads: doc.heads || [], hp: doc.hp || [], pages: doc.pages, lang });
  if (!clean) throw new Error('There’s nothing to listen to in that.');
  const M = modelFor(clean, src);
  ADDING.add(id);
  try { await dbPut('docs', clean); } catch (e) { ADDING.delete(id); throw new Error('There isn’t enough storage space on this phone for that. Remove some things and try again.'); }
  let hasCover = false;
  if (cover) { try { await coverPut(id, cover); hasCover = true; } catch (e) { hasCover = false; } }
  const it = cleanItem({ id, title: title || guessTitle(clean.paras).title, author, src, words: M.n, created: Date.now(), cover: hasCover, url, lic, lang: clean.lang, heads: M.chapters.length, pages: M.pages ? M.pages.pw.length : 0, folder: S.folders.some(f => f.id === LB.f) ? LB.f : '', book });
  S.lib.unshift(it);
  ADDING.delete(id);
  MODELS.set(id, M);
  save();
  return it;
}

/* ---------- the library ---------- */
const LB = { f: 'all', sort: 'recent', q: '' };
function libRow(it) {
  const p = progressOf(it);
  const state = it.finished ? `<span class="good">${icon('check', 'xs')}Finished</span>` : it.pos ? `${Math.floor(p * 100)}% · ${timeLeft(it)} left` : `${timeLeft(it)}`;
  return `<li class="lib-row"><a class="lib-main" href="#/listen/${esc(it.id)}">${coverHtml(it)}
      <span class="lib-txt"><b>${esc(it.title)}</b><small>${esc([it.author, SRC_LABEL[it.src]].filter(Boolean).join(' · '))}</small>
      <span class="meta">${state}</span>
      ${it.pos && !it.finished ? `<span class="prog" aria-hidden="true"><i style="transform:scaleX(${p.toFixed(3)})"></i></span>` : ''}</span></a>
    <button type="button" class="icon-btn small" data-act="item" data-id="${esc(it.id)}" aria-label="More about ${esc(it.title)}">${icon('more')}</button></li>`;
}
function continueCard() {
  const it = S.lib.filter(x => x.opened && !x.finished && x.pos > 0).sort((a, b) => b.opened - a.opened)[0] || (PL.it && !PL.it.finished && itemById(PL.id));
  if (!it) return '';
  const p = progressOf(it);
  return `<section class="card cont"><a class="cont-main" href="#/listen/${esc(it.id)}">${coverHtml(it, 'big')}<span class="cont-txt"><small class="eyebrow">Continue listening</small><b>${esc(it.title)}</b>
    <span class="prog" aria-hidden="true"><i style="transform:scaleX(${p.toFixed(3)})"></i></span><small>${Math.floor(p * 100)}% · ${timeLeft(it)} left at ${fmtX(S.prefs.speed)}</small></span></a>
    <button type="button" class="play-btn sm" data-act="resume" data-id="${esc(it.id)}" aria-label="Listen to ${esc(it.title)}">${icon(PL.playing && PL.id === it.id ? 'pause' : 'play')}</button></section>`;
}
const QUICK = [['scan', 'scan', 'Scan'], ['import', 'file', 'Import'], ['paste', 'clipboard', 'Paste'], ['link', 'link', 'Link'], ['classics', 'feather', 'Classics']];
function quickAdd() {
  return `<div class="quick hscroll" role="group" aria-label="Add">${QUICK.map(([a, ic, t]) => a === 'import'
    ? `<label class="quick-btn">${icon(ic)}<span>${t}</span><input type="file" class="vh" data-file="import" accept="${IMPORT_ACCEPT}"></label>`
    : `<button type="button" class="quick-btn" data-act="q-${a}">${icon(ic)}<span>${t}</span></button>`).join('')}</div>`;
}
const IMPORT_ACCEPT = '.pdf,.epub,.docx,.odt,.rtf,.txt,.md,.markdown,.html,.htm,application/pdf,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/rtf,text/rtf,text/plain,text/markdown,text/html';
VIEWS.library = {
  title: 'Library',
  render() {
    const all = S.lib;
    const head = pageHead('Library', all.length ? `${plural(all.length, 'thing')} to listen to` : 'Listen to anything', `<button type="button" class="btn primary small" data-act="add">${icon('plus')}Add</button>`);
    if (!all.length) {
      return `${head}${empty('library', 'Your library is empty', 'Scan pages from a book, import a PDF, EPUB or Word document, paste an article, or pick a free classic. Your iPhone reads it to you.',
        `<div class="stack narrow"><button type="button" class="btn primary wide" data-act="add">${icon('plus')}Add something to listen to</button><button type="button" class="btn outline wide" data-act="sample">${icon('bird')}Try the quick guide</button><a class="btn ghost wide" href="#/classics">${icon('feather')}Browse free classics</a></div>`)}`;
    }
    const inF = LB.f === 'all' ? () => true : LB.f === 'done' ? x => !!x.finished : LB.f === 'new' ? x => !x.pos && !x.finished : x => x.folder === LB.f;
    const q = LB.q.trim().toLowerCase();
    const list = all.filter(inF).filter(x => !q || x.title.toLowerCase().includes(q) || x.author.toLowerCase().includes(q));
    const by = { recent: (a, b) => (b.opened || b.created) - (a.opened || a.created), added: (a, b) => b.created - a.created, title: (a, b) => a.title.localeCompare(b.title), progress: (a, b) => progressOf(b) - progressOf(a) }[LB.sort];
    list.sort(by);
    const chips = [['all', 'All'], ['new', 'Not started'], ['done', 'Finished']].concat(S.folders.map(f => [f.id, esc(f.name)]));
    return `${head}${continueCard()}${quickAdd()}
      <div class="lib-tools">
        <div class="chips hscroll" role="group" aria-label="Show">${chips.map(([id, t]) => `<button type="button" class="chip${LB.f === id ? ' on' : ''}" data-act="filter" data-id="${esc(id)}" aria-pressed="${LB.f === id}">${S.folders.some(f => f.id === id) ? icon('folder', 'xs') : ''}${t}</button>`).join('')}<button type="button" class="chip ghost" data-act="folders">${icon('folder', 'xs')}Folders</button></div>
        <div class="lib-row2">${all.length > 5 ? `<label class="search-mini"><span class="vh">Search your library</span>${icon('search', 'sm')}<input type="search" id="lib-q" placeholder="Search" value="${esc(LB.q)}" autocomplete="off"></label>` : '<span></span>'}
          <label class="sort"><span class="vh">Sort by</span><select id="lib-sort">${[['recent', 'Recent'], ['added', 'Date added'], ['title', 'Title'], ['progress', 'Progress']].map(([v, t]) => `<option value="${v}" ${LB.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      </div>
      ${list.length ? `<ul class="lib-list">${list.map(libRow).join('')}</ul>` : `<p class="muted pad center">${q ? 'Nothing matches that.' : 'Nothing here yet.'}</p>`}`;
  },
  after(view) {
    fillCovers(view);
    const q = $('#lib-q', view), sort = $('#lib-sort', view);
    const onQ = () => { LB.q = q.value; const pos = q.selectionStart; render(); const n = $('#lib-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } };
    if (q) q.addEventListener('input', onQ);
    if (sort) sort.addEventListener('change', () => { LB.sort = sort.value; render(); });
    const onFile = e => { const el = e.target; if (el.dataset.file === 'import' && el.files && el.files[0]) { const f = el.files[0]; el.value = ''; runImport(f); } };
    view.addEventListener('change', onFile);
    return () => view.removeEventListener('change', onFile);
  },
  act: {
    add: () => openAdd(),
    sample: () => addGuide(true),
    item: a => openItem(a.dataset.id),
    filter: a => { LB.f = a.dataset.id; render(); },
    folders: () => openFolders(),
    resume: a => { const id = a.dataset.id; if (PL.id === id && PL.playing) { plPause(); render(); return; } openListen(id, { play: true }); },
    'q-scan': () => openScan(), 'q-paste': () => openPaste(), 'q-link': () => openLink(), 'q-classics': () => go('#/classics'),
  },
};

/* ---------- one thing: details, rename, folder, start again, finished, share, remove ---------- */
function openItem(id) {
  const it = itemById(id);
  if (!it) return;
  const html = () => `${sheetHead('About this')}
    <div class="item-head">${coverHtml(it, 'big')}<div><label class="label" for="it-title">Title</label><input id="it-title" type="text" maxlength="200" value="${esc(it.title)}">
      <label class="label" for="it-author">Author</label><input id="it-author" type="text" maxlength="120" value="${esc(it.author)}" placeholder="Optional"></div></div>
    <label class="label" for="it-folder">Folder</label><select id="it-folder"><option value="">No folder</option>${S.folders.map(f => `<option value="${esc(f.id)}" ${it.folder === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}<option value="+">New folder…</option></select>
    <ul class="facts"><li><span>Kind</span><b>${SRC_LABEL[it.src]}${it.lang && baseLang(it.lang) !== 'en' ? ` · ${esc(langLabel(it.lang, true))}` : ''}</b></li><li><span>Length</span><b>${fmtInt(it.words)} words · ${fmtDur(it.words / libWpm() * 60000)} at ${fmtX(S.prefs.speed)}</b></li>
      ${it.heads > 1 ? `<li><span>Chapters</span><b>${it.heads}</b></li>` : ''}${it.pages ? `<li><span>Pages</span><b>${it.pages}</b></li>` : ''}<li><span>Added</span><b>${fmtDate(it.created)}</b></li>
      <li><span>Progress</span><b>${it.finished ? `Finished ${fmtDate(it.finished)}` : `${Math.floor(progressOf(it) * 100)}%`}</b></li>
      ${it.heard ? `<li><span>Listened</span><b>${fmtK(it.heard)} words in ${fmtDur(it.ms)}</b></li>` : ''}</ul>
    ${it.lic ? `<p class="attrib">${it.src === 'wiki' ? `From Wikipedia${it.url ? ` (<a href="${esc(it.url)}" target="_blank" rel="noopener">the article</a>)` : ''}, shared under ${esc(it.lic)}.` : esc(it.lic)}</p>` : it.url ? `<p class="attrib">From <a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(new URL(it.url).hostname)}</a></p>` : ''}
    <div class="stack"><a class="btn primary wide" href="#/listen/${esc(it.id)}">${icon('play')}${it.pos && !it.finished ? 'Carry on listening' : 'Listen'}</a>
      ${it.pos || it.finished ? `<button type="button" class="btn outline wide" data-act="restart">${icon('redo')}Start from the beginning</button>` : ''}
      <button type="button" class="btn outline wide" data-act="finished">${icon('check')}${it.finished ? 'Mark as not finished' : 'Mark as finished'}</button>
      <button type="button" class="btn outline wide" data-act="share">${icon('share')}Share the text</button>
      <button type="button" class="btn ghost wide danger-text" data-act="del">${icon('trash')}Remove from library</button></div>`;
  const commit = sh => {
    const t = ($('#it-title', sh.el) || {}).value, a = ($('#it-author', sh.el) || {}).value;
    if (t !== undefined && t.trim() && (t.trim() !== it.title || (a || '').trim() !== it.author)) { it.title = t.trim().slice(0, 200); it.author = (a || '').trim().slice(0, 120); save(); return true; }
    return false;
  };
  openSheet(html(), {
    cls: 'tall', label: 'About this',
    onOpen: sh => fillCovers(sh.el),
    onClose: sh => { if (commit(sh) && UI.cur !== 'listen') render(); },
    change: (e, sh) => {
      if (e.target.id !== 'it-folder') return;
      const v = e.target.value;
      if (v === '+') { commit(sh); newFolder(f => { it.folder = f.id; save(); if (UI.cur === 'library') render(); openItem(it.id); }); return; }
      it.folder = v;
      save();
      if (UI.cur === 'library') render();
    },
    act: {
      restart: (a, e, sh) => { it.pos = 0; it.finished = 0; if (PL.id === it.id) plJump(0, false); save(); sh.close(); go(`#/listen/${it.id}`); },
      finished: (a, e, sh) => { it.finished = it.finished ? 0 : Date.now(); if (!it.finished && it.pos >= it.words - 1) it.pos = 0; save(); sh.set(html()); fillCovers(sh.el); if (UI.cur === 'library') render(); },
      share: (a, e, sh) => { commit(sh); shareText(it.id); },
      del: (a, e, sh) => { commit(sh); sh.close(); removeText(it); },
    },
  });
}
function removeText(it) {
  const i = S.lib.indexOf(it);
  if (i < 0) return;
  if (PL.id === it.id) { plPause(); PL.recent = false; PL.id = ''; PL.it = null; PL.M = null; }
  S.lib.splice(i, 1);
  MODELS.delete(it.id);
  REMOVING.add(it.id);
  save();
  if (UI.cur === 'listen') go('#/library'); else render();
  let undone = false;
  toast(`Removed ${esc(it.title.length > 40 ? it.title.slice(0, 38) + '…' : it.title)}`, { undo: () => { undone = true; REMOVING.delete(it.id); if (!itemById(it.id)) S.lib.splice(Math.min(i, S.lib.length), 0, it); save(); if (UI.cur === 'library') render(); } });
  // The words (and your notes on them) stay a few seconds so Undo can bring them back.
  setTimeout(() => {
    REMOVING.delete(it.id);
    if (undone || itemById(it.id)) return;
    dbDel('docs', it.id).catch(() => {});
    dbDel('covers', it.id).catch(() => {});
    S.notes = S.notes.filter(n => n.doc !== it.id);
    S.bms = S.bms.filter(b => b.doc !== it.id);
    save();
  }, 9000);
}

/* ---------- folders ---------- */
function newFolder(then) {
  openSheet(`${sheetHead('New folder')}<form data-form="folder"><label class="label" for="nf-name">Name</label><input id="nf-name" type="text" maxlength="60" placeholder="e.g. Work, Study, Bedtime" required>
    <div class="btn-row"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">${icon('check')}Make folder</button></div></form>`, {
    label: 'New folder',
    onOpen: sh => $('#nf-name', sh.el).focus(),
    submit: (e, sh) => { const name = $('#nf-name', sh.el).value.trim().slice(0, 60); if (!name) return; const f = { id: uid(), name }; S.folders.push(f); save(); sh.close(); if (then) then(f); else if (UI.cur === 'library') render(); },
  });
}
function openFolders() {
  const html = () => `${sheetHead('Folders', 'Keep work, study and bedtime listening apart.')}
    ${S.folders.length ? `<ul class="folder-list">${S.folders.map(f => `<li><span class="fl-ico">${icon('folder')}</span><input type="text" maxlength="60" value="${esc(f.name)}" data-fid="${esc(f.id)}" aria-label="Folder name"><small>${S.lib.filter(x => x.folder === f.id).length}</small><button type="button" class="icon-btn small" data-act="delf" data-id="${esc(f.id)}" aria-label="Delete folder ${esc(f.name)}">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="muted pad">No folders yet.</p>'}
    <button type="button" class="btn primary wide" data-act="newf">${icon('plus')}New folder</button>
    <p class="hint">Move something into a folder from its ${icon('more', 'xs')} menu. Deleting a folder keeps what’s in it.</p>`;
  openSheet(html(), {
    label: 'Folders',
    change: e => { const fid = e.target.dataset.fid; const f = S.folders.find(x => x.id === fid); if (f && e.target.value.trim()) { f.name = e.target.value.trim().slice(0, 60); save(); if (UI.cur === 'library') render(); } },
    act: {
      newf: () => newFolder(() => { if (UI.cur === 'library') render(); openFolders(); }),
      delf: (a, e, sh) => { const f = S.folders.find(x => x.id === a.dataset.id); if (!f) return; S.folders = S.folders.filter(x => x !== f); for (const it of S.lib) if (it.folder === f.id) it.folder = ''; if (LB.f === f.id) LB.f = 'all'; save(); sh.set(html()); if (UI.cur === 'library') render(); },
    },
  });
}

/* ---------- adding something to listen to ---------- */
function openAdd() {
  const opt = (act, ic, t, sub) => `<button type="button" class="add-opt" data-act="${act}">${icon(ic)}<b>${t}</b><small>${sub}</small></button>`;
  openSheet(`${sheetHead('Add something to listen to')}
    <div class="add-grid">
      ${opt('scan', 'scan', 'Scan pages', 'Photos of a book or letter')}
      <label class="add-opt file">${icon('file')}<b>Import a file</b><small>PDF, EPUB, Word, text</small><input type="file" class="vh" data-file="import" accept="${IMPORT_ACCEPT}"></label>
      ${opt('shots', 'image', 'Photos & screenshots', 'Read the text in a picture')}
      ${opt('paste', 'clipboard', 'Paste text', 'From anywhere')}
      ${opt('link', 'link', 'Web link', 'Or search Wikipedia')}
      ${opt('article', 'globe', 'Article from Safari', 'Paste what you copied')}
      ${opt('type', 'edit', 'Write or dictate', 'Type, or talk to the keyboard')}
      <a class="add-opt" href="#/classics">${icon('feather')}<b>Free classics</b><small>Public-domain books</small></a>
    </div>
    <button type="button" class="btn ghost wide" data-act="safari">${icon('share')}Set up “Listen with Lyrebird” in Safari</button>`, {
    label: 'Add something to listen to',
    change: (e, sh) => { const el = e.target; if (el.dataset.file === 'import' && el.files && el.files[0]) { const f = el.files[0]; sh.close(); runImport(f); } },
    act: { scan: () => openScan(), shots: () => openScan(), paste: () => openPaste(), type: () => openPaste('', 'type'), link: () => openLink(), article: () => pasteArticle(), safari: () => openSafariGuide() },
  });
}
async function runImport(file) {
  const sh = openSheet(`${sheetHead('Adding')}<p class="lead">${esc(file.name)}</p><div class="loadbar"><i id="imp-bar"></i></div><p class="muted" id="imp-msg">Reading the file…</p>`, { label: 'Adding a file' });
  try {
    const r = await importFile(file, f => { const b = $('#imp-bar', sh.el); if (b) b.style.transform = `scaleX(${f.toFixed(3)})`; });
    const it = await addText(r);
    if (!sh.closed) sh.close();
    toast(`${icon('check', 'sm')}Added: ${fmtK(it.words)} words`);
    go(`#/listen/${it.id}`);
  } catch (e) {
    if (sh.closed) return;
    if (e.image) { sh.close(); openScan({ files: [file] }); return; }
    if (e.scanned) {
      sh.set(`${sheetHead('This PDF is scanned pages')}<p class="lead">It’s pictures of pages, with no text in them. Lyrebird can read the words in the pictures on your phone. That takes a few seconds a page${e.pageCount > 40 ? ` (about ${Math.ceil(e.pageCount * 6 / 60)} minutes for ${e.pageCount} pages)` : ''}.</p>
        <div class="btn-row"><button type="button" class="btn ghost" data-close>Not now</button><button type="button" class="btn primary" data-act="ocr">${icon('scan')}Read the pages</button></div>`);
      sh.opts.act = { ocr: () => { sh.close(); ocrPdf(file); } };
      return;
    }
    sh.set(`${sheetHead('Couldn’t add that')}<p class="lead">${esc(e.message || 'Something went wrong.')}</p><button type="button" class="btn primary wide" data-close>OK</button>`);
  }
}
async function readClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('nope');
  return navigator.clipboard.readText();
}
async function saveTyped(text, title, src) {
  const doc = textToDoc(text);
  if (!doc.paras.length) throw new Error('There’s no text in that.');
  let t = (title || '').trim();
  if (!t) {
    const g = guessTitle(doc.paras, src === 'type' ? 'My writing' : 'Pasted text');
    t = g.title;
    if (g.used && doc.paras.length > 1 && src !== 'scan') { doc.paras.shift(); doc.heads = doc.heads.map(h => ({ ...h, p: h.p - 1 })).filter(h => h.p >= 0); doc.hp = doc.hp.map(p => p - 1).filter(p => p >= 0); }
  }
  return addText({ title: t, src, doc });
}
function openPaste(prefill = '', mode = 'paste') {
  const typing = mode === 'type';
  openSheet(`${sheetHead(typing ? 'Write or dictate' : 'Paste text')}
    ${typing ? `<p class="hint">${icon('mic', 'sm')}To dictate, tap the microphone on the keyboard and talk.</p>` : ''}
    <label class="label" for="pt-title">Title <span class="muted">Optional</span></label><input id="pt-title" type="text" maxlength="200" placeholder="Taken from the first line if you leave it blank">
    <label class="label" for="pt-text">Text</label><textarea id="pt-text" rows="10" placeholder="${typing ? 'Type or dictate here' : 'Paste or type here'}">${esc(prefill)}</textarea>
    <p class="field-err" id="pt-err" hidden>${icon('alert', 'sm')}There’s no text yet.</p>
    <div class="btn-row">${typing ? '' : `<button type="button" class="btn outline" data-act="clip">${icon('clipboard')}Paste</button>`}<button type="button" class="btn primary" data-act="save">${icon('play')}Listen</button></div>`, {
    cls: 'tall', label: typing ? 'Write or dictate' : 'Paste text',
    onOpen: sh => { if (typing) $('#pt-text', sh.el).focus(); },
    act: {
      clip: async (a, e, sh) => { try { const t = await readClipboard(); if (t) { $('#pt-text', sh.el).value = t; $('#pt-err', sh.el).hidden = true; } else toast('Nothing to paste: copy some text first.'); } catch (err) { toast('Tap in the box, then tap Paste.'); $('#pt-text', sh.el).focus(); } },
      save: async (a, e, sh) => {
        const text = $('#pt-text', sh.el).value;
        if (!text.trim()) { $('#pt-err', sh.el).hidden = false; return; }
        try { const it = await saveTyped(text, $('#pt-title', sh.el).value, typing ? 'type' : 'paste'); sh.close(); go(`#/listen/${it.id}`); } catch (err) { toast(esc(err.message)); }
      },
    },
  });
}

/* ---------- links: Wikipedia works directly; most other websites only through Safari ---------- */
function openLink(prefill = '') {
  let results = null, busy = false, msg = '';
  const html = () => `${sheetHead('Web link', 'Paste a link to a page, or search Wikipedia.')}
    <form class="search-row" data-form="link"><span class="search-ico">${icon('link')}</span><input id="ln-q" type="search" inputmode="url" enterkeyhint="go" placeholder="https://… or a topic" value="${esc(prefill)}" autocomplete="off" autocapitalize="off"></form>
    <div class="btn-row"><button type="button" class="btn outline" data-act="clip">${icon('clipboard')}Paste</button><button type="button" class="btn primary" data-act="go" ${busy ? 'disabled' : ''}>${busy ? 'Getting it…' : `${icon('download')}Get it`}</button></div>
    ${msg ? `<div class="note-card warn">${icon('alert')}<div><p>${msg}</p></div></div>` : ''}
    ${results ? (results.length ? `<p class="label">Wikipedia</p><ul class="hits">${results.map((r, k) => `<li><button type="button" data-act="wiki" data-k="${k}"><b>${esc(r.t)}</b>${r.d ? `<span>${esc(r.d)}</span>` : ''}</button></li>`).join('')}</ul>` : '<p class="muted pad">No Wikipedia articles found.</p>') : ''}
    <p class="hint">Most websites don’t let other apps download their pages. For those, use <button type="button" class="linkish" data-act="safari">Listen with Lyrebird in Safari</button>.</p>`;
  const get = async sh => {
    const v = ($('#ln-q', sh.el).value || '').trim();
    prefill = v;
    if (!v) return;
    busy = true; msg = ''; sh.set(html());
    try {
      if (/^(https?:\/\/|www\.)/i.test(v)) {
        const r = await importLink(/^www\./i.test(v) ? `https://${v}` : v);
        const it = await addText(r);
        sh.close();
        go(`#/listen/${it.id}`);
        return;
      }
      results = await wikiSearch(v);
    } catch (e) {
      msg = e.blocked ? 'That website doesn’t let other apps download its pages. Open it in Safari and use <b>Listen with Lyrebird</b>, or copy the article and paste it here.' : esc(navigator.onLine === false ? 'You’re offline. Links need the internet.' : e.message || 'That didn’t work.');
    }
    busy = false;
    if (!sh.closed) sh.set(html());
  };
  openSheet(html(), {
    cls: 'tall', label: 'Web link',
    onOpen: sh => $('#ln-q', sh.el).focus(),
    submit: (e, sh) => get(sh),
    act: {
      go: (a, e, sh) => get(sh),
      clip: async (a, e, sh) => { try { const t = (await readClipboard() || '').trim(); if (t) { $('#ln-q', sh.el).value = t; prefill = t; } } catch (err) { $('#ln-q', sh.el).focus(); toast('Tap in the box, then tap Paste.'); } },
      safari: () => openSafariGuide(),
      wiki: async (a, e, sh) => {
        const r = results[+a.dataset.k];
        busy = true; sh.set(html());
        try { const art = await wikiArticle(r.t); const it = await addText(art); sh.close(); go(`#/listen/${it.id}`); } catch (err) { busy = false; msg = esc(err.message || 'Wikipedia didn’t answer.'); if (!sh.closed) sh.set(html()); }
      },
    },
  });
}
// Text copied from Safari (with the shortcut, or Reader view › select all › copy).
async function pasteArticle() {
  let text = '';
  try { text = await readClipboard(); } catch (e) { openPaste(); toast('Tap in the box and paste the article.'); return; }
  text = (text || '').trim();
  if (!text) { openSafariGuide('Nothing’s been copied yet.'); return; }
  if (/^https?:\/\/\S+$/i.test(text)) { openLink(text); return; }
  try {
    const it = await saveTyped(text, '', 'article');
    closeSheet(true);
    toast(`${icon('check', 'sm')}Article added: ${fmtK(it.words)} words`);
    go(`#/listen/${it.id}`);
  } catch (e) { toast(esc(e.message)); }
}
function openSafariGuide(problem) {
  S.hide.safari = true;
  save();
  openSheet(`${sheetHead('Listen to articles from Safari')}
    ${problem ? `<div class="note-card warn">${icon('alert')}<div><p>${esc(problem)}</p></div></div>` : ''}
    <p>Web apps can’t appear in Safari’s share sheet, so a shortcut copies the article for you. Set it up once:</p>
    <ol class="steps"><li>Open the <b>Shortcuts</b> app and tap <b>+</b>.</li>
      <li>Tap <b>ⓘ</b> and turn on <b>Show in Share Sheet</b>. Set it to receive <b>Safari web pages</b>.</li>
      <li>Add the action <b>Get Article using Safari Reader</b>.</li>
      <li>Add <b>Text</b>, and put in <i>Article › Title</i>, a new line, then <i>Article › Body</i>.</li>
      <li>Add <b>Copy to Clipboard</b>. Name the shortcut <b>Listen with Lyrebird</b>.</li></ol>
    <p><b>To use it:</b> in Safari tap Share › <b>Listen with Lyrebird</b>, open Lyrebird, and tap <b>Add</b> › <b>Article from Safari</b>.</p>
    <p class="hint">No shortcut? Open the page in Safari’s Reader view, select all the text, copy it, and paste it here.</p>
    <button type="button" class="btn primary wide" data-act="try">${icon('clipboard')}Paste the article now</button>`, { cls: 'tall', label: 'Listen to articles from Safari', act: { try: () => pasteArticle() } });
}
