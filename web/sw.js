// Service worker: the map opens offline and fast on a return visit (registered by app/pwa.js).
//   * one cache per build ("vnciv-<BUILD>"; CI stamps BUILD with the commit, as js/app/version.js, so every deploy
//     changes this file's bytes and browsers install it as an update); older caches are deleted on activation;
//   * install: the app shell (index.html, every stylesheet, modulepreload and preload it links) and offline.html;
//   * same-origin static files (js, css, img, ...): cache first, filled on first use (the extensions load lazily);
//   * data/ (data/*.json, world.bin, data/lens/*): cache first too. The cache is this build's, and every deploy is a
//     new build, so a hit is always this build's data; revalidating here would put the next build's data under this
//     build's scripts (the broken mix this worker exists to prevent);
//   * the live files (Supabase bucket vnciv-weather: now.json, quakes.json, fires.json, ...): network first, the last
//     good copy (cache "vnciv-live", kept across builds) when offline; the page judges its age (core/clock feedState);
//   * a page load: the shell's index.html, so the page and its cached scripts always come from the same build;
//   * /travel (the role-play's own page): the network's; offline.html when there is none;
//   * the Worker's API (api/...), range requests (the game's PMTiles, audio/video) and every other origin (tiles, Wikimedia, Supabase API, ...)
//     and non-GET requests: not touched, never cached.
// A new build installs beside the old one and waits; the page shows "Bản mới — tải lại" and posts "skip" on a click.
const BUILD = "dev";
const CACHE = `vnciv-${BUILD}`;
const SHELL = new URL("./", location.href).href; // the site root (index.html)
const OFFLINE = new URL("offline.html", location.href).href;
const API = new URL("api/", location.href).pathname;
const LIVE = "vnciv-live";
const LIVE_PREFIX = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/"; // = core/clock FEED_BASE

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
    // the manifest's icons (the browser asks for one on every load: offline it failed with net::ERR_FAILED)
    const man = urls.find((u) => u.endsWith(".webmanifest"));
    if (man) urls.push(...((await (await fetch(man, { cache: "no-cache" })).json()).icons || []).map((i) => new URL(i.src, man).href));
    await c.put(SHELL, r);
    // "no-cache": revalidate, never take the browser's HTTP cache (GitHub Pages: max-age=600), which within ten minutes of a
    // deploy still holds the previous build's scripts; cached here, they would run under the new shell until the next build.
    await c.addAll([...new Set([OFFLINE, ...urls])].map((u) => new Request(u, { cache: "no-cache" })));
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("vnciv-") && k !== CACHE && k !== LIVE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  if (e.data === "skip") self.skipWaiting();
  else if (e.data === "build") e.ports?.[0]?.postMessage(BUILD); // (app/fresh.js: is this worker of the page's own build?)
  // {cache: [url, ...]}: what the first visit loaded before this worker controlled it (app/pwa.js), so the next visit
  // also opens offline (else the core data, the extensions and, in the build, the dictionary were missing)
  else if (Array.isArray(e.data?.cache)) e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.cache.map(async (u) => {
    const url = new URL(u, location.href), key = url.origin + url.pathname;
    if (url.origin !== location.origin || url.pathname.endsWith("/sw.js") || key === SHELL || await c.match(key)) return;
    const r = await fetch(key, { cache: "no-cache" }).catch(() => null);
    if (r?.ok && r.type === "basic") await c.put(key, r);
  }))));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.href.startsWith(LIVE_PREFIX)) {
    // ponytail: no timeout on a hanging network (the page aborts its own fetch at 12 s); add one if lie-fi matters
    const key = url.origin + url.pathname;
    e.respondWith(caches.open(LIVE).then((c) => fetch(req).then((r) => {
      if (r.ok) e.waitUntil(c.put(key, r.clone()));
      return r;
    }, async () => (await c.match(key)) || Response.error())));
    return;
  }
  // the Worker's API (/api/auth/me, presence counts, progress): live answers, never from a cache
  if (url.origin !== location.origin || url.pathname.endsWith("/sw.js") || url.pathname.startsWith(API)) return;
  if (req.mode === "navigate") {
    // /travel: always the network's (app/fresh.js keeps its build and this one's apart); offline: the page that says so, not the browser's
    if (/\/travel(\.html|\/)?$/.test(url.pathname)) { e.respondWith(fetch(req).catch(async () => (await (await caches.open(CACHE)).match(OFFLINE)) || Response.error())); return; }
    if (url.pathname !== new URL(SHELL).pathname && !url.pathname.endsWith("/index.html")) return;
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(SHELL)) || fetch(req).catch(async () => (await c.match(OFFLINE)) || Response.error())));
    return;
  }
  const key = url.origin + url.pathname; // (?lang=… and cache-busting queries share one entry)
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key)) || fetch(req, { cache: "no-cache" }).then((r) => {
    if (r.ok && r.type === "basic") c.put(key, r.clone());
    return r;
  })));
});
