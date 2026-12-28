// web/sw.js under Node (tests/test_live.py Pwa): the worker's source runs in a vm with a stub `self`, Cache Storage and
// network, then its install / activate / message / fetch handlers get fake events. Run: node tests/sw.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SRC = readFileSync(new URL("../web/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://atlasvn.online", ROOT = `${ORIGIN}/`;
const LIVE = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/";
const SHELL_HTML = `<link rel="manifest" href="manifest.webmanifest"><link rel="stylesheet" href="css/style.css">
<link rel="modulepreload" href="js/main.js"><link rel="preload" href="data/world.json"><script src="js/main.js"></script>`;

function makeWorker(build, { stores = new Map(), net = {} } = {}) {
  const key = (r) => (typeof r === "string" ? r : r.url);
  const cacheOf = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return { match: async (r) => m.get(key(r))?.clone(), put: async (r, res) => { m.set(key(r), res); },
      addAll: async (rs) => { for (const r of rs) { const res = await fetchStub(r); if (!res.ok) throw new Error(key(r)); m.set(key(r), res); } } };
  };
  const calls = [];
  async function fetchStub(r) {
    const u = key(r).split("?")[0];
    calls.push(u);
    const v = net[u];
    if (v === undefined || v instanceof Error) throw new TypeError("network down");
    const res = new Response(v, { status: 200 });
    Object.defineProperty(res, "type", { value: u.startsWith(ORIGIN) ? "basic" : "cors" }); // as a browser's fetch says
    return res;
  }
  const handlers = {};
  const self = {
    addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting: () => { self.skipped = true; },
    clients: { claim: async () => {} }, skipped: false,
  };
  const caches = { open: async (n) => cacheOf(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  const ctx = { self, caches, fetch: fetchStub, location: new URL(`${ROOT}sw.js`), URL, Request, Response, Promise, Error, Set, Array };
  vm.runInNewContext(SRC.replace(/^const BUILD = .*$/m, `const BUILD = "${build}";`), ctx);
  const run = async (type, init = {}) => {
    const waits = [];
    let responded = null;
    const ev = { ...init, waitUntil: (p) => waits.push(p), respondWith: (p) => { responded = p; } };
    handlers[type](ev);
    const res = responded ? await responded : undefined;
    await Promise.all(waits);
    return { res, responded: !!responded };
  };
  const get = (url, { mode = "cors", headers = {} } = {}) => {
    const request = new Request(url, { headers });
    Object.defineProperty(request, "mode", { value: mode });
    return run("fetch", { request });
  };
  return { stores, net, calls, run, get, self };
}

const net = {
  [ROOT]: SHELL_HTML, [`${ROOT}offline.html`]: "offline", [`${ROOT}manifest.webmanifest`]: JSON.stringify({ icons: [{ src: "img/app/icon-192.png" }] }),
  [`${ROOT}img/app/icon-192.png`]: "png", [`${ROOT}css/style.css`]: "css", [`${ROOT}js/main.js`]: "js v1",
  [`${ROOT}data/world.json`]: '{"v":1}', [`${ROOT}js/ext/x.js`]: "x v1", [`${LIVE}quakes.json`]: '{"schema":1,"n":1}',
  [`${ROOT}tiles/c.pmtiles`]: "tile",
};
const A = makeWorker("aaa1111", { net });

// install: the shell, its stylesheet / module preload / script, the manifest's icons and offline.html; no .json
await A.run("install");
const a = A.stores.get("vnciv-aaa1111");
for (const u of [ROOT, `${ROOT}offline.html`, `${ROOT}css/style.css`, `${ROOT}js/main.js`, `${ROOT}manifest.webmanifest`, `${ROOT}img/app/icon-192.png`]) assert.ok(a.has(u), u);
assert.ok(!a.has(`${ROOT}data/world.json`), "data is not precached (filled on use)");

// static and data: cache first, filled on first use; a query shares the entry
assert.equal(await (await A.get(`${ROOT}js/ext/x.js?v=3`)).res.text(), "x v1");
assert.equal(await (await A.get(`${ROOT}data/world.json`)).res.text(), '{"v":1}');
net[`${ROOT}js/ext/x.js`] = "x v2"; net[`${ROOT}data/world.json`] = '{"v":2}'; // the next deploy is on the server now
assert.equal(await (await A.get(`${ROOT}js/ext/x.js`)).res.text(), "x v1", "old build keeps its own scripts");
assert.equal(await (await A.get(`${ROOT}data/world.json`)).res.text(), '{"v":1}', "old build keeps its own data (no mix)");
assert.equal(a.get(`${ROOT}data/world.json`).status, 200);
assert.equal(await a.get(`${ROOT}data/world.json`).clone().text(), '{"v":1}', "nothing revalidated into the old build's cache");

// navigation: the cached shell, offline too
for (const k of Object.keys(net)) if (k.startsWith(ROOT)) net[k] = new Error("offline");
assert.equal(await (await A.get(ROOT, { mode: "navigate" })).res.text(), SHELL_HTML);
// a page this worker does not own (e.g. /dev/x.html): not touched
assert.equal((await A.get(`${ROOT}dev/x.html`, { mode: "navigate" })).responded, false);

// /travel: the network's page, never this build's; offline.html offline
{
  const T = makeWorker("ttt0000", { net: { [ROOT]: "<html>", [`${ROOT}offline.html`]: "offline", [`${ROOT}travel`]: "travel v2" } });
  await T.run("install");
  assert.equal(await (await T.get(`${ROOT}travel?x=1`, { mode: "navigate" })).res.text(), "travel v2");
  T.net[`${ROOT}travel`] = new Error("offline");
  assert.equal(await (await T.get(`${ROOT}travel`, { mode: "navigate" })).res.text(), "offline");
  let said = null;
  await T.run("message", { data: "build", ports: [{ postMessage: (b) => { said = b; } }] });
  assert.equal(said, "ttt0000", "tells its build (app/fresh.js)");
}

// range requests (PMTiles), other origins, non-GET and sw.js itself: not touched
assert.equal((await A.get(`${ROOT}tiles/c.pmtiles`, { headers: { range: "bytes=0-16383" } })).responded, false);
assert.equal((await A.get("https://tiles.atlasvn.online/vn.pmtiles")).responded, false);
assert.equal((await A.get("https://upload.wikimedia.org/a.jpg")).responded, false);
assert.equal((await A.get("https://lvnzcwjxreamelewdwql.supabase.co/functions/v1/x")).responded, false, "only the public live bucket");
assert.equal((await A.get(`${ROOT}sw.js`)).responded, false);
net[`${ROOT}api/auth/me`] = '{"ok":true,"user":null}';
assert.equal((await A.get(`${ROOT}api/auth/me`)).responded, false, "the API is never answered from a cache (login state, counts)");
assert.equal((await A.get(`${ROOT}api/presence/count`)).responded, false);
assert.equal((await A.run("fetch", { request: new Request(`${ROOT}api/x`, { method: "POST", body: "{}" }) })).responded, false);

// live files: network first, the last good copy offline, an error when never seen
assert.equal(await (await A.get(`${LIVE}quakes.json?t=1`)).res.text(), '{"schema":1,"n":1}');
net[`${LIVE}quakes.json`] = '{"schema":1,"n":2}';
assert.equal(await (await A.get(`${LIVE}quakes.json`)).res.text(), '{"schema":1,"n":2}', "network first");
net[`${LIVE}quakes.json`] = new Error("offline");
assert.equal(await (await A.get(`${LIVE}quakes.json`)).res.text(), '{"schema":1,"n":2}', "offline: last good copy");
assert.equal((await A.get(`${LIVE}fires.json`)).res.type, "error", "offline and never seen: a network error");

// update: the next build installs beside the old one and waits; only "skip" (the reload button) activates it
for (const k of Object.keys(net)) if (k.startsWith(ROOT)) net[k] = k.endsWith("main.js") ? "js v2" : k === ROOT ? SHELL_HTML.replace("main.js", "main.js?2") : "ok";
net[`${ROOT}manifest.webmanifest`] = JSON.stringify({ icons: [] });
const B = makeWorker("bbb2222", { stores: A.stores, net });
await B.run("install");
assert.ok(A.stores.has("vnciv-aaa1111") && A.stores.has("vnciv-bbb2222"), "both builds' caches while the new one waits");
assert.equal(B.self.skipped, false, "no skipWaiting on install");
await B.run("message", { data: "something" });
assert.equal(B.self.skipped, false);
await B.run("message", { data: "skip" });
assert.equal(B.self.skipped, true);
await B.run("activate");
assert.deepEqual([...A.stores.keys()].sort(), ["vnciv-bbb2222", "vnciv-live"], "old build dropped, live copies kept");

// a failing shell download fails the install (the old build stays in charge)
const C = makeWorker("ccc3333", { net: { ...net, [ROOT]: new Error("down") } });
await assert.rejects(C.run("install"));

// the first visit's list: same-origin files kept, never sw.js, the shell or another origin
const D = makeWorker("ddd4444", { net });
await D.run("message", { data: { cache: [`${ROOT}js/main.js`, `${ROOT}sw.js`, "https://example.org/x.js", ROOT] } });
assert.deepEqual([...D.stores.get("vnciv-ddd4444").keys()], [`${ROOT}js/main.js`]);
console.log("sw ok");
