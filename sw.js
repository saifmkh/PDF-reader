// Study Reader service worker: works offline, updates itself, and receives files from Android's Share menu.
const V = 'sr-v3';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js',
  'vendor/pdf-lib.min.js', 'vendor/mammoth.browser.min.js', 'vendor/purify.min.js',
  'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('study-reader', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('shared'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const items = [];
    for (const f of form.getAll('files')) {
      if (f && typeof f.arrayBuffer === 'function') items.push({ name: f.name || 'Shared file', bytes: await f.arrayBuffer() });
    }
    const d = await db();
    await new Promise((res, rej) => {
      const tx = d.transaction('shared', 'readwrite');
      const st = tx.objectStore('shared');
      st.clear();
      items.forEach((it, i) => st.put(it, Date.now() + '-' + i));
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  } catch (e) { /* the page will say nothing arrived */ }
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) { e.respondWith(receiveShare(req)); return; }
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // newest version when online, saved copy when offline
    e.respondWith(fetch(req.url, { cache: 'no-store', credentials: 'same-origin' }).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put('index.html', c)); }
      return r;
    }).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
});
