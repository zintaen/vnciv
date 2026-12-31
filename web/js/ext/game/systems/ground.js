// The ground: a warm paved base with a faint grain (and the ground bake), the parks, the water, islands and reefs, the
// rivers, the streets (sidewalk band, kerb line, carriageway, zebras and markings) and the rail; the water's shader.
import { BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, FloatType, RedFormat, HalfFloatType, LinearFilter, MeshLambertMaterial, Mesh, PerspectiveCamera, Plane, PlaneGeometry, Vector2, Vector3, WebGLRenderTarget } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { FILL } from "../detail/groundpaint.js";
import { cutTiles } from "../detail/tilecut.js";
import { draped, islesIn, polygons, polygonBorders, softPieces, softSlopes, ribbons, planMesh, cutBanks, cutHoles, zebraBands, markings, offsetRow, topOf, footTop, footCopy, FEET_DRAWN } from "../geom.js";
import { kitInfo } from "../assets.js";
import { ROAD, GROUND, WATER, PARK, WALK, KERB, KERB_TOP, geo, noiseTex, groundBake, GB, grounded, CUT, byteTexture, cutAway, waterMat, RAINU } from "../world/materials.js";
import { joined, KERB_M, PAVE, SIDEWALK, ROAD_W, lanesOn, polyGrid, segGrid } from "../../../core/space.js";
import { free, reflectance as hex3 } from "../../../core/util.js";
import { TREES, WOODS } from "../world/place.js";
import { SURF, surfaced } from "../lmdraw.js";
import { outsideSquare } from "../detail/mask.js";
import { wear, track } from "../look/shade.js";
import { isSoftwareGpu, rendererName } from "../look/tier.js";
import { besideStreets, carvedOf, drop, overEdge, UNDER } from "../world/carved.js";
import { apron, apronGeo, bareEdges, edgesOf, goesOn, strip, underfoot } from "../world/apron.js";
import { bars, medians } from "../world/medians.js";
import { paved, planLift, streetAt, streetTop } from "../../../core/streetplan.js";
import { bridgeStructures, BRIDGE_SIDEWALK, railWall } from "../world/bridges.js";
import { trimRoads } from "../measured/frame.js";



const ROAD_SKY = { value: 1 }, shared = new WeakSet();
/** The road takes less of the sky's light than the rest (envMapIntensity in update below); a Lambert material has only the scene's, so its shader takes the share. */
function skyShare(m) {
  if (shared.has(m)) return; shared.add(m);
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = (s, r) => { was.call(m, s, r); s.uniforms.uRoadSky = ROAD_SKY; s.fragmentShader = `uniform float uRoadSky;\n${s.fragmentShader.replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\niblIrradiance *= uRoadSky;\n#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )\n{ float gz = pow(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 5.0); reflectedLight.indirectDiffuse += getIBLRadiance(geometryViewDir, geometryNormal, 0.45) * 0.2 * gz * uRoadSky; } // (as lmdraw.js surfaced)\n#endif")}`; };
  m.customProgramCacheKey = () => `${key}|roadsky`; m.needsUpdate = true;
}
register("scene", { id: "ground", order: 100, pause: true, at: { draw: 50 }, *build(w) {
  const { C, half, relief, ground0, ground, sea, allB, scene, camera, renderer, keep, aniso } = w;
  // ground: a warm paved base with a faint grain (marching-squares carved riverbanks + fine relief where present)
  const size = half * 2 + 1200;
  const hasWater = !sea && !!(C.water?.length || C.rivers?.length);
  const hasRelief = w.hasRelief ?? (relief > 15);
  // the water past the square's edge, out to the ground's (water_out): level as the body it leaves is at the edge
  // (half a metre in under the square's: edge to edge the pale ground shone through the seam as a thin line across the river, Mỹ Tho, Tuyên Quang)
  const past = ((!sea && C.water_out) || []).map((r) => overEdge(r, half)), clamp = (v) => Math.max(0.5 - half, Math.min(half - 0.5, v));
  const level = w.lakes && { at: (x, y) => w.lakes.at(clamp(x), clamp(y)) };
  let gg, wallGeo = null;
  if (!sea && hasRelief) {
    ({ gg, wallGeo, step: w.step, heightAt: w.plane, bankAt: w.bankAt } = w.carved || (yield* carvedOf({ C, half, relief, ground0: w.uncut || ground0, lakes: w.lakes, sp: w.sp0 }))); w.carved = null;
    if (w.cut) { const plane = w.plane, { at } = w.cut; w.uncutPlane = plane; w.plane = (x, y) => Math.min(plane(x, y), at(x, y)); }
  } else {
    gg = new PlaneGeometry(size, size, 3, 3); // (the square, and a rim 0.3 m down under the street tiles round it)
    gg.rotateX(-Math.PI / 2);
    const p = gg.attributes.position, u0 = gg.attributes.uv, y = sea ? -0.3 : -UNDER, k = (v) => (Math.abs(v) < size / 2 - 1 ? Math.sign(v) * half : v);
    for (let i = 0; i < p.count; i++) { const x = k(p.getX(i)), z = k(p.getZ(i)); p.setXYZ(i, x, Math.max(Math.abs(x), Math.abs(z)) > half ? -0.3 : y, z); u0.setXY(i, x / size + 0.5, 0.5 - z / size); }
    if (!sea) w.plane = (x, y0) => { const o = Math.max(Math.abs(x), Math.abs(y0)) - half; return o <= 0 ? -UNDER : -UNDER - (0.3 - UNDER) * Math.min(1, o / (size / 2 - half)); };
    const uv = gg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * size) / 40, (uv.getY(i) * size) / 40);
  }
  const gtex = keep(noiseTex(3, 236, 12)); gtex.anisotropy = aniso;
  yield;
  const tb0 = performance.now(), cls = w.landCls, wooded = cls && ((x, y) => TREES[cls(x, y)] > 1); // (a wood's ground by the country's cells, as its trees: world/place.js landTrees)
  const isleG = C.land?.length ? polyGrid(C.land) : null, wild = isleG ? (x, y) => !!wooded?.(x, y) || (isleG.inside(x, y) >= 0 && !w.sp0.buildings.touch(x, y, 25)) : wooded; // (an island is earth and grass, no town's paving, but round its houses)
  GB.uGB.value = keep(yield* groundBake(C, allB, half, 1024, wild)); GB.uGHalf.value = half;
  w.bakeMs = performance.now() - tb0;
  yield;
  if (w.cut) {
    const { n, z, banks } = w.cut, t = keep(new DataTexture(z, n, n, RedFormat, FloatType)); t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true; CUT.uCut.value = t; CUT.uCutQ.value.set(w.cut.half, n, 0);
    const inside = (x, y) => { const s = w.plan?.shared(x, y); return (!!s && paved(s, x, y)) || !!w.cut.deck?.(x, y); }; besideStreets(banks, inside, w.cut.deck && ((x, y) => (w.cut.deck(x, y) ? w.cut.at(x, y) : null))); yield;
    const { under, N, rest } = yield* w.cut.lay(inside), u = keep(byteTexture(under)); CUT.uUnder.value = u; CUT.uCutQ.value.z = N / 8;
    const parks = polyGrid(C.parks || []), near = w.sp0.buildings /* (the slits are closed when w.sp0 is let go) */, town = (x, y) => near.touch(x, y, 25) && parks.inside(x, y) < 0; // (a house within 25 m and no park: a street in a town has no bank of grass behind its pavement)
    const g = cutBanks(banks, w.uncutPlane, GROUND, undefined, town), foot = footCopy(g), plane = w.uncutPlane; if (g.index.length) { const M = surfaced(grounded(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), 0.45), SURF.slab), lay = (g) => { if (!g.index.length) return; const m = new Mesh(geo(g), wear(M)); /* (the slits come after the scene was dressed: they stayed on the plain material) */ m.name = "banks"; m.receiveShadow = true; scene.add(m); }; lay(g);
      w.slits = function* () { const mask = yield* rest(), h = yield* cutHoles(banks, plane, foot, GROUND, town); if (w.disposed) return; u.image.data.set(mask); u.needsUpdate = true; lay(h); }; }
    w.cut.banks = w.cut.lay = null; if ((w.gpu || w.opts.admit === false) && w.slits) { yield* w.slits(); w.slits = null; } yield; // (its materials are changed for others once the scene is built; the map's own street view never says it stands)
  }
  const groundM = new Mesh(gg, surfaced(grounded(new MeshLambertMaterial({ color: GROUND, map: gtex }), 0.5, true), SURF.slab)); if (w.cut) cutAway(groundM.material); cutTiles(groundM.material); /* (its rim lies under the first street tiles) */ // (stone slabs, grass and bare soil: lmdraw.js)
  groundM.receiveShadow = true; scene.add(groundM);
  if (wallGeo) {
    const qMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    qMat.userData.pbr = { roughness: 0.88 };
    if (w.cut) cutAway(qMat); // (no wall over a street that lies lower than the bank)
    const qMesh = new Mesh(wallGeo, track(surfaced(grounded(qMat, 0.45), SURF.slab)));
    qMesh.name = "quays";
    qMesh.receiveShadow = true;
    w.markRefl?.(qMesh);
    scene.add(qMesh);
    wallGeo = null;
  }
  if (w.osmBridges?.hasBridges && w.osmBridges.bridges) {
    const sb = bridgeStructures(w.osmBridges.bridges, ground0, C.roads, C.rail, ground0, (x, y) => (w.sp0.wet(x, y) ? (w.lakes?.at(x, y) ?? ground0(x, y)) + 0.12 : null)); if (sb.rails.length) w.rail = railWall(sb.rails);
    if (sb.index.length) {
      const bMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
      bMat.userData.pbr = { roughness: 0.86 };
      const bMesh = new Mesh(geo(sb, false), track(surfaced(bMat, SURF.slab, "wall")));
      bMesh.name = "osm-bridges";
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      w.markRefl?.(bMesh);
      scene.add(bMesh);
    } else {
      free(sb.position, sb.color, sb.index);
    }
    w.osmBridges.bridges = null;
  }
  const wmat = Object.assign(waterMat(), { side: DoubleSide, polygonOffset: !sea, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }); // (a pool lies on its ground; the sea lies under its islands: pulled forward it drew over their land from 500 m on)
  wmat.uniforms.uGB.value = GB.uGB.value; wmat.uniforms.uGHalf.value = half; wmat.uniforms.uOpaque.value = sea ? 1 : 0;
  const waterMeshes = [];
  if (sea) { groundM.material.dispose(); groundM.material = wmat; groundM.receiveShadow = false; waterMeshes.push(groundM); }

  const flat = (c, o = {}, ao = 0, rough = 0.88) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c, ...o }); m.userData.pbr = { roughness: rough }; return ao ? grounded(m, ao) : m; };
  const texUse = w.texUse = []; // [material, texture name, mode] — filled in when the KTX2 files arrive (houses.js: the glass; clean tier: the small albedos)
  const wetMats = w.wetMats = [], kerbs = []; // (kerbs: [mesh, x, y of its part's middle, its height])
  const add = (g, m, recv = true) => { const x = new Mesh(g, m); x.receiveShadow = recv; scene.add(x); return x; };
  const isleShore = C.isles && polyGrid(C.isles);
  if (C.parks?.length) {
    const pb = w.step ? yield* draped(C.parks, PARK, 0.05, w.uncut || ground0, { step: w.step, half: size / 2, wet: w.lakes && ((x, y) => w.lakes.at(x, y) != null && !(isleShore && !w.sp0.wet(x, y))), near: isleShore ? (x, y) => w.lakes?.shore(x, y) || isleShore.touch(x, y, 4) : w.lakes?.shore }) : polygons(C.parks, PARK, 0.05, ground0), up = topOf([pb]), cut = w.cut?.at; w.lawn = w.park = cut ? (x, y) => { const z = up(x, y); return z > cut(x, y) + 0.02 ? -Infinity : z; } : up; // (park: the parks alone, cover.js grass)
    const woods = hex3(WOODS), pg = geo(pb), col = pg.attributes.color, xy = pg.attributes.uv;
    for (let i = 0; i < col.count; i++) { const x = xy.getX(i), y = xy.getY(i), k = 0.99 + 0.07 * Math.sin(x / 23) * Math.cos(y / 31), q = !wooded ? 0 : [[-25, 0], [25, 0], [0, -25], [0, 25]].reduce((s, [a, b]) => s + (wooded(x + a, y + b) ? 0.25 : 0), 0); // (a slow wave: by chance per point, the small triangles showed as facets)
      col.setXYZ(i, ...[col.getX(i), col.getY(i), col.getZ(i)].map((v, j) => (v + (woods[j] - v) * q) * k)); } // (a wood mapped as a park lay in bright lawn pieces with hard edges over the forest's hill)
    const gm = surfaced(flat(-1, {}, 0.45, 0.90), SURF.grass); if (w.cut) cutAway(gm); texUse.push([add(pg, gm).material, "grass", 1]);
    add(geo(polygonBorders(wooded ? C.parks.filter((r) => { let n = 0; for (let i = 0; i < r.length; i += 2) if (wooded(r[i], r[i + 1])) n++; return n < r.length / 4; }) : C.parks, "#c8c0b0", "#989083", 0.06, -0.32, 0.28, w.uncut || ground0, 0.10, false, Infinity, w.step ? 8 : Infinity), false), surfaced(flat(-1, {}, 0.45, 0.86), SURF.slab));
  }
  if (past.length) { // (level with the square's own; the street tiles', laid on the ground, begins past it: detail/draw.js SQUARE. At the square's edge it hung metres over this one, and under its rim one saw a bar of sand across the river)
    w.pastWater = 600; // (as far as the ground here: `size`)
    const wetG = polyGrid(past), dryR = (C.land_out || []).concat(C.isles_out || []), dryG = dryR.length ? polyGrid(dryR) : null;
    w.pastAt = (x, y) => (wetG.inside(x, y) >= 0 && !(dryG && dryG.inside(x, y) >= 0) ? (level?.at(x, y) ?? ground0(x, y)) + 0.12 : null);
    const pm = add(geo(polygons(past, WATER, 0.12, ground0, (k, x, y) => level?.at(x, y) ?? ground0(x, y), islesIn(C.isles_out))), wmat, false); pm.renderOrder = 2; pm.userData.pools = true; waterMeshes.push(pm);
  }
  if (C.land_out?.length) add(geo(polygons(C.land_out, GROUND, 0.13, (x, y) => Math.max(ground0(x, y), (level?.at(x, y) ?? -Infinity) + 0.3))), flat(-3));
  if (C.water?.length) {
    const wm = add(geo(polygons(C.water, WATER, 0.12, ground0, w.lakes?.of, islesIn(C.isles))), wmat, false); wm.renderOrder = 2; wm.userData.pools = true; waterMeshes.push(wm);
    if (!sea) {
      // (its top a hand over the land as drawn beside it, and feet stand on it)
      const G0 = w.uncut || ground0, bed0 = w.uncutPlane || w.plane, edge = w.step ? (x, y) => Math.min(G0(x, y), Math.max(...[[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([a, b]) => bed0(x + a, y + b))) + UNDER) : G0;
      const pb = polygonBorders(C.water, "#b9b1a2", "#75726a", 0.135, -0.34, 0.55, edge, 0, true, half - 1, w.step ? 4 : Infinity), pos = pb.position.slice(), idx = pb.index.slice(), all = polyGrid(C.water), isle = C.land?.length ? polyGrid(C.land) : null; for (const k of softPieces(pos, idx, (x, y) => all.inside(x, y) >= 0 && !(isle && isle.inside(x, y) >= 0), 0.3)) { idx.fill(0, k, k + 12); pb.index.fill(0, k, k + 12); } // (two outlines of one water meet: no stone edge through it)
      const kerb = add(geo(pb, false), surfaced(flat(-1, {}, 0.48, 0.88), SURF.slab)), was0 = w.lawn; let stone = topOf([{ position: pos, index: idx }]); w.lawn = (x, y) => Math.max(stone(x, y), was0 ? was0(x, y) : -Infinity);
      w.softShore = (soft) => { const off = softPieces(pos, idx, soft); if (!off.length) return; const slopes = softSlopes(pos, idx, off, 6, hasRelief ? 0.33 : 0.4, FILL.sand, "#a3936f"), up = topOf([slopes]), was = w.lawn; w.lawn = (x, y) => Math.max(up(x, y), was ? was(x, y) : -Infinity); /* (feet stand on it) */ for (const k of off) idx.fill(0, k, k + 12); stone = topOf([{ position: pos, index: idx }]); kerb.geometry.setIndex(new BufferAttribute(idx.slice(), 1)); add(geo(slopes, false), surfaced(flat(-1), SURF.soil)); }; // (a beach has no kerb: the street tiles know where sand lies, detail/draw.js floor)
    }
  }
  const laid = C.isles ? C.land.filter((r) => !C.isles.includes(r)) : C.land; // (an island is the ground itself, the water left open round it)
  if (laid?.length) { // (on relief it follows the hill as the parks do, and is cut where a street is: laid from rim to rim it lay over a street at Đồng Hới for 100 m)
    const own = !sea && hasRelief && w.step, lb = own ? yield* draped(laid, GROUND, 0.04, w.uncut || ground0, { step: w.step, half: size / 2 }) : sea && hasRelief ? yield* draped(laid, GROUND, 0.13, ground0, { step: 30, half: size / 2 }) : polygons(laid, GROUND, 0.13, ground0);
    const up = topOf([lb]), cut = own && w.cut?.at, pt = w.lawn, m = !sea ? surfaced(grounded(flat(-3), 0.5, true), SURF.slab) /* (the hill's own grass, wood floor and rock, as the ground beside it: the islands off Hạ Long were bare town paving) */ : flat(-3), lt = cut ? (x, y) => { const z = up(x, y); return z > cut(x, y) + 0.02 ? -Infinity : z; } : up; if (cut) cutAway(m); w.lawn = (x, y) => Math.max(lt(x, y), pt ? pt(x, y) : -Infinity); add(geo(lb), m);
  }
  if (C.reefs?.length) add(geo(polygons(C.reefs, "#8fd3c8", 0.14, ground0)), flat(-3, { transparent: true, opacity: 0.6 }), false);
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  // a river's ribbon is level across: the body's own surface where one is mapped, else the lower of its middle and banks
  const low = (r) => (x, y) => w.lakes?.at(x, y) ?? Math.min(ground0(x, y), ground0(x - r, y), ground0(x + r, y), ground0(x, y - r), ground0(x, y + r));
  if (riverRows.length) { const rm = add(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11, ground: low(w / 2) }), ground0)), wmat, false); rm.renderOrder = 2; waterMeshes.push(rm); }
  // streets: sidewalk band, kerb line, carriageway, markings (per-row ground isolates bridges from underpass streets)
  const bg = w.baseGround || ground0;
  const rg = w.rowGround || (() => ground);
  const brLift = (row) => w.osmBridges?.liftFor?.(row) || null;
  const isBr = (row) => !!w.osmBridges?.isBridgeRow?.(row);
  if (C.roads?.length) {
    const roads = trimRoads(C.roads, C.measured); // (a measured street draws its own: systems/street_measured.js)
    const toned = (hex, to, k) => (k ? `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + parseInt(to.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("")}` : hex); // (a side street leaves a measured one in the measured slabs' and asphalt's tone: frame.js joinRoads)
    const own = { value: C.half_m }, inside = (m) => outsideSquare(m, own, true); // (a street ends at the square's edge by the pixel: its ribbon goes on 0.6 of its half-width, and there the tile's painted ground showed on it and the tile's street did not. Đà Lạt)
    const st = (c, row, f) => (ROAD[c] ? f({ ...ROAD[c], w: row.w ?? ROAD[c].w }, c) : null); // (row.w: the fitted width)
    const feet = [], stood = (b) => { if (FEET_DRAWN && b.index.length) feet.push(footCopy(b)); return b; }; // (what a foot stands on: w.roadTop, below)
    const pm = add(geo(stood(ribbons(roads, (c, row) => st(c, row, (s) => (c === 5 ? { w: s.w, wBase: s.w, c: WALK, lift: PAVE.road(c), ground: rg(row), bridgeLift: brLift(row) } /* (a street for walkers alone, a promenade: paved from edge to edge) */ : c > 5 ? null : { w: s.w + (isBr(row) ? BRIDGE_SIDEWALK(c) : SIDEWALK(c)), wBase: s.w, in: s.w + 2 * KERB_M, c: toned(WALK, "#948f86", row.lead), lift: PAVE.walk, ground: rg(row), bridgeLift: brLift(row), sunk: w.sunk })), bg, w.plan))), inside(surfaced(flat(-2, {}, 0.6, 0.85), SURF.paving))).material;
    texUse.push([pm, "paving", 1]); wetMats.push(pm);
    const kb = ribbons(roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + 2 * KERB_M, wBase: s.w, in: s.w, liftIn: PAVE.road(c), c: KERB, lift: PAVE.walk, sides: { w: s.w + SIDEWALK(c), lift: PAVE.walk, d: 0.5, c: KERB_TOP, ground: bg }, ground: rg(row), bridgeLift: brLift(row), sunk: w.sunk })), bg, w.plan), parts = w.plan ? yield* planMesh(w.plan, { chunk: 384, ahead: w.planAhead, road: (row) => toned(ROAD[row[0]].c, "#5e5f61", row.lead), walk: WALK, kerb: KERB, sides: { lift: PAVE.walk, d: 0.5, c: KERB_TOP, ground: bg } }) : []; w.planAhead = null;
    // the plots behind the pavements begin at their height (world/apron.js), in the open ground's own look
    if (!sea) {
      const drawn = roads.filter((r) => ROAD[r[0]]), wide = (r) => (r.w ?? ROAD[r[0]].w) / 2, side = (r) => wide(r) + (isBr(r) || r[0] > 4 ? 0 : SIDEWALK(r[0]) / 2), street = streetAt(w.plan, segGrid(drawn, side), segGrid(drawn.filter(isBr), side));
      const lawn = w.lawn, plane = w.plane, floor = (x, y) => Math.max(plane(x, y), lawn ? lawn(x, y) : -Infinity), onBr = (row, ...c) => { const l = brLift(row); return !!l && (l(c[0], c[1]) > 0.05 || l(c[2], c[3]) > 0.05 || l((c[0] + c[2]) / 2, (c[1] + c[3]) / 2) > 0.05); };
      const bufs = [kb, ...parts.map((q) => q.side)], L = bufs.map(edgesOf); yield;
      const on = goesOn(drawn, side, (x, y) => Math.max(Math.abs(x), Math.abs(y)) > C.half_m - 0.05), A = yield* apron([...L.flat(), ...bareEdges(drawn, wide, PAVE.road, rg, (x, y, row, ...c) => !!w.plan?.shared(x, y) || onBr(row, ...c))].filter((e) => !on(e)), floor, street, (x, y) => w.lakes?.at(x, y) != null, streetTop(w.plan, segGrid(drawn, side), rg)); bufs.forEach((b, i) => strip(b, L[i])); yield;
      if (A.index.length) {
        w.aprons = A; const g = apronGeo(A, size, 40);
        const top = footTop(underfoot(A), 4); w.apron = top; w.lawn = (x, y) => Math.max(top(x, y), lawn ? lawn(x, y) : -Infinity); // (feet: world.js surface; apron(x, y): its height, -Infinity beside it)
        add(g, groundM.material).name = "aprons";
      }
      yield;
    }
    const km = add(geo(stood(kb)), inside(surfaced(flat(-3, {}, 0.45, 0.82), SURF.slab))).material;
    const am = add(geo(stood(ribbons(roads, (c, row) => st(c, row, (s) => (c === 5 ? null : { ...s, c: toned(s.c, "#5e5f61", row.lead), wBase: s.w, lift: PAVE.road(c), ground: rg(row), bridgeLift: brLift(row) })), bg, w.plan))), inside(surfaced(flat(-4, {}, 0.45, 0.84), SURF.asphalt))).material;
    texUse.push([am, "asphalt", 1]); wetMats.push(am);
    { // the strips between two carriageways, at a median's own height (world/medians.js)
      const one = (r) => C.edges?.get(r.src || r)?.oneway || 0, M = yield* medians(roads, { one, road: w.sp0.road, ground: rg, kerb: hex3(KERB), top: hex3(KERB_TOP), bar: bars(roads, { touch: w.sp0.hit, green: C.parks, wet: w.sp0.wet, rail: w.sp0.rail, zebras: w.zebras, skip: (x, y) => w.osmBridges?.lift?.(x, y) > 0.05 || !!C.measured?.inside(x, y, 1) }) });
      if (M.index.length) { w.median = topOf([M], 4); add(geo(M), km).name = "medians"; } w.medianM = M.metres; yield; // (feet and wheels: world.js surface)
    }
    for (const q of parts) { // (the kerb and the upright outer edge wear one stone: one mesh, one call)
      const n = q.kerb.position.length / 3, k = q.kerb; for (const f of ["position", "color", "uv"]) if (k[f]) { const v = new k[f].constructor(k[f].length + q.side[f].length); v.set(k[f]); v.set(q.side[f], k[f].length); k[f] = v; }
      const i = new Uint32Array(k.index.length + q.side.index.length); i.set(k.index); q.side.index.forEach((v, j) => { i[k.index.length + j] = v + n; }); k.index = i; k.sides = true;
    }
    for (const q of parts) for (const [k, m] of [["walk", pm], ["kerb", km], ["road", am]]) if (q[k].index.length) { const x = add(geo(stood(q[k])), m); if (k === "kerb") { x.geometry.computeBoundingSphere(); kerbs.push([x, q.x, q.y, x.geometry.boundingSphere.center.y]); } } // (in parts: what is behind the camera is not drawn, and a kerb only near by)
    if (FEET_DRAWN) w.roadTop = footTop(feet); // (feet: world.js surface)
    for (const m of scene.children) if (m.material === pm || m.material === km || m.material === am) m.name ||= "street"; // (what a foot stands on, by name)
    const low = (z) => !(w.osmBridges?.lift?.(z.x, z.y) > 0.4), across = (w.zebras || []).concat(w.laneMarks?.stops || []).filter(low);
    const paintM = flat(-6); w.roadPaint = (b) => add(geo(b), paintM); // (more of it once the signs and the level crossings are in: systems/signs.js, crossings.js)
    w.roadPaint(zebraBands(across, w.streetGround || bg));
    w.roadPaint(markings(joined(trimRoads(C.roads, C.measured, true)).filter((r) => r[0] < 6), (row) => lanesOn(C.edges?.get(row.src), row[0], row.w ?? ROAD_W[row[0]]), bg, rg, across, (w.laneMarks?.arrows || []).filter(low), w.plan));
  }
  // a tier-A rail bridge model's deck (GLB extras "rail": [h, x0, y0, x1, y1…] from the row's x, y): rails and trains ride
  // on it, easing down to the ground over 40 m past its ends (Long Biên: the track leaves the deck at the station)
  const decks = (C.lmRows || []).flatMap((r) => { const d = r.asset && kitInfo(r.asset)?.landmark?.rail; return d ? [[r.x, r.y, d]] : []; });
  const railG = w.railG = !decks.length ? bg : (x, y) => {
    let lift = 0;
    for (const [ox, oy, d] of decks) for (let i = 1; i + 3 < d.length; i += 2) {
      const ax = ox + d[i], ay = oy + d[i + 1], bx = ox + d[i + 2], by = oy + d[i + 3], L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)), e = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
      lift = Math.max(lift, d[0] * Math.max(0, Math.min(1, 1 - (e - 4) / 40)));
    }
    return bg(x, y) + lift;
  };
  const metro = (C.rail || []).filter((r) => r[0]); // (the railway: systems/crossings.js)
  if (metro.length) {
    add(geo(ribbons(metro, (k) => ({ w: k ? 7 : 5, c: k ? "#9a8f84" : "#7d6e62", lift: 0.24 }), railG)), flat(-5));
    add(geo(ribbons(metro.flatMap((row) => [-0.75, 0.75].map((o) => offsetRow(row, o))), () => ({ w: 0.14, c: "#cfd3d6", lift: 0.3 }), railG)), flat(-7));
  }
  const water = wmat.uniforms;
  let dusk3 = 0;

  // Half-resolution live planar reflection for lake/river water in WebGL "real" tier
  let reflRT = null, reflCam = null, reflW = 0, reflH = 0, lastReflT = -Infinity, inRefl = false, curT = 0;
  const _sz = new Vector2(), _dir = new Vector3(), _tgt = new Vector3(), _lastPos = new Vector3(Infinity, 0, 0), _lastDir = new Vector3();
  const _clipWorld = new Plane(), _clipView = new Plane(), _clipN = new Vector3(0, 1, 0), _domeOrig = new Vector3();
  const softGpu = isSoftwareGpu(rendererName(renderer));
  const canPlanar = waterMeshes.length > 0 && !softGpu && ((renderer?.isWebGLRenderer && typeof WebGLRenderTarget === "function") || (!!w.gpu && !!renderer?.isWebGPURenderer));
  let wMinX = Infinity, wMaxX = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
  const levels = []; // (per corner of a mapped body: its surface's height, where water is level: w.lakes)
  const shores = []; // (their corners x, z and how far off they count: the meshes' own arrays leave the memory once they are on the card)
  if (canPlanar && !sea) {
    for (const [k, r] of (C.water || []).entries()) { // (seen from eight times its width: a fountain's basin two streets away mirrors nothing one could see)
      const xs = r.filter((_, i) => !(i & 1)), ys = r.filter((_, i) => i & 1), reach = Math.min(220, Math.max(40, 8 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))));
      xs.forEach((x, i) => { if (w.lakes) levels[shores.length / 3] = w.lakes.of(k, x, ys[i]); shores.push(x, -ys[i], reach); });
    }
    for (const wm of waterMeshes) {
      const a = wm.userData.pools ? null : wm.geometry?.attributes.position?.array; if (a) for (let i = 0; i < a.length; i += 3) shores.push(a[i], a[i + 2], 220);
      wm.geometry?.computeBoundingBox?.();
      const bb = wm.geometry?.boundingBox;
      if (!bb) continue;
      if (bb.min.x < wMinX) wMinX = bb.min.x;
      if (bb.max.x > wMaxX) wMaxX = bb.max.x;
      if (bb.min.z < wMinZ) wMinZ = bb.min.z;
      if (bb.max.z > wMaxZ) wMaxZ = bb.max.z;
    }
  }
  // is any water near enough to see things in it? (asked again every 10 m: the whole scene was drawn a second time for a mirror that stood behind three streets)
  const shoreAt = { x: Infinity, z: 0, on: false, near: [] };
  const waterNear = (x, z) => { // (and before the camera, within 65° of its middle, or beside it)
    if (sea) return true;
    if (Math.hypot(x - shoreAt.x, z - shoreAt.z) > 10) {
      Object.assign(shoreAt, { x, z, on: w.water?.(x, -z) != null, near: [], level: undefined });
      let best = Infinity;
      for (let i = 0; i < shores.length; i += 3) {
        const d = Math.hypot(shores[i] - x, shores[i + 1] - z);
        if (d >= shores[i + 2]) continue;
        shoreAt.near.push(shores[i], shores[i + 1]);
        if (d < best && levels[i / 3] !== undefined) [best, shoreAt.level] = [d, levels[i / 3]]; // (the mirror lies on the nearest body)
      }
    }
    const n = shoreAt.near, l = Math.hypot(_dir.x, _dir.z) || 1;
    return shoreAt.on || n.some((v, i) => { if (i & 1) return false; const u = v - x, q = n[i + 1] - z, d = Math.hypot(u, q); return d < 25 || (u * _dir.x + q * _dir.z) / l > 0.42 * d; });
  };
  const REFL_LAYER = w.REFL_LAYER ?? 2, MIRROR = 90, REFL_FAR = 900, REFL_MIN_DT = 1 / 30;
  const reflStats = w.reflStats = { mask: REFL_LAYER, far: REFL_FAR, renders: 0, skipped: 0, lastMs: 0 };
  const updatePlanarReflection = () => {
    if (!canPlanar || inRefl || (w.gpu && !w.gpuInited) || w.lodTier === "clean" || !w.levelsOn || camera.position.y > MIRROR) { // (from high up one looks into the water, not along it; what the mirror's camera still held then stood on the river as light and dark patches)
      water.uReflOn.value = 0;
      return;
    }
    if (!sea && wMinX <= wMaxX && (camera.position.x < wMinX - 280 || camera.position.x > wMaxX + 280 || camera.position.z < wMinZ - 280 || camera.position.z > wMaxZ + 280)) {
      water.uReflOn.value = 0;
      return;
    }
    camera.getWorldDirection(_dir);
    if (!waterNear(camera.position.x, camera.position.z)) { water.uReflOn.value = 0; return; }
    const wy = sea
      ? ground0(camera.position.x, -camera.position.z) - 0.3
      : (shoreAt.level ?? ground0(camera.position.x, -camera.position.z)) + 0.115;
    if (camera.position.y <= wy + 0.08) { water.uReflOn.value = 0; return; }
    renderer.getSize(_sz);
    if (_sz.x < 16 || _sz.y < 16) return;
    const pr = Math.min(renderer.getPixelRatio?.() || 1, 1.5);
    const rw = Math.max(128, Math.round(_sz.x * pr * 0.42)), rh = Math.max(96, Math.round(_sz.y * pr * 0.42));
    if (!reflRT) {
      const RT = w.gpu?.RenderTarget || WebGLRenderTarget;
      reflRT = new RT(rw, rh, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
      reflCam = new PerspectiveCamera(camera.fov, camera.aspect, camera.near, Math.min(camera.far, REFL_FAR));
      reflCam.layers.set(REFL_LAYER);
      reflW = rw; reflH = rh;
    } else if (rw !== reflW || rh !== reflH) {
      reflRT.setSize(rw, rh);
      reflW = rw; reflH = rh;
    }
    camera.getWorldDirection(_dir);
    const camMoved = _lastPos.distanceToSquared(camera.position) > 0.01 || _lastDir.dot(_dir) < 0.99996;
    const elapsed = Math.abs(curT - lastReflT);
    if (lastReflT > -1e6 && (elapsed < REFL_MIN_DT || (!camMoved && elapsed < 0.12))) {
      reflStats.skipped++;
      water.uReflOn.value = 1;
      return;
    }
    _lastPos.copy(camera.position); _lastDir.copy(_dir); lastReflT = curT;
    reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.near = camera.near;
    reflCam.far = Math.min(camera.far, REFL_FAR);
    reflStats.far = reflCam.far;
    reflCam.zoom = camera.zoom; reflCam.coordinateSystem = camera.coordinateSystem;
    reflCam.updateProjectionMatrix();
    reflCam.position.set(camera.position.x, 2 * wy - camera.position.y, camera.position.z);
    _tgt.set(camera.position.x + _dir.x * 100, 2 * wy - (camera.position.y + _dir.y * 100), camera.position.z + _dir.z * 100);
    reflCam.up.set(0, 1, 0);
    reflCam.lookAt(_tgt);
    reflCam.updateMatrixWorld(true);

    // Oblique near-plane clipping (Lengyel 2007) at water level so DoubleSide ground/roads below wy never occlude reflections
    const clipY = wy + 0.005;
    _clipWorld.set(_clipN, -clipY);
    _clipView.copy(_clipWorld).applyMatrix4(reflCam.matrixWorldInverse);
    const cx = _clipView.normal.x, cy = _clipView.normal.y, cz = _clipView.normal.z, cw = _clipView.constant;
    const P = reflCam.projectionMatrix.elements;
    const qx = (Math.sign(cx) + P[8]) / P[0];
    const qy = (Math.sign(cy) + P[9]) / P[5];
    const qz = -1;
    const qw = (1 + P[10]) / P[14];
    const cDotQ = cx * qx + cy * qy + cz * qz + cw * qw;
    if (cDotQ > 1e-4) {
      const s = (w.gpu ? 1 : 2) / cDotQ; // (WebGPU's clip space: depth 0 … 1, not −1 … 1)
      P[2] = cx * s;
      P[6] = cy * s;
      P[10] = cz * s + (w.gpu ? 0 : 1);
      P[14] = cw * s;
    }

    inRefl = true;
    const prevRT = renderer.getRenderTarget?.() ?? null;
    const prevSm = renderer.shadowMap.autoUpdate;
    const vis = waterMeshes.map((m) => { const v = m.visible; m.visible = false; return v; });
    if (w.dome) {
      _domeOrig.copy(w.dome.position);
      w.dome.position.copy(reflCam.position); w.dome.updateMatrixWorld();
    }
    renderer.shadowMap.autoUpdate = false;
    const rt0 = performance.now();
    try {
      renderer.setRenderTarget(reflRT);
      renderer.clear();
      renderer.render(scene, reflCam);
      reflStats.renders++;
      reflStats.lastMs = +(performance.now() - rt0).toFixed(2);
      water.uReflTex.value = reflRT.texture;
      water.uReflMat.value.multiplyMatrices(reflCam.projectionMatrix, reflCam.matrixWorldInverse);
      water.uReflOn.value = 1;
    } finally {
      if (w.dome) { w.dome.position.copy(_domeOrig); w.dome.updateMatrixWorld(); }
      for (let i = 0; i < waterMeshes.length; i++) waterMeshes[i].visible = vis[i];
      renderer.shadowMap.autoUpdate = prevSm;
      renderer.setRenderTarget(prevRT);
      inRefl = false;
    }
  };

  // The swimmer drawn alone, as the camera sees them, for the water's shader: blended over their body the water hid it
  // (its light is ten times a dark shirt's: a white ghost). Only while w.swimmer is set (mode.js), in the real look.
  const SWIM_LAYER = 3;
  let bodyRT = null, bodyCam = null;
  const _clear = new Color();
  const drawSwimmer = () => {
    water.uBodyOn.value = 0;
    if (!w.swimmer || !canPlanar || (w.gpu && !w.gpuInited) || w.lodTier === "clean") return;
    renderer.getDrawingBufferSize(_sz);
    const rw = Math.max(16, Math.round(_sz.x * 0.75)), rh = Math.max(16, Math.round(_sz.y * 0.75));
    if (!bodyRT) {
      bodyRT = new (w.gpu?.RenderTarget || WebGLRenderTarget)(rw, rh, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
      bodyCam = new PerspectiveCamera();
    } else if (rw !== bodyRT.width || rh !== bodyRT.height) bodyRT.setSize(rw, rh);
    w.swimmer.traverse((o) => { if (o.isMesh) o.layers.enable(SWIM_LAYER); });
    bodyCam.copy(camera, false); bodyCam.layers.set(SWIM_LAYER);
    const prevRT = renderer.getRenderTarget?.() ?? null, prevSm = renderer.shadowMap.autoUpdate, bg = scene.background, ca = renderer.getClearAlpha();
    renderer.getClearColor(_clear);
    scene.background = null; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0x000000, 0);
    try {
      renderer.setRenderTarget(bodyRT);
      renderer.clear();
      renderer.render(scene, bodyCam);
      water.uBody.value = bodyRT.texture;
      water.uBodyMat.value.multiplyMatrices(bodyCam.projectionMatrix, bodyCam.matrixWorldInverse);
      water.uBodyOn.value = 1;
    } finally {
      scene.background = bg; renderer.shadowMap.autoUpdate = prevSm; renderer.setClearColor(_clear, ca); renderer.setRenderTarget(prevRT);
    }
  };

  let ripCursor = 0;
  w.splash = (x, y, strength = 1.0) => {
    const arr = water.uRipples?.value;
    if (arr?.length) {
      arr[ripCursor++ % arr.length].set(x, -y, curT % 3600, 0.4 * Math.max(0.15, Math.min(2.0, strength))); // (0.4: rings to see on the water, not white hoops over who swims in them)
    }
    w.vfx?.spawnSplash?.(x, w.water?.(x, y) ?? 0, -y, strength);
  };

  return {
    levelsOn() { // (after the first picture: the hand-wide slits beside the streets, 1.7 s of work: in idle turns and behind the streets and houses round the player, which came 7 s late for it; from 11 s on, with a graphics chip from 45 s on (else it took 2 s of the first half minute's pictures), in every turn, for a page that is never idle: 6 ms, and a quarter of a picture's time where that is over 100 ms, no graphics chip)
      const g = w.slits?.(), t0 = performance.now(), idle = globalThis.requestIdleCallback, calm = isSoftwareGpu(rendererName(w.renderer)) ? 11000 : 45000; w.slits = null; let asked = t0;
      const next = () => { asked = performance.now(); if (idle && asked - t0 < calm) idle(go, { timeout: 200 }); else setTimeout(go, 8); };
      const go = (d) => { const t = performance.now(), most = d && !d.didTimeout ? d.timeRemaining() - 1 : Math.max(6, !d && asked > t0 && t - asked > 100 ? (t - asked) / 4 : 0); do if (w.disposed || g.next().done) return; while (performance.now() - t < most); next(); };
      if (g) setTimeout(go, 5000);
    },
    mirror() { updatePlanarReflection(); drawSwimmer(); }, // (once everything has its place: world.js drawAll)
    update(t) {
      curT = t; const eye = w.camera.position; for (const [m, x, y, z] of kerbs) m.visible = Math.max(Math.abs(eye.x - x), Math.abs(eye.z + y)) < 192 + 300 && eye.y - z < 300;
      water.t.value = t % 3600;
      const envT = w.env?.(), wet = RAINU.uWet.value, dryEnv = 0.38 * (1 - 0.9 * dusk3);
      const wetRamp = Math.min(1, Math.max(0, (wet - 0.005) / 0.25));
      const wetIntensity = wet > 0.005 ? dryEnv + (Math.max(dryEnv, 1.1 * wet) - dryEnv) * wetRamp : dryEnv;
      ROAD_SKY.value = wetIntensity / (scene.environmentIntensity || 1);
      for (const m of wetMats) {
        skyShare(wear(m, false));
        const wm = wear(m);
        if (!wm.isMeshStandardMaterial) continue;
        if (envT && wm.envMap !== envT) { wm.envMap = envT; wm.needsUpdate = true; }
        wm.envMapIntensity = wetIntensity;
      }
    },
    setDay({ night, dusk = 0, el, top, mid, hor, sunDir }) {
      dusk3 = dusk;
      lastReflT = -Infinity;
      _lastPos.set(Infinity, 0, 0);
      water.sky.value.copy(hor); water.skyMid.value.copy(mid || hor); water.skyTop.value.copy(top); water.refl.value.set(el < 0 ? "#141a20" : "#366045"); water.sun.value.copy(sunDir); water.sunC.value.copy(w.sun.color).multiplyScalar((el < 0 ? 0.04 : 1) * (1 - 0.9 * Math.max(w.rainLevel || 0, w.cloudLevel || 0))); // (cloud before the sun: hardly any glitter)
      water.glow.value = night;
      water.deep.value.set(el < 0 ? "#06131e" : "#196e84"); water.shallow.value.set(el < 0 ? "#0b222a" : "#49c8bd");
    },
    dispose() {
      reflRT?.dispose(); bodyRT?.dispose();
      reflRT = bodyRT = null;
      water.uReflOn.value = water.uBodyOn.value = 0;
    },
  };
} });
