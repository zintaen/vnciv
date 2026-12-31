// The scene squares' real buildings in 2D (ext/world, lazy: loaded with the first square at street zoom): the own
// footprints of a C14 street tile (game/detail/archive.js, the reader people/life2d.js shares; tile frame: metres from the
// tile's centre, y north) as Path2D in map units, one per roof colour, and per building its ring and height for the
// extruded blocks of the closest zooms.
import { STOREY_M } from "../../core/space.js";
import { M_PER_UNIT } from "../game/detail/archive.js";
import { simplify, SIMPLIFY_M } from "./index.js";
import { streetNames } from "./names.js";
import { along } from "./built.js";
export { getTile, TILE_UNITS, warm } from "../game/detail/archive.js";

// muted and coherent (owner review 2026-12-05: saturated random roofs read as confetti; then "chỉnh màu": blue sheet roofs
// read as speckle over TP.HCM): terracotta and brown-grey, one share in twelve warm grey, one a dull blue-grey sheet roof
export const ROOFS = ["#a8705a", "#9c6650", "#b27c62", "#a06a58", "#94705e", "#b07a66", "#bdb3a2", "#cfc7b6", "#a39c90", "#8e8a84", "#7f9484", "#808890",
  "#8fa5b6", "#b4babd", "#d3d2cb", "#7a94a8", "#a9907c"];
const SMALL = 12, BIG_M2 = 450; // the first: houses (tiles, bare concrete, painted sheets); the rest: large roofs (steel, concrete decks)
/** The roof colour (index in ROOFS) of a building of `area` m², u its own seeded 0..1. No roof material in the data. */
export const roofOf = (u, area) => (area < BIG_M2 ? Math.floor(u * SMALL) : SMALL + Math.floor(u * (ROOFS.length - SMALL)));
// the walls of an extruded block (from s 25, ext/world): its roof colour darker, lit (west-facing) and shaded (east)
const shade = (h, k) => `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k)).join(",")})`;
export const WALLS = ROOFS.map((c) => [shade(c, 0.68), shade(c, 0.44)]); // (strong: each building a solid volume)
/** A building's height in metres: the tile's (src 1 OSM height, 2 levels × 3.2 m, 3 GHSL, 4 Microsoft), else from its
 *  plan area (no type in the tile): a house under 150 m² 2-4 levels, a block under 600 m² 3-6, larger 4-8 (seeded). */
export function heightM(hdm, src, area, seed) {
  if (src > 0 && hdm > 0) return hdm / 10;
  const n = area < 150 ? 2 + (seed % 3) : area < 600 ? 3 + (seed % 4) : 4 + (seed % 5);
  return n * STOREY_M;
}
/** A street tile's own footprints (not its neighbours' context rows) → {box, paths, n} in map units, each ring
 *  simplified at SIMPLIFY_M (the streets' rule) and filled in one of ROOFS by a stable hash of its first vertex; one whose
 *  vertex mean the map draws as water (dry(x, y) false: boats an ML model read as roofs, on the Hậu) is left out, but not
 *  one OpenStreetMap maps. */
export function footprints(T, tx, ty, U = 4, dry = () => true) {
  const cx = T?.map?.x ?? (tx + 0.5) * U, cy = T?.map?.y ?? (ty + 0.5) * U, paths = ROOFS.map(() => new Path2D()), c = [];
  const own = (rows, n) => (rows || []).slice(0, n ?? rows?.length ?? 0);
  // its mapped water areas (map frame, cut to the tile), and all but the islands in them (an even-odd clip)
  const rings = (P, R) => { for (const r of R) for (let i = 0; i + 1 < r.length; i += 2) { const x = cx + r[i] / M_PER_UNIT, y = cy - r[i + 1] / M_PER_UNIT; if (i) P.lineTo(x, y); else P.moveTo(x, y); } return P; };
  const water = T?.water?.length ? rings(new Path2D(), T.water) : null;
  // (of these the ones that end inside the tile: round a small island the rest is the sea, which the map has drawn)
  const h = U * M_PER_UNIT / 2 - 1, inner = (T?.water || []).filter((r) => r.every((v) => Math.abs(v) < h)), ponds = inner.length ? rings(new Path2D(), inner) : null;
  let sea = null;
  if (water && T.land?.length) { sea = new Path2D(); sea.rect(cx - U, cy - U, 2 * U, 2 * U); rings(sea, T.land); }
  const g = water && document.createElement("canvas").getContext("2d"), osm = own(T?.buildings, T?.ctx?.[0]);
  if (g) g.lineWidth = 16 / M_PER_UNIT; // (8 m over the bank's edge: a house on stilts)
  const onWater = (x, y) => !!g && g.isPointInPath(water, x, y) && (!sea || g.isPointInPath(sea, x, y, "evenodd")) && !g.isPointInStroke(water, x, y);
  let n = 0, at = 0;
  const B = []; // per building: {ring (map units), col, y (its vertex mean, the draw order), h (map units)}
  for (const r of [...osm, ...own(T?.buildings_ms, T?.ctx?.[1])]) {
    const pts = [], mapped = at++ < osm.length; // (OpenStreetMap's own stand on the water where it maps them: floating villages)
    for (let k = 2; k + 1 < r.length; k += 2) pts.push([r[k], r[k + 1]]);
    if (pts.length < 3) continue;
    const q = simplify([...pts, pts[0]], SIMPLIFY_M).slice(0, -1);
    if (q.length < 3) continue;
    let mx = 0, my = 0;
    for (const [x, y] of q) { mx += x; my += y; }
    mx = cx + mx / q.length / M_PER_UNIT; my = cy - my / q.length / M_PER_UNIT;
    if (!mapped && (!dry(mx, my) || onWater(mx, my))) continue;
    const hs = (Math.abs(Math.imul(r[2] | 0, 73856093) ^ Math.imul(r[3] | 0, 19349663)) >>> 0);
    let A = 0;
    for (let i = 0; i < q.length; i++) { const j = (i + 1) % q.length; A += q[i][0] * q[j][1] - q[j][0] * q[i][1]; }
    const col = roofOf((hs % 997) / 997, Math.abs(A) / 2), P = paths[col], ring = new Float32Array(q.length * 2);
    for (let i = 0; i < q.length; i++) {
      ring[2 * i] = cx + q[i][0] / M_PER_UNIT; ring[2 * i + 1] = cy - q[i][1] / M_PER_UNIT;
      if (i) P.lineTo(ring[2 * i], ring[2 * i + 1]); else P.moveTo(ring[0], ring[1]);
    }
    P.closePath();
    B.push({ ring, col, y: my, h: heightM(r[0], r[1], Math.abs(A) / 2, hs >>> 4) / M_PER_UNIT });
    c.push(mx, my);
    n++;
  }
  // its streets (the squares' own are drawn finer over them: index.js), their lamps and names
  const roads = [], lamps = [];
  for (const [cls, ...r] of T?.roads || []) {
    const P = (roads[cls] ||= new Path2D()), q = r.map((v, i) => (i % 2 ? cy - v / M_PER_UNIT : cx + v / M_PER_UNIT));
    for (let i = 0; i + 1 < q.length; i += 2) if (i) P.lineTo(q[i], q[i + 1]); else P.moveTo(q[0], q[1]);
    if (cls <= 4) along(q, (cls <= 2 ? 32 : 40) / M_PER_UNIT, (x, y) => { if (Math.abs(x - cx) <= U / 2 && Math.abs(y - cy) <= U / 2) lamps.push(x, y, cls); });
  }
  let rail = null; // (its railways, as improvements.js drawRail takes them; the metro has a layer of its own, ext/poi)
  for (const [metro, ...r] of T?.rail || []) if (!metro) { const P = ((rail ??= { x0: cx - U / 2, y0: cy - U / 2, x1: cx + U / 2, y1: cy + U / 2, paths: [new Path2D()] }).paths[0]); for (let i = 0; i + 1 < r.length; i += 2) P[i ? "lineTo" : "moveTo"](cx + r[i] / M_PER_UNIT, cy - r[i + 1] / M_PER_UNIT); }
  return { water, ponds, sea, roads, rail, lamps, names: streetNames(T, cx, cy),
    box: [cx - U / 2 - 0.25, cy - U / 2 - 0.25, cx + U / 2 + 0.25, cy + U / 2 + 0.25], paths, n, B, c: Float32Array.from(c) }; // (c: each footprint's vertex mean, for web/dev/squares2d.js)
}
