// node web/js/ext/notebook/notebook.test.mjs: the notebook's pure parts (EXIF GPS, the 2025 commune mapping, the
// route planner, the postcard link, the store's checks on untrusted input).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readExif } from "./exif.js";
import { memIndex, roadsSince, popTrend, geoidOf, fold } from "./mem.js";
import { plan, shortest } from "./plan.js";
import { cleanPlace, cleanPhoto, load, save, empty, importAll } from "./store.js";
import { encodeCard, decodeCard, canChi, scorer } from "./panel.js";

const J = (f) => JSON.parse(readFileSync(new URL(`../../../data/${f}`, import.meta.url), "utf8"));

// --- EXIF: a big-endian TIFF with a GPS IFD (21°1'30" N, 105°51'0" E) and DateTimeOriginal ---------------------------
function jpeg({ le = false, south = false } = {}) {
  const b = [], u16 = (v) => (le ? b.push(v & 255, v >> 8) : b.push(v >> 8, v & 255)), u32 = (v) => (le ? b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24) : b.push(v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255));
  const tag = (id, type, count, val) => { u16(id); u16(type); u32(count); u32(val); };
  // TIFF: header 8, IFD0 at 8 (2 entries: 2 + 24 + 4 = 30) → 38: GPS IFD (4 entries: 2 + 48 + 4 = 54) → 92: Exif IFD (1: 18) → 110: lat 24, lon 24 → 158: date 20
  b.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d])); u16(42); u32(8);
  u16(2); tag(0x8825, 4, 1, 38); tag(0x8769, 4, 1, 92); u32(0);
  u16(4); tag(1, 2, 2, (south ? 0x53 : 0x4e) << (le ? 0 : 24)); tag(2, 5, 3, 110); tag(3, 2, 2, 0x45 << (le ? 0 : 24)); tag(4, 5, 3, 134); u32(0);
  u16(1); tag(0x9003, 2, 20, 158); u32(0);
  for (const [n, d] of [[21, 1], [1, 1], [30, 1], [105, 1], [51, 1], [0, 1]]) { u32(n); u32(d); }
  for (const c of "2024:02:10 08:30:00\0") b.push(c.charCodeAt(0));
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...b], len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda, 0, 2]).buffer;
}
for (const le of [false, true]) {
  const e = readExif(jpeg({ le }));
  assert.ok(Math.abs(e.lat - 21.025) < 1e-9 && Math.abs(e.lon - 105.85) < 1e-9, JSON.stringify(e));
  assert.equal(e.taken, Date.parse("2024-02-10T08:30:00+07:00"));
}
assert.ok(readExif(jpeg({ south: true })).lat < 0, "S is negative");
assert.deepEqual(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer), { lat: null, lon: null, taken: null }, "not a JPEG");
assert.deepEqual(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer), { lat: null, lon: null, taken: null }, "no EXIF");
assert.equal(readExif(jpeg().slice(0, 60)).lat, null, "a cut-off file: no position, no throw");

// --- the 2025 mapping, on the real files ----------------------------------------------------------------------------
const F = J("former.json"), C = J("communes.json"), m = memIndex(F, C);
assert.equal(fold("Đắk  Lắk"), "dak lak");
const px = m.search("Phúc Xá")[0];
assert.deepEqual([px.type, px.code, px.label], ["old", "00001", "Phường Phúc Xá"]);
assert.equal(m.resolve("00001").sole.n, "Hồng Hà", "Phúc Xá → phường Hồng Hà (sole destination in former.json)");
for (const f of F.former) {
  const r = m.resolve(f[0]);
  if (f[5]) assert.equal(r.sole?.id, f[5], `${f[0]}: the sole unit`);
  else assert.equal(r.sole, null, `${f[0]}: no sole unit, never guessed`);
}
const split = F.former.find((f) => !f[5] && f[4].filter((d) => d[1] !== "o").length > 1);
assert.ok(m.resolve(split[0]).parts.length > 1, "a split unit lists its parts");
assert.ok(m.search("Hồng Hà").some((h) => h.type === "new" && h.code === "00097"), "new names are found too");
assert.deepEqual(m.search("x"), [], "too short");
const K = J("counties.json");
for (const p of F.provinces) assert.ok(geoidOf(K, p), `former province ${p} → a counties.json row`);
const tr = popTrend(J("timeline.json"), geoidOf(K, "Thành phố Hà Nội"), 2015);
assert.equal(tr.from[0], 2015); assert.ok(tr.to[0] > 2015 && tr.to[1] > tr.from[1], "Hà Nội grew");
const LR = J("living_roads.json"), I = J("infrastructure.json");
const cellXY = (i) => [i % 1000, Math.floor(i / 1000)]; // (a fake grid: the rule, not the geometry)
const got = roadsSince({ links: [[1, 2, 2020], [3, 4, 2010], [5, 6, null]] }, { roads: [[1, 2, 0, "CT.01"]] }, cellXY, 1.5, 0, 2015, 1);
assert.deepEqual(got, [{ name: "CT.01", year: 2020 }], "only links opened after the year, near the point, by route");
assert.ok(LR.links.length && I.roads.length);

// --- the planner, on the real travel legs --------------------------------------------------------------------------
const man = J("game/manifest.json"), legs = J("game/travel.json").legs, cities = man.cities.filter((c) => c.kind !== "island");
const ids = new Set(cities.map((c) => c.id));
const { dist } = shortest(legs, ids, "hn");
assert.ok(dist.get("hcm") > 1000 && dist.get("hcm") < 2500, `Hà Nội → TP. HCM ${dist.get("hcm")} km`);
const stops = plan({ cities, legs, start: "hn", days: 5, score: (c) => ({ gain: c.state_abbr === "HN" ? 0 : 1, why: [] }) });
assert.equal(stops.length, 5); assert.equal(stops[0].city, "hn");
assert.equal(new Set(stops.map((s) => s.city)).size, 5, "no city twice");
for (const s of stops.slice(1)) { assert.ok(s.legs.length >= 1); assert.equal(s.legs.at(-1).to, s.city); assert.equal(s.legs[0].from, stops[s.day - 2].city, "legs chain from the last stop"); }
assert.equal(plan({ cities, legs, start: "hn", days: 4, score: () => ({ gain: 0 }) }).length, 1, "nothing of interest: only the start");
assert.deepEqual(plan({ cities, legs, start: "nowhere", days: 3, score: () => ({ gain: 1 }) }), []);

const D = { man, tr: { legs }, cul: J("game/culture.json"), pass: J("game/passport.json"), seasons: J("seasons.json") };
for (const month of [2, 9]) {
  const sc = scorer(D, { month, interests: ["food", "crafts", "festivals", "views", "heritage"] });
  for (const c of cities) assert.ok(Number.isFinite(sc(c).gain) && sc(c).gain >= 0, `${c.id}: a finite interest`);
  const r = plan({ cities, legs, start: "hue", days: 5, score: sc });
  assert.equal(r.length, 5, `month ${month}: five days from Huế`);
  assert.ok(r.every((s) => s.legs.every((l) => l.leg.km > 0)) && r.slice(1).every((s) => s.km <= 500), "each day's ride within reach");
}

// --- postcard links -------------------------------------------------------------------------------------------------
const card = { place: "Hồ Gươm", city: "hn", x: 4120.5, y: 1510.2, at: Date.parse("2026-02-17T09:00:00+07:00"), wx: { t: 18.4, mm: 0, cloud: 80 }, note: "Chúc mừng năm mới!" };
assert.deepEqual(decodeCard(encodeCard(card)), card);
assert.equal(decodeCard("not-base64!"), null); assert.equal(decodeCard(btoa('{"v":1,"t":"x"}')), null, "untrusted: bad fields refused");
assert.equal(decodeCard(encodeCard({ ...card, note: "x".repeat(500) })).note.length, 140);
assert.equal(canChi(2026), "Bính Ngọ"); assert.equal(canChi(1984), "Giáp Tý"); assert.equal(canChi(2025), "Ất Tỵ");

// --- the store refuses what is not its own ---------------------------------------------------------------------------
assert.equal(cleanPlace({ kind: "hacked" }), null);
const p = cleanPlace({ kind: "born", from: 1985, to: 3000, label: "<b>x</b>".repeat(100), old: "00001'", unit: "00097", x: 1, y: 2 });
assert.deepEqual([p.from, p.to, p.label.length, p.old, p.unit], [1985, null, 120, null, "00097"]);
assert.equal(cleanPhoto({ src: "javascript:alert(1)" }), null); assert.equal(cleanPhoto({ src: "data:image/svg+xml;base64,AA" }), null);
assert.equal(cleanPhoto({ src: "data:image/jpeg;base64,AA==", lat: 999, lon: 1, x: 3, y: 4 }).x, null, "a bad position is dropped");
const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
assert.deepEqual(load(st), empty());
save({ ...empty(), places: [p], food: { "dish-pho": 1, "evil key": 2 }, show: true }, st);
const back = load(st);
assert.equal(back.places.length, 1); assert.deepEqual(Object.keys(back.food), ["dish-pho"]); assert.equal(back.show, true);
mem.set("vnciv-notebook", "{broken"); assert.deepEqual(load(st), empty(), "a broken store starts fresh");
// an import file is untrusted: only known shapes get in, no prototype keys
mem.clear();
const r = await importAll(JSON.parse('{"v":1,"notebook":{"v":1,"places":[{"kind":"lived","label":"A","x":1,"y":2},{"kind":"x"}]},"journal":{"v":1,"photos":[{"src":"javascript:1"}],"items":{"__proto__":{"kind":"dish","name":"p"},"dish-pho":{"kind":"dish","name":"Phở","url":"http://x"},"x":{"kind":"weapon","name":"y"}},"people":{}}}'), st);
const jj = JSON.parse(mem.get("vnciv-game-journal"));
assert.deepEqual([r.places, r.items, Object.keys(jj.items).join(), jj.items["dish-pho"].url, jj.photos.length, ({}).kind], [1, 1, "dish-pho", null, 0, undefined]);
await assert.rejects(importAll({ v: 2 }, st), /not a notebook file/);
console.log("notebook tests passed");
