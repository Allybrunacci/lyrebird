/* Lyrebird — importing PDFs, books, Word and other documents, web pages and text files.
   Everything is read on the phone; nothing is uploaded. */
'use strict';

/* ---------- PDF (Mozilla's pdf.js, loaded the first time you import a PDF) ---------- */
let PDFJS = null;
async function pdfLib() {
  if (PDFJS) return PDFJS;
  const m = await import('./vendor/pdf.min.mjs');
  m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href;
  PDFJS = m;
  return m;
}
const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
// pdf.js gives pieces of text with positions. Rebuild the lines of each page.
function pdfLines(items, pageH, pageNo) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const size = Math.abs(tr[3]) || Math.hypot(tr[2], tr[3]) || it.height || 10;
    const x = tr[4], y = tr[5];
    if (!cur || Math.abs(y - cur.y) > size * 0.5) {
      if (cur && cur.text.trim()) lines.push(cur);
      cur = { text: '', x, y, size, right: x, rt: x, page: pageNo, h: pageH, tail: false };
    }
    if (it.str) {
      const gap = x - cur.right;
      if (cur.text && !/\s$/.test(cur.text) && !/^\s/.test(it.str) && gap > size * 0.18) cur.text += ' ';
      if (it.str.trim()) {
        cur.tail = !!cur.text.trim() && x - cur.rt > size * 1.5 && /^\s*(\d{1,4}|[ivxlc]{1,7})\s*$/.test(it.str);
        cur.rt = x + (it.width || 0);
      }
      cur.text += it.str;
      cur.right = x + (it.width || 0);
      cur.size = Math.max(cur.size, size);
    }
    if (it.hasEOL) { if (cur.text.trim()) lines.push(cur); cur = null; }
  }
  if (cur && cur.text.trim()) lines.push(cur);
  return lines.map(l => Object.assign(l, { text: squash(l.text) }));
}
// Drops running headers, footers and page numbers, then joins lines into paragraphs (fixing words split across lines).
function pdfParas(pages) {
  const np = pages.length;
  const key = l => l.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const tips = new Set();
  for (const ls of pages) { const s = ls.slice().sort((a, b) => b.y - a.y); for (const l of s.slice(0, 2).concat(s.slice(-2))) tips.add(l); }
  const edge = l => tips.has(l) && (l.y > l.h * 0.9 || l.y < l.h * 0.1);
  const counts = new Map();
  for (const ls of pages) for (const k of new Set(ls.filter(edge).map(key))) counts.set(k, (counts.get(k) || 0) + 1);
  const repeat = k => np >= 2 && (counts.get(k) || 0) >= Math.max(2, Math.ceil(np * 0.4));
  const pageNum = t => /^(page\s*)?[-–(]?\s*\d{1,4}\s*[-–)]?(\s*(of|\/)\s*\d{1,4})?$/i.test(t) || /^[ivxlc]{1,7}$/i.test(t);
  const flat = pages.flat();
  const size0 = median(flat.map(l => l.size));
  const w0 = flat.filter(l => Math.abs(l.size - size0) < 1).map(l => l.right - l.x).sort((x, y) => x - y);
  const full0 = w0.length ? w0[Math.floor(w0.length * 0.8)] : 400;
  const furniture = l => edge(l) && (pageNum(l.text) || (repeat(key(l)) && (l.right - l.x < full0 * 0.75 || Math.abs(l.size - size0) > size0 * 0.12)));
  const pageLab = new Array(np + 2).fill('');
  const all = [];
  for (const ls of pages) {
    for (const l of ls) {
      if (!furniture(l)) { all.push(l); continue; }
      if (pageNum(l.text) && !pageLab[l.page]) { const m = /\d{1,4}/.exec(l.text) || /^[ivxlc]{1,7}$/i.exec(l.text); if (m) pageLab[l.page] = m[0].toLowerCase(); }
    }
  }
  if (!all.length) return { paras: [], heads: [], hp: [], pagePara: [], paraAt: [], pages: [] };
  for (const l of all) {
    const lead = CH_LEAD1.test(l.text) && /(\d{1,4}|[ivxlc]{1,7})$/.test(l.text);
    l.toc = lead || l.tail;
    if (lead) l.text = squash(l.text.replace(CH_LEAD, ' '));
  }
  const body = median(all.map(l => l.size));
  const gaps = [];
  for (let k = 1; k < all.length; k++) { const a = all[k - 1], b = all[k]; if (a.page === b.page && Math.abs(a.size - b.size) < 1) { const g = a.y - b.y; if (g > 0 && g < a.size * 4) gaps.push(g); } }
  const lineGap = median(gaps) || body * 1.2;
  const widths = all.filter(l => Math.abs(l.size - body) < 1).map(l => l.right - l.x);
  const fullW = widths.length ? widths.sort((x, y) => x - y)[Math.floor(widths.length * 0.8)] : 400;
  const left = median(all.filter(l => Math.abs(l.size - body) < 1).map(l => l.x));
  const paras = [], heads = [], hp = [], pagePara = new Array(np + 2).fill(-1), paraAt = [];
  const pageAt = new Array(np + 2);
  let buf = '', bufHead = false, bufPage = 1, bufY = 0, bufSize = 0;
  const flush = () => {
    const t = squash(buf);
    if (t && LETTER.test(t)) {
      if (bufHead) { hp.push(paras.length); heads.push({ p: paras.length, t: t.slice(0, 200), h: true, size: bufSize }); }
      if (pagePara[bufPage] < 0) pagePara[bufPage] = paras.length;
      paraAt.push({ page: bufPage, y: bufY });
      paras.push(t);
    }
    buf = '';
    bufHead = false;
  };
  for (let k = 0; k < all.length; k++) {
    const l = all[k], prev = all[k - 1];
    const head = l.size >= body * 1.25 && l.text.length < 90;
    let brk = !prev;
    if (prev) {
      const prevHead = prev.size >= body * 1.25 && prev.text.length < 90;
      const ended = /[.!?:"”’)]$/.test(prev.text);
      if (head !== prevHead) brk = true;
      else if (prev.toc) brk = true;
      else if (prev.page === l.page) {
        const gap = prev.y - l.y;
        if (gap > lineGap * 1.55 || gap < 0) brk = true;
        else if (ended && prev.right - prev.x < fullW * 0.72) brk = true;
        else if (ended && l.x > left + body * 1.2) brk = true;
      } else if (ended && (prev.right - prev.x < fullW * 0.85 || l.x > left + body * 1.2)) brk = true;
      else if (ended && prev.page !== l.page && l.right - l.x < fullW * 0.6 && !/[.!?,;:]$/.test(l.text) && /^[\p{Lu}\d]/u.test(l.text)) brk = true;
    }
    if (brk) {
      flush();
      if (pageAt[l.page] === undefined) pageAt[l.page] = [paras.length, 0];
      bufHead = head; bufPage = l.page; bufY = l.y + l.size; bufSize = l.size; buf = l.text;
      continue;
    }
    const glue = /[A-Za-z]-$/.test(buf) && /^[a-z]/.test(l.text);
    if (l.page !== prev.page && pageAt[l.page] === undefined) pageAt[l.page] = [paras.length, glue ? buf.length - 1 : buf.length + 1];
    buf = glue ? buf.slice(0, -1) + l.text : `${buf} ${l.text}`;
  }
  flush();
  // Heading levels from their sizes: the biggest size used more than once is level 1.
  const cnt = new Map();
  for (const h of heads) { const r = Math.round(h.size * 2) / 2; cnt.set(r, (cnt.get(r) || 0) + 1); }
  const multi = Array.from(cnt.keys()).filter(s => cnt.get(s) >= 2).sort((a, b) => b - a);
  for (const h of heads) { const r = Math.round(h.size * 2) / 2; const k = multi.findIndex(s => r >= s - 0.01); h.lv = Math.min(3, k < 0 ? multi.length + 1 : k + 1); delete h.size; }
  const pageStarts = [];
  let next = [Math.max(0, paras.length - 1), 0];
  for (let n = np; n >= 1; n--) { const s = pageAt[n]; if (s && s[0] < paras.length) next = s; pageStarts[n - 1] = [next[0], next[1], pageLab[n]]; }
  return { paras, heads, hp, pagePara, paraAt, pages: pageStarts };
}
async function openPdf(file) {
  const lib = await pdfLib();
  const data = new Uint8Array(await file.arrayBuffer());
  let task;
  try { task = lib.getDocument({ data, isEvalSupported: false, disableFontFace: true, useWorkerFetch: false }); return { pdf: await task.promise, task }; } catch (e) {
    if (task) Promise.resolve().then(() => task.destroy()).catch(() => {});
    if (e && /password/i.test(e.name + e.message)) throw new Error('This PDF is password protected.');
    throw new Error('This file doesn’t look like a PDF Lyrebird can read.');
  }
}
async function importPdf(file, onProgress) {
  const { pdf, task } = await openPdf(file);
  try { return await readPdf(pdf, file, onProgress); } finally { Promise.resolve().then(() => task.destroy()).catch(() => {}); }
}
async function readPdf(pdf, file, onProgress) {
  let title = '', author = '', lang = '';
  try { const md = await pdf.getMetadata(); title = (md.info && md.info.Title) || ''; author = (md.info && md.info.Author) || ''; lang = (md.info && md.info.Language) || ''; } catch (e) { /* no metadata */ }
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const tc = await page.getTextContent();
    const vp = page.getViewport({ scale: 1 });
    pages.push(pdfLines(tc.items, vp.height, n));
    page.cleanup();
    if (onProgress) onProgress(n / pdf.numPages);
  }
  const out = pdfParas(pages);
  if (out.paras.join(' ').split(/\s+/).length < 5 * Math.max(1, Math.min(3, pdf.numPages))) {
    const err = new Error('This PDF is pictures of pages, with no text in it.');
    err.scanned = true;
    err.pageCount = pdf.numPages;
    throw err;
  }
  // Chapters from the PDF's own bookmarks when it has them, with their sections (up to three levels).
  try {
    let outline = await pdf.getOutline();
    if (outline && outline.length === 1 && outline[0].items && outline[0].items.length > 1) outline = outline[0].items;
    const flat = [];
    const walk = (list, lv) => { for (const o of list) { if (flat.length >= 600) return; flat.push({ o, lv }); if (lv < 3 && o.items && o.items.length) walk(o.items, lv + 1); } };
    if (outline && outline.length) walk(outline, 1);
    if (flat.length > 1) {
      const norm = s => squash(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');
      const found = [];
      for (const { o, lv } of flat) {
        let dest = o.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (!Array.isArray(dest) || !dest[0]) continue;
        const pageNo = (await pdf.getPageIndex(dest[0])) + 1;
        const top = dest[1] && dest[1].name === 'XYZ' && typeof dest[3] === 'number' ? dest[3] : null;
        let first = -1;
        for (let q = pageNo; q <= pdf.numPages + 1 && first < 0; q++) first = out.pagePara[q];
        if (first < 0) continue;
        const t = norm(o.title || '');
        let p = -1;
        for (let q = first; q < out.paras.length && out.paraAt[q].page <= pageNo + 1 && p < 0; q++) if (t && out.paras[q].length < 300 && norm(out.paras[q]).startsWith(t)) p = q;
        for (let q = first; q < out.paras.length && p < 0; q++) { const at = out.paraAt[q]; if (at.page > pageNo || top === null || at.y <= top + 4) p = q; }
        if (p >= 0) found.push({ p, t: squash(o.title || '').slice(0, 200) || `Page ${pageNo}`, h: false, lv });
      }
      found.sort((a, b) => a.p - b.p);
      const heads = found.filter((h, k) => !k || h.p > found[k - 1].p);
      if (heads.length > 1) out.heads = heads;
    }
  } catch (e) { /* no outline */ }
  let labels = null;
  try { labels = await pdf.getPageLabels(); } catch (e) { labels = null; }
  if (labels && labels.every((l, k) => l === String(k + 1))) labels = null;
  const pageMap = out.pages.map((p, k) => [p[0], p[1], squash(String((labels && labels[k]) || p[2] || '')).slice(0, 12)]);
  const fallback = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
  return { title: squash(title) || fallback, author: squash(author), doc: { paras: out.paras, heads: out.heads, hp: out.hp, pages: pageMap, lang: cleanLang(lang) }, src: 'pdf' };
}

/* ---------- zip files (EPUB, Word, OpenDocument), unzipped with the browser's own decompressor ---------- */
async function inflateRaw(u8) {
  const ds = new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer());
}
function unzip(buf, kind = 'file') {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65600); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error(`This ${kind} looks damaged (it isn’t a zip file).`);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  const dec = new TextDecoder();
  for (let k = 0; k < count && p + 46 <= buf.byteLength; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    files.set(dec.decode(new Uint8Array(buf, p + 46, nlen)), { method, csize, lho });
    p += 46 + nlen + elen + clen;
  }
  return {
    files,
    has: n => files.has(n),
    async bytes(name) {
      const f = files.get(name);
      if (!f) return null;
      const start = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true);
      const raw = new Uint8Array(buf, start, f.csize);
      if (f.method === 0) return raw;
      if (f.method === 8) return inflateRaw(raw);
      throw new Error(`This ${kind} uses a kind of compression Lyrebird can’t read.`);
    },
    async text(name) { const b = await this.bytes(name); return b ? dec.decode(b) : null; },
  };
}
const xml = s => new DOMParser().parseFromString(s, 'application/xml');
function xhtml(s) {
  let d = new DOMParser().parseFromString(s, 'application/xhtml+xml');
  if (d.getElementsByTagName('parsererror').length || !d.body) d = new DOMParser().parseFromString(s, 'text/html');
  return d;
}
const byTag = (d, ns, tag) => Array.from(d.getElementsByTagNameNS(ns, tag));
const anyTag = (d, tag) => Array.from(d.getElementsByTagNameNS('*', tag));
function resolvePath(base, href) {
  try { return decodeURIComponent(new URL(href, `https://x/${base}`).pathname.slice(1)); } catch (e) { return href; }
}

/* ---------- EPUB books ---------- */
async function importEpub(file, onProgress) {
  const z = unzip(await file.arrayBuffer(), 'book');
  const enc = await z.text('META-INF/encryption.xml');
  const drm = 'This book is copy protected (DRM), so it can only be opened in the app you bought it in.';
  if (z.has('META-INF/sinf.xml') || z.has('META-INF/rights.xml')) throw new Error(drm);
  if (enc) {
    const ed = xml(enc);
    const fontsOnly = anyTag(ed, 'EncryptionMethod').every(m => /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(m.getAttribute('Algorithm') || ''));
    if (!fontsOnly && anyTag(ed, 'CipherReference').some(c => /\.(x?html?|xml)$/i.test(c.getAttribute('URI') || ''))) throw new Error(drm);
  }
  const container = await z.text('META-INF/container.xml');
  if (!container) throw new Error('This file isn’t a valid EPUB.');
  const rootfile = anyTag(xml(container), 'rootfile')[0];
  const opfPath = rootfile && rootfile.getAttribute('full-path');
  const opfText = opfPath && (await z.text(opfPath));
  if (!opfText) throw new Error('This EPUB is missing its contents list.');
  const opf = xml(opfText);
  const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const DC = 'http://purl.org/dc/elements/1.1/';
  const title = squash((byTag(opf, DC, 'title')[0] || {}).textContent || '') || file.name.replace(/\.epub$/i, '');
  const author = squash((byTag(opf, DC, 'creator')[0] || {}).textContent || '');
  const lang = squash((byTag(opf, DC, 'language')[0] || {}).textContent || '');
  const manifest = new Map();
  for (const it of anyTag(opf, 'item')) manifest.set(it.getAttribute('id'), { href: resolvePath(dir, it.getAttribute('href') || ''), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });
  const spineEl = anyTag(opf, 'spine')[0];
  const spine = anyTag(opf, 'itemref').map(r => manifest.get(r.getAttribute('idref'))).filter(m => m && /x?html|xml/.test(m.type));
  const toc = [];
  const navItem = Array.from(manifest.values()).find(m => /\bnav\b/.test(m.props));
  if (navItem) {
    const nd = xhtml(await z.text(navItem.href) || '');
    const nav = Array.from(nd.getElementsByTagName('nav')).find(n => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('role') || '')) || nd.getElementsByTagName('nav')[0];
    if (nav) for (const a of nav.getElementsByTagName('a')) { const h = a.getAttribute('href'); if (h) toc.push({ file: resolvePath(navItem.href.slice(0, navItem.href.lastIndexOf('/') + 1), h.split('#')[0] || navItem.href), t: squash(a.textContent || '') }); }
  }
  if (!toc.length) {
    const ncxItem = manifest.get(spineEl && spineEl.getAttribute('toc')) || Array.from(manifest.values()).find(m => /ncx/.test(m.type));
    const ncxText = ncxItem && (await z.text(ncxItem.href));
    if (ncxText) {
      const nx = xml(ncxText);
      const base = ncxItem.href.slice(0, ncxItem.href.lastIndexOf('/') + 1);
      for (const np of anyTag(nx, 'navPoint')) {
        const label = anyTag(np, 'text')[0], content = anyTag(np, 'content')[0];
        if (label && content) toc.push({ file: resolvePath(base, (content.getAttribute('src') || '').split('#')[0]), t: squash(label.textContent || '') });
      }
    }
  }
  const tocByFile = new Map();
  for (const e of toc) if (e.t && !tocByFile.has(e.file)) tocByFile.set(e.file, e.t);
  const paras = [], heads = [], hp = [];
  for (let k = 0; k < spine.length; k++) {
    const s = spine[k];
    const src = await z.text(s.href);
    if (onProgress) onProgress((k + 1) / spine.length);
    if (!src) continue;
    const d = xhtml(src);
    const part = htmlToDoc(d.body || d.documentElement);
    if (!part.paras.length) continue;
    const start = paras.length;
    const t = tocByFile.get(s.href) || (part.heads[0] && part.heads[0].p === 0 ? part.heads[0].t : '');
    if (t && toc.length) heads.push({ p: start, t, h: false });
    for (const h of part.heads) hp.push(start + h.p);
    if (!toc.length) for (const h of part.heads) heads.push({ p: start + h.p, t: h.t, h: true, lv: h.lv });
    paras.push(...part.paras);
  }
  if (!paras.length) throw new Error('Couldn’t find any text in this book.');
  let cover = null;
  try {
    const coverId = (anyTag(opf, 'meta').find(m => m.getAttribute('name') === 'cover') || { getAttribute: () => '' }).getAttribute('content');
    const ci = Array.from(manifest.values()).find(m => /cover-image/.test(m.props)) || manifest.get(coverId);
    if (ci && /^image\//.test(ci.type)) { const b = await z.bytes(ci.href); if (b) cover = await shrinkImage(new Blob([b], { type: ci.type }), 420); }
  } catch (e) { cover = null; }
  return { title, author, doc: { paras, heads: heads.filter((h, i, a) => !i || h.p > a[i - 1].p), hp, lang: cleanLang(lang) }, cover, src: 'epub' };
}
async function shrinkImage(blob, maxH) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = url; });
    const k = Math.min(1, maxH / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(resolve => c.toBlob(b => resolve(b), 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- Word documents (.docx) ---------- */
const WNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wval = el => (el ? el.getAttributeNS(WNS, 'val') || el.getAttribute('w:val') || '' : '');
async function importDocx(file) {
  const z = unzip(await file.arrayBuffer(), 'Word document');
  const main = await z.text('word/document.xml');
  if (!main) throw new Error('This Word document looks damaged.');
  // Heading styles, by their names ("heading 1") or outline level, so headings in any language are found.
  const styles = new Map();
  let lang = '';
  const st = await z.text('word/styles.xml');
  if (st) {
    const sd = xml(st);
    for (const s of byTag(sd, WNS, 'style')) {
      const id = s.getAttributeNS(WNS, 'styleId') || s.getAttribute('w:styleId') || '';
      const name = wval(byTag(s, WNS, 'name')[0]).toLowerCase();
      const ol = byTag(s, WNS, 'outlineLvl')[0];
      let lv = 0;
      const m = /^heading\s*(\d)$/.exec(name);
      if (m) lv = +m[1]; else if (name === 'title') lv = 1; else if (ol) lv = +wval(ol) + 1;
      styles.set(id, lv);
    }
    const dl = byTag(sd, WNS, 'lang')[0];
    if (dl) lang = wval(dl);
  }
  const d = xml(main);
  const body = byTag(d, WNS, 'body')[0];
  if (!body) throw new Error('Couldn’t find any text in this Word document.');
  const paras = [], heads = [], hp = [];
  const textOf = n => {
    let t = '';
    for (const c of n.children) {
      const l = c.localName;
      if (l === 't') t += c.textContent;
      else if (l === 'tab' || l === 'ptab') t += ' ';
      else if (l === 'br' || l === 'cr') t += '\n';
      else if (l === 'noBreakHyphen') t += '-';
      else if (l === 'sym') t += '';
      else if (['r', 'hyperlink', 'ins', 'smartTag', 'fldSimple', 'sdt', 'sdtContent', 'customXml', 'moveTo'].includes(l)) t += textOf(c);
    }
    return t;
  };
  const para = (p, inTable) => {
    const ppr = byTag(p, WNS, 'pPr')[0];
    let lv = 0;
    if (ppr) {
      const ps = byTag(ppr, WNS, 'pStyle')[0];
      const sid = ps ? (ps.getAttributeNS(WNS, 'val') || ps.getAttribute('w:val')) : '';
      lv = styles.get(sid) || (/^heading(\d)$/i.exec(sid || '') || [])[1] || 0;
      const ol = byTag(ppr, WNS, 'outlineLvl')[0];
      if (!lv && ol) lv = +wval(ol) + 1;
    }
    for (const piece of textOf(p).split('\n')) {
      const s = squash(piece);
      if (!s || !LETTER.test(s)) continue;
      if (+lv && +lv <= 9 && !inTable && s.length < 200) { hp.push(paras.length); heads.push({ p: paras.length, t: s, h: true, lv: Math.min(3, +lv) }); }
      paras.push(s);
    }
  };
  const walk = node => {
    for (const el of node.children) {
      const l = el.localName;
      if (l === 'p') para(el, false);
      else if (l === 'tbl') { for (const p of byTag(el, WNS, 'p')) para(p, true); }
      else if (l === 'sdt' || l === 'sdtContent' || l === 'customXml') walk(el);
    }
  };
  walk(body);
  if (!paras.length) throw new Error('Couldn’t find any text in this Word document.');
  let title = '', author = '';
  const core = await z.text('docProps/core.xml');
  if (core) { const cd = xml(core); title = squash((anyTag(cd, 'title')[0] || {}).textContent || ''); author = squash((anyTag(cd, 'creator')[0] || {}).textContent || ''); }
  if (!title) title = heads.length && heads[0].p === 0 ? heads[0].t : file.name.replace(/\.docx$/i, '').replace(/[_]+/g, ' ');
  return { title, author, doc: { paras, heads, hp, lang: cleanLang(lang) }, src: 'docx' };
}

/* ---------- OpenDocument text (.odt, from Pages, LibreOffice or Google Docs) ---------- */
async function importOdt(file) {
  const z = unzip(await file.arrayBuffer(), 'document');
  const content = await z.text('content.xml');
  if (!content) throw new Error('This document looks damaged.');
  const T = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
  const d = xml(content);
  const paras = [], heads = [], hp = [];
  const textOf = n => {
    let t = '';
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { t += c.nodeValue; continue; }
      if (c.nodeType !== 1) continue;
      const l = c.localName;
      if (l === 's') t += ' '.repeat(+(c.getAttributeNS(T, 'c') || 1));
      else if (l === 'tab') t += ' ';
      else if (l === 'line-break') t += '\n';
      else if (l === 'note' || l === 'annotation' || l === 'tracked-changes') continue;
      else t += textOf(c);
    }
    return t;
  };
  const walk = node => {
    for (const el of Array.from(node.children)) {
      const l = el.localName;
      if (l === 'h' || l === 'p') {
        const lv = l === 'h' ? +(el.getAttributeNS(T, 'outline-level') || 1) : 0;
        for (const piece of textOf(el).split('\n')) {
          const s = squash(piece);
          if (!s || !LETTER.test(s)) continue;
          if (lv) { hp.push(paras.length); heads.push({ p: paras.length, t: s.slice(0, 200), h: true, lv: Math.min(3, lv) }); }
          paras.push(s);
        }
      } else if (l !== 'tracked-changes' && l !== 'sequence-decls') walk(el);
    }
  };
  const body = anyTag(d, 'text').find(e => e.namespaceURI === 'urn:oasis:names:tc:opendocument:xmlns:office:1.0') || d.documentElement;
  walk(body);
  if (!paras.length) throw new Error('Couldn’t find any text in this document.');
  let title = '', author = '', lang = '';
  const meta = await z.text('meta.xml');
  if (meta) { const md = xml(meta); title = squash((anyTag(md, 'title')[0] || {}).textContent || ''); author = squash((anyTag(md, 'initial-creator')[0] || anyTag(md, 'creator')[0] || {}).textContent || ''); lang = squash((anyTag(md, 'language')[0] || {}).textContent || ''); }
  return { title: title || file.name.replace(/\.odt$/i, ''), author, doc: { paras, heads, hp, lang: cleanLang(lang) }, src: 'odt' };
}

/* ---------- Rich text (.rtf) ---------- */
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'object', 'fldinst', 'filetbl', 'revtbl', 'mmathPr', 'pgdsctbl']);
const RTF_CHARS = { par: '\n', line: '\n', sect: '\n', page: '\n', tab: ' ', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ' };
function rtfToText(s) {
  const cp = new TextDecoder('windows-1252');
  let out = '', i = 0, depth = 0, skipAt = -1, uc = 1, pendingSkip = 0;
  const stack = [];
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { stack.push(uc); depth++; i++; if (s.startsWith('\\*', i) && skipAt < 0) skipAt = depth; continue; }
    if (c === '}') { if (skipAt === depth) skipAt = -1; depth--; uc = stack.length ? stack.pop() : 1; i++; continue; }
    if (c === '\\') {
      const n = s[i + 1];
      if (n === '\\' || n === '{' || n === '}') { if (skipAt < 0) out += n; i += 2; continue; }
      if (n === '\'') { const hex = s.substr(i + 2, 2); if (pendingSkip > 0) pendingSkip--; else if (skipAt < 0) out += cp.decode(new Uint8Array([parseInt(hex, 16) || 32])); i += 4; continue; }
      if (n === '~') { if (skipAt < 0) out += ' '; i += 2; continue; }
      if (n === '-' || n === '*') { i += 2; continue; }
      if (n === '_') { if (skipAt < 0) out += '-'; i += 2; continue; }
      if (n === '\n' || n === '\r') { if (skipAt < 0) out += '\n'; i += 2; continue; }
      const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(s.slice(i + 1, i + 46));
      if (!m) { i += 2; continue; }
      i += 1 + m[0].length;
      const word = m[1], arg = m[2] !== undefined ? +m[2] : null;
      if (RTF_SKIP.has(word)) { if (skipAt < 0) skipAt = depth; continue; }
      if (skipAt >= 0) continue;
      if (word === 'uc' && arg !== null) { uc = arg; continue; }
      if (word === 'u' && arg !== null) { out += String.fromCharCode(arg < 0 ? arg + 65536 : arg); pendingSkip = uc; continue; }
      if (own(RTF_CHARS, word)) out += RTF_CHARS[word];
      continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (skipAt < 0) { if (pendingSkip > 0) pendingSkip--; else out += c; }
    i++;
  }
  return out;
}

/* ---------- web pages and text files ---------- */
// Finds the main text of a web page: the element holding the most paragraph text.
function articleRoot(d) {
  for (const sel of ['article', 'main', '[role="main"]', '#content', '.post', '.entry-content', '.article-body']) {
    const el = d.querySelector(sel);
    if (el && (el.textContent || '').trim().split(/\s+/).length > 150) return el;
  }
  let best = d.body, score = 0;
  for (const el of d.querySelectorAll('div, section')) {
    const ps = Array.from(el.children).filter(c => c.tagName === 'P');
    const s = ps.reduce((t, p) => t + (p.textContent || '').length, 0);
    if (s > score) { score = s; best = el; }
  }
  return best || d.body;
}
function htmlPageToDoc(html, fallbackTitle) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style, nav, header, footer, aside, form, noscript, iframe, .ad, .ads, .advert, .share, .social, .comments, .related, [role="navigation"], [role="banner"], [role="contentinfo"]').forEach(el => el.remove());
  const h1 = d.querySelector('h1');
  const ogTitle = d.querySelector('meta[property="og:title"]');
  const title = squash((h1 && h1.textContent) || (ogTitle && ogTitle.content) || d.title || '') || fallbackTitle;
  const out = htmlToDoc(articleRoot(d));
  // The page's own big heading is the title, not something to read twice.
  if (out.paras.length > 1 && squash(out.paras[0]).toLowerCase() === title.toLowerCase()) { out.paras.shift(); out.heads = out.heads.map(h => ({ ...h, p: h.p - 1 })).filter(h => h.p >= 0); out.hp = out.hp.map(p => p - 1).filter(p => p >= 0); }
  const author = squash((d.querySelector('meta[name="author"]') || { content: '' }).content || '');
  return { title, author, doc: { paras: out.paras, heads: out.heads.filter(h => h.lv <= 3), hp: out.hp, lang: cleanLang((d.documentElement.getAttribute('lang') || '').split(/[-_]/)[0]) } };
}
const EXT_KIND = { pdf: 'pdf', epub: 'epub', docx: 'docx', odt: 'odt', rtf: 'rtf', txt: 'txt', text: 'txt', md: 'md', markdown: 'md', html: 'html', htm: 'html', xhtml: 'html' };
async function importFile(file, onProgress) {
  const name = file.name || 'file';
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const magic = String.fromCharCode(...head);
  if (ext === 'pdf' || file.type === 'application/pdf' || magic.startsWith('%PDF')) return importPdf(file, onProgress);
  if (ext === 'docx' || /wordprocessingml/.test(file.type)) return importDocx(file);
  if (ext === 'odt' || /opendocument\.text/.test(file.type)) return importOdt(file);
  if (ext === 'epub' || file.type === 'application/epub+zip' || (magic.startsWith('PK') && !ext)) return importEpub(file, onProgress);
  if (['doc', 'pages', 'mobi', 'azw', 'azw3', 'kfx', 'key', 'numbers', 'xlsx', 'pptx'].includes(ext)) throw new Error(`Lyrebird can’t read .${ext} files. Save or export it as a PDF, Word (.docx) or text file first.`);
  if (/^image\//.test(file.type) || ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif'].includes(ext)) { const e = new Error('That’s a picture.'); e.image = true; throw e; }
  const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ');
  if (ext === 'rtf' || magic.startsWith('{\\rtf')) {
    const doc = textToDoc(rtfToText(await file.text()), { join: false });
    if (!doc.paras.length) throw new Error('Couldn’t find any text in this file.');
    return { title: base, author: '', doc, src: 'rtf' };
  }
  const text = await file.text();
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml' || file.type === 'text/html' || /^\s*<(!doctype|html)/i.test(text)) return Object.assign(htmlPageToDoc(text, base), { src: 'html' });
  if (text.indexOf('\u0000') >= 0) throw new Error('This file isn’t text Lyrebird can read. Try a PDF, EPUB, Word or text file.');
  const doc = textToDoc(text, { md: ext === 'md' || ext === 'markdown' });
  if (!doc.paras.length) throw new Error('Couldn’t find any text in this file.');
  let title = base;
  if (doc.heads.length && doc.heads[0].p === 0) title = doc.heads[0].t;
  return { title, author: '', doc, src: ext === 'md' || ext === 'markdown' ? 'md' : 'txt' };
}

/* ---------- Wikipedia (any language) and other links ---------- */
async function getJson(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'Api-User-Agent': 'Lyrebird listening app (personal use)' } });
    if (!r.ok) throw new Error(r.status === 404 ? 'not found' : `HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
const END_SECTIONS = /^(see also|references|notes|further reading|external links|bibliography|sources|citations|footnotes|explanatory notes|works cited|notes and references|general and cited sources|cited sources|general sources|gallery|literature|selected works|discography|filmography)$/i;
// A Wikipedia article as plain listening text: no tables, boxes, references or pronunciation guides.
function wikiToDoc(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  const root = d.querySelector('.mw-parser-output') || d.body;
  for (const h of root.querySelectorAll('h2')) {
    if (!END_SECTIONS.test(squash(h.textContent || ''))) continue;
    let el = h.closest('.mw-heading') || h;
    while (el.parentElement && el.parentElement !== root) el = el.parentElement;
    while (el) { const nx = el.nextElementSibling; el.remove(); el = nx; }
    break;
  }
  root.querySelectorAll('.mwe-math-element').forEach(el => { const m = el.querySelector('math'); const t = squash((m && m.textContent) || ''); el.replaceWith(d.createTextNode(t && t.length <= 40 ? t : 'a formula')); });
  root.querySelectorAll('.infobox, .navbox, .vertical-navbox, .sidebar, .reflist, .references, sup, .mw-editsection, figure, .thumb, .hatnote, .metadata, .ambox, .noprint, style, link, .mw-empty-elt, .gallery, .toc, table, .shortdescription, .mw-references-wrap, .refbegin, .portalbox, .sistersitebox, .side-box, .catlinks, .IPA, .rt-commentedText, [title^="Representation in the International Phonetic"], .mw-kartographer-maplink, .geo-default, .dablink, .rellink, .quotebox, .mod-gallery, .reference, .mw-cite-backlink').forEach(el => el.remove());
  const out = htmlToDoc(root);
  const tidyP = p => p.replace(/\[(\d+|[a-z]|citation needed|note \d+|clarification needed)\]/gi, '').replace(/\(\s*(listen|help·info|[;,:/·\s]*)\s*\)/gi, '').replace(/\(\s*[;,]\s*/g, '(').replace(/\s+([,.;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  const keep = [], map = new Map();
  out.paras.forEach((p, k) => { const t = tidyP(p); if (t && LETTER.test(t)) { map.set(k, keep.length); keep.push(t); } });
  const heads = out.heads.filter(h => h.lv <= 3 && map.has(h.p)).map(h => ({ p: map.get(h.p), t: tidyP(h.t), h: true, lv: Math.max(1, h.lv - 1) }));
  if (keep.length && (!heads.length || heads[0].p > 0)) heads.unshift({ p: 0, t: 'Introduction', h: false });
  const hp = out.hp.filter(p => map.has(p)).map(p => map.get(p));
  return { paras: keep, heads, hp };
}
function wikiFromUrl(u) {
  try {
    const url = new URL(u);
    const m = /^([a-z-]{2,12})\.(?:m\.)?wikipedia\.org$/i.exec(url.hostname);
    if (!m) return null;
    let title = '';
    if (url.pathname.startsWith('/wiki/')) title = decodeURIComponent(url.pathname.slice(6));
    else if (url.searchParams.get('title')) title = url.searchParams.get('title');
    if (!title) return null;
    return { lang: m[1].toLowerCase(), title: title.replace(/_/g, ' ') };
  } catch (e) { return null; }
}
async function wikiArticle(title, lang = 'en') {
  const host = `https://${lang}.wikipedia.org`;
  const j = await getJson(`${host}/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=text&formatversion=2&format=json&origin=*&redirects=1&disableeditsection=1&disabletoc=1`, 25000);
  if (j.error) throw new Error(j.error.code === 'missingtitle' ? 'That article doesn’t exist.' : j.error.info || 'Wikipedia didn’t answer.');
  const real = j.parse.title || title;
  const doc = wikiToDoc(j.parse.text || '');
  doc.lang = lang;
  return { title: real, author: 'Wikipedia', url: `${host}/wiki/${encodeURIComponent(real.replace(/ /g, '_'))}`, doc, src: 'wiki', lic: 'CC BY-SA 4.0' };
}
async function wikiSearch(q, lang = 'en') {
  const j = await getJson(`https://${lang}.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=10`);
  return (j.pages || []).map(p => ({ t: p.title, d: str(p.description, 200) }));
}
// Any other link: most websites don't let apps download their pages, so this often can't work. Then the
// Safari shortcut (or copy and paste) is the way.
async function importLink(u) {
  const w = wikiFromUrl(u);
  if (w) return wikiArticle(w.title, w.lang);
  let r;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try { r = await fetch(u, { signal: ctl.signal, mode: 'cors', credentials: 'omit' }); } catch (e) { const err = new Error('blocked'); err.blocked = true; throw err; } finally { clearTimeout(t); }
  if (!r.ok) throw new Error(`That page didn’t open (the website said ${r.status}).`);
  const type = r.headers.get('content-type') || '';
  if (/pdf/.test(type)) { const blob = await r.blob(); return importPdf(new File([blob], (u.split('/').pop() || 'page') + (/\.pdf$/i.test(u) ? '' : '.pdf'), { type: 'application/pdf' })); }
  const text = await r.text();
  const out = /html/.test(type) || /^\s*</.test(text) ? htmlPageToDoc(text, new URL(u).hostname) : Object.assign({ title: new URL(u).hostname, author: '' }, { doc: textToDoc(text) });
  if (!out.doc.paras.length) throw new Error('Couldn’t find an article on that page.');
  return Object.assign(out, { src: 'web', url: u });
}
