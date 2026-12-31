// node web/js/ext/game/country.test.mjs — the country layer loader (country.js): decoding, the quadtree cover, the
// render buffers and travel-leg draping on synthetic tiles; and, when built locally (web/dev/country/*.pmtiles), on the
// real archive through a fake range-serving fetch (no network).
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as C from "./country.js";

const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const BASE = "http://127.0.0.1:8765/";

// --- a JS encoder of the tile layout (pipeline/build/game_country.encode_tile) -------------------------------------
function encode({ z, x, y, G = 4, h, cls, lines = [], houses = [], meta = { points: [] } }) {
  const js = new TextEncoder().encode(JSON.stringify(meta));
  const np = lines.reduce((n, l) => n + l.xy.length / 2, 0);
  const parts = [], head = new DataView(new ArrayBuffer(32));
  "VCT\x01".split("").forEach((c, i) => head.setUint8(i, c.charCodeAt(0)));
  head.setUint8(4, z); head.setUint8(5, G); head.setUint32(8, x, true); head.setUint32(12, y, true);
  head.setUint32(16, lines.length, true); head.setUint32(20, np, true); head.setUint32(24, houses.length, true); head.setUint32(28, js.length, true);
  parts.push(head.buffer, Int16Array.from(h).buffer, Uint8Array.from(cls).buffer);
  for (const k of ["kind", "attr", "flags"]) parts.push(Uint8Array.from(lines.map((l) => l[k])).buffer);
  let e = 0;
  parts.push(Uint32Array.from(lines.map((l) => (e += l.xy.length / 2))).buffer, Uint16Array.from(lines.flatMap((l) => l.xy)).buffer);
  parts.push(Uint16Array.from(houses.map((o) => o[0])).buffer, Uint16Array.from(houses.map((o) => o[1])).buffer,
    Uint8Array.from(houses.map((o) => o[2])).buffer, Uint8Array.from(houses.map((o) => o[3])).buffer, js.buffer);
  const out = new Uint8Array(parts.reduce((n, b) => n + b.byteLength, 0));
  let p = 0;
  for (const b of parts) { out.set(new Uint8Array(b), p); p += b.byteLength; }
  return out.buffer;
}
const gz = (buf) => { const b = gzipSync(Buffer.from(buf)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const manifestFetch = async (u) => {
  const p = new URL(u).pathname.slice(1);
  return existsSync(WEB + p) ? new Response(readFileSync(WEB + p)) : new Response("no", { status: 404 });
};
const PAL = Object.fromEntries([...Array(16).keys()].map((k) => [k, `#${(k * 16).toString(16).padStart(2, "0")}0000`]));

// --- decode, childOf ---------------------------------------------------------------------------------------------
const G = 4, H = (f) => Array.from({ length: (G + 1) ** 2 }, (_, k) => f(k % (G + 1), Math.floor(k / (G + 1))));
const t5 = { z: 5, x: 10, y: 3, h: H((i, j) => 10 * (i + 10 * j)), cls: [4, 4, 2, 2, 4, 4, 2, 2, 0, 0, 7, 7, 0, 0, 7, 7],
  lines: [{ kind: 2, attr: 0, flags: 2, xy: [0, 0, 65535, 65535] }, { kind: 1, attr: 1, flags: 0, xy: [0, 32768, 65535, 32768, 65535, 0] }],
  houses: [[32768, 32768, 9, 64]], meta: { points: [["village", "Thôn A", 10.5 * 512, 3.5 * 512]] } };
const d = C.decodeTile(encode(t5));
assert.equal(d.z, 5); assert.equal(d.x, 10); assert.equal(d.y, 3); assert.equal(d.G, 4); assert.equal(d.side, 512);
assert.deepEqual([...d.h], t5.h); assert.deepEqual([...d.cls], t5.cls);
assert.equal(d.lines.length, 2); assert.deepEqual([...d.lines[1].xy], [0, 32768, 65535, 32768, 65535, 0]); assert.equal(d.lines[0].flags, 2);
assert.equal(d.houses.size[0], 9); assert.equal(d.meta.points[0][1], "Thôn A");
assert.throws(() => C.decodeTile(new ArrayBuffer(40)), /not a VCT tile/);
// G=4 at z5 → a z7 child has G=1: the sub-block of its parent
const ch = C.childOf(d, 7, 10 * 4 + 3, 3 * 4 + 2);
assert.equal(ch.G, 1); assert.equal(ch.meta.virtual, true);
assert.deepEqual([...ch.cls], [7]); assert.deepEqual([...ch.h], [10 * (3 + 20), 10 * (4 + 20), 10 * (3 + 30), 10 * (4 + 30)]);
assert.equal(C.childOf(d, 9, 10 * 16, 3 * 16), null); // 4 cells cannot split 16 ways

// --- buildTile ---------------------------------------------------------------------------------------------------
const origin = { x: 10 * 512, y: 3 * 512 }; // the tile's top-left corner
const b = C.buildTile(d, origin, { palette: PAL, trees: true, skirt: 40 });
const P = G + 1, nv = P * P + 4 * G;
assert.equal(b.mesh.positions.length, nv * 3); assert.equal(b.mesh.colors.length, nv * 3); assert.equal(b.mesh.normals.length, nv * 3);
assert.equal(b.mesh.indices.length, G * G * 6 + 4 * G * 6);
assert.ok(b.mesh.indices.every((i) => i < nv));
assert.deepEqual([...b.mesh.positions.slice(0, 3)], [0, 0, 0]); // top-left vertex at the origin, h 0
const last = 3 * (P * P - 1); // bottom-right: 512 units east and south → +102.4 km X, −102.4 km Y
assert.deepEqual([...b.mesh.positions.slice(last, last + 3)].map(Math.round), [102400, -102400, (10 * (4 + 40)) / 10]);
assert.ok(Math.abs(b.mesh.colors[0] - 0.0512694583) < 1e-6); // vertex 0 touches one forest (4) cell: #400000
for (let k = 0; k < nv; k++) assert.ok(Math.abs(Math.hypot(...b.mesh.normals.slice(3 * k, 3 * k + 3)) - 1) < 1e-5);
// counter-clockwise from above (+Z): the first triangle's normal points up
{
  const [a, c, e] = [...b.mesh.indices.slice(0, 3)].map((i) => b.mesh.positions.slice(3 * i, 3 * i + 3));
  assert.ok((c[0] - a[0]) * (e[1] - a[1]) - (c[1] - a[1]) * (e[0] - a[0]) > 0);
}
assert.equal(b.mesh.positions[3 * P * P + 2], b.mesh.positions[2] - 40); // skirt
assert.equal(b.houses.length, 5); assert.equal(b.houses[3], 9); assert.ok(Math.abs(b.houses[4] - Math.PI / 4) < 1e-6);
assert.ok(Math.abs(b.houses[0] - 256 * 200) < 1); assert.ok(Math.abs(b.houses[1] + 256 * 200) < 1);
assert.equal(b.lines.length, 2); assert.equal(b.lines[0].pts.length, 6); assert.ok(Math.abs(b.lines[0].pts[2] - 0.6) < 1e-6); // road/rail lifted over the ground
{ // a line lies on the drawn ground between its points too, and what asks the ground's height gets the mesh's own triangles
  const n = 8, sd = C.side(9), tt = { z: 9, x: 3, y: 5, G: n, side: sd, h: Int16Array.from({ length: 81 }, (_, k) => (k * 7919) % 900), cls: new Uint8Array(64).fill(2), lines: [{ kind: 1, attr: 0, flags: 0, xy: Uint16Array.of(900, 1200, 64000, 50000, 3000, 61000) }], houses: { x: [], y: [], size: [], angle: [] }, meta: {} };
  const b = C.buildTile(tt, { x: 3 * sd, y: 5 * sd }, { trees: false }), at = (X, Y) => C.tileHeight(tt, 3 * sd + X / C.M_PER_UNIT, 5 * sd - Y / C.M_PER_UNIT), P = b.mesh.positions, I = b.mesh.indices, L = b.lines[0].pts;
  for (let q = 0; q < 6 * n * n; q += 3) { const m = [0, 1, 2].map((c) => (P[3 * I[q] + c] + P[3 * I[q + 1] + c] + P[3 * I[q + 2] + c]) / 3); assert.ok(Math.abs(at(m[0], m[1]) - m[2]) < 0.01, "in the middle of a triangle"); }
  for (let i = 0; i + 5 < L.length; i += 3) assert.ok(Math.abs(at((L[i] + L[i + 3]) / 2, (L[i + 1] + L[i + 4]) / 2) + 0.6 - (L[i + 2] + L[i + 5]) / 2) < 0.05, "a road over a fold");
}
assert.equal(b.points[0].name, "Thôn A"); assert.equal(Math.round(b.points[0].X), 51200);
assert.equal(b.trees.length % 5, 0); assert.ok(b.trees.length > 0);
assert.deepEqual([...C.buildTile(d, origin, { palette: PAL, trees: true }).trees], [...b.trees]); // deterministic
for (let k = 0; k < b.trees.length; k += 5) assert.ok([0, 1, 2, 3].includes(b.trees[k + 4]));
assert.equal(C.buildTile(d, origin, { palette: PAL }).trees.length, 0); // z5: no trees by default
{ // two tiles side by side, the regions on their outer corners differ: no change of colour on the edge between them, and from corner to corner it goes little by little
  const flat = (x) => ({ z: 9, x, y: 200, G: 8, side: 32, h: new Int16Array(81), cls: new Uint8Array(64).fill(4), lines: [], houses: { x: [], y: [], size: [], angle: [] }, meta: {} }), A = { ...PAL, 4: "#204020" }, B = { ...PAL, 4: "#a0a060" };
  const [w, e] = [[A, B, A, B], [B, B, B, A]].map((corners, q) => C.buildTile(flat(q), origin, { palette: corners[0], corners }).mesh.colors), at = (m, i, j) => [...m.slice(3 * (j * 9 + i), 3 * (j * 9 + i) + 3)];
  for (let j = 0; j < 9; j++) assert.deepEqual(at(w, 8, j), at(e, 0, j));
  let most = 0; for (let i = 0; i < 8; i++) most = Math.max(most, Math.abs(at(w, i + 1, 0)[0] - at(w, i, 0)[0])); assert.ok(most > 0 && most < 0.15 * Math.abs(at(w, 8, 0)[0] - at(w, 0, 0)[0]) + 1e-6);
}

// --- withFine (real3): finer heights, blended to the tile's own at its edges; the mesh and heights read them ---------
{
  const F = 16, P = F + 1, fh = new Int16Array(P * P).fill(5000); // a 500 m plateau in GLO-30 over the 4-cell tile d (h 0..440 dm)
  const t = C.withFine(d, { F, h: fh }, 8, 0.25 * d.side * 200); // (8 cells a side; blend over a quarter of the side)
  assert.equal(t.F, 8); assert.equal(t.hf.length, 81); assert.equal(t.G, 4); assert.equal(t.cls, d.cls);
  assert.equal(t.hf[0], d.h[0]); assert.equal(t.hf[80], d.h[24]); // edges: the tile's own (no seam with a neighbour)
  assert.equal(t.hf[4 * 9 + 4], 5000); // the middle: GLO-30
  assert.equal(C.tileHeight(t, d.x * d.side + d.side / 2, d.y * d.side + d.side / 2), 500);
  { const w = { ...d, cls: d.cls.map(() => 1), h: d.h.map(() => 300) }; assert.ok(C.withFine(w, { F, h: fh }, 8, 0.25 * d.side * 200).hf.every((v) => v === 300)); } // (a lake lies level, whatever stood there before the dam)
  assert.equal(C.vertexCls(t).length, 64); assert.equal(C.vertexCls(t)[9], d.cls[0]); assert.equal(C.vertexCls(d), d.cls);
  const bf = C.buildTile(t, origin, { palette: PAL, trees: true });
  assert.equal(bf.mesh.positions.length, (81 + 32) * 3); assert.equal(bf.mesh.positions[3 * 40 + 2], 500);
  assert.equal(bf.trees.length, C.buildTile({ ...d, h: d.h }, origin, { palette: PAL, trees: true }).trees.length); // trees per class cell, as before
}

// --- clearHouses: no house on a drawn road / rail (tunnels excepted) or on a ride way ------------------------------
{
  const t9 = { z: 9, x: 200, y: 100, side: C.side(9), lines: [
    { kind: 1, attr: 2, flags: 0, xy: [0, 10000, 65535, 10000] }, // a primary road (8 m) along y = 10000
    { kind: 2, attr: 0, flags: 2, xy: [0, 30000, 65535, 30000] }], // a rail in a tunnel: houses may stand over it
    houses: { x: Uint16Array.from([100, 200, 300, 400, 500]), y: Uint16Array.from([10000, 10030, 30000, 50000, 60000]), size: Uint8Array.from([10, 6, 10, 10, 10]), angle: new Uint8Array(5) } };
  const q = (t9.side / 65535) * 200, s9 = C.side(9); // (m per tile unit)
  // a ride way across the tile at y = 50000 (map units), a rail bed (half-width 2.5 m)
  const ride = [2.5, 200 * s9 - 1, 100 * s9 + (50000 * s9) / 65535, 201 * s9 + 1, 100 * s9 + (50000 * s9) / 65535];
  const h = C.clearHouses(t9, [ride]);
  assert.deepEqual([...h.y], [30000, 60000]); // on the road, beside it within 4 + 6·√½ m (30 units ≈ 2.9 m), on the ride: gone
  assert.ok(30 * q < 4 + 6 * Math.SQRT1_2 && (60000 - 50000) * q > 2.5 + 10);
  assert.equal(C.clearHouses({ ...t9, lines: [] }).x.length, 5); // nothing drawn: all kept
  const sea9 = { ...t9, lines: [], G: 1, cls: new Uint8Array([0]) };
  assert.equal(C.clearHouses(sea9).x.length, 0); // no single house stands in the sea
  assert.deepEqual([...C.clearHouses({ ...sea9, houses: { x: Uint16Array.from([0, 1500, 3000, 4500, 9000, 60000]), y: new Uint16Array(6), size: new Uint8Array(6).fill(9), angle: new Uint8Array(6) } }).x], [0, 1500, 3000, 4500]); // but a floating village does (four, under 200 m from one to the next)
  assert.equal(C.clearHouses({ ...t9, lines: [], G: 1, cls: new Uint8Array([2]) }).x.length, 5);
  // a house by the tile's east edge and a road just across it, in the next tile (lines are cut at tile edges)
  const edge = { ...t9, lines: [], houses: { x: Uint16Array.from([65500, 30000]), y: Uint16Array.from([20000, 20000]), size: Uint8Array.from([10, 10]), angle: new Uint8Array(2) } };
  const across = [{ kind: 1, attr: 2, flags: 0, xy: [20, 0, 20, 65535] }]; // (x 20 units ≈ 2 m into the next tile)
  assert.equal(C.clearHouses(edge).x.length, 2);
  assert.deepEqual([...C.clearHouses(edge, [], [{ dx: 1, dy: 0, lines: across }]).x], [30000]);
}

// --- getTile: archive tile, a child cut from its ancestor, open sea ------------------------------------------------
const store = new Map([["5/10/3", gz(encode(t5))]]);
C.configure({ fetch: manifestFetch, base: BASE, host: "127.0.0.1", search: "", load: async (z, x, y) => store.get(`${z}/${x}/${y}`) || null });
assert.equal((await C.getTile(5, 10, 3)).G, 4);
assert.equal((await C.getTile(7, 43, 14)).meta.virtual, true);
assert.equal(await C.getTile(5, 0, 0), null);
assert.equal(await C.getTile(9, 0, 0), null);

// --- select: a cover without overlaps, finer near the point ------------------------------------------------------
for (const [px, py] of [[5000, 2000], [7000, 6000], [100, 100]]) {
  const sel = C.select(px, py);
  const span = (t) => { const f = 2 ** (9 - t.z); return [t.x * f, t.y * f, (t.x + 1) * f, (t.y + 1) * f]; };
  const seen = new Set();
  for (const t of sel) {
    const [x0, y0, x1, y1] = span(t);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = `${x},${y}`; assert.ok(!seen.has(k), "overlap"); seen.add(k); }
  }
  const s9 = C.side(9), at = sel.find((t) => { const [x0, y0, x1, y1] = span(t); return px / s9 >= x0 && px / s9 < x1 && py / s9 >= y0 && py / s9 < y1; });
  assert.equal(at.z, 9); // the tile under the point is the finest
  assert.ok(sel.some((t) => t.z === 5) || px < 600);
}

// --- drapePath: a ridge (synthetic z9 tile), rail grade ≤ 2.5 %, never above the ground; ferry at 0 m --------------
const G9 = 4, ridge = Array.from({ length: (G9 + 1) ** 2 }, (_, k) => (k % (G9 + 1) === 2 ? 3000 : 100)); // 300 m ridge, 10 m plain
const t9 = { z: 9, x: 200, y: 100, G: G9, h: ridge, cls: Array(G9 * G9).fill(3) };
store.set("9/200/100", gz(encode(t9)));
C.configure({ fetch: manifestFetch, base: BASE, host: "127.0.0.1", search: "", load: async (z, x, y) => store.get(`${z}/${x}/${y}`) || null });
const s9 = C.side(9), path = [200 * s9 + 1, 100 * s9 + 16, 201 * s9 - 1, 100 * s9 + 16];
for (const mode of ["rail", "road"]) {
  const xyz = await C.drapePath(path, { mode });
  const g = mode === "rail" ? 0.025 : 0.08;
  assert.ok(xyz.length >= 3 * 60);
  let peak = 0;
  for (let k = 3; k < xyz.length; k += 3) {
    const dd = Math.hypot(xyz[k] - xyz[k - 3], xyz[k + 1] - xyz[k - 2]);
    assert.ok(Math.abs(xyz[k + 2] - xyz[k - 1]) <= g * dd + 1e-3, `${mode} grade`);
    peak = Math.max(peak, xyz[k + 2]);
  }
  assert.ok(peak < 300 && peak > 10, `${mode} cuts the ridge (${peak})`);
}
assert.ok((await C.drapePath(path, { mode: "ferry" })).every((v, k) => k % 3 !== 2 || v === 0));

// --- the real archive, when built locally --------------------------------------------------------------------------
const MAN = WEB + "data/game/country.json";
const man = existsSync(MAN) ? JSON.parse(readFileSync(MAN)) : null;
const ARC = man && WEB + man.archive.dev_url;
if (ARC && existsSync(ARC)) {
  const body = readFileSync(ARC);
  let bytes = 0;
  C.configure({ base: BASE, host: "127.0.0.1", search: "", fetch: async (u, opt = {}) => {
    const p = new URL(u).pathname.slice(1);
    if (p === "data/game/country.json") return new Response(readFileSync(MAN));
    if (p === "data/game/filled.json") return new Response(readFileSync(WEB + p));
    const m = /bytes=(\d+)-(\d+)/.exec(opt.headers?.Range || "");
    assert.ok(m && p === man.archive.dev_url, `range read of the archive only: ${p}`);
    bytes += +m[2] - +m[1] + 1;
    return new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 });
  } });
  assert.equal(C.archiveUrl(await C.loadManifest()), BASE + man.archive.dev_url);
  // around every province centre: the tile under the point is a real z9 tile, buffers are finite
  const scenes = JSON.parse(readFileSync(WEB + "data/game/manifest.json")).cities;
  let ms = 0, n = 0;
  for (const c of scenes.filter((s) => s.kind === "centre")) {
    const t0 = performance.now();
    const { tiles, keys } = await C.around(c.map.x, c.map.y, c.map);
    ms += performance.now() - t0; n++;
    const s = C.side(9), k9 = `9/${Math.floor(c.map.x / s)}/${Math.floor(c.map.y / s)}`;
    const t = tiles.find((x) => x.key === k9);
    assert.ok(t && keys.includes(k9), `${c.id}: z9 tile ${k9}`);
    assert.ok(t.mesh.positions.every(Number.isFinite) && t.houses.every(Number.isFinite) && t.trees.every(Number.isFinite), c.id);
    assert.ok(t.houses.length > 0, `${c.id}: houses`);
  }
  // every rail and road leg of travel.json drapes onto the layer
  const travel = JSON.parse(readFileSync(WEB + "data/game/travel.json"));
  let legs = 0;
  for (const leg of travel.legs.filter((l) => l.mode === "rail" || l.mode === "road")) {
    const xyz = await C.drapePath(leg.path, { mode: leg.mode });
    assert.ok(xyz.every(Number.isFinite), leg.id);
    const g = leg.mode === "rail" ? 0.025 : 0.08;
    for (let k = 3; k < xyz.length; k += 3) {
      assert.ok(xyz[k + 2] >= 1 - 1e-3, `${leg.id}: over the water`);
      assert.ok(Math.abs(xyz[k + 2] - xyz[k - 1]) <= g * Math.hypot(xyz[k] - xyz[k - 3], xyz[k + 1] - xyz[k - 2]) + 1e-2, `${leg.id}: grade`);
    }
    legs++;
  }
  console.log(`country.test: archive ok — 34 centres (around() ${(ms / n).toFixed(0)} ms each, ${(bytes / 1e6).toFixed(1)} MB read), ${legs} legs draped`);
} else {
  console.log("country.test: synthetic tiles ok (no local archive: build it with `uv run --group h3 python -m pipeline.build.game_country`)");
}
{ // no water up a hillside: a water cell of 100 m that takes in the hill's foot is water only near its level once the fine heights are in
  const { vertexCls } = await import("./country.js"), G = 4, F = 16, h = new Int16Array(25), hf = new Int16Array(17 * 17), cls = new Uint8Array(16).fill(1);
  for (let j = 0; j <= F; j++) for (let i = 0; i <= F; i++) hf[j * 17 + i] = 20 + Math.max(0, i - 10) * 60; // (dm: a lake at 2 m, a slope of 6 m a cell from the tenth on)
  const v = vertexCls({ G, F, h, hf, cls });
  assert.equal(v[0], 1); assert.equal(v[9], 1); assert.equal(v[15], 5);
}
{ // a lake keeps its level up to its edge: over the valley from before the dam it goes no deeper, its middle beside a deeper river stays water, and the hill beside it is the finer heights'
  const { vertexCls, withFine } = await import("./country.js"), G = 4, F = 16, h = new Int16Array(25).fill(300), cls = new Uint8Array(16).fill(1); for (let j = 0; j < 5; j++) h[j * 5 + 4] = 900; for (let j = 0; j < 4; j++) cls[j * 4 + 3] = j < 2 ? 1 : 4;
  const t = withFine({ G, h, cls, side: 32 }, { F, h: new Int16Array(17 * 17).fill(50) }, 16, 1); for (let j = 0; j <= F; j++) for (let i = 0; i <= 12; i++) assert.equal(t.hf[j * 17 + i], 300); assert.ok(t.hf[4 * 17 + 14] >= 300 && t.hf[13 * 17 + 14] === 50);
  t.hf.fill(100, 0, 9); assert.ok([...vertexCls(t)].filter((_, k) => k % 16 < 12 && k > 64).every((c) => c === 1));
}
{ // the land's colours: greener than red in the wet months, and every region has them
  const { landPalette } = await import("./ground.js"), { readFileSync } = await import("node:fs"), doc = JSON.parse(readFileSync(new URL("../../../data/game/ground.json", import.meta.url)));
  for (const r of ["red_river", "mekong", "highlands", "north_mountains", "central_coast", "south_east"]) { const p = landPalette(doc, r, 8), c = parseInt(p[4].slice(1), 16); assert.ok((c >> 8 & 255) > c >> 16, `${r}: ${p[4]}`); }
}
