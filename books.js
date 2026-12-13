/* Lyrebird — Classics: free public-domain books (from Project Gutenberg), downloaded when you add one */
'use strict';

const BOOKS = { list: null, loading: null, failed: false };
function loadBooks() {
  if (BOOKS.list) return Promise.resolve(BOOKS.list);
  if (!BOOKS.loading) {
    BOOKS.loading = fetch('books/index.json').then(r => { if (!r.ok) throw new Error('HTTP'); return r.json(); })
      .then(j => { BOOKS.list = arr(j.books); BOOKS.failed = false; return BOOKS.list; })
      .catch(e => { BOOKS.loading = null; BOOKS.failed = true; throw e; });
  }
  return BOOKS.loading;
}
const bookInLib = id => S.lib.find(x => x.book === id) || null;
const bookCover = (b, k, cls = '') => `<span class="cover cv${k % 6} book ${cls}" aria-hidden="true"><span class="c-title">${esc(b.title)}</span><span class="c-author">${esc(b.author)}</span></span>`;
VIEWS.classics = {
  title: 'Classics',
  render() {
    const head = pageHead('Classics', 'Free public-domain books, read by your iPhone');
    if (!BOOKS.list) return `${head}${BOOKS.failed ? `<div class="note-card warn">${icon('alert')}<div><p>Couldn’t load the list of classics. You may be offline.</p><button type="button" class="btn outline small" data-act="retry">Try again</button></div></div>` : '<p class="loading pad">Loading…</p>'}`;
    const wpm = libWpm();
    return `${head}<ul class="books">${BOOKS.list.map((b, k) => {
      const have = bookInLib(b.id);
      return `<li><button type="button" class="book-row" data-act="book" data-id="${esc(b.id)}">${bookCover(b, k)}<span class="bk-txt"><b>${esc(b.title)}</b><small>${esc(b.author)} · ${esc(String(b.year))}</small>
        <span class="meta">${have ? `<span class="good">${icon('check', 'xs')}In your library</span> · ` : ''}${fmtDur(b.words / wpm * 60000)} at ${fmtX(S.prefs.speed)}</span><span class="blurb">${esc(b.blurb)}</span></span></button></li>`;
    }).join('')}</ul>
    <p class="fine">These books are in the public domain. The texts come from <a href="https://www.gutenberg.org" target="_blank" rel="noopener">Project Gutenberg</a>, where there are thousands more: download any book’s EPUB there and add it with Import.</p>`;
  },
  after() {
    if (!BOOKS.list && !BOOKS.failed) loadBooks().then(() => { if (UI.cur === 'classics') render(); }).catch(() => { if (UI.cur === 'classics') render(); });
    return null;
  },
  act: {
    retry: () => { BOOKS.failed = false; render(); loadBooks().then(() => render()).catch(() => render()); },
    book: a => openBook(a.dataset.id),
  },
};
function openBook(id) {
  const k = BOOKS.list.findIndex(x => x.id === id), b = BOOKS.list[k];
  if (!b) return;
  const have = bookInLib(id);
  openSheet(`${sheetHead(esc(b.title))}
    <div class="item-head">${bookCover(b, k, 'big')}<div><p class="lead">${esc(b.author)}, ${esc(String(b.year))}</p><p class="muted small">${fmtInt(b.words)} words · ${plural(b.chapters, 'chapter')} · about ${fmtDur(b.words / libWpm() * 60000)} at ${fmtX(S.prefs.speed)}</p></div></div>
    <p>${esc(b.blurb)}</p>
    <p class="attrib">Public domain. Text from Project Gutenberg${b.trans ? `, translated by ${esc(b.trans)}` : ''}.</p>
    ${have ? `<a class="btn primary wide" href="#/listen/${esc(have.id)}">${icon('play')}${have.pos ? 'Carry on listening' : 'Listen'}</a>` : `<button type="button" class="btn primary wide" data-act="add">${icon('download')}Add to my library</button>`}`, {
    label: b.title,
    act: { add: (a, e, sh) => addBook(b, sh) },
  });
}
async function addBook(b, sh) {
  const btn = $('[data-act="add"]', sh.el);
  if (btn) { btn.disabled = true; btn.innerHTML = `${icon('download')}Downloading…`; }
  try {
    const r = await fetch(`books/${encodeURIComponent(b.id)}.json`);
    if (!r.ok) throw new Error('HTTP');
    const j = await r.json();
    const it = await addText({ title: j.title || b.title, author: j.author || b.author, src: 'classic', doc: { paras: arr(j.paras), heads: arr(j.heads), hp: arr(j.heads).map(h => h.p), lang: 'en' }, lic: `Public domain. Text from Project Gutenberg${b.trans ? `, translated by ${b.trans}` : ''}.`, book: b.id });
    if (!sh.closed) sh.close();
    toast(`${icon('check', 'sm')}Added ${esc(b.title)}`);
    go(`#/listen/${it.id}`);
  } catch (e) {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon('download')}Add to my library`; }
    toast('Couldn’t download that book. Classics need the internet to download; after that they work offline.', { ms: 6000 });
  }
}
