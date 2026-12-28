// Where the places a player goes back to stand (social/hubs3d.js draws them): in a row of houses on a street, facing it, in the place of plain houses. Pure JS, node-tested
// (hub_sites.test.mjs asks every town). Chosen while the scene is built (world.js), from the town alone: the same spots every time, and the houses, trees and posts leave them their ground.
import { polyGrid, SIDEWALK } from "../../../core/space.js";
import { isFront } from "../measured/frame.js";
import { FLUSH, lessRect, whole } from "../world/streets.js";

// The kit model of each place and the ground it takes: plot [x0, z0, x1, z1] m (the origin is the front door, where the
// player comes back; the street is toward +z), bay [x, z] the ambulance's parking spot, seat [x, z, turn] the eater's stool;
// floors [x0, z0, x1, z1, y]: what one walks on there, y m over its plinth (tools/blender/vnkit_d_service.py _sv_floor); kind: the real ones of the map (data/game/services.json); by: m from the square's middle without one; sep: m from the others.
export const PLACES = {
  hospital: { asset: "svc_clinic", kind: "clinic", plot: [-7.3, -6.9, 7.3, 8.2], bay: [4.5, 4.75], floors: [[-6.05, -6.6, 6.05, 1.4, 0.05], [-7.2, 1.4, 7.2, 8.2, 0.02]], by: [78, 68], sep: 25 },
  station: { asset: "svc_police", kind: "police", plot: [-5.3, -7.0, 5.3, 4.8], floors: [[-4.45, -6.55, 4.45, -0.05, 0.05], [-5.2, 0, 5.2, 4.8, 0.02]], by: [-78, -68], sep: 40 },
  phoShop: { asset: "svc_pho", kind: "pho", plot: [-3.2, -7.3, 3.2, 2.5], floors: [[-2.85, -6.9, 2.85, 0, 0.05], [-3.15, 0, 3.15, 2.5, 0.02]], seat: [-1.19, -1.35, -Math.PI / 2], by: [28, -24], sep: 22 },
  repairShop: { asset: "svc_repair", kind: "repair", plot: [-3.0, -6.1, 3.0, 2.3], floors: [[-2.66, -6, 2.66, 0, 0.05], [-2.95, 0, 2.95, 2.2, 0.02]], by: [-36, 32], sep: 22 },
  tailorShop: { asset: "svc_tailor", kind: "tailor", plot: [-2.9, -6.0, 2.9, 1.8], floors: [[-2.5, -5.9, 2.5, 0.12, 0.05], [-2.7, 0.12, 2.7, 1.7, 0.02]], by: [42, 24], sep: 22 },
  cycloStand: { asset: "svc_cyclo", plot: [-2.8, -1.3, 2.8, 1.9], floors: [[-0.95, -1.2, 2.05, 0.1, 0.05]], by: [-20, -38], sep: 18 },
};
/** A model's point (lx, lz) → scene metres. */
export const toScene = (h, lx, lz) => ({ x: h.x + lx * Math.cos(h.yaw) + lz * Math.sin(h.yaw), y: h.y + lx * Math.sin(h.yaw) - lz * Math.cos(h.yaw) });

const STEP = 4, SETBACK = 6; // m: between two doors tried along a street; the farthest a row of houses stands behind its pavement
const OLD = 12, KNOWN = 40, BESIDE = 30; // m kept from what never breaks (heritage, state buildings: C.kept), from the middle of a landmark or a market, and from the walls of its building
const PLAIN_M2 = 400, PLAIN_H = 250; // a house larger than this (m²: a hall, a market, a school) or taller (dm) is somebody's: not cut into

const area = (r) => { let a = 0; for (let i = 2, j = r.length - 2; i + 1 < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };

/** The sites in scene C (the fitted ground plan, world/streets.js fitScene) and the houses left round them. sp: its core/space.js createSpace; ground(x, y); lift(x, y): m a bridge stands there.
 *  → {hubs: {id: {x, y, yaw, near?, row}}, buildings, buildings_ms}; row: 2 in the place of houses with others on both sides, 1 in their place or beside one, 0 none (no such place in the scene). */
export function hubSites(C, sp, { ground = () => 0, lift = () => 0 } = {}) {
  const half = C.half_m - 12, B = sp.buildings, nb = (C.buildings || []).length, plain = new Map();
  const kept = polyGrid((C.kept?.rings || []).concat((C.lmRows || []).filter((r) => r.ring).map((r) => r.ring.flat())), 0), known = [...(C.landmarks || []), ...(C.markets || []), ...(C.lmRows || []), ...(C.statues || [])];
  const own = polyGrid(known.flatMap((l) => { const k = B.inside(l.x, l.y); return k < 0 ? [] : [B.rings[k].slice(2)]; }), 0); // (Bến Thành market is 150 m long: the repair shop stood 40 m from its middle, at its corner)
  const isPlain = (k) => { let q = plain.get(k); if (q === undefined) { const r = B.rings[k]; plain.set(k, q = !isFront(r) && !r.posts && !r.gone && r[0] < PLAIN_H && area(r) < PLAIN_M2); } return q; };
  const houseAt = (x, y) => { const k = B.inside(x, y); return k < 0 ? 0 : isPlain(k) ? 1 : 2; }; // (0 none, 1 plain, 2 another)
  // every door along every street a car can use
  const doors = [];
  for (const row of C.lines || C.roads || []) if (row[0] <= 4 && !((C.edges?.get(row)?.flags || 0) & 24)) for (let i = 1; i + 3 < row.length; i += 2) {
    const dx = row[i + 2] - row[i], dy = row[i + 3] - row[i + 1], L = Math.hypot(dx, dy);
    for (let u = 2; u < L; u += STEP) { const x = row[i] + (dx / L) * u, y = row[i + 1] + (dy / L) * u; if (Math.abs(x) < half && Math.abs(y) < half) for (const s of [1, -1]) doors.push([x, y, (-dy / L) * s, (dx / L) * s]); }
  }
  /** The place P at a door: {x, y, yaw, row} or null where it cannot stand. */
  function stand([px, py, nx, ny], P) {
    const n = sp.road.nearest(px, py, 3); if (!n || n.d > 1) return null;
    const [x0, z0, x1, z1] = P.plot, walk = Math.max(1.2, Math.min(SIDEWALK(n.row[0]) / 2, n.row.walk ?? 9, n.row.room ?? 9)), yaw = Math.atan2(-nx, ny), kerb = n.hw;
    // the row's front: where the houses begin, straight in from the street
    const first = [-0.7, 0, 0.7].map((f) => { for (let s = 0.5; s < walk + SETBACK + z1; s += 0.5) { const X = px + nx * (kerb + s) + Math.cos(yaw) * f * x1, Y = py + ny * (kerb + s) + Math.sin(yaw) * f * x1; if (houseAt(X, Y)) return s; } return Infinity; }).sort((a, b) => a - b)[1];
    const off = kerb + Math.max(walk + 0.1 + z1, first <= walk + SETBACK ? first : 0), h = { x: px + nx * off, y: py + ny * off, yaw }, pts = [];
    if (Math.max(Math.abs(h.x), Math.abs(h.y)) > half || known.some((l) => Math.hypot(l.x - h.x, l.y - h.y) < KNOWN) || kept.touch(h.x, h.y, OLD + x1) || own.touch(h.x, h.y, BESIDE + x1)) return null;
    let on = 0, all = 0; const a = Math.ceil((x1 - x0) / 1.4), b = Math.ceil((z1 - z0) / 1.4), g0 = ground(px, py); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) {
      const lz = z0 + ((z1 - z0) * j) / b, { x, y } = toScene(h, x0 + ((x1 - x0) * i) / a, lz), q = houseAt(x, y);
      if (q === 2 || sp.wet(x, y) || C.measured?.inside(x, y) || sp.rail(x, y) < 3 || sp.walkway.clear(x, y) < 1 || lift(x, y) > 0.05) return null;
      const r = sp.road.nearest(x, y, 8); if (r && r.d - r.hw < Math.min(1.1, walk - 0.05)) return null; // (nor on another street's pavement)
      if (inPark(x, y)) return null;
      const g = ground(x, y); lo = Math.min(lo, g); hi = Math.max(hi, g);
      if (lz <= 0) { all++; if (q) on++; }
    }
    for (const lx of [-1.2, 0, 1.2, ...(P.bay ? [P.bay[0] - 1, P.bay[0] + 1] : [])]) for (let lz = z1 + 0.2; lz < off - kerb; lz += 0.6) { const q = toScene(h, lx, lz); if (houseAt(q.x, q.y) || sp.wet(q.x, q.y) || inPark(q.x, q.y)) return null; } // (the way from the street to its door, and out of the bay)
    if (hi - lo > 0.9 || Math.abs((hi + lo) / 2 - g0) > 0.9) return null;
    const side = (lx) => [0.5, 1.5, 2.5].some((d) => [-0.5, -2, -4].some((lz) => { const p = toScene(h, lx + Math.sign(lx) * d, lz); return houseAt(p.x, p.y) > 0; }));
    const sides = side(x0) + side(x1); if (on < 0.6 * all) return sides ? { ...h, row: 1 } : null;
    return { ...h, row: sides === 2 ? 2 : 1 };
  }
  const parks = polyGrid(C.parks || [], 0), inPark = (x, y) => parks.touch(x, y, 0.5);
  const hubs = {}, taken = [];
  /** The door nearest (sx, sy) within reach: with houses on both sides first, then what there is. */
  const pick = (P, sx, sy, reach) => {
    let less = null; const D = []; for (const q of doors) { const d = Math.hypot(q[0] - sx, q[1] - sy); if (d < reach) D.push([d, q]); } D.sort((p, q) => p[0] - q[0]);
    for (const [, q] of D) {
      const h = stand(q, P); if (!h || (h.row < 2 && less) || taken.some((t) => Math.hypot(t.x - h.x, t.y - h.y) < P.sep)) continue;
      if (h.row === 2) return h; less = h;
    }
    return less;
  };
  for (const [id, P] of Object.entries(PLACES)) {
    let h = null; for (const [x, y, near] of C.services?.[P.kind] || []) if ((h = pick(P, x, y, 90))) { h.near = near; break; }
    h ||= pick(P, ...P.by, 500) || pick(P, ...P.by, Infinity); if (h) taken.push(hubs[id] = h);
  }
  // the houses give them their ground
  const cuts = Object.entries(hubs).map(([id, h]) => { const [x0, z0, x1, z1] = PLACES[id].plot, c = toScene(h, (x0 + x1) / 2, (z0 + z1) / 2); return [c.x, c.y, Math.cos(h.yaw), Math.sin(h.yaw), (x1 - x0) / 2, (z1 - z0) / 2, FLUSH]; });
  const hit = new Set(); for (const [x, y, , , L, W] of cuts) { const R = Math.hypot(L, W); B.each(x - R, y - R, x + R, y + R, (k) => hit.add(k)); }
  const less = (rows, from) => rows.flatMap((r, i) => { if (!hit.has(from + i)) return [r]; let q = [r]; for (const c of cuts) q = q.flatMap((p) => lessRect(p, c)); return q.length === 1 && q[0] === r ? q : q.filter(whole).map((p) => Object.assign(p, { src: r.src ?? r })); });
  return { hubs, buildings: less(C.buildings || [], 0), buildings_ms: less(C.buildings_ms || [], nb) };
}
/** Every place stands on a level plinth: h.z its top, as high as the highest ground drawn under it (surface(x, y)), h.foot the lowest. → (x, y) → the height of a place's floor or plinth there, null off them:
 *  world.js surface() asks it, so whoever stands, sits or is parked there does so on the floor that is seen. */
export function plinths(hubs, surface) {
  const L = Object.entries(hubs).map(([id, h]) => {
    const { plot, floors } = PLACES[id], [x0, z0, x1, z1] = plot, n = Math.ceil((x1 - x0) / 0.5), m = Math.ceil((z1 - z0) / 0.5); h.z = -Infinity; h.foot = Infinity;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const p = toScene(h, x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * j) / m), g = surface(p.x, p.y); h.z = Math.max(h.z, g); h.foot = Math.min(h.foot, g); }
    return { h, plot, floors, c: Math.cos(h.yaw), s: Math.sin(h.yaw), R: Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) };
  });
  return (x, y) => {
    for (const { h, plot: [x0, z0, x1, z1], floors, c, s, R } of L) {
      const dx = x - h.x, dy = y - h.y; if (Math.abs(dx) > R || Math.abs(dy) > R) continue; const lx = dx * c + dy * s, lz = dx * s - dy * c;
      if (lx < x0 || lx > x1 || lz < z0 || lz > z1) continue; let f = 0; for (const [a, b, e, d, v] of floors) if (lx >= a && lx <= e && lz >= b && lz <= d) f = Math.max(f, v); return h.z + f;
    }
    return null;
  };
}
/** The ground a place needs while the trees, posts and lamps are set: discs [x, y, r] over its plot, the way to its door and out of its bay. */
export function hubGround(hubs) {
  const out = [];
  for (const [id, h] of Object.entries(hubs)) {
    const { plot: [x0, z0, x1, z1], bay } = PLACES[id], put = (a, b, c, d) => { const n = Math.ceil((c - a) / 1.5), m = Math.ceil((d - b) / 1.5); for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const p = toScene(h, a + ((c - a) * i) / n, b + ((d - b) * j) / m); out.push([p.x, p.y, 1.1]); } };
    put(x0, z0, x1, z1); put(-1.4, z1, 1.4, z1 + 4.5); if (bay) put(bay[0] - 0.8, z1, bay[0] + 0.8, z1 + 4.5);
  }
  return out;
}
