/* Offline start (2026-12-16): lets the app OPEN with no signal.
 *
 * Before this, the app's data already worked offline (Firestore keeps its own
 * copy on the phone), but opening the app at a client's house with no signal
 * showed Safari's "not connected" page, because the page itself had to come
 * from the internet. This file keeps a copy of the page and its scripts.
 *
 * Rules, kept small on purpose:
 * - The page itself (index.html): internet FIRST, so every new version still
 *   arrives the normal way (and the "New version ready" bar keeps working).
 *   Only when the internet fails, or is too slow (weak signal), the last
 *   copy is used.
 * - /static/... files (all of them, from asset-manifest.json) have their version in their name and never change, so
 *   a saved copy is always right. Copies the current page no longer uses are
 *   removed each time a new page is saved.
 * - Logo, icons, manifest: saved copy at once, refreshed in the background.
 * - Everything else (Firestore, sign-in, other sites, "is there a new
 *   version?" checks) is never touched.
 */
const CACHE = 'zebra-app-v1';
const PAGE = '/index.html';
// On weak signal, wait this long for the page before using the saved copy.
const PAGE_TIMEOUT_MS = 4000;
const ASSET_RE = /(?:src|href)="(\/static\/[^"]+)"/g;

const assetsIn = (html) => {
  const out = new Set();
  let m;
  while ((m = ASSET_RE.exec(html))) out.add(m[1]);
  ASSET_RE.lastIndex = 0;
  return out;
};

// Saves the page + every /static file it names, then drops old /static copies.
async function savePage(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const assets = assetsIn(html);
  // Plus the parts loaded later (invoice PDF/Word maker, logo), listed in the
  // build's asset-manifest.json, so Create Invoice also works with no signal.
  try {
    const res = await fetch('/asset-manifest.json', { cache: 'no-cache' });
    const files = res.ok ? ((await res.json()).files || {}) : {};
    Object.values(files).forEach((f) => {
      if (typeof f === 'string' && f.startsWith('/static/') && !/\.(map|txt)$/.test(f)) assets.add(f);
    });
  } catch (e) { /* the page's own files are enough to open the app */ }
  // Fetch the scripts first: never point the saved page at files not saved yet.
  await Promise.all([...assets].map(async (url) => {
    if (await cache.match(url)) return;
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.ok) await cache.put(url, res);
  }));
  await cache.put(PAGE, response);
  const keys = await cache.keys();
  await Promise.all(keys.map((req) => {
    const path = new URL(req.url).pathname;
    return path.startsWith('/static/') && !assets.has(path) ? cache.delete(req) : null;
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const res = await fetch('/', { cache: 'no-cache' });
      if (res.ok) await savePage(res);
    } catch (e) { /* offline while installing - the next visit saves it */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function handlePage(event) {
  const cache = await caches.open(CACHE);
  const network = fetch(event.request).then((res) => {
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
      event.waitUntil(savePage(res.clone()).catch(() => {}));
    }
    return res;
  });
  network.catch(() => {}); // handled below; stops a "no signal" console error
  const saved = await cache.match(PAGE);
  if (!saved) return network; // first visit: nothing saved yet
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), PAGE_TIMEOUT_MS));
  try {
    const res = await Promise.race([network, timeout]);
    // A server error (5xx) is no better than no signal.
    if (res && res.status < 500) return res;
  } catch (e) { /* no signal */ }
  return saved;
}

async function handleStatic(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function handleSmallFile(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(event.request);
  const refresh = fetch(event.request).then((res) => {
    if (res.ok) cache.put(event.request, res.clone());
    return res;
  });
  if (saved) {
    event.waitUntil(refresh.catch(() => {}));
    return saved;
  }
  return refresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(handlePage(event));
    return;
  }
  if (url.pathname.startsWith('/static/')) {
    event.respondWith(handleStatic(request));
    return;
  }
  if (/\.(png|jpg|jpeg|svg|ico|webmanifest)$/i.test(url.pathname) || url.pathname === '/manifest.json') {
    event.respondWith(handleSmallFile(event));
  }
  // Anything else goes to the internet as usual.
});
