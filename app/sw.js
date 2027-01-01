/* Hero web edition service worker.
   Shell cached on install, catalogue refreshed in the background, Quran text kept
   once read. Bump VERSION on every deploy so phones pick the new files up. */
const VERSION = "34";
const CORE = "hero-core-v" + VERSION;
const DATA = "hero-data-v" + VERSION;
const QURAN = "hero-quran-v" + VERSION;

const SHELL = [
  "./",
  "index.html",
  "app.css",
  "app.js",
  "vendor/hls.min.js",
  "vendor/dash.min.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/apple-touch-icon.png"
];

// The install fetch bypasses the browser's own HTTP cache. GitHub Pages serves files with
// max-age=600, so a plain addAll re-cached the previous deploy's app.js and the phone kept
// running old code for ten minutes after every push.
const freshRequest = (url) => new Request(url, { cache: "reload" });

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CORE);
    await Promise.all(SHELL.map(async (url) => {
      try {
        const res = await fetch(freshRequest(url));
        if (res && res.ok) await c.put(url, res);
      } catch (err) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = new Set([CORE, DATA, QURAN]);
    for (const key of await caches.keys()) if (!keep.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

const staleWhileRevalidate = async (req, cacheName) => {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const network = fetch(req).then((res) => {
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await network) || Response.error();
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Quran text: it never changes, keep it for good.
  if (url.hostname === "api.alquran.cloud") {
    e.respondWith((async () => {
      const cache = await caches.open(QURAN);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch { return hit || Response.error(); }
    })());
    return;
  }

  if (url.origin !== location.origin) return; // logos, audio, video: leave alone

  if (req.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        return res;
      } catch {
        return (await caches.match("index.html")) || (await caches.match("./")) || Response.error();
      }
    })());
    return;
  }

  if (url.pathname.includes("/data/")) {
    e.respondWith(staleWhileRevalidate(req, DATA));
    return;
  }

  // The shell goes to the network first and only falls back to the cache when the phone is
  // offline. Serving it cache-first kept a fixed app.js alive on the phone after a deploy, so a
  // channel that had just been repaired still failed until the cache happened to turn over.
  e.respondWith((async () => {
    const cache = await caches.open(CORE);
    try {
      const res = await fetch(req, { cache: "no-cache" });
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      const hit = await cache.match(req);
      return hit || Response.error();
    }
  })());
});
