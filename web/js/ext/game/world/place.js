// Where the diorama's still things stand (no three.js; the validator runs it in node: tools/validate_world.mjs):
// street trees, power poles and lamps along the streets, trees in the parks, and the things in front of the shops.
// Rules: on the sidewalk side of a street, never on any carriageway (core/space.js clear: the drawn width of every
// road, not only the street a thing is planted along), never in a building or in water (lamps may stand on bridges).
import { pathOf, along } from "../logic.js";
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
