// Every measured street of the BUILD role (its finished file, web/data/game/measured/AREA/STREET.json), drawn without a browser: no broken number, no kind without a
// drawing, and what the drawing never looked at, by name and count.  node web/js/ext/game/measured/form.test.mjs
import { createStreets, mouths } from "./stream.js";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { lonLatToMap, mPerDeg } from "../../../core/util.js";
import { street, levelled } from "./frame.js";
import { form, lines } from "./form.js";
import { KINDS } from "./parts.js";
import { frontMeshes } from "./fronts.js";
import { groundMeshes } from "./ground.js";
import { things } from "./things.js";
import { semi, signLight } from "./semi.js";
import { setClasses } from "./matter.js";

const dir = new URL("../../../../data/game/measured/", import.meta.url), get = (n) => JSON.parse(readFileSync(new URL(n, dir)));
setClasses(get("classes.json"));
{ const L = lines("PHỞ / DUNG NAM ĐỊNH", 4, 1); assert(L.length === 2 && L[0].size >= L[1].size && L[0].y > L[1].y && L.every((l) => l.y - l.size / 2 >= 0 && l.y + l.size / 2 <= 1), "lines lie one under the other on their board"); }
/** (art, lines: what a board says is drawn by art.js, on a canvas.) Where a value came from, or how sure it is: not to be drawn. */
const PROOF = new Set("since osm work src err conf photo date cls fresh newest sized older doubt gaps guess unsure readers mat_seen was light_src what note moves conf_note seen depth_src where bg_src name id sources asof frame day measured source city length since photos trade way to gone cap_src rain peak seen weak doubts mount lit look stains read".split(" "));
/** Read, but not drawn as they stand: why. What is not here and nobody reads fails the test. */
const SAID = { "fronts.parts.looked": "how a height was found", "fronts.inferred.y0": "what no photo shows", "fronts.inferred.y1": "what no photo shows", "fronts.shops.blade.text": "in its lines", "signs.pole_y": "in the pole", "signs.shape": "in its art", "marks.a0": "in its line", "marks.a1": "in its line", "marks.o0": "in its line", "marks.o1": "in its line", "marks.o": "in its line", "zebra.n": "in its bars", "zebra.bar": "in its bars", "zebra.gap": "in its bars" };
let bad = 0;
const DONE = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => readdirSync(new URL(`${d.name}/`, dir)).filter((f) => /\.json$/.test(f)).map((f) => [`${d.name}--${f.slice(0, -5)}`, get(`${d.name}/${f}`)])).filter(([, D]) => D.axis && D.fronts);
for (const [name, D0] of DONE) {
  const raw = structuredClone({ ...D0, file: name }), [lon0, lat0] = D0.axis[0];
  const doc = form(raw), used = new Map(), all = new Map();
  const count = (o, path) => { if (Array.isArray(o)) o.forEach((v) => count(v, path)); else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (PROOF.has(k) || k === "art" || k === "lines" || v == null) continue; const p = `${path}.${k}`; if (typeof v === "object") count(v, p); else all.set(p, (all.get(p) || 0) + 1); } };
  for (const k of ["fronts", "furniture", "trees", "lamps", "signs", "lights", "marks", "covers", "cables", "zebra", "across", "paving", "ramps", "tactile", "pits", "verges", "earth", "drains", "patches", "manholes"]) count(doc[k], k);
  const watch = (o, path) => new Proxy(o, { get(t, k) { const v = t[k]; if (typeof k === "symbol" || (Array.isArray(t) && !/^\d+$/.test(k))) return typeof v === "function" ? v.bind(watched(t, path)) : v; const p = Array.isArray(t) ? path : `${path}.${k}`; used.set(p, 1); return v && typeof v === "object" ? watched(v, p) : v; } }), memo = new WeakMap(), watched = (o, p) => memo.get(o) || (memo.set(o, watch(o, p)), memo.get(o));
  const D = { ...doc }; for (const k of Object.keys(D)) if (D[k] && typeof D[k] === "object" && k !== "axis") D[k] = watched(D[k], k);
  const [kx, ky] = mPerDeg({ lon: lon0, lat: lat0 }), st = street(D, { at: (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky] }, [3.25, 2.75]); st.root = {}; D.fronts.forEach((q) => { q.depth ??= 10; });
  const base = levelled([st], (x, y) => 0.002 * x), boards = [], doors = [], M = Object.entries(groundMeshes(st, base)); for (const c of frontMeshes(st, base, boards, doors)) M.push(...Object.entries(c)); const T = things(st, base, boards); for (const o of [T, semi(st, base, doors, 3, 20, false), semi(st, base, doors, 3, 10, false)]) M.push(...Object.entries(o).filter(([, m]) => m?.p));
  for (const b of boards) b.uv = [0, 0, 1, 1]; M.push(...Object.entries(signLight(boards, 20, false, st, base)).filter(([, m]) => m?.p));
  let n = 0; for (const [part, m] of M) { n += m.i.length / 3; for (const k of ["p", "c"]) assert(m[k].every(Number.isFinite), `${name}: a broken number in ${part}.${k} at ${m[k].findIndex((v) => !Number.isFinite(v))} of ${m[k].length}`); }
  const lost = { ...doc.unread }; for (const q of doc.fronts) for (const p of q.parts || []) if (!KINDS.has(p.t)) lost[`part: ${p.t}`] = (lost[`part: ${p.t}`] || 0) + 1;
  console.log(`${name}: ${n} triangles, ${boards.length} boards; no drawing of its own: ${JSON.stringify(lost)}`); bad += Object.keys(lost).filter((k) => /^(part|furniture|tree|list|mark):/.test(k)).length;
  const never = [...all].filter(([p]) => !used.has(p) && !(p in SAID)), names = never.map(([p]) => p); console.log(`  read by nobody: ${never.map(([p, c]) => `${p} ${c}`).join(", ") || "none"}`);
  assert.deepEqual(names, [], `${name}: fields that nothing draws: draw them, or say in SAID why not`);
}
assert.equal(bad, 0, "a kind without a drawing");
{ const st = { f: { length: 100 }, a0: 9, a1: 100, doc: { kerb_line: { left: [[14, 6], [96, 6]], right: [[13, -5], [97, -5]] }, kerb_ends: { left: { lo: [[11, 9]], hi: [] }, right: { lo: [[5, -12], [10, -7]], hi: [] } } } };
  const [m, ...none] = mouths(st, [[1, -3, -40, -3, 40], [4, -3, 0, 9, 0]], (x, y) => [x, y], () => 10); // (a street 10 m wide across, its middle at a = -3: its edge at 2)
  assert.deepEqual(none.map((q) => [q.at, q.foot]), [[100, undefined]], "the far end is the end of the axis: its asphalt meets the map's own, no footpath across"); assert.ok(m.road.every(([a]) => a > 0 && a < 9.1) && m.road.some(([, o]) => o === 9) && m.road.some(([, o]) => o === -12) && Math.abs(Math.min(...m.road.map((q) => q[0])) - 0.8) < 0.01, JSON.stringify(m)); }
{ // nothing passes without a word: a list, a mark, a thing, a part nobody knows
  const post = form({ asof: "2026-12-30", signs: [{ a: 5, o: 4, y: 2.4, d: 0.7, code: "P.102", on: "pole" }] }).signs[0]; assert.ok(post.pole > 2.7); // (a street without a shop, as `street game` ships it)
  const d = form({ rules: 1, axis: [[0, 0], [1, 0]], kerbs: [], shelters: [{ a: 1 }], bays: [], marks: [{ t: "arrow", a0: 3 }, { t: "line", a0: 1, a1: 2, o: 0.5 }], furniture: [{ t: "statue", a: 1, o: 3 }], fronts: [{ side: "left", a0: 0, a1: 5, top: 7, storeys: 2, parts: [], shops: [{ a0: 0, a1: 5, sign: { text: "A", a0: 1, a1: 4, y0: 3, y1: 4 }, open: [{ t: "shutter", a0: 0.3, a1: 2, y0: 0, y1: 3 }, { t: "door", a0: 3, a1: 4.8, y0: 0, y1: 2.4, n: 2 }] }] }] });
  assert.deepEqual(d.unread, { "mark: arrow without its two ends": 1, "list: shelters": 1, "furniture: statue": 1 }); assert.equal(d.marks[1].o0, 0.5);
  assert.deepEqual(d.fronts[0].shops.map((s) => [s.t, !!s.sign, s.leaves]), [["shutter", false, undefined], ["glass", true, 2]], "two openings of a shop, its board once"); }
{ // a street stands where it is, at its size, from the south end of the country to the north: found from a tile near it, not from one far away, gone with its last tile
  const [name, D0] = DONE[0], files = { [`${name}.json`]: D0, [`${name}.fronts.json`]: { fronts: D0.fronts } }, [lon0, lat0] = files[`${name}.json`].axis[0], true_ = files[`${name}.json`].length;
  const put = { "index.json": { streets: {} }, "classes.json": get("classes.json") }, PLACES = [[104.72, 8.62], [108.44, 11.94], [105.85, 21.03], [105.32, 23.36]], [ax, ay] = mPerDeg({ lat: lat0 }); globalThis.document = { baseURI: "http://x/" };
  globalThis.fetch = async (u) => { const sign = /data\/signs\/.+/.exec(String(u)); if (sign) return new Response(readFileSync(new URL(`../../../../${sign[0]}`, import.meta.url))); const d = put[String(u).split("/").pop()]; return { ok: !!d, status: d ? 200 : 404, json: async () => d }; };
  for (const [k, [lon, lat]] of PLACES.entries()) { const own = `t${k}--x`, [bx, by] = mPerDeg({ lat }); for (const [f, d] of Object.entries(files)) put[f.replace(name, own)] = structuredClone(d); const g = put[`${own}.json`]; g.axis = g.axis.map(([p, q]) => [lon + ((p - lon0) * ax) / bx, lat + ((q - lat0) * ay) / by]); put["index.json"].streets[own] = [...g.axis[0], 110]; }
  for (const [k, [lon, lat]] of PLACES.entries()) {
    const [mx, my] = lonLatToMap(lon, lat), S = createStreets({ W: () => null, M: 200, frame: () => ({ x: mx, y: my }), F: () => ({ toL: (x, y) => [x, y] }), half: () => 0, lift: 0.1 }), G = class {};
    assert.equal((await S.near(5000, 0, 400, "far", G)).length, 0); const [st, more] = await S.near(100, 0, 400, "here", G); assert.ok(st?.doc.file === `t${k}--x` && !more, `found at ${lat} N`);
    const [x, y] = st.f.at(0, 0), long = st.f.length / true_ - 1; assert.ok(Math.hypot(x, y) < 0.3, `its foot at ${lat} N: ${x}, ${y}`); assert.ok(Math.abs(long) < 0.004, `its length at ${lat} N: ${st.f.length} of ${true_}`); console.log(`  ${lat} N: found, ${(long * 100).toFixed(2)} % off its true length on the map`); S.left([st], "here"); } }
console.log("form tests passed");
