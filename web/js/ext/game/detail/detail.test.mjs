// node web/js/ext/game/detail/detail.test.mjs — C14 street tiles (tiles.js): selection, clipping, the ground plan of a
// made-up tile (what is drawn stays in the tile and out of the scene square; context is never drawn; nothing lands on
// a carriageway, in a building or in water) and the archive read through configure().
import assert from "node:assert/strict";
import { select, clipRows, plan, packPlan, shiftDoc, configure, getTile, standIn } from "./tiles.js";
import { readFileSync } from "node:fs";
import { segPoly } from "../../../core/space.js";

// select: nearest first, within r, the tile under the point at distance 0
const s = select(10, 10, 5);
assert.equal(s[0].d, 0); assert.deepEqual([s[0].x, s[0].y], [2, 2]);
assert.ok(s.every((t, i) => !i || t.d >= s[i - 1].d) && s.every((t) => t.d <= 5));

// clipRows: inside the box, outside the hole, w kept
const row = [3, -500, 0, 500, 0]; row.w = 7;
const c = clipRows([row], [-400, -400, 400, 400], { h: 100, m: [1, 0, 0, 1, -200, 0] });
assert.equal(c.length, 2); assert.deepEqual([c[0][1], c[0][3], c[1][1], c[1][3]], [-400, 100, 300, 400]); assert.equal(c[1].w, 7);
// a turned square (the scene's frame): the parameter along a segment is the same in both frames; stitched to the
// scene's road end on its edge (same class, within STITCH m)
const k = Math.cos(0.01), q = Math.sin(0.01), st = { n: 0, max: 0 };
const c2 = clipRows([row], [-400, -400, 400, 400], { h: 100, m: [k, -q, q, k, -200 * k, -200 * q], ends: [[-100, -0.5, 3]] }, st);
assert.equal(st.n, 1); assert.ok(st.max < 2);
const end = [c2[0].at(-2), c2[0].at(-1)], back = [k * end[0] - q * end[1] - 200 * k, q * end[0] + k * end[1] - 200 * q];
assert.ok(Math.hypot(back[0] + 100, back[1] + 0.5) < 1e-6, "the street's end is the scene road's end");
assert.equal(clipRows([[4, -900, 0, -500, 0]], [-400, -400, 400, 400]).length, 0);
{ // the earth under a straight road's edge, one of its points told twice: nowhere further in or out than the edge and its bank
  const { fillBanks } = await import("../geom.js"), P = [0, 10, 10, 20].map((x) => ({ x, y: 0, c: 3, up: 0 })), segs = [0, 1, 2].map((i) => ({ a: P[i], b: P[i + 1], hw: 5, r: 0 })), q = fillBanks(segs, () => true, () => 0, () => 0, { c: "#ffffff", foot: "#000000" }), y = []; for (let i = 0; i < q.position.length; i += 3) if (q.position[i + 1] > 2.5) y.push(Math.abs(q.position[i + 2]));
  assert.ok(y.length > 20 && Math.max(...y) < 5.1, `${Math.max(...y)}`);
  const two = fillBanks([...segs, { a: { x: 0, y: 6, c: 3, up: 0 }, b: { x: 20, y: 6, c: 3, up: 0 }, hw: 5, r: 1 }], () => true, () => 0, () => 0, { c: "#ffffff", foot: "#000000" }), P2 = two.position; for (let i = 0; i < P2.length; i += 3) if (P2[i + 1] > 2.5) assert.ok(-P2[i + 2] < 0 || -P2[i + 2] > 6, `earth in the other road's lane at ${-P2[i + 2]}`); }
{ // a road out of the square and back into it: each end has the width of the scene's road there, and between them no step over 0.5 m
  const loop = [4, 0, 0, 200, 0, 200, 60, 0, 60]; loop.w = 4; loop.soft = true;
  const q = clipRows([loop], [-400, -400, 400, 400], { h: 100, m: [1, 0, 0, 1, 0, 0], ends: [[100, 0, 4, 3], [100, 60, 4, 5.5]] }), w = q.map((r) => r.w), len = q.reduce((n, r) => { for (let i = 3; i < r.length; i += 2) n += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]); return n; }, 0);
  assert.equal(w[0], 3); assert.equal(w.at(-1), 5.5); assert.ok(q.every((r, i) => r.soft && (!i || (Math.abs(r.w - w[i - 1]) <= 0.5 && r[1] === q[i - 1].at(-2) && r[2] === q[i - 1].at(-1))))); assert.ok(Math.abs(len - 260) < 0.01, `${len}`); }
// a piece of 0.3 m left at the square's edge goes on straight at the square's width for 6 m, out of the narrower ones behind it (its round end lay across the square's road); not past a junction; from either end
{ const w = (r, v) => Object.assign(r, { w: v }), H = { h: 100, m: [1, 0, 0, 1, 0, 0], ends: [[100, 0, 4, 6]] }, box = [-400, -400, 400, 400];
  const go = (...more) => clipRows([w([4, 90, 0, 100.3, 0], 2), w([4, 102, 0.1, 100.3, 0], 2), w([4, 102, 0.1, 140, 0], 1.5), ...more], box, H).map((r) => [r.w, ...r.map((v) => +v.toFixed(1))].join(" "));
  assert.deepEqual(go(), ["6 4 100 0 106 0.1", "1.5 4 106 0.1 140 0"]); assert.deepEqual(go([5, 102, 0.1, 102, 30]).slice(0, 2), ["6 4 100 0 102 0.1", "1.5 4 102 0.1 140 0"]);
  assert.deepEqual(clipRows([w([4, 160, 0, 104, 1, 90, 0], 2)], box, H).map((r) => [r.w, ...r.map((v) => +v.toFixed(1))].join(" ")), ["6 4 160 0 105.9 1 100 0"]); }

// out of the square and back into it, one row: each end keeps the square's width there (Ben Tre: the second end's 3 m was drawn at the first one's 5.5 m too), and between them no step over 0.24 m
{ const H = { h: 100, m: [1, 0, 0, 1, 0, 0] }, box = [-400, -400, 400, 400], loop = () => Object.assign([4, 90, 0, 102, 0, 150, 0, 150, 60, 102, 60, 90, 60], { w: 3 });
  for (const [a, b] of [[5.5, 3], [3, 5.5]]) { const o = clipRows([loop()], box, { ...H, ends: [[100, 0, 4, a], [100, 60, 4, b]] }), n = o.length - 1;
    assert.deepEqual([o[0].w, o[0][1], o[0][2], o[n].w, o[n].at(-2), o[n].at(-1)], [a, 100, 0, b, 100, 60]);
    let len = 0; o.forEach((r, k) => { for (let i = 1; i + 3 < r.length; i += 2) len += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]); if (k) { assert.deepEqual(r.slice(1, 3), o[k - 1].slice(-2)); assert.ok(Math.abs(r.w - o[k - 1].w) < 0.24); } }); assert.ok(Math.abs(len - 160) < 1e-6, `${len}`); } }

// plan: own buildings drawn, the context one only fitted; the one in the hole and the ML one on the road dropped
const box = (x0, y0, x1, y1, h = 90) => [h, 1, x0, y0, x1, y0, x1, y1, x0, y1];
const T = {
  z: 12, x: 1, y: 2, half_m: 400, ctx: [3, 1],
  roads: [[4, -440, 0, 440, 0], [3, 0, -440, 0, 440], [6, -100, -100, 100, -100]],
  buildings: [box(40, 4, 60, 14), box(-60, 20, -40, 30), box(200, 10, 220, 20), box(395, 4, 420, 14)],
  buildings_ms: [box(-30, -60, -20, -50, 0), box(70, -2, 80, 6, 0)],
  water: [[-400, 300, -300, 300, -300, 400, -400, 400]], rivers: [], rail: [],
  core: { strings: [], nodes: [-440, 0, 440, 0], ways: [[1, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1]], edges: [[0, 1, 0]], ctrl: [], restrictions: [], signs: [], plates: [] },
};
const p = plan(T, { hole: { h: 75, m: [1, 0, 0, 1, -225, -50] }, clsAt: () => 4 });
assert.equal(p.buildings.length, 2, "own OSM, outside the hole; the neighbour's (ctx) not drawn");
assert.equal(plan(T, { hole: { h: 75, r: 20, m: [1, 0, 0, 1, -225, -50] }, clsAt: () => 4 }).buildings.length, 3, "past the scene's last houses the tile's own stand");
assert.deepEqual(p.ms.map((r) => r[2]), [-30], "the ML footprint on the street dropped, the context one not drawn");
for (const r of p.roads) for (let i = 1; i < r.length; i += 2) {
  assert.ok(Math.abs(r[i]) <= 400 + 1e-9 && Math.abs(r[i + 1]) <= 400 + 1e-9, "drawn roads stay in the tile");
  if (i + 3 < r.length) for (const b of [...p.buildings, ...p.ms]) assert.ok(r[0] > 4 || segPoly([r[i], r[i + 1], r[i + 2], r[i + 3]], b, 2) >= r.w / 2, "no carriageway into a building");
}
{ // what is never to be broken comes with the plan the worker posts (draw.js kept): the outlines of the tile's own rows; a tile without a list says so
  const g = [0, 0, 9, 0, 9, 9], q = packPlan(plan({ ...T, kept: { b: [1], ms: [0], ground: [g] } }, { clsAt: () => 4 })).T.kept; assert.deepEqual(q, [T.buildings[1].slice(2), T.buildings_ms[0].slice(2), g]);
  assert.equal(packPlan(p).T.kept, null); assert.deepEqual(packPlan(plan({ ...T, kept: { b: [], ms: [], ground: [] } })).T.kept, []);
}
{ // an island is a ring in its water: it comes with the plan and is left open in the water that is drawn (whole island towns lay under it, their streets on bridges)
  const { islesOf } = await import("./draw.js"), { polygons } = await import("../geom.js"), I = [-200, -300, 0, -300, 0, -150, -200, -150], q = packPlan(plan({ ...T, water: [[-400, -400, 400, -400, 400, -40, -400, -40]], land: [I, [-20, -44, 20, -44, 20, -36, -20, -36]] }, { clsAt: () => 7 }));
  assert.ok(q.land.length === 2); const f = islesOf(q), area = (o) => { let a = 0; for (let i = 0; i < o.index.length; i += 3) { const [u, v, w] = [0, 1, 2].map((k) => 3 * o.index[i + k]), P = o.position; a += Math.abs((P[v] - P[u]) * (P[w + 2] - P[u + 2]) - (P[w] - P[u]) * (P[v + 2] - P[u + 2])) / 2; } return Math.round(a); };
  assert.equal(area(polygons(q.water, "#336699", 0, () => 0, null, f)), 800 * 360 - 200 * 150); assert.equal(area(polygons([I], "#336699", 0, () => 0, null, () => [I])), 0, "all of it an island: no water");
}
assert.ok(p.trees.length > 10, "land-use trees planted");
for (const [x, y] of [...p.trees, ...p.furniture.trees, ...p.furniture.poles, ...p.furniture.lamps]) {
  assert.ok(p.space.clear(x, y) >= 0.15 && !p.space.hit(x, y, 0.15) && !(x > 150 && x < 300 && y > -25 && y < 125), "props off carriageways, out of buildings and the hole");
}
for (const [x, y] of p.trees) assert.ok(!p.space.wet(x, y), "no tree in water");

// things (osmfull): measured OSM things drawn as their archetype's stand-in, one on the carriageway dropped, a measured
// lamp replaces the illustrative lamps near it, a tree without a species takes the region mix, every thing keeps its nature
const MAP = JSON.parse(readFileSync(new URL("../../../../data/catalog/osm_map.json", import.meta.url)));
const INF = JSON.parse(readFileSync(new URL("../../../../data/catalog/infer.json", import.meta.url)));
assert.equal(standIn(MAP, "flora.tree.palm_coconut").shape, "palm"); assert.equal(standIn(MAP, "prop.shopfront.pharmacy").shape, "shopfront");
assert.equal(standIn(MAP, "prop.power.line:minor_line", "lines").h, 7.5); assert.equal(standIn(MAP, "x.y.z"), null);
const T2 = { ...T, region: "red_river", settlement: "city", things: { arch: ["prop.street.street_lamp", "flora.tree.palm_coconut", "prop.shopfront.pharmacy"],
  pts: [[0, 30, 8, 1.57, 0], [1, 100, 0, 0, 0], [-1, -200, 7, 0, 1], [2, 50, 3.9, 0, 0]], lines: [[-1, 0, -300, 50, -250, 50], [-1, 0, 300, 380, 300, 380]] } };
const p2 = plan(T2, { clsAt: () => 4, rules: { infer: INF, map: MAP } });
const P2 = p2.things.pts;
assert.ok(P2.some((t) => t[0] === "lamp" && t[1] === 30 && t[4] === "measured"), "the OSM lamp");
assert.ok(!P2.some((t) => t[0] === "palm"), "the palm on the carriageway dropped");
assert.equal(p2.stats.dropped.palm, 1);
assert.ok(P2.some((t) => t[1] === -200 && t[5] === null && t[4] === "measured") && p2.stats.rules["species.region"] === 1, "an OSM tree without a species: its place measured, its kind the region's rule at draw");
assert.ok(!P2.some((t) => t[0] === "lamp" && t[4] === "illustrative" && Math.hypot(t[1] - 30, t[2] - 8) < INF.furniture.lamps.near_m), "no illustrative lamp near the mapped one");
assert.ok(P2.filter((t) => t[1] >= -300 && t[1] <= -250 && t[2] === 50).length >= 7, "a tree row: a tree every 7 m");
assert.ok(P2.every((t) => ["measured", "modelled", "illustrative"].includes(t[4])), "every thing keeps its nature");
assert.equal(p2.stats.nature.measured + p2.stats.nature.modelled + p2.stats.nature.illustrative, P2.length);
assert.equal(p2.roofs.tube.ngoi, INF.roof.red_river.tube.ngoi, "the region's roof shares");

// shiftDoc: nodes and inner points move, signs dropped
const sd = shiftDoc({ ...T.core, edges: [[0, 1, 0, 5, 6]], signs: [["P.102", 0, 0, 0, 0, 1]] }, 10, -20);
assert.deepEqual(sd.nodes, [-430, -20, 450, -20]); assert.deepEqual(sd.edges[0], [0, 1, 0, 15, -14]); assert.equal(sd.signs.length, 0);

// context ML footprint overlaps own OSM building in this tile, so it is dropped from p.ms, yet p.space still blocks it (matching neighbor's draw)
{
  const ctxOverlap = box(-40, 20, -25, 35, 0); // overlaps own OSM building box(-60, 20, -40, 30) by edge/region and sits inside grass area (-40..-25, 20..35)
  const Tctx = {
    ...T,
    ctx: [3, 1],
    buildings: [box(40, 4, 60, 14), box(-60, 20, -40, 30)],
    buildings_ms: [box(-30, -60, -20, -50, 0), box(-55, 22, -25, 36, 0)],
  };
  const pc = plan(Tctx, { clsAt: () => 4 });
  assert.ok(!pc.ms.some((r) => r[2] === -55), "context ML footprint is not drawn locally");
  assert.ok(pc.space.hit(-30, 30, 0.2), "context ML footprint remains solid in space against cross-tile trees");
  assert.ok(pc.trees.every(([x, y]) => !(x >= -40 && x <= -25 && y >= 22 && y <= 36)), "no land-use tree planted inside neighbor context ML building");
}
// getTile through a loader
configure({ load: async (x, y) => (x === 1 && y === 2 ? T : null) });
assert.equal((await getTile(1, 2)).x, 1); assert.equal(await getTile(5, 5), null);

// detail/draw.js clearStreetTex / clearFrame + world/ktx2.js releaseTexCpu dispose guard
{
  const WEB = new URL("../../../../", import.meta.url);
  const noop = () => {};
  const gradMock = { addColorStop: noop };
  const ctx2d = () => new Proxy({
    fillStyle: "", strokeStyle: "", lineCap: "", lineJoin: "", lineWidth: 1, font: "", textBaseline: "", textAlign: "", globalAlpha: 1, globalCompositeOperation: "source-over",
    measureText: () => ({ width: 10 }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => gradMock,
    createRadialGradient: () => gradMock,
  }, { get: (t, k) => (k in t ? t[k] : noop) });
  globalThis.devicePixelRatio ??= 1;
  globalThis.document = {
    baseURI: WEB.href,
    createElement: () => ({ width: 64, height: 64, getContext: ctx2d, addEventListener: noop }),
  };
  globalThis.fetch = async (u) => {
    try {
      const b = readFileSync(new URL(u, WEB.href));
      return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
    } catch {
      return { ok: false, status: 404 };
    }
  };

  const { CompressedArrayTexture, CompressedTexture, DataTexture, Scene, Texture } = await import("../../../vendor/three/three.module.js");
  const { createDetail } = await import("./draw.js");
  const { releaseTexCpu, setKtxRenderer } = await import("../world/ktx2.js");

  const streetTexObj = {
    walk: { map: new Texture(), normalMap: new Texture() },
    road: { map: new Texture(), normalMap: new Texture() },
  };
  configure({ base: WEB.href, fetch: globalThis.fetch, load: async (x, y) => ({ ...T, x, y }) });
  const root = new Scene();
  const det = createDetail({
    root,
    ground: () => [0, 10],
    clsAt: async () => 4,
    frame: () => ({ x: 1, y: 2 }),
    frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }),
    half: () => 0,
    ends: () => [],
    streetTex: () => streetTexObj,
  });
  det.update(1.5, 2.5, "walk");
  for (let i = 0; i < 60 && det.stats.drawn === 0; i++) {
    await new Promise((r) => setTimeout(r, 20));
    det.update(1.5, 2.5, "walk");
  }
  assert.ok(det.count > 0 && det.stats.drawn > 0, "detail built street tile");
  const streetMats = new Set();
  det.root.traverse((o) => {
    if (o.isMesh && (o.material?.map === streetTexObj.walk.map || o.material?.map === streetTexObj.road.map)) streetMats.add(o.material);
  });
  assert.equal(streetMats.size, 2, "walk and road materials bind world streetTex maps");

  det.clearStreetTex();
  for (const m of streetMats) {
    assert.equal(m.map, null, "clearStreetTex clears map");
    assert.equal(m.normalMap, null, "clearStreetTex clears normalMap");
  }

  det.update(1.5, 2.5, "walk");
  assert.ok([...streetMats].every((m) => m.map !== null), "update re-binds streetTex");
  det.clearFrame();
  assert.equal(det.count, 0, "clearFrame drops all tiles");
  assert.equal(det.stats.tiles, 0, "clearFrame resets tile count");
  assert.equal(det.root.children.length, 0, "clearFrame removes all tile groups");
  for (const m of streetMats) {
    assert.equal(m.map, null, "clearFrame clears streetTex map");
    assert.equal(m.normalMap, null, "clearFrame clears streetTex normalMap");
  }
  det.dispose();

  // the ground of the next country tile is not there yet (a slow computer): this tile lies level to its very edge, not down to 0 there and its streets heaved up; and who asks for the
  // surface while it is being made does not leave his own for good (on 2026-12-27 TP.HCM had streets 9 m up in the air at (-2400, -590))
  {
    const lies = async (seam, ask) => {
      const d2 = createDetail({ root: new Scene(), ground: (X, Y) => (X >= 600 || Y <= -400 ? seam : [10, 10]), clsAt: async () => 4, frame: () => ({ x: 1, y: 2 }), frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }), half: () => 0, ends: () => [] });
      const f0 = performance.now, n0 = f0.bind(performance); let k = 0; if (ask) performance.now = () => n0() + (k += 30); // (one step a slice)
      const pts = []; for (let x = 401; x < 600; x += 7) for (let y = -399; y < 0; y += 13) pts.push([x, y]);
      try { for (let i = 0; i < 400 && !(d2.stats.drawn >= 1); i++) { d2.update(1.5, 2.5, "walk"); if (ask) d2.surface(...pts[0]); await new Promise((r) => setTimeout(r, 5)); if (ask) for (const p of pts) d2.surface(...p); } } finally { performance.now = f0; }
      assert.ok(d2.stats.drawn >= 1, "drawn"); const h = pts.map(([x, y]) => d2.surface(x, y)); d2.dispose(); return h;
    };
    const right = await lies([10, 10], false); assert.ok(right.every((h) => h > 9.5 && h < 11));
    assert.deepEqual(await lies(null, false), right, "the next country tile is not there"); assert.deepEqual(await lies([10, 10], true), right, "asked in the middle of the steps");
  }

  { // the first read of a street tile, and of the tiles' manifest, is lost on the way: asked for again, no hole of 800 m for the session
    const st0 = globalThis.setTimeout, w0 = console.warn, f0 = globalThis.fetch; let man = 1, tile = 1; globalThis.setTimeout = (f, ms, ...a) => st0(f, ms > 2000 ? ms / 200 : ms, ...a); console.warn = () => {};
    configure({ base: WEB.href, fetch: async (u) => { if (String(u).endsWith("game/streets.json") && man-- > 0) throw new TypeError("network"); return f0(u); }, load: async (x, y) => { if (tile-- > 0) throw new TypeError("network"); return { ...T, x, y }; } });
    const d2 = createDetail({ root: new Scene(), ground: () => [10, 10], clsAt: async () => 4, frame: () => ({ x: 1, y: 2 }), frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }), half: () => 0, ends: () => [] });
    for (let i = 0; i < 1200 && !d2.whole(0, 0, 8, 8); i++) { d2.update(1.5, 2.5, "walk"); await new Promise((r) => st0(r, 5)); }
    assert.ok(d2.stats.drawn >= 1 && man < 0 && tile < 0); assert.ok(d2.whole(0, 0, 8, 8), "every tile stands"); d2.dispose(); globalThis.setTimeout = st0; console.warn = w0; configure({ base: WEB.href, fetch: f0, load: async (x, y) => ({ ...T, x, y }) });
  }

  // releaseTexCpu dispose guard zeroes version on CPU-released compressed textures
  const ct = new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  ct.needsUpdate = true;
  assert.ok(ct.version > 0);
  releaseTexCpu(ct);
  ct.onUpdate();
  assert.equal(ct.mipmaps.length, 0, "releaseTexCpu empties compressed mipmaps");
  assert.ok(ct.version > 0, "version stays > 0 until disposed");
  ct.dispose();
  assert.equal(ct.version, 0, "dispose resets version to 0 when compressed mipmaps were released");

  const cat = new CompressedArrayTexture([{ data: new Uint8Array(32), width: 4, height: 4 }], 4, 4, 2);
  cat.needsUpdate = true;
  releaseTexCpu(cat);
  cat.onUpdate();
  assert.equal(cat.mipmaps.length, 0);
  cat.dispose();
  assert.equal(cat.version, 0, "dispose resets version to 0 on CompressedArrayTexture");

  { // with a renderer: an emptied one is not uploaded again by the next renderer (after a lost context)
    setKtxRenderer({ isWebGLRenderer: true }); const c = new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
    c.needsUpdate = true; releaseTexCpu(c); c.onUpdate(); assert.equal(c.version, 0, "nothing left to upload"); setKtxRenderer(null);
  }

  const dt = new DataTexture(new Uint8Array(16), 2, 2);
  dt.needsUpdate = true;
  releaseTexCpu(dt);
  dt.onUpdate();
  assert.equal(dt.image.data, null, "DataTexture releases CPU pixel buffer on upload");
  assert.equal(dt.image.width, 2);
  assert.equal(dt.image.height, 2);
  dt.dispose();
}
console.log("detail tests passed");

// a tile read once is not asked of the archive again when it has left the parsed ones
{
  const src = await import("node:fs").then((f) => f.readFileSync(new URL("./archive.js", import.meta.url), "utf8"));
  const body = src.slice(src.indexOf("const KEEP"), src.indexOf("/** The tile x, y")).replaceAll("export const", "const");
  let asked = 0; const E = () => ({ fetch: async (u, o) => { asked++; const [a, b] = o.headers.Range.slice(6).split("-").map(Number); return { status: 206, arrayBuffer: async () => new ArrayBuffer(b - a + 1) }; } });
  const read = new Function("E", `${body}; return read;`)(E);
  await read("u", 0, 1000); await read("u", 0, 1000); assert.equal(asked, 1);
  await read("u", 5e6, 5e6); await read("u", 1e7, 5e6); await read("u", 0, 1000); assert.equal(asked, 4); // (over KEEP: the oldest went)
}
{ // a slow machine's rare slots are longer: a street tile of 400 steps stands within a minute though a slot comes only every 600 ms
  const { sliceOf, SLICE_MS } = await import("./draw.js"); assert.equal(sliceOf(16), SLICE_MS); assert.equal(sliceOf(600), 60); assert.equal(sliceOf(5000), 500); assert.equal(sliceOf(500, true), 60); assert.ok(sliceOf(100, true) > 30); assert.equal(sliceOf(5, true), SLICE_MS);
}
{ // an island that the country's cells take for water has the trees of the land beside it, inside its own shore alone
  const T = { x: 5, y: 5, z: 12, half_m: 400, roads: [], buildings: [], water: [[-400, -400, 200, -400, 200, 400, -400, 400]], land: [[-300, -100, -100, -100, -100, 100, -300, 100]] };
  const p = plan(T, { clsAt: (x) => (x > 200 ? 4 : 1) }), on = p.trees.filter(([x]) => x < 200);
  assert.ok(on.length > 40 && on.every(([x, y]) => x > -300 && x < -100 && Math.abs(y) < 100), on.length);
  assert.equal(plan({ ...T, land: [] }, { clsAt: (x) => (x > 200 ? 4 : 1) }).trees.filter(([x]) => x < 200).length, 0);
}
{ // a tree on the list of those in a house of the next square is left out, it alone, from the woods and from what is drawn
  const T = { x: 5, y: 5, z: 12, half_m: 400, roads: [], buildings: [], cover: [[2, [-400, -400, 400, -400, 400, 400, -400, 400]]] }, o = { clsAt: () => 6 }, all = plan(T, o), [u, v] = all.trees[7], at = [Math.round(u), Math.round(v)], hit = ([x, y]) => Math.round(x) === at[0] && Math.round(y) === at[1];
  const less = plan({ ...T, bare: at }, o); assert.ok(all.things.pts.some((t) => hit(t.slice(1))) && !less.things.pts.some((t) => hit(t.slice(1))));
  assert.deepEqual(less.trees, all.trees.filter((t) => !hit(t))); assert.ok(all.trees.length - less.trees.length >= 1);
  const { readFileSync } = await import("node:fs"), D = (n) => JSON.parse(readFileSync(new URL(`../../../../data/game/${n}.json`, import.meta.url), "utf8"));
  assert.equal(D("tree_gaps").archive, D("streets").archive.file, "a new streets archive: count the trees in houses again (tree_gaps.json)");
}
{ // a wood of the country's own goes on in the square as the country draws it; by a road and round a house the square plants its own
  const T = { x: 5, y: 5, z: 12, half_m: 400, roads: [[4, -400, 0, 400, 0]], buildings: [[10, 10, 200, 200, 220, 200, 220, 220, 200, 220]], paths: [[2, -200, 390, -200, 100]] }, p = plan(T, { clsAt: () => 4 }), at = (x, y) => p.wild[Math.floor((400 - y) / 25) * 32 + Math.floor((x + 400) / 25)];
  assert.ok(at(-300, 300) && !at(-300, 5) && !at(210, 210) && !at(-198, 250)); assert.ok(p.trees.length > 20 && p.trees.every(([x, y]) => !at(x, y)), p.trees.length); assert.equal(plan(T, {}).wild, null);
}
{ // nothing is planted in a house of the next square that reaches over the edge, though this square's fit trims a strip off its copy for a street (seven trees stood in the strip)
  const hall = [60, 5, 300, -60, 470, -60, 470, 60, 300, 60], p = plan({ x: 5, y: 5, z: 12, half_m: 400, roads: [[2, 310, -200, 310, -40]], buildings: [], buildings_ms: [hall], ctx: [0, 0] }, { clsAt: () => 4 });
  const free = p.wild.filter((q) => q === 255).length; // (a clump of 16 crowns of the country's canopy on each: this square bore 1,621 trees of its own, 1,600 of them where these stand now)
  assert.ok(p.trees.length + free > 900 && p.trees.length >= 21 && !p.trees.some(([x, y]) => x > 301 && Math.abs(y) < 59), `${p.trees.length} trees, ${free} clumps`);
  for (let j = 14; j < 18; j++) for (let i = 28; i < 32; i++) assert.notEqual(p.wild[j * 32 + i], 255, "nor does the country's canopy");
}
{ // the trees sown by the ground's kind are no mapped ones: the map's crowns stand between them
  const { knownTrees } = await import("./groundpaint.js"), p = { trees: [[1, 2, 2]], things: { pts: [["tree_street", 1, 2], ["tree_street", 5, 6], ["pole", 7, 8]] } };
  assert.deepEqual(knownTrees(p, ["tree_street"]), [[5, 6]]);
}
{ // the country's forest cells beside a mapped wood bear trees as it does, thinning out from 150 to 250 m; a town's cells and a forest far from any mapped wood none
  const { besideWood } = await import("./groundpaint.js"), cells = Array(64).fill(4); cells[7] = 7;
  const at = besideWood({ cover: [[2, [-400, -400, -300, -400, -300, 400, -400, 400]]], cells }, 400), close = (v, w) => assert.ok(Math.abs(v - w) < 1e-3, `${v} ${w}`);
  close(at(-200, 0), 0.85); close(at(-100, 0), 0.425); close(at(100, 0), 0);
  close(besideWood({ cover: [[2, [300, 300, 310, 300, 310, 310]]], cells }, 400)(350, 350), 0); assert.equal(besideWood({ cover: [], cells }, 400), null);
}
{ // shrubland, the country's cells of it and a mapped one, bears low bushes, a mapped park and what is not free none; an island the cells take for water is what the land nearest to it is, a rock alone in the bay shrub
  const { besideWood, bushes, landAt } = await import("./groundpaint.js"), cells = Array(64).fill(7), sq = (x, y, w) => [x, y, x + w, y, x + w, y + w, x, y + w]; for (let i = 0; i < 64; i++) if (i % 8 < 4) cells[i] = 5;
  const B = bushes({ cover: [[0, sq(-200, -200, 200)], [11, sq(200, 200, 100)]], cells }, 400, 3, (x) => x > -300); // (KINDS: 0 a park, 11 scrub)
  assert.ok(B.length > 300 && B.some(([x]) => x > 0) && B.every(([x, y, s]) => x > -300 && s < 5 && (x < 0 ? !(x > -200 && y > -200 && y < 0) : x > 200 && x < 300 && y > 200 && y < 300)), B.length);
  assert.deepEqual(B, bushes({ cover: [[0, sq(-200, -200, 200)], [11, sq(200, 200, 100)]], cells }, 400, 3, (x) => x > -300));
  const sea = Array(64).fill(0), isles = { dry: [sq(0, 0, 150)] }; assert.equal(landAt({ cells: sea, isles }, 400)(50, 50), 5); assert.equal(landAt({ cells: sea, isles }, 400)(-50, 50), 0);
  sea[0] = 4; assert.equal(landAt({ cells: sea, isles }, 400)(50, 50), 4); assert.ok(besideWood({ cover: [], cells: sea, isles }, 400)(50, 50) > 0.8 && besideWood({ cover: [], cells: sea, isles }, 400)(-50, 50) === 0);
  const { parkTrees } = await import("./groundpaint.js"); assert.ok(parkTrees([], 400, 1, () => true, [], besideWood({ cover: [], cells: sea, isles }, 400)).length > 150); // (an island in a square with no mapped ground at all)
}
{ // a mapped wood in a town's cells bears trees, all of them in it
  const t = plan({ x: 5, y: 5, z: 12, half_m: 400, roads: [], buildings: [], cover: [[2, [-200, -200, 0, -200, 0, 0, -200, 0]]] }, { clsAt: () => 7 }).trees.filter((q) => q[2] === 2);
  assert.ok(t.length > 60 && t.every(([x, y]) => x > -200 && x < 0 && y > -200 && y < 0), t.length);
}
{ // a square whole on a river island is land, one whole in a lake on that island is water
  const { ownWater } = await import("./tiles.js"), F = [-440, -440, 440, -440, 440, 440, -440, 440], P = [0, 0, 50, 0, 50, 50, 0, 50], n = (w, l, rivers) => { const q = ownWater({ water: w, land: l, rivers }, 400); return [q.water.length, q.land.length]; };
  assert.deepEqual(n([F, P], [F]), [1, 1]); assert.deepEqual(n([F], [F], [[8, 0, 0, 9, 9]]), [0, 0]); assert.deepEqual(n([F, F], [F]), [2, 1]); assert.deepEqual(n([F], [P]), [1, 1]); assert.deepEqual(n([F], []), [1, 0]);
}
{ // a square wholly on a river's island: the river and the island cut to it are the same ring, and it is land; one wholly in the lake on such an island is water
  const Q = [-440, -440, 440, -440, 440, 440, -440, 440], T = { x: 5, y: 5, z: 12, half_m: 400, roads: [], buildings: [], water: [Q, [-50, -50, 50, -50, 50, 50, -50, 50]], land: [Q] }, at = (t) => plan(t, { clsAt: () => 4 });
  const p = at(T); assert.equal(p.water.length, 1); assert.equal(p.land.length, 1); assert.ok(!p.space.wet(200, 200) && p.space.wet(0, 0) && p.wild.filter((q) => q === 255).length > 500 && p.wild.includes(64));
  assert.ok(at({ ...T, water: [Q, Q] }).space.wet(200, 200) && at({ ...T, land: [] }).space.wet(200, 200));
}
{ // an island in the sea stands dry and planted by its outline (web/data/islands2d.json); a pond on it stays water
  const { islesOf } = await import("./draw.js"), T = { x: 5, y: 5, z: 12, half_m: 400, roads: [], buildings: [], coast: [[-300, -300, -300, 300, 100, 300, 100, -300]], water: [[-50, -50, 50, -50, 50, 50, -50, 50]] };
  const p = packPlan(plan(T, { clsAt: (x) => (x < -300 ? 4 : 0) })), on = p.trees.filter(([x]) => x > -300);
  assert.ok(on.length > 100 && on.every(([x, y]) => x < 100 && Math.abs(y) < 300 && !(Math.abs(x) < 50 && Math.abs(y) < 50)), on.length);
  const I = islesOf(p); assert.equal(I.rings.length, 0); assert.equal(I(p.water[0]).length, 0); assert.equal(I.dry.length, 1);
}
{ // by the sea: the sea mapped as an area is left to the country's ground, a pond stays; no tree stands in it
  const { ashore } = await import("./draw.js"), sq = (x, y, w) => [x, y, x + w, y, x + w, y + w, x, y + w], p = { half: 400, water: [sq(-50, -400, 450), sq(-300, 0, 100)], trees: [[-100, 0, 1], [100, 0, 1]], life: Float32Array.from([-100, 0, 4, 1, 5, 100, 0, 4, 1, 5]), things: { pts: [["lamp", 100, 0, 0, "measured"], ["lamp", 100, 0, 0, "illustrative"]] } };
  ashore(p, (u) => u > 0); assert.deepEqual([p.inland.length, p.inland[0][0], p.trees.length, p.life.length, p.things.pts.length], [1, -300, 1, 5, 1]);
}
{ // the heights of roads and bridges belong to the streets' archive the game reads (last here, so that it hides nothing above). Roads' heights made for another are left out without a word (archive.js getHeights), bridges' are laid all the same
  const { readFileSync } = await import("node:fs"), D = (n) => JSON.parse(readFileSync(new URL(`../../../../data/game/${n}.json`, import.meta.url), "utf8")), S = D("streets");
  const of = { "streets.json heights": S.heights?.of, "rail_decks.json": D("rail_decks").archive, "street_decks.json": D("street_decks").archive };
  assert.deepEqual(Object.entries(of).filter(([, a]) => a !== S.archive.file), [], `heights made for another archive than ${S.archive.file}: put the archive they name in, or make them anew`);
}
{ // a square's pavement past its own side: a slab wholly past it on the next square's lanes goes; one beside them, or over the side, stays
  const { ownSide } = await import("./draw.js"), slab = (y) => [[0, y], [3, y], [0, y + 5]].flatMap(([a, b]) => [a, 0, -b]);
  const b = { position: new Float32Array([...slab(397), ...slab(404), ...slab(-410), ...slab(0)]), index: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) };
  assert.deepEqual([...ownSide(b, 400, (x, y) => y > 0).index], [0, 1, 2, 6, 7, 8, 9, 10, 11]);
  // half on a lane: what lies beside it stays, to the half metre, with its corners' values between
  const h = ownSide({ ...b, uv: new Float32Array(24) }, 400, (x, y) => y > 0 && x < 1.5), at = (i) => [h.position[3 * i], -h.position[3 * i + 2]], area = (v) => Math.abs((v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[2][0] - v[0][0]) * (v[1][1] - v[0][1])) / 2;
  let m2 = 0; for (let i = 0; i < h.index.length; i += 3) { const v = [0, 1, 2].map((d) => at(h.index[i + d])); if (v.every((c) => c[1] >= 404)) m2 += area(v); }
  assert.ok(m2 > 1.87 && m2 < 2.8, m2); /* (7.5 m² in all, 1.875 beside the lane) */ assert.equal(h.uv.length / 2, h.position.length / 3);
}
