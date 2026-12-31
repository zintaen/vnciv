// The buildings: one mesh per tile with a material per group (facade atlases lit at night, roofs), each tile in three
// meshes crossfaded by the camera's distance; the rooftop water tanks; the collision and camera rays (logic.js
// blocker). And the kit houses and blocks the kit relay lays near the player (systems/kit.js relay): kitHouse,
// kitBlock.
import { Box3, BufferGeometry, Color, CylinderGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, Mesh, MeshLambertMaterial, MeshStandardMaterial, Sphere, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { buildings, hex3, MAT, roadIndex, oldFabric, heightGrid, createFarAccum, finishFarAccum, freeFarAccum, roofLevel } from "../geom.js";
import { hidden, placeRow, standIn } from "../landmarks.js";
import { SURF, surfaced } from "../lmdraw.js";
import { getAsset, kitPlaces, kitInfo } from "../assets.js";
import { heightOf, lookTags, blocker, toMap } from "../logic.js";
import { corners, redLamps, TALL } from "../world/redlamps.js";
import { debiasGhslRows } from "../heights.js";
import { wear } from "../look/shade.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, geo, freeGeoScratch, M, merge, instanced, cachedFacade, prewarmPbr, computeNormalsQ8, COLONIAL_WIKI, holed, farWindows, NIGHT } from "../world/materials.js";
import { neighbours, typicalFronts } from "../world/typical.js";
import { box } from "../world/meshes.js";
import { deckMat, decksGeo, decksOf } from "../world/decks.js";
import { shoreFeet } from "../world/stilts.js";
import { frontProps } from "../world/place.js";
import { isFront } from "../measured/frame.js";
import { free } from "../../../core/util.js";
/** m a kit model is lifted so its lowest point (kit.json min y: tyres squashed a few cm under 0) stands on the surface. */
export const kitDy = (name) => Math.max(0, -(kitInfo(name)?.min?.[1] ?? 0));

// a lit window's glow at full night (was 1.15: through the bloom whole blocks turned into white blobs)
const WINDOW_GLOW = 0.6;
register("scene", { id: "houses", order: 200, pause: true, *build(w) {
  const { C, half, occ, allB, ground, baseGround, scene, camera, keep, aniso, texUse } = w;
  const gnd = baseGround || ground;
  // buildings: one mesh, a material per group (facade atlases lit at night, roofs)
  // in tiles (about 500 m), so the camera and the shadow pass skip what they do not see
  const roadD = roadIndex(C.roads), tile = Math.max(250, (half * 2) / 12), tiles = new Map(); // (≈250 m: finer culling)
  // landmarks.json places (landmarks.js) replace the plain blocks under them; the kit's own landmark models keep theirs
  const lmRows = C.lmRows || [], lmHide = hidden(lmRows);
  // a kit "place" model (a fountain lake: Hồ Con Rùa) clears the blocks whose middle falls within its footprint's circle
  const clear = kitPlaces(C.id).map(([, a]) => [a.place.x, a.place.y, Math.max(a.size[0], a.size[2]) / 2]).concat((C.statues || []).map((r) => [r.x, r.y, 6]), (C.memorials || []).map((r) => [r.x, r.y, 0.5])); // (a statue's own small OSM block: its plinth, drawn by systems/landmarks.js)
  // a tier-A model also drops the blocks whose middle lies under its low parts (below 8 m: an islet, a bridge deck, a
  // pier, a tower's base), on a 2 m grid; for places OSM gives as a line or a point (no outline to drop by)
  const under = new Set();
  for (const r of lmRows) {
    const a = r.asset && (getAsset(r.asset) || getAsset(`${r.asset}@1`)), g = a?.geometry; if (!g || r.ring) continue;
    const P = g.attributes.position.array, I = g.index ? g.index.array : [...Array(P.length / 3).keys()];
    for (let t = 0; t + 2 < I.length; t += 3) {
      const q = [I[t], I[t + 1], I[t + 2]].map((i) => [P[i * 3] + r.x, P[i * 3 + 1], r.y - P[i * 3 + 2]]);
      if (q.some((v) => v[1] > 8)) continue;
      const x0 = Math.floor(Math.min(...q.map((v) => v[0])) / 2), x1 = Math.floor(Math.max(...q.map((v) => v[0])) / 2), y0 = Math.floor(Math.min(...q.map((v) => v[2])) / 2), y1 = Math.floor(Math.max(...q.map((v) => v[2])) / 2);
      if ((x1 - x0) * (y1 - y0) > 100) continue; // (a long sliver: its box is not its footprint)
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) under.add(i * 65536 + j);
    }
  }
  const hideR = lmRows.flatMap((r) => (r.asset && kitInfo(r.asset)?.landmark?.hide || []).map((f) => { const q = []; for (let i = 0; i + 1 < f.length; i += 2) q.push([r.x + f[i], r.y + f[i + 1]]); return q; }));
  const red = lmRows.flatMap((r) => { const P = r.asset && (getAsset(r.asset) || getAsset(`${r.asset}@1`))?.geometry?.attributes.position; if (!P) return []; let m = 0; for (let i = 1; i < P.count; i++) if (P.getY(i) > P.getY(m)) m = i; return P.getY(m) < TALL ? [] : [[r.x + P.getX(m), gnd(r.x, r.y) + P.getY(m) + 0.5, P.getZ(m) - r.y]]; }); // (a tall model's: on its highest point)
  const inR = (q, x, y) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; };
  const hideAt = (b) => { if (!hideR.length) return false; let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; n++; } return hideR.some((q) => inR(q, x / n, y / n)); }; // (a model's own "hide" outlines: the blocks it replaces)
  const plinth = (b) => { const [mx, my] = midXY(b); return (C.statues || []).some((r) => Math.hypot(mx - r.x, my - r.y) < 6); }; // (not drawn: `clear`; the statue holds its own ground, systems/placement.js: that block stood there unseen, 5.8 m high round the one in Bến Tre)
  const midXY = (b) => { let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; n++; } return [x / n, y / n]; };
  const mid = (b) => { const [x, y] = midXY(b); return Math.floor(x / 2) * 65536 + Math.floor(y / 2); };
  const cleared = (b) => clear.length > 0 && clear.some(([x, y, r]) => { const [mx, my] = midXY(b); return Math.hypot(mx - x, my - y) < r; });
  const tags = lookTags(C.look);
  const alreadyDebiased = !!C.ghslDebiased || (C.rules || []).some((r) => typeof r === "string" && r.includes("unmappedShare"));
  const debiasedB = alreadyDebiased ? allB : debiasGhslRows(allB, tags, 100, 3.2, true);
  if (!alreadyDebiased) { w.allB = debiasedB; C.ghslDebiased = true; }
  for (const row of debiasedB) { if (isFront(row) /* (systems/street_measured.js) */ || lmHide(row) || (under.size && under.has(mid(row))) || hideAt(row) || cleared(row)) continue; if (heightOf(row) >= TALL) for (const [x, y] of corners(row)) red.push([x, gnd(...midXY(row)) + heightOf(row) + 0.8, -y]); const k = `${Math.floor(row[2] / tile)},${Math.floor(row[3] / tile)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(row); }
  { const p = redLamps(red); if (p) { keep(p.geometry); scene.add(p); } }
  const ta0 = performance.now(), grid = heightGrid(debiasedB, half);
  // G1.7: colonial-era facades within 220 m of these French-era landmarks (by Wikidata id, when the scene lists them):
  // TP.HCM Notre-Dame cathedral, Central Post Office, Opera House, City Hall, Fine Arts Museum; Hà Nội Opera House, Bắc
  // Bộ Phủ, St Joseph's Cathedral, National Museum of Vietnamese History. A styling rule, not a heritage map.
  const coAt = (C.landmarks || []).filter((l) => COLONIAL_WIKI.has(l.wiki));
  const bopt = { region: C.origin?.lat > 18 ? "red_river" : "" /* (north or south: typical.js) */, place: C.map && C.origin ? (x, y) => { const [u, v] = toMap(C, x, y), m = C.map.m_per_unit || 200; return [u * m, -v * m]; } : null /* (the same house in the street tiles: detail/draw.js origin) */, tags, roadD, old: oldFabric(debiasedB, C.zones), detail: !occ, grid, blocks: !occ && !!getAsset("mr_shop"), colonial: !occ && coAt.length ? (x, y) => coAt.some((l) => (l.x - x) ** 2 + (l.y - y) ** 2 < 220 * 220) : null, slopedGround: !!w.slopedGround, land: w.plane };
  const isClean = w.lodTier === "clean" || occ;
  const pxFor = (k) => (isClean ? 64 : (k === "shop" || k === "house" ? 256 : 128));
  const kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => cachedFacade(w.renderer, k, pxFor(k), s, aniso));
  for (const f of kinds) { if (!f.map.userData?.shared) { f.map.anisotropy = f.lit.anisotropy = aniso; keep(f.map); keep(f.lit); } }
  const bmats = [];
  bmats[MAT.SHOP] = kinds[0]; bmats[MAT.PLAIN] = kinds[1]; bmats[MAT.HOUSE] = kinds[2]; bmats[MAT.APT] = kinds[3]; bmats[MAT.GLASS] = kinds[4];
  // glass: a light PBR surface reflecting the sky (an environment from the sky dome, setDay); the rest Lambert
  const facadeMats = bmats.map((f, k) => holed(k === MAT.GLASS ? new MeshStandardMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0, roughness: 0.22, metalness: 0.45 })
    : new MeshLambertMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 }), "box"));
  for (const k of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT]) surfaced(facadeMats[k], SURF.plaster, "wall"); // (the surface atlas, lmdraw.js)
  typicalFronts(farWindows(facadeMats[MAT.PLAIN], NIGHT.uWindows), NIGHT.uWindows); facadeMats[MAT.PLAIN].userData.wall = true; // (physics/breach.js)
  texUse.push([facadeMats[MAT.GLASS], "glass", 3]);
  facadeMats[MAT.ROOF] = surfaced(holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), "box"), SURF.plaster); // (a cement roof)
  facadeMats[MAT.PITCH] = surfaced(holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), "box"), SURF.rooftile, "roof"); // (ngói, tôn: 1024^2 PBR in real, roof_ngoi_albedo in clean)
  texUse.push([facadeMats[MAT.PITCH], "roof_ngoi", 1]);
  if (occ) { const grey = holed(new MeshLambertMaterial({ color: "#a3a19c" }), "box"); for (let k = 0; k < facadeMats.length; k++) facadeMats[k] = grey; }
  // PBR hints for the real look (look/shade.js): plaster and paint rough, tiles a little less, glass keeps its own
  for (const [k, p] of [[MAT.SHOP, 0.82], [MAT.PLAIN, 0.9], [MAT.HOUSE, 0.86], [MAT.APT, 0.8], [MAT.ROOF, 0.93], [MAT.PITCH, 0.72]]) facadeMats[k].userData.pbr = { roughness: p };
  const bgeo = { n: 0, styles: {}, tanks: [], kit: [], blocks: [] };
  const tileRows = [...tiles.values()];
  bopt.near = neighbours(tileRows.flat()); let from = 0; // (over a tile's edge too; from: a tile's first house among them all)
  // building tiles (≈250 m, frustum-culled by the camera and the shadow pass), each in three meshes crossfaded by the
  // distance of each vertex from the camera (assets.js lodPatch): near = the footprints with their roofs; its details
  // (awnings, balconies, parapets, stair heads) within TILE_D[1]; far = one oriented box with a flat roof per
  // building (geom.js far) beyond TILE_D[0], all tiles' in one mesh (a group per material: ~6 draw calls, not one per
  // tile and material; the fade is by each vertex's distance). One-instance InstancedMeshes: the fade is a per-instance
  // attribute.
  const PIECE = 16, SLICE_MS = 3, AHEAD = 120; // (houses a step; ms a frame; m before a tile's houses are wanted)
  const tileLod = [], tileOne = (g, mat, c) => {
    const matFor = Array.isArray(mat) ? mat.map((m) => wear(m)) : wear(mat);
    const m = new InstancedMesh(g, matFor, 1);
    m.setMatrixAt(0, tmpM.makeTranslation(c.x, 0, c.z)); m.computeBoundingSphere();
    g.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(4), 4));
    m.userData.cast0 = true; m.castShadow = w.casts; m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  for (const rows of tileRows) shoreFeet(rows, w.sp0.wet, gnd);
  const totalFarRows = tileRows.reduce((s, r) => s + r.length, 0);
  let farAccum = totalFarRows ? createFarAccum(totalFarRows) : null;
  let farM = null;
  try {
    for (const rows of tileRows) {
      yield;
      const b = buildings(rows, gnd, { ...bopt, from, farInto: farAccum, metaOnly: true }); // (the far boxes + tile metadata; near geometry built lazily on demand)
      bgeo.n += b.n; for (const v of b.tanks) bgeo.tanks.push(v);
      for (const o of b.kit) bgeo.kit.push(o);
      for (const o of b.blocks) bgeo.blocks.push(o);
      for (const [k, v] of Object.entries(b.styles)) bgeo.styles[k] = (bgeo.styles[k] || 0) + v;
      if (b.bounds) {
        const { minX, maxX, minZ, maxZ } = b.bounds;
        tileLod.push({ rows, from, c: new Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2), r: Math.hypot(maxX - minX, maxZ - minZ) / 2 + 2, near: null, detail: null });
      }
      from += rows.length;
    }
    tiles.clear();
    tileRows.length = 0;
    if (farAccum && farAccum.b.n) {
      const fb = finishFarAccum(farAccum);
      farAccum = null;
      const fg = geo(fb, false);
      for (const gr of fb.groups) fg.addGroup(gr.start, gr.count, gr.mat);
      farM = tileOne(fg, facadeMats, new Vector3());
      w.markRefl?.(farM);
    }
  } finally {
    freeFarAccum(farAccum);
    freeGeoScratch();
  }
  let unbuiltTiles = tileLod.length;
  if (unbuiltTiles === 0 && bopt.grid) { free(bopt.grid.h); bopt.grid = null; }
  /** [far boxes beyond, details within] in metres from the camera to a tile's centre (≥ the tile's half diagonal) */
  function TILE_D() { return w.lodTier === "clean" ? [280, 200] : [420, 240]; }
  function stampLod(t, D, Dd) {
    // (negative = by each vertex's distance, assets.js: a tile is ~250 m across)
    if (t.near) {
      const a = t.near.geometry.attributes.lodF.array;
      a[0] = 0; a[1] = 0; a[2] = -D * 0.95; a[3] = -D * 1.05; /* (a narrow band: the two levels' outlines differ, and all in it stand full of holes while the camera moves) */
      t.near.geometry.attributes.lodF.needsUpdate = true;
    }
    if (t.detail) {
      const b = t.detail.geometry.attributes.lodF.array;
      b[0] = 0; b[1] = 0; b[2] = -Dd * 0.9; b[3] = -Dd * 1.1;
      t.detail.geometry.attributes.lodF.needsUpdate = true;
    }
  }
  /** A tile's near houses, some PIECE at a step (typical fronts cost three times the plain blocks: a tile at once was a jerk), then all in one mesh. */
  function* tileSteps(t) {
    const parts = [], c = t.c, SIZE = { position: 3, color: 3, normal: 3, uv: 2, front: 2, kitc: 2 }, box = new Box3(), v3 = new Vector3();
    for (let a = 0; a < t.rows.length; a += PIECE) {
      const b = buildings(t.rows, gnd, { ...bopt, from: t.from, part: [a, a + PIECE] }), P = b.position;
      for (let i = 0; i < P.length; i += 3) { P[i] -= c.x; P[i + 2] -= c.z; box.expandByPoint(v3.set(P[i], P[i + 1], P[i + 2])); } // (the instance carries the centre: the shader's distance is to it)
      b.normal = computeNormalsQ8(P, b.index).array; parts.push(b); yield;
    }
    const nv = parts.reduce((s, b) => s + b.position.length / 3, 0), ni = parts.reduce((s, b) => s + b.index.length, 0), per = new Array(8).fill(0), out = { index: nv <= 65535 ? new Uint16Array(ni) : new Uint32Array(ni) }, groups = [];
    for (const k in SIZE) if (parts[0]?.[k]) out[k] = new parts[0][k].constructor(nv * SIZE[k]);
    for (const b of parts) for (const g of b.groups) per[g.mat] += g.count;
    const at = []; for (let mat = 0, q = 0; mat < 8; mat++) { at[mat] = q; if (per[mat]) groups.push({ start: q, count: per[mat], mat }); q += per[mat]; }
    let v = 0, done = 0;
    for (const b of parts) {
      for (const k in SIZE) if (out[k]) out[k].set(b[k], v * SIZE[k]);
      for (const g of b.groups) { let q = at[g.mat]; for (let i = g.start; i < g.start + g.count; i++) out.index[q++] = b.index[i] + v; at[g.mat] = q; }
      v += b.position.length / 3; free(b.position, b.color, b.uv, b.front, b.kitc, b.normal, b.index); if (!(++done % 8)) yield;
    }
    yield;
    const bg = geo(out, false); yield;
    bg.boundingBox = box; bg.boundingSphere = box.getBoundingSphere(new Sphere());
    for (const gr of groups) if (gr.mat !== MAT.DETAIL) bg.addGroup(gr.start, gr.count, gr.mat);
    t.r = Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z));
    t.near = tileOne(bg, facadeMats, c);
    const dg = groups.find((gr) => gr.mat === MAT.DETAIL);
    if (dg) {
      const g2 = new BufferGeometry();
      for (const k in bg.attributes) if (k !== "lodF") g2.setAttribute(k, bg.attributes[k]);
      g2.setIndex(bg.index); g2.setDrawRange(dg.start, dg.count); g2.boundingSphere = bg.boundingSphere;
      t.detail = tileOne(g2, facadeMats[MAT.ROOF], c);
    }
    stampLod(t, ...TILE_D());
    w.markRefl?.(t.near); w.markRefl?.(t.detail);
    t.rows = null;
    if (--unbuiltTiles === 0 && bopt.grid) { free(bopt.grid.h); bopt.grid = null; }
  }
  /** The houses round (x, y) before the first picture there: in slices too, turn() between them (mode.js). */
  async function arrive(x, y, turn) {
    for (const t of [...tileLod]) if (t.rows && Math.hypot(t.c.x - x, t.c.z + y) - t.r < TILE_D()[0] * 1.1 + AHEAD) for (t.steps ||= tileSteps(t); !w.disposed && t.rows && !t.steps.next().done;) await turn();
  }
  let tileKey = "";
  /** Each draw: which of a tile's meshes are in, and (on a tier change) their fades. */
  function tilesLod() {
    const [D, Dd] = TILE_D(), air = !!scene.userData.flying, key = `${D}|${Dd}|${air}`, cp = camera.position;
    const t0 = performance.now();
    for (const t of tileLod) {
      const d = Math.hypot(t.c.x - cp.x, t.c.z - cp.z);
      if (!t.near && t.rows && d - t.r < D * 1.1 + AHEAD) { // (made in slices before it is needed; where its far boxes go already, at once: there must be no hole)
        t.steps ||= tileSteps(t); const now = d - t.r < D * (air ? 0.95 : 1.06);
        while ((now || performance.now() - t0 < SLICE_MS) && !t.steps.next().done);
      } else if (t.near && key !== tileKey) stampLod(t, D, Dd);
      if (t.near) {
        const r = t.r; // (nearest and farthest parts: d ∓ r)
        t.near.visible = d - r < D * 1.1 + 1;
        if (t.detail) t.detail.visible = d - r < Dd * 1.1 + 1;
      }
    }
    if (farM && key !== tileKey) { farM.geometry.attributes.lodF.array.set(air ? [-D * 0.87, -D * 0.94, 0, 0] : [-D * 0.91, -D * 1.01, 0, 0]); /* (a little before the house goes: their walls lie some metres apart, and between them one saw the sky; in a flight the box stands before the house goes: a tower swept through the fade showed the ground through it) */ farM.geometry.attributes.lodF.needsUpdate = true; }
    tileKey = key;
  }
  if (occ) { bgeo.kit.length = 0; bgeo.blocks.length = 0; bgeo.tanks.length = 0; }
  w.aoMs = performance.now() - ta0; // (footprints + baked AO + normals)
  // (a modelled landmark's parts that no building row covers are as solid as the rest of it: a wing of the Museum of the Revolution was walked through)
  const ringOf = (b) => { const q = []; for (let i = 2; i + 1 < b.length; i += 2) q.push([b[i], b[i + 1]]); return q; }, under_ = lmRows.length ? debiasedB.filter(lmHide).map(ringOf) : [];
  const bare = (p) => { const q = ringOf(p), X = q.map((v) => v[0]), Y = q.map((v) => v[1]), x0 = Math.min(...X), y0 = Math.min(...Y), u = (Math.max(...X) - x0) / 12, v = (Math.max(...Y) - y0) / 12; let n = 0, c = 0; for (let i = 0.5; i < 12; i++) for (let j = 0.5; j < 12; j++) if (inR(q, x0 + i * u, y0 + j * v)) { n++; if (under_.some((r) => inR(r, x0 + i * u, y0 + j * v))) c++; } return c < n * 0.9; };
  const wings = lmRows.concat(kitPlaces(C.id).map(([n, a]) => placeRow(n, a))).flatMap((r) => (r.asset && standIn(r, kitInfo(r.asset))?.parts || []).filter((p) => !p[1]).map((p) => [p[0] * 10, 0, ...p.slice(6)])).filter(bare);
  const decks = decksOf([...tiles.values()].flat(), w.sp0.wet, gnd); if (decks.length) { const m = new Mesh(keep(decksGeo(decks)), deckMat()); m.name = "decks"; m.castShadow = w.casts; m.receiveShadow = true; scene.add(m); }
  const planks = decks.map((d) => [4, 0, ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => [d.x + u * d.l * d.c - v * d.w * d.s, d.y + u * d.l * d.s + v * d.w * d.c])]); // (as solid as a house 0.4 m high)
  const block = blocker(debiasedB.filter((r) => !plinth(r)).concat(wings, planks), half, 10, tags, { level: (r) => roofLevel(r, gnd, tags, bopt.slopedGround), base: gnd, shape: (x, y) => w.shapes.at(x, y), shaped: (r) => isFront(r) || lmHide(r) || (under.size && under.has(mid(r))) || hideAt(r) });
  // rooftop water tanks (stainless, on a small stand)
  const nt = bgeo.tanks.length / 5, TK = bgeo.tanks;
  let tankM = null;
  /** The procedural tanks, less those on the kit houses drawn now (within r of x, y). */
  const fillTanks = (x = 0, y = 0, r = 0, far = Infinity) => {
    if (!tankM) return;
    let n = 0;
    const r2 = r * r, f2 = far * far;
    for (let i = 0; i < nt; i++) {
      if (r && (TK[i * 5 + 3] - x) ** 2 + (TK[i * 5 + 4] - y) ** 2 < r2) continue;
      if ((TK[i * 5] - x) ** 2 + (TK[i * 5 + 2] + y) ** 2 > f2) continue; // (a tank is a few pixels farther off)
      tmpM.compose(tmpP.set(TK[i * 5], TK[i * 5 + 1], TK[i * 5 + 2]), tmpQ.setFromAxisAngle(UP, i * 1.7), tmpS.set(1, 1, 1)); tankM.setMatrixAt(n++, tmpM);
    }
    tankM.count = n; tankM.instanceMatrix.needsUpdate = true;
  };
  if (nt) {
    const tg = merge([[new CylinderGeometry(0.55, 0.55, 1.3, 10), "#d9dde0", M(0, 1.15, 0, 0, 0, Math.PI / 2)], [box(1.2, 0.5, 0.9), "#8d8f90", M(0, 0.25, 0)]]);
    tankM = instanced(tg, new MeshLambertMaterial({ vertexColors: true }), nt);
    fillTanks(); tankM.computeBoundingSphere();
    scene.add(tankM);
  }
  Object.assign(w, { roadD, tile, bgeo, facadeMats, block, fillTanks, prewarmPbr: (yieldFn) => prewarmPbr(facadeMats, yieldFn) });
  return {
    draw: tilesLod, arrive,
    setDay({ lit }) { for (const m of facadeMats) if (m.emissiveMap) m.emissiveIntensity = lit * WINDOW_GLOW; }, // (windows with the lamps: systems/sky.js lit)
    uploadAll(off) { for (const t of tileLod) for (const m of [t.near, t.detail]) if (m && !m.visible) { m.visible = true; off.push(m); } },
    dispose() { if (bopt.grid) { free(bopt.grid.h); bopt.grid = null; } tileLod.length = 0; farM = null; },
  };
} });

export const hk = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;
const P3 = (a) => a.map(hex3);
const TONC = P3(["#3f6f9a", "#a8432f", "#9aa0a3", "#4f7f5a", "#5f86a8"]), POTC = P3(["#9a5638", "#2e5f9a", "#b06a42", "#3b6f52", "#7a5238", "#c8c0b0"]);
const SIGNC = P3(["#b0302a", "#e0b828", "#22588f", "#2f8a4c", "#c83a30", "#d8862a", "#1e7a8a", "#e2ded4"]), STOOLC = P3(["#c8402f", "#2d6fb0", "#d9b53e", "#3b8a52"]), GREY = hex3("#9a9a96");
export const FRONT_P = { get POTC() { return POTC; }, get SIGNC() { return SIGNC; }, get STOOLC() { return STOOLC; }, get MOTOC() { return MOTOC; } }; // (world/place.js frontProps' paints)
const MOTOC = P3(["#1c1d20", "#e4e2dc", "#8c1f22", "#9ea2a6", "#23345a", "#5a5e63", "#c8c2b4", "#2a2c30", "#6e1a1c", "#d8d6d0"]); // (parked bikes: black, pearl, wine, silver, navy …)
/** The bays of a block's walls (about 4 m each): f(x, z (three), yaw, sx, bay number). */
function bays(o, f) {
  for (let i = 0, q = 0; i < o.walls.length; i += 4) {
    const ax = o.walls[i], ay = o.walls[i + 1], bx = o.walls[i + 2], by = o.walls[i + 3], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 4));
    const nx = (by - ay) / L, ny = -(bx - ax) / L, yaw = Math.atan2(nx, -ny);
    for (let j = 0; j < n; j++, q++) { const t = (j + 0.5) / n; f(ax + (bx - ax) * t + nx * 0.02, -(ay + (by - ay) * t + ny * 0.02), yaw, L / (4 * n), q); }
  }
}
/** A block's storeys: [ground height, storey height, storeys above the ground floor, y scale] by kind. */
const rows = (o) => { const [g0, f0] = o.kind === "tower" || o.kind === "office" ? [6, 14.4] : o.kind === "colonial" ? [4.6, 4.2] : [4.2, 3.3], nf = Math.max(o.kind === "tower" || o.kind === "office" ? 1 : 0, Math.round((o.h - g0) / f0)); return [g0, f0, nf, o.h / (g0 + f0 * nf)]; };
export const blockCost = (o) => (o.cost ??= (() => { let n = 0; bays(o, () => n++); return n * (rows(o)[2] + 2); })());
/** One block: per bay a ground module, the storeys and a cap (shop, AC/balcony columns and signs; tower glass;
 * colonial arcade, shuttered windows and a cornice). */
export function kitBlock(w, o) {
  const { kput, clutter } = w;
  const [g0, f0, nf, sy] = rows(o), top = o.g + o.h, T = o.kind === "tower" || o.kind === "office", Co = o.kind === "colonial";
  const glass = hk(o.k, 500) % 3 ? "tw_glass" : "tw_fins";
  bays(o, (X, Z, yaw, sx, q) => {
    const sb = SIGNC[hk(o.k, 400 + q) % 8];
    kput(T ? "tw_lobby" : Co ? "co_ground" : "mr_shop", X, o.g, Z, yaw, sx, sy, 1, o.paint, sb);
    if (clutter && !T && hk(o.k, 700 + q) % 100 < (Co ? 30 : 85)) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw), h = hk(o.k, 701 + q);
      clutter.sign(X + fx * 0.32, o.g + g0 * sy - 0.6, Z + fz * 0.32, yaw, 4 * sx * 0.86, 0.85, false, h);
      if (!Co && nf > 1 && h % 100 < 22) for (const sd of [1, -1]) clutter.sign(X + fx * 0.6 + Math.cos(yaw) * 1.7 * sx, o.g + (g0 + 1.6) * sy, Z + fz * 0.6 - Math.sin(yaw) * 1.7 * sx, yaw + (sd * Math.PI) / 2, 0.6, 2.4, true, h >>> 4);
    }
    const balc = hk(o.k, 200 + q) % 100 < [80, 45, 12][hk(o.k, 199) % 3]; // (a balcony scheme per block: most, some or few bays)
    for (let s = 0; s < nf; s++) {
      const name = T ? glass : Co ? "co_floor" : s < 2 && hk(o.k, 300 + q * 7 + s) % 100 < 30 ? "mr_floor_sign" : balc ? "mr_floor_balc" : "mr_floor_ac";
      kput(name, X, o.g + (g0 + f0 * s) * sy, Z, yaw, sx, sy, 1, o.paint, SIGNC[hk(o.k, 600 + q * 7 + s) % 8]);
    }
    kput(T ? "tw_crown" : Co ? "co_cornice" : "mr_cap", X, top, Z, yaw, sx, 1, 1, o.paint);
  });
}
/** One kit house: modules on the front line, the roof over the footprint, roof things and shop-front things. */
export function kitHouse(w, o) {
  const { kput, clutter, hasMid, sp, surface } = w;
  const Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), nm = Lf > 6.4 ? (Lf > 10.8 ? 3 : 2) : 1, sx = Lf / (4 * nm);
  const tall = o.h >= 15 && hasMid, g0 = tall ? 4.2 : 3.6; // G1.7: a narrow mid-rise (5+ storeys) takes the shophouse-block modules
  const nf = Math.max(0, Math.round((o.h - g0) / 3.3)), sy = o.h / (g0 + 3.3 * nf);
  const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), cy = Math.cos(o.yaw), balc = hk(o.k, 89) % 100 < 50;
  for (let j = 0; j < nm; j++) {
    const f = (j + 0.5) / nm, X = o.ax + (o.bx - o.ax) * f + fx * 0.02, Z = -(o.ay + (o.by - o.ay) * f) + fz * 0.02;
    kput(tall ? "mr_shop" : "no_shop", X, o.g, Z, o.yaw, sx, sy, 1, o.paint, tall ? SIGNC[hk(o.k, 88 + j) % 8] : o.awning);
    if (clutter) { // a lettered board over the shop, often a vertical one out from the wall, AC units, laundry
      const h = hk(o.k, 150 + j), w = Lf / nm, ax = (o.bx - o.ax) / Lf, az = -(o.by - o.ay) / Lf;
      if (h % 100 < 88) clutter.sign(X + fx * 0.34, o.g + g0 * sy - 0.55, Z + fz * 0.34, o.yaw, w * 0.86, 0.8, false, h >>> 3);
      if (nf > 0 && h % 100 < 42) { const e = (w / 2 - 0.35) * (h & 1 ? 1 : -1); for (const sd of [1, -1]) clutter.sign(X + ax * (e + sd * 0.01) + fx * 0.62, o.g + (g0 + 1.5) * sy, Z + az * (e + sd * 0.01) + fz * 0.62, o.yaw + (sd * Math.PI) / 2, 0.6, 2.3, true, h >>> 9); }
      for (let s = 0; s < nf; s++) {
        const v = hk(o.k, 90 + s * 2 + j) % 100, a = hk(o.k, 160 + s * 3 + j), y0 = o.g + (g0 + 3.3 * s) * sy;
        if (a % 100 < 55) { const e = (w / 2 - 0.62) * (a & 2 ? 1 : -1); clutter.ac(X + ax * e + fx * 0.03, y0 + 2.45 * sy, Z + az * e + fz * 0.03, o.yaw, a >>> 4); }
        if (!tall && v >= 38 && v < 74 && a % 100 > 50) clutter.laundry(X + fx * 0.85, y0 + 2.35 * sy, Z + fz * 0.85, o.yaw, a >>> 8);
      }
    }
    for (let s = 0; s < nf; s++) {
      const v = hk(o.k, 90 + s * 2 + j) % 100;
      const name = tall ? (s < 2 && v < 25 ? "mr_floor_sign" : balc !== (v < 15) ? "mr_floor_balc" : "mr_floor_ac") : v < 38 ? "no_floor" : v < 74 ? "no_floor_balcony" : "no_floor_cage";
      kput(name, X, o.g + (g0 + 3.3 * s) * sy, Z, o.yaw, sx, sy, 1, o.paint, SIGNC[(v + j) % 8]);
    }
  }
  const top = o.g + o.h, R = (lx, lz) => [o.x + lx * cy + lz * fx, -o.y - lx * fx + lz * cy]; // roof-local → three x, z
  if (o.roof === "ngoi") kput("no_roof_ngoi", o.x, top, -o.y, o.yaw + Math.PI / 2, o.d / 4, Math.min(1.3, o.w / 4), o.w / 4, o.paint); // (the ridge runs front to back: the gable faces the street)
  else kput(o.roof === "terrace" ? "no_roof_terrace" : "no_roof_flat", o.x, top, -o.y, o.yaw, o.w / 4, 1, o.d / 4, o.paint);
  if (o.roof === "ton") { const dt = Math.min(o.d, 6), [tx, tz] = R(0, -(o.d - dt) / 2); kput("no_roof_ton", tx, top, tz, o.yaw, o.w / 4, 1, dt / 4, GREY, TONC[o.k % 5]); } // a sheet shed over the back of the roof
  const flatTop = o.roof === "flat" || o.roof === "terrace";
  if (flatTop && hk(o.k, 120) % 100 < 65) { const [tx, tz] = R((hk(o.k, 121) % 2 ? 1 : -1) * o.w * 0.24, o.d * 0.12); kput(hk(o.k, 122) % 2 ? "water_tank_v" : "water_tank_h", tx, top + 0.05, tz, o.yaw, 1, 1, 1); }
  if (o.roof !== "ngoi" && hk(o.k, 123) % 100 < 30) { const [tx, tz] = R((hk(o.k, 121) % 2 ? -1 : 1) * o.w * 0.28, -o.d * 0.3); kput(hk(o.k, 124) % 3 ? "antenna_tv" : "antenna_dish", tx, top + (o.roof === "ton" ? 2.85 : 0.05), tz, o.yaw, 1, 1, 1); }
  // on the sidewalk in front of the shop (never on a carriageway, in water or in a building: world/place.js)
  w.fillFront?.(o); // (its earlier neighbours' things first: one layout however the houses come in)
  for (const [name, x, y, yaw, pa, pb] of frontProps(o, sp, hk, FRONT_P)) kput(name, x, surface(x, y) + kitDy(name), -y, yaw, 1, 1, 1, pa, pb);
}
