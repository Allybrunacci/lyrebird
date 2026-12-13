/* Lyrebird — Notes: every highlight, note and bookmark, across everything you've listened to */
'use strict';

const NT = { f: 'all', q: '' };
const pctOf = (it, i) => `${Math.floor(i / Math.max(1, it.words - 1) * 100)}%`;
VIEWS.notes = {
  title: 'Notes',
  render() {
    const docs = new Map(S.lib.map(it => [it.id, it]));
    const notes = S.notes.filter(n => docs.has(n.doc)), bms = S.bms.filter(b => docs.has(b.doc));
    const head = pageHead('Notes', notes.length || bms.length ? `${plural(notes.length, 'highlight')} · ${plural(bms.length, 'bookmark')}` : 'Highlights, notes and bookmarks',
      notes.length || bms.length ? `<button type="button" class="btn outline small" data-act="export">${icon('share')}Export</button>` : '');
    if (!notes.length && !bms.length) {
      return `${head}${empty('notes', 'Nothing saved yet', 'While you listen, press and hold on the text to choose some words, then pick a colour to highlight them or add a note. Tap the bookmark at the top to mark a spot.',
        '<a class="btn primary" href="#/library">Go to your library</a>')}`;
    }
    const q = NT.q.trim().toLowerCase();
    const keepN = n => (NT.f === 'all' || NT.f === 'hl' || (NT.f === 'notes' && n.note) || NT.f === `c-${n.color}`) && (!q || n.text.toLowerCase().includes(q) || n.note.toLowerCase().includes(q));
    const keepB = b => (NT.f === 'all' || NT.f === 'bm') && (!q || b.text.toLowerCase().includes(q));
    const groups = new Map();
    for (const n of notes) if (keepN(n)) { if (!groups.has(n.doc)) groups.set(n.doc, []); groups.get(n.doc).push({ k: 'n', i: n.a, at: n.at, n }); }
    for (const b of bms) if (keepB(b)) { if (!groups.has(b.doc)) groups.set(b.doc, []); groups.get(b.doc).push({ k: 'b', i: b.i, at: b.at, b }); }
    const order = Array.from(groups.entries()).sort((x, y) => Math.max(...y[1].map(e => e.at)) - Math.max(...x[1].map(e => e.at)));
    const chips = [['all', 'All'], ['hl', 'Highlights'], ['notes', 'With notes'], ['bm', 'Bookmarks']];
    const row = (it, e) => (e.k === 'n'
      ? `<li class="note-row c-${e.n.color}"><button type="button" class="nr-main" data-act="open" data-doc="${esc(it.id)}" data-i="${e.n.a}"><span class="q">${esc(e.n.text.length > 320 ? e.n.text.slice(0, 318) + '…' : e.n.text)}</span>${e.n.note ? `<span class="n">${icon('note', 'xs')}${esc(e.n.note)}</span>` : ''}<small>${pctOf(it, e.n.a)} · ${fmtDate(e.n.at)}</small></button><button type="button" class="icon-btn small" data-act="edit" data-id="${esc(e.n.id)}" aria-label="Edit highlight">${icon('edit')}</button></li>`
      : `<li class="note-row bm"><button type="button" class="nr-main" data-act="open" data-doc="${esc(it.id)}" data-i="${e.b.i}"><span class="q">${icon('bookmark-on', 'xs')}${esc(e.b.text)}</span><small>${pctOf(it, e.b.i)} · ${fmtDate(e.b.at)}</small></button><button type="button" class="icon-btn small" data-act="delbm" data-id="${esc(e.b.id)}" aria-label="Remove bookmark">${icon('trash')}</button></li>`);
    return `${head}
      <div class="chips hscroll" role="group" aria-label="Show">${chips.map(([id, t]) => `<button type="button" class="chip${NT.f === id ? ' on' : ''}" data-act="f" data-id="${id}" aria-pressed="${NT.f === id}">${t}</button>`).join('')}
        ${NOTE_COLORS.map(c => `<button type="button" class="chip dotchip${NT.f === `c-${c}` ? ' on' : ''}" data-act="f" data-id="c-${c}" aria-pressed="${NT.f === `c-${c}`}" aria-label="Only ${c}"><i class="dot c-${c}"></i></button>`).join('')}</div>
      ${notes.length + bms.length > 8 ? `<label class="search-mini wide"><span class="vh">Search your notes</span>${icon('search', 'sm')}<input type="search" id="nt-q" placeholder="Search your notes" value="${esc(NT.q)}" autocomplete="off"></label>` : ''}
      ${order.length ? order.map(([id, list]) => { const it = docs.get(id); list.sort((x, y) => x.i - y.i); return `<section class="note-group"><a class="ng-head" href="#/listen/${esc(id)}">${coverHtml(it, 'tiny')}<b>${esc(it.title)}</b><small>${list.length}</small></a><ul class="note-list">${list.map(e => row(it, e)).join('')}</ul></section>`; }).join('') : '<p class="muted pad center">Nothing matches.</p>'}`;
  },
  after(view) {
    fillCovers(view);
    const q = $('#nt-q', view);
    if (q) q.addEventListener('input', () => { NT.q = q.value; const pos = q.selectionStart; render(); const n = $('#nt-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } });
    return null;
  },
  act: {
    f: a => { NT.f = a.dataset.id; render(); },
    open: a => openListen(a.dataset.doc, { at: +a.dataset.i }),
    edit: a => { const n = S.notes.find(x => x.id === a.dataset.id); if (n) openNote(n); },
    delbm: a => { const b = S.bms.find(x => x.id === a.dataset.id); if (!b) return; S.bms = S.bms.filter(x => x !== b); save(); render(); toast('Bookmark removed', { undo: () => { S.bms.push(b); save(); render(); } }); },
    export: () => exportNotes(),
  },
};
// All your highlights and notes as a Markdown file (it opens in Notes, Files, or any writing app).
async function exportNotes() {
  const docs = S.lib.filter(it => S.notes.some(n => n.doc === it.id) || S.bms.some(b => b.doc === it.id));
  const out = [`# My notes from Lyrebird`, `_Exported ${fmtDate(Date.now())}_`, ''];
  for (const it of docs) {
    out.push(`## ${it.title}${it.author ? ` — ${it.author}` : ''}`, '');
    const items = S.notes.filter(n => n.doc === it.id).map(n => ({ i: n.a, s: `> ${n.text.replace(/\n/g, ' ')}${n.note ? `\n\n${n.note}` : ''}` }))
      .concat(S.bms.filter(b => b.doc === it.id).map(b => ({ i: b.i, s: `- Bookmark (${pctOf(it, b.i)}): ${b.text}` }))).sort((a, b) => a.i - b.i);
    for (const x of items) out.push(x.s, '');
  }
  const r = await shareFile(new File([out.join('\n')], `lyrebird-notes-${todayKey()}.md`, { type: 'text/markdown' }), 'My notes from Lyrebird');
  if (r === 'downloaded') toast(`${icon('check', 'sm')}Saved to your downloads`);
}
