// core/rules/solid.js: no entity passes through or stands inside another one (owner 2026-12-25). Fluids and the like (water,
// smoke, dust, rain, light) are excepted; soft things (leaves, grass, cloth) bend aside. One table of all kinds against all
// kinds, the shape a kind must have for it, and one measure for both views: how deep two bodies reach into each other.
// Every catalog archetype has a class here: a new kind without one fails solidShape (and tests/test_solid.py).

/** m two standing bodies may reach into each other: touching is allowed; sizes are rounded to 1 cm and a body is a box or a
 *  disc round a model with round corners, so 10 cm of the shapes is contact of the models. */
export const TOL_STILL = 0.1;
/** m for things on their way: a frame of 1/30 s at a walk is 5 cm, and a vehicle's corners and mirrors are round (the traffic sim's own margin). */
export const TOL_MOVING = 0.15;

/** The classes: shape (what stands for it), moves (by itself), gives (a push moves it), soft (it bends aside), free (nothing holds it). */
export const CLASSES = {
  player: { shape: "disc", moves: 1 }, hero: { shape: "disc", moves: 1 }, person: { shape: "disc", moves: 1 }, animal: { shape: "disc", moves: 1 },
  vehicle: { shape: "box", moves: 1 }, rail: { shape: "box", moves: 1 }, vessel: { shape: "box", moves: 1 }, parked: { shape: "box", gives: 1 },
  building: { shape: "ring" }, landmark: { shape: "ring" }, trunk: { shape: "disc" }, post: { shape: "disc" }, barrier: { shape: "box" }, // (barrier: the arm of a level crossing, closed)
  thing: { shape: "disc", gives: 1 }, debris: { shape: "disc", gives: 1 }, terrain: { shape: "ground" }, camera: { shape: "disc", moves: 1 },
  crown: { shape: "disc", soft: 1 }, plant: { shape: "area", soft: 1 }, cloth: { shape: "area", soft: 1 }, flier: { shape: "disc", moves: 1, high: 1 },
  fluid: { shape: "none", free: 1 },
};
const BY = [ // the longest prefix that fits decides
  ["person", "person"], ["animal.land", "animal"], ["animal.air", "flier"], ["animal.water", "fluid"], // (what swims is under the surface: vessels pass over it)
  ["vehicle", "vehicle"], ["vehicle.cable", "flier"], ["rail", "rail"], ["vessel", "vessel"], ["building", "building"], ["structure", "landmark"],
  ["structure.aquaculture", "fluid"], ["structure.landform", "terrain"], ["flora.tree", "trunk"], ["flora.forest", "trunk"], ["flora.crop", "plant"], ["flora.cover", "plant"], ["flora.water", "plant"],
  ["prop.stall", "thing"], ["prop.street", "thing"], ["prop.culture", "thing"], ["prop.craft", "thing"], ["prop.street_trade", "thing"], ["prop.sign", "post"], ["prop.standin", "post"], ["fx", "fluid"],
];
/** The class of a catalog id, or null: a kind nobody gave a shape. */
export function classOf(id) { let best = null, n = 0; for (const [p, c] of BY) if (p.length > n && (id === p || id.startsWith(p + "."))) { best = c; n = p.length; } return best; }

/** What a does to b and b to a: "free" (no matter), "bends" (the soft one), "pushes" (one of them gives way with its weight), "blocks". */
export function between(a, b) {
  const A = CLASSES[a], B = CLASSES[b]; if (!A || !B) return null;
  if (A.free || B.free) return "free"; if (a === "camera" || b === "camera") return a === "camera" && b === "camera" ? "free" : "blocks";
  if (A.soft || B.soft) return "bends"; if ((A.gives && (B.moves || B.gives)) || (B.gives && A.moves)) return "pushes";
  if ((a === "vehicle" || a === "rail" || a === "hero") && (b === "person" || b === "animal" || b === "player") || (b === "vehicle" || b === "rail" || b === "hero") && (a === "person" || a === "animal" || a === "player")) return "pushes"; // (thrown, softly: never through)
  return "blocks";
}

const corners = (b) => { const c = Math.cos(b.h || 0), s = Math.sin(b.h || 0); return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [b.x + (c * u * b.L - s * v * b.W) / 2, b.y + (s * u * b.L + c * v * b.W) / 2]); };
/** How deep (m) bodies a and b {x, y, r} or {x, y, h, L, W}, z0, z1 (from, to: m) reach into each other; 0: apart.
 *  Heights are over the street each stands on. A train, a boat, the traffic, people and animals have their own level: alt, its underside over the sea, read against lvl, the street's level at the other
 *  (its z0 is over the street at its own middle: 18 m long, with that beside a road bridge and its end under it, it went through who drove over it). */
export function depth(a, b) {
  const d = flat(a, b); if (!(d > 0)) return 0; // (seen from above first: a level, alt or lvl, is worked out when it is asked for, and that costs)
  const up = (p, q) => (p.alt != null && q.lvl != null ? p.alt - q.lvl - (p.z0 ?? 0) : 0), ua = up(a, b), ub = ua ? 0 : up(b, a);
  if ((a.z0 ?? 0) + ua >= (b.z1 ?? 1e9) + ub || (b.z0 ?? 0) + ub >= (a.z1 ?? 1e9) + ua) return 0;
  return d;
}
/** How much of `to` (m sideways, + to its left) the box b {x, y, h, L, W} may be moved without coming into, or deeper into, one of `others`: to, or a part of it, or 0. */
export function slideRoom(b, to, others) {
  const near = others.map((q) => [q, depth(b, q)]);
  for (const k of [1, 0.75, 0.5, 0.25]) { const at = { ...b, x: b.x - Math.sin(b.h) * to * k, y: b.y + Math.cos(b.h) * to * k }; if (near.every(([q, d]) => depth(at, q) <= d)) return to * k; }
  return 0;
}
/** The same seen from above alone. */
function flat(a, b) {
  if (a.r != null && b.r != null) return Math.max(0, a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y));
  if (b.r != null) return flat(b, a);
  if (a.r != null) {
    const c = Math.cos(b.h || 0), s = Math.sin(b.h || 0), dx = a.x - b.x, dy = a.y - b.y, f = Math.abs(dx * c + dy * s) - b.L / 2, l = Math.abs(-dx * s + dy * c) - b.W / 2;
    return Math.max(0, a.r - (f > 0 || l > 0 ? Math.hypot(Math.max(0, f), Math.max(0, l)) : Math.max(f, l)));
  }
  const A = corners(a), B = corners(b); let d = Infinity;
  for (const h of [a.h || 0, (a.h || 0) + Math.PI / 2, b.h || 0, (b.h || 0) + Math.PI / 2]) { const c = Math.cos(h), s = Math.sin(h), p = (P) => P.map(([x, y]) => x * c + y * s), pa = p(A), pb = p(B); d = Math.min(d, Math.max(...pa) - Math.min(...pb), Math.max(...pb) - Math.min(...pa)); if (d <= 0) return 0; }
  return d;
}
/** Bodies {cls, id, x, y, r | (h, L, W), z0, z1, on (who carries it: a rider and his motorbike are one)} deeper in one another than tol
 *  where the table lets nothing through → {n, by: {"vehicle+person": n}, worst}. A class nobody knows counts too. */
export function noPassThrough(bodies, tol = TOL_STILL, cell = 8) {
  const g = new Map(), by = {}, worst = [], seen = new Set(); let n = 0; const hit = (k, d, a, b) => { n++; by[k] = (by[k] || 0) + 1; worst.push({ what: k, a: a.id, b: b?.id, depth: +d.toFixed(2), x: Math.round(a.x), y: Math.round(a.y) }); };
  bodies.forEach((b, i) => { if (!CLASSES[b.cls]) return hit(`no shape: ${b.id}`, 0, b); const R = b.r ?? Math.hypot(b.L, b.W) / 2; for (let u = Math.floor((b.x - R) / cell); u <= Math.floor((b.x + R) / cell); u++) for (let v = Math.floor((b.y - R) / cell); v <= Math.floor((b.y + R) / cell); v++) { const k = `${u},${v}`; (g.get(k) || g.set(k, []).get(k)).push(i); } });
  for (const L of g.values()) for (let p = 0; p < L.length; p++) for (let q = p + 1; q < L.length; q++) {
    const i = L[p], j = L[q], a = bodies[i], b = bodies[j], k = i * 1e6 + j; if (seen.has(k)) continue; seen.add(k);
    if (a.id != null && (a.on === b.id || b.on === a.id || a.id === b.id || a.on != null && a.on === b.on)) continue; const w = between(a.cls, b.cls); if (w === "free" || w === "bends") continue;
    const d = depth(a, b); if (d > tol) hit([a.cls, b.cls].sort().join("+"), d, a, b);
  }
  return { n, by, all: worst, worst: [...worst].sort((a, b) => b.depth - a.depth).slice(0, 8) };
}

/** Every drawn entity has a class, so a shape and its place in the table. */
export function solidShape(e) { return classOf(e.id) ? null : { rule: "solidShape", id: e.id, depth: 0 }; }
export const RULES = [[75, solidShape]];

/** The trunks of a tree's or a stand's model: its wood cut at height h (m), each closed outline of the cut as a disc [x, z, r]. Cut, not
 *  looked for among the mesh's points: a long face from the ground to the crown has none in between. pos, index: a mesh's; wood(i): vertex i is no leaf. */
export function trunksOf(pos, index, wood = () => true, h = 0.7) {
  const up = new Map(), find = (k) => { while (up.get(k) !== k) k = up.get(k); return k; }, n = index ? index.count : pos.count, box = new Map();
  const key = (p) => { const k = `${Math.round(p[0] * 200)},${Math.round(p[1] * 200)}`; if (!up.has(k)) { up.set(k, k); box.set(k, [p[0], p[0], p[1], p[1]]); } return k; };
  for (let i = 0; i + 2 < n; i += 3) {
    const v = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k)), y = v.map((k) => pos.getY(k)), cut = []; if (Math.min(...y) >= h || Math.max(...y) < h || !v.every(wood)) continue;
    for (let k = 0; k < 3; k++) { const l = (k + 1) % 3; if ((y[k] < h) === (y[l] < h)) continue; const t = (h - y[k]) / (y[l] - y[k]); cut.push([pos.getX(v[k]) + t * (pos.getX(v[l]) - pos.getX(v[k])), pos.getZ(v[k]) + t * (pos.getZ(v[l]) - pos.getZ(v[k]))]); }
    if (cut.length === 2) { const a = find(key(cut[0])), b = find(key(cut[1])); up.set(a, b); }
  }
  const all = new Map(); for (const [k, b] of box) { const r = find(k), q = all.get(r); if (!q) all.set(r, [...b]); else { q[0] = Math.min(q[0], b[0]); q[1] = Math.max(q[1], b[1]); q[2] = Math.min(q[2], b[2]); q[3] = Math.max(q[3], b[3]); } }
  return [...all.values()].map(([a, b, c, d]) => [(a + b) / 2, (c + d) / 2, Math.max(b - a, d - c) / 2]).sort((p, q) => q[2] - p[2]);
}
