// node web/js/ext/game/world/bridges_terrain.test.mjs — unit + integration tests for OSM bridges,
// marching-squares riverbank carving, fine DEM relief, world/ground/detail integration.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detectOsmBridges, bridgeStructures, noDecks, noTollRoofs } from "./bridges.js";
import { buildTerrainMesh } from "./terrain_mesh.js";
import { densify, deckLift, sceneRows } from "../landmarks.js";
import { decodeRoads } from "../../../core/roads.js";
import { fitScene } from "./streets.js";
import { unpackRows } from "../cities.js";
import { polygons, ribbons } from "../geom.js";
import { createSpace, surfaceOf, SIDEWALK, PAVE } from "../../../core/space.js";
import { geo } from "./materials.js";
import { PerspectiveCamera, Scene } from "../../../vendor/three/three.module.js";

const WEB = new URL("../../../../", import.meta.url);
const readJSON = (p) => JSON.parse(readFileSync(new URL(p, WEB)));
const whole = (g) => { let r; do r = g.next(); while (!r.done); return r.value; }; // (a build in slices, world.js)
const scene = (id) => { const d = readJSON(`data/game/${id}.json`); return { ...d, buildings_ms: unpackRows(d.buildings_ms) }; };
const near = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} !≈ ${b}`);

// A bridge mapped in pieces of 0.48 m (a lane that ends on it) between two long ones is one bridge: one height all along, also where the last piece is that short
for (const tail of [40, 0]) {
  const xs = [-60, 0]; for (let i = 0; i < 12; i++) xs.push(xs.at(-1) + 0.48); if (tail) xs.push(xs.at(-1) + tail);
  const rows = xs.slice(1).map((x, i) => [1, xs[i], 0, x, 0]), res = detectOsmBridges({ roads: rows, edges: new Map(rows.map((r, id) => [r, { id, cls: 1, flags: 8 }])) }, () => 0, null, { wet: () => false });
  assert.equal(res.bridges.length, 1, `${res.bridges.length} bridges`); let w = 0; rows.slice(1).forEach((r, i) => { w = Math.max(w, Math.abs(res.liftFor(r)(r[1], 0) - res.liftFor(rows[i])(r[1], 0))); }); assert.ok(w < 0.05, `${w} m between two pieces`);
  assert.ok(res.lift(xs.at(-1), 0) < 0.05 && res.lift(-60, 0) < 0.05, "down on the ground at both ends");
}

// 1. OSM flag bridge detection, arch clearance formula, and 20-30 m Hermite approach ramps
{
  const bRow = [1, -50, 0, 50, 0];
  const rWest = [1, -120, 0, -50, 0];
  const rEast = [1, 50, 0, 120, 0];
  const edges = new Map([[bRow, { id: 1, cls: 1, flags: 8 }]]);
  const res = detectOsmBridges({ roads: [rWest, bRow, rEast], edges }, () => 0, null, { wet: (x) => Math.abs(x) < 40 });
  assert.equal(res.hasBridges, true);
  assert.equal(res.bridges.length, 1);
  const br = res.bridges[0];
  near(br.spanLen, 100, 1e-3);
  const expectedPeak = Math.min(4.2, Math.max(2.4, 100 * 0.04)); // 4.0 m
  near(br.arch, expectedPeak, 1e-6);
  near(res.lift(0, 0), expectedPeak, 1e-4);
  assert.ok(br.rampLen >= 20 && br.rampLen <= 30, `rampLen ${br.rampLen} in [20, 30]`);
  // Connected dry streets ramp smoothly from abutment height to 0 over rampLen
  const hAbut = res.lift(-50, 0);
  assert.ok(hAbut > 1.5 && hAbut < expectedPeak, `abutment height ${hAbut}`);
  const hMidRamp = res.lift(-50 - br.rampLen * 0.5, 0);
  near(hMidRamp, hAbut * 0.5, 1e-3); // hermite(0.5) = 0.5
  assert.equal(res.lift(-50 - br.rampLen - 1, 0), 0, "past ramp returns 0");
  assert.equal(res.lift(0, 25), 0, "off bridge width returns 0");

  // Long span caps arch at 4.2 m; short span floors arch at 2.4 m
  const longB = [2, -150, 0, 150, 0];
  const longRes = detectOsmBridges({ roads: [longB], edges: new Map([[longB, { flags: 8 }]]) });
  near(longRes.bridges[0].arch, 4.2, 1e-6);
  const shortB = [2, -15, 0, 15, 0];
  const shortRes = detectOsmBridges({ roads: [shortB], edges: new Map([[shortB, { flags: 8 }]]) });
  near(shortRes.bridges[0].arch, 2.4, 1e-6);

  // densify + surfaceOf follow the arched deck continuously
  const roadsDens = densify([rWest, bRow, rEast], res.lift);
  const ground = (x, y) => res.lift(x, y);
  const surf = surfaceOf(roadsDens, ground, { drawn: (c) => c <= 6 });
  assert.ok(surf(0, 0) > 4.0 && surf(-90, 0) < 0.3);
}

// 2. Grouping connected segments within 4 m + resolving unequal dry bank abutment elevations
{
  const segA = [2, -40, 0, 0, 0];
  const segB = [2, 2, 0, 40, 0]; // 2 m gap (< 4 m snap!)
  const dryA = [2, -100, 0, -40, 0];
  const dryB = [2, 40, 0, 100, 0];
  const edges = new Map([
    [segA, { flags: 8 }],
    [segB, { flags: 8 }],
  ]);
  const ground0 = (x) => (x < -20 ? 2 : x > 20 ? 6 : 0);
  const res = detectOsmBridges({ roads: [dryA, segA, segB, dryB], edges }, ground0, null, { wet: (x) => Math.abs(x) < 30 });
  assert.equal(res.bridges.length, 1, "2 m endpoint gap grouped into one bridge");
  // Deck at center x=0 interpolates abutments (2 m and 6 m -> 4 m) + arch > 0, never dipping to riverbed 0
  assert.ok(ground0(0, 0) + res.lift(0, 0) > 6.0, "interpolates between elevated banks over valley");
}

// 3. Wet fallback (>= 12 m), short stream rejection (< 12 m), Tier-A exclusion, tunnel exclusion
{
  const crossRow = [3, -80, 0, 80, 0];
  const res = detectOsmBridges(
    { roads: [crossRow] },
    () => 0,
    null,
    { wet: (x) => Math.abs(x) < 20 }, // 40 m wet crossing >= 12 m
  );
  assert.equal(res.hasBridges, true, "wet fallback detects 40 m crossing");
  assert.ok(res.lift(0, 0) >= 2.4 && res.lift(-75, 0) === 0);

  const puddleRes = detectOsmBridges(
    { roads: [[3, -40, 0, 40, 0]] },
    () => 0,
    null,
    { wet: (x) => Math.abs(x) < 3.5 }, // 7 m < 12 m
  );
  assert.equal(puddleRes.hasBridges, false, "short < 12 m crossing does not become a bridge");

  // (a railway over water is not this file's; a path over water is a footbridge: at the end)
  const pathRes = detectOsmBridges(
    { roads: [[6, -40, 0, 40, 0]] },
    () => 0,
    null,
    { wet: (x) => Math.abs(x) < 20 },
  );
  assert.equal(pathRes.hasBridges, false, "cls 6 excluded from wet fallback");

  // Tier-A exclusion & tunnel exclusion
  const tierRow = [1, -50, 0, 50, 0];
  const tunnelRow = [0, -50, 100, 50, 100];
  const resExcl = detectOsmBridges(
    {
      roads: [tierRow, tunnelRow],
      edges: new Map([
        [tierRow, { flags: 8 }],
        [tunnelRow, { flags: 16 }],
      ]),
    },
    () => 0,
    (x, y) => (Math.abs(y) < 10 ? 5.0 : 0),
    { wet: () => true },
  );
  assert.equal(resExcl.hasBridges, false, "Tier-A lifted bridges and tunnels are excluded");
}

// 4a. A street that climbs to a bridge stands on earth down to the ground, open over a railway
{
  const ramp = { kind: "ramp", seg: { ax: 0, ay: 0, bx: 60, by: 0, len: 60, fullHw: 4 }, ha: 6, hb: 0 }, B = [{ id: 0, segments: [], ramps: [ramp] }];
  const low = (m, x) => { let z = 1e9; for (let i = 0; i < m.position.length; i += 3) if (Math.abs(m.position[i] - x) < 1.6) z = Math.min(z, m.position[i + 1]); return z; };
  const solid = bridgeStructures(B, () => 10), open = bridgeStructures(B, () => 10, null, [[0, 15, -50, 15, 50]]);
  assert.ok(low(solid, 15) < 10 && low(solid, 45) < 10, "earth to under the ground"); assert.ok(low(open, 15) > 13.5 && low(open, 45) < 10, "over the track only a slab");
}

// 4. bridgeStructures emits geo(b, false)-compatible geometry with slab, parapets, and piers (> 24 m)
{
  const bLong = [2, -45, 0, 45, 0]; // 90 m -> piers every ~28 m
  const resLong = detectOsmBridges({ roads: [bLong], edges: new Map([[bLong, { flags: 8 }]]) }, () => 1);
  const sb = bridgeStructures(resLong.bridges, () => 1);
  assert.ok(sb.position.length > 0 && sb.index.length > 0 && sb.index.length % 3 === 0);
  assert.equal(sb.color.length, sb.position.length);
  assert.ok(sb.position.every(Number.isFinite));
  assert.ok(sb.color.every((c) => c >= 0 && c <= 1));
  const ys = [];
  for (let i = 1; i < sb.position.length; i += 3) ys.push(sb.position[i]);
  // Piers reach down to ground0(x, y) - 2.0 (= -1.0 m); parapets rise >= 1.07 m above deck (QCVN 07-4:2023/BXD, 2.9.10)
  near(Math.min(...ys), -1.0, 1e-4);
  assert.ok(Math.max(...ys) > 1 + resLong.bridges[0].arch + 1.069);
  // Compatible with materials.js geo(b, false)
  const geom = geo(sb, false);
  assert.ok(geom.attributes.normal && geom.attributes.position && geom.index);
  geom.dispose();

  // Short span <= 24 m has slab + parapets but NO piers reaching ground0 - 2.0
  const bShort = [2, -10, 0, 10, 0];
  const resShort = detectOsmBridges({ roads: [bShort], edges: new Map([[bShort, { flags: 8 }]]) }, () => 5);
  const sbShort = bridgeStructures(resShort.bridges, () => 5);
  const ysShort = [];
  for (let i = 1; i < sbShort.position.length; i += 3) ysShort.push(sbShort.position[i]);
  assert.ok(Math.min(...ysShort) > 4.0, "span <= 24 m has no piers extending down to ground0 - 2.0");
}

// 5. Real city scenes (dn, hcm, hn): Cầu Rồng / Cầu Sông Hàn excluded by Tier-A, Cầu Trần Thị Lý & Cầu Chương Dương detected, Hầm Sông Sài Gòn excluded
{
  const reg = readJSON("data/game/landmarks.json");
  const kitJ = readJSON("assets/game/kit.json");
  const meta = (n) => kitJ.assets[n];
  for (const id of ["dn", "hcm", "hn"]) {
    const C0 = scene(id);
    const core = decodeRoads(readJSON(`data/core/roads/${id}.json`));
    const C = { ...C0, coreRoads: core, ...fitScene({ ...C0, coreRoads: core }) };
    const sp0 = createSpace(C, { roads: C.roads, reuse: C.space });
    const tA = deckLift(sceneRows(reg, id).filter((r) => meta(r.asset)), meta);
    const br = detectOsmBridges(C, () => 0, tA, sp0);
    assert.equal(br.hasBridges, true, `${id} has OSM bridges`);
    const sbCity = bridgeStructures(br.bridges, () => 0, C.roads);
    assert.ok(sbCity.position.length > 0 && sbCity.position.every(Number.isFinite), `${id} bridgeStructures valid`);
    if (id === "dn") {
      // Cầu Rồng mid-span should NOT get extra OSM lift on top of Tier-A
      assert.equal(br.lift(50, 0), 0, "dn: Cầu Rồng mid-span excluded by Tier-A");
      // Cầu Trần Thị Lý (~(300, -1196)) IS lifted
      assert.ok(br.lift(300, -1196) >= 2.4, "dn: Cầu Trần Thị Lý lifted");
    }
    if (id === "hcm") {
      // Hầm Sông Sài Gòn (~(1025, -345)) must NOT become a bridge
      assert.equal(br.lift(1025, -345), 0, "hcm: Hầm Sông Sài Gòn tunnel not bridged");
    }
    if (id === "hn") {
      // Cầu Chương Dương (~(800, 940)) IS lifted
      assert.ok(br.lift(825, 945) >= 2.4, "hn: Cầu Chương Dương lifted");
    }
  }
}

// 6. buildTerrainMesh: grid resolution selection, 8-step bisection riverbed carving, quay walls, atSea, C.land islands, UVs
{
  const tmFlat = buildTerrainMesh({ half: 100, size: 400, ground0: () => 0 });
  assert.equal(tmFlat.res, 1);
  assert.equal(tmFlat.terrain.position.length / 3, 4);
  assert.equal(tmFlat.walls.index.length, 0);

  const tmRelief = buildTerrainMesh({ half: 100, size: 400, ground0: (e) => e * 0.1, hasRelief: true });
  assert.equal(tmRelief.res, 48);
  assert.equal(tmRelief.terrain.position.length / 3, 49 * 49);

  // River strip e in [-25, 25] with island C.land inside [-8, 8] x [-8, 8]
  const island = [[-8, -8, 8, -8, 8, 8, -8, 8]];
  const tmWater = buildTerrainMesh({
    half: 100,
    size: 400,
    ground0: () => 2.0,
    waterAt: (e) => (Math.abs(e) < 25 ? { level: 2.12, atSea: false } : null),
    land: island,
  });
  assert.equal(tmWater.res, 64);
  assert.ok(tmWater.walls.index.length > 0 && tmWater.walls.index.length % 6 === 0, "quay wall quads emitted");
  near(tmWater.heightAt(80, 0), 2.0, 1e-3); // dry bank
  near(tmWater.heightAt(18, 0), Math.min(2.0 - 0.5, 2.12 - 2.2), 1e-3); // carved riverbed = -0.08 m
  near(tmWater.heightAt(0, 0), 2.0, 1e-3); // C.land island stays crisp uncarved land!
  // Check UV tiling size/40 at base grid corners
  const uvs = tmWater.terrain.uv;
  near(uvs[0], 0, 1e-6);
  near(uvs[1], 400 / 40, 1e-6); // top-left corner: e=-200 -> u=0, n=+200 -> v=size/40

  // Verify quay wall normals face toward water (away from dry land)
  const wp = tmWater.walls.position, wi = tmWater.walls.index;
  let outwardCount = 0;
  for (let t = 0; t < wi.length; t += 3) {
    const a = wi[t] * 3, b = wi[t + 1] * 3, c = wi[t + 2] * 3;
    const ux = wp[b] - wp[a], uy = wp[b + 1] - wp[a + 1], uz = wp[b + 2] - wp[a + 2];
    const vx = wp[c] - wp[a], vy = wp[c + 1] - wp[a + 1], vz = wp[c + 2] - wp[a + 2];
    const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
    const cx = (wp[a] + wp[b] + wp[c]) / 3;
    // Near east/west outer bank |cx| ~ 25: water is toward x=0, so normal points inward toward x=0 (nx * cx < 0)
    // Near island |cx| ~ 8: water is outward from x=0, so normal points outward (nx * cx > 0)
    if (Math.abs(cx) > 15 && Math.abs(nx) > 1e-5) {
      assert.ok(nx * cx < 0, `bank quay wall at x=${cx.toFixed(1)} must face water (nx=${nx.toFixed(2)})`);
      outwardCount++;
    } else if (Math.abs(cx) < 12 && Math.abs(nx) > 1e-5) {
      assert.ok(nx * cx > 0, `island quay wall at x=${cx.toFixed(1)} must face water (nx=${nx.toFixed(2)})`);
      outwardCount++;
    }
    assert.ok(Number.isFinite(nz));
  }
  assert.ok(outwardCount > 10);

  // sea omits terrain carving & quay walls
  const tmSea = buildTerrainMesh({
    half: 100, size: 400,
    ground0: () => 0,
    waterAt: () => ({ level: 0, atSea: true }),
    sea: true,
  });
  assert.equal(tmSea.res, 1);
  assert.equal(tmSea.walls.index.length, 0, "sea omits quay walls");
}

// 7. Integration: world.js fine DEM / pop / osmBridges + systems/ground.js + detail/draw.js
{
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

  // Test systems/ground.js directly with carved terrain, quay walls, osm-bridges, and planar reflection preserved
  const { registered } = await import("../registry.js");
  await import("../systems/ground.js");
  const groundSys = registered("scene").find((s) => s.id === "ground");
  assert.ok(groundSys, "ground system registered");

  const sc = new Scene();
  const cam = new PerspectiveCamera(55, 16 / 9, 0.5, 1000);
  const bRow = [2, -60, 0, 60, 0];
  const rW = [2, -120, 0, -60, 0], rE = [2, 60, 0, 120, 0];
  const C = {
    id: "t", half_m: 200, base: "land",
    roads: [rW, bRow, rE], lines: [rW, bRow, rE],
    edges: new Map([[bRow, { flags: 8 }]]),
    narrow: new Map(),
    water: [[-30, -150, 30, -150, 30, 150, -30, 150]],
    rivers: [], parks: [], rail: [], land: [], reefs: [], buildings: [],
  };
  const ground0 = () => 0;
  const sp0 = createSpace(C, { roads: C.roads });
  const osmBridges = detectOsmBridges(C, ground0, null, sp0);
  const ground = (x, y) => ground0(x, y) + osmBridges.lift(x, y);
  const w = {
    C, half: 200, relief: 6, ground0, ground, sea: false, allB: [], scene: sc, camera: cam,
    renderer: { capabilities: { getMaxAnisotropy: () => 4 }, getPixelRatio: () => 1, getSize: (v) => v.set(800, 600), isWebGLRenderer: false },
    sp0: createSpace(C), keep: (x) => x, aniso: 4, zebraW: () => 10, hasRelief: true, slopedGround: true, osmBridges,
    REFL_LAYER: 2,
    markRefl: (o) => { o?.traverse?.((c) => c.layers?.enable?.(2)); return o; },
  };
  const gHooks = whole(groundSys.build(w));
  const qMesh = sc.children.find((o) => o.name === "quays");
  const bMesh = sc.children.find((o) => o.name === "osm-bridges");
  assert.ok(qMesh && qMesh.layers.isEnabled(2), "quays mesh added and marked for planar reflection");
  assert.ok(bMesh && bMesh.castShadow && bMesh.receiveShadow && bMesh.layers.isEnabled(2), "osm-bridges mesh added with shadows + reflection");
  assert.ok(w.reflStats && typeof gHooks.mirror === "function", "planar reflection hook intact");
  gHooks.dispose?.();

  // Test fine Copernicus DEM detection & world.js exports (via buildWorld + scene probe)
  const { buildWorld } = await import("../world.js");
  let worldProbe = null;
  const { register } = await import("../registry.js");
  register("scene", { id: "bridges-terrain-probe", order: 999, build(w) { worldProbe = w; } });
  const fakeRenderer = {
    capabilities: { getMaxAnisotropy: () => 4 },
    shadowMap: { enabled: false, type: 0, autoUpdate: true, needsUpdate: false },
    setPixelRatio: noop, setSize: noop, setClearColor: noop, render: noop, dispose: noop,
    getSize: (v) => v.set(800, 600), getPixelRatio: () => 1,
    getScissorTest: () => false, getScissor: (v) => v, getRenderTarget: () => null,
    setScissorTest: noop, setScissor: noop, setRenderTarget: noop,
    extensions: { has: () => false },
  };
  const fineDem = { n: 5, step_m: 30, z: Array.from({ length: 25 }, (_, i) => (i % 5) * 2) }; // relief = 8 m (> 2 m) at step_m = 30 m (<= 100 m)
  const world = await buildWorld(
    {
      id: "hcm", name: "Test", half_m: 120, base: "land",
      roads: [rW, bRow, rE], buildings: [], buildings_ms: [],
      water: [[-30, -100, 30, -100, 30, 100, -30, 100]], rivers: [], parks: [], rail: [], land: [], reefs: [],
      coreRoads: {
        nodes: [{ x: -60, y: 0, e: [0] }, { x: 60, y: 0, e: [0] }],
        edges: [{ id: 0, a: 0, b: 1, cls: 2, flags: 8, oneway: 0, lanesF: 1, lanesB: 1, width: 8, pts: new Float64Array([-60, 0, 60, 0]) }],
        restr: new Map(), signs: [], plates: [], strings: [],
      },
      terrain: { n: 2, step_m: 1800, z: [0, 5, 0, 5] }, // coarse relief = 5 m <= 15 (would be flat without opts.relief)
    },
    { renderer: fakeRenderer, relief: fineDem, pop: { total: 1234 }, popDensity: 5600, lodTier: "clean" },
  );
  assert.ok(worldProbe, "world probe saw build state");
  assert.equal(worldProbe.slopedGround, true);
  assert.equal(worldProbe.hasRelief, true);
  assert.deepEqual(worldProbe.popRec, { total: 1234 });
  assert.equal(worldProbe.popDensity, 5600);
  assert.equal(worldProbe.osmBridges?.hasBridges, true);
  // Water stays unlifted (ground0 + 0.12), while road surface on bridge is elevated!
  const waterH = world.water(0, 25);
  const deckH = world.surface(0, 0);
  assert.ok(waterH != null && waterH < deckH - 2.0, `water (${waterH}) stays below lifted bridge surface (${deckH})`);
  assert.ok(world.ground(60, 0) > world.ground(-60, 0), "fine DEM slopes ground0 along x");
  world.dispose(true);

  // Flat alluvial city (cRelief <= 15 AND 100m DSM relief < 50) must stay truly flat (immune to canopy bias)
  const flatCityDsm = { n: 5, step_m: 100, z: Array.from({ length: 25 }, (_, i) => 3 + (i % 5) * 5) }; // oRelief = 20 < 50
  const worldFlat = await buildWorld(
    {
      id: "hn", name: "FlatTest", half_m: 120, base: "land",
      roads: [rW, bRow, rE], buildings: [], buildings_ms: [],
      water: [[-30, -100, 30, -100, 30, 100, -30, 100]], rivers: [], parks: [], rail: [], land: [], reefs: [],
      coreRoads: {
        nodes: [{ x: -60, y: 0, e: [0] }, { x: 60, y: 0, e: [0] }],
        edges: [{ id: 0, a: 0, b: 1, cls: 2, flags: 8, oneway: 0, lanesF: 1, lanesB: 1, width: 8, pts: new Float64Array([-60, 0, 60, 0]) }],
        restr: new Map(), signs: [], plates: [], strings: [],
      },
      terrain: { n: 2, step_m: 1800, z: [10, 17, 10, 17] }, // bare-earth cRelief = 7 <= 15
    },
    { renderer: fakeRenderer, relief: flatCityDsm, lodTier: "clean" },
  );
  assert.equal(worldProbe.slopedGround, false, "flat delta ignores 100m DSM < 50m canopy bias");
  assert.equal(worldProbe.hasRelief, false);
  assert.equal(worldFlat.ground(-60, 50), 0, "flat delta ground stays 0 off bridges");
  assert.equal(worldFlat.ground(60, 50), 0, "flat delta ground stays 0 across dry land");
  worldFlat.dispose(true);

  // Karst/coastal city with strong 100m DEM relief >= 50m still activates fine relief even when coarse ETOPO <= 15m
  const karstDem = { n: 5, step_m: 100, z: Array.from({ length: 25 }, (_, i) => (i % 5) * 14) }; // oRelief = 56 >= 50
  const worldKarst = await buildWorld(
    {
      id: "ninh-binh", name: "KarstTest", half_m: 120, base: "land",
      roads: [rW, rE], buildings: [], buildings_ms: [],
      water: [], rivers: [], parks: [], rail: [], land: [], reefs: [],
      terrain: { n: 2, step_m: 1800, z: [1, 4, 1, 4] }, // coarse relief = 3 <= 15
    },
    { renderer: fakeRenderer, relief: karstDem, lodTier: "clean" },
  );
  assert.equal(worldProbe.slopedGround, true, "100m DEM >= 50m relief activates fine terrain");
  assert.equal(worldProbe.hasRelief, true);
  assert.ok(worldKarst.ground(60, 0) > worldKarst.ground(-60, 0), "karst slopes ground0 along x");
  worldKarst.dispose(true);

  // An empty scene for a landing in the open country (cities.js openRow) is built like any other
  const K = await import("../cities.js"), worldOpen = await buildWorld(K.openDoc(K.openRow({ cities: [{ map: { x: 0, y: 0 }, province: "P" }] }, "open-5335-6005")), { renderer: fakeRenderer, relief: null, lodTier: "clean" });
  assert.equal(worldOpen.ground(0, 0), 0); assert.equal(worldOpen.block.hit(0, 0, 1), false);
  worldOpen.dispose(true);

  // Test detail/draw.js elevates C14 bridge tile roads & builds/disposes bridgeStructures cleanly
  const { createDetail } = await import("../detail/draw.js");
  const { configure: cfgTiles } = await import("../detail/tiles.js");
  const bridgeTile = {
    z: 12, x: 0, y: 0, half_m: 400, ctx: [],
    roads: [[2, -120, 0, -40, 0], [2, -40, 0, 40, 0], [2, 40, 0, 120, 0]],
    buildings: [], buildings_ms: [],
    water: [[-30, -200, 30, -200, 30, 200, -30, 200]],
    rivers: [], rail: [],
    core: {
      strings: [],
      nodes: [-120, 0, -40, 0, 40, 0, 120, 0],
      ways: [
        [1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1],
        [2, 2, 8, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1],
      ],
      edges: [[0, 1, 0], [1, 2, 1], [2, 3, 0]],
      ctrl: [], restrictions: [], signs: [], plates: [],
    },
  };
  cfgTiles({ base: WEB.href, fetch: globalThis.fetch, load: async (x, y) => ({ ...bridgeTile, x, y }) });
  const detRoot = new Scene();
  const det = createDetail({
    root: detRoot,
    ground: () => [0, 10],
    clsAt: async () => 4,
    frame: () => ({ x: 0, y: 0 }),
    frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }),
    half: () => 0,
    ends: () => [],
  });
  det.update(2, 2, "walk");
  let builtSurf = null;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 20));
    det.update(2, 2, "walk");
    builtSurf = det.surface(400, -400);
    if (det.stats.drawn > 0 && builtSurf != null && builtSurf > 2.5) break;
  }
  assert.ok(builtSurf != null && builtSurf > 2.5, `C14 tile bridge surface elevated: ${builtSurf}`);
  let meshCount = 0;
  detRoot.traverse((o) => { if (o.isMesh) meshCount++; });
  assert.ok(meshCount >= 5, `C14 tile built water, walk, kerb, road, marks, and bridgeStructures meshes (got ${meshCount})`);
  det.dispose();
  assert.equal(det.count, 0, "C14 detail disposed cleanly");
}

// 8. Dual-carriageway parallel bridges suppress overlapping inner parapets while keeping outer parapets
{
  const bProbe = [1, -40, 0, 40, 0];
  const probe = detectOsmBridges({ roads: [bProbe], edges: new Map([[bProbe, { flags: 8 }]]) }, () => 0);
  const hw = probe.bridges[0].segments[0].fullHw;
  const hSep = hw * 0.72; // twin decks ~1.44 * hw apart (inner parapets fall inside sibling deck)
  const b0 = [1, -40, -hSep, 40, -hSep];
  const b1 = [1, -40, hSep, 40, hSep];
  const resTwin = detectOsmBridges(
    { roads: [b0, b1], edges: new Map([[b0, { flags: 8 }], [b1, { flags: 8 }]]) },
    () => 0,
  );
  const sbTwin = bridgeStructures(resTwin.bridges, () => 0);
  let outerTopVerts = 0;
  let innerTopVerts = 0;
  for (let i = 0; i < sbTwin.position.length; i += 3) {
    const e = sbTwin.position[i];
    const y = sbTwin.position[i + 1];
    const n = -sbTwin.position[i + 2];
    const deckY = resTwin.lift(e, -hSep);
    if (y > deckY + 0.15) {
      if (Math.abs(n) > hSep + hw - 0.05) outerTopVerts++;
      else innerTopVerts++;
    }
  }
  assert.ok(outerTopVerts > 0, "twin parallel bridges keep outer parapets");
  assert.equal(innerTopVerts, 0, `twin parallel bridges suppress overlapping inner parapets (got ${innerTopVerts})`);

  // Exact dual-carriageway dimensions (10.25 m apart, fullHw = 7.25 m -> y = ±5.125)
  const twin725 = [
    { id: 0, segments: [{ ax: -30, ay: -5.125, bx: 30, by: -5.125, len: 60, tx: 1, ty: 0, za: 3, zb: 3, cls: 2, w: 9, fullHw: 7.25 }], ramps: [] },
    { id: 1, segments: [{ ax: -30, ay: 5.125, bx: 30, by: 5.125, len: 60, tx: 1, ty: 0, za: 3, zb: 3, cls: 2, w: 9, fullHw: 7.25 }], ramps: [] },
  ];
  const sb725 = bridgeStructures(twin725, () => 0);
  let outer725 = 0, inner725 = 0;
  for (let i = 0; i < sb725.position.length; i += 3) {
    const y = sb725.position[i + 1];
    const n = -sb725.position[i + 2];
    if (y > 3.15) {
      if (Math.abs(n) > 12.3) outer725++;
      else inner725++;
    }
  }
  assert.ok(outer725 > 0, "10.25 m twin (fullHw=7.25) keeps outer parapets");
  assert.equal(inner725, 0, `10.25 m twin (fullHw=7.25) has 0 inner parapet verts (got ${inner725})`);
}

// 9. Cross-road parapet masking: at-grade junction masks parapet (|dz| < 1.4), elevated overpass (z = 5 m over z = 0) keeps both parapets
{
  const crossRoad = [3, 0, -20, 0, 20];
  const over5m = [{ id: 0, segments: [{ ax: -20, ay: 0, bx: 20, by: 0, len: 40, tx: 1, ty: 0, za: 5, zb: 5, cls: 2, w: 9, fullHw: 7.25 }], ramps: [] }];
  const sbOver = bridgeStructures(over5m, () => 0, [crossRoad]);
  let overNeg = 0, overPos = 0;
  for (let i = 0; i < sbOver.index.length; i += 3) {
    const a = sbOver.index[i] * 3, b = sbOver.index[i + 1] * 3, c = sbOver.index[i + 2] * 3;
    const minE = Math.min(sbOver.position[a], sbOver.position[b], sbOver.position[c]);
    const maxE = Math.max(sbOver.position[a], sbOver.position[b], sbOver.position[c]);
    const maxY = Math.max(sbOver.position[a + 1], sbOver.position[b + 1], sbOver.position[c + 1]);
    const nMid = -(sbOver.position[a + 2] + sbOver.position[b + 2] + sbOver.position[c + 2]) / 3;
    if (maxY > 5.15 && minE <= 0 && maxE >= 0) {
      if (nMid < 0) overNeg++;
      else overPos++;
    }
  }
  assert.ok(overNeg > 0 && overPos > 0, "z=5 m overpass over z=0 road keeps both parapets intact");

  const atGrade = [{ id: 0, segments: [{ ax: -20, ay: 0, bx: 20, by: 0, len: 40, tx: 1, ty: 0, za: 1.0, zb: 1.0, cls: 2, w: 9, fullHw: 7.25 }], ramps: [] }];
  const sbGrade = bridgeStructures(atGrade, () => 0, [crossRoad]);
  let gradeCrossTris = 0;
  for (let i = 0; i < sbGrade.index.length; i += 3) {
    const a = sbGrade.index[i] * 3, b = sbGrade.index[i + 1] * 3, c = sbGrade.index[i + 2] * 3;
    const minE = Math.min(sbGrade.position[a], sbGrade.position[b], sbGrade.position[c]);
    const maxE = Math.max(sbGrade.position[a], sbGrade.position[b], sbGrade.position[c]);
    const maxY = Math.max(sbGrade.position[a + 1], sbGrade.position[b + 1], sbGrade.position[c + 1]);
    if (maxY > 1.15 && minE <= 0 && maxE >= 0) gradeCrossTris++;
  }
  assert.equal(gradeCrossTris, 0, `at-grade cross-road (|dz|=1.0 < 1.6) masks parapet at junction (got ${gradeCrossTris})`);

  const bMain = [2, -30, 0, 30, 0];
  const rAbut = [3, -29, -20, -29, 20]; // crosses near abutment where bridge lift < 1.4 m (at-grade)
  const rUnder = [3, 0, -20, 0, 20]; // crosses under mid-span where bridge lift >= 2.4 m (overpass)
  const roads = [bMain, rAbut, rUnder];
  const resCross = detectOsmBridges({ roads, edges: new Map([[bMain, { flags: 8 }]]) }, () => 0);
  const sbCross = bridgeStructures(resCross.bridges, () => 0, roads);
  let abutParaTris = 0;
  let midParaTris = 0;
  for (let i = 0; i < sbCross.index.length; i += 3) {
    const a = sbCross.index[i] * 3, b = sbCross.index[i + 1] * 3, c = sbCross.index[i + 2] * 3;
    const minE = Math.min(sbCross.position[a], sbCross.position[b], sbCross.position[c]);
    const maxE = Math.max(sbCross.position[a], sbCross.position[b], sbCross.position[c]);
    const maxRel = Math.max(
      sbCross.position[a + 1] - resCross.lift(sbCross.position[a], 0),
      sbCross.position[b + 1] - resCross.lift(sbCross.position[b], 0),
      sbCross.position[c + 1] - resCross.lift(sbCross.position[c], 0),
    );
    if (maxRel > 0.15) {
      if (minE <= -29 && maxE >= -29) abutParaTris++;
      if (minE <= 0 && maxE >= 0) midParaTris++;
    }
  }
  assert.equal(abutParaTris, 0, `at-grade junction cross-road masks abutment parapet (got ${abutParaTris})`);
  assert.ok(midParaTris > 0, "elevated overpass keeps parapets intact over underpass cross-road");
}

// 10. Parapet stub suppression: masked stub runs < 3.5 m are skipped while unclipped short segments & >= 3.5 m masked runs stay
{
  // 10 m segment (nSteps = 4 -> 2.5 m steps); cross road at x = 3.5 (w = 8 -> rHw = 4) masks x in (-0.95, 7.95),
  // leaving only the final 2.5 m stub [7.5, 10.0] (< 3.5 m, clipped at tStart = 0.75 > 0) -> skipped!
  const stubBr = [{ id: 0, segments: [{ ax: 0, ay: 0, bx: 10, by: 0, len: 10, tx: 1, ty: 0, za: 1.0, zb: 1.0, cls: 2, w: 9, fullHw: 7.25 }], ramps: [] }];
  const maskRoad = Object.assign([3, 3.5, -20, 3.5, 20], { w: 8 });
  const sbStub = bridgeStructures(stubBr, () => 0, [maskRoad]);
  let stubParaVerts = 0;
  for (let i = 1; i < sbStub.position.length; i += 3) if (sbStub.position[i] > 1.15) stubParaVerts++;
  assert.equal(stubParaVerts, 0, `masked < 3.5 m parapet stub skipped (got ${stubParaVerts} verts)`);

  // Same segment with cross road at x = 1.0 (w = 6 -> rHw = 3, masks x < 4.45) leaves [5.0, 10.0] (5.0 m >= 3.5 m) -> kept!
  const maskRoadKeep = Object.assign([3, 1.0, -20, 1.0, 20], { w: 6 });
  const sbKeep = bridgeStructures(stubBr, () => 0, [maskRoadKeep]);
  let keepParaVerts = 0;
  for (let i = 1; i < sbKeep.position.length; i += 3) if (sbKeep.position[i] > 1.15) keepParaVerts++;
  assert.ok(keepParaVerts > 0, ">= 3.5 m unmasked run stays intact");

  // Unclipped short full segment (len = 2.5 m < 3.5 m, tStart === 0 && tEnd === 1) keeps both parapets
  const shortFullBr = [{ id: 0, segments: [{ ax: 0, ay: 0, bx: 2.5, by: 0, len: 2.5, tx: 1, ty: 0, za: 3, zb: 3, cls: 2, w: 9, fullHw: 7.25 }], ramps: [] }];
  const sbShortFull = bridgeStructures(shortFullBr, () => 0);
  let shortFullParaVerts = 0;
  for (let i = 1; i < sbShortFull.position.length; i += 3) if (sbShortFull.position[i] > 3.15) shortFullParaVerts++;
  assert.ok(shortFullParaVerts > 0, "unclipped < 3.5 m full segment keeps parapets");
}

// 11. Per-row isolation: perpendicular ground highway under an overpass stays completely flat (liftFor === null)
//     and curved bridge ribbons keep WALK strictly below ROAD (no diagonal sidewalk poke-through); flat cities omit coarse quays.
{
  const brWay = [2, 0, -120, 0, -20, 5, 20, 0, 120];
  const underpass = [1, -100, 40, 100, 40]; // perpendicular riverside highway passing under dry viaduct approach
  const edges = new Map([[brWay, { flags: 8 }]]);
  const res = detectOsmBridges({ roads: [brWay, underpass], edges }, () => 0, null, { wet: (_, y) => Math.abs(y) < 15 });
  assert.equal(res.isBridgeRow(brWay), true);
  assert.ok(res.liftFor(brWay) != null, "bridge row gets its own lift function");
  assert.equal(res.liftFor(underpass), null, "perpendicular underpass has null liftFor (no fake lift or ramps)");
  assert.equal(res.bridges[0].ramps.length, 0, "dry approaches >= 15 m from water emit 0 ramps");

  const denseUnderpass = densify([underpass], res.lift, 8, (r) => res.liftFor(r));
  assert.equal(denseUnderpass[0], underpass, "underpass row is not unnecessarily densified");

  const underRib = ribbons([underpass], () => ({ w: 12, c: "#555555", lift: PAVE.road(1), bridgeLift: res.liftFor(underpass) }), () => 0);
  for (let i = 1; i < underRib.position.length; i += 3) {
    assert.ok(underRib.position[i] <= PAVE.road(1) + 1e-4, `underpass ribbon vertex stays flat (${underRib.position[i]})`);
  }

  const denseBr = densify([brWay], res.lift, 8, (r) => res.liftFor(r));
  const bl = res.liftFor(denseBr[0]);
  const walkRib = ribbons(denseBr, () => ({ w: 12.4, wBase: 10, c: "#e6dec8", lift: PAVE.walk, ground: bl, bridgeLift: bl }), () => 0);
  const roadRib = ribbons(denseBr, () => ({ w: 10, wBase: 10, c: "#555555", lift: PAVE.road(2), ground: bl, bridgeLift: bl }), () => 0);
  for (let i = 0; i < walkRib.position.length; i += 12) {
    // At every segment quad, WALK vertices at end A/B stay strictly below ROAD vertices by >= 0.05 m
    for (const k of [0, 1]) {
      assert.ok(walkRib.position[i + k * 3 + 1] >= roadRib.position[i + k * 3 + 1] + 0.12);
    }
    for (const k of [2, 3]) {
      assert.ok(walkRib.position[i + k * 3 + 1] >= roadRib.position[i + k * 3 + 1] + 0.12);
    }
  }

  // Real hcm Cầu Calmette & flat-city quay gate
  const hcm0 = scene("hcm");
  const core = decodeRoads(readJSON("data/core/roads/hcm.json"));
  const hcm = { ...hcm0, coreRoads: core, ...fitScene({ ...hcm0, coreRoads: core }) };
  const spH = createSpace(hcm, { roads: hcm.roads, reuse: hcm.space });
  const brH = detectOsmBridges(hcm, () => 0, null, spH);
  const vvkRows = hcm.roads.filter((r) => r[0] <= 1 && !(hcm.edges?.get(r.src ?? r)?.flags & 8) && r.some((v, idx) => idx >= 1 && idx % 2 === 1 && v >= 330 && v <= 420) && r.some((v, idx) => idx >= 2 && idx % 2 === 0 && v >= -785 && v <= -750));
  assert.ok(vvkRows.length > 0 && vvkRows.every((r) => !brH.hasRowLift(r)), "hcm Võ Văn Kiệt underpass stays unlifted beneath Cầu Calmette");

  const { registered } = await import("../registry.js");
  await import("../systems/ground.js");
  const groundSys = registered("scene").find((s) => s.id === "ground");
  const scFlat = new Scene();
  const hFl = whole(groundSys.build({
    C: { id: "hcm", half_m: 120, base: "land", roads: [], lines: [], water: [[-30, -100, 30, -100, 30, 100, -30, 100]], rivers: [], parks: [], rail: [], land: [], reefs: [], buildings: [] },
    half: 120, relief: 0, ground0: () => 0, ground: () => 0, sea: false, allB: [], scene: scFlat, camera: new PerspectiveCamera(),
    renderer: { capabilities: { getMaxAnisotropy: () => 4 }, getPixelRatio: () => 1, getSize: (v) => v.set(800, 600), isWebGLRenderer: false },
    keep: (x) => x, aniso: 4, zebraW: () => 10, hasRelief: false, slopedGround: false, osmBridges: { hasBridges: false },
  }));
  assert.equal(scFlat.children.find((o) => o.name === "quays"), undefined, "flat cities skip coarse terrain carving / quays mesh");
  hFl.dispose?.();
}

console.log("bridges_terrain.test.mjs ok");

// a path that ends in the water: it goes on to the bank, as narrow as a footbridge, level with its banks, on slim posts
{
  const roads = [[5, 0, -40, 0, 0, 0, 16]], res = detectOsmBridges({ roads }, (x, y) => (Math.abs(y) < 20 ? -3 : 0), null, { wet: (x, y) => Math.abs(y) < 20 }), foot = roads[0];
  assert.ok(foot.at(-1) > 20, `reaches the bank: ${foot}`); assert.equal(foot.w, 2.4); assert.ok(res.isBridgeRow(foot));
  const z = (y) => (Math.abs(y) < 20 ? -3 : 0) + res.lift(0, y); assert.ok(z(0) > 0 && z(0) < 0.6, `deck ${z(0)}`);
  const m = bridgeStructures(res.bridges, (x, y) => (Math.abs(y) < 20 ? -3 : 0)), xs = [...m.position].filter((_, i) => i % 3 === 0); assert.ok(Math.max(...xs.map(Math.abs)) < 1.5);
}
{ // a street from an island over an 8 m channel: under 12 m of water no bridge as a rule, but between islands one (leastWet), or it lay in the water
  const over = (leastWet) => detectOsmBridges({ roads: [[3, 0, 0, 56, 0, 64, 0, 120, 0]] }, () => 0, null, { wet: (x) => x > 56 && x < 64, leastWet }).hasBridges;
  assert.equal(over(), false); assert.equal(over(6), true);
}
{ // the bridge's own outline is no house; a house on the bank is one
  const C = { roads: [[5, 0, -40, 0, 0, 0, 40]], water: [[-90, -20, 90, -20, 90, 20, -90, 20]], buildings: [[32, 3, -4, -18, 4, -18, 4, 18, -4, 18], [32, 3, 10, 25, 20, 25, 20, 35, 10, 35]] };
  assert.equal(noDecks(C).length, 1);
  const box = (x, w) => [90, 10, x, -9, x + w, -9, x + w, 9, x, 9], road = (flags) => [{ flags, layer: 0, len: 300, pts: Float64Array.of(0, 0, 300, 0), cum: Float64Array.of(0, 300) }]; // (a toll station's roof over an expressway; a house whose corner touches its line)
  assert.deepEqual(noTollRoofs([box(100, 20), box(200, 2), [90, 10, 50, 12, 60, 12, 60, 20]], road(577)).map((b) => b[2]), [200, 50]);
  assert.equal(noTollRoofs([box(100, 20)], road(1)).length, 1);
}
{ // a street over water that begins at the scene square (own there alone) begins at the square's height and climbs from it, no 1.9 m wall
  const road = [4, 0, 0, 200, 0], pin = (x) => (x < 1 ? 0.2 : null), z = (own) => { const b = detectOsmBridges({ roads: [road] }, () => 0, null, { wet: () => true }, own); return (x) => b.lift(x, 0); };
  assert.ok(z(null)(0) > 1, "without it: a wall"); assert.ok(Math.abs(z(pin)(0) - 0.2) < 0.01 && z(pin)(100) > 2, `${z(pin)(0)} ${z(pin)(100)}`); for (let x = 0; x < 200; x++) assert.ok(Math.abs(z(pin)(x + 1) - z(pin)(x)) < 0.3);
}
{ // a bridge that the square's edge cuts: its deck stays up there (it dipped to the road's height at the edge), and the tile's goes on from it, 300 m on down to its own bank
  const E = (row) => new Map([[row, { flags: 8 }]]), A = [0, -200, 0, 100, 0], B = [0, 100, 0, 400, 0], sq = detectOsmBridges({ roads: [A], edges: E(A), half_m: 100 }, () => 1, null, { wet: (x) => x > -150 }, () => 2);
  const at = 1 + sq.lift(100, 0), ti = detectOsmBridges({ roads: [B], edges: E(B), half_m: 900, square: true }, () => 1, null, { wet: (x) => x < 350 }, (x) => (x < 101 ? at : null));
  assert.ok(Math.abs(at - 6.2) < 0.01 && Math.abs(1 + ti.lift(100, 0) - at) < 0.01, `${at} ${1 + ti.lift(100, 0)}`); assert.ok(ti.lift(400, 0) < 2.5 && Math.abs(sq.lift(-200, 0) - 1) < 0.01);
  for (let x = -200; x < 399; x++) { const f = (x) => (x <= 100 ? sq : ti).lift(x, 0); assert.ok(Math.abs(f(x + 1) - f(x)) < 0.17, `${x}`); }
}
{ // of 30 m of a bridge the square holds 10: no wall of 4.2 m in them, and the tile's part goes on from the edge
  const E = (row) => new Map([[row, { flags: 8 }]]), a = [2, 90, 0, 100, 0], B = [2, 100, 0, 120, 0], sq = detectOsmBridges({ roads: [[2, 0, 0, 90, 0], a], edges: E(a), half_m: 100 }, () => 1, null, null, null);
  const at = 1 + sq.lift(100, 0), ti = detectOsmBridges({ roads: [B, [2, 120, 0, 200, 0]], edges: E(B), half_m: 900, square: true }, () => 1, null, null, (x) => (x < 101 ? at : null)), f = (x) => (x <= 100 ? sq : ti).lift(x, 0);
  assert.ok(at > 1.8 && at < 2.5, `${at}`); for (let x = 60; x < 180; x++) assert.ok(Math.abs(f(x + 1) - f(x)) < 0.45, `${x}: ${f(x)} ${f(x + 1)}`);
}
{ // a street's bridge over a railway: 5.3 m free above the rail over the whole width of a train, no steeper than its class, with true heights at both ends and without; where the track lies near its end the
  // streets before it climb too, the side street that leaves them with them, and all of it runs out on the ground
  const road = [1, -125, 0, 125, 0], west = [1, -400, 0, -160, 0, -125, 0], east = [1, 125, 0, 150, 0, 420, 0], side = [3, 150, 0, 150, 200], roads = [road, west, east, side], C = (x) => ({ roads, rail: [[0, x, -200, x, 200]], edges: new Map([[road, { flags: 8, cls: 1, pts: road.slice(1), layer: 1 }]]) });
  for (const own of [null, () => 0]) for (const X of [14, 100, 118]) {
    const B = detectOsmBridges(C(X), () => 0, null, null, own), z = (x, y = 0) => B.lift(x, y); for (const o of [-1.5, 0, 1.5]) assert.ok(z(X + o) > 6.24, `over the track at ${X}: ${z(X + o)}`);
    let worst = 0; for (let x = -390; x < 410; x += 2) worst = Math.max(worst, Math.abs(z(x + 2) - z(x)) / 2); for (let y = 0; y < 190; y += 2) worst = Math.max(worst, Math.abs(z(150, y + 2) - z(150, y)) / 2);
    assert.ok(worst < 0.062, `slope ${worst} at ${X}`); assert.ok(z(-390) === 0 && z(400) === 0 && z(150, 190) === 0, "on the ground again");
  }
  // on a street tile: the heights as they were stored for it (web/data/game/rail_decks.json: dm and cm, each point less the one before), on the way they belong to, and the bridge not raised a second time by the tile itself
  const D = C(14); for (const [r, e] of [[west, { osm: 2, flags: 0 }], [road, { osm: 1, flags: 8 }], [east, { osm: 3, flags: 0 }]]) D.edges.set(r, { cls: 1, ...e });
  const T = detectOsmBridges({ ...D, rail: undefined, decks: [[7, 1, 1, -1250, 0, 100, 1110, 0, 500, 1390, 0, -400], [7, 0, 2, -1250, 0, 100, -1000, 0, -100]] }, () => 2);
  assert.equal(T.bridges.length, 1); assert.ok(Math.abs(T.lift(-14, 0) - 6) < 1e-6 && Math.abs(T.lift(-175, 0) - 0.5) < 1e-6 && T.lift(300, 0) === 0 && T.lift(150, 90) === 0); assert.ok(T.isBridgeRow(road) && !T.isBridgeRow(west) && T.liftFor(west)(-175, 0) > 0.4 && !T.liftFor(side));
  assert.ok(T.bridges[0].segments.every((s) => s.len <= 8.01 && s.za > 2.9), "the deck's mesh lies on the ground's height and its own");
  { const G = detectOsmBridges({ ...D, rail: undefined, decks: [[7, 1, 1, -1250, 0, 0, 2500, 0, 0]] }, () => 2); assert.ok(G.lift(-14, 0) === 0 && !G.isBridgeRow(road) && !G.bridges[0].segments.length, "stored on the ground (too short to climb over the trains): a crossing, no deck"); }
  // what is stored: inside its tile and the 40 m round it, never under the ground or over 9 m, nowhere steeper than the least street may be
  const { readFileSync } = await import("node:fs"); for (const [k, rows] of Object.entries(JSON.parse(readFileSync(new URL("../../../../data/game/rail_decks.json", import.meta.url))).tiles)) for (const [, , way, ...p] of rows) {
    for (let i = 3; i < p.length; i++) p[i] += p[i - 3];
    for (let i = 0; i < p.length; i += 3) { assert.ok(Math.max(Math.abs(p[i]), Math.abs(p[i + 1])) <= 4405 && p[i + 2] >= 0 && p[i + 2] < 900, `${k} ${way}`); if (i) { const L = Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]) / 10; assert.ok(L < 4 || Math.abs(p[i + 2] - p[i - 1]) / 100 / L < 0.1, `${k} ${way}: ${p[i + 2] - p[i - 1]} cm in ${L} m`); } }
  }
}
{ // how far a bridge goes on past a tile's side at x = 400: 6 m inside, 30 + 20 outside, in two pieces, one drawn the other way round
  const { deckLeft } = await import("./bridges.js"), [a, b] = deckLeft(400, 0, [[394, 0, 430, 0], [430, 20, 430, 0], [0, 0, 9, 0]]);
  if (Math.abs(a - 6) > 0.01 || Math.abs(b - 50) > 0.01 || deckLeft(100, 100, [[0, 0, 9, 0]])) throw new Error(`deckLeft ${a} ${b}`);
}
{ // a street tile's bridge of 8 m over a ditch is no hump; one over a street still lets it through
  const { detectOsmBridges } = await import("./bridges.js"), up = (rows) => { const b = rows[1]; return detectOsmBridges({ roads: rows, edges: new Map([[b, { cls: 4, flags: 8, osm: 1, pts: b.slice(1) }]]), half_m: 400, square: true }).lift(0, 0); };
  const line = [[4, -60, 0, -4, 0], [4, -4, 0, 4, 0], [4, 4, 0, 60, 0]], a = up(line), b = up([...line, [4, 1, -40, 1, 40]]);
  if (!(a < 1 && b > 2)) throw new Error(`a small bridge ${a}, over a street ${b}`);
}
