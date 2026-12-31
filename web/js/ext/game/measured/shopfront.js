// What closes a shop of a measured street, under a blow: a pane goes to pieces, a roller shutter is dented and stays so, by what
// they are made of (data/game/physics.json materials, core/rules/material.js). Drawn here alone while broken, taken out of
// the street's merged meshes for that time (mesh.js takeOut); time runs back for all of it at once when it has been quiet.
// Through an empty frame goes what fits: ways[] are breach.js holes (physics/street.js asks both alike), a frame and the room behind it.
// ponytail: nobody goes through a torn shutter, nor into a shop that stands open without a pane; the same ways, when shops open for business.
import { DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { fail } from "../../../core/rules/material.js";
import { Face, GRID, S } from "./fronts.js";
import { Mesh3, mul, runsOf, takeOut } from "./mesh.js";
import { cover } from "../physics/shapes.js";

const FIST = 0.16, PANE = 0.01, SHEET = 0.0008; // m: half of what a hand meets; a shop's toughened pane, a shutter's slats (estimated)
const DEEP = 0.35, FALL = 1.2, CHIPS = 1100; // m the deepest dent (its depth goes by the root of the energy, as a sheet that is stretched); s until the last piece lies; pieces a pane
const TEARS = 0.25, STEEL = [0.42, 0.43, 0.43], O3 = [0, 0, 0]; // (from this share of flat on slats part and leave their guide: estimated); bare steel
const SOON = 2; // (admit.js: what was struck before all else that is new, else it waits behind a street that was drawn anew for the hour)
const hash = (k, i, s) => { const v = Math.sin(k * 12.9898 + i * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); };
/** The slats of a shutter before the opening g of face f at depth z; for one that was struck: cols, dent(u, y) → m inwards, go(u, y the slat's middle) → [m along, up, out] the slat went, bare(u, y) 0..1: the paint is off. */
export function slats(f, m, g, z, c, cols = 1, dent = () => 0, go = null, bare = null) {
  const lo = mul(c, 0.62), w = (g.u1 - g.u0) / cols, sky = (u, y) => 1 + Math.max(-0.6, Math.min(0.8, (dent(u, y + 0.04) - dent(u, y - 0.04)) * 14)); // (sky: a dent is dark where it looks down and catches the light where it looks up)
  const tone = (k, u, y) => { const b = bare ? bare(u, y) : 0; return mul(b ? k.map((v, i) => v * (1 - b) + STEEL[i] * b) : k, sky(u, y)); };
  for (let y = g.y0; y < g.y1 - 0.01; y += 0.09) for (let i = 0; i < cols; i++) {
    const y2 = Math.min(g.y1, y + 0.09), a = g.u0 + i * w, b = a + w, mid = (y + y2) / 2, [A, B] = go ? [go(a, mid), go(b, mid)] : [O3, O3], at = (u, v, d, G) => f.p(u + G[0], v + G[1], d - dent(u, v) + G[2]);
    m.quad(at(a, y, z, A), at(b, y, z, B), at(b, y2, z + 0.025, B), at(a, y2, z + 0.025, A), [tone(lo, a, y), tone(lo, b, y), tone(c, b, y2), tone(c, a, y2)], S.metal);
  }
}
/** Where piece k of a pane is, t s after the blow along (a, d) of its face: down from its place on to what is under it. → [u, y, d] */
export function chipAt(P, k, t, floor) {
  const u = P.u0 + (P.u1 - P.u0) * hash(k, 1, P.seed), y0 = P.y0 + (P.y1 - P.y0) * hash(k, 2, P.seed), s = 0.25 + 0.75 * hash(k, 3, P.seed), back = hash(k, 4, P.seed) < 0.25 ? -0.5 : 1, t1 = Math.max(0, t - 0.0008 * k ** 0.5 - 0.06 * Math.hypot(u - P.u, y0 - P.y) / 2);
  const go = (q) => [u + P.way[0] * s * q, P.d + P.way[1] * s * back * q], fall = (low) => Math.sqrt((2 * Math.max(0, y0 - low)) / 9.81), low = floor(...go(fall(floor(u, -1)))) + 0.006 /* (over the sill by the time it is that far down?) */, land = fall(low), q = Math.min(t1, land), [U, D] = go(q); return [U, Math.max(low, y0 - 4.905 * q * q), D, q < land];
}

/** @param add(st, Mesh3, name) → its mesh in the scene (street-dented: stone, -grime: decals); glass: the pieces' material; scene: where they go without a root. */
export function createShopfronts({ add, glass, scene }) {
  const of = new Map(), broken = new Set(), M4 = new Matrix4(), Q = new Quaternion(), P3 = new Vector3(), ONE = new Vector3(1, 1, 1), AX = new Vector3(); let quiet = 0;
  const chip = new Mesh3(), CH = [[-0.013, -0.009], [0.012, -0.012], [0.004, 0.014]].map(([u, v]) => [u, 0, v]); for (const [a, b, c, k] of [[0, 1, 2, 1], [0, 2, 1, 0.8]]) chip.quad(CH[a], CH[b], CH[c], CH[c], mul([0.5, 0.72, 0.66], k)); const chipG = chip.build(); // (a splinter seen from both sides)
  let first = null; const shards = (n) => { const m = new InstancedMesh(chipG, first?.material || glass /* (what the look's level has put on it: look/shade.js) */, n); m.instanceMatrix.setUsage(DynamicDrawUsage); m.name = "street-shards"; m.userData.soon = SOON; m.frustumCulled = false; m.receiveShadow = true; return m; };
  first = shards(1); first.setMatrixAt(0, M4.makeScale(0, 0, 0)); scene?.add(first); // (of no size, there from the start: else the first pane's pieces wait for their program longer than they fall, admit.js)
  const ways = []; let turn = 0;
  /** A front one can go through since a pane of it is gone, as a hole of breach.js: a, t, n its wall's frame, c, hw, z, hh the opening, R the room; turn: another number whenever its panes change. */
  function opened(st, q) { if (!q.room) return; if (!q.way) { const { f, h } = q; ways.push(q.way = { q, st, a: f.O, t: f.e, n: f.n, g: f.O[2], c: (h.u0 + h.u1) / 2, hw: (h.u1 - h.u0) / 2, z: (h.y0 + h.y1) / 2, hh: (h.y1 - h.y0) / 2, wall: { t: h.r }, foot: true, yaw: Math.atan2(f.n[0], -f.n[1]), R: { t0: h.u0, t1: h.u1, z0: 0, z1: h.y1, depth: -q.room.back }, gone: [] }); }
    q.way.gone = q.panes.filter((P) => [...broken].some((B) => B.st === st && B.id === P.id)); q.way.turn = ++turn; if (!q.way.gone.length) { ways.splice(ways.indexOf(q.way), 1); q.way = null; } }
  /** Does something stand in the room within r m of (u, d), higher than y from the shop's ground? */
  const stands = ({ q: { room, h } }, u, d, r, y) => { const v = -h.r - 0.02 - d, hi = Math.round(y * 10); for (let j = Math.max(0, Math.floor((v - r) / GRID)); j <= (v + r) / GRID && j * room.n < room.top.length; j++) for (let i = Math.max(0, Math.floor((u - h.u0 - r) / GRID)); i <= (u - h.u0 + r) / GRID && i < room.n; i++) if (room.top[j * room.n + i] > hi && Math.hypot(Math.max(0, i * GRID - (u - h.u0), u - h.u0 - (i + 1) * GRID), Math.max(0, j * GRID - v, v - (j + 1) * GRID)) < r) return true; return false; };
  const BAR = [2.25, 2.3], STEP = 0.35; // m: the bar across a front's panes (fronts.js glassFront); what one steps over
  const away = (B) => { for (const x of [B.mesh || []].flat()) { x.removeFromParent(); x.dispose?.(); if (x.geometry !== chipG) x.geometry.dispose(); } };
  const back = (B) => { broken.delete(B); for (const f of B.undo) f(); away(B); if (B.P) opened(B.st, B.q); };
  const out = (st, id) => (of.get(st)?.meshes || []).filter((m) => m?.parent).flatMap((m) => runsOf(m.geometry, id).map(([a, b]) => takeOut(m, a, b)));
  function fall(B) {
    const { P, f, mesh } = B, T = B.st.T || [0, 0, 0];
    for (let k = 0; k < mesh.count; k++) { const [u, y, d, flies] = chipAt(P, k, B.t, B.floor), p = f.p(u, y, d), r = Math.min(B.t, 1) * 9 * hash(k, 5, P.seed); if (flies || B.t <= 0) Q.setFromAxisAngle(AX.set(hash(k, 6, P.seed) - 0.5, 0.3, hash(k, 7, P.seed) - 0.5).normalize(), r); else Q.setFromAxisAngle(AX.set(1, 0, 0), Math.PI / 2); mesh.setMatrixAt(k, M4.compose(P3.set(p[0] - T[0], p[2] - T[1], -p[1] - T[2]), Q, ONE)); }
    mesh.instanceMatrix.needsUpdate = true;
  }
  function pane(st, q, P, hit, way, floor) {
    const f = q.f, n = Math.min(CHIPS, Math.round((P.u1 - P.u0) * (P.y1 - P.y0) * 320)), mesh = shards(n); if (st.T) mesh.position.fromArray(st.T); (st.root || scene).add(mesh);
    const B = { st, id: P.id, q, f, t: 0, undo: out(st, P.id), mesh, floor, P: { ...P, d: -q.h.r, u: hit[0], y: hit[1], way, seed: P.u0 + P.y0 } }; broken.add(B); fall(B); opened(st, q);
  }
  const bulge = (B, k = 1) => (u, y) => { const g = B.q.h, e = Math.min(1, (u - g.u0) / 0.3, (g.u1 - u) / 0.3, (g.y1 - y) / 0.3), s = B.dents.reduce((a, [v, w, depth]) => a + depth * Math.exp(-((u - v) ** 2 + (y - w) ** 2) / (2 * (0.1 + 0.8 * depth) ** 2)), 0); return k * Math.min(DEEP, s) * Math.max(0, e); };
  /** How a slat of a struck shutter goes: from TEARS on those over the blow part from those under it, and near it their ends spring out of the nearer guide. */
  const parted = (B, k) => { const g = B.q.h, L = B.dents.filter((q) => q[3] > 0); return !L.length ? null : (u, y) => { const o = [0, 0, 0]; for (const [v, w, , t] of L) {
    const dy = y - w, T = k * t; o[1] += Math.sign(dy) * 0.17 * T * Math.exp(-((dy / 0.45) ** 2) - ((u - v) / 0.42) ** 2);
    const s = v - g.u0 < g.u1 - v ? -1 : 1, end = s < 0 ? g.u0 : g.u1, e = Math.max(0, (u - v) / (end - v)), q = hash(Math.round(y / 0.09), 3, v), n = Math.abs(dy) < 0.5 && q > 0.25 ? T * q * e * e * (1 - (dy / 0.5) ** 2) : 0; o[0] -= s * 0.3 * n; o[1] -= 0.16 * n; o[2] += 0.17 * n; }
    o[1] = Math.max(g.y0 + 0.045 - y, Math.min(g.y1 - 0.045 - y, o[1])); return o; }; }; // (neither through the step nor through the housing)
  function sheet(B, k) {
    const { f, h, paint } = B.q, d = bulge(B, k), go = parted(B, k), off = go && ((u, y) => 0.85 * Math.min(1, k * B.dents.reduce((a, [v, w, , t]) => a + (t > 0 ? t * Math.exp(-(((u - v) / 0.3) ** 2) - ((y - w) / 0.13) ** 2) : 0), 0))), n = Math.ceil((h.u1 - h.u0) / 0.08), z = 0.03 - h.r, m = new Mesh3(), dark = mul(paint, 0.4); slats(f, m, h, z, paint, n, d, go, off);
    for (let i = 0, w = (h.u1 - h.u0) / n; i < n; i++) for (let y = h.y0, y2; y < h.y1 - 0.01; y = y2) { y2 = Math.min(h.y1, y + 0.09); const at = (u, v) => { const G = go ? go(u, (y + y2) / 2) : O3; return f.p(u + G[0], v + G[1], z - 0.03 - d(u, v) + G[2]); }, a = h.u0 + i * w; m.quad(at(a, y), at(a + w, y), at(a + w, y2), at(a, y2), dark, S.metal); } // (what is dark behind the slats)
    const g = new Mesh3(); for (const { P, uv, c } of B.dirt) for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { const mix = (A, a, b) => A[0].map((_, n) => (A[0][n] * (1 - a) + A[1][n] * a) * (1 - b) + (A[3][n] * (1 - a) + A[2][n] * a) * b), C = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => [a / 12, b / 12]); const [U, Y] = mix(P, (i + 0.5) / 12, (j + 0.5) / 12), G = go ? go(U, Y) : O3; g.quad(...C.map((q) => { const [u, y, o] = mix(P, ...q); return f.p(u + G[0], y + G[1], o - d(u, y) + G[2]); }), C.map((q) => mix(c, ...q)), 0, C.map((q) => mix(uv, ...q))); }
    away(B); B.mesh = [add(B.st, m, "street-dented"), g.count && add(B.st, g, "street-dented-grime")].filter(Boolean); for (const x of B.mesh) x.userData.soon = SOON;
  }
  /** The dirt and the paint on a shutter: its flat quads as corners [u, y, d] of its face, to be bent with it. */
  function dirtOf(st, q) {
    const out = [], { f } = q, T = st.T || [0, 0, 0]; for (const x of of.get(st).meshes) if (x?.name === "street-grime") for (const [a, b] of runsOf(x.geometry, q.shut)) { const { position: p, uv, color: c } = x.geometry.attributes, ix = x.geometry.index.array;
      for (let i = a; i < b; i += 6) { const V = [0, 1, 2, 5].map((k) => ix[i + k]); out.push({ P: V.map((v) => { const X = p.getX(v) + T[0] - f.O[0], Y = -(p.getZ(v) + T[2]) - f.O[1], u = X * f.e[0] + Y * f.e[1]; return [u, p.getY(v) + T[1] - f.O[2] - f.k * u, X * f.n[0] + Y * f.n[1]]; }), uv: V.map((v) => [uv.getX(v), uv.getY(v)]), c: V.map((v) => [c.getX(v), c.getY(v), c.getZ(v)]) }); } } return out;
  }
  const api = {
    /** A street's shops: rows of fronts.js `doors`, and the meshes their panes, frames and shutters are drawn in (living: the ones that are drawn anew by the hour). */
    add(st, rows, meshes) { of.set(st, { rows, still: meshes, meshes, ready: [["street-dented", S.metal], ["street-dented-grime", 0, Array(4).fill([0, 0])]].map(([name, s, uv]) => { const m = new Mesh3(), O = [0, 0, 0]; m.quad(O, O, O, O, O, s, uv); const x = add(st, m, name); x.name = "street-ready"; return x; }) /* (of no size, as `first`: the dent and its dirt are seen from the first blow on) */ }); }, living(st, meshes) { const F = of.get(st); if (F) F.meshes = [...F.still, ...meshes]; },
    rows: () => [...of.values()].flatMap((F) => F.rows), drop(st) { for (const B of [...broken]) if (B.st === st) back(B); if (of.has(st)) away({ mesh: of.get(st).ready }); of.delete(st); }, busy: (st) => [...broken].some((B) => B.st === st), broken, ways,
    /** breach.js open(), for the shops: the room a body of radius r, tall m high, with its feet z m over the surface has at (x, y) in an empty frame or in the shop: {floor, H}, else null. view: the camera's (it goes under a table's top no more than through it). */
    open(surface, x, y, r = 0.02, z = 0, tall = Math.min(1.5, r * 5), view = false) {
      for (const H of ways) {
        const { h, room } = H.q, X = x - H.a[0], Y = y - H.a[1], u = X * H.t[0] + Y * H.t[1], d = X * H.n[0] + Y * H.n[1]; if (d > r + 0.05 || d < room.back + r || u < h.u0 + r || u > h.u1 - r) continue;
        const e = surface(x, y) - H.g - H.q.f.k * u, up = (v) => Math.max(0, v - e), P = d > -h.r - r && H.gone.find((P) => u - r > P.u0 + 0.05 && u + r < P.u1); if (d > -h.r - r && !P) continue;
        const lo = up(P ? P.y0 : h.y0), a = z + e, b = a + tall; if (z < lo - STEP || b > h.y1 || (P && a < BAR[1] && b > BAR[0]) || stands(H, u, d, r, view ? a : Math.max(a, h.y0) + STEP)) continue; return { floor: lo, H };
      } return null;
    },
    /** The height of the floor (m in the scene) of the shop one can go into at (x, y), else null: the ground ends at the houses' line, on a slope metres off. */
    floor(x, y) { for (const H of ways) { const { h, room, f } = H.q, X = x - H.a[0], Y = y - H.a[1], u = X * H.t[0] + Y * H.t[1], d = X * H.n[0] + Y * H.n[1]; if (d <= 0 && d > room.back - 0.1 && u > h.u0 - 0.1 && u < h.u1 + 0.1) return H.g + f.k * u + h.y0; } return null; },
    /** breach.js gap(), for the shops: from where to where (m in the scene) the walls' cell at (x, y) is open (the sill is one of boxes(), as deep as it is drawn). */
    gap(x, y) { for (const H of ways) { const { h, room, f } = H.q, X = x - H.a[0], Y = y - H.a[1], u = X * H.t[0] + Y * H.t[1], d = X * H.n[0] + Y * H.n[1]; if (d > 0.4 || d < room.back - 0.1 || u < h.u0 - 0.2 || u > h.u1 + 0.2) continue; const P = d > -h.r - 0.4 && H.gone.find((P) => u > P.u0 - 0.15 && u < P.u1 + 0.15); if (d > -h.r - 0.4 && !P) continue; return [-Infinity, H.g + f.k * u + h.y1]; } return null; },
    /** What stands fast in the shop of a way: boxes [[half], [middle]] in metres along the front, up, out, from its corner on: its walls, its floor, the sills, and what is in it. */
    boxes({ q: { h, room, panes } }) { const D = -h.r - room.back, W = h.u1 - h.u0, H = h.y1 - h.y0, y = h.y0 + H / 2, m = -h.r - D / 2, L = [[[W / 2, 0.15, -room.back / 2], [h.u0 + W / 2, h.y0 - 0.15, room.back / 2]], [[W / 2 + 0.3, H / 2, 0.15], [h.u0 + W / 2, y, room.back - 0.15]], ...[h.u0 - 0.15, h.u1 + 0.15].map((u) => [[0.15, H / 2, D / 2], [u, y, m]]), ...panes.filter((P) => P.y0 > h.y0).map((P) => [[(P.u1 - P.u0) / 2 + 0.03, (P.y0 - h.y0) / 2, h.r / 2], [(P.u0 + P.u1) / 2, (P.y0 + h.y0) / 2, -h.r / 2]])];
      const rows = room.top.length / room.n, n = Math.max(rows, room.n), on = new Uint8Array(n * n); for (let j = 0; j < rows; j++) for (let i = 0; i < room.n; i++) on[j * n + i] = room.top[j * room.n + i]; // (the solid of each cell from the floor up: what is under a table is not open)
      for (const [a, b, c, d] of cover(n, on)) { const t = on[b * n + a] / 10; if (t > h.y0 + 0.1) L.push([[((c - a) * GRID) / 2, (t - h.y0) / 2, ((d - b) * GRID) / 2], [h.u0 + ((a + c) * GRID) / 2, (h.y0 + t) / 2, -h.r - 0.02 - ((b + d) * GRID) / 2]]); } return L; },
    /** A blow of J from p along dir on the first shop front within r m; wide: half of what strikes. → {kind: "glass" | "shutter", id, own, state, p, n} or null: none there. materials: physics.json's, as numbers. */
    strike({ p, dir, J, r, share = 1, wide = FIST }, materials, { kept = () => false, surface = () => 0 } = {}) {
      const L = dir && Math.hypot(dir[0], dir[1]); if (!(L > 0.1) || !(J > 0)) return null; let hit = null;
      for (const [st, F] of of) for (const q of F.rows) {
        if (q.shut === false || (!q.panes && !q.shut)) continue; /* (two leaves of wood) */ const { f, h } = q, n = dir[0] * f.n[0] + dir[1] * f.n[1]; if (n > -0.2 * L) continue;
        const x = p[0] - f.O[0], y = p[1] - f.O[1], s = Math.max(0, x * f.n[0] + y * f.n[1] + h.r) / -n; if (s > r || x * f.n[0] + y * f.n[1] + h.r < -0.4 || (hit && s >= hit.s)) continue;
        const u = (x + dir[0] * s) * f.e[0] + (y + dir[1] * s) * f.e[1], v = p[2] + (dir[2] || 0) * s - f.O[2] - f.k * u; if (u > h.u0 - wide / 2 && u < h.u1 + wide / 2 && v > h.y0 && v < h.y1) hit = { st, q, s, u, v, n };
      }
      if (!hit) return null; const { st, q, u, v } = hit, { f, h } = q, at = f.p(u, v, -h.r), E = J * share, A = 4 * wide * wide; if (kept(at[0] - f.n[0], at[1] - f.n[1])) return null;
      const say = (kind, state) => ({ kind, id: q.shut && kind === "shutter" ? q.shut : q.id, own: 0, state, p: at, n: f.n });
      if (q.shut) {
        const { degree, stays } = fail(materials.steel, E, A, SHEET); if (!stays) return say("shutter", "stands"); quiet = 0;
        let B = [...broken].find((B) => B.st === st && B.id === q.shut); if (!B) { B = { st, id: q.shut, q, t: 0, dents: [], dirt: dirtOf(st, q), undo: [...out(st, q.shut), ...(q.id ? out(st, q.id) : [])] /* (what stands close behind gives way with it) */, mesh: null }; broken.add(B); }
        B.t = FALL; B.dents.push([Math.max(h.u0 + 0.2, Math.min(h.u1 - 0.2, u)), v, DEEP * Math.sqrt(degree), Math.sqrt(Math.max(0, degree - TEARS) / (1 - TEARS))]); if (B.dents.length > 12) B.dents.shift(); sheet(B, 1); return say("shutter", "dented");
      }
      const whole = q.panes.filter((P) => P.u1 > u - wide && P.u0 < u + wide && ![...broken].some((B) => B.st === st && B.id === P.id)); if (!whole.length) return null; // (through the empty frame)
      if (!fail(materials.glass, E / whole.length, A, PANE).degree) return say("glass", "stands"); quiet = 0;
      const k = 0.5 + Math.min(0.9, E / 4000), floor = (a, d) => { if (d < 0) return h.y0; const g = f.p(a, 0, d); return surface(g[0], g[1]) - g[2]; };
      for (const P of whole) pane(st, q, P, [u, v], [((dir[0] * f.e[0] + dir[1] * f.e[1]) / L) * k, (hit.n / L) * k], floor); return say("glass", "broken");
    },
    /** after: s of quiet before time runs back; calm: nobody still strikes about; held(way): who is in there. */
    step(dt, after = 6, calm = true, held = () => false) {
      if (!broken.size) return; quiet += dt; const home = quiet > after && calm && !(ways.length && ways.some(held)); // (somebody or something is in there: it stays open)
      for (const B of [...broken]) { if (!home && B.t >= FALL) continue; B.t = home ? B.t - dt * 0.6 : B.t + dt; if (home && B.t <= 0) { back(B); continue; } if (B.P) fall(B); else sheet(B, (B.t / FALL) ** 2 * (3 - (2 * B.t) / FALL)); }
    },
    dispose() { for (const B of [...broken]) back(B); of.clear(); first.removeFromParent(); first.dispose(); chipG.dispose(); },
  };
  return api;
}
