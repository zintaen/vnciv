// node web/js/ext/game/cities.test.mjs — the scene loader (cities.js) against the committed manifest, the fallback JSON
// files and, when built locally (web/dev/game/*.pmtiles), every scene of the archive. A fake fetch serves web/ from disk
// with byte ranges, so nothing touches the network.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { configure, listCities, loadCity, archiveUrl, nearestCity, loadTravel, unpackRows } from "./cities.js";

const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const BASE = "http://127.0.0.1:8765/";
const log = [];
function fakeFetch({ ranges = true, missing = new Set() } = {}) {
  return async (u, opt = {}) => {
    const path = new URL(u).pathname.slice(1);
    log.push(path + (opt.headers?.Range ? ` ${opt.headers.Range}` : ""));
    if (missing.has(path) || !existsSync(WEB + path)) return new Response("no", { status: 404 });
    const body = readFileSync(WEB + path);
    const m = /bytes=(\d+)-(\d+)/.exec(opt.headers?.Range || "");
    if (m && ranges) return new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 });
    return new Response(body, { status: 200 });
  };
}
const setup = (o = {}, host = "127.0.0.1", search = "") => { log.length = 0; configure({ fetch: fakeFetch(o), base: BASE, host, search }); };

// a scene file's footprints as columns (game_city.py pack_rows) and as rows
assert.deepEqual(unpackRows({ h: [30, 90], s: [3, 0], n: [3, 3], x: [1, 5, -5, 10, 4, 0], y: [2, 0, 6, 10, 0, -4] }), [[30, 3, 1, 2, 6, 2, 1, 8], [90, 0, 11, 18, 15, 18, 15, 14]]);
assert.deepEqual(unpackRows([[1, 2]]), [[1, 2]]);

setup();
const man = await listCities();
assert.equal(man.version, 1);
assert.equal(man.cities.length, 65);
assert.equal(man.cities.filter((c) => c.kind === "centre").length, 34);
assert.equal(man.cities.filter((c) => c.kind === "seat").length, 29);
assert.deepEqual(man.cities.filter((c) => c.kind === "island").map((c) => c.id).sort(), ["hoang-sa", "truong-sa"]);
assert.equal(new Set(man.cities.map((c) => c.id)).size, 65);
assert.deepEqual(man.cities.filter((c) => c.fallback).map((c) => c.id).sort(), ["dn", "hcm", "hn"]);
assert.equal(new Set(man.cities.filter((c) => c.kind === "centre").map((c) => c.state_abbr)).size, 34);

// URL choice: the local copy on localhost, R2 elsewhere, ?game_tiles= forces one
assert.equal(archiveUrl(man), BASE + man.archive.dev_url);
setup({}, "atlasvn.online");
assert.equal(archiveUrl(await listCities()), man.archive.url);
setup({}, "atlasvn.online", "?game_tiles=dev");
assert.equal(archiveUrl(await listCities()), BASE + man.archive.dev_url);
setup({}, "127.0.0.1", "?game_tiles=r2");
assert.equal(archiveUrl(await listCities()), man.archive.url);

// nearest scene to a map point
assert.equal(nearestCity(man, man.cities[5].map.x + 1, man.cities[5].map.y).city.id, man.cities[5].id);
assert.equal(nearestCity({ cities: [] }, 0, 0), null);

// unknown id rejects; the fallback JSON when the archive is absent (R2 unreachable here, dev file missing)
setup({ missing: new Set([man.archive.dev_url]) });
await assert.rejects(loadCity("nowhere"), /unknown city/);
const hcm = await loadCity("hcm");
assert.equal(hcm.id, "hcm");
assert.ok(log.includes("data/game/hcm.json"));
await assert.rejects(loadCity("vinh"), /HTTP 404|range request/); // no fallback for the other scenes
// a server that ignores Range (200) is refused, never read whole (the archive is local only: web/dev/game, gitignored)
if (existsSync(WEB + man.archive.dev_url)) {
  setup({ ranges: false });
  await assert.rejects(loadCity("vinh"), /range request: HTTP 200/);
}
// prefer json
setup();
assert.equal((await loadCity("hn", { prefer: "json" })).id, "hn");
assert.ok(log.includes("data/game/hn.json"));

const travel = await loadTravel();
assert.ok(travel.legs.length > 0 && travel.nodes.some((n) => n.id === "vinh"));

if (existsSync(WEB + man.archive.dev_url)) {
  setup();
  const sizes = [];
  for (const c of man.cities) {
    const d = await loadCity(c.id);
    assert.equal(d.id, c.id);
    assert.equal(d.kind, c.kind);
    assert.equal(d.buildings.length, c.counts.buildings);
    assert.equal(d.buildings_ms.length, c.counts.buildings_ms);
    sizes.push(c.gz);
  }
  // the archive copy of a fallback city equals the JSON file served with the site
  // (the file goes through the loader too: it unpacks the columns and marks the rows, so the raw file is not what it gives.
  // Compared as text first: assert's own diff of two scenes of 60,000 rows ran node out of memory)
  const a = await loadCity("dn");
  assert.match(a.services.police[0][2], /Công an/); // (data/game/services.json: the real sites, social/hubs3d.js)
  assert.ok(!log.some((l) => l.startsWith("data/game/") && l.endsWith(".json") && !/manifest|services|isles/.test(l)), "all from the archive");
  const j = await loadCity("dn", { prefer: "json" }), marks = (d) => JSON.stringify([d, [...d.buildings, ...d.buildings_ms].map((r) => [!!r.posts, !!r.gone])]);
  assert.ok(marks(a) === marks(j), "data/game/dn.json and the archive's dn differ");
  console.log(`cities.test: ${man.cities.length} scenes read from ${man.archive.file}, ${sizes.reduce((s, v) => s + v, 0)} bytes`);
} else console.log("cities.test: no local archive (web/dev/game); archive reads skipped");
console.log("cities.test: ok");
