// Where the diorama's still things stand (no three.js; the validator runs it in node: tools/validate_world.mjs):
// street trees, power poles and lamps along the streets, trees in the parks, and the things in front of the shops.
// Rules: on the sidewalk side of a street, never on any carriageway (core/space.js clear: the drawn width of every
// road, not only the street a thing is planted along), never in a building or in water (lamps may stand on bridges, trees and poles not: onDeck).
import { buried } from "./underground.js";
import { pathOf, along, planCrowd, walkerAt, toLocal as toLocalL } from "../logic.js";
import { rng, angDiff, turnTo } from "../../../core/util.js";
import { scatter, inside } from "../geom.js";
import { parkCrowdCount } from "../density.js";
import { ringMetrics } from "../heights.js";
import { crossHalf, joined, SIDEWALK, widthOf } from "../../../core/space.js";

/** Kerb-side spots every `every` m along the rows of classes `cls`, on sides `side` (+1 right), `gap` m off the
 *  carriageway edge, the first `cap`; each must keep `r` m clear of every carriageway. fn(x, y, heading, side). */
export function streetSpots(rows, sp, { cls, every, side, cap, gap = 1.6, r = 0.3, dry = true, half, town = false, corner = 0, slide = [] }, fn) { // (town: only along a paved footway, 2 m of it; every: m, or by the row; corner: m along the street to the next carriageway across; slide: m along it to try next where fn says false)
  let n = 0;
  const out = [0, 0, 0];
  for (const row of rows) {
    if (!cls.includes(row[0]) || (town && (row.soft || row.room < 2))) continue;
    const p = pathOf(row, 1), w = widthOf(row) / 2, step = every.call ? every(row) : every;
    const sides = side.call ? side(row) : () => side;
    for (let s = step / 2, k = 0; s < p.len && n < cap; s += step, k++) {
      for (const sd of sides(k)) for (const d of [0, ...slide]) {
        along(p, s + d, out);
        const g = !dry && (sp.wet(out[0], out[1]) || sp.raised?.(out[0], out[1])) ? Math.min(gap, 1) : gap; // (a bridge's footway is 1.2 m wide, bridges.js BRIDGE_SIDEWALK: a post stands on it, inside the rail. At 1.6 m it stood in the river beside the deck)
        const x = out[0] + Math.sin(out[2]) * (w + g) * sd, y = out[1] - Math.cos(out[2]) * (w + g) * sd;
        if (Math.abs(x) > half - 4 || Math.abs(y) > half - 4 || sp.hit(x, y, 1.2) || (sp.posts || sp.clear)(x, y) < r || (dry && !(sp.dry ? sp.dry(x, y, 1.5) : !sp.wet(x, y)))) { if (d) continue; break; }
        if (corner && [-corner, corner].some((q) => (sp.posts || sp.clear)(x + Math.cos(out[2]) * q, y + Math.sin(out[2]) * q) < 0)) break;
        if (!d) n++; if (fn(x, y, out[2], sd, row) !== false) break;
      }
    }
  }
  return n;
}

/** Street furniture of a scene: {trees: [[x, y, kind 0 bàng | 1 sao | 2 dầu, of middle height only?]], poles: [[x, y, heading, with a transformer?]], lamps:
 *  [[x, y, heading, side]]}. r: the scene's seeded rng (park trees first, then the street trees). */
/** Illustrative street furniture: spacing rules (catalog/infer.json furniture: classes, every_m, sides, r); these are
 *  its values, the scenes' defaults. */
export const FURNITURE = { trees: { classes: [1, 2, 3, 4, 5], every_m: 16, tall: { walk_m: 3, every_m: 14 }, middle: { classes: [2, 3], every_m: 12 }, corner_m: 5, sides: [1, -1], r: 0.4 }, poles: { classes: [2, 3, 4], every_m: 32, sides: [1], kerb_m: 0.5, r: 0.25, transformer_m: 300 }, lamps: { classes: [0, 1, 2, 3, 4], every_m: 25, sides: [-1], head_m: 7.3, r: 0.2 } }; // (lamps: every street to residential, owner 2026-12-08)
/** The street trees by the pavement (Circular 20/2005/TT-BXD, QCVN 14:2026/BXD table 1: over 15 m tall 12 to 15 m apart, 10 to 15 m tall 8 to 12 m apart; none within 5 m of a corner). New trees
 *  would ask 5 m of pavement, which no street of ours has: these stand for the old ones the rules let stay, the tall kinds only where the pavement is widest; a small street keeps its
 *  16 m, since few of them are planted all along. → [m between two, tall?]. */
export const treeRule = (T, row) => { const walk = Math.min(SIDEWALK(row[0]) / 2, row.walk ?? Infinity); return T.tall && walk >= T.tall.walk_m ? [T.tall.every_m, true] : [T.middle?.classes.includes(row[0]) ? T.middle.every_m : T.every_m, !T.tall]; };
/** Which sides of a street its lamps stand on (TCVN 13608:2023, appendix A.1, head H over the road, carriageway L wide): one side up to L = H, turn and turn about on both up to
 *  1.5 H, facing pairs on a wider one; two lamps at most 3.5 H apart, staggered ones 3.2 H (table A.1), hence 25 and 23 m for our 7.3 m. (The text prints L ≤ H for the staggered row too, as for one side: read here as up to 1.5 H, where the facing pairs begin.) → (k: the k-th place along the street) → sides. */
export const lampSides = (L, row) => { const w = widthOf(row), H = L.head_m; return !H || w <= H ? () => L.sides : w <= 1.5 * H ? (k) => (k % 2 ? [1] : [-1]) : () => [-1, 1]; };
/** m from the edge of a railway's bed no trunk or post stands (its trains are 3 m wide and lean out in a curve). */
const RAIL_FREE = 0.8;
/** m between a street lamp's post and the nearest trunk (our own number: a middle tree's crown is some 4 m wide to a side). */
const LAMP_FREE = 5;
/** Is (x, y) on, under or right beside a bridge, a flyover or the climb to one, where no tree and no power pole stands (a lamp may)? They are set on the highest thing drawn, so one planted below stood on the deck. lift(x, y): the bridges', m. */
export const onDeck = (lift, x, y) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [5, 0], [-5, 0], [0, 5], [0, -5]].some(([a, b]) => lift(x + a, y + b) > 0.3); // (5 m round it: the pavement at a deck's rim is drawn as high as its middle)
/** What a street tile planted before its bridges were known, less the trees and poles on or under them. pts: tiles.js plan things; isTree(shape). */
export const offDecks = (pts, lift, isTree) => pts.filter((t) => !(isTree(t[0]) || /^pole/.test(t[0])) || !onDeck(lift, t[1], t[2]));
export function furniture(C, rows, sp, r, F = FURNITURE) {
  const half = C.half_m, trees = [], poles = [], lamps = [], T = F.trees, P = F.poles, L = F.lamps;
  // nearest the scene's centre first: the caps cut the outskirts, not whichever streets the data listed first (by class:
  // the centre's tertiary streets, Saigon's Nguyễn Huệ among them, came after the cap)
  const d0 = (row) => { let m = Infinity; for (let i = 1; i + 1 < row.length; i += 2) m = Math.min(m, Math.hypot(row[i], row[i + 1])); return m; };
  rows = joined(rows).map((row) => [d0(row), row]).sort((a, b) => a[0] - b[0]).map((a) => a[1]);
  // (the trunks and posts are the first things on the ground, one apart from another: everything else stands round them)
  const occ = (sp.occ ||= occupancy()), at = (list, x, y, rr, row, pad = -0.2) => { if (C.measured?.inside(x, y) || (list !== lamps && sp.deck?.(x, y)) || sp.rail?.(x, y) < RAIL_FREE || occ.hit(x, y, rr, null, pad)) return false; occ.add("street", [[x, y, rr]]); list.push(row); return true; };
  occ.set("street", []);
  // (the lamps first, at their standard's spacing; the trees stand LAMP_FREE clear of them: a lamp in a crown burnt its leaves white and lit nothing else)
  streetSpots(rows, sp, { cls: L.classes, every: (row) => (L.head_m && widthOf(row) > L.head_m && widthOf(row) <= 1.5 * L.head_m ? Math.min(L.every_m, Math.floor(3.2 * L.head_m)) : L.every_m), side: (row) => lampSides(L, row), cap: 4000, r: L.r, dry: false, half, town: true }, (x, y, h, sd) => at(lamps, x, y, POST_R, [x, y, h, sd]));
  const lit = hangers(lamps.map((l) => [l[0], l[1], 0])), dark = (x, y) => !lit(x, y, LAMP_FREE).length;
  for (const [x, y] of scatter(C.parks || [], 180, 1400, r)) if ((sp.posts || sp.clear)(x, y) >= 0.4 && !sp.hit(x, y, 0.4) && !sp.wet(x, y) && dark(x, y)) { const k = r() < 0.6 ? 2 : 0; at(trees, x, y, TRUNK_R, [x, y, k]); }
  streetSpots(rows, sp, { cls: T.classes, every: (row) => treeRule(T, row)[0], side: T.sides, cap: 2400, r: T.r, half, town: true, corner: T.corner_m, slide: [3, -3, 5, -5] }, (x, y, h, sd, row) => { if (!dark(x, y)) return false; const k = r() < 0.45 ? 0 : r() < 0.6 ? 1 : 2, tall = treeRule(T, row)[1]; return at(trees, x, y, TRUNK_R, [x, y, tall ? k : 0, !tall]); }); // (5: pedestrian streets too)
  streetSpots(rows, sp, { cls: P.classes, every: P.every_m, side: P.sides, cap: 1600, gap: P.kerb_m, r: P.r, half, slide: [2.5, -2.5, 4, -4, 6, -6] }, (x, y, h) => !(C.map && buried(C.map.x + x / C.map.m_per_unit, C.map.y - y / C.map.m_per_unit)) && at(poles, x, y, POST_R, [x, y, h + Math.PI], -2.0)); // (by the kerb, the cables to the road's side: the trees stand further in, and lose only that side of their crown)
  // a transformer stands on one pole in transformer_m of wired street: our own estimate. The one figure found: a low voltage line reaches at most 500 m from its station in a town (the grid plan of Phú Thọ, Sở Công Thương)
  let wired = P.transformer_m / 2; poles.forEach((p, i) => { const q = poles[i - 1]; wired += q ? Math.min(P.every_m, Math.hypot(p[0] - q[0], p[1] - q[1])) : 0; if (P.transformer_m && wired >= P.transformer_m) { wired -= P.transformer_m; p.push(1); } });
  return { trees, poles, lamps };
}

/** What hangs on a street's power poles (the crossarms' insulators; under them the telecom bundle of Hà Nội and Sài Gòn, a dozen cables, each its
 *  own sag), all to the road's side of the pole, away from the trees (crossarms to one side, "xà lệch"): [m to the side, m up at the pole, sag]. */
export const WIRE = [[1.9, 9.55, 0.55], [0.45, 9.55, 0.6], [1.6, 8.75, 0.75], [0.45, 8.75, 0.8],
  [0.35, 7.9, 0.9], [0.4, 7.7, 1.15], [0.3, 7.6, 0.75], [0.45, 7.4, 1.3], [0.25, 7.3, 1.0], [0.5, 7.15, 1.45], [0.38, 6.9, 1.2], [0.28, 7.5, 1.05]];
/** The wires from pole to pole (poles: [[x, y, heading]], gnd: the ground): [{a, b: its poles, A, B: its ends [x, up, -y], sag, ga, gb}]. */
export function poleSpans(poles, gnd) {
  const out = [];
  for (let b = 1; b < poles.length; b++) {
    const [px, py, ph] = poles[b - 1], [x, y, hd] = poles[b]; if (Math.hypot(px - x, py - y) >= 45) continue; // (else the next pole on, most likely, the same street)
    const ga = gnd(px, py), gb = gnd(x, y);
    for (const [o, h, sag] of WIRE) out.push({ a: b - 1, b, A: [px + Math.sin(ph) * o, h + ga, -(py - Math.cos(ph) * o)], B: [x + Math.sin(hd) * o, h + gb, -(y - Math.cos(hd) * o)], sag, ga, gb });
  }
  return out;
}
/** A small street lamp on a power pole ([x, y, heading]), its arm over the road as the pole's crossarms are: a row of systems/lamps.js [x, y, heading, side, size]. */
export const poleLamp = ([x, y, hd]) => [x, y, hd, -1, 0.85];
/** From a lamp's post to the point under its head [x, y], m, at size 1. */
export const lampReach = ([, , hd, side]) => [-Math.sin(hd) * side * 1.9, Math.cos(hd) * side * 1.9];
/** A point of a hanging wire, u of the way from A to B: [x, up, -y]. */
export const onWire = ({ A, B, sag }, u) => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u - sag * 4 * u * (1 - u), A[2] + (B[2] - A[2]) * u];
/** m from a power line within which the city plants its low trees, as under real lines (systems/flora.js LOW). */
export const UNDER = 7;
export function underWires(poles) {
  const g = new Map(), key = (i, j) => i * 100003 + j; for (let b = 1; b < poles.length; b++) { const p = poles[b - 1], q = poles[b]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 45) continue; const k = key(Math.floor((p[0] + q[0]) / 60), Math.floor((p[1] + q[1]) / 60)); (g.get(k) || g.set(k, []).get(k)).push([p, q]); }
  return (x, y, R = UNDER) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [p, q] of g.get(key(Math.floor(x / 30) + i, Math.floor(y / 30) + j)) || []) { const dx = q[0] - p[0], dy = q[1] - p[1], u = Math.min(1, Math.max(0, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(p[0] + dx * u - x, p[1] + dy * u - y) < R) return true; } return false; };
}
// trees per 100 m cell by the country layer's land-use class (country.js TREES_PER_CELL: procedural decoration, not
// data); only where the ground plan leaves room (≥ 1.5 m off a carriageway and a track, out of buildings, 2 m off water)
export const TREES = { 2: 0.15, 3: 0.5, 4: 26, 5: 5, 6: 0.3, 7: 0.6, 8: 0.2, 11: 0.4, 12: 26, 15: 0.2 }; // (a hectare; a forest's crowns nearly close: from above it was one, the far picture's 70, and thinned out to a park as the street's square came in)
export const WOODS = "#4d6431"; // (the role-play's forest floor)
/** m from the water a wood's trees stand, class c: their crowns are 8 to 11 m to a side from afar (meshes.js farCrown) and hung out over a lake as if they stood in it. Mangrove stands at the water. */
export const BANK = (c) => (c === 12 ? 2 : 8);
/** The cells of a scene's square, a wood going on over the hillside it stands on: a steep cell of the town beside it with no house near is a wood too (the
 *  shaded side of the hill in the middle of Hạ Long is town to the satellite's 100 m). h(x, y): the ground, m; house(x, y, r): one within r. → cls(x, y) */
export function hillWoods(cls, h, house) {
  const wood = (c) => TREES[c] === TREES[4];
  return (x, y) => {
    const c = cls(x, y); if (c !== 7 && c !== 8 && c !== 15) return c;
    if (!wood(cls(x + 100, y)) && !wood(cls(x - 100, y)) && !wood(cls(x, y + 100)) && !wood(cls(x, y - 100))) return c;
    return Math.hypot(h(x + 10, y) - h(x - 10, y), h(x, y + 10) - h(x, y - 10)) > 20 * 0.3 && !house(x, y, 12) ? 4 : c;
  };
}
/** A scene square's own woods: what the country's 100 m cells call forest, mangrove or shrubs bears trees as in the street squares round it (the 2D map
 *  paints its woods from the same cells). cls(x, y): the cell's class; free(x, y, c): room for a trunk there; lean(x, y): how much more ground than on the
 *  map a slope has there, 1 …: as many more trees (a steep face seen head-on was half bare) → [[x, y, kind]], the same at every visit. */
export function landTrees(cls, half, free, seed = 1, lean = null) {
  const out = [], r = rng(seed), CLOSE = 2, most = CLOSE * Math.max(...Object.values(TREES)), WOODED = 1; // (CLOSE: a street square has stands between its trees that close the wood, a scene none: twice the trees. WOODED, a hectare: the odd tree of a field or a yard is the furniture's and the parks')
  for (let pass = 0; pass < (lean ? 2 : 1); pass++) for (let y = -half; y < half; y += 100) for (let x = -half; x < half; x += 100) for (let k = 0; k < most; k++) {
    const u = x + r() * 100, v = y + r() * 100, q = r() * most, c = cls(u, v), d = CLOSE * (TREES[c] || 0) * (pass && TREES[c] >= WOODED ? lean(u, v) - 1 : 1);
    if (d >= WOODED * CLOSE && q < d && Math.max(Math.abs(u), Math.abs(v)) < half - 1 && free(u, v, c)) out.push([u, v, c === 4 && k % 3 ? 1 : c === 5 && !(k % 3) ? 0 : 2]);
  }
  return out;
}

/** Drop underground metro/subway tunnels (kind === 1 connected components that pass through surface buildings)
 *  while preserving surface mainline railways (kind === 0) and open elevated/surface metro stretches. */
export function surfaceRail(rows, hitBuilding) {
  if (!rows?.length) return rows || [];
  const metros = [];
  for (let i = 0; i < rows.length; i++) if (rows[i][0] === 1 && rows[i].length >= 5) metros.push(i);
  if (!metros.length) return rows;
  const ends = new Map();
  for (const idx of metros) {
    const r = rows[idx];
    ends.set(idx, [[r[1], r[2]], [r[r.length - 2], r[r.length - 1]]]);
  }
  const adj = new Map(metros.map((idx) => [idx, []]));
  for (let a = 0; a < metros.length; a++) {
    const i = metros[a], ei = ends.get(i);
    for (let b = a + 1; b < metros.length; b++) {
      const j = metros[b], ej = ends.get(j);
      let linked = false;
      for (const [ax, ay] of ei) for (const [bx, by] of ej) if (Math.hypot(ax - bx, ay - by) <= 5) linked = true;
      if (linked) { adj.get(i).push(j); adj.get(j).push(i); }
    }
  }
  const comp = new Map(), tunnelComp = new Set();
  let cid = 0;
  for (const start of metros) {
    if (comp.has(start)) continue;
    const id = cid++, stack = [start];
    comp.set(start, id);
    while (stack.length) {
      const u = stack.pop();
      for (const v of adj.get(u)) if (!comp.has(v)) { comp.set(v, id); stack.push(v); }
    }
  }
  for (const idx of metros) {
    const id = comp.get(idx);
    if (tunnelComp.has(id)) continue;
    const r = rows[idx];
    for (let i = 1; i + 3 < r.length; i += 2) {
      const x0 = r[i], y0 = r[i + 1], x1 = r[i + 2], y1 = r[i + 3], L = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.ceil(L / 10));
      for (let k = 0; k <= n; k++) {
        if (hitBuilding(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n)) { tunnelComp.add(id); break; }
      }
      if (tunnelComp.has(id)) break;
    }
  }
  return rows.filter((_, i) => !comp.has(i) || !tunnelComp.has(comp.get(i)));
}

// --- one occupancy of the ground -------------------------------------------------------------------------------------
/** Footprint radii (m) of a street tree's trunk at its foot and of a power pole or lamp post. */
/** occupancy keys: what is rooted (trunks, posts), the squares', the tiles' and the measured streets' that came with them. */
export const rootedKey = (k) => k === "street" || k === "rooted" || k.startsWith("street-solids@");
/** What stands fast and never by itself gives way: those, the posts of traffic lights, signs and level crossings, the statues' plinths. (Apart from rootedKey: who sets signs and lights anew asks for what was there before them.) */
export const standsKey = (k) => rootedKey(k) || k === "heads" || k === "signs" || k === "crossings" || k === "statue";
export const TRUNK_R = 0.35, POST_R = 0.2;
/** The posts a sign can hang on: list [[x, y, r (m from its axis to where a sign's own post would stand, its plate against this one)]] → (x, y, R) → those within R m. */
export function hangers(list, cell = 24) {
  const g = new Map(), k = (i, j) => i * 100003 + j; for (const p of list) { const q = k(Math.floor(p[0] / cell), Math.floor(p[1] / cell)); (g.get(q) || g.set(q, []).get(q)).push(p); }
  return (x, y, R) => { const out = []; for (let i = Math.floor((x - R) / cell); i <= Math.floor((x + R) / cell); i++) for (let j = Math.floor((y - R) / cell); j <= Math.floor((y + R) / cell); j++) for (const p of g.get(k(i, j)) || []) if (Math.hypot(p[0] - x, p[1] - y) < R) out.push(p); return out; };
}
/** The square's: its power poles and its lamps (furniture()). */
export const hangersOf = (F) => hangers([...F.poles.map(([x, y]) => [x, y, 0.15]), ...F.lamps.map(([x, y]) => [x, y, 0.08])]);
/** A body W m wide and L m long (along heading h, radians from east) at (x, y) as discs [x, y, r] down its long axis;
 *  corners: true to the body within 0.07 W, at its sides (discs closer to one another) and with a small one in each corner. */
export function bodyDiscs(x, y, h, W, L, corners = false) {
  const long = L >= W, r = (long ? W : L) / 2, n = corners ? Math.ceil(((long ? L : W) - 2 * r) / r - 1e-6) + 1 : Math.max(1, Math.ceil((long ? L : W) / (2 * r))), sp = n > 1 ? ((long ? L : W) - 2 * r) / (n - 1) : 0;
  const ux = long ? Math.cos(h) : -Math.sin(h), uy = long ? Math.sin(h) : Math.cos(h), out = [];
  for (let i = 0; i < n; i++) { const t = (i - (n - 1) / 2) * sp; out.push([x + ux * t, y + uy * t, r]); }
  if (corners) for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const q = 0.3 * r, c = Math.cos(h), s = Math.sin(h), f = a * (L / 2 - q), l = b * (W / 2 - q);
    out.push([x + c * f - s * l, y + s * f + c * l, q]);
  }
  return out;
}
/** The shortest way out for one of radius r at (x, y) who stands in one of `discs` [x, y, r] (come down there, got up there): [dx, dy]
 *  to the nearest spot clear of ALL of them (between two of a row of motorbikes: out of the row, not into the next one) and
 *  `ok`; null: they stand free. With no such spot within 2.5 m: out of the deepest one. */
export function outOf(x, y, r, discs, ok = () => true) {
  let best = null, deep = 0.01; for (const [X, Y, R] of discs) { const d = Math.hypot(x - X, y - Y), n = R + r - d; if (n > deep) { deep = n; best = d > 1e-3 ? [((x - X) / d) * n, ((y - Y) / d) * n] : [n, 0]; } } if (!best) return null;
  const free = (u, v) => discs.every(([X, Y, R]) => Math.hypot(x + u - X, y + v - Y) > R + r - 0.01) && ok(x + u, y + v); if (free(...best)) return best;
  for (let d = 0.1; d <= 2.5; d += 0.1) for (let k = 0; k < 24; k++) { const u = Math.cos(k * 0.2618) * d, v = Math.sin(k * 0.2618) * d; if (free(u, v)) return [u, v]; } return best;
}
/**
 * The ground a scene's things stand on, one for all of them: discs [x, y, r] by owner (set(key, discs) replaces the
 * owner's). The trunks and posts ("street", furniture()), each shop's front things ("front:k", frontProps), the market
 * stalls, the parked vehicles ("parked") and the life groups ("life:place") take theirs; each asks hit() before it
 * stands. need(x, y, R) (set by the world): fills the owners that are computed lazily (the shop fronts) round a spot.
 */
export function occupancy(cell = 6) {
  const g = new Map(), own = new Map(), K = (i, j) => i * 100003 + j;
  let busy = false;
  const o = {
    need: null,
    set(key, discs) {
      for (const c of own.get(key) || []) { const a = g.get(c); if (a) g.set(c, a.filter((d) => d[3] !== key)); }
      const cs = new Set();
      for (const [x, y, r, , body] of discs) { const c = K(Math.floor(x / cell), Math.floor(y / cell)); (g.get(c) || g.set(c, []).get(c)).push(body ? [x, y, r, key, body] : [x, y, r, key]); cs.add(c); } // (body: the one thing that several discs make up)
      own.set(key, cs);
    },
    add(key, discs) { const cs = own.get(key) || new Set(); for (const [x, y, r, , body] of discs) { const c = K(Math.floor(x / cell), Math.floor(y / cell)); (g.get(c) || g.set(c, []).get(c)).push(body ? [x, y, r, key, body] : [x, y, r, key]); cs.add(c); } own.set(key, cs); },
    has: (key) => own.has(key),
    /** Take the discs [x, y, r, owner] centred within R of (x, y) off the ground (owners `only` accepts): → them, for add(). */
    take(x, y, R, only) {
      const out = [];
      for (let i = Math.floor((x - R) / cell); i <= Math.floor((x + R) / cell); i++) for (let j = Math.floor((y - R) / cell); j <= Math.floor((y + R) / cell); j++) {
        const a = g.get(K(i, j)); if (a) g.set(K(i, j), a.filter((d) => { const t = only(d[3], d) && Math.hypot(d[0] - x, d[1] - y) < R; if (t) out.push(d); return !t; }));
      }
      return out;
    },
    /** The discs [x, y, r, owner] centred within R of (x, y) (owners `only` accepts). */
    near(x, y, R, only = () => true) { const out = []; for (let i = Math.floor((x - R) / cell); i <= Math.floor((x + R) / cell); i++) for (let j = Math.floor((y - R) / cell); j <= Math.floor((y + R) / cell); j++) for (const d of g.get(K(i, j)) || []) if (only(d[3], d) && Math.hypot(d[0] - x, d[1] - y) < R) out.push(d); return out; },
    /** The owner of the first disc (of an owner `only(key)` accepts) that a disc [x, y, r] reaches into by more than
     *  tol, or null. */
    hit(x, y, r, only = null, tol = 0.05, quiet = false) {
      if (!Number.isFinite(x + y + r)) return null;
      if (o.need && !busy && !quiet) { busy = true; try { o.need(x, y, r + 2); } finally { busy = false; } } // (the fills ask too: not again)
      const i0 = Math.floor((x - r - 1.2) / cell), i1 = Math.floor((x + r + 1.2) / cell), j0 = Math.floor((y - r - 1.2) / cell), j1 = Math.floor((y + r + 1.2) / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const d of g.get(K(i, j)) || []) if (Math.hypot(d[0] - x, d[1] - y) < d[2] + r - tol && (!only || only(d[3], d))) return d[3] || "?"; // (one without a name is there too: "" was taken for nobody, and forest stands grew into the trees of a street tile)
      return null;
    },
    /** Any of the discs hits: → its owner or null. */
    hits(discs, only = null, tol = 0.05) { for (const [x, y, r] of discs) { const k = o.hit(x, y, r, only, tol); if (k) return k; } return null; },
  };
  return o;
}

/** Footprint radius (m) of the shop-front things, for the clearance checks. */
export const FRONT_R = {
  pot_plant: 0.3, pot_tall: 0.3, planter_box: 0.58, sign_frame_v: 0.3, ban_tho_ong_dia: 0.35, o_du_via_he: 1.35,
  stall_cart: 0.9, stall_banhmi: 1.05, stall_coffee: 0.78, stall_nuocmia: 1.05, tra_da: 0.78,
  stools_set: 0.8, stool_plastic: 0.25, table_plastic: 0.45,
  moto_park_scooter: 1.0, moto_park_underbone: 1.0,
};
/** Their bodies [width, length] (m, the model's x and z): the catalog's true_m (prop.street.*, prop.stall.*,
 *  prop.sign.frame_v; the parked bikes as vehicle.motorbike.scooter / underbone), held equal by world.test.mjs. */
export const FRONT_BODY = {
  pot_plant: [0.83, 0.92], pot_tall: [1.32, 1.09], planter_box: [1.02, 0.36], sign_frame_v: [0.7, 0.44], ban_tho_ong_dia: [0.58, 0.48], o_du_via_he: [2.44, 2.44],
  stall_cart: [1.75, 1.22], stall_banhmi: [1.82, 0.99], stall_coffee: [1.37, 1.26], stall_nuocmia: [1.86, 1.21], tra_da: [1.11, 1.34],
  stools_set: [1.46, 1.37], stool_plastic: [0.3, 0.31], table_plastic: [0.62, 0.62],
  moto_park_scooter: [0.72, 1.86], moto_park_underbone: [0.7, 1.82],
};
const yawH = (yaw) => -Math.PI / 2 + yaw; // (a model's +z turned by three's yaw → its heading from east in scene metres)
/** The discs of front thing [name, x, y, yaw]. */
export const frontDiscs = ([name, x, y, yaw]) => { const [W, L] = FRONT_BODY[name] || [0.6, 0.6]; return bodyDiscs(x, y, yawH(yaw), W, L); };
/** The things in front of kit house o (geom.js buildings().kit): [[name, x, y, yaw, paint a?, paint b?]] on its
 *  sidewalk; hk(k, salt) the house's hash, P the paints. */
export function frontProps(o, sp, hk, P) {
  const res = [];
  const Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
  const mx = (o.ax + o.bx) / 2, my = (o.ay + o.by) / 2, ux = (o.bx - o.ax) / Lf, uy = (o.by - o.ay) / Lf, nx = fx, ny = -fz;
  // round the trunks and posts and the things of the shops before it (the lower house index: one order, however they are
  // asked for; the 3D fills a house's earlier neighbours first, systems/kit.js); the shop's own things are laid out together
  const occ = sp.occ, me = frontKey(o), street = (k) => rootedKey(k) || (k.startsWith("front:") && frontBefore(k, me));
  // each thing whole within its own shop's frontage (the next shop's things are the next shop's), off the trunks and posts
  const own = (ds) => ds.every(([x, y, r]) => Math.abs((x - mx) * ux + (y - my) * uy) + r <= Lf / 2 + 0.05);
  const put = (name, a, out, yaw, pa, pb) => { const x = mx + ux * a + nx * out, y = my + uy * a + ny * out, rr = FRONT_R[name] || 0.3, ds = frontDiscs([name, x, y, yaw]); if (sp.clear(x, y) >= rr && !sp.hit(x, y, rr * 0.8) && !sp.wet(x, y) && own(ds) && !occ?.hits(ds, street)) res.push([name, x, y, yaw, pa, pb]); };
  const side = hk(o.k, 114) % 2 ? 1 : -1, edge = Lf / 2 - 0.45;
  const v = hk(o.k, 110) % 100;
  if (v < 46) put(v < 30 ? "pot_plant" : "pot_tall", side * edge, 0.55, o.yaw + v, P.POTC[v % 6]);
  else if (v < 74) put("planter_box", side * (edge - 0.15), 0.42, o.yaw, P.POTC[v % 6]); // bồn cây vỉa hè
  if (hk(o.k, 115) % 100 < 32) put(v < 50 ? "pot_plant" : "planter_box", -side * (edge - 0.1), 0.48, o.yaw + (v < 50 ? 1.3 : 0), P.POTC[(v + 3) % 6]);
  if (hk(o.k, 111) % 100 < 32) put("sign_frame_v", -side * (edge - 0.1), 0.42, o.yaw, P.SIGNC[hk(o.k, 116) % 8]);
  if (hk(o.k, 118) % 100 < 36) put("ban_tho_ong_dia", side * Math.max(0.35, edge - 0.55), 0.32, o.yaw); // bàn thờ ông Địa
  const st = hk(o.k, 112) % 100;
  if (st < 6) {
    put("stall_banhmi", side * 0.4, 1.65, o.yaw, o.awning);
    put("stools_set", -side * 1.25, 1.85, o.yaw, P.STOOLC[st % 4], P.STOOLC[(st + 1) % 4]);
    put("o_du_via_he", -side * 1.15, 1.8, o.yaw + st, P.SIGNC[st % 8]);
  } else if (st < 11) {
    put("stall_coffee", side * 0.45, 1.55, o.yaw, o.awning);
    put("stools_set", -side * 1.15, 1.8, o.yaw, P.STOOLC[st % 4], P.STOOLC[(st + 1) % 4]);
    put("o_du_via_he", -side * 1.1, 1.75, o.yaw + st, P.SIGNC[st % 8]);
  } else if (st < 15) {
    put(st % 2 ? "stall_nuocmia" : "tra_da", side * 0.4, 1.6, o.yaw, o.awning);
    for (let s = 0; s < 3; s++) put("stool_plastic", -side * (0.4 + s * 0.5), 1.35 + (s % 2) * 0.35, o.yaw + s, P.STOOLC[(st + s) % 4]);
    put("o_du_via_he", -side * 0.9, 1.6, o.yaw + st, P.SIGNC[st % 8]);
  } else if (st < 20) {
    put("stall_cart", side * 0.4, 1.7, o.yaw + Math.PI / 2, o.awning);
    put("stools_set", -side * 1.3, 1.9, o.yaw, P.STOOLC[st % 4], P.STOOLC[(st + 1) % 4]);
    put("o_du_via_he", -side * 1.15, 1.85, o.yaw + st, P.SIGNC[st % 8]);
  } else if (st < 31) {
    for (let s = 0; s < 3; s++) put("stool_plastic", -side * (0.3 + s * 0.55), 1.0 + (s % 2) * 0.35, o.yaw + s, P.STOOLC[(st + s) % 4]);
  } else if (st < 40) { // a sidewalk eatery / iced-tea corner: a low table or trà đá tray with stools round it
    put(st < 35 ? "tra_da" : "table_plastic", side * 0.2, 1.4, o.yaw + st, P.STOOLC[st % 4]);
    const r = st < 35 ? 0.85 : 0.6;
    for (let s = 0; s < 4; s++) { const a = s * 1.571 + st * 0.3; put("stool_plastic", side * 0.2 + Math.cos(a) * r, 1.4 + Math.sin(a) * r, o.yaw + s, P.STOOLC[(st + s + 1) % 4]); }
    if (st < 35) put("o_du_via_he", side * 0.2, 1.4, o.yaw + st, P.SIGNC[st % 8]);
  }
  // the shop's motorbikes, nose to the door, side by side on the sidewalk (none where a cart or stools are out;
  // each kept whole off the carriageway: FRONT_R 1 m from its middle)
  if (st >= 40 && P.MOTOC) {
    const nb = Math.min(Math.floor(Lf / 0.72), [1, 2, 3, 4, 5, 6, 8][hk(o.k, 117) % 7]);
    for (let b = 0; b < nb; b++) {
      const h = hk(o.k, 130 + b);
      put(h % 3 ? "moto_park_scooter" : "moto_park_underbone", (b - (nb - 1) / 2) * 0.7, 1.75 + (h % 7) * 0.03, o.yaw + Math.PI + ((h >>> 3) % 9 - 4) * 0.04, P.MOTOC[(h >>> 6) % P.MOTOC.length]);
    }
  }
  if (occ && !occ.has(me)) occ.set(me, res.flatMap(frontDiscs));
  return res;
}
/** A kit house's owner key on the ground (its index is per street tile: the spot makes it one of a kind) and their one
 *  order (index, then x, then y): a shop's front things keep off those of the shops before it. */
export const frontKey = (o) => `front:${o.k}:${Math.round(o.x * 10)}:${Math.round(o.y * 10)}`;
export function frontBefore(a, b) {
  const p = a.split(":"), q = b.split(":");
  return (+p[1] - +q[1] || +p[2] - +q[2] || +p[3] - +q[3]) < 0;
}
export const frontOrder = (a, b) => a.k - b.k || Math.round(a.x * 10) - Math.round(b.x * 10) || Math.round(a.y * 10) - Math.round(b.y * 10);
/** The house hash of the kit (stable per building index). */
export const hk = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;

/** A market's stalls: 8 around its point, 8 m out, each kept off carriageways, buildings and water (r 1.2 m). */
export function stalls(C, sp) {
  const out = [];
  (C.markets || []).forEach((m) => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283, x = m.x + Math.cos(a) * 8, y = m.y + Math.sin(a) * 8;
      if (sp.clear(x, y) >= 1.2 && !sp.hit(x, y, 1.0) && !sp.wet(x, y) && !sp.occ?.hit(x, y, 0.9, (k) => k !== "stalls")) out.push([x, y, a, i]); // (off the trunks, posts and the shops' things)
    }
  });
  sp.occ?.set("stalls", out.map(([x, y]) => [x, y, 0.9]));
  return out;
}

// --- people and boats (the f(t) ones the 3D draws; the shared sim's vehicles are core/sim.js) ---------------------

/** Circling crowds at the markets, landmarks, and WorldPop-scaled parks (logic.js planCrowd), less any whose loop (±15 %,
 *  checked every metre or so) touches a carriageway, a building or water. */
export function crowds(C, sp, popRec = null) {
  const out = [];
  (C.markets || []).forEach((m, k) => out.push(...planCrowd(m.x, m.y, 14, 14, 100 + k)));
  for (const l of C.landmarks || []) out.push(...planCrowd(l.x, l.y, 8, 20, 300 + out.length));
  const ok = (o) => { const n = Math.ceil(o.rad * 7.3); for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832; for (const f of [0.85, 1, 1.15]) { const x = o.x + Math.cos(a) * o.rad * f, y = o.y + Math.sin(a) * o.rad * f; if (sp.wet(x, y) || sp.hit(x, y, 0.3) || sp.clear(x, y) < 0.3) return false; } } return true; };
  const kept = out.filter(ok);
  if (popRec && C.parks?.length) {
    const half = C.half_m || 1500;
    let parkAdded = 0;
    for (let pi = 0; pi < C.parks.length && parkAdded < 96; pi++) {
      const ring = C.parks[pi];
      const target = Math.min(32, 96 - parkAdded, parkCrowdCount(popRec, half, ring));
      if (target <= 0) continue;
      const m = ringMetrics(ring, 0);
      const r = rng(701 + pi * 97);
      let placed = 0;
      for (let tries = 0; tries < target * 12 && placed < target; tries++) {
        const x = m.minX + r() * (m.maxX - m.minX);
        const y = m.minY + r() * (m.maxY - m.minY);
        if (!inside(ring, x, y)) continue;
        const walker = { x, y, a: r() * 6.283, rad: 1.8 + r() * 4.5, w: (r() < 0.5 ? -1 : 1) * (0.04 + r() * 0.08), ph: r() * 6.283 };
        if (!ok(walker)) continue;
        kept.push(walker);
        placed++;
        parkAdded++;
      }
    }
  }
  return kept;
}

/** A walker's position at time t (s) → out [x, y, heading]: circling (logic.js walkerAt), back and forth on one
 *  sidewalk (`p`, `side`: turns back on the same sidewalk) or along `legs` (walks and waits, a cycle); out[3] its speed
 *  (m/s; 0 while waiting at a kerb: it stands, it does not walk on the spot). */
export function walkAt(o, t, out = [0, 0, 0]) {
  if (o.legs) {
    let u = (((o.off + t) % o.T) + o.T) % o.T;
    for (const g of o.legs) {
      if (u > g.d) { u -= g.d; continue; }
      if (g.wait) { out[0] = g.x; out[1] = g.y; out[2] = g.h; out[3] = 0; return out; }
      const f = g.d ? u / g.d : 0;
      out[0] = g.x0 + (g.x1 - g.x0) * f; out[1] = g.y0 + (g.y1 - g.y0) * f; out[2] = Math.atan2(g.y1 - g.y0, g.x1 - g.x0); out[3] = o.v;
      return out;
    }
  }
  if (!o.p) return walkerAt(o, t, out);
  const L = o.p.len, d = (((o.off + o.v * t) % (2 * L)) + 2 * L) % (2 * L), fwd = d < L;
  along(o.p, fwd ? d : 2 * L - d, out);
  out[0] += Math.sin(out[2]) * o.lane * o.side; out[1] -= Math.cos(out[2]) * o.lane * o.side;
  if (fwd !== o.v > 0) out[2] += Math.PI; // (the way it walks: v < 0 walks the out leg toward the path's start)
  out[3] = Math.abs(o.v);
  return out;
}
const onFoot = (sp, x, y) => sp.clear(x, y) >= 0.25 && !sp.hit(x, y, 0.3) && !sp.wet(x, y);

/** Explicit deterministic NPC walker states (R4.B). */
export const NPC_STATE = {
  WALK: "WALK",
  PAUSE_BROWSE: "PAUSE_BROWSE",
  CHAT_PAIR: "CHAT_PAIR",
  WAIT_CROSS: "WAIT_CROSS",
  CROSSING: "CROSSING",
  SHELTER_RAIN: "SHELTER_RAIN",
};

/** Up to n sidewalk walkers within R m of (x, y), back and forth on a stretch of a fitted street piece
 *  (world/streets.js) where it leaves `room` ≥ 1.2 m between the kerb and the houses: on one side, 0.3–1.2 m from the
 *  kerb, turning back on the same sidewalk at the stretch's ends; the stretch (15–80 m) clear of carriageways,
 *  buildings and water, checked every metre. Seeded. */
export function sidewalkWalkers(rows, sp, x, y, seed, n, R = 260) {
  const rr = rng(seed), out = [], q = [0, 0, 0];
  const near = joined(rows).filter((row) => row[0] <= 4 && (row.room ?? 2) >= 1.2 && row.some((v, i) => i % 2 === 1 && Math.abs(v - x) < R && Math.abs(row[i + 1] - y) < R));
  if (!near.length) return out;
  for (let k = 0; k < n * 3 && out.length < n; k++) {
    const row = near[Math.floor(rr() * near.length)], p = pathOf(row, 1), rawRoom = row.room ?? 2, room = Math.min(rawRoom, 2.4);
    const lane = widthOf(row) / 2 + 0.3 + rr() * Math.min(0.9, room - 0.9), s0 = rr() * p.len, v = (rr() < 0.5 ? -1 : 1) * (1.0 + rr() * 0.6), ph = rr() * 6.283, side = rr() < 0.5 ? 1 : -1;
    const ok = (s) => { along(p, s, q); return onFoot(sp, q[0] + Math.sin(q[2]) * lane * side, q[1] - Math.cos(q[2]) * lane * side); };
    if (!ok(s0) || Math.hypot(q[0] - x, q[1] - y) > R) continue;
    let a = s0, b = s0;
    while (a - 1 >= 0 && s0 - a < 40 && ok(a - 1)) a -= 1;
    while (b + 1 <= p.len && b - s0 < 40 && ok(b + 1)) b += 1;
    if (b - a < 15) continue;
    const st = [row[0]];
    for (let s = a; s <= b + 1e-6; s += 1) { along(p, s, q); st.push(q[0], q[1]); }
    const sp2 = pathOf(st, 1);
    // (the walker follows the resampled path's chords, offset by its own headings: checked again as walked)
    let walked = true;
    for (let s = 0; s <= sp2.len && walked; s += 0.25) { along(sp2, s, q); walked = onFoot(sp, q[0] + Math.sin(q[2]) * lane * side, q[1] - Math.cos(q[2]) * lane * side); }
    if (!walked) continue;
    const off = rr() * sp2.len, u = ph / 6.283, age = u < 0.15 ? "elder" : u < 0.3 ? "child" : "adult";
    const baseV = age === "elder" ? 0.7 + ((u * 7.3) % 1) * 0.3 : age === "child" ? 1.1 + ((u * 11.7) % 1) * 0.4 : 0.9 + ((u * 13.1) % 1) * 0.5;
    out.push({ way: row, p: sp2, off, v, baseV, lane, side, ph, room: rawRoom, age, seed: ((Math.floor(ph * 1e6) ^ Math.floor(off * 1e4)) >>> 0), state: NPC_STATE.WALK });
  }
  return out;
}

/** Walkers who cross the street at a zebra (geom.js zebraSpots) within R m of (x, y): along one sidewalk to the kerb,
 *  a look at the road (WAIT_MIN…WAIT_MAX s, illustrative; then until the light or the gap lets them: stepWalker), across on the zebra,
 *  along the other sidewalk, back on that same sidewalk, a wait, across, back — a cycle. Each sidewalk stretch
 *  (10–30 m, straight along the street at the zebra) is clear of carriageways, buildings and water every metre. */
export const WAIT_MIN = 1.5, WAIT_MAX = 5;
export function crossingWalkers(spots, sp, x, y, seed, n, R = 260) {
  const rr = rng(seed), out = [];
  const near = spots.filter((z) => Math.abs(z.x - x) < R && Math.abs(z.y - y) < R);
  for (let k = 0; k < n * 3 && out.length < n && near.length; k++) {
    const z = near[Math.floor(rr() * near.length)], nx = -z.uy, ny = z.ux, half = z.w / 2 + 0.3 + rr() * 0.6, j = (rr() - 0.5) * 2 * (crossHalf(z) - 0.4); // (j: where on the zebra's width)
    const kerb = (sd) => [z.x + nx * half * sd + z.ux * j, z.y + ny * half * sd + z.uy * j];
    const run = (sd, dir) => { const [kx, ky] = kerb(sd); let L = 0; while (L < 30 && [0.25, 0.5, 0.75, 1].every((f) => onFoot(sp, kx + z.ux * dir * (L + f), ky + z.uy * dir * (L + f)))) L++; /* (not at whole metres only: the corner of a house lay between two) */ return onFoot(sp, kx, ky) ? L : 0; };
    let best = null;
    for (const dir of [1, -1]) { const L = Math.min(run(1, dir), run(-1, dir)); if (L >= 10 && (!best || L > best[1])) best = [dir, L]; }
    if (!best) continue;
    const [dir, L] = best, v = 1.0 + rr() * 0.5, [ax, ay] = kerb(1), [bx, by] = kerb(-1);
    const fx = z.ux * dir * L, fy = z.uy * dir * L, w1 = WAIT_MIN + rr() * (WAIT_MAX - WAIT_MIN), w2 = WAIT_MIN + rr() * (WAIT_MAX - WAIT_MIN);
    const walk = (x0, y0, x1, y1) => ({ x0, y0, x1, y1, d: Math.hypot(x1 - x0, y1 - y0) / v });
    const wait = (px, py, h, d) => ({ wait: true, x: px, y: py, h, d });
    const across = Math.atan2(by - ay, bx - ax);
    const legs = [walk(ax + fx, ay + fy, ax, ay), wait(ax, ay, across, w1), walk(ax, ay, bx, by), walk(bx, by, bx + fx, by + fy),
      walk(bx + fx, by + fy, bx, by), wait(bx, by, across + Math.PI, w2), walk(bx, by, ax, ay), walk(ax, ay, ax + fx, ay + fy)];
    const T = legs.reduce((a, g) => a + g.d, 0);
    const ph = rr() * 6.283, off = rr() * T;
    out.push({ legs, T, off, zebra: z, ph, v, state: NPC_STATE.WALK, seed: ((Math.floor(ph * 1e6) ^ Math.floor(off * 1e4)) >>> 0) });
  }
  return out;
}
/** Is (x, y) on a zebra of `spots` (the stripes' band)? */
export function onZebra(spots, x, y) {
  for (const z of spots) {
    const dx = x - z.x, dy = y - z.y, a = dx * z.ux + dy * z.uy, b = -dx * z.uy + dy * z.ux;
    if (Math.abs(a) <= crossHalf(z) && Math.abs(b) <= z.w / 2 + 1.0) return true;
  }
  return false;
}

/** Walkers keep apart (a cheap separation step, no state): positions P [x0, y0, x1, y1, …] within MIN_GAP m of each
 *  other are pushed apart along the line between them, each by half the overlap, a push kept only where the walker
 *  stays on foot (ok(x, y)); up to `passes` passes. Returns the pushes made. V (optional, m/s per walker): one standing
 *  (V < 0.1) holds its place and the one walking by steps aside the whole overlap (where it stays on foot): a standing
 *  person is not shoved about, sliding with no step, by everyone who passes. ponytail: position-based, no velocities
 *  in the push; a dense crowd that should steer early needs an RVO step. */
export const MIN_GAP = 0.55;
export function separate(P, ok, passes = 12, V = null) { // (stops at the first pass that moves nobody: 12 for a crowd held at a kerb by the light)
  let moved = 0;
  for (let k = 0; k < passes; k++) { const m = separate1(P, ok, V, k > 7 ? 0.9 : 0); moved += m; if (!m) break; }
  return moved;
}
/** turn: rad, the push goes that much aside: three in a line between two edges push the middle one to and fro for ever. */
function separate1(P, ok, V, turn) {
  const n = P.length >> 1, grid = new Map(), key = (i, j) => i * 65599 + j;
  for (let k = 0; k < n; k++) { const q = key(Math.floor(P[2 * k] / 2), Math.floor(P[2 * k + 1] / 2)); const l = grid.get(q); if (l) l.push(k); else grid.set(q, [k]); }
  let moved = 0;
  for (let k = 0; k < n; k++) {
    const i0 = Math.floor(P[2 * k] / 2), j0 = Math.floor(P[2 * k + 1] / 2);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const m of grid.get(key(i, j)) || []) {
      if (m <= k) continue;
      let dx = P[2 * m] - P[2 * k], dy = P[2 * m + 1] - P[2 * k + 1], d = Math.hypot(dx, dy);
      if (d >= MIN_GAP) continue;
      if (d < 1e-6) { dx = Math.cos(k + m); dy = Math.sin(k + m); d = 1; } else { dx /= d; dy /= d; }
      if (turn) [dx, dy] = [dx * Math.cos(turn) - dy * Math.sin(turn), dx * Math.sin(turn) + dy * Math.cos(turn)];
      const e = (MIN_GAP - Math.min(d, MIN_GAP)) / 2 + 1e-3;
      if (V && (V[k] < 0.1) !== (V[m] < 0.1)) { // (one standing: the walker steps aside, the whole overlap)
        const j = V[k] < 0.1 ? m : k, s = j === m ? 1 : -1, cx = P[2 * j] + s * dx * 2 * e, cy = P[2 * j + 1] + s * dy * 2 * e;
        if (ok(cx, cy)) { P[2 * j] = cx; P[2 * j + 1] = cy; moved++; continue; }
      }
      const ax = P[2 * k] - dx * e, ay = P[2 * k + 1] - dy * e, bx = P[2 * m] + dx * e, by = P[2 * m + 1] + dy * e;
      const okA = ok(ax, ay), okB = ok(bx, by);
      if (okA) { P[2 * k] = ax; P[2 * k + 1] = ay; }
      if (okB) { P[2 * m] = bx; P[2 * m + 1] = by; }
      if (okA && !okB) { P[2 * k] -= dx * e; P[2 * k + 1] -= dy * e; if (!ok(P[2 * k], P[2 * k + 1])) { P[2 * k] += dx * e; P[2 * k + 1] += dy * e; } }
      if (okB && !okA) { P[2 * m] += dx * e; P[2 * m + 1] += dy * e; if (!ok(P[2 * m], P[2 * m + 1])) { P[2 * m] -= dx * e; P[2 * m + 1] -= dy * e; } }
      if (!okA && !okB) { // (both against an edge, e.g. two on a zebra: one steps aside, across the line between them)
        for (const [j, sg] of [[m, 1], [m, -1], [k, 1], [k, -1]]) { const cx = P[2 * j] - dy * sg * 2 * e, cy = P[2 * j + 1] + dx * sg * 2 * e; if (ok(cx, cy)) { P[2 * j] = cx; P[2 * j + 1] = cy; break; } }
      }
      moved++;
    }
  }
  return moved;
}

/** River boats: along the rivers (C.rivers rows [width m, x0, y0, …]) on the runs longer than 200 m where the water
 *  is wide enough for a hull (wet at the centre line and 1.6 m to each side, checked every 2 m, 14 m inside the scene's edge). A run wide enough
 *  for two water lanes (LANES: the widest offset wet at ±(lane + 1.6) all along, checked every 5 m) carries up to 6
 *  boats keeping to the right of their way (logic.js vehicleAt), all at one speed so none catches another; a narrow
 *  run one boat on the centre line. */
export const LANES = [12, 8, 5], /* (3 left two wide hulls 2 m between them) */ BOAT_V = 2.4;
/** Has a hull L × W m its water along the whole way of boat b (boatPlan), both ways? The plan keeps room for 14 × 5.2 m; a rice barge is 26 m long. */
export function boatFits(b, sp, L, W) {
  if (L <= 14 && W <= 5.2) return true; const q = [0, 0, 0], r = W / 2 + 0.3, n = Math.ceil(L / W);
  for (let s = 0; s <= b.p.len; s += 3) for (const o of b.lane ? [b.lane, -b.lane] : [0]) { along(b.p, s, q); const c = Math.cos(q[2]), d = Math.sin(q[2]); for (let i = 0; i <= n; i++) { const f = (i / n - 0.5) * L, x = q[0] + d * o + c * f, y = q[1] - c * o + d * f; if (!sp.wet(x, y) || sp.hit(x, y, r)) return false; } }
  return true;
}
export function boatPlan(C, sp) {
  const out = [], q = [0, 0, 0];
  const wetAt = (o) => { const x = q[0] + Math.sin(q[2]) * o, y = q[1] - Math.cos(q[2]) * o; return sp.wet(x, y) && !sp.hit(x, y, 0.3); }; // (nor through a house on stilts)
  const HULL = 2.6, HALF = 7, hull = (o) => [-HALF, -HALF / 2, 0, HALF / 2, HALF].every((f) => { const x = q[0] + Math.sin(q[2]) * o + Math.cos(q[2]) * f, y = q[1] - Math.cos(q[2]) * o + Math.sin(q[2]) * f; return !sp.hit(x, y, HULL); }); // m: what a hull keeps from the houses all along, its bow swings out in a bend (0.3 m past its flank a boat reached into a house in Rạch Giá)
  const H = (C.half_m ?? Infinity) - LANES[0] - 2; // (a lane's hull stays inside the scene square: no water beyond it)
  const ok = () => Math.abs(q[0]) < H && Math.abs(q[1]) < H && wetAt(0) && hull(0) && wetAt(1.6) && wetAt(-1.6);
  // no two of them by one another's way: a run ends APART m from the runs of the rivers before it (where they meet)
  const APART = 2 * LANES[0] + 8, taken = new Set(), cell = (x, y) => Math.floor(x / APART) * 65599 + Math.floor(y / APART);
  const free = () => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (taken.has(cell(q[0] + i * APART, q[1] + j * APART))) return false; return true; };
  const runs = [];
  for (const row of C.rivers || []) {
    const p = pathOf(row, 1), first = runs.length;
    let run = null;
    for (let s = 0; s <= p.len; s += 2) { // (2 m: the boat drives the chords between the samples)
      along(p, s, q);
      if (ok() && free()) (run ||= [0]).push(q[0], q[1]);
      else { if (run) runs.push(run); run = null; }
    }
    if (run) runs.push(run);
    for (const r of runs.slice(first)) for (let i = 1; i < r.length; i += 2) taken.add(cell(r[i], r[i + 1]));
  }
  runs.map((r) => pathOf(r, 1)).filter((p) => p.len > 200).forEach((p, k) => {
    const lane = LANES.find((L) => { for (let s = 0; s <= p.len; s += 2) { along(p, s, q); for (const o of [L - 1.6, L + 1.6, -L + 1.6, -L - 1.6]) if (!wetAt(o)) return false; if (!hull(L) || !hull(-L)) return false; } return true; }) || 0; // (2 m: the run's own samples; heading-true lanes (motion: right of the way it goes) left a bend's far side unchecked at 5 m)
    const n = lane ? Math.min(6, Math.floor(p.len / 350)) : 1;
    for (let i = 0; i < n; i++) out.push({ p, off: ((i + 0.5) / n) * p.len, v: (k + i) % 2 ? BOAT_V : -BOAT_V, lane });
  });
  return out;
}

// --- trains and ferries by their timetables (web/data/transit.json) ----------------------------------------------
/** Atlas map units → the scene's local metres (x east, y north; logic.js toMap's inverse). */
export const toLocal = (C, mx, my) => (C.map ? toLocalL(C, mx, my) : [0, 0]); // (logic.js: the scene's frame, frameOf)
/** The arc length along path p nearest (x, y) → [s, distance]. */
function project(p, x, y) {
  let best = [0, Infinity], acc = 0;
  for (let i = 0; i + 3 < p.pts.length; i += 2) {
    const ax = p.pts[i], ay = p.pts[i + 1], bx = p.pts[i + 2], by = p.pts[i + 3], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (L * L))), d = Math.hypot(ax + dx * f - x, ay + dy * f - y);
    if (d < best[1]) best = [acc + f * L, d];
    acc += L;
  }
  return best;
}
const hm = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
export const TRAIN_V = 12, METRO_V = 11, FERRY_V = 8, DWELL = 20; // m/s near a station / in the scene, min (illustrative)
const DAY = 1440;
/** Minutes since 00:00 Vietnam time for a UTC second-of-day clock (mode.js's shared clock). */
export const vnMin = (tsec) => ((((tsec / 60 + 420) % DAY) + DAY) % DAY);

/** The scene's scheduled movers: [{kind: "train" | "metro" | "ferry", p (path, local m), lane, cars, at(minute) → s
 *  along p or null (not in the scene)}]. Trains: every SE train calling at a transit.json station within 3 km of the
 *  square, on the mainline track (rail rows kind 0, > 300 m) nearest it (within 300 m, or running on to it from an end): in at TRAIN_V, standing at the station from arr to
 *  dep (DWELL min before the first departure / after the last arrival), out at TRAIN_V (S-bound towards the track's southern end). Metro: on the longest metro track (kind 1) of a
 *  city with an open line, one train each way every `windows` headway between open and close (both tracks ±1.8 m). out.tracks: the side
 *  (platform) tracks the trains use, rail rows to draw and to count as track bed.
 *  Ferries: a transit.json ferry with departures whose travel.json leg starts in the square, from the pier at FERRY_V
 *  (out) and in to it, drawn only while in the square and on the scene's water (sp) (back: arriving at departure + leg km / FERRY_V). Days of service and Tết changes are not read. */
export const PLAT_R = 250, PLAT_OFF = [0, 4.5, -4.5];
/** The stretch [a, b] of path p offset `off` m to its right → a rail row [0, x0, y0, …] (every 10 m). */
function offsetPath(p, a, b, off) {
  const row = [0], q = [0, 0, 0];
  for (let s = a; s <= b + 1e-6; s += 10) { along(p, s, q); row.push(q[0] + Math.sin(q[2]) * off, q[1] - Math.cos(q[2]) * off); }
  return row;
}
export function scheduled(C, transit, travel, sp = null) {
  const out = [];
  out.tracks = [];
  if (!transit || !C.map) return out;
  const half = C.half_m, inSq = (x, y) => Math.abs(x) < half && Math.abs(y) < half;
  const rails = (k) => (C.rail || []).filter((r) => r[0] === k).map((r) => pathOf(r, 1)).sort((a, b) => b.len - a.len);
  // mainline
  for (const [i, st] of (transit.rail?.stations || []).entries()) {
    if (st.x == null) continue; // (a station not found in OpenStreetMap)
    const [x, y] = toLocal(C, st.x, st.y);
    if (Math.abs(x) > half + 3000 || Math.abs(y) > half + 3000) continue;
    const p = rails(0).filter((q) => q.len > 300).sort((a, b) => project(a, x, y)[1] - project(b, x, y)[1])[0];
    if (!p) continue;
    let [s0, d] = project(p, x, y); // (a station beyond the track's end in the square: the track runs on to it)
    if (d > 300 && (s0 < 1 || s0 > p.len - 1)) s0 = s0 < 1 ? -d : p.len + d; else if (d > 300) continue;
    // platforms: a train takes the lowest track free over its stay (±5 min), lanes PLATFORM m apart, joining the main
    // line within PLAT_R m of the station (the side tracks are drawn: out.tracks)
    const busy = [[], [], []], calls = [];
    for (const tr of transit.rail.trains || []) {
      const stop = tr.stops.find((q) => q[0] === i);
      if (!stop) continue;
      const a0 = (stop[1] ?? stop[2] - DWELL) - 5, d0 = (stop[2] ?? stop[1] + DWELL) + 5, a = ((a0 % DAY) + DAY) % DAY; // (times run over several days: a daily cycle)
      calls.push([tr, stop, a, a + d0 - a0]);
    }
    calls.sort((u, v) => u[2] - v[2]);
    const clash = (w, a, d) => w.some(([x, y]) => a < y && x < d || a + DAY < y && x < d + DAY || a < y + DAY && x + DAY < d);
    const plat = new Map();
    for (const [tr, , a, d] of calls) { const k = busy.findIndex((w) => !clash(w, a, d)); plat.set(tr.id, Math.max(0, k)); if (k >= 0) busy[k].push([a, d]); }
    for (const k of [1, 2]) if (busy[k].length && s0 >= 0 && s0 <= p.len) out.tracks.push(offsetPath(p, Math.max(0, s0 - PLAT_R), Math.min(p.len, s0 + PLAT_R), PLAT_OFF[k]));
    const southUp = p.pts[p.pts.length - 1] < p.pts[1]; // (increasing s heads south)
    for (const tr of transit.rail.trains || []) {
      const stop = tr.stops.find((q) => q[0] === i);
      if (!stop) continue;
      const sg = (tr.dir === "S") === southUp ? 1 : -1, arr = stop[1], dep = stop[2];
      const reach = p.len + Math.abs(s0) + Math.abs(s0 - p.len); // (far enough to cross the whole track)
      const po = PLAT_OFF[plat.get(tr.id) || 0];
      out.push({ kind: "train", id: tr.id, p, lane: 0, laneAt: po ? (s) => po * Math.max(0, Math.min(1, (PLAT_R - Math.abs(s - s0)) / 100)) : null, cars: 10 /* (a locomotive and nine coaches: assumed) */, at: (m) => {
        const before = arr == null ? null : ((arr - m) % DAY + DAY) % DAY, after = dep == null ? null : ((m - dep) % DAY + DAY) % DAY;
        let s = null;
        const a = arr ?? dep - DWELL, d = dep ?? arr + DWELL; // (at the origin it stands DWELL min before leaving, at the terminus after arriving)
        if (((m - a) % DAY + DAY) % DAY <= ((d - a) % DAY + DAY) % DAY) s = s0;
        else if (before != null && before * 60 * TRAIN_V < reach) s = s0 - sg * before * 60 * TRAIN_V;
        else if (after != null && after * 60 * TRAIN_V < reach) s = s0 + sg * after * 60 * TRAIN_V;
        return s != null && s >= 0 && s <= p.len ? s : null;
      }, dir: sg });
    }
  }
  // metro
  const line = (transit.metro || []).find((m) => m.city === C.id && /open/.test(m.status || ""));
  const mp = line && rails(1)[0];
  if (mp) {
    const svc = (line.service || [])[0];
    const windows = svc?.windows || [[svc?.open || "05:30", svc?.close || "22:00", 10]];
    for (const dir of [1, -1]) out.push({ kind: "metro", id: `${line.id}${dir > 0 ? "+" : "-"}`, p: mp, lane: 1.8, cars: 4, dir, at: (m) => {
      const w = windows.find(([a, b]) => m >= hm(a) && m < hm(b));
      if (!w) return null;
      const h = w[2] * 60, u = (((m - hm(w[0])) * 60 + (dir > 0 ? 0 : h / 2)) % h) * METRO_V; // (the other way half a headway later)
      return u <= mp.len ? (dir > 0 ? u : mp.len - u) : null;
    } });
  }
  // ferries
  for (const f of transit.ferry || []) {
    const leg = f.leg && travel?.legs?.find((l) => l.id === f.leg);
    if (!leg || !f.departures?.out) continue;
    const flat = [0];
    for (let i = 0; i + 1 < leg.path.length; i += 2) flat.push(...toLocal(C, leg.path[i], leg.path[i + 1]));
    if (!inSq(flat[1], flat[2])) continue;
    // (drawn only along the first stretch from the pier that stays in the square and on the scene's water)
    const full = pathOf(flat, 1), q = [0, 0, 0], cut = [0];
    for (let s = 0; s <= full.len; s += 10) { along(full, s, q); if (!inSq(q[0], q[1]) || (sp && !sp.wet(q[0], q[1]))) break; cut.push(q[0], q[1]); }
    if (cut.length < 7) continue;
    const p = pathOf(cut, 1), legM = (leg.km || f.km || 0) * 1000;
    const runs = [...f.departures.out.map((d) => [hm(d), 1]), ...(f.departures.back || []).map((d) => [(hm(d) + legM / FERRY_V / 60) % DAY, -1])];
    runs.forEach(([t0, sg], k) => out.push({ kind: "ferry", id: `${f.id}${k}`, p, lane: 0, dir: sg, at: (m) => {
      const dt = sg > 0 ? ((m - t0) % DAY + DAY) % DAY : ((t0 - m) % DAY + DAY) % DAY, s = dt * 60 * FERRY_V;
      return s <= p.len ? s : null;
    } }));
  }
  return out;
}
/** A scheduled mover's car c at Vietnam minute m → out [x, y, heading] or null when not in the scene. Cars trail
 *  back(o, c) m behind the first; heading along the way of travel. */
const back = (o, c) => (o.kind === "metro" ? 20.6 * c : c && 18.6 + 20.2 * (c - 1)); // (m from the middle of a train's first vehicle to that of its c-th, over the couplers: the locomotive 16.9 m, a coach 20.1)
/** Does the scheduled o run at some time from minute m to s seconds later. Looked at every 4 s: a short line may be entered and left within them. */
export function runsWithin(o, m, s) {
  for (let k = 0; k < s; k += 4) if (o.at(m + k / 60) != null) return true;
  return o.at(m + s / 60) != null;
}

export function scheduledAt(o, m, c = 0, out = [0, 0, 0]) {
  const s0 = o.at(m);
  if (s0 == null) return null;
  const s = s0 - (o.dir || 1) * back(o, c);
  if (s < 0 || s > o.p.len) return null;
  along(o.p, s, out);
  if ((o.dir || 1) < 0) out[2] += Math.PI;
  const lane = o.laneAt ? o.laneAt(s) * (o.dir || 1) : o.lane; // (platform offsets are fixed to the track's right)
  out[0] += Math.sin(out[2]) * lane; out[1] -= Math.cos(out[2]) * lane; // (keep right)
  return out;
}

// --- zebra crossers that read the road: the signal phase and the traffic -----------------------------------------
/** One step of a zebra crosser (crossingWalkers): walks its legs; at a kerb wait it leaves only once the leg's
 *  minimum wait is over and canGo(o.zebra) says so (the pedestrian phase of a signal, no vehicle too close to stop).
 *  State: o.k (leg), o.u (s into it); first call starts at o.off into the cycle. → out [x, y, heading]. */
export function stepWalker(o, dt, canGo, out = [0, 0, 0], opts = null) {
  const L = o.legs;
  if (o.k == null) { let u = ((o.off % o.T) + o.T) % o.T, k = 0; while (u > L[k].d) { u -= L[k].d; k = (k + 1) % L.length; } o.k = k; o.u = u; if ((k === 2 || k === 6) && !canGo(o.zebra)) { o.k = k - 1; o.u = 0; } } // (one that comes into being on a crossing at the wrong moment waits at the kerb)
  const wasCrossing = !L[o.k].wait && (o.k === 2 || o.k === 6);
  const rain = opts?.rain || 0;
  let mul = 1;
  if (wasCrossing && !canGo(o.zebra)) mul = 1.45; // hurry across if signal turns red / car nears while mid-zebra
  else if (!L[o.k].wait && !wasCrossing && rain > 0.25 && o.age !== "elder") mul = 1.35;
  o.u += dt * mul;
  for (let guard = 0; guard < L.length; guard++) {
    const g = L[o.k];
    if (o.u < g.d) break;
    if (g.wait && !canGo(o.zebra)) { o.u = g.d; break; } // (keeps waiting at the kerb)
    o.u -= g.d; o.k = (o.k + 1) % L.length;
  }
  const g = L[o.k];
  if (g.wait) {
    o.state = NPC_STATE.WAIT_CROSS;
    out[0] = g.x; out[1] = g.y; out[2] = g.h; out[3] = 0;
    return out;
  }
  const onZeb = o.k === 2 || o.k === 6;
  o.state = onZeb ? NPC_STATE.CROSSING : NPC_STATE.WALK;
  const f = g.d ? Math.min(1, o.u / g.d) : 1;
  out[0] = g.x0 + (g.x1 - g.x0) * f; out[1] = g.y0 + (g.y1 - g.y0) * f; out[2] = Math.atan2(g.y1 - g.y0, g.x1 - g.x0);
  out[3] = o.v * (onZeb && !canGo(o.zebra) ? 1.45 : !onZeb && rain > 0.25 && o.age !== "elder" ? 1.35 : 1);
  return out;
}
/** Does vehicle a {x, y, h, v, len?, w?} keep people off zebra z: its body stands on the stripes, or it moves towards
 *  them too near to stop (a second to react, then 2.5 m/s²: illustrative)? One that can stop has to give way (traffic law). */
export function blocksZebra(z, a) {
  const L = (a.len || 4) / 2, W = (a.w || 1.8) / 2 + 0.3, v = a.v || 0, to = L + (v > 0.3 ? v + (v * v) / 5 : 0), far = to + z.w / 2 + W + 3;
  if (Math.abs(a.x - z.x) > far || Math.abs(a.y - z.y) > far) return false; // (nearly all of them: every one who waits asks about every vehicle)
  const c = Math.cos(a.h), s = Math.sin(a.h);
  for (let d = -L; ; d = Math.min(to, d + 0.8)) {
    const dx = a.x + c * d - z.x, dy = a.y + s * d - z.y;
    if (Math.abs(dx * z.ux + dy * z.uy) < crossHalf(z) + W && Math.abs(-dx * z.uy + dy * z.ux) < z.w / 2 + W) return true;
    if (d >= to) return false;
  }
}
/** On the carriageway: the crosser is on a crossing leg (between the kerbs). */
export const crossing = (o) => o.legs && o.k != null && !o.legs[o.k].wait && (o.k === 2 || o.k === 6);

/** The signals for pedestrians at the zebras of a scene, from the shared road graph g (core/graph.js): for a zebra
 *  within SIG_R m of a node with a light, walk while the light is red for the road being crossed (the graph edge at
 *  that node running most nearly along the zebra's street) → (z, tAbs s) → true (walk) | false (wait) | null (no
 *  signal there: the pedestrian judges the gap). */
export const SIG_R = 35;
export function pedSignals(g, lightAt) {
  const lit = g.nodes.map((n, i) => (n.light ? i : -1)).filter((i) => i >= 0), cache = new Map();
  const find = (z) => {
    if (cache.has(z)) return cache.get(z);
    let best = null, bd = SIG_R;
    for (const i of lit) { const n = g.nodes[i], d = Math.hypot(n.x - z.x, n.y - z.y); if (d < bd) { bd = d; best = i; } }
    let edge = null, ba = 0;
    if (best != null) for (const id of g.nodes[best].e) {
      const e = g.edges[id], p = e.pts, a = e.a === best ? 0 : p.length - 2, b = e.a === best ? 2 : p.length - 4;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], c = Math.abs(dx * z.ux + dy * z.uy) / (Math.hypot(dx, dy) || 1);
      if (c > ba) { ba = c; edge = id; }
    }
    const r = best != null && edge != null ? [best, edge] : null;
    cache.set(z, r);
    return r;
  };
  return (z, t) => { const r = find(z); return r ? lightAt(g, r[0], r[1], t) === "red" : null; };
}

/** Walkers [x0, y0, x1, y1 …] (P, scene metres) stepped round groups [{x, y, r}] (a group's circle + 0.45 m), each onto
 *  the circle's edge where ok(x, y) (on foot there); others left. The role-play's sidewalk walkers vs life3d's groups
 *  (here, not in core/life.js: world.js needs only this, and core/life loads with life3d.js, a lazy chunk). */
export function stepRound(P, groups, ok = () => true) {
  for (const g of groups) for (let i = 0; i + 1 < P.length; i += 2) {
    const dx = P[i] - g.x, dy = P[i + 1] - g.y, d = Math.hypot(dx, dy), r = g.r + 0.45;
    if (d >= r || d < 1e-6) continue;
    const nx = g.x + (dx / d) * r, ny = g.y + (dy / d) * r;
    if (ok(nx, ny)) { P[i] = nx; P[i + 1] = ny; }
  }
  return P;
}

const _npcOut = [0, 0, 0, 0], _npcQ = [0, 0, 0];
const _npcGrid = new Map(), _browsePts = [], _shelterPts = [], _chatPts = [];
const _cellKey = (i, j) => i * 65599 + j;
const _countNear = (pts, x, y, r2) => {
  let c = 0;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i][0] - x, dy = pts[i][1] - y;
    if (dx * dx + dy * dy <= r2) c++;
  }
  return c;
};

/**
 * Deterministic NPC state machine step over `crowd` (sidewalk walkers + zebra crossers + circling market/landmark walkers).
 * Writes positions to `WP` ([x0, y0, ...]), smoothed yaw to `WH`, speed (m/s) to `WV`, and updates `o.state` / `o.clip`.
 * States: { WALK, PAUSE_BROWSE, CHAT_PAIR, WAIT_CROSS, CROSSING, SHELTER_RAIN }.
 */
export function stepNpcCrowd(crowd, dt, ctx, WP, WH, WV) {
  const t = ctx.t ?? 0;
  const rain = ctx.rain ?? 0;
  const canGo = ctx.canGo || (() => true);
  const onFoot = ctx.onFoot || null;
  const shopAt = ctx.shopAt || null;
  const clear = ctx.clear || null;
  const yawRate = ctx.yawRate ?? 3.8;
  const n = crowd.length;

  _browsePts.length = 0;
  _shelterPts.length = 0;
  _chatPts.length = 0;
  _npcGrid.clear();

  // Pre-collect existing stationary state locations so anti-clump guards see all active spots immediately
  for (let i = 0; i < n; i++) {
    const o = crowd[i];
    if (!o || o.x > 9e4 || !o.p) continue;
    if (o.state === NPC_STATE.PAUSE_BROWSE) _browsePts.push([o.x, o.y]);
    else if (o.state === NPC_STATE.SHELTER_RAIN) _shelterPts.push([o.tx ?? o.x, o.ty ?? o.y]);
    else if (o.state === NPC_STATE.CHAT_PAIR && o.partner > i && crowd[o.partner]?.state === NPC_STATE.CHAT_PAIR) {
      const p = crowd[o.partner];
      _chatPts.push([(o.x + p.x) * 0.5, (o.y + p.y) * 0.5]);
    }
  }

  for (let i = 0; i < n; i++) {
    const o = crowd[i];
    if (!o || (o.x > 9e4 && !o.p && !o.legs)) {
      WP[2 * i] = 1e5; WP[2 * i + 1] = 1e5; WH[i] = 0; WV[i] = 0;
      continue;
    }
    // before a track that a train is announced on they stand till it has passed (ctx.hold(x, y): the track then)
    const hx = WP[2 * i], hy = WP[2 * i + 1], waits = ctx.hold && dt > 0 && hx < 9e4 && ctx.hold(hx + Math.cos(WH[i]) * 0.7, hy + Math.sin(WH[i]) * 0.7) && !ctx.hold(hx, hy);
    if (waits && (o.legs || o.p) && o.yaw != null) { WV[i] = 0; o.clip = "idle"; continue; }
    if (o.held && o.yaw != null && hx < 9e4) { WV[i] = 0; o.clip = "idle"; continue; } // (its person is busy: talking, fled, on the ground (live.js): it does not walk on without them, nor over a crossing for drivers to brake for nobody)
    if (o.legs) {
      stepWalker(o, dt, canGo, _npcOut, { rain });
      o.yaw = o.yaw == null ? _npcOut[2] : turnTo(o.yaw, _npcOut[2], yawRate * dt);
      WP[2 * i] = _npcOut[0]; WP[2 * i + 1] = _npcOut[1]; WH[i] = o.yaw; WV[i] = _npcOut[3];
      o.clip = o.state === NPC_STATE.WAIT_CROSS ? "idle" : null;
      continue;
    }
    if (!o.p) {
      walkAt(o, t, _npcOut);
      o.yaw = o.yaw == null ? _npcOut[2] : turnTo(o.yaw, _npcOut[2], yawRate * dt);
      WP[2 * i] = _npcOut[0]; WP[2 * i + 1] = _npcOut[1]; WH[i] = o.yaw; WV[i] = _npcOut[3];
      o.state = NPC_STATE.WALK; o.clip = null;
      continue;
    }

    // Initialize sidewalk walker cursor once
    if (o.s == null) {
      const L = o.p.len || 1;
      const d = (((o.off ?? 0) % (2 * L)) + 2 * L) % (2 * L);
      o.s = d < L ? d : 2 * L - d;
      o.dir = (d < L ? 1 : -1) * ((o.v ?? 1) >= 0 ? 1 : -1);
      o.baseV = o.baseV ?? Math.abs(o.v || 1.15);
      o.seed = ((o.seed ?? 0) ^ Math.imul(i + 1, 2654435761)) >>> 0;
      o.state = NPC_STATE.WALK;
      o.timer = 0;
      o.cooldown = (o.seed % 12);
      o.browseCooldown = 1 + (o.seed % 4);
      o.epoch = 0;
      o.partner = -1;
      along(o.p, o.s, _npcQ);
      o.x = _npcQ[0] + Math.sin(_npcQ[2]) * o.lane * o.side;
      o.y = _npcQ[1] - Math.cos(_npcQ[2]) * o.lane * o.side;
      o.yaw = _npcQ[2] + (o.dir < 0 ? Math.PI : 0);
    }

    o.cooldown = Math.max(0, (o.cooldown || 0) - dt);
    o.browseCooldown = Math.max(0, (o.browseCooldown || 0) - dt);

    along(o.p, o.s, _npcQ);
    const cx = _npcQ[0] + Math.sin(_npcQ[2]) * o.lane * o.side;
    const cy = _npcQ[1] - Math.cos(_npcQ[2]) * o.lane * o.side;
    const ch = _npcQ[2];
    let targetYaw = o.yaw, speed = 0;

    if (o.state === NPC_STATE.SHELTER_RAIN) {
      if (rain <= 0.25) {
        // Walk smoothly back to sidewalk path point (cx, cy) before resuming WALK
        const dx = cx - o.x, dy = cy - o.y, d = Math.hypot(dx, dy);
        const step = o.baseV * dt;
        if (d <= step) {
          if (!onFoot || onFoot(cx, cy)) { o.x = cx; o.y = cy; }
          o.state = NPC_STATE.WALK; o.sheltered = false; o.clip = null;
          targetYaw = ch + (o.dir < 0 ? Math.PI : 0);
        } else {
          const nx = o.x + (dx / d) * step, ny = o.y + (dy / d) * step;
          if (!onFoot || onFoot(nx, ny)) {
            o.x = nx; o.y = ny;
            targetYaw = Math.atan2(dy, dx);
            speed = o.baseV;
            o.clip = null;
          } else {
            o.state = NPC_STATE.WALK; o.sheltered = false; o.clip = null;
          }
        }
      } else if (!o.sheltered) {
        // Walk smoothly toward awning spot (o.tx, o.ty) without teleporting
        const dx = (o.tx ?? o.x) - o.x, dy = (o.ty ?? o.y) - o.y, d = Math.hypot(dx, dy);
        const spd = o.baseV * 1.25, step = spd * dt;
        if (d <= step) {
          if (!onFoot || onFoot(o.tx ?? o.x, o.ty ?? o.y)) { o.x = o.tx ?? o.x; o.y = o.ty ?? o.y; }
          o.sheltered = true;
          targetYaw = o.faceTarget ?? ch;
          o.clip = "idle";
        } else {
          const nx = o.x + (dx / d) * step, ny = o.y + (dy / d) * step;
          if (!onFoot || onFoot(nx, ny)) {
            o.x = nx; o.y = ny;
            targetYaw = Math.atan2(dy, dx);
            speed = spd;
            o.clip = null;
          } else {
            o.sheltered = true;
            targetYaw = o.faceTarget ?? ch;
            o.clip = "idle";
          }
        }
      } else {
        targetYaw = o.faceTarget ?? ch;
        o.clip = "idle";
      }
    } else if (o.state === NPC_STATE.PAUSE_BROWSE) {
      o.timer -= dt;
      if (o.timer <= 0) {
        o.state = NPC_STATE.WALK;
        o.browseCooldown = 25 + (o.seed % 15);
        o.clip = null;
        targetYaw = ch + (o.dir < 0 ? Math.PI : 0);
      } else {
        targetYaw = o.faceTarget ?? ch;
        o.clip = (o.seed % 3 === 0) ? "talk" : "idle";
      }
    } else if (o.state === NPC_STATE.CHAT_PAIR) {
      o.timer -= dt;
      const partner = o.partner >= 0 ? crowd[o.partner] : null;
      if (o.timer <= 0 || !partner || partner.state !== NPC_STATE.CHAT_PAIR || partner.partner !== i) {
        o.state = NPC_STATE.WALK;
        o.partner = -1;
        o.cooldown = 46 + (o.seed % 15); // > 45 s cooldown
        o.clip = null;
        targetYaw = ch + (o.dir < 0 ? Math.PI : 0);
      } else {
        const pdx = partner.x - o.x, pdy = partner.y - o.y, pd = Math.hypot(pdx, pdy);
        if (pd > 1.18) {
          const step = Math.min((pd - 1.12) * 0.5, 0.8 * dt);
          const nx = o.x + (pdx / pd) * step, ny = o.y + (pdy / pd) * step;
          if (!onFoot || onFoot(nx, ny)) { o.x = nx; o.y = ny; speed = step / (dt || 1); }
        } else if (pd > 0.05 && pd < 1.08) {
          const step = Math.min((1.12 - pd) * 0.5, 0.6 * dt);
          const nx = o.x - (pdx / pd) * step, ny = o.y - (pdy / pd) * step;
          if (!onFoot || onFoot(nx, ny)) { o.x = nx; o.y = ny; speed = step / (dt || 1); }
        }
        targetYaw = Math.atan2(pdy, pdx);
        o.clip = speed > 0.15 ? null : "talk";
      }
    }

    if (o.state === NPC_STATE.WALK) {
      // Check rain shelter transition (walk smoothly to awning spot, clear >= 0.75)
      if (rain > 0.35 && (o.seed % 100) < 40) {
        const sh = shopAt ? shopAt(cx, cy) : null;
        if (sh) {
          const sx = sh.ax ?? (sh.yaw != null ? sh.x + Math.sin(sh.yaw) * 1.25 : cx);
          const sy = sh.ay ?? (sh.yaw != null ? sh.y - Math.cos(sh.yaw) * 1.25 : cy);
          if ((!clear || clear(sx, sy) >= 0.75) && (!onFoot || onFoot(sx, sy)) && Math.hypot(sx - cx, sy - cy) <= 6.0 && _countNear(_shelterPts, sx, sy, 12.25) < 2) {
            o.state = NPC_STATE.SHELTER_RAIN;
            o.x = cx; o.y = cy;
            o.tx = sx; o.ty = sy;
            o.sheltered = Math.hypot(sx - cx, sy - cy) < 0.15;
            o.faceTarget = Math.atan2(sh.y - sy, sh.x - sx);
            o.clip = o.sheltered ? "idle" : null;
            targetYaw = o.sheltered ? o.faceTarget : Math.atan2(sy - cy, sx - cx);
            _shelterPts.push([sx, sy]);
          }
        }
      }
      // Check browse pause transition (midpoint/quarter pause fallback whenever no shopfront was found for this spot)
      if (o.state === NPC_STATE.WALK && o.browseCooldown <= 0 && (!onFoot || onFoot(cx, cy))) {
        const sh = shopAt ? shopAt(cx, cy) : null;
        const L = o.p.len || 1;
        const nearMid = !sh && (Math.abs(o.s - L * 0.5) < 3.0 || (L >= 30 && (Math.abs(o.s - L * 0.25) < 2.5 || Math.abs(o.s - L * 0.75) < 2.5)));
        if (sh || nearMid) {
          const spotHash = ((o.seed + Math.imul(o.epoch + 1, 131) + Math.imul(Math.floor(o.s / 6), 2654435761)) >>> 0) % 100;
          const roll = spotHash < 18;
          if (roll && _countNear(_browsePts, cx, cy, 12.25) < 2) {
            o.state = NPC_STATE.PAUSE_BROWSE;
            o.timer = 4 + ((o.seed + o.epoch * 17) % 51) / 10; // 4.0..9.0 s
            o.x = cx; o.y = cy;
            o.faceTarget = sh ? Math.atan2(sh.y - cy, sh.x - cx) : ch - o.side * (Math.PI / 2);
            o.clip = (o.seed % 3 === 0) ? "talk" : "idle";
            targetYaw = o.faceTarget;
            _browsePts.push([cx, cy]);
          } else {
            o.browseCooldown = 4;
          }
        }
      }
    }

    if (o.state === NPC_STATE.WALK) {
      const rainMul = rain > 0.25 && o.age !== "elder" ? 1.35 : 1;
      const spd = o.baseV * rainMul;
      const walkYaw = ch + (o.dir < 0 ? Math.PI : 0);
      const turnDiff = Math.abs(angDiff(o.yaw, walkYaw));
      const moveScale = turnDiff > 0.5 ? Math.max(0.15, Math.cos(Math.min(Math.PI / 2, turnDiff))) : 1;
      let ns = o.s + o.dir * spd * moveScale * dt;
      if (ns >= o.p.len) { ns = o.p.len; o.dir = -1; o.epoch++; }
      else if (ns <= 0) { ns = 0; o.dir = 1; o.epoch++; }
      along(o.p, ns, _npcQ);
      const nx = _npcQ[0] + Math.sin(_npcQ[2]) * o.lane * o.side;
      const ny = _npcQ[1] - Math.cos(_npcQ[2]) * o.lane * o.side;
      const same = Math.abs(nx - o.fx) < 0.08 && Math.abs(ny - o.fy) < 0.08; // (the footway goes on for a few cm: not asked again at every step)
      if (!onFoot || same || onFoot(nx, ny)) {
        if (!same) { o.fx = nx; o.fy = ny; }
        o.s = ns; o.x = nx; o.y = ny;
        targetYaw = _npcQ[2] + (o.dir < 0 ? Math.PI : 0);
        speed = spd * moveScale;
      } else {
        o.dir = -o.dir; o.epoch++;
        o.x = cx; o.y = cy;
        targetYaw = ch + (o.dir < 0 ? Math.PI : 0);
        speed = 0;
      }
      o.clip = null;
      if ((o.room ?? 2) >= 1.8 && o.cooldown <= 0) {
        const q = _cellKey(Math.floor(o.x / 2), Math.floor(o.y / 2));
        let bucket = _npcGrid.get(q);
        if (!bucket) _npcGrid.set(q, (bucket = []));
        bucket.push(i);
      }
    }

    o.yaw = turnTo(o.yaw, targetYaw, (o.turn || yawRate) * dt);
    WP[2 * i] = o.x; WP[2 * i + 1] = o.y; WH[i] = o.yaw; WV[i] = speed;
  }

  // Pair compatible passing WALK walkers on wide sidewalks (room >= 1.8 m, cooldown == 0, max 1 pair per 12 m)
  for (const bucket of _npcGrid.values()) {
    for (let bi = 0; bi < bucket.length; bi++) {
      const i = bucket[bi], a = crowd[i];
      if (a.state !== NPC_STATE.WALK || a.cooldown > 0) continue;
      const ci = Math.floor(a.x / 2), cj = Math.floor(a.y / 2);
      let paired = false;
      for (let gx = ci - 1; gx <= ci + 1 && !paired; gx++) {
        for (let gy = cj - 1; gy <= cj + 1 && !paired; gy++) {
          const nb = _npcGrid.get(_cellKey(gx, gy));
          if (!nb) continue;
          for (let ni = 0; ni < nb.length; ni++) {
            const j = nb[ni];
            if (j <= i) continue;
            const b = crowd[j];
            if (b.state !== NPC_STATE.WALK || b.cooldown > 0) continue;
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
            if (d < 0.85 || d > 1.25) continue;
            const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
            if (_countNear(_chatPts, mx, my, 144) > 0) continue; // max 1 pair per 12 m
            const h = (a.seed ^ b.seed ^ (a.epoch * 31)) >>> 0;
            if ((h % 100) >= 28) { a.cooldown = 3; continue; }
            const dur = 6 + (h % 61) / 10; // 6.0..12.0 s
            a.state = b.state = NPC_STATE.CHAT_PAIR;
            a.timer = b.timer = dur;
            a.partner = j; b.partner = i;
            a.clip = b.clip = "talk";
            a.yaw = Math.atan2(b.y - a.y, b.x - a.x);
            b.yaw = Math.atan2(a.y - b.y, a.x - b.x);
            WH[i] = a.yaw; WV[i] = 0;
            WH[j] = b.yaw; WV[j] = 0;
            _chatPts.push([mx, my]);
            paired = true;
            break;
          }
        }
      }
    }
  }
}

/** One-shot kit-pool synchronization for walkers (mirrors systems/flora.js req0 pattern: prevents infinite
 *  queueMicrotask(flushLevels) loops if a lazy pack like people2 fails 404/offline). */
export function syncWalkerPools(WK, wpool, req0, { getAsset, needLevel, pool, cap = 32, onPool = null }) {
  for (let i = 0; i < WK.length; i++) {
    const n = WK[i];
    if (wpool.has(n)) continue;
    let a = getAsset(n);
    if (!a && !req0.has(n)) {
      req0.add(n);
      if (needLevel(n, 0)) a = getAsset(n);
    }
    if (a) {
      const p = pool(a.geometry, a.material, cap);
      wpool.set(n, p);
      onPool?.(n, p);
    }
  }
}

export const hasWalkerLevels = (WK, wpool, req0, getAsset) =>
  WK.some((n) => !wpool.has(n) && (!!getAsset(n) || !req0.has(n)));
