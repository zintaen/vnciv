// node web/js/ext/game/world/bridges_terrain.test.mjs — unit + integration tests for OSM bridges,
// marching-squares riverbank carving, fine DEM relief, world/ground/detail integration.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detectOsmBridges, bridgeStructures } from "./bridges.js";
import { buildTerrainMesh } from "./terrain_mesh.js";
import { densify, deckLift, sceneRows } from "../landmarks.js";
import { decodeRoads } from "../../../core/roads.js";
import { fitScene } from "./streets.js";
import { createSpace, surfaceOf, SIDEWALK } from "../../../core/space.js";
import { geo } from "./materials.js";
import { PerspectiveCamera, Scene } from "../../../vendor/three/three.module.js";

const WEB = new URL("../../../../", import.meta.url);
const readJSON = (p) => JSON.parse(readFileSync(new URL(p, WEB)));
const near = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} !≈ ${b}`);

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

  // Footway (cls 5) without flags & 8 does NOT trigger wet fallback
  const pathRes = detectOsmBridges(
    { roads: [[5, -40, 0, 40, 0]] },
    () => 0,
    null,
    { wet: (x) => Math.abs(x) < 20 },
  );
  assert.equal(pathRes.hasBridges, false, "cls > 4 excluded from wet fallback");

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
  // Piers reach down to ground0(x, y) - 2.0 (= -1.0 m); parapets rise >= 0.95 m above deck
  near(Math.min(...ys), -1.0, 1e-4);
  assert.ok(Math.max(...ys) > 1 + resLong.bridges[0].arch + 0.95);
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
    const C0 = readJSON(`data/game/${id}.json`);
    const core = decodeRoads(readJSON(`data/core/roads/${id}.json`));
    const C = { ...C0, coreRoads: core, ...fitScene({ ...C0, coreRoads: core }) };
    const sp0 = createSpace(C, { roads: C.roads, reuse: C.space });
    const tA = deckLift(sceneRows(reg, id).filter((r) => meta(r.asset)), meta);
    const br = detectOsmBridges(C, () => 0, tA, sp0);
    assert.equal(br.hasBridges, true, `${id} has OSM bridges`);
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

// 6. buildTerrainMesh: grid resolution selection, 8-step bisection riverbed carving, quay walls, onRamp/atSea, C.land islands, UVs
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
  near(tmWater.heightAt(18, 0), Math.min(2.0 - 0.5, 2.12 - 1.4), 1e-3); // carved riverbed = 0.72 m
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

  // onRamp omits quay walls; sea omits terrain carving & quay walls
  const tmRamp = buildTerrainMesh({
    half: 100, size: 400, res: 16,
    ground0: () => 2.0,
    waterAt: (e) => (Math.abs(e) < 25 ? { level: 2.12 } : null),
    onRamp: () => true,
  });
  assert.equal(tmRamp.walls.index.length, 0, "onRamp omits quay walls");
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
    keep: (x) => x, aniso: 4, zebraW: () => 10, hasRelief: true, slopedGround: true, osmBridges,
    REFL_LAYER: 2,
    markRefl: (o) => { o?.traverse?.((c) => c.layers?.enable?.(2)); return o; },
  };
  const gHooks = groundSys.build(w);
  const qMesh = sc.children.find((o) => o.name === "quays");
  const bMesh = sc.children.find((o) => o.name === "osm-bridges");
  assert.ok(qMesh && qMesh.layers.isEnabled(2), "quays mesh added and marked for planar reflection");
  assert.ok(bMesh && bMesh.castShadow && bMesh.receiveShadow && bMesh.layers.isEnabled(2), "osm-bridges mesh added with shadows + reflection");
  assert.ok(w.reflStats && typeof gHooks.draw === "function", "planar reflection hook intact");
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

console.log("bridges_terrain.test.mjs ok");
