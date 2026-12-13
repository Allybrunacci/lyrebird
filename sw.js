/* Lyrebird — offline support. The app itself is network first, so updates show straight away, with the cache as the
   fallback. Big files that never change (pdf.js, the scanner, fonts, classics) are kept in their own cache and served
   from it. Only touches its own caches and folder, so other apps on the same site are unaffected. */
const CACHE = 'lyrebird-v1';
const ASSETS = 'lyrebird-assets-v1';
const SHELL = [
  './', './index.html', './app.css', './core.js', './art.js', './text.js', './voice.js', './importers.js', './ocr.js', './player.js', './tools.js',
  './library.js', './books.js', './notes.js', './stats.js', './settings.js', './manifest.webmanifest', './books/index.json',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
const ASSET_PRE = ['./vendor/pdf.min.mjs', './vendor/pdf.worker.min.mjs', './fonts/atkinson-400.woff2', './fonts/atkinson-700.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(c => c.addAll(SHELL)),
    caches.open(ASSETS).then(c => c.addAll(ASSET_PRE)),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('lyrebird-') && k !== CACHE && k !== ASSETS).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function network(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req, { cache: 'no-cache' }).then(res => { clearTimeout(timer); resolve(res); }, err => { clearTimeout(timer); reject(err); });
  });
}
const isAsset = p => /\/(vendor|fonts)\//.test(p) || (/\/books\//.test(p) && !/\/books\/index\.json$/.test(p));

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (isAsset(url.pathname)) {
    e.respondWith(caches.open(ASSETS).then(c => c.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  e.respondWith(
    network(req, 4000)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : null))
        .then(hit => hit || fetch(req))),
  );
});
