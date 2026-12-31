// The things round the player as bodies (engine.js), anywhere in the country: a measured street's parked motorbikes and
// small things, the vehicles at the kerb, the shops' things (around.js), on the ground, the walls and the trunks that the
// world gives (world.js surface, block, posts), the streamed tiles' too. Each
// stands asleep where it is drawn; the player on foot, or on a vehicle, pushes it with the force and the mass they
// have, and is pushed back. What was moved goes back the way it came, before the player's eyes (rewind.js): no
// damage stays, none is saved. Only within `radius` m of the player; the ground is taken in squares as they come near.
import { createBlow } from "./blow.js";
import { createBreach } from "./breach.js";
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { createEngine, STEP } from "./engine.js";
import { bikeParts, boxed, cover, footOf, leaned, rideParts, thingParts } from "./shapes.js";
import { BODY, boxContact, boxDist, lieUp, lyingBike, RIDER_KG, TWO_WHEELS, TRAFFIC_KG, hullOf } from "../drive/crash.js";
import { VEHICLE_SPECS, syncDriveVelocity } from "../drive/specs.js";
import { HALF } from "../detail/fences.js";
import { bodyDiscs, standsKey as rootedKey } from "../world/place.js";
import { watchRide } from "./ride.js";
import { watchStuck } from "./stuck.js";
import { track } from "./rewind.js";
import { createDoll } from "./doll.js";
import { tried } from "./tried.js";
import { fixtures, kerb, kit } from "./around.js";
import { createOthers } from "./others.js";
import { applyDamage } from "../social/combat.js";
import { createReturns, meetsCar } from "./returns.js";
import { createRewindFx } from "./rewindfx.js";
import { t } from "../../../i18n.js";
import { freeSpot } from "../logic.js";
import { SHY, react, threatOf } from "../world/startle.js";
import { depth } from "../../../core/rules/solid.js";

const SQ = 8, CELL = 0.25, N = SQ / CELL + 1, WALL = 0.5, WN = SQ / WALL; // m: a square of ground, its samples; the cells of the walls
const val = (o) => { if (o && typeof o === "object" && "v" in o) return o.v; if (!o || typeof o !== "object") return o; return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)])); };
const Y = new Vector3(0, 1, 0), F = new Vector3(0, 0, 1), P = new Vector3();

/** @param S the role-play session (mode.js); level: "full" | "light". → {step(dt), dispose(), stats, …}. */
export async function createStreetPhysics(S, level = "full") {
  const W = S.world, base = document.baseURI, [Jolt, spec] = await Promise.all([import("../../../vendor/jolt/jolt-physics.js"), fetch(new URL("data/game/physics.json", base)).then((r) => r.json())]);
  const J = await Jolt.default({ locateFile: () => new URL("assets/game/jolt/jolt-physics.wasm", base).href });
  if (!W || S.world !== W) return null; // (the scene went while this loaded, a second lost picture: the next one has asked for its own)
  const [, trying] = tried(spec); if (trying) S.toast?.(t("Trying {n} numbers from HQ, on this computer only", { n: trying }));
  const D = val(spec), LV = D.levels[level] || D.levels.full, E = createEngine(J, { bodies: LV.bodies + 1500 });
  const squares = new Map(), bikes = new Map(), stats = { steps: 0, ms: 0, squares: 0, maxMs: 0, freed: 0, bumped: 0, relaid: 0 }, occ = W.space?.occ, OWN = new Set(["street-bikes", "street-parked", "street-loose", "physics", "parked-bodies", "kit-bodies"]), ROWS = new Set(["street-bikes", "street-parked", "street-loose"]);
  const surface = (x, z) => W.surface(x, -z);

  // --- the ground, its walls and trunks -----------------------------------------------------------------------------
  /** The houses of a square as one body of boxes up to their roofs as drawn (what is thrown over an eave lands on the tiles), by what is built there now; a hole of breach.js is open, the wall over
   *  and under it stands. A shaped roof goes in steps of 0.25 m. */
  function* walled(sq, x0, z0) {
    const on = new Uint8Array(WN * WN), at = new Float32Array(WN * WN).fill(-1e9), kinds = [null], keys = new Map(), B = [];
    for (let b = 0; b < WN; b++) { for (let a = 0; a < WN; a++) { const x = x0 + (a + 0.5) * WALL, y = -(z0 + (b + 0.5) * WALL); at[b * WN + a] = tops(sq, x, y) ?? -1e9; } yield; }
    const steps = new Set(at).size > 8; for (let c = 0; c < at.length; c++) if (at[c] > -1e9) {
      const top = steps ? Math.round(at[c] * 4) / 4 : at[c], q = breach?.gap(x0 + ((c % WN) + 0.5) * WALL, -(z0 + (Math.floor(c / WN) + 0.5) * WALL)), key = q ? `${top}|${q}` : top;
      if (!keys.has(key)) { if (kinds.length < 255) kinds.push(q ? [[sq.low - 1, Math.min(top, q[0])], [q[1], top]] : [[Math.min(sq.low, top) - 1, top]]); keys.set(key, kinds.length - 1); } on[c] = keys.get(key); }
    // the walls themselves, on their own lines: the cells are 0.5 m, a slanted wall as drawn stood up to 0.35 m before them, and who was thrown at it came to lie in it; or as far behind them
    const seen = new Set(), over = [];
    for (let b = 0; W.block.house && b < WN; b++) { for (let a = 0; a < WN; a++) { const own = !!on[b * WN + a], edge = (a, b) => a < 0 || b < 0 || a >= WN || b >= WN || !!on[b * WN + a] !== own; if (!(edge(a - 1, b) || edge(a + 1, b) || edge(a, b - 1) || edge(a, b + 1))) continue;
      const cx = x0 + (a + 0.5) * WALL, cy = -(z0 + (b + 0.5) * WALL), h = W.block.house(cx, cy, 0.36), key = h && [...h.a, ...h.b].map((v) => v.toFixed(2)).join(); if (!h) continue; if (own && (cx - h.a[0]) * h.nx + (cy - h.a[1]) * h.ny < 0.03 && h.d < (Math.abs(h.nx) + Math.abs(h.ny)) * WALL / 2) over.push(b * WN + a); if (seen.has(key)) continue; seen.add(key);
      const L = Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]), ux = (h.b[0] - h.a[0]) / L, uy = (h.b[1] - h.a[1]) / L, yaw = q0.setFromAxisAngle(Y, Math.atan2(uy, ux)).toArray(), n = Math.max(1, Math.round(L / WALL)), l = L / n; let run = null;
      for (let i = 0; i <= n; i++) { const x = h.a[0] + ux * (i + 0.5) * l, y = h.a[1] + uy * (i + 0.5) * l, near = i < n && x >= x0 - WALL && x < x0 + SQ + WALL && -y >= z0 - WALL && -y < z0 + SQ + WALL, top = near ? tops(sq, x - h.nx * 0.12, y - h.ny * 0.12) : null, q = top == null ? null : breach?.gap(x, y), k = top == null ? null : `${Math.round(top * 4)}|${q}`;
        if (run && run.k !== k) { const len = (i - run.i) * l, s = run.i * l + len / 2; for (const [lo, hi] of run.q ? [[sq.low - 1, Math.min(run.top, run.q[0])], [run.q[1], run.top]] : [[Math.min(sq.low, run.top) - 1, run.top]]) if (hi - lo > 0.1) B.push([[len / 2, (hi - lo) / 2, 0.18], [h.a[0] + ux * s - h.nx * 0.18 - x0, (lo + hi) / 2, -(h.a[1] + uy * s - h.ny * 0.18) - z0], yaw]); run = null; }
        if (k != null) run ||= { k, i, top, q }; } } yield; }
    for (const c of over) on[c] = 0;
    for (const [a, b, c, d] of cover(WN, on)) for (const [lo, hi] of kinds[on[b * WN + a]]) if (hi - lo > 0.1) B.push([[(c - a) * WALL * 0.5, (hi - lo) / 2, (d - b) * WALL * 0.5], [(a + c) * WALL * 0.5, (lo + hi) / 2, (b + d) * WALL * 0.5]]);
    for (const h of sq.boxes || []) E.drop(h); sq.boxes = B.length ? [E.fixBoxes(B, [x0, 0, z0])] : []; sq.tops = at;
  }
  /** How high the house at (x, y) is, m in the scene; null: none, or the open court of a landmark. (Built, but no roof to be had: as high as the walls always were.) */
  const tops = (sq, x, y) => { const h = W.block.roof?.(x, y, 0) ?? -Infinity; return h > -Infinity ? (h < W.surface(x, y) + 0.5 ? null : h) : W.block.built(x, y, 0.02) ? sq.low + 3.5 : null; }; let breach = null;
  let making = null;
  function* build(i, j) {
    const x0 = i * SQ, z0 = j * SQ, H = new Float32Array(N * N), bed = new Uint8Array(N * N), sq = { fixed: [] };
    for (let b = 0; b < N; b++) { for (let a = 0; a < N; a++) H[b * N + a] = surface(x0 + a * CELL, z0 + b * CELL); yield; }
    sq.look = [0, 16, 32].flatMap((b) => [0, 16, 32].map((a) => H[b * N + a])); let low = Infinity, high = -Infinity; for (const h of H) { if (h < low) low = h; if (h > high) high = h; }
    for (let b = 0; b < WN; b++) { for (let a = 0; a < WN; a++) { const l = W.water?.(x0 + (a + 0.5) * WALL, -(z0 + (b + 0.5) * WALL)); if (l != null) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const k = (b * 2 + j) * N + a * 2 + i; if (!bed[k]) { bed[k] = 1; if (Math.abs(H[k] - l) < 0.3) H[k] -= D.water.depth; } } } yield; } // (in the square the ground is the bed itself: world.js; on the street tiles it is the water's own skin)
    sq.fixed.push(E.ground(x0, z0, N, CELL, H, W.weather().rain > 0.2 ? D.ground.wet : D.ground.friction));
    sq.low = low; yield* walled(sq, x0, z0);
    for (const [x, y, r] of rootedIn(x0, z0)) (sq.rods ||= []).push([x, y, E.fix(E.shape(`post ${r.toFixed(2)}`, [{ disc: [1.5, r * 0.8] }]), [x, surface(x, -y) + 1.5, -y])]);
    sq.bars = barsIn(x0, z0); if (sq.bars.length) sq.fixed.push(E.fixBoxes(sq.bars.map(([x, y, yaw, l, h]) => { const g = [-1, 0, 1].map((k) => surface(x + Math.cos(yaw) * l * k, -(y + Math.sin(yaw) * l * k))), lo = Math.min(...g) - 0.5, hi = g[1] + h; return [[l, (hi - lo) / 2, HALF], [x - x0, (lo + hi) / 2, -y - z0], q0.setFromAxisAngle(Y, yaw).toArray()]; }), [x0, 0, z0])); // (one body a square: the fences of a whole town are no more bodies than its ground)
    return sq;
  }
  /** What of the walls, fences and hedges lies in a square, 2 m at a time: [[x, y (its middle), direction, half its length, height]]. */
  const barsIn = (x0, z0) => { const out = []; for (const [ax, ay, bx, by, h] of W.fences?.(x0 + SQ / 2, -(z0 + SQ / 2), SQ * 0.75) || []) {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); let t0 = 0, t1 = 1; for (const [p, d, lo] of [[ax, dx, x0], [ay, dy, -z0 - SQ]]) { if (Math.abs(d) < 1e-9) { if (p < lo || p >= lo + SQ) t1 = -1; continue; } const a = (lo - p) / d, b = (lo + SQ - p) / d; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    const n = Math.ceil(((t1 - t0) * L) / 2 - 1e-6); if ((t1 - t0) * L > 0.05) for (let i = 0; i < n; i++) { const t = t0 + ((t1 - t0) * (i + 0.5)) / n; out.push([ax + dx * t, ay + dy * t, Math.atan2(dy, dx), ((t1 - t0) * L) / n / 2, h]); } } return out; };
  /** The trunks and posts of a square: [[x, y, r]]. */
  const rootedIn = (x0, z0) => { const cx = x0 + SQ / 2, cy = -(z0 + SQ / 2); return [...(occ?.near(cx, cy, SQ, rootedKey) || []), ...(W.posts?.(cx, cy, SQ, true) || [])].filter(([x, y]) => x >= x0 && x < x0 + SQ && -y >= z0 && -y < z0 + SQ); };
  /** One of them has come since its square was laid (a street tile's trees come last): without a rod, and no body either (bent, felled). */
  const late = (q, x0, z0) => rootedIn(x0, z0).some(([x, y]) => { const at = (u, v) => Math.hypot(u - x, v - y) < 0.3; return !q.rods?.some((d) => at(d[0], d[1])) && ![...bikes.values()].some((b) => b.K.tall && at(b.home.p[0], -b.home.p[2])); });
  /** Has the world changed under a laid square since (a street tile or finer terrain came in)? Two of them are looked at a frame. */
  let turn = 0;
  function fresh1() {
    const Q = [...squares.values()]; for (let k = 0; k < 2 && Q.length; k++) {
      const q = Q[turn++ % Q.length], x0 = q.i * SQ, z0 = q.j * SQ; if (q.old) continue;
      if (q.look.some((h, n) => Math.abs(surface(x0 + (n % 3) * 4, z0 + Math.floor(n / 3) * 4) - h) > 0.03) || Array.from({ length: 8 }, (_, n) => (n * 37 + turn * 13) % (WN * WN)).some((c) => { const x = x0 + ((c % WN) + 0.5) * WALL, y = -(z0 + (Math.floor(c / WN) + 0.5) * WALL); return Math.abs((tops(q, x, y) ?? -1e9) - q.tops[c]) > 0.3; }) || late(q, x0, z0) || barsIn(x0, z0).length !== q.bars.length) q.old = true;
    }
  }
  /** Something stands or lies on it (or reaches onto it): it stays until that is home and let go (scan). */
  const under = (q) => { for (const b of bikes.values()) if (Math.abs(b.h.p[0] - (q.i + 0.5) * SQ) < SQ / 2 + 2 && Math.abs(b.h.p[2] - (q.j + 0.5) * SQ) < SQ / 2 + 2) return true; return false; };
  let anew = 0; // (bodies let go because their ground was made again)
  /** The squares round the player, the nearest first, slice ms a frame. */
  function lay(px, pz, slice = 1) {
    const t0 = performance.now(), R = Math.ceil(LV.radius / SQ), ci = Math.floor(px / SQ), cj = Math.floor(pz / SQ);
    for (const [k, q] of squares) if (Math.max(Math.abs(q.i - ci), Math.abs(q.j - cj)) > R + 1 && !under(q)) { dropSq(q); squares.delete(k); }
    while (performance.now() - t0 < slice) {
      if (!making) {
        let best = null, bd = 1e9;
        for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) { const d = Math.hypot((i + 0.5) * SQ - px, (j + 0.5) * SQ - pz); if (d < LV.radius + SQ * 0.7 && d < bd && (!squares.has(`${i}|${j}`) || squares.get(`${i}|${j}`).old)) { bd = d; best = [i, j]; } }
        if (!best) return true;
        making = { i: best[0], j: best[1], g: build(...best) };
      }
      const r = making.g.next(); if (r.done) {
        const key = `${making.i}|${making.j}`, was = squares.get(key); if (was) { dropSq(was); for (const b of [...bikes.values()]) if (!b.moved && Math.floor(b.home.p[0] / SQ) === making.i && Math.floor(b.home.p[2] / SQ) === making.j) { release(b); anew++; } stats.relaid++; } // (what stood on it is set down anew, in this same frame: scan)
        squares.set(key, { ...r.value, i: making.i, j: making.j, old: making.old }); making = null;
      }
    }
    return false;
  }
  const dropSq = (q) => { for (const h of [...q.fixed, ...(q.boxes || [])]) E.drop(h); for (const r of q.rods || []) E.drop(r[2]); };
  const laid = (x, z) => squares.has(`${Math.floor(x / SQ)}|${Math.floor(z / SQ)}`);

  // --- the parked motorbikes ----------------------------------------------------------------------------------------
  const KIND = Object.fromEntries(Object.entries(D.kinds).map(([k, o]) => [k, { kind: k, ...D.materials[o.material], ...o }])), K = KIND.motorbike, LEAN = (K.lean * Math.PI) / 180, q0 = new Quaternion(), q1 = new Quaternion(), models = new Map(); let park = null, small = null;
  let fresh = false;
  function stand(q) {
    const M = park.model(q); if (!M) return;
    if (q[0] === "cars") { // (body and wheels as one box, as around.js kerb)
      const s = model(`car ${M.id}`, () => { const b = boxed(M.points), [w, h, l] = [0, 1, 2].map((i) => b.max[i] - b.min[i]); return { parts: [{ box: [w / 2 - 0.08, h / 2, l / 2], at: [0, h / 2, (b.min[2] + b.max[2]) / 2] }], com: [0, h * 0.4, 0] }; }); if (!s) return; q0.setFromAxisAngle(Y, q[4]).multiply(q1.setFromAxisAngle(F, Math.atan(q[9])));
      seat(q, park, KIND.vehicle, { ...s, kg: KIND.vehicle.masses[M.id] || KIND.vehicle.mass }, [q[1], q[3] + 0.005, -q[2]], q0.toArray(), `car ${Math.round(q[1] * 10)},${Math.round(q[2] * 10)}`); return;
    }
    if (!models.has(M.id)) { if (fresh) return; fresh = true; } // (one new model's hulls a scan: a few ms each)
    const { parts, up } = models.get(M.id) || models.set(M.id, bikeParts(M.points, { foot: K.stand_foot, lean: LEAN, bar: K.bar_half })).get(M.id), sh = E.shape(M.id, parts, [0, K.com_height, -0.05]);
    q0.setFromAxisAngle(Y, q[4]).multiply(q1.setFromAxisAngle(F, Math.atan(q[9]))).multiply(q1.fromArray(leaned(LEAN))); const p = [q[1], q[3] + up, -q[2]];
    put(q, park, K, E.make({ shape: sh, kg: K.masses[M.id] || K.mass, p, q: q0.toArray(), friction: K.friction, restitution: K.restitution, solid: true }), p, `${Math.round(q[1] * 10)},${Math.round(q[2] * 10)}`);
  }
  /** A small thing of the street (measured/loose.js) where it stands. */
  function setDown(q) {
    const k = KIND[q.kind]; if (!k) return; const { parts, com } = thingParts(q), sh = E.shape(`${q.kind} ${[q.w, q.h, q.d].map((v) => v.toFixed(2))}`, parts, com), p = [q.x, q.z + 0.005, -q.y]; q0.setFromAxisAngle(Y, q.yaw);
    put(q, small, k.kind === "parasol" ? k : { ...k, foot: footOf(parts) }, E.make({ shape: sh, kg: k.mass, p, q: q0.toArray(), friction: k.friction, restitution: k.restitution, solid: true }), p, q.id);
  }
  function put(q, src, k, h, p, id) {
    if (!h) return;
    const b = { q, h, src, K: k, id, size: h.kg >= 60 ? "vehicle" : "small", mesh: null, t: 0, moved: false, way: null, heap: null, ev: null, after: k.back, stir: -1, still: () => !!b.heap || !b.awake || now - b.stir > 0.2, at: () => [h.p, h.q], discs: k.kind === "motorbike" ? (p, r) => discs(p, r, q.kind) : k.kind === "vehicle" ? (p, r) => { P.set(0, 0, 1).applyQuaternion(q0.fromArray(r)); if (src === park) return [-1.4, 0, 1.4].map((e) => [p[0] + P.x * e, -p[2] - P.z * e, 0.9]); /* (as systems/street_measured.js puts it on the ground) */ return bodyDiscs(p[0], -p[2], Math.atan2(-P.z, P.x), hullOf(q)[1], hullOf(q)[0]); } : k.tall ? (p, r) => { P.set(0, 1, 0).applyQuaternion(q0.fromArray(r)); return P.y > 0.9 ? [[p[0], -p[2], k.reach]] : Array.from({ length: Math.ceil(k.tall * 0.8) }, (_, i) => [p[0] + P.x * i, -p[2] - P.z * i, k.reach + 0.05]); } : k.mid ? (p, r) => { P.set(k.mid[0], 0, k.mid[1]).applyQuaternion(q0.fromArray(r)); return [[p[0] + P.x, -p[2] - P.z, k.reach]]; } : (p) => [[p[0], -p[2], k.reach]], home: { p, q: q0.toArray() } };
    b.carry = (p, q, dt) => { if (!h.held) E.hold(h, true); E.carry(h, p, q, Math.max(dt, STEP)); b.mesh.position.fromArray(p); b.mesh.quaternion.fromArray(q); };
    b.free = () => { b.t = 0; b.stir = now; b.awake = true; E.hold(h, false, true); E.setVelocity(h, [0, 0, 0]); }; b.back = () => home(b); bikes.set(q, b); hold(b, true);
  }
  const own = (b) => { if (b.src === small && !b.q.kit) b.body?.traverse((x) => x.geometry.dispose()); b.body = null; }; // (its geometry was cut out for it)
  function release(b, mesh = true) { if (b.K.tall) { const q = squares.get(`${Math.floor(b.home.p[0] / SQ)}|${Math.floor(b.home.p[2] / SQ)}`); if (q) q.old = true; } returns.leave(b); if (b.mesh) { b.mesh.removeFromParent(); b.mesh = null; if (mesh) b.src.give(b.q); own(b); } unhinge(b); E.drop(b.h); bikes.delete(b.q); hold(b, false); b.src.let?.(b.q); if (b.moved) ground(); } // (its place is free again at once: a bike that was lifted and ridden off left its spots there, and its own rider stood in them and never got away)
  /** Home again: as if nothing had been. */
  function home(b) {
    returns.leave(b); unhinge(b); if (b.h.held) E.hold(b.h, false); E.place(b.h, b.home.p, b.home.q, [0, 0, 0], [0, 0, 0], false); if (b.h.first) E.reshape(b.h, null); if (b.mesh) { b.mesh.removeFromParent(); b.mesh = null; b.src.give(b.q); own(b); }
    b.moved = b.awake = b.far = false; b.bend = null; b.q.bent = 0; b.tell = null; b.t = 0; b.way = null; ground();
  }
  /** A shape's parts, once each, one new one a scan (its hulls: a few ms). */
  const shapes = new Map(), model = (key, f, now = false) => { if (!shapes.has(key)) { if (fresh && !now) return null; fresh = true; shapes.set(key, { key, ...f() }); } return shapes.get(key); };
  const seat = (q, src, k, s, p, r, id) => { const h = E.make({ shape: E.shape(s.key, s.parts, s.com), kg: s.kg, p, q: r, friction: k.friction, restitution: k.restitution, solid: true }); q0.fromArray(r); put(q, src, k, h, p, id); if (h && s.parts.length === 1 && s.parts[0].box) bikes.get(q).box = s.parts[0]; return !!h; };
  let rooted = null; const sources = [
    { rows: () => (park ? park.rows() : []).map((q) => [q, q[1], q[2]]), stand }, { rows: () => (small ? small.rows() : []).filter((q) => !q.sat && !small.gone?.(q)).map((q) => [q, q.x, q.y]), stand: setDown },
    S.live?.drawn && kerb(S, KIND, seat, model), W.loosen && kit(S, KIND, seat, model, LV.radius, (e) => !!small?.rows().some((q) => q.kit && Math.hypot(q.x - e.x, q.y - e.y) < 0.2)),
    W.fixtures && (rooted = fixtures(S, KIND, seat, model, LV.radius)),
  ].filter(Boolean); // (and breach.js: the pieces of a broken wall)
  /** Bodies against what stands there, one to one, for every kind: twice: two bodies for one thing; stale: a body whose thing is gone or drawn anew;
   *  astray: a piece drawn loose that belongs to no body; missing: things near without a body (while they are being made). All 0 a moment after anything was merged anew, streamed or replaced. */
  function audit(px = S.px, pz = -S.py) {
    const out = { bodies: bikes.size, twice: [], stale: [], astray: 0, missing: 0 }, rows = sources.map((s) => s.rows(px, -pz)), there = new Set(rows.flatMap((R) => R.map((r) => r[0]))), at = new Map(), mine = new Set(); const name = (b) => `${b.K.kind} ${b.id}`;
    for (const b of bikes.values()) {
      const k = `${b.K.kind}|${b.home.p.map((v) => Math.round(v * 20)).join(",")}|${b.q.i ?? ""}`; if (at.has(k)) out.twice.push(name(b)); at.set(k, b); if (b.src.gone?.(b.q, b.moved) || !b.moved && !there.has(b.q)) out.stale.push(name(b));
      if (b.mesh) mine.add(b.mesh); for (const m of b.q.T?.mesh || []) mine.add(m);
    }
    W.scene.traverse?.((m) => { if (m.name === "street-loose" && m.parent === W.scene && !mine.has(m)) out.astray++; });
    for (const R of rows) for (const [q, x, y] of R) if (!bikes.has(q) && Math.hypot(x - px, y + pz) < LV.radius - 1 && laid(x, -y)) out.missing++; return out;
  }
  const blocked = (x, y, r) => !!W.block.built(x, y, r) || !!W.solid(x, y, r, null, null, x, y, true) || [...bikes.values()].some((b) => Math.hypot(b.h.p[0] - x, b.h.p[2] + y) < (b.moved ? 1.1 : 0.7)), inside = (x, y) => !!W.block.built(x, y, 0.2) || !!W.solid(x, y, 0.2, null, null, x, y, true); // (water is no wall: one swims)
  let still = 0, was = null, step0 = 0;
  /** Before the player moves: were they set down here just now (come in, off the map, a vehicle called, down from the zoom)? They stay where they are until the ground and
   *  the things within 6 m have their bodies: a fraction of a second, 1.5 s at most (what has no body by then stands fast, a wall). */
  function waits(dt) {
    const x = S.live?.car?.st.x ?? S.px, y = S.live?.car?.st.y ?? S.py, d = was ? Math.hypot(x - was[0], y - was[1]) : 9; if (d > 3 + 2 * step0) { still = 1.5; stats.held = 0; step0 = 0; } else step0 = d; was = [x, y];
    if (still > 0) { still -= dt; if (on && laid(x, -y) && !sources.some((s) => s.rows(x, y).some(([q, X, Y]) => !bikes.has(q) && Math.hypot(X - x, Y - y) < 6))) { still = 0; if (!S.live?.car && !S.air && !S.swim && !(S.feetZ > 0.05) && !lying() && inside(x, y)) [S.px, S.py] = was = freeSpot(x, y, blocked, 0.45); } /* (set down in something, a clinic's door in a house's wall: beside it) */ else stats.held += dt; } return still > 0;
  }
  let scanT = 0, rode = null; // (rode: the vehicle last ridden; at getting on and off all is looked over at once: a vehicle just taken from the kerb met its own body there)
  function scan(px, pz) {
    meet(); const near = [], rows = sources.map((s) => s.rows(px, -pz)); // (first: a source sees anew what is there)
    const row = new Set(park?.rows()); // (a stretch merged anew has new rows for the same motorbikes: the old ones' bodies go, or two of them stand in one place and burst apart)
    for (const b of [...bikes.values()]) if (b.src.gone?.(b.q, b.moved) || b.src === park && !b.moved && !row.has(b.q)) release(b, false); else if (!b.moved && Math.hypot(b.home.p[0] - px, b.home.p[2] - pz) > LV.radius + 6) release(b);
    rows.forEach((R, i) => { for (const [q, x, y] of R) if (!bikes.has(q)) { const d = Math.hypot(x - px, -y - pz); if (d < LV.radius && laid(x, -y)) near.push([d, q, sources[i]]); } });
    fresh = false; near.sort((a, b) => a[0] - b[0]); for (const [, q, src] of near.slice(0, Math.min(6 + anew, LV.bodies - bikes.size))) src.stand(q); anew = 0; // (a few at a time)
  }
  /** The measured streets' things: a street may come in with its tiles long after this was made. */
  function meet() {
    const M = W.measured, gone = (rows) => { for (const q of rows) { const b = bikes.get(q); if (b) release(b, false); } };
    if (M?.loose && M.loose !== small) { small = M.loose; small.onDrop = gone; }
    if (M?.parked && M.parked !== park) { park = M.parked; park.lean(LEAN); park.onMerge = gone; } // (gone: the hour changed the row)
  }
  meet();
  /** Where the moved ones lie, for those who walk round them (world/place.js occupancy). */
  const ground = () => occ?.set("physics", [...bikes.values()].filter((b) => b.moved && b.h.p).flatMap((b) => { const D = b.discs(b.h.p, b.h.q); return b.size === "vehicle" && !b.src?.kerb ? D.map(([x, y, r]) => [x, y, r, , b]) : D; })); // (a vehicle of the rows is tagged with its body: nobody walks through it, world.js solidFolk; the others step over small things. The edge's own: features/living.js bikesDown)
  /** What lies or rolls about at the height of a vehicle, for the traffic, four times a second: [[x, y, r, does it lie still], …]. */
  let lies = [], liesAt = -1; const lying_ = () => { if (now - liesAt < 0.25 && now >= liesAt) return lies; liesAt = now; return (lies = [...bikes.values()].filter((b) => b.moved && b.h.p && !b.up).flatMap((b) => { const g = surface(b.h.p[0], b.h.p[2]) + 1.5, k = b.K.tall ? P.set(0, 1, 0).applyQuaternion(q0.fromArray(b.h.q)).y : 0, still = b.still() && !b.heap; return b.discs(b.h.p, b.h.q).filter((_, i) => b.h.p[1] + k * i < g).map(([x, y, r]) => [x, y, r, still]); })); }; // (a trunk may have its crown on the road and its foot in the air)
  /** The ground a two-wheeler covers; on its side the bars and the saddle too, a metre from the wheels (the traffic knew the strip at the wheels alone, and rode through the rest). */
  const discs = (p, q, kind) => { q0.fromArray(q); P.set(0, 1, 0).applyQuaternion(q0); const u = [P.x, P.y, P.z]; P.set(0, 0, 1).applyQuaternion(q0); const x = p[0], y = -p[2], h = Math.atan2(-P.z, P.x); return u[1] > 0.7 ? bodyDiscs(x, y, h, 0.7, 2) /* (2 m: the longest scooter, tail to front wheel) */ : lyingBike({ kind: BODY[kind] ? kind : "underbone", x, y, h, fall: Math.sign(P.x * u[2] - P.z * u[0]) || 1 }); };
  const inView = (p) => { P.set(p[0], p[1] + 0.4, p[2]).project(W.camera); return P.z < 1 && Math.abs(P.x) < 1.15 && Math.abs(P.y) < 1.3; };

  /** Has the thing of a measured row whose ground is [x, y, r] its body already? Until then it stands fast (a car that comes quicker than the bodies are made went through the row). */
  /** The motorbikes of a measured street that stand within R m, at their whole length (on the ground each is one disc round its middle): who comes down there does so beside them. */
  const standing = (x, y, R) => [...bikes.values()].filter((b) => b.src === park && !b.moved && b.K.kind === "motorbike" && Math.hypot(b.home.p[0] - x, b.home.p[2] + y) < R + 1.4).flatMap((b) => b.discs(b.home.p, b.home.q));
  const held = new Map(), HK = (x, y) => Math.round(x) * 65599 + Math.round(y);
  const bodied = ([x, y]) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const d of held.get(HK(x + i, y + j)) || []) if (Math.abs(d[0] - x) < 0.3 && Math.abs(d[1] - y) < 0.3) return true; return false; };
  /** Is disc [x, y] of the ground's things the place of something that lies elsewhere now? (Nobody steps out of an empty place.) */
  const gone = ([x, y]) => { for (const b of bikes.values()) if (b.moved && Math.hypot(b.home.p[0] - x, b.home.p[2] + y) < 2 && b.discs(b.home.p, b.home.q).some(([X, Y]) => Math.hypot(X - x, Y - y) < 0.3)) return true; return false; };
  const hold = (b, on) => { if (b.src !== park && b.src !== small) return; for (const d of b.discs(b.home.p, b.home.q)) { const k = HK(d[0], d[1]), L = held.get(k) || []; if (on) held.set(k, [...L, d]); else held.set(k, L.filter((e) => e[0] !== d[0] || e[1] !== d[1])); } };

  // --- one event for every blow ---------------------------------------------------------------------------------------
  /** What was hit, the same for every kind and every cause: {kind, id: the same for all players (where it stands, in dm),
   *  p: [x, y, z] (m; east, north, up), j: [x, y, z] (N·s), by: "hand" | "body" | "vehicle" of the player here | "contact" (its neighbour, or whatever else), far: from another player}. Plain
   *  numbers, so that it can be sent. struck() does it to the thing; heard: who is told of the blows that set a thing moving here. */
  const heard = new Set();
  const find = (kind, id) => { for (const b of bikes.values()) if (b.id === id && b.K.kind === kind) return b; };
  function struck(e) {
    const b = find(e?.kind, e?.id); if (!b || e.p?.length !== 3 || e.j?.length !== 3 || ![...e.p, ...e.j].every(Number.isFinite)) return false;
    returns.touch(b); if (e.far) b.far = true; E.hit(b.h, [e.j[0], e.j[2], -e.j[1]], [e.p[0], e.p[2], -e.p[1]]); return true;
  }
  const TELL = 0.3; // s after it was set moving: by then the push is in it
  const cause = (b) => { const c = boxes.get("own"), p = b.home.p; return b.far ? "contact" : b.hand ? "hand" : c && Math.hypot(c.st.x - p[0], -c.st.y - p[2]) < (hullOf(c.st)?.[1] || 4) / 2 + 1.2 ? "vehicle" : !S.live?.car && Math.hypot(S.px - p[0], -S.py - p[2]) < 1.1 ? "body" : "contact"; };
  /** What it was given: its mass at the speed of a point near its top, so that the same blow there tips it as it tips here. */
  function tell(b) {
    const over = P.set(0, 1, 0).applyQuaternion(q0.fromArray(b.h.q)).y < 0.93; if (b.tell.told && !over) return; // (still up since it was told: once more if it goes over after all)
    P.set(0, b.K.hands ? 0.9 : 0.3, 0).applyQuaternion(q0); const at = [b.h.p[0] + P.x, b.h.p[1] + P.y, b.h.p[2] + P.z], w = E.spin(b.h), v = E.velocity(b.h), j = [v[0] + w[1] * P.z - w[2] * P.y, v[1] + w[2] * P.x - w[0] * P.z, v[2] + w[0] * P.y - w[1] * P.x].map((c) => c * b.h.kg);
    const T = b.tell; if (!(Math.hypot(...j) < T.most)) { T.most = Math.hypot(...j); T.e = { kind: b.K.kind, id: b.id, p: [at[0], -at[2], at[1]], j: [j[0], -j[2], j[1]], by: T.by }; }
    if (b.K.hands && b.awake && !T.told && now < T.at + 1 && Math.abs(q0.dot(q1.fromArray(b.home.q))) > 0.985) return; // (leaned on slowly: until it tips the push is not all in it; 0.985: 20 degrees)
    // here it went over its upright, partly by a push that lasted: the one blow told must carry it over there too (0.5 m: its weight's height; 2.7: a point at 0.9 m against its inertia)
    const up = P.set(0, 1, 0).applyQuaternion(q1.fromArray(b.home.q)).y, least = b.K.hands && over ? 1.2 * b.h.kg * Math.sqrt(2 * 9.81 * 0.5 * (1 - up) * 2.7) : 0, k = T.most > 1 ? Math.max(1, least / T.most) : 1; T.e.j = T.e.j.map((c) => c * k);
    b.tell = !over && b.K.hands ? { at: 0, by: T.by, told: true } : null; for (const f of heard) f(T.e);
  }

  // --- who pushes ---------------------------------------------------------------------------------------------------
  const M = D.player, man = { h: null, at: null, v: null, tight: 0, rest: 0, share: 1, blocked: false, hands: null, bump: 0, slim: false, step: false, up: 0 };
  /** Thrown or fallen (features/living.js) or seated (features/cafe.js): no walker. */
  const lying = () => !!S.cafe || !!S.livingData?.playerRagdoll || /knockdown|getup|ko/.test(S.livingData?.vitals?.state);
  /** Before the frame's steps: where the walk put the player, at (vx, vz) m/s; the body is `late` s behind. */
  function walkIn(ground0, vx, vz) {
    if (S.live?.car || S.air || S.swim || lying() || S.livingData?.mountSeq /* (getting on: who climbs onto a bicycle does not shove it aside; the way to it keeps clear of the rest: features/living.js) */) { if (man.h) { E.drop(man.h); man.h = null; } man.at = null; return null; }
    const x = S.px, z = -S.py, y = ground0 + 0.95, step = !man.slim && [...bikes.values()].some((b) => b.half && b.moved && Math.hypot(b.h.p[0] - x, b.h.p[2] - z) < (man.step ? 1.5 : 1)); if (step !== man.step) { man.step = step; if (man.h) { E.drop(man.h); man.h = null; } } // (among rubble one steps onto what lies below the knee)
    if (!man.h) { man.h = E.make({ shape: E.shape(man.slim ? "man sideways" : man.step ? "man stepping" : "man", [man.step ? { rod: [0.44, M.radius], at: [0, 0.11, 0] } : man.slim ? { rod: [0.3, M.sideways], at: [0, 0.25, 0] } : { rod: [0.55, M.radius] }]), kg: M.mass, p: [x, y, z], upright: true, friction: 0.3, solid: true }); man.at = null; man.v = [0, 0, 0]; }
    if (!man.at || Math.hypot(x - man.at[0], z - man.at[1]) > 1.2 || Math.hypot(vx, vz) > 12) { man.at = [x, z]; man.rest = 0; man.blocked = false; vx = vz = 0; E.place(man.h, [x, y, z], null, [0, 0, 0]); } // (set down elsewhere, or on foot again after a vehicle, a fall, a swim: the way there was no walk, or it threw them as far again)
    man.y = y; man.met = false; man.hurt = null; if (Math.hypot(vx, vz) < 0.01) vx = vz = 0; return [vx, 0, vz];
  }
  /** Before a step: free, the body goes as the walk says; held up, it pushes. */
  function walkStep(want, h) {
    man.rest = want[0] || want[2] ? 0 : man.rest + h;
    if (man.rest < 0.3) E.place(man.h, [man.at[0], man.y, man.at[1]], null, man.blocked ? man.v : want); // (standing still it is left alone, so that what leans on it can come to rest)
    if (!man.blocked || !E.active(man.h)) return;
    const v = E.velocity(man.h), go = Math.hypot(want[0], want[2]), max = go < 0.1 ? 400 : Math.min(400, M.lean * (1 + 3 * Math.min(1, Math.max(0, trap.held - 0.5)))), /* (hemmed in for half a second they brace and shove, up to a grown person's 400 N) */ f = [(want[0] - v[0]) * M.mass / h, (want[2] - v[2]) * M.mass / h], k = Math.min(1, max / (Math.hypot(f[0], f[1]) || 1));
    let fx = f[0] * k, fz = f[1] * k; man.hands = null;
    if (go > 0.1 && man.tight > M.push_after) { // the hands: what stands before the player is pushed at their height, and pushes back; the feet hold against it
      const dx = want[0] / go, dz = want[2] / go, y = man.h.p[1] - 0.95 + M.hands, at = [man.h.p[0] + dx * M.reach * 0.7, y, man.h.p[2] + dz * M.reach * 0.7]; let best = null, bd = 0.75;
      for (const b of bikes.values()) { const p = E.active(b.h) ? E.read(b.h).p : b.h.p, d = Math.hypot(p[0] - at[0], p[2] - at[2]); if (d < bd && b.K.hands) { P.set(0, 1, 0).applyQuaternion(q0.fromArray(b.h.q)); if (P.y > 0.6) { bd = d; best = b; } } } // (one that lies is not pushed on)
      if (best) { const n = M.push - M.lean; const j = [dx * n * h, 0, dz * n * h]; E.hit(best.h, j, at); best.hand = { at, j: best.hand ? best.hand.j.map((v, i) => v + j[i]) : j }; man.hands = at; }
    }
    E.force(man.h, [fx, 0, fz]);
  }
  /** Lies piece b of a broken wall below the knee? → how high its top is over the ground there (m), else 0. */
  const topOf = (b) => { const [x, y, z, w] = b.h.q; return b.h.p[1] + Math.abs(2 * (x * y + w * z)) * b.half[0] + Math.abs(1 - 2 * (x * x + z * z)) * b.half[1] + Math.abs(2 * (y * z - w * x)) * b.half[2] - surface(b.h.p[0], b.h.p[2]); };
  /** May one pass over what lies there, feet z over the ground: a piece of a wall under them; up in a room (z > 1) also one under the knee, and any by whom has come down among them, out of them.
   *  ponytail: up there nothing lifts him onto a piece and none gives way: the walker's body is for the street. */
  const flownOver = ([x, y], z, fx, fy) => { const B = [...bikes.values()].filter((b) => b.half && b.moved), at = B.find((b) => Math.hypot(b.h.p[0] - x, b.h.p[2] + y) < 0.3); return !!at && (topOf(at) < z + (z > 1 ? 0.42 : 0) || z > 1 && B.some((b) => Math.hypot(b.h.p[0] - fx, b.h.p[2] + fy) < 0.6)); };
  const step_ = (b) => { if (!b.half || !b.moved) return 0; const h = topOf(b); return h < 0.42 ? Math.max(0.01, h) : 0; };
  /** The feet go up onto the rubble under them (the game sets the player on the ground again every frame). */
  function treads(dt) { let up = 0; if (man.step && man.h) for (const b of bikes.values()) if (b.half && Math.hypot(b.h.p[0] - S.px, b.h.p[2] + S.py) < b.half[0] + 0.12) up = Math.max(up, step_(b)); man.up += Math.max(-1.6 * dt, Math.min(1.6 * dt, up - man.up)); if (man.up > 0.002 && man.h) S.me.position.y += man.up; }
  /** Would the walker's middle at (x, z) come deeper into a body than where it is? (Near a wall the walk's own way counts: the bodies' walls are coarser; but never through a thing.) */
  const deeper = (x, z) => { for (const b of bikes.values()) if (!(man.step && step_(b)) && Math.abs(b.h.p[0] - x) < 3 && Math.abs(b.h.p[2] - z) < 3) for (const [X, Y, r] of b.discs(b.h.p, b.h.q)) { const d = Math.hypot(X - x, Y + z); if (d < r + (man.slim ? M.sideways : M.radius) - 0.02 && d < Math.hypot(X - man.at[0], Y + man.at[1])) return true; } return false; };
  /** After a step: did something hold the body up, or push it? */
  function walkMet(want, h) {
    const v = E.velocity(man.h), dv = Math.hypot(v[0] - want[0], v[2] - want[2]), w = Math.hypot(want[0], want[2]), first = !man.blocked && dv > 1.5; E.read(man.h); // (first: run into it this step: the solver lets a body in by up to a quarter of its radius, 6 cm, and takes it out again after)
    man.blocked = man.blocked ? dv > 0.12 : dv > 0.05; man.v = v; man.share += ((man.blocked && w > 0.1 ? Math.min(1, Math.hypot(v[0], v[2]) / w) : 1) - man.share) * Math.min(1, h * 10); if (!man.blocked) man.hands = null; man.tight = man.blocked && w > 0.3 ? man.tight + h : 0;
    if (Math.hypot(v[0], v[2]) > w + M.bump) man.hurt = v;
    const open = man.blocked && !W.solid(man.h.p[0], -man.h.p[2], 0.3, W.occupant(S.px, S.py, 0.3), null, S.px, S.py, true), on = deeper(man.at[0] + want[0] * h, man.at[1] + want[2] * h);
    if (man.blocked && (on || open)) { man.met = true; if (open && !first && !deeper(man.h.p[0], man.h.p[2])) man.at = [man.h.p[0], man.h.p[2]]; } // (neither way free: it stays where it is)
    else { man.at = [man.at[0] + want[0] * h, man.at[1] + want[2] * h]; }
  }
  function walkOut(want, late) {
    if (man.hurt) { // bumped: something gave the player a speed the walk did not ask for → a stagger the way it pushed (social/combat.js, no harm)
      const V = S.livingData?.vitals, t = Date.now(), v = man.hurt; if (V && t > man.bump) {
        const f = v[0] * Math.sin(S.ph) - v[2] * Math.cos(S.ph), r = v[0] * Math.cos(S.ph) + v[2] * Math.sin(S.ph); man.bump = t + 1500; stats.bumped++;
        applyDamage(V, { knockback: 2, dir: Math.abs(r) > Math.abs(f) ? (r > 0 ? "left" : "right") : f > 0 ? "back" : "front" }, t);
      }
    }
    if (!man.met) { man.at = [S.px - want[0] * late, -S.py - want[2] * late]; if (!deeper(S.px, -S.py)) return; }
    const v = man.blocked ? man.v : want, k = deeper(man.at[0] + v[0] * late, man.at[1] + v[2] * late) ? 0 : late, x = man.at[0] + v[0] * k, y = -man.at[1] - v[2] * k;
    if (Math.hypot(x - S.px, y - S.py) < 0.002) return; S.px = x; S.py = y; S.me.position.set(x, S.me.position.y, -y);
  }
  /** The mirrors of the motorbikes that stand: their bodies leave them out in a row (they reach over the neighbour), and who walks or lands beside one stood in them (0.05 to 0.17 m). He is put
   *  beside them, unless that is no free place either. */
  function offBars() {
    const need = 0.08 + (man.slim ? M.sideways : M.radius), M2 = []; for (const b of bikes.values()) if (b.K.kind === "motorbike" && !b.moved && Math.hypot(b.h.p[0] - S.px, b.h.p[2] + S.py) < 1) { P.set(0, 0, 1).applyQuaternion(q0.fromArray(b.h.q)); const n = Math.hypot(P.x, P.z) || 1, c = P.x / n, s = -P.z / n; for (const u of [0.36, -0.36]) M2.push([b.h.p[0] + c * 0.25 - s * u, -b.h.p[2] + s * 0.25 + c * u]); }
    const deep = (x, y) => Math.max(0, ...M2.map((q) => need - Math.hypot(q[0] - x, q[1] - y))), d0 = deep(S.px, S.py); if (d0 < 0.02) return;
    const q = M2.reduce((m, e) => (Math.hypot(e[0] - S.px, e[1] - S.py) < Math.hypot(m[0] - S.px, m[1] - S.py) ? e : m)), d = Math.hypot(S.px - q[0], S.py - q[1]) || 1e-6, x = q[0] + ((S.px - q[0]) / d) * need, y = q[1] + ((S.py - q[1]) / d) * need;
    if (deep(x, y) > d0 - 0.01 || deeper(x, -y) || W.solid(x, y, 0.25, W.occupant(S.px, S.py, 0.3), null, S.px, S.py, true)) return;
    S.px = x; S.py = y; man.at = [x, -y]; S.me.position.set(x, S.me.position.y, -y);
  }
  const trap = watchStuck();
  /** Is there a way out of here on foot: one step (0.7 m) free in some direction? */
  const wayOut = () => { const N = [...bikes.values()].filter((b) => Math.hypot(b.h.p[0] - S.px, b.h.p[2] + S.py) < 2.5).flatMap((b) => b.discs(b.h.p, b.h.q)), at = (x, y) => Math.min(...N.map(([X, Y, r]) => Math.hypot(X - x, Y - y) - r), 1), here = Math.min(M.radius + 0.02, at(S.px, S.py)); for (let k = 0; k < 16; k++) { const c = Math.cos(k * 0.3927), s = Math.sin(k * 0.3927); if ([0.35, 0.7].every((d) => at(S.px + c * d, S.py + s * d) >= here && !W.solid(S.px + c * d, S.py + s * d, 0.25, null, null, S.px + c * d, S.py + s * d, true))) return true; } return false; }; // (true: water is no wall. The map's water reaches up its bank, and who stood there dry was put up on the quay after 2.5 s)
  /** On foot and held on all sides (stuck.js): set down on the nearest ground free of solids and of motorbikes. */
  function free(dt) {
    const slim = man.slim ? trap.held > 0 || now < man.till || [...bikes.values()].some((b) => Math.hypot(b.h.p[0] - S.px, b.h.p[2] + S.py) < 2 && b.discs(b.h.p, b.h.q).some(([x, y, r]) => Math.hypot(x - S.px, y - S.py) < r + M.radius)) : trap.held > M.stuck_after * 0.8 || trap.held > M.stuck_after * 0.4 && !wayOut(); if (trap.held > 0) man.till = now + 1.5; if (slim !== man.slim) { man.slim = slim; if (man.h) { E.drop(man.h); man.h = null; } } // (held between things with no way out, or for 2 s though one seems open: sideways one gets through where one's shoulders do not, and one steps over what is no higher than the knee or lies)
    if (S.live?.car || S.air || S.swim || S.feetZ > 0.05 || lying()) { trap.rest(); return; } // (feetZ: he stands on a roof, over the house and not in it: hero or not, as long as he likes)
    if (!trap.step(S.px, S.py, S.foot?.v > 0 ? S.ph : null, S.foot?.v || 0, !!W.solid(S.px, S.py, 0.1, null, null, S.px, S.py, true), dt, M.stuck_after, wayOut)) return;
    const x0 = S.px, y0 = S.py, [x, y] = freeSpot(x0, y0, (x, y, r) => Math.hypot(x - x0, y - y0) < trap.away || W.solid(x, y, r) || [...bikes.values()].some((b) => Math.hypot(b.h.p[0] - x, b.h.p[2] + y) < (b.moved ? 1.1 : 0.7)), 0.45);
    if (man.h) { E.drop(man.h); man.h = null; } man.at = null; man.blocked = false; man.tight = 0; man.hands = null; S.px = x; S.py = y; S.vel[0] = S.vel[1] = 0; trap.moved(x, y); stats.freed++; stats.last = { x: x0, y: y0, held: trap.why, solid: W.occupant(x0, y0, 0.3), wall: !!W.block.hit(x0, y0, 0.3), body: W.bodyAt(x0, y0, 0.35, 1e9), near: [...bikes.values()].filter((b) => Math.hypot(b.h.p[0] - x0, b.h.p[2] + y0) < 1.2).map((b) => [b.K.kind, b.id, b.moved, +(1 - 2 * (b.h.q[0] ** 2 + b.h.q[2] ** 2)).toFixed(2), +Math.hypot(b.h.p[0] - x0, b.h.p[2] + y0).toFixed(2)]) };
  }
  /** A vehicle that is moved by others (the player's own, or one that slides without its rider) as a box of its true size
   *  and mass at its speed, st {kind, x, y, h, vx, vy}; what it hits takes speed from it (boxOut). */
  const boxes = new Map();
  function boxIn(key, st, dt, rider) {
    const B = hullOf(st), x = st.x, z = -st.y, two = TWO_WHEELS.has(st.kind), down = !!st.fall && Math.abs(st.fall) > 0.7, H = down ? 0.5 : B[2] - 0.18, e = B[0] / 2 + 0.3, C = Math.cos(st.h), Sn = Math.sin(st.h), g = W.surface(x, st.y), at = (u, v) => W.surface(x + C * u - Sn * v, st.y + Sn * u + C * v), foot = (z) => (Math.abs(z - g) > e / 2 ? g : z) /* (over a ledge, a deck's side or a quay, that end hangs level: tipped down after what lies below, its nose stood in the deck and it was held there for good) */, gf = foot(at(e, 0)), gb = foot(at(-e, 0)), up = down ? 0 : Math.max(-0.4, Math.min(0.4, Math.atan2(gf - gb, 2 * e))); // (up: on a slope it lies as the road does, or its nose goes over what is low)
    let y = g; if (!down) for (const u of [-e, -e / 2, 0, e / 2, e]) for (const v of [-B[1] / 2, 0, B[1] / 2]) { const q = at(u, v) - u * Math.tan(up); if (q > y && q < g + 0.6) y = q; } /* (a step its wheels climb or run along, 0.44 m where a paved court begins, is no wall to its floor) */ y += (down ? 0.02 : 0.18) + H / 2;
    let b = boxes.get(key);
    if (!b || b.kind !== st.kind || b.down !== down) {
      if (b) E.drop(b.h);
      const kg = (VEHICLE_SPECS[st.kind]?.mass || TRAFFIC_KG[st.kind] || 1200) + (rider && two && st.kind !== "bicycle" ? RIDER_KG : 0);
      b = { kind: st.kind, down, at: [x, z], h: E.make({ shape: E.shape(`box ${st.kind} ${down} ${!!rider}`, [{ box: [B[0] / 2, H / 2, (down ? 0.9 : two && !rider ? B[1] - 0.06 : B[1]) / 2 /* (the one that is ridden at its full width: 3 cm less let what lay beside it 17 cm into it) */] }]), kg, p: [x, y, z], upright: "turns", friction: 0.25, solid: true }) }; boxes.set(key, b);
    }
    const other = b.st !== st; b.st = st; b.seen = true; b.y = y; { const s = Math.sin(st.h / 2), c = Math.cos(st.h / 2), sp = Math.sin(up / 2), cp = Math.cos(up / 2); b.q = [s * sp, s * cp, c * sp, c * cp]; }
    b.want = b.last ? [(x - b.last[0]) / dt, 0, (z - b.last[1]) / dt] : [0, 0, 0]; if (other || Math.hypot(b.want[0], b.want[2]) > Math.hypot(st.vx || 0, st.vy || 0) + 8 || !b.last) { b.want = [0, 0, 0]; b.at = [x, z]; b.rest = 0; } /* (another vehicle, or set down elsewhere, farther than its speed takes it: its body goes there too, also one that had come to rest) */ b.d = [0, 0, 0]; b.met = false; b.from = null; b.rest ||= 0;
  }
  const boxStep = (b, h) => { b.rest = Math.hypot(b.want[0], b.want[2]) < 0.06 ? b.rest + h : 0; if (b.rest < 0.3) E.place(b.h, [b.at[0], b.y, b.at[1]], b.q, b.stay ? [0, 0, 0] : b.want, [0, 0, 0]); };
  /** The bars of the motorbikes of a row are left out of their shapes (they stand over one another): a vehicle that comes to one's mirrors takes it along from there. */
  function mirrors(b, h) {
    if (b.down || Math.hypot(b.want[0], b.want[2]) < 0.5) return; const B = hullOf(b.st), box = { x: b.at[0] + b.want[0] * h, y: -b.at[1] - b.want[2] * h, h: b.st.h, L: B[0], W: B[1] };
    for (const o of bikes.values()) { if (o.K.kind !== "motorbike" || o.moved || now - o.mir < 0.5 || Math.abs(o.h.p[0] - box.x) > 4 || Math.abs(o.h.p[2] + box.y) > 4) continue;
      for (const s of [-0.5, 0.5]) { P.set(s, 1, 0.25).applyQuaternion(q0.fromArray(o.h.q)); const x = o.h.p[0] + P.x, y = -o.h.p[2] - P.z; if (P.y < 0.6 || boxDist(box, x, y) > 0.05) continue;
        const m = o.h.kg, M = b.h.kg, k = m / (m + M), u = b.want[0], v = b.want[2]; E.hit(o.h, [u * m * (1 - k) * 1.1, 0, v * m * (1 - k) * 1.1], [x, o.h.p[1] + 0.35, -y]); b.d[0] -= u * k; b.d[1] += v * k; b.want = [u * (1 - k), 0, v * (1 - k)]; b.stay = true; o.mir = now; break; } }
  }
  function boxMet(b, h) {
    if (b.stay) { b.stay = false; b.met = true; return; } // (at the mirrors it has struck it waits one step)
    const v = E.velocity(b.h), dx = v[0] - b.want[0], dz = v[2] - b.want[2]; b.from = b.at; b.at = [b.at[0] + b.want[0] * h, b.at[1] + b.want[2] * h];
    if (b.rest > 0.3 && Math.hypot(v[0], v[2]) < 0.06 || Math.hypot(dx, dz) < 0.03) return; // (a heap leans on it and it stands)
    E.read(b.h); b.met = true; { const x0 = b.at[0] - b.want[0] * h, z0 = b.at[1] - b.want[2] * h; b.at = Math.hypot(dx, dz) > 4 || into(b.st, b.h.p[0], -b.h.p[2], x0, -z0) ? [x0, z0] : [b.h.p[0], b.h.p[2]]; } // (it stops at what it hit; that goes as it was struck; stopped hard, from its place before the step: the solver had let it 0.13 m into a motorbike jammed at a wall)
     b.want = [v[0], 0, v[2]]; b.d[0] += dx; b.d[1] -= dz; b.d[2] += E.spin(b.h)[1];
  }
  /** Is vehicle st at (x, y) deeper in a body than at (x0, y0)? The bodies are `late` s behind the picture: what it reaches in that time has not been pushed yet. */
  const into = (st, x, y, x0, y0) => { const B = hullOf(st), at = (X, Y) => ({ x: X, y: Y, h: st.h, L: B[0], W: B[1] }), P1 = at(x, y), P0 = at(x0, y0); for (const o of bikes.values()) if (Math.abs(o.h.p[0] - x) < B[0] / 2 + 2 && Math.abs(o.h.p[2] + y) < B[0] / 2 + 2) for (const [X, Y, r] of o.discs(o.h.p, o.h.q)) { const d = boxDist(P1, X, Y); if (d < r - 0.02 && d < boxDist(P0, X, Y) - 1e-3) return true; } return false; };
  /** The ground a thing or a parked car covers where it belongs, as solid.js bodies: a crate as its box (its disc is wider than it is: who comes slowly would stop before they touch it, and never push it). null: a motorbike's narrow wheels and wide bar, a post (vehicle.js meets it). */
  const ground_ = (o) => { const { p, q } = o.home, F = o.K.foot; if (!F) return o.K.kind === "vehicle" ? o.discs(p, q).map(([x, y, r]) => ({ x, y, r })) : null; q0.fromArray(q); P.set(F[0], 0, F[1]).applyQuaternion(q0); const x = p[0] + P.x, y = -p[2] - P.z; P.set(1, 0, 0).applyQuaternion(q0); return [{ x, y, h: Math.atan2(-P.z, P.x), L: 2 * F[2], W: 2 * F[3] }]; };
  /** Whatever brought it there (its turn, a blow, the last cm before a thing gives way): it ends no frame deeper in what still stands in its place than it was, but as far on its way as it may. */
  function keepOut(b, st) {
    const B = hullOf(st), near = [...bikes.values()].filter((o) => !o.moved && Math.hypot(o.h.p[0] - st.x, o.h.p[2] + st.y) < B[0] / 2 + 3).flatMap((o) => ground_(o) || []), deep = (q) => Math.max(0, ...near.map((o) => depth({ x: q[0], y: q[1], h: q[2], L: B[0], W: B[1] }, o))), to = [st.x, st.y, st.h], from = b.pose;
    if (near.length && from && Math.hypot(to[0] - from[0], to[1] - from[1]) < 2) { const turn = Math.atan2(Math.sin(to[2] - from[2]), Math.cos(to[2] - from[2])), may = Math.max(0.03, deep(from) + 1e-6), k = [1, 0.75, 0.5, 0.25, 0].find((q) => deep([from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q, from[2] + turn * q]) <= may) ?? 0;
      if (k < 1) { st.x = from[0] + (to[0] - from[0]) * k; st.y = from[1] + (to[1] - from[1]) * k; st.h = from[2] + turn * k; b.at = [st.x, -st.y]; } }
    b.pose = [st.x, st.y, st.h];
  }
  function boxOut(b, late) {
    const st = b.st; if (!b.met && b.from && into(st, b.at[0], -b.at[1], b.from[0], -b.from[1])) { st.x = b.from[0]; st.y = -b.from[1]; } // (its last step brought it to something that is pushed in the next: drawn before it)
    else if (!b.met && late > 1e-4 && into(st, st.x, st.y, b.at[0], -b.at[1])) { st.x = b.at[0]; st.y = -b.at[1]; }
    else if (b.met) {
      syncDriveVelocity(st); const deep = st === S.live?.car?.st ? S.live.car.deep : null, to = [[b.at[0] + b.want[0] * late, -b.at[1] - b.want[2] * late], [b.at[0], -b.at[1]], ...(b.last ? [[b.last[0], -b.last[1]]] : [])].find((q) => !deep?.(q[0], q[1], st.h)); if (to) [st.x, st.y] = to; const w = Math.max(-2, Math.min(2, b.d[2]));
      st.vx += b.d[0]; st.vy += b.d[1]; if (st.w != null) st.w += w; else st.yawRate = (st.yawRate || 0) + w;
      st.v = st.vx * Math.cos(st.h) + st.vy * Math.sin(st.h); st.mh = Math.hypot(st.vx, st.vy) > 0.15 ? Math.atan2(st.vy, st.vx) : st.h; st._syncV = st.v; st._syncMh = st.mh;
      if (late > 1e-4 && into(st, st.x, st.y, b.at[0], -b.at[1]) && !deep?.(b.at[0], -b.at[1], st.h)) { st.x = b.at[0]; st.y = -b.at[1]; }
    } else b.at = [st.x - b.want[0] * late, -st.y - b.want[2] * late];
    keepOut(b, st); b.last = [st.x, -st.y];
  }
  /** One that slides without its rider never ends a frame in the player's (the last cm, drawn ahead of the step). */
  function aside(st) {
    const c = S.live?.car?.st, box = (q) => ({ x: q.x, y: q.y, h: q.h, L: hullOf(q)[0], W: hullOf(q)[1] }), k = c && c !== st && BODY[c.kind] && boxContact(box(st), box(c)); if (!(k?.depth > 0.02)) return;
    const w = hullOf(c)[1], C = Math.cos(c.h), D = Math.sin(c.h), at = (st.x - c.x) * -D + (st.y - c.y) * C, over = (Math.hypot(...hullOf(st).slice(0, 2)) + w) / 2, side = (e) => [-D * (e * over - at), C * (e * over - at)];
    for (const [x, y] of [[k.nx * k.depth, k.ny * k.depth], side(at < 0 ? -1 : 1), side(at < 0 ? 1 : -1)]) if (!W.solidStill(st.x + x, st.y + y, 0.3)) { st.x += x; st.y += y; return; }
    const x = c.x - k.nx * k.depth, y = c.y - k.ny * k.depth; if (!S.live.car.deep?.(x, y, c.h)) { c.x = x; c.y = y; c.v = c.vx = c.vy = c._syncV = 0; } // (it cannot give way: the vehicle stands)
  }
  const wheels = (kind) => BODY[kind] && kind !== "xuong" && kind !== "boat_motor";
  function ridesIn(dt, px, pz, late) {
    for (const b of boxes.values()) b.seen = false;
    const c = S.live?.car; if (c && wheels(c.st.kind)) boxIn("own", c.st, dt, true);
    for (const p of S.live?.parked || []) if (p.loose && wheels(p.kind) && Math.hypot(p.x - px, -p.y - pz) < LV.radius && !seize(p)) boxIn(p, p, dt, false);
    for (const [k, b] of boxes) if (!b.seen) { E.drop(b.h); boxes.delete(k); }
    passers(dt, px, pz, late);
  }
  /** Who drives, sails or grazes by itself (world.js bodies) is hard for what is loose near it: a box that goes its own way. */
  const passing = new Map();
  function passers(dt, px, pz, late) {
    for (const b of passing.values()) b.seen = false;
    const A = W.bodies ? [...bikes.values()].filter((b) => b.awake && !b.heap) : [];
    if (A.length) for (const m of W.bodies(px, -pz, LV.radius)) {
      if (m.L == null || m.L < 1.2 || m.cls === "parked" || !A.some((b) => Math.hypot(b.h.p[0] - m.x, b.h.p[2] + m.y) < m.L / 2 + 2)) continue;
      const H = m.z1 - m.z0, y = W.surface(m.x, m.y) + m.z0 + 0.15 + (H - 0.15) / 2, n = `pass ${m.L.toFixed(1)} ${m.W.toFixed(1)} ${H.toFixed(1)}`; let b = passing.get(m.id);
      if (!b || b.n !== n) { if (b) E.drop(b.h); passing.set(m.id, (b = { n, at: [m.x, m.y], h: E.make({ shape: E.shape(n, [{ box: [m.L / 2, (H - 0.15) / 2, m.W / 2] }]), kg: 2e4, p: [m.x, y, -m.y], upright: "turns", friction: 0.25, solid: true }) })); }
      const f = Math.hypot(m.x - b.at[0], m.y - b.at[1]) > 3, v = f ? [0, 0, 0] : [(m.x - b.at[0]) / dt, 0, -(m.y - b.at[1]) / dt]; const at = [b.at[0] - v[0] * late, b.at[1] + v[2] * late]; b.at = [m.x, m.y]; b.seen = true; E.place(b.h, f ? [m.x, y, -m.y] : [at[0], y, -at[1]], [0, Math.sin(m.h / 2), 0, Math.cos(m.h / 2)], v, [0, 0, 0]);
    }
    for (const [k, b] of passing) if (!b.seen) { E.drop(b.h); passing.delete(k); }
  }

  /** What is only pressed and hardly moves any more comes to rest, all of it at once. */
  let calmT = 0;
  function calm(dt) {
    const M = [...bikes.values()].filter((b) => !b.heap && E.active(b.h)), own = [...boxes.values()]; if (!M.length) { calmT = 0; return; }
    const slow = (h) => Math.hypot(...E.velocity(h)) < 0.05 && Math.hypot(...E.spin(h)) < 0.12;
    calmT = own.every((b) => b.rest > 0.3) && (!man.h || man.rest > 0.3 || !man.blocked) && M.every((b) => slow(b.h)) ? calmT + dt : 0;
    if (calmT > 1) { for (const b of [...M, ...own]) E.sleep(b.h); calmT = 0; }
  }

  /** (A closed vehicle floats until it is full.) What lies in water is carried by it (its weight against that of the water it takes the place of) and slowed; where it hardly moves it rests. */
  function afloat(b, dt) {
    const l = b.sea; if (l == null || b.h.p[1] > l) { b.dry = true; return; } if (b.dry) { b.dry = false; const u = Math.abs(E.velocity(b.h)[1]); if (u > 1) W.splash?.(b.h.p[0], -b.h.p[2], (u / 3) * (b.h.kg > 400 ? 2 : 1)); } const shut = b.K.kind === "vehicle", k = Math.min(1, (l - b.h.p[1]) / (shut ? D.water.deep : 0.3)), full = shut ? (b.full = Math.min(1, (b.full || 0) + (k * dt) / D.water.fill)) : 1, v = E.velocity(b.h), f = Math.exp(-D.water.drag * k * dt);
    E.setVelocity(b.h, [v[0] * f, v[1] * f + 9.81 * (1.6 + (Math.min(1.6, 1000 / b.K.density) - 1.6) * full) * k * dt, v[2] * f]); const w = E.spin(b.h); E.setSpin(b.h, w.map((c) => c * f)); if (full < 1) { b.stir = now; E.wake(b.h); } /* (it is filling: not at rest yet) */ b.wet = full === 1 && Math.hypot(...v) < 0.2 ? (b.wet || 0) + dt : 0; if (b.wet > 2) { b.wet = 0; E.sleep(b.h); }
  }

  // --- who is thrown falls with their joints (doll.js) ----------------------------------------------------------------
  const dolls = new Map(); // the game's body of someone thrown (social/combat.js) → its doll
  function fall(body, ch, { npc = null, seat = false } = {}) {
    if (!body?.active || dolls.has(body) || !ch?.object || [...dolls.values()].filter((o) => !o.out).length > 5) return; const g = W.surface(body.x, body.y), k = Math.hypot(body.vx, body.vy), s = k > 0.1 ? (body.over ?? Math.min(4, k * 0.4)) / k : 0;
    // who sat behind: held up by the back before him he dropped as he sat, bolt upright; he goes over on a side of his own, clear of the rider, with loose arms and legs
    const sd = npc?.sits?.i > 0 && k > 0.1 && !body.lean ? (npc.sits.i % 2 ? 1 : -1) / k : 0, [X, Z] = [body.vx * sd, -body.vy * sd];
    const doll = createDoll(E, ch.object, [body.vx - Z * 1.2, Math.min(3.5, body.vz), -body.vy + X * 1.2], body.lean ? [0, 0, 0] : [-body.vy * s + X * 5, 0, -body.vx * s + Z * 5], g, !seat ? null : npc?.sat && ch.name === npc.sat.clip ? true /* (as he sits there: a guessed seat was 0.1 m lower, in his own bike) */ : g + Math.max(0.75, body.z), body.lean && k > 0.1 ? [body.vx / k, -body.vy / k, body.lean] : null, sd ? 3 : 0); if (!doll) return;
    const o = { doll, ch, npc, body, k: 1, out: false }; ch.doll = o.play = (keep) => doll.apply(o.k * o.k * (3 - 2 * o.k), keep); dolls.set(body, o);
  }
  function fallen(dt) {
    { const b = S.livingData?.playerRagdoll; fall(b, S.me?.userData?.char, { seat: !!b?.seat }); }
    for (const [b, o] of dolls) {
      const { doll, ch, npc } = o;
      if (o.out) { const v = (npc || S.livingData)?.vitals, u = ch.layer?.s; if (o.pose && u?.doll === o.pose && u.getupW > 0 && u.plan) o.k = 0; /* (the rise itself begins from how they lie: pose.js) */ else if (!(v && /knockdown|ko/.test(v.state))) o.k -= dt / 0.5; /* (they lie as they fell until they get up) */ if (o.k <= 0 || npc && !S.livingData?.world?.npcs?.has(npc.id)) { if (ch.doll === o.play) ch.doll = null; /* (the figure may be another's by now: chars.js release) */ doll.drop(); dolls.delete(b); } continue; }
      doll.step(dt); doll.off(W.block, dt); const [x, hy, z] = doll.hips, bad = !Number.isFinite(x + z) || Math.hypot(x - b.x, -z - b.y) > 4;
      if (doll.still || bad || npc && !S.livingData?.world?.npcs?.has(npc.id) || npc?.swims || !b.active && !npc && S.livingData?.playerRagdoll !== b) { // it lies: the getting-up starts from there (pose.js)
        const { yaw, roll } = doll.lie(), s = ch.doll === o.play && ch.layer?.s; if (s) { s.fallW = 1; s.fallPitchDir = -1; s.fallRoll = roll; s.doll = o.pose = () => doll.apply(1, () => {}); } { const v = npc ? npc.vitals : S.livingData?.vitals; if (v) { v.hitDir = "front"; v.across = bad ? null : doll.over(W.surface); } } /* (measured from its back now, whatever threw it: rise.js) */
        Object.assign(b, { x, y: -z, z: 0, vx: 0, vy: 0, vz: 0, spinRate: 0, roll, targetRoll: roll, groundTimer: 1 }); if (bad) Object.assign(b, npc ? { x: npc.x, y: npc.y } : { x: S.px, y: S.py }); /* (each where they were: one of the street was set down in the player) */
        if (npc) { npc.x = b.x; npc.y = b.y; npc.yaw = yaw; npc.ragdollRoll = roll; } else { S.ph = S.face = Math.PI - yaw; if (S.livingData) S.livingData.settledRagdollRoll = roll; }
        if (bad) doll.drop(); else doll.rest(); o.out = true; continue; // (its limbs stay where they lie until it is up: who falls there falls on them, not into them)
      }
      const v = W.block.built(x, -z, 0.45) ? [0, 0, 0] : E.velocity(doll.L.hips) /* (at a wall that step would be refused, and he be left the step back, in it) */; Object.assign(b, { vx: v[0], vy: -v[2], vz: 0, z: 0, x: x - v[0] * dt, y: -z + v[2] * dt, active: true, groundTimer: 0 }); if (npc) { npc.x = x; npc.y = -z; } b.low = hy - 0.15; b.z = Math.max(0, b.low - 0.6 - W.surface(x, -z)); /* (low: how high he truly is; z: he, and the view, stay up while he falls off a quay) */ // (the game steps it once more this frame)
    }
  }

  // --- the people of the street --------------------------------------------------------------------------------------
  /** They see a vehicle or a falling motorbike come and get out of its way, then go back to what they did (world/startle.js);
   *  and they are bodies: nothing falls or rolls through them. M: the crowd's figures, placed for this frame (live.js). */
  const folk = new Map(), upright = E.shape("person", [{ rod: [0.6, 0.22] }]), childish = E.shape("child", [{ rod: [0.44, 0.2], at: [0, -0.2, 0] }]);
  function people(M, dt) {
    if (!on || !(dt > 0)) return; const T = [], seen = new Set(), stirs = [...bikes.values()].filter((b) => b.moved && b.awake); stats.fled ||= 0;
    for (const a of returns.asked.values()) { const d = Math.hypot(a.x - a.fx, a.y - a.fy), u = d > 0.01 ? [(a.x - a.fx) / d, (a.y - a.fy) / d] : [1, 0]; T.push({ x: a.x - u[0], y: a.y - u[1], vx: u[0] * 1.5, vy: u[1] * 1.5, L: 0.4, W: a.r }); } // (where something goes back to: they make room)
    for (const b of boxes.values()) { const [L, w] = hullOf(b.st); T.push({ x: b.st.x, y: b.st.y, vx: b.want[0], vy: -b.want[2], L: L / 2, W: w / 2 }); }
    for (const b of bikes.values()) if (b.awake && !b.heap) { const v = E.velocity(b.h), a = E.spin(b.h), k = Math.hypot(v[0], v[2]); if (k > 0.4 || Math.hypot(a[0], a[2]) > 0.8) T.push({ x: b.h.p[0], y: -b.h.p[2], vx: v[0], vy: -v[2], L: 0.9, W: 0.6 }); }
    let self = null; const apart = (x, y) => { if (!S.live?.car && (S.feetZ || 0) < 1.7 && Math.hypot(S.px - x, S.py - y) < 0.5) return false; /* (nor into the player on foot) */ for (const [n, o] of folk) if (n !== self && o.at && Math.hypot(o.at[0] - x, o.at[1] - y) < (folk.get(self)?.st?.mode === "home" ? 0.35 : 0.7)) return false; return true; }, free = (x, y) => apart(x, y) && !W.solidStill(x, y, 0.28) && ![...bikes.values()].some((b) => Math.hypot(b.h.p[0] - x, b.h.p[2] + y) < (b.K.reach || 0.4) + 0.25) && !inCar(x, y);
    const inCar = (x, y) => { let d = 0; for (const b of boxes.values()) if (Math.abs(b.st.x - x) < 8 && Math.abs(b.st.y - y) < 8) { const [L, w] = hullOf(b.st); d = Math.max(d, depth({ x: b.st.x, y: b.st.y, h: b.st.h, L, W: w }, { x, y, r: 0.22 })); } return d; };
    for (const m of M) {
      const d = Math.hypot(m.x - S.px, -m.z - S.py); if (d < 28 && m.living?.id && m.c) { const w = S.livingData?.world, b = w?.ragdolls.get(m.living.id); if (b) { const npc = w.npcs.get(m.living.id); fall(b, m.c, { npc, seat: npc?.sat?.left > -1 }); } }
      if (d < 28 && m.living?.id && !(m.warned > now)) { const q = threatOf(SHY.person, m.x, -m.z, T); if (q) { m.warned = now + 2; const v = Math.hypot(q.vx, q.vy), k = ((m.x - q.x) * q.vx + (-m.z - q.y) * q.vy) / v / v; S.livingData?.world?.bus?.emit({ type: "HORN", x: q.x + q.vx * k, y: q.y + q.vy * k, targetId: m.living.id, severity: 0.5 }, Date.now()); } } // (one of the living crowd steps aside by its own rules: away from the vehicle's path)
      if (d > 28 || m.living || m.priority) continue;
      let o = folk.get(m); if (!o) folk.set(m, o = { ph: (m.x * 7.3) % 6, st: null, h: null }); seen.add(m); self = m;
      const base = [m.x, -m.z, m.yaw - Math.PI / 2, m.speed || 0], was = o.st, upset = was ? [...bikes.values()].some((b) => b.moved && (Math.hypot(b.h.p[0] - base[0], b.h.p[2] + base[1]) < 1.5 || Math.hypot(b.home.p[0] - base[0], b.home.p[2] + base[1]) < 1.5)) : false; o.stay = upset || !!was && inCar(base[0], base[1]) > 0; const from = was ? [was.x, was.y] : [0, 0]; /* (nobody sits down again at a table that lies there) */ const r = react(o, "person", base, T, dt, free); if (o.st) { const d = inCar(r[0], r[1]); if (d > 0 && d > inCar(base[0] + from[0], base[1] + from[1])) { [o.st.x, o.st.y] = from; o.st.v = 0; r[0] = base[0] + from[0]; r[1] = base[1] + from[1]; r[3] = 0; } } /* (nor through a vehicle, running off or coming back: who sits at a table is in no free place and went wherever they liked) */ o.at = r; if (o.st && !was) { stats.fled++; o.clip = m.clip; } else if (was && !o.st) m.clip = o.clip;
      if (r !== base) { m.x = r[0]; m.z = -r[1]; m.y = W.surface(r[0], r[1]); m.yaw = r[2] + Math.PI / 2; m.speed = r[3]; m.clip = null; }
      if (d < 14 && o.st?.mode !== "go" && o.st?.mode !== "home" && stirs.some((b) => Math.hypot(b.h.p[0] - m.x, b.h.p[2] - m.z) < 4)) { /* (a body only for what comes at them: by themselves they knock nothing over, they walk round it) */ const p = [m.x, m.y + 0.85, m.z]; /* (who runs off or comes back picks their way between the things: they knock nothing over) */ if (!o.b || Math.hypot(p[0] - o.b.p[0], p[2] - o.b.p[2]) > 2) { if ([...bikes.values()].some((b) => b.moved && Math.hypot(b.h.p[0] - p[0], b.h.p[2] - p[2]) < (b.K.reach || 0.4) + 0.22)) { E.drop(o.b); o.b = null; continue; } } /* (never set down inside what lies there: it would fly) */ if (!o.b) o.b = E.make({ shape: m.char === "child" ? childish : upright, p, kinematic: true, friction: 0.4 }); else if (Math.hypot(p[0] - o.b.p[0], p[2] - o.b.p[2]) > 2) E.place(o.b, p, null, [0, 0, 0]); else if (Math.hypot(p[0] - o.b.p[0], p[1] - o.b.p[1], p[2] - o.b.p[2]) > 0.002) { E.carry(o.b, p, o.b.q, Math.max(dt, STEP)); o.go = true; } else if (o.go) { E.setVelocity(o.b, [0, 0, 0]); o.go = false; } }
      else if (o.b) { E.drop(o.b); o.b = null; }
    }
    for (const [m, o] of folk) if (!seen.has(m)) { E.drop(o.b); folk.delete(m); }
    bystanders(M, dt);
  }
  /** Who stands or walks within reach of somebody falling is a body to them too, the player as well, and so is every vehicle there, theirs too, as it leans, falls or lies: they fall against them, not through them (one lay with his chest in the saddle of a scooter and got up out of it). */
  const near = new Map();
  function bystanders(M, dt) {
    const down = [...dolls.values()].filter((o) => !o.out), w = S.livingData?.world, keep = new Set(), d = S.livingData;
    const put = (m, x, y, z, small) => { if (!down.some((o) => Math.hypot(o.doll.hips[0] - x, o.doll.hips[2] - z) < 2.5)) return; keep.add(m); const p = [x, y + 0.85, z], h = near.get(m); if (!h) near.set(m, E.make({ shape: small ? childish : upright, p, kinematic: true, friction: 0.4 })); else E.carry(h, p, h.q, Math.max(dt, STEP)); };
    if (down.length) { for (const m of M) { const n = m.living?.id && w?.npcs.get(m.living.id); if (!folk.get(m)?.b && !(n && (n.vitals.state !== "ok" || n.inVehicleId || w.ragdolls.has(n.id)))) put(m, m.x, m.y, m.z, m.char === "child"); } if (!S.live?.car && !d?.playerRagdoll?.active && d?.vitals?.state === "ok") put(S, S.px, W.surface(S.px, S.py), -S.py); }
    for (const t of down.length && S.live?.struckBy?.(down[0].doll.hips[0], -down[0].doll.hips[2], 6) || []) { // (two that fall lie within a few metres; ponytail: level as the ground at its middle is, not along a slope)
      const p = t.id.startsWith("t_") ? null : S.live.parked.find((q) => q.id === t.id), two = t.L < 2.3, fall = (two && p?.fall) || 0; if (p?.pose || p?.hand /* (a body already; somebody holds it) */ || !down.some((o) => Math.hypot(o.doll.hips[0] - t.x, -o.doll.hips[2] - t.y) < t.L / 2 + 2)) continue;
      const m = p || t.id, was = near.get(m); if (!was && !two && down.some((o) => boxDist(t, o.doll.hips[0], -o.doll.hips[2]) < 0.05)) continue; /* (a car that ran into them: they go off it first) */ keep.add(m);
      const kind = p?.kind || "", at = [t.x, W.surface(t.x, t.y) + (fall ? lieUp(kind, fall) : 0), -t.y], q = q0.setFromAxisAngle(P.set(0, 1, 0), t.h + Math.PI / 2).multiply(q1.setFromAxisAngle(P.set(0, 0, 1), fall)).toArray();
      if (!was) near.set(m, E.make({ shape: E.shape(`met ${[t.L, t.W, t.H].map((v) => v.toFixed(2))}`, two ? rideParts(t.L, t.W, t.H, t.W < 0.6) : [{ box: [t.W / 2, t.H * 0.29, t.L / 2], at: [0, 0.2 + t.H * 0.29, 0] }, { box: [t.W * 0.42, t.H * 0.2, t.L * 0.3], at: [0, t.H * 0.8, -t.L * 0.05] }]), p: at, q, kinematic: true, vehicle: true, friction: 0.4 })); else if (Math.hypot(at[0] - was.p[0], at[2] - was.p[2]) > 2) E.place(was, at, q, [0, 0, 0]); else E.carry(was, at, q, Math.max(dt, STEP));
    }
    for (const [m, h] of near) if (!keep.has(m)) { E.drop(h); near.delete(m); }
  }

  /** What stands rooted at (x, y), struck by a = {kind, m} at v m/s along dir (around.js fixtures): → {own, keeps, bend, down} (blow.js meetRooted), or null: nothing there. */
  function meetPost(x, y, a, v, dir) {
    const r = rooted?.meet(x, y, a, v); if (!r) return null; const b = bikes.get(r.q); if (!b || !r.bend) return r;
    if (!r.down) { const at = b.bend ? b.bend.now : 0; b.bend = { axis: [-dir[1], 0, -dir[0]], from: at, to: r.bend, now: at, t: 0 }; b.free = () => { b.t = 0; b.stir = now; }; E.hold(b.h, true); returns.touch(b); return r; }
    const q = squares.get(`${Math.floor(b.home.p[0] / SQ)}|${Math.floor(b.home.p[2] / SQ)}`); if (b.bend) { b.bend = null; E.hold(b.h, false, true); }
    if (q?.rods) q.rods = q.rods.filter((d) => { const t = Math.hypot(d[0] - b.home.p[0], d[1] + b.home.p[2]) < 0.3; if (t) E.drop(d[2]); return !t; });
    const j = Math.min(b.h.kg * v, a.m * v * 0.5, a.kind ? Infinity : b.h.kg * 10) * 0.6 /* (a.kind null: a hand's blow, which breaks it off but does not carry a lamp post a hundred metres) */, [x0, y0, z0] = b.home.p; unhinge(b);
    if (b.K.kind !== "tree") { E.hit(b.h, [dir[0] * j, 0, -dir[1] * j], [x0, y0 + 0.5, z0]); E.setSpin(b.h, [-dir[1] * 0.7, 0, -dir[0] * 0.7]); return r; } // (a post's bolts shear: its foot goes with the bumper, its top goes over the way the blow went)
    const r0 = b.K.reach || 0.1, along = a.kind ? (r.keeps * v * a.m) / (a.m + b.h.kg) : 0; b.stump = E.make({ shape: E.shape("stump", [{ ball: 0.05 }]), p: [x0, y0 - 3, z0], kinematic: true }); b.along = [dir[0] * along, 0, -dir[1] * along]; // (under the ground: it holds, nothing meets it. A vehicle drives on: the foot goes before its bumper, on the ground)
    E.joint(b.stump, b.h, { pa: [0, 3 + r0, 0], pb: [0, r0, 0], cone: [1.5, 1.5], out: [0, 1, 0], up: true, twist: 0.2, tone: 0 });
    const w = Math.min(D.fell.most, Math.max(D.fell.least, (j * 0.5 * 3) / (b.h.kg * b.K.tall ** 2))); E.setVelocity(b.h, b.along); E.setSpin(b.h, [-dir[1] * w, 0, -dir[0] * w]); return r; // (about its foot, over the way the blow went; the wood holds until fellStep)
  }
  const unhinge = (b) => { if (b.stump) { E.drop(b.stump); b.stump = null; } };
  /** A felled one turns about its foot until it lies: flat, or held up by its boughs (torn while it falls, it would throw its foot up when the crown lands). */
  const fellStep = (b, h) => { if (!b.stump) return; const k = Math.hypot(...b.along), n = Math.max(0, k - D.fell.drag * h); if (k) { b.along = b.along.map((q) => (q * n) / k); E.setVelocity(b.stump, b.along); } const c = P.set(0, 1, 0).applyQuaternion(q0.fromArray(b.h.q)).y; if (b.heap || c < Math.cos(D.fell.flat) || (c < 0.7 && Math.hypot(...E.spin(b.h)) < 0.05)) unhinge(b); };
  /** Bends a post or a tree about its foot, quickly at first (0.4 s). */
  function bendStep(b, h) {
    const B = b.bend; if (B.t >= 0.4) return; B.t += h; const k = 1 - Math.max(0, 1 - B.t / 0.4) ** 2; B.now = B.from + (B.to - B.from) * k;
    E.carry(b.h, b.home.p, q0.setFromAxisAngle(P.fromArray(B.axis), B.now).multiply(q1.fromArray(b.home.q)).toArray(), h);
  }
  /** What the driven vehicle st meets that stands rooted, before its speed is settled (drive/vehicle.js give): e, the bump. */
  const wall = (o) => W.measured?.shops?.strike(o, D.materials, { kept: W.kept, surface: W.surface }) || breach?.strike(o);
  function give(st, e) {
    const L = (hullOf(st)?.[0] || 2) / 2, m = (VEHICLE_SPECS[st.kind]?.mass || TRAFFIC_KG[st.kind] || 1200) + (TWO_WHEELS.has(st.kind) ? RIDER_KG : 0), dir = [-e.wnx, -e.wny], v = e.normalSpeed, r = meetPost(st.x - e.wnx * L, st.y - e.wny * L, { kind: st.kind, m }, v, dir);
    if (!r && !st.z) wall({ wide: 0.8, p: [st.x, st.y, W.surface(st.x, st.y) + 0.7], dir: [...dir, 0], J: (m * v * v) / 2, r: L + 1.5, share: D.breach.car }); return r; // (a wall: the vehicle stops at it all the same)
  }

  // --- the rider's own two-wheeler: its grip --------------------------------------------------------------------------
  let watch = null, watched = null;
  /** After the vehicle's step (feature hook `drive`): when it goes from under its rider, the event the crash code acts on (features/living.js). */
  const mu = () => (W.weather().rain > 0.2 ? D.ground.wet : D.ground.friction);
  function drive(ev, dt) {
    const c = S.live?.car, st = c?.st;
    if (!st || !TWO_WHEELS.has(st.kind) || !(dt > 0)) { watch = null; return; }
    if (!watch || watched !== c) { watch = watchRide(D.ride); watched = c; }
    if (ev.some((e) => e.bailOut)) return;
    const why = watch.step(st, dt, mu(), (x, y) => W.surface(x, y), VEHICLE_SPECS[st.kind]?.wb); if (!why) return;
    watch = null; syncDriveVelocity(st);
    ev.push({ type: "impact", vehDmg: 0, speed: Math.abs(st.v), msg: why === "kerb" ? t("The wheel caught the kerb!") : W.weather().rain > 0.2 ? t("The wheel slipped on the wet road!") : t("The wheel slipped: too sharp a turn!"),
      bailOut: { ejected: true, cause: why, vx: st.vx * 0.75, vy: st.vy * 0.75, vz: 0, lean: st.lean || (st.yawRate > 0 ? -0.3 : 0.3), spinRate: 2, riderDamage: D.ride.damage, hatOff: true } });
  }

  // --- each frame ---------------------------------------------------------------------------------------------------
  let on = false, whole = false /* every square round the player is laid */, now = 0, laidT = 0, acc = 0, last = null; const R = D.rewind;
  /** One step of 1/60 s, whatever the frame's length (few frames a second: more steps a frame; many: none in some): the same push ends the same way on every computer. */
  function tick(want) {
    if (want) walkStep(want, STEP); for (const b of boxes.values()) { mirrors(b, STEP); boxStep(b, STEP); } for (const b of bikes.values()) { fellStep(b, STEP); tugStep(b); if (b.bend && !b.heap) bendStep(b, STEP); }
    E.step(STEP); now += STEP; stats.steps++; calm(STEP);
    if (want) walkMet(want, STEP); for (const b of boxes.values()) boxMet(b, STEP);
    for (const b of bikes.values()) {
      if (b.heap) continue; // (on its way back)
      if (!E.active(b.h)) {
        if (!b.moved && b.jog) { b.jog = false; E.place(b.h, b.home.p, b.home.q, [0, 0, 0], [0, 0, 0], false); } // (jogged by a hair, never seen: it stands exactly where it did)
        if (b.awake) { b.awake = false; b.show = settled = true; b.way?.add(now, b.h.p, b.h.q, true); } continue;
      }
      E.read(b.h); afloat(b, STEP); const p = b.h.p, H = b.home, off = Math.hypot(p[0] - H.p[0], p[1] - H.p[1], p[2] - H.p[2]), turn = 1 - Math.abs(b.h.q.reduce((s, v, i) => s + v * H.q[i], 0));
      b.jog = !b.moved; if (!b.moved && (off > 0.015 || turn > 4e-5)) { if (!sets(b)) continue; if (heard.size) b.tell = { at: now + TELL, by: cause(b) }; b.hand = null; }
      if (!b.moved) continue; if (b.src.tipped && !b.q.felled && 1 - 2 * (b.h.q[0] ** 2 + b.h.q[2] ** 2) < 0.9) { const s = b.src.tipped(b.q); if (s) E.reshape(b.h, E.shape(s.key, s.parts, s.com)); }
      b.way.add(now, p, b.h.q); if (Math.hypot(...E.velocity(b.h)) > 0.2 || Math.hypot(...E.spin(b.h)) > 0.6) b.stir = now; b.show = b.awake = true;
    }
  }
  /** A body leaves its place: from now on it is drawn where it is. → false: nothing to draw. */
  function sets(b) {
    b.moved = true; b.way = track(now - STEP, b.home.p, b.home.q, R.rate, R.samples); b.body = b.mesh = b.src.body(b.q); if (!b.mesh) { release(b, false); return false; }
    b.mesh.userData.body = true; b.mesh.position.fromArray(b.h.p); b.mesh.quaternion.fromArray(b.h.q); W.scene.add(b.mesh); b.src.take(b.q); b.src.moved?.(b.q, b.mesh); returns.join(b); b.stir = now; return true;
  }
  /** A two-wheeler that was knocked over (live.js setLoose) falls as what it is, wheels, body and bars, on whatever lies there. As a flat box that tips over it lay in the other one (clip 64). → true: it is a body now */
  function seize(p) {
    const L = S.live, src = sources.find((s) => s.kerb); if (!src || !TWO_WHEELS.has(p.kind) || !laid(p.x, -p.y) || !L.drawn?.(p)) return false; const old = bikes.get(p); if (old) release(old, false);
    fresh = false; src.stand(p); const b = bikes.get(p); if (!b) return false;
    const c = Math.cos(p.h), s = Math.sin(p.h), r = Math.sign(p.fallTo || 0) * Math.max(1.8, Math.abs(p.fallV || 0)), v = 0.5 * r; // (rad/s it tips at, and what that gives its middle)
    E.setVelocity(b.h, [(p.vx || 0) + s * v, 0, -(p.vy || 0) + c * v]); E.setSpin(b.h, [c * r, p.w || 0, -s * r]); E.wake(b.h);
    if (!sets(b)) return false; b.born = now; b.awake = b.show = true; b.ready = () => { if (!owned(p)) return true; if (unable(p)) b.born = now; return now - b.born > R.latest; }; // (its people lift it: time leaves it alone)
    Object.assign(p, { felled: true, loose: false, fall: 0, fallTo: 0, fallV: 0, vx: 0, vy: 0, w: 0 }); return true;
  }
  /** The vehicle p (a row of live.parked, standing where it left the edge) goes on through the air as a body, two wheels or four: v [m/s, scene axes, y up], z m over the surface there; at [x, y]: it is already that far on. → true: it has its body, false: nothing was changed. */
  function launch(p, { v = [0, 0, 0], spin = [0, 0, 0], z = 0, at = null } = {}) {
    const src = sources.find((s) => s.kerb); if (!src || !laid(p.x, -p.y) || !S.live.drawn?.(p) || !BODY[p.kind]) return false; const was = p.loose, old = bikes.get(p); if (old) release(old, false);
    fresh = false; p.loose = TWO_WHEELS.has(p.kind); src.stand(p); const b = bikes.get(p); if (!b) { p.loose = was; return false; }
    E.place(b.h, [b.h.p[0] + (at ? at[0] - p.x : 0), b.h.p[1] + z, b.h.p[2] - (at ? at[1] - p.y : 0)], b.h.q, v, spin, true); Object.assign(p, { loose: false, fall: 0, fallTo: 0, fallV: 0, vx: 0, vy: 0, w: 0 }); if (!sets(b)) return false;
    b.q.felled = TWO_WHEELS.has(p.kind); b.born = now; b.awake = b.show = true; return true;
  }
  /** Whoever lifts p pulls it (dx, dy: which way, unit) off what it lies on, 0.6 m/s; null: they let go. → is it at rest? */
  function tug(p, d, to = null) {
    const b = bikes.get(p); if (!b || b.heap) return false; if (!d) { if (b.tug) { b.tug = null; E.setVelocity(b.h, [0, 0, 0]); } return !b.awake; }
    b.tug = { d, to, till: now + 0.15, from: b.tug?.from || [...b.h.p], low: Math.min(b.tug?.low ?? Infinity, b.h.p[1]), t: b.tug?.t ?? now, turn: b.tug?.turn || 0 }; b.stir = now; b.awake = true; E.wake(b.h); return false;
  }
  /** The pull, in every step (once a picture, a slow computer pulled less). Hooked on something, not 15 cm on in a second: they try another way, first straight to themselves (to), where it is free. */
  function tugStep(b) {
    const g = b.tug, p = b.h.p; if (!g || b.heap || now > g.till) return;
    if (now - g.t > 1) { if (Math.hypot(p[0] - g.from[0], p[2] - g.from[2]) < 0.15) g.turn++; g.from = [...p]; g.t = now; }
    const i = g.turn % 5, d = (i & 1 && g.to) || g.d, a = [0, 0, 1, 0, -1][i], c = Math.cos(a), s = Math.sin(a); E.setVelocity(b.h, [(d[0] * c - d[1] * s) * 0.6, p[1] < g.low + 0.15 ? Math.max(E.velocity(b.h)[1], 0.25) : Math.min(E.velocity(b.h)[1], 0) /* (a hand's breadth clear of what it lies on: hooked for three seconds it had floated 0.5 m up, and over whoever pulled it) */, -(d[0] * s + d[1] * c) * 0.6]);
  }
  /** What falls or flies into the traffic strikes it (what stands parked is a body of its own): the energy of the one against the other goes into the vehicle by the one table (live.js struckBy, drive/dents.js), and it leaves the traffic. */
  function strikes(dt) {
    let ev = null;
    for (const b of bikes.values()) {
      if (!b.moved || !b.awake || b.heap || b.h.kg < 5) { b.was = b.met = null; continue; }
      const p = b.h.p, k = P.set(0, 1, 0).applyQuaternion(q0.fromArray(b.h.q)).y, L = b.discs(p, b.h.q).map(([x, y, r], i) => [x, y, r, p[1] + (b.K.tall ? k * i : 0)]), was = b.was; b.was = L;
      if (was?.length !== L.length) continue;
      const T = L.map((q, i) => [q, (q[0] - was[i][0]) / dt, (q[1] - was[i][1]) / dt, (q[3] - was[i][3]) / dt]).filter(([q, u, v, w]) => Math.hypot(u, v, w) > 1 && q[3] < surface(q[0], -q[1]) + 4); if (!T.length) continue;
      for (const t of S.live?.struckBy?.(L[0][0], L[0][1], (b.K.tall || 0) + 1) || []) if (t.id.startsWith("t_") && !b.met?.has(t.id)) {
        const c = Math.cos(t.h), s = Math.sin(t.h); let top = null;
        for (const [q, u, v, w] of T) { const dx = q[0] - t.x, dy = q[1] - t.y; if (Math.abs(dx * c + dy * s) > t.L / 2 + q[2] + 0.2 || Math.abs(dy * c - dx * s) > t.W / 2 + q[2] || q[3] - q[2] > surface(t.x, -t.y) + t.H) continue; const a = u - t.vx, e = v - t.vy, V = Math.hypot(a, e, w); if (!top || V > top.V) top = { V, a, e, q }; }
        if (!top) continue; const J = (b.h.kg / (b.K.tall ? 3 : 1)) * top.V ** 2 / 2, n = [top.a / top.V, top.e / top.V]; if (Math.hypot(...n) < 0.05) n[0] = 0.05; // (a third: a pole that turns about its foot; n: what goes down does not push it along)
        returns.touch(b); (b.met ||= new Set()).add(t.id); t.hit(J, n, [top.q[0], top.q[1]], (ev ||= []), b.h.kg >= 60); stats.struck = (stats.struck || 0) + 1;
      }
    }
    if (ev?.length) S.hooks?.("blown", ev);
  }
  let settled = false; const turned = new Quaternion();
  function step(dt) {
    if (!(dt > 0)) return;
    const t0 = performance.now(), px = S.px, pz = -S.py; dt = Math.min(dt, 0.1); // (a very long frame is not made up for)
    whole = lay(px, pz, Math.max(still > 0 ? 8 : 1, Math.min(30, (t0 - (laidT || t0)) * 0.05))); laidT = t0; const ridden = S.live?.car || null; if ((scanT -= dt) < 0 || still > 0 || anew || ridden !== rode) { rode = ridden; scanT = 0.25; scan(px, pz); } fresh1(); // (the ground: a twentieth of the time that passes, at least 1 ms a frame, so that few frames a second do not leave one without it)
    const ready = laid(px, pz); if (ready !== on) { on = ready; W.setLoose(on ? { gone, standing, under: flownOver, has: (k, d) => OWN.has(k) && (!d || !ROWS.has(k) || bodied(d)) } : null); }
    if (on) {
      const n = Math.floor((acc + dt) / STEP + 1e-6), late = Math.max(0, acc + dt - n * STEP), want = walkIn(W.surface(S.px, S.py) + (S.feetZ < 0.5 ? S.feetZ : 0) /* (up on a sill) */, last ? (px - last[0]) / dt : 0, last ? (pz - last[1]) / dt : 0); ridesIn(dt, px, pz, late); settled = false; acc = late; // (late: s the bodies are behind the picture)
      for (let i = 0; i < n; i++) tick(want);
      if (want) { walkOut(want, late); offBars(); } for (const b of boxes.values()) boxOut(b, late); for (const b of boxes.values()) aside(b.st);
      free(dt); fallen(dt); treads(dt); last = [S.px, -S.py];
      for (const b of bikes.values()) if (b.moved && !b.heap) {
        if (b.awake) { if (b.h.p[1] < surface(b.h.p[0], b.h.p[2]) - D.water.depth - 2) { home(b); continue; } b.sea = W.water?.(b.h.p[0], -b.h.p[2]) ?? null; } // (under the ground, however it got there)
        b.t = b.still() ? b.t + dt : 0; if (b.tell && (now >= b.tell.at || !b.awake)) tell(b); if (!b.show) continue; b.show = false; b.mesh.position.fromArray(b.h.p); b.mesh.quaternion.fromArray(b.h.q);
        if (b.awake && late > 1e-4) { const v = E.velocity(b.h), w = E.spin(b.h); P.fromArray(v); b.mesh.position.addScaledVector(P, late); const a = Math.hypot(...w); if (a > 0.01) b.mesh.quaternion.premultiply(turned.setFromAxisAngle(P.set(w[0] / a, w[1] / a, w[2] / a), a * late)); b.show = true; } // (drawn as far as it has got by now)
      }
      if (settled) ground(); strikes(dt); breach?.step(dt); const shops = W.measured?.shops; if (shops?.broken.size) shops.step(dt, D.rewind.after, !returns.his(), inShop); if (breach && (shops?.ways.length || rooms.size)) shopRooms(shops?.ways || []);
      others(now, dt); returns.step(dt, now); for (const b of bikes.values()) if (b.mesh && b.moved) b.src.follow?.(b.q, b.mesh); fx?.step(dt);
    } else { last = null; for (const b of boxes.values()) b.last = null; } // (no speed is made of the way it went meanwhile)
    const ms = performance.now() - t0; stats.ms += (ms - stats.ms) * 0.05; stats.maxMs = Math.max(stats.maxMs, ms); stats.squares = squares.size;
  }
  // --- time runs backwards (returns.js, rewind.js) --------------------------------------------------------------------
  const unseen = (p) => { const d = Math.hypot(p[0] - S.px, p[2] + S.py); return d > K.back_far && !inView(p) || d > LV.radius * 3; };
  const crew = { at: -1, list: [] }, OVER = 1.5; // who is about, asked once a step; m before somebody a thing begins to rise
  const returns = createReturns(R, (x, y, r, fx, fy, list) => {
    const near = (X, Y, d) => { const e = Math.hypot(X - x, Y - y); return e < d && e < Math.hypot(X - fx, Y - fy) - 1e-3; };
    for (const c of boxes.values()) { const v = Math.hypot(c.want?.[0] || 0, c.want?.[2] || 0); if (!list.some((b) => b.o === c.st) && meetsCar(c.st, hullOf(c.st) || [2, 1], v, x, y, r, fx, fy)) return v > 0.3 ? "vehicle" : "person"; }
    // (the people of the street are bodies: nothing went through them on its way out, so only one who has come nearer since is in its way: the last cm count, not a berth; a vehicle at the kerb that nothing moved stood there on the way out too: only one the player left there since counts)
    return !S.live?.car && near(S.px, S.py, r + (lying() ? 1 : 0.5)) || W.bodyAt(x, y, r - 0.22, fx, fy, (b) => b.cls !== "parked" || b.mine && !list.some((e) => e.v && e.o.id === b.id)) ? "person" : null;
  }, unseen, (D, Y, from = OVER) => {
    if (crew.at !== now) { crew.at = now; const c = S.live?.car?.st, B = c && hullOf(c); crew.list = (W.bodies?.(S.px, S.py, 60) || []).filter((b) => b.cls !== "barrier" && (b.cls !== "parked" || b.mine && ![...bikes.values()].some((o) => o.moved && o.q.id === b.id))); crew.list.push(B ? { x: c.x, y: c.y, h: c.h, L: B[0], W: B[1], z1: Math.max(1.9, B[2] || 0) } : { x: S.px, y: S.py, r: lying() ? 0.9 : 0.35, z0: S.feetZ || 0, z1: (S.feetZ || 0) + 1.8 }); }
    let u = 0; for (const b of crew.list) for (const [x, y, r] of D) {
      const dx = x - b.x, dy = y - b.y; if (Math.abs(dx) > 14 || Math.abs(dy) > 14) continue; const c = Math.cos(b.h || 0), s = Math.sin(b.h || 0);
      const gap = (b.r != null ? Math.hypot(dx, dy) - b.r : Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - b.L / 2), Math.max(0, Math.abs(dy * c - dx * s) - b.W / 2))) - r, k = Math.min(1, Math.max(0, 1 - gap / from)); if (!k) continue;
      const h = Y == null || !(b.z0 > 1) ? 0 : Y - surface(D[0][0], -D[0][1]), up = b.z0 > 1 ? Math.max(0, b.z1 + 0.15 - h) * Math.min(1, Math.max(0, h - b.z0 + 2.5)) : (b.z1 ?? 2) + 0.15; u = Math.max(u, up * k * k * (3 - 2 * k)); } // (z0 over 1 m: they fly or hang there: what goes along the ground passes under them, what is as high as they are goes over them)
    return u; // ponytail: what hangs over the street (an awning, a wire) is not asked for
  });
  const rewall = (x0, z0, x1, z1) => { if (making) making.old = true; /* (it may have asked before the hole was there: once more) */ for (const q of squares.values()) if ((q.i + 1) * SQ > x0 && q.i * SQ < x1 && (q.j + 1) * SQ > z0 && q.j * SQ < z1) for (const _ of walled(q, q.i * SQ, q.j * SQ)); };
  if (W.block?.house) {
    breach = createBreach({ W, E, D: D.breach, brick: D.materials.brick, S, returns, shops: () => W.measured?.shops,
      put: (q, src, key, parts, kg, reach) => seat(q, src, { ...KIND.rubble, reach }, { key, parts, com: [0, 0, 0], kg }, q.p, q.rot, `bit ${q.H.id} ${q.i}`) && bikes.get(q),
      rewall });
    sources.push(breach); W.setHoles?.(breach);
  }
  // the shops whose panes are broken (measured/shopfront.js): their rooms as bodies, the houses' walls open there
  const rooms = new Map(), inShop = (H) => breach?.held(H) || [...bikes.values()].some((b) => { if (!b.moved) return false; const x = b.h.p[0] - H.a[0], y = -b.h.p[2] - H.a[1], u = x * H.t[0] + y * H.t[1], n = x * H.n[0] + y * H.n[1]; return u > H.R.t0 - 0.3 && u < H.R.t1 + 0.3 && n < 0.3 && n > -H.R.depth - 0.3; });
  function shopRooms(ways) {
    for (const H of new Set([...rooms.keys(), ...ways])) {
      const on = ways.includes(H), was = rooms.get(H); if (on && was?.turn === H.turn) continue;
      if (!was) { const f = H.q.f, q = q0.setFromAxisAngle(Y, H.yaw).toArray(), O = f.p(H.c, 0, 0); rooms.set(H, { turn: H.turn, h: E.fixBoxes(W.measured.shops.boxes(H).map(([s, [u, y, d]]) => { const p = f.p(u, y, d); return [s, [p[0] - O[0], p[2] - O[2], O[1] - p[1]], q]; }), [O[0], O[2], -O[1]]) }); } else if (on) was.turn = H.turn; else { E.drop(was.h); rooms.delete(H); }
      const e = H.hw + H.R.depth + 1, x = H.a[0] + H.t[0] * H.c, y = H.a[1] + H.t[1] * H.c; rewall(x - e, -y - e, x + e, -y + e);
    }
  }
  const { loose, owned, unable, step: others } = createOthers(S, W, { ...R, far: K.back_far }, returns, unseen);
  /** A thing's middle: a body's own; a vehicle's track is kept in map metres, on the ground. */
  const mid = (b, p, out) => { if (b.v) { out[0] = p[0]; out[1] = W.surface(p[0], p[2]) + 0.6; out[2] = -p[2]; } else { out[0] = p[0]; out[1] = p[1] + (b.K?.kind === "motorbike" ? 0.55 : b.h ? 0.15 : 0); out[2] = p[2]; } return out; };
  const fx = W.camera && W.scene?.add && typeof document !== "undefined" && document.createElement ? createRewindFx(S, W, returns, mid, D.rewindfx, () => !!S.superhero || new URLSearchParams(location.search).get("rewind") === "full") : null;
  return {
    fx, step, tug, drive, people, ground: ground_, get breach() { return breach; }, waits, audit, launch, afloat, meetPost, give, struck, blow: ((strike) => (o) => { if ((o?.by ?? "hero") !== "fall") returns.hero(); /* (a bang, whoever made it, the hero or a tank that blows up: the street is calm R.hero s after the last one, as long as the people round it are afraid: social/stimulus.js; somebody who falls on a thing is no bang) */ const got = strike(o), met = o?.dir && wall(o); return met ? [...(got || []), met] : got; })(createBlow(S, W, E, { bikes, near: (x, y, r) => rooted?.near(x, y, r) || [], meetPost, touch: returns.touch, now: () => Date.now() })), heard, stats, E, bikes, man, returns, loose, dolls, data: D, spec, laid, home, sources, get lies() { return lying_(); }, get now() { return now; }, /** The friction of the ground just now. */ get mu() { return mu(); }, get squares() { return squares.size; }, get held() { return still > 0; }, /** The ground under the player stands: what is struck answers (ready: all the squares round him are laid too, which they never are on the move). */ get on() { return on; }, get ready() { return on && whole; }, get hands() { return man.hands; }, get share() { return man.h ? man.share : 1; },
    dispose() { breach?.dispose(); W.setHoles?.(null); fx?.dispose(); for (const o of dolls.values()) { o.ch.doll = null; o.doll.drop(); } dolls.clear(); for (const o of folk.values()) E.drop(o.b); folk.clear(); W.setLoose(null); occ?.set("physics", []); if (park) park.onMerge = null; if (small) small.onDrop = null; for (const b of [...bikes.values()]) release(b); boxes.clear(); E.dispose(); },
  };
}
