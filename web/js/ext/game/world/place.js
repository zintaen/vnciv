// Where the diorama's still things stand (no three.js; the validator runs it in node: tools/validate_world.mjs):
// street trees, power poles and lamps along the streets, trees in the parks, and the things in front of the shops.
// Rules: on the sidewalk side of a street, never on any carriageway (core/space.js clear: the drawn width of every
// road, not only the street a thing is planted along), never in a building or in water (lamps may stand on bridges).
import { pathOf, along, planCrowd } from "../logic.js";
import { rng } from "../../../core/util.js";
import { scatter } from "../geom.js";
import { widthOf } from "../../../core/space.js";

/** Kerb-side spots every `every` m along the rows of classes `cls`, on sides `side` (+1 right), `gap` m off the
 *  carriageway edge, the first `cap`; each must keep `r` m clear of every carriageway. fn(x, y, heading, side). */
export function streetSpots(rows, sp, { cls, every, side, cap, gap = 1.6, r = 0.3, dry = true, half }, fn) {
  let n = 0;
  const out = [0, 0, 0];
  for (const row of rows) {
    if (!cls.includes(row[0])) continue;
    const p = pathOf(row, 1), w = widthOf(row) / 2;
    for (let s = every / 2; s < p.len && n < cap; s += every) {
      along(p, s, out);
      for (const sd of side) {
        const x = out[0] + Math.sin(out[2]) * (w + gap) * sd, y = out[1] - Math.cos(out[2]) * (w + gap) * sd;
        if (Math.abs(x) > half - 4 || Math.abs(y) > half - 4 || sp.hit(x, y, 1.2) || sp.clear(x, y) < r || (dry && sp.wet(x, y))) continue;
        fn(x, y, out[2], sd); n++;
      }
    }
  }
  return n;
}

/** Street furniture of a scene: {trees: [[x, y, kind 0 bàng | 1 sao | 2 dầu]], poles: [[x, y, heading]], lamps:
 *  [[x, y, heading, side]]}. r: the scene's seeded rng (park trees first, then the street trees). */
export function furniture(C, rows, sp, r, phone = false) {
  const half = C.half_m, trees = [], poles = [], lamps = [];
  for (const [x, y] of scatter(C.parks || [], phone ? 300 : 180, phone ? 450 : 1400, r)) if (sp.clear(x, y) >= 0.4 && !sp.hit(x, y, 0.4) && !sp.wet(x, y)) trees.push([x, y, r() < 0.6 ? 2 : 0]);
  streetSpots(rows, sp, { cls: [1, 2, 3, 4], every: phone ? 24 : 16, side: [1, -1], cap: phone ? 700 : 2400, r: 0.4, half }, (x, y) => trees.push([x, y, r() < 0.45 ? 0 : r() < 0.6 ? 1 : 2]));
  streetSpots(rows, sp, { cls: [2, 3, 4], every: 32, side: [1], cap: phone ? 500 : 1600, r: 0.25, half }, (x, y, h) => poles.push([x, y, h]));
  streetSpots(rows, sp, { cls: [0, 1, 2], every: 38, side: [-1], cap: phone ? 300 : 900, r: 0.2, dry: false, half }, (x, y, h, sd) => lamps.push([x, y, h, sd]));
  return { trees, poles, lamps };
}

/** Footprint radius (m) of the shop-front things, for the clearance checks. */
export const FRONT_R = { pot_plant: 0.3, pot_tall: 0.3, sign_frame_v: 0.3, stall_cart: 0.9, stools_set: 0.8, stool_plastic: 0.25 };
/** The things in front of kit house o (geom.js buildings().kit): [[name, x, y, yaw, paint a?, paint b?]] on its
 *  sidewalk; hk(k, salt) the house's hash, P the paints. */
export function frontProps(o, sp, hk, P) {
  const res = [];
  const Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
  const mx = (o.ax + o.bx) / 2, my = (o.ay + o.by) / 2, ux = (o.bx - o.ax) / Lf, uy = (o.by - o.ay) / Lf, nx = fx, ny = -fz;
  const put = (name, a, out, yaw, pa, pb) => { const x = mx + ux * a + nx * out, y = my + uy * a + ny * out, rr = FRONT_R[name] || 0.3; if (sp.clear(x, y) >= rr && !sp.hit(x, y, rr * 0.8) && !sp.wet(x, y)) res.push([name, x, y, yaw, pa, pb]); };
  const side = hk(o.k, 114) % 2 ? 1 : -1, edge = Lf / 2 - 0.45;
  const v = hk(o.k, 110) % 100;
  if (v < 50) put(v < 34 ? "pot_plant" : "pot_tall", side * edge, 0.55, o.yaw + v, P.POTC[v % 6]);
  if (hk(o.k, 115) % 100 < 30) put("pot_plant", -side * edge, 0.5, o.yaw + 1.3, P.POTC[(v + 3) % 6]);
  if (hk(o.k, 111) % 100 < 32) put("sign_frame_v", -side * (edge - 0.1), 0.42, o.yaw, P.SIGNC[hk(o.k, 116) % 8]);
  const st = hk(o.k, 112) % 100;
  if (st < 11) { put("stall_cart", side * 0.4, 1.7, o.yaw + Math.PI / 2, o.awning); put("stools_set", -side * 1.3, 1.9, o.yaw, P.STOOLC[st % 4], P.STOOLC[(st + 1) % 4]); }
  else if (st < 24) for (let s = 0; s < 3; s++) put("stool_plastic", -side * (0.3 + s * 0.55), 1.0 + (s % 2) * 0.35, o.yaw + s, P.STOOLC[(st + s) % 4]);
  return res;
}
/** The house hash of the kit (stable per building index). */
export const hk = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;

/** A market's stalls: 8 around its point, 8 m out, each kept off carriageways, buildings and water (r 1.2 m). */
export function stalls(C, sp) {
  const out = [];
  (C.markets || []).forEach((m) => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283, x = m.x + Math.cos(a) * 8, y = m.y + Math.sin(a) * 8;
      if (sp.clear(x, y) >= 1.2 && !sp.hit(x, y, 1.0) && !sp.wet(x, y)) out.push([x, y, a, i]);
    }
  });
  return out;
}

// --- people and boats (the f(t) ones the 3D draws; the shared sim's vehicles are core/sim.js) ---------------------

/** Circling crowds at the markets and landmarks (logic.js planCrowd), less any whose loop (±15 %, checked every metre or so) touches a
 *  carriageway, a building or water. */
export function crowds(C, sp, phone = false) {
  const out = [];
  (C.markets || []).forEach((m, k) => out.push(...planCrowd(m.x, m.y, phone ? 8 : 14, 14, 100 + k)));
  for (const l of C.landmarks || []) out.push(...planCrowd(l.x, l.y, phone ? 4 : 8, 20, 300 + out.length));
  const ok = (o) => { const n = Math.ceil(o.rad * 7.3); for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832; for (const f of [0.85, 1, 1.15]) { const x = o.x + Math.cos(a) * o.rad * f, y = o.y + Math.sin(a) * o.rad * f; if (sp.wet(x, y) || sp.hit(x, y, 0.3) || sp.clear(x, y) < 0.3) return false; } } return true; };
  return out.filter(ok);
}

/** Up to n sidewalk walkers within R m of (x, y), back and forth on a stretch of a fitted street piece
 *  (world/streets.js) where it leaves `room` ≥ 1.2 m between the kerb and the houses: 0.3–1.2 m from the kerb, on the
 *  right of the way they walk (they cross at the stretch's ends), the stretch (15–80 m) clear of carriageways,
 *  buildings and water on both sides, checked every metre. Seeded. */
export function sidewalkWalkers(rows, sp, x, y, seed, n, R = 260) {
  const rr = rng(seed), out = [], q = [0, 0, 0];
  const near = rows.filter((row) => row[0] <= 4 && (row.room ?? 2) >= 1.2 && row.some((v, i) => i % 2 === 1 && Math.abs(v - x) < R && Math.abs(row[i + 1] - y) < R));
  if (!near.length) return out;
  for (let k = 0; k < n * 3 && out.length < n; k++) {
    const row = near[Math.floor(rr() * near.length)], p = pathOf(row, 1), room = Math.min(row.room ?? 2, 2.4);
    const lane = widthOf(row) / 2 + 0.3 + rr() * Math.min(0.9, room - 0.9), s0 = rr() * p.len, v = (rr() < 0.5 ? -1 : 1) * (1.0 + rr() * 0.6), ph = rr() * 6.283;
    const ok = (s) => { along(p, s, q); for (const sd of [1, -1]) { const wx = q[0] + Math.sin(q[2]) * lane * sd, wy = q[1] - Math.cos(q[2]) * lane * sd; if (sp.clear(wx, wy) < 0.25 || sp.hit(wx, wy, 0.3) || sp.wet(wx, wy)) return false; } return true; };
    if (!ok(s0) || Math.hypot(q[0] - x, q[1] - y) > R) continue;
    let a = s0, b = s0;
    while (a - 1 >= 0 && s0 - a < 40 && ok(a - 1)) a -= 1;
    while (b + 1 <= p.len && b - s0 < 40 && ok(b + 1)) b += 1;
    if (b - a < 15) continue;
    const st = [row[0]];
    for (let s = a; s <= b + 1e-6; s += 1) { along(p, s, q); st.push(q[0], q[1]); }
    const sp2 = pathOf(st, 1);
    out.push({ p: sp2, off: rr() * sp2.len, v, lane, ph });
  }
  return out;
}

/** River boats: along the rivers (C.rivers rows [width m, x0, y0, …]) on the runs longer than 200 m where the water
 *  is wide enough for a hull (wet at the centre line and 1.6 m to each side, checked every 10 m), up to 6 per run back
 *  and forth on the centre line (logic.js vehicleAt, lane 0). */
export function boatPlan(C, sp) {
  const out = [], q = [0, 0, 0];
  const ok = () => { for (const o of [0, 1.6, -1.6]) if (!sp.wet(q[0] + Math.sin(q[2]) * o, q[1] - Math.cos(q[2]) * o)) return false; return true; };
  const runs = [];
  for (const row of C.rivers || []) {
    const p = pathOf(row, 1);
    let run = null;
    for (let s = 0; s <= p.len; s += 10) {
      along(p, s, q);
      if (ok()) (run ||= [0]).push(q[0], q[1]);
      else { if (run) runs.push(run); run = null; }
    }
    if (run) runs.push(run);
  }
  runs.map((r) => pathOf(r, 1)).filter((p) => p.len > 200).forEach((p, k) => {
    const n = Math.min(6, Math.floor(p.len / 350));
    for (let i = 0; i < n; i++) out.push({ p, off: ((i + 0.5) / n) * p.len, v: (k + i) % 2 ? 2.4 : -2.4, lane: 0 });
  });
  return out;
}
