// G5d seamless world: the stream's rings and fades, the travel journal's data (the 2D notebook's), region-cell rooms,
// the walking speeds. Run: node web/js/ext/game/world.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as ST from "./stream.js";
import * as J from "./journal.js";
import { WALK, RUN, charFor, lookChar, paceOf } from "./live.js";
import { cellOf, cellCentre } from "./net.js";
import * as P from "../../../../worker/presence.js";
import { registered } from "./registry.js";

// walking: brisk 2.5 m/s, running 5 m/s (3D-4); the gait follows the speed, feet planted (chars.js gaitClip)
assert.equal(WALK, 4.7); assert.equal(RUN, 9.3);
// stream: fades never pop, the cover is selected again after moving or switching how one travels
assert.equal(ST.fadeAt(0, null, 0), 0); assert.equal(ST.fadeAt(0, null, ST.FADE), 1); assert.ok(ST.fadeAt(0, null, ST.FADE / 2) > 0.4);
assert.equal(ST.fadeAt(0, 10, 10), 1); assert.ok(ST.fadeAt(0, 10, 10 + ST.FADE) < 1e-9);
assert.ok(ST.needSelect(null, 0, 0, 0, "walk"));
const last = { x: 0, y: 0, at: 0, how: "walk" };
assert.ok(!ST.needSelect(last, 1, 1, 100, "walk"), "walking: by distance only");
assert.ok(ST.needSelect(last, 5, 0, 1, "walk")); assert.ok(ST.needSelect(last, 0, 0, 1, "fast"), "a new way of travel");
// a tile rebuilt three times: only the newest copy lives (no twin of key#n left alive at a seam, loop3d)
{ const T = new Map(), put = (n) => { T.set(ST.twinKey(T, "9/1/2", n, n), { key: "9/1/2", died: null }); if (n === 3) T.delete("9/1/2"); }; // (the first fades out meanwhile)
  for (const n of [1, 2, 3, 4]) put(n);
  assert.equal([...T.values()].filter((v) => v.died == null).length, 1); }
// the sidewalk crowd's kinds come from the catalog (spawn.json slots.person.walker → life3d.js → systems/walkers.js): every
// one a person archetype with a kit walker model, so a new walker is a catalog entry, not a renderer list (loop3d)
{ const sl = JSON.parse(readFileSync(new URL("../../../data/catalog/spawn.json", import.meta.url))).slots.person.walker, P = JSON.parse(readFileSync(new URL("../../../data/catalog/person.json", import.meta.url)));
  const byId = new Map((Array.isArray(P) ? P : P.archetypes).map((a) => [a.id, a]));
  assert.ok(sl.prefixes.length >= 20 && sl.prefixes.every((id) => /^walker_/.test(byId.get(id)?.visual?.lod_far ?? byId.get(id)?.visual?.model ?? "")), "walker slot: catalog walkers only"); }
// the stream's tile systems (systems/tile-*.js, loaded by stream.js through the generated systems/index.js), by order
assert.deepEqual(registered("tile").map((e) => [e.id, e.order]), [["ground", 10], ["lines", 20], ["life", 30], ["trees", 40], ["houses", 50]]);
assert.ok(registered("tile").every((e) => typeof e.build === "function"));
assert.equal(ST.ringFor("walk"), ST.RINGS.desk); assert.equal(ST.ringFor("fast"), ST.RINGS.fast); assert.equal(ST.ringFor("air"), ST.RINGS.air);
const sg = ST.stripGeo([[[[0, 0, 0], [10, 0, 0], [20, 0, 5]], 4, 0]]).attributes.normal.array;
assert.ok(sg[1] > 0.99 && sg[4] > 0.99, "a strip (road, rail, river) faces up: not culled");
for (const r of Object.values(ST.RINGS)) assert.ok(r.far > r.split5 && r.split5 >= r.split7);

// journal: kept small, only https sources, only a persona's game name and province, photos evicted oldest first
const j = J.loadJ(null);
assert.ok(J.addItem(j, { kind: "dish", id: "d1", name: "Phở", url: "https://vi.wikipedia.org/wiki/Ph%E1%BB%9F" }, "hn"));
assert.ok(!J.addItem(j, { kind: "dish", id: "d1", name: "Phở" }, "hn"), "once");
assert.ok(!J.addItem(j, { kind: "weapon", id: "x" }, "hn"), "known kinds only");
J.addItem(j, { kind: "craft", id: "c1", name: "Gốm", url: "javascript:alert(1)" }, "hn");
assert.equal(j.items.c1.url, null, "no script urls");
assert.ok(J.addPerson(j, { id: "hn:3", name: "Lan", province: "HN", age: 40, job: "teacher", look: 5 }, "hn"));
assert.deepEqual(Object.keys(j.people["hn:3"]).sort(), ["at", "city", "name", "province"], "no age, job or look");
assert.ok(!J.addPhoto(j, { src: "data:image/png;base64,AA" }), "jpeg only");
for (let i = 0; i < J.MAX_PHOTOS + 3; i++) J.addPhoto(j, { src: "data:image/jpeg;base64,AA" + i, city: "hn", place: "x" });
assert.equal(j.photos.length, J.MAX_PHOTOS); assert.ok(j.photos[0].src.endsWith("A3"));
const n = J.counts(j, { "city:hn": 1, "ps:x": 1 });
assert.deepEqual([n.cities, n.stamps, n.dishes, n.people, n.photos], [1, 1, 1, 1, J.MAX_PHOTOS]);
let cap = 3; const full = { setItem() { if (j.photos.length > cap) throw new Error("quota"); }, getItem: () => null };
assert.ok(J.saveJ(full, j)); assert.equal(j.photos.length, cap, "storage full: the oldest photos go first");

// presence by region cell: the client and the Worker agree; every scene's cell is a valid room; positions fit
const man = JSON.parse(readFileSync(new URL("../../../data/game/manifest.json", import.meta.url), "utf8"));
for (const c of man.cities) {
  const k = cellOf(c.map.x, c.map.y);
  assert.equal(k, P.cellOf(c.map.x, c.map.y)); assert.ok(P.isRoom(k) && P.parseRoom(k + "~2"), k);
  const [cx, cy] = cellCentre(c.map.x, c.map.y), ox = (c.map.x - cx) * 200, oy = (cy - c.map.y) * 200;
  for (const s of [-1, 1]) assert.ok(P.parseClient(JSON.stringify({ t: "pos", x: ox + s * c.half_m, y: oy + s * c.half_m, r: 0 })), `${c.id}: a corner of the scene fits`);
}
assert.ok(!P.isRoom("c100-1") && !P.isRoom("evil") && P.isRoom("hcm"));
assert.equal(new Set(man.cities.map((c) => cellOf(c.map.x, c.map.y))).size < man.cities.length, true, "nearby scenes share a room");

// the player's and the locals' figures
assert.equal(charFor({ group: "child" }), "child"); assert.equal(charFor({ group: "adult", job: "farmer" }), "farmer");
assert.ok(lookChar("021050").id);
{ // the whole look code reaches the rigged figure: hair, hat, skin tone, build (dialog choices)
  const lc = lookChar("112031");
  assert.equal(lc.id, "farmer_f"); assert.equal(lc.hair, "long"); assert.equal(lc.hat, "hat_helmet"); assert.equal(lc.skin, "#f1c9a5"); assert.equal(lc.build, 1);
  assert.equal(lookChar("200000").hat, null);
}
console.log(`world (G5d) ok: ${man.cities.length} scenes in ${new Set(man.cities.map((c) => cellOf(c.map.x, c.map.y))).size} cells`);

// J9 Hoàng Sa (occupier_built): no locals, traffic or parked vehicles among the structures built under the occupation
{
  const { createLive } = await import("./live.js");
  const live = createLive({ px: 0, py: 0 });
  const boom = () => { throw new Error("no street life on an occupier_built scene"); };
  await live.onWorld({ cutCrowd: boom, setTraffic: boom, scene: {} }, { id: "hoang-sa", occupier_built: true, occupied_since: 1974, roads: [[1, 0, 0, 100, 0]] });
  assert.deepEqual(live.stats(), { agents: 0, parked: 0, members: 0, skinned: 0 });
  assert.equal(live.parked.length, 0);
  const vi = readFileSync(new URL("../../i18n/vi-game.js", import.meta.url), "utf8");
  assert.ok(vi.includes(`"Vietnam's sovereignty. The structures on the island were built by a foreign force during the occupation (since {year}).": "Chủ quyền Việt Nam. Các công trình trên đảo do nước ngoài xây dựng trong thời gian chiếm đóng (từ {year})."`), "the note, en and vi");
  const src = ["./world.js", ...readdirSync(new URL("./systems/", import.meta.url)).map((f) => `./systems/${f}`)].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n"); // (the world and its systems)
  for (const s of ["LOCAL_V = occ ? 0", "vehicles = occ ? []", "crowd = occ ? []", "stalls = occ ? []", "boats = occ ? []", "kind: \"occupied\"", "if (occ) F.poles.length = F.lamps.length = 0"]) assert.ok(src.includes(s), s);
  const md = readFileSync(new URL("./mode.js", import.meta.url), "utf8"); // the plain note line leads with the sovereignty note (owner 2026-12-08)
  assert.ok(md.includes('(C.occupied_since ? `<b>${esc(this.occupiedNote())}</b> · ` : "")'));
}
// the elder walks at most 1.6 m/s and never runs (walk_old is a 0.7 m/s stoop); everyone else WALK / RUN
assert.deepEqual(paceOf("elder"), [1.6, 1.6]); assert.deepEqual(paceOf("man"), [WALK, RUN]);
// one occupancy of the ground (world/place.js, loop3d): the shop-front bodies are the catalog's true_m; a body's discs
// cover its length; a disc in another owner's ground is a hit, its own owner's after set() replaces is not
{ const PL = await import("./world/place.js"), cat = (d) => new Map(JSON.parse(readFileSync(new URL(`../../../data/catalog/${d}.json`, import.meta.url))).archetypes.map((a) => [a.visual?.model, a.visual?.scale?.true_m]));
  const C = new Map([...cat("prop"), ...cat("vehicle")]), alias = { moto_park_scooter: "veh_scooter", moto_park_underbone: "veh_underbone" };
  for (const [name, [W, L]] of Object.entries(PL.FRONT_BODY)) { const t = C.get(alias[name] || name); assert.ok(t && Math.abs(t[0] - W) < 0.01 && Math.abs(t[2] - L) < 0.01, `${name}: FRONT_BODY ${W} x ${L} vs catalog ${t}`); }
  const b = PL.bodyDiscs(0, 0, 0, 1.9, 4.6); assert.ok(b.length === 3 && Math.abs(b[2][0] + b[2][2] - 2.3) < 1e-9 && b.every((d) => d[1] === 0), "a car's discs run along its heading, end to end");
  const o = PL.occupancy(); o.set("street", [[0, 0, 0.35]]); o.set("parked", PL.bodyDiscs(1.5, 0, Math.PI / 2, 0.7, 2));
  assert.equal(o.hit(0.5, 0, 0.3), "street"); assert.equal(o.hit(1.5, 0.9, 0.3), "parked"); assert.equal(o.hit(3, 3, 0.3), null);
  o.set("parked", []); assert.equal(o.hit(1.5, 0.9, 0.3), null, "set() replaces the owner's ground"); }
// a junction's plate post names every street that meets there (world/signs.js crossing, the owner's park report)
{ const { crossing } = await import("./world/signs.js"), e = (id, a, b, name, pts) => ({ id, a, b, name, cls: 3, pts: Float64Array.from(pts) });
  const core = { nodes: [{ x: 0, y: 0, e: [0, 1, 2] }, { x: 50, y: 0, e: [0] }, { x: -50, y: 0, e: [1] }, { x: 0, y: 50, e: [2] }], edges: [e(0, 0, 1, "Hàng Bài", [0, 0, 50, 0]), e(1, 2, 0, "Hàng Bài", [-50, 0, 0, 0]), e(2, 0, 3, "Tràng Tiền", [0, 0, 0, 50])] };
  assert.deepEqual(crossing(core, 1, 1, "Hàng Bài"), [["Tràng Tiền", 0, 1]]); assert.deepEqual(crossing(core, 30, 30, "Hàng Bài"), []); }
// M2-B 3D lightboxes, detailed AC units, Vietnamese shopfront clutter & shader chunks (world/clutter.js)
{ const noop = () => {}, ctx = { fillStyle: "", strokeStyle: "", lineWidth: 0, font: "", textAlign: "", textBaseline: "", fillRect: noop, strokeRect: noop, fillText: noop, measureText: () => ({ width: 20 }) };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const { streetClutter } = await import("./world/clutter.js");
    const { ShaderLib } = await import("../../vendor/three/three.module.js");
    for (const frag of ["#include <common>", "#include <map_fragment>", "#include <emissivemap_fragment>"]) assert.ok(ShaderLib.lambert.fragmentShader.includes(frag), `lambert frag ${frag}`);
    for (const vert of ["#include <common>", "#include <uv_vertex>"]) assert.ok(ShaderLib.lambert.vertexShader.includes(vert), `lambert vert ${vert}`);
    const cl = streetClutter({ cap: 32 });
    assert.ok(cl.meshes.length >= 10, "3D lightbox, brackets, AC, laundry, tarp, bougainvillea, gate, altar+glow, umbrella");
    cl.reset();
    cl.sign(0, 3, 0, 0, 3.2, 0.8, false, 1);
    cl.sign(1, 3, 0.5, Math.PI / 2, 0.6, 2.3, true, 2);
    cl.sign(1, 3, 0.48, -Math.PI / 2, 0.6, 2.3, true, 2);
    cl.ac(0, 5, 0, 0, 3);
    cl.laundry(0, 6, 0, 0, 4);
    cl.tarp(0, 2.8, 0, 0, 3.2, 1.4, 5);
    cl.bougainvillea(0, 4.5, 0, 0, 1.8, 2.2, 6);
    cl.gate(0, 0, 0, 0, 3.2, 2.9, 7);
    cl.altar(0.8, 0, 0.25, 0);
    cl.umbrella(1.2, 0, 1.6, 0, 8);
    cl.flush();
    assert.deepEqual(cl.meshes.map((m) => m.count), [3, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    cl.night(1);
    assert.ok(cl.meshes[0].material.emissiveIntensity > 0.8 && cl.meshes[8].material.emissiveIntensity > 1.2);
    assert.ok(cl.meshes[0].geometry.getAttribute("aFace"), "3D lightbox separates acrylic face from metal frame");
    cl.dispose();
  } finally { globalThis.document = prevDoc; }
}
// QCVN 41:2019 sign coverage/kerb clearance (world/spots.js), road markings + painted kerbs (geom.js), and valid GLSL smoothstep (lmdraw.js)
{
  const { signModel, signFace, signSpots } = await import("./world/spots.js");
  const { createSpace, lanesOn, PAVE } = await import("../../core/space.js");
  const { markings, zebras } = await import("./geom.js");
  assert.equal(signModel({ code: "P.102", group: "prohibition" }), "sign_noentry");
  assert.equal(signModel({ code: "R.122", group: "mandatory" }), "sign_prohibit");
  assert.equal(signModel({ code: "DP.135", group: "end of prohibition" }), "sign_prohibit");
  assert.equal(signFace({ code: "P.127", value: "50" }), "#v50");
  assert.equal(signFace({ code: "R.122" }), "#stop");
  assert.equal(signFace({ code: "P.130" }), "#P.130");
  assert.equal(signFace({ code: "DP.135" }), "#DP.135");
  assert.equal(signFace({ code: "W.208" }), null, "baked GLB warning/mandatory models keep face slots free");

  const sp = createSpace({ buildings: [], water: [], rivers: [], land: [] }, { roads: [[1, -80, 0, 80, 0], [2, 0, -80, 0, 80]] });
  const spots = signSpots({
    nodes: [{ x: 0, y: 0, e: [] }],
    edges: [],
    plates: [],
    signs: [
      { code: "P.127", value: "50", group: "prohibition", x: 30, y: -3.5, h: 0, src: 1 },
      { code: "P.130", value: null, group: "prohibition", x: 30.2, y: -3.5, h: 0, src: 1 }, // overlaps P.127 -> deduplicated/shifted
      { code: "P.102", value: null, group: "prohibition", x: -30, y: 0, h: 0, src: 0 },
    ],
  }, sp);
  assert.ok(spots.length >= 2 && spots.every((s) => sp.clear(s.x, s.y) >= 0.50 && !sp.hit(s.x, s.y, 0.42)), "no signs in carriageway");
  assert.ok(Math.hypot(spots[0].x - spots[1].x, spots[0].y - spots[1].y) >= 1.4, "overlapping signs separated cleanly");

  const roads = [[1, -60, 0, 0, 0], [1, 0, 0, 60, 0], [2, 0, -60, 0, 60]];
  const mk = markings(roads, (r) => lanesOn(null, r[0], 16));
  const zb = zebras(roads, () => 12);
  assert.ok(mk.index.length > 0 && zb.index.length > 0 && zb.index.length % 6 === 0);
  // Confirm painted kerbs appear near PAVE.kerb + 0.004 and lane markings near PAVE.mark
  let hasKerbPaint = false, hasMark = false;
  for (let i = 1; i < mk.position.length; i += 3) {
    if (Math.abs(mk.position[i] - (PAVE.kerb + 0.004)) < 1e-4) hasKerbPaint = true;
    if (Math.abs(mk.position[i] - PAVE.mark) < 1e-4) hasMark = true;
  }
  assert.ok(hasKerbPaint && hasMark, "geom.js markings emits both QCVN road markings and painted kerbs");

  const lmSrc = readFileSync(new URL("./lmdraw.js", import.meta.url), "utf8");
  for (const m of lmSrc.matchAll(/smoothstep\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,/g)) {
    assert.ok(Number(m[1]) <= Number(m[2]), `lmdraw.js smoothstep(${m[1]}, ${m[2]}) must have edge0 <= edge1`);
  }
}
// R1 ground & scale invariants: traffic.js and walkers.js keep full scale=1 on exact surface(x,y) across handoffs
{
  const { Matrix4, Quaternion, Vector3 } = await import("../../vendor/three/three.module.js");
  await import("./systems/traffic.js");
  await import("./systems/walkers.js");
  const { mkPool } = await (() => ({
    mkPool: (out) => ({
      reset() { out.length = 0; },
      done() {},
      ok() { return true; },
      put(m, paint) { out.push({ m: m.clone(), paint }); },
    }),
  }))();
  const tSys = registered("scene").find((s) => s.id === "traffic");
  const wSys = registered("scene").find((s) => s.id === "walkers");
  const tOut = [], wOut = [];
  const surfFn = (x, y) => 1.2 + Math.sin(x * 0.05) * 0.8 + y * 0.01;
  const wMock = {
    C: { id: "hn", drive: [[1, -200, 0, 200, 0]], roads: [[1, -200, 0, 200, 0]], lines: [], half_m: 300 },
    occ: false,
    start: { x: 0, y: 0 },
    pl: [0, 0],
    crowd: [],
    surface: surfFn,
    zebraW: () => 4,
    sp: { clear: () => 5, hit: () => false, wet: () => false },
    pool: () => mkPool(tOut),
    camera: { position: new Vector3(0, 5, 0), getWorldDirection: (v) => v.set(1, 0, 0) },
    FAR_R: 400,
    nowT: 0,
  };
  const tHooks = tSys.build(wMock);
  // Test spawning/despawning vehicles: alpha<=0.02 hidden, alpha=0.15 drawn at exact surface & scale 1 (zero 0.6m underground sink!)
  wMock.setTraffic([
    { id: 101, kind: 0, x: 40, y: 0, h: 0, alpha: 0.01 },
    { id: 102, kind: 0, x: 45, y: 0, h: 0, alpha: 0.15 },
    { id: 103, kind: 0, x: 160, y: 0, h: 0, alpha: 0.5 },
  ], 250);
  tHooks.update(1.0);
  assert.equal(tOut.length, 2, "alpha<=0.02 skipped; visible low-alpha agents rendered at full scale");
  const pos = new Vector3(), quat = new Quaternion(), sc = new Vector3();
  tOut[0].m.decompose(pos, quat, sc);
  assert.ok(Math.abs(pos.y - surfFn(45, 0)) < 1e-4, `traffic vehicle sits strictly on surface (y=${pos.y.toFixed(4)} vs ${surfFn(45, 0).toFixed(4)})`);
  assert.ok(Math.abs(sc.x - 1) < 1e-6 && Math.abs(sc.y - 1) < 1e-6, `no scale-from-0 shrink (sc=${sc.x})`);
  // Re-test slot reuse at dCam > 120: swapping agent id at slot updates height immediately without stale cache
  tOut[1].m.decompose(pos, quat, sc);
  assert.ok(Math.abs(pos.y - surfFn(160, 0)) < 1e-4);
  wMock.setTraffic([{ id: 999, kind: 0, x: 195, y: 10, h: 0, alpha: 0.8 }], 250);
  tHooks.update(1.1);
  tOut[0].m.decompose(pos, quat, sc);
  assert.ok(Math.abs(pos.y - surfFn(195, 10)) < 1e-4, "reused agent slot updates surface elevation cleanly");

  // Test walkers.js non-overlapping cutR & zero scale shrink
  wMock.pool = () => mkPool(wOut);
  wMock.crowd.push({ x: 140, y: 0, a: 0, rad: 0, w: 0, ph: 0 }, { x: 155, y: 0, a: 0, rad: 0, w: 0, ph: 0 });
  const wHooks = wSys.build(wMock);
  wMock.cutCrowd(150);
  wHooks.update(1.0);
  // All walkers drawn by walkers.js must be >= 150m from pl and have unit scale (1.0)
  for (const item of wOut) {
    item.m.decompose(pos, quat, sc);
    assert.ok(Math.hypot(pos.x, -pos.z) >= 149.9, `walkers.js skips inside cutR (d=${Math.hypot(pos.x, -pos.z).toFixed(1)})`);
    assert.ok(Math.abs(sc.x - 1) < 1e-6, `walkers.js keeps full scale 1.0 near cutR (sc=${sc.x})`);
    assert.ok(pos.y >= surfFn(pos.x, -pos.z) - 1e-4, "walkers.js never sinks below surface");
  }
  void Matrix4;
}
