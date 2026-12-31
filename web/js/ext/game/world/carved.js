// A scene's ground on relief: the terrain with its rivers and lakes cut in and its quay walls. Made before the streets cut the hill (world.js), put in the scene by systems/ground.js.
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.module.js";
import { topOf } from "../geom.js";
import { polyGrid, riverGrid } from "../../../core/space.js";
import { free } from "../../../core/util.js";
import { geo } from "./materials.js";
import { all, terrainSteps } from "./terrain_mesh.js";

export const UNDER = 0.05; // m: how far under street level the bare ground lies
export function drop() { free(this.array); this.array = null; }

/** Build carved terrain + quay wall geometries in an isolated scope so spatial water/ramp grids do not outlive build(). */
export const buildCarvedGround = (...a) => all(carvedGroundSteps(...a));
function* carvedGroundSteps(C, half, size, relief, ground0, hasWater, hasRelief, lakes, natural) {
  let waterAt = null;
  if (hasWater) {
    const wPoly = polyGrid(C.water || []);
    const lPoly = C.land?.length ? polyGrid(C.land) : null;
    const rSegs = (C.rivers || []).some((r) => r[0] > 0)
      ? riverGrid(C.rivers)
      : null;
    waterAt = (e, n) => {
      if (lPoly && lPoly.inside(e, n) >= 0 && !(C.holes && wPoly.inside(e, n) >= 0 && wPoly.least(e, n) <= lPoly.least(e, n))) return null; // (a pond on an island is water again: core/space.js wetOf)
      const inPoly = wPoly.inside(e, n) >= 0;
      const inRiver = rSegs ? rSegs.clear(e, n, 1) < 0 : false;
      if (!inPoly && !inRiver) return null;
      return { level: inPoly ? (lakes?.at(e, n) ?? ground0(e, n)) + 0.12 : ground0(e, n) + 0.11, atSea: false };
    };
  }
  const res = Math.max(hasWater ? 96 : 48, hasRelief ? Math.round(size / 30) : 0); // (30 m: the heights' own grid. Of 44 m the drawn ground stood up to 3 m off the one that feet and the cut beside streets go by)
  // the bare ground lies UNDER street level by a hair, on a slope by as much as its own triangles stand off it (30 m of them; 0.3 m at most, as all of it did: a pavement stood 0.4 m over the yards beside it)
  const c = size / res, low = (e, n) => { let d = 0; const g = ground0(e, n); for (const [i, j] of [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]]) d = Math.max(d, (g + ground0(e + i * c, n + j * c)) / 2 - ground0(e + (i * c) / 2, n + (j * c) / 2)); return Math.min(0.3, UNDER + 1.3 * d); };
  const tm = yield* terrainSteps({
    half,
    size,
    res,
    ground0: (e, n) => ground0(e, n) - low(e, n),
    waterAt,
    sea: false,
    hasRelief,
    natural,
    shore: hasWater ? [...(C.water || []), ...(C.land || [])] : [],
  });
  const gg = new BufferGeometry();
  gg.setAttribute("position", new BufferAttribute(tm.terrain.position, 3));
  gg.setAttribute("uv", new BufferAttribute(tm.terrain.uv, 2));
  gg.setIndex(new BufferAttribute(tm.terrain.index, 1));
  gg.computeVertexNormals();
  gg.userData.own = true;
  for (const k in gg.attributes) gg.attributes[k].onUpload(drop);
  gg.index?.onUpload(drop);
  let wallGeo = null; const bankAt = tm.slopes && topOf([tm.slopes]);
  if (tm.walls?.index?.length) wallGeo = geo(tm.walls, false);
  else if (tm.walls) free(tm.walls.position, tm.walls.color, tm.walls.uv, tm.walls.index);
  return { gg, wallGeo, step: size / res, heightAt: tm.heightAt, bankAt };
}

/** The banks beside cut streets (core/space.js cutOf) begin where the pavement ends as drawn: at a junction its corners are round and wider than the streets' bands, and the bank stood on them in teeth. inside(x, y): on a street or its pavement; deck(x, y): the height of a bridge's deck that goes into the hill there, or null: a bank ends at it (the one from the lower carriageway lay across the upper one). */
export function besideStreets(banks, inside, deck = null) {
  // (each run of posts goes on past its ends, 0.6 m where no street lies: between two runs that end a step apart one saw under the hill's edge)
  const end = (p, q) => { const T = (b) => [b[0] + b[3] * (b[5] + 1), b[1] + b[4] * (b[5] + 1)], [ax, ay] = T(p), [bx, by] = T(q), w = (bx - ax) * -p[4] + (by - ay) * p[3] > 0 ? -1 : 1, on = (d) => [0, p[5] / 2, p[5]].every((q) => !inside(p[0] - p[4] * w * d + p[3] * (q + 0.1), p[1] + p[3] * w * d + p[4] * (q + 0.1))); let d = 0.08; while (d < 0.6 && on(d + 0.1)) d += 0.1; return [-p[4] * w * d, p[3] * w * d]; }, ends = [];
  banks.forEach((p, i) => { if (p) for (const [q, o] of [[banks[i + 1], banks[i - 1]], [banks[i - 1], banks[i + 1]]]) if (q && !o) ends.push([p, end(p, q)]); });
  for (const [p, [dx, dy]] of ends) { p[0] += dx; p[1] += dy; p[7] = 1; }
  for (const p of banks) if (p?.[5]) {
    let q = 0; while (q < p[5] && inside(p[0] + p[3] * (q + 0.1), p[1] + p[4] * (q + 0.1))) q += 0.1;
    if (!q) continue; const top = p[5] * p[6]; q = Math.min(q, p[5] - 0.1); // (its top stays: the hill begins there)
    p[0] += p[3] * q; p[1] += p[4] * q; p[5] -= q; p[6] = top / p[5]; p[7] = 1; // (moved: geom.js cutBanks)
  }
  if (deck) for (const p of banks) if (p?.[5]) for (let q = 0.3; q <= p[5] + 1.2; q += 0.1) { // (1.2: it goes on over the hill's top, core/space.js HEM)
    const z = deck(p[0] + p[3] * q, p[1] + p[4] * q); if (z == null) continue; const n = q - 1.2; if (n > 0.2) { p[5] = n; p[6] = Math.max(0, z - p[2]) / n; } else p[5] = 0; p[7] = 1; break;
  }
  return banks;
}

/** An outline of the strip round the square (water_out, isles_out) half a metre over the square's edge, where the square's own ends: no gap lies between the two. */
export function overEdge(r, half) {
  const side = (o) => { const l = r.filter((_, i) => i % 2 === o); return Math.min(...l) >= half - 0.06 || Math.max(...l) <= 0.06 - half; }, k = [side(0), side(1)];
  return r.map((v, i) => (k[i % 2] && Math.abs(Math.abs(v) - half) < 0.06 ? v - Math.sign(v) * 0.5 : v));
}

/** A scene's ground on relief, before anything is cut out of it (world.js: the cut is measured on the ground as drawn; build below puts it in the scene). A generator: a slice at a time. */
export function* carvedOf({ C, half, relief, ground0, lakes, sp }) {
  const past = (C.water_out || []).map((r) => overEdge(r, half)) /* (points of the ground lie on the edge itself: in neither water they stood out of the river in a thin pale line, Mỹ Tho) */, clamp = (v) => Math.max(0.5 - half, Math.min(half - 0.5, v)), level = lakes && { at: (x, y) => lakes.at(clamp(x), clamp(y)) };
  // (no street, track or house within 5 m: core/space.js grids of the scene)
  const natural = (x, y) => sp.road.clear(x, y, 8) > 5 && sp.walkway.clear(x, y, 8) > 5 && sp.rail(x, y) > 5 && !sp.buildings.touch(x, y, 5);
  return yield* carvedGroundSteps({ ...C, water: (C.water || []).concat(past), land: (C.land || []).concat([...(C.land_out || []), ...(C.isles_out || [])].map((r) => overEdge(r, half))) /* (an island that goes on past the square's edge ended there in a quay wall 4 m high, the ground beyond it at the river's bed: Tuyên Quang, Mỹ Tho) */ }, half, half * 2 + 1200, relief, ground0, !!(C.water?.length || C.rivers?.length), true, level, natural);
}
