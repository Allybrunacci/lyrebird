/* Lyrebird — reading text from photos of pages, screenshots and scanned PDFs, on the phone (Tesseract OCR).
   Nothing is uploaded: the scanner downloads once and then works offline. */
'use strict';

const OCR = { worker: null, loading: null, onLog: null, ready: false };
function loadScript(src) {
  return new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('The scanner couldn’t load. Check you’re online the first time you scan.')); document.head.append(s); });
}
async function ocrWorker() {
  if (OCR.worker) return OCR.worker;
  if (OCR.loading) return OCR.loading;
  OCR.loading = (async () => {
    if (typeof Tesseract === 'undefined') await loadScript('vendor/ocr/tesseract.min.js');
    const abs = p => new URL(p, location.href).href;
    const w = await Tesseract.createWorker('eng', 1, {
      workerPath: abs('vendor/ocr/worker.min.js'), corePath: abs('vendor/ocr/'), langPath: abs('vendor/ocr'),
      workerBlobURL: false, gzip: true,
      logger: m => { if (OCR.onLog) { try { OCR.onLog(m); } catch (e) { /* ignore */ } } },
      errorHandler: e => console.warn('scanner', e),
    });
    OCR.worker = w;
    OCR.ready = true;
    return w;
  })();
  try { return await OCR.loading; } catch (e) { OCR.loading = null; throw new Error('The scanner couldn’t start. The first time, it needs the internet to download (about 7 MB).'); }
}
function openImage(file) {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve({ img: im, url });
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture couldn’t be opened.')); };
    im.src = url;
  });
}
// A clean grey copy of the picture at a size the scanner reads well. Light text on dark is turned round.
function prepCanvas(src, w, h) {
  const big = Math.max(w, h);
  const s = big > 2400 ? 2400 / big : big < 1100 ? Math.min(2.2, 1500 / big) : 1;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), a = d.data;
  let tot = 0;
  for (let i = 0; i < a.length; i += 4) { const y = (a[i] * 299 + a[i + 1] * 587 + a[i + 2] * 114) / 1000; a[i] = a[i + 1] = a[i + 2] = y; tot += y; }
  if (tot / (a.length / 4) < 105) for (let i = 0; i < a.length; i += 4) { a[i] = a[i + 1] = a[i + 2] = 255 - a[i]; }
  g.putImageData(d, 0, 0);
  return c;
}
// Scanner text to paragraphs: page numbers and stray marks go, lines are joined back into paragraphs.
function ocrToDoc(text) {
  const lines = tidy(text).split('\n').filter(l => !/^\s*[-–—(]?\s*\d{1,4}\s*[-–—)]?\s*$/.test(l) && !/^\s*[^\p{L}\p{N}\s]{1,6}\s*$/u.test(l));
  return textToDoc(lines.join('\n'), { join: true });
}
async function ocrCanvas(canvas, onPct) {
  const w = await ocrWorker();
  OCR.onLog = m => { if (m.status === 'recognizing text' && onPct) onPct(m.progress || 0); };
  try {
    const { data } = await w.recognize(canvas);
    return { text: data.text || '', conf: data.confidence || 0 };
  } finally { OCR.onLog = null; }
}
async function ocrFile(file, onPct) {
  const { img, url } = await openImage(file);
  try {
    const c = prepCanvas(img, img.naturalWidth, img.naturalHeight);
    return await ocrCanvas(c, onPct);
  } finally { URL.revokeObjectURL(url); }
}
async function thumbOf(file) {
  try { const b = await shrinkImage(file, 160); return b ? URL.createObjectURL(b) : ''; } catch (e) { return ''; }
}

/* ---------- the scanner: take photos of pages (or pick photos and screenshots), then listen ---------- */
function openScan(opts = {}) {
  const pages = [];
  let title = '', running = false, warm = '', editing = -1;
  const wordsIn = t => (t.match(/\S+/g) || []).length;
  const doneCount = () => pages.filter(p => p.status === 'done' && p.words).length;
  const pageRow = (p, k) => `<li class="scan-page ${p.status}">${p.thumb ? `<img src="${esc(p.thumb)}" alt="">` : `<span class="thumb-ph">${icon('image')}</span>`}
      <span class="sp-txt"><b>Page ${k + 1}</b><small>${p.status === 'done' ? (p.words ? `${plural(p.words, 'word')}${p.conf && p.conf < 60 ? ' · hard to read, check it' : ''}` : 'No words found') : p.status === 'run' ? `Reading… ${Math.round(p.pct * 100)}%` : p.status === 'fail' ? esc(p.err || 'Couldn’t read this one') : 'Waiting'}</small>
      ${p.status === 'run' ? `<span class="prog" aria-hidden="true"><i style="transform:scaleX(${p.pct.toFixed(3)})"></i></span>` : ''}</span>
      ${p.status === 'done' && p.words ? `<button type="button" class="icon-btn small" data-act="edit" data-k="${k}" aria-label="Check the text of page ${k + 1}">${icon('edit')}</button>` : ''}
      <button type="button" class="icon-btn small" data-act="drop" data-k="${k}" aria-label="Remove page ${k + 1}">${icon('close')}</button></li>`;
  const listHtml = () => (pages.length ? `<ol class="scan-pages">${pages.map(pageRow).join('')}</ol>` : `<div class="note-card">${icon('scan')}<div><p><b>For the best results</b>: lay the page flat in good light, hold the phone straight above it and fill the frame with the text.</p></div></div>`);
  const warmHtml = () => (warm ? `${icon('download', 'sm')}${esc(warm)}` : !OCR.ready ? 'The first scan downloads the scanner (about 7 MB). After that it works offline.' : '');
  const mainHtml = () => `${sheetHead('Scan pages', 'Photograph pages of a book, a letter or a screenshot. The text is read on your phone.')}
    <div class="scan-btns"><label class="btn primary">${icon('camera')}Take a photo<input type="file" accept="image/*" capture="environment" data-file="cam" class="vh"></label>
      <label class="btn outline">${icon('image')}Choose photos<input type="file" accept="image/*" multiple data-file="pick" class="vh"></label></div>
    <p class="hint" id="scan-warm">${warmHtml()}</p>
    <div id="scan-list">${listHtml()}</div>
    <label class="label" for="sc-title">Title <span class="muted">Optional</span></label><input id="sc-title" type="text" maxlength="200" value="${esc(title)}" placeholder="e.g. Chapter 4">
    <div class="btn-row"><button type="button" class="btn ghost" data-act="live">${icon('scan')}Use Live Text</button><button type="button" class="btn primary" id="scan-save" data-act="save" ${doneCount() && !running ? '' : 'disabled'}>${icon('play')}Listen</button></div>`;
  const editHtml = () => `${sheetHead(`Page ${editing + 1}`, 'Fix anything the scanner got wrong.')}<label class="label" for="pg-text">Text</label><textarea id="pg-text" rows="14">${esc(pages[editing].text)}</textarea>
    <div class="btn-row"><button type="button" class="btn ghost" data-act="edcancel">Cancel</button><button type="button" class="btn primary" data-act="edok">${icon('check')}Done</button></div>`;
  const html = () => (editing >= 0 && pages[editing] ? editHtml() : mainHtml());
  const sh = openSheet(html(), {
    cls: 'tall', label: 'Scan pages',
    input: e => { if (e.target.id === 'sc-title') title = e.target.value; },
    change: (e) => { const el = e.target; if (el.dataset.file && el.files && el.files.length) { add(Array.from(el.files)); el.value = ''; } },
    onClose: () => { for (const p of pages) if (p.thumb) URL.revokeObjectURL(p.thumb); },
    act: {
      drop: (a, e, s) => { const k = +a.dataset.k, p = pages[k]; if (!p || p.status === 'run') return; pages.splice(k, 1); if (p.thumb) URL.revokeObjectURL(p.thumb); refresh(); },
      edit: (a, e, s) => { editing = +a.dataset.k; s.set(html()); const t = $('#pg-text', s.el); if (t) t.focus({ preventScroll: true }); },
      edcancel: (a, e, s) => { editing = -1; s.set(html()); },
      edok: (a, e, s) => { const p = pages[editing]; if (p) { p.text = $('#pg-text', s.el).value; p.words = wordsIn(p.text); } editing = -1; s.set(html()); },
      live: () => openLiveText(),
      save: async (a, e, s) => {
        const ok = pages.filter(p => p.status === 'done' && p.words);
        if (!ok.length || running) return;
        const paras = [], heads = [];
        for (const [k, p] of ok.entries()) {
          const d = ocrToDoc(p.text);
          if (!d.paras.length) continue;
          if (ok.length > 1) heads.push({ p: paras.length, t: `Page ${k + 1}`, h: false });
          paras.push(...d.paras);
        }
        try {
          const t = title.trim() || guessTitle(paras, `Scanned pages, ${fmtDate(Date.now())}`).title;
          const it = await addText({ title: t, src: 'scan', doc: { paras, heads, hp: [] } });
          s.close();
          go(`#/listen/${it.id}`);
        } catch (err) { toast(esc(err.message)); }
      },
    },
  });
  // Only the page list and its buttons are redrawn as pages are read, so typing a title isn't interrupted.
  const refresh = () => {
    if (sh.closed || editing >= 0) return;
    const l = $('#scan-list', sh.el); if (l) l.innerHTML = listHtml();
    const w = $('#scan-warm', sh.el); if (w) w.innerHTML = warmHtml();
    const b = $('#scan-save', sh.el); if (b) b.disabled = !(doneCount() && !running);
  };
  const add = async files => {
    for (const f of files) { const p = { file: f, status: 'wait', pct: 0, text: '', words: 0, thumb: '' }; pages.push(p); thumbOf(f).then(u => { if (sh.closed) { if (u) URL.revokeObjectURL(u); return; } p.thumb = u; refresh(); }); }
    refresh();
    if (running) return;
    running = true;
    try {
      // Whatever's still waiting, in order (pages can be removed or added while others are being read).
      for (let p; !sh.closed && (p = pages.find(x => x.status === 'wait'));) {
        p.status = 'run';
        if (!OCR.ready) warm = 'Getting the scanner ready…';
        refresh();
        try {
          let last = 0;
          const r = await ocrFile(p.file, pct => { p.pct = pct; if (pct - last > 0.08 || pct >= 1) { last = pct; refresh(); } });
          p.text = r.text.trim();
          p.conf = r.conf;
          p.words = wordsIn(p.text);
          p.status = 'done';
        } catch (err) { p.status = 'fail'; p.err = err.message; }
        warm = '';
        p.file = null;
        refresh();
      }
    } finally { running = false; refresh(); }
  };
  if (opts.files && opts.files.length) add(opts.files);
  return sh;
}

/* ---------- scanned PDFs: each page is drawn, then read by the scanner ---------- */
async function ocrPdf(file) {
  let cancelled = false;
  const sh = openSheet(`${sheetHead('Reading the scanned pages')}<p class="lead">${esc(file.name)}</p><div class="loadbar"><i id="ocr-bar"></i></div><p class="muted" id="ocr-msg">Getting the scanner ready…</p>
    <button type="button" class="btn ghost wide" data-act="stop">Stop</button>`, { label: 'Reading scanned pages', act: { stop: (a, e, s) => { cancelled = true; s.close(); } } });
  const msg = t => { const m = $('#ocr-msg', sh.el); if (m) m.textContent = t; };
  const bar = f => { const b = $('#ocr-bar', sh.el); if (b) b.style.transform = `scaleX(${f.toFixed(3)})`; };
  let opened = null;
  try {
    await ocrWorker();
    opened = await openPdf(file);
    const { pdf } = opened;
    const N = pdf.numPages;
    const paras = [], heads = [], pagesMap = [];
    for (let n = 1; n <= N; n++) {
      if (cancelled) return;
      msg(`Page ${n} of ${N}…`);
      const page = await pdf.getPage(n);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = clamp(1800 / Math.max(vp1.width, vp1.height), 1, 4);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      page.cleanup();
      const r = await ocrCanvas(prepCanvas(c, c.width, c.height), pct => bar((n - 1 + pct) / N));
      const d = ocrToDoc(r.text);
      pagesMap.push([paras.length, 0, String(n)]);
      if (d.paras.length) { heads.push({ p: paras.length, t: `Page ${n}`, h: false }); paras.push(...d.paras); }
      bar(n / N);
    }
    if (cancelled) return;
    if (!paras.length) throw new Error('The scanner couldn’t find any words on these pages.');
    const fixed = pagesMap.map(([p, o, l]) => [Math.min(p, paras.length - 1), o, l]);
    const it = await addText({ title: file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' '), src: 'pdf', doc: { paras, heads, hp: [], pages: fixed } });
    if (!sh.closed) sh.close();
    toast(`${icon('check', 'sm')}Added: ${fmtK(it.words)} words`);
    go(`#/listen/${it.id}`);
  } catch (e) {
    if (!sh.closed && !cancelled) sh.set(`${sheetHead('Couldn’t read that PDF')}<p class="lead">${esc(e.message || 'Something went wrong.')}</p><button type="button" class="btn primary wide" data-close>OK</button>`);
  } finally { if (opened) Promise.resolve().then(() => opened.task.destroy()).catch(() => {}); }
}

/* ---------- the iPhone's own Live Text: it reads the page with the camera and types it into the box ---------- */
function openLiveText() {
  openSheet(`${sheetHead('Scan with Live Text', 'Your iPhone’s own text scanner, built into the keyboard.')}
    <ol class="steps compact"><li>Tap in the box below. When the menu appears, tap <b>Scan Text</b> ${icon('scan', 'sm')} (on the keyboard it’s the same icon).</li>
      <li>Point your camera at the page. When the text is highlighted, tap <b>Insert</b>.</li>
      <li>Turn the page and scan again. Each page is added at the end.</li></ol>
    <label class="label" for="lt-title">Title <span class="muted">Optional</span></label><input id="lt-title" type="text" maxlength="200" placeholder="e.g. Chapter 4">
    <label class="label" for="lt-text">Scanned text</label><textarea id="lt-text" rows="9" placeholder="Tap here, then Scan Text"></textarea>
    <p class="hint" id="lt-count">0 words</p>
    <div class="btn-row"><button type="button" class="btn outline" data-act="newpage">${icon('plus')}Next page</button><button type="button" class="btn primary" data-act="save">${icon('play')}Listen</button></div>`, {
    cls: 'tall', label: 'Scan with Live Text',
    input: (e, sh) => { if (e.target.id === 'lt-text') { const n = (e.target.value.match(/\S+/g) || []).length; $('#lt-count', sh.el).textContent = plural(n, 'word'); } },
    act: {
      newpage: (a, e, sh) => { const t = $('#lt-text', sh.el); if (t.value && !/\n\n$/.test(t.value)) t.value += '\n\n'; t.focus(); t.setSelectionRange(t.value.length, t.value.length); },
      save: async (a, e, sh) => {
        const text = $('#lt-text', sh.el).value;
        if (!text.trim()) { toast('Scan a page first.'); return; }
        try { const it = await saveTyped(text, $('#lt-title', sh.el).value || `Scanned pages, ${fmtDate(Date.now())}`, 'scan'); sh.close(); go(`#/listen/${it.id}`); } catch (err) { toast(esc(err.message)); }
      },
    },
  });
}
