// Service worker: the map opens offline and fast on a return visit (registered by app/pwa.js).
//   * one cache per build ("vnciv-<BUILD>"; CI stamps BUILD with the commit, as js/app/version.js, so every deploy
//     changes this file's bytes and browsers install it as an update); older caches are deleted on activation;
//   * install: the app shell (index.html, every stylesheet, modulepreload and preload it links) and offline.html;
//   * same-origin static files (js, css, img, ...): cache first, filled on first use (the extensions load lazily);
//   * data/ (data/*.json, world.bin, data/lens/*): stale-while-revalidate;
//   * a page load: the shell's index.html, so the page and its cached scripts always come from the same build;
//   * other origins (Supabase, Wikimedia, Open-Meteo, NOAA, ...) and non-GET requests: not touched, never cached.
// A new build installs beside the old one and waits; the page shows "Bản mới — tải lại" and posts "skip" on a click.
const BUILD = "dev";
const CACHE = `vnciv-${BUILD}`;
const SHELL = new URL("./", location.href).href; // the site root (index.html)
const OFFLINE = new URL("offline.html", location.href).href;

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const r = await fetch(SHELL, { cache: "no-cache" });
    if (!r.ok) throw new Error(`shell: HTTP ${r.status}`);
    const html = await r.clone().text();
    const urls = [...html.matchAll(/<(?:link|script)\b[^>]*\b(?:href|src)="([^"#]+)"/g)]
      .map((m) => new URL(m[1], SHELL))
      .filter((u) => u.origin === location.origin && !u.pathname.endsWith(".json") && !/oembed|og-image/.test(u.pathname))
      .map((u) => u.href);
    await c.put(SHELL, r);
    await c.addAll([...new Set([OFFLINE, ...urls])]);
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("vnciv-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => { if (e.data === "skip") self.skipWaiting(); });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.endsWith("/sw.js")) return;
  if (req.mode === "navigate") {
    if (url.pathname !== new URL(SHELL).pathname && !url.pathname.endsWith("/index.html")) return;
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(SHELL)) || fetch(req).catch(async () => (await c.match(OFFLINE)) || Response.error())));
    return;
  }
  const key = url.origin + url.pathname; // (?lang=… and cache-busting queries share one entry)
  if (url.pathname.includes("/data/")) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(key);
      const net = fetch(req).then((r) => { if (r.ok) c.put(key, r.clone()); return r; });
      if (!hit) return net;
      e.waitUntil(net.catch(() => null));
      return hit;
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key)) || fetch(req).then((r) => {
    if (r.ok && r.type === "basic") c.put(key, r.clone());
    return r;
  })));
});
