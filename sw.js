// Service worker : réseau d'abord, cache en secours (hors ligne).
// La page est revalidée à chaque ouverture (sinon GitHub Pages peut servir l'ancienne version 10 min).
// Les fichiers de assets/ ont un nom unique par version ; les voix changent rarement.
// Les tuiles de la carte passent par le réseau (cache HTTP du navigateur).
const CACHE = 'zomrun-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function fromNetwork(req, url) {
  if (url.pathname.includes('/assets/') || url.pathname.includes('/audio/')) return fetch(req);
  const res = await fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' });
  return res.redirected ? Response.redirect(res.url, 302) : res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const res = await fromNetwork(req, url);
        if (res.ok && !res.redirected) cache.put(req, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
        if (hit) return hit;
        throw err;
      }
    }),
  );
});
