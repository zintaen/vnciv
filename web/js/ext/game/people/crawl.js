// Out of a vehicle that lies on its side or its roof: off the seat inside it, through a window on the belly, clear of it on hands and knees, and up on the
// feet: one movement, from the very pose they sat in (`from`, the bones as they were: pose.js poseMount brings them out of it).
// The frame: its middle on the ground under the hips in the seat, z the way out, x to their left, y up (people/mount.js, m). Order and times are ours, by eye.
import { Mount, track } from "./mount.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
const TURN = 1.1, UP = 1.7, BELLY = 0.42, KNEES = 0.6, STEP = 0.36, TOES = 1.3; // s: they let themselves down and turn round to the window; onto the feet; m/s on the belly and on hands and knees; m one hand goes ahead; rad the soles stand up behind them, toes on the road (pose.js: flat soles lifted the hips by half a metre)

export class Crawl extends Mount {
  /** p {x, y, h}: under their hips, h the way out (rad, map); out: m until the vehicle's edge is behind their feet; k: how tall; from: their bones as they sat {hips, q}; rate: how fast (people/pace.js); sill: how high over the road they lie in there and what they climb over is, up to `edge` m along the way */
  constructor({ p, out, from, sill = 0, edge = 0, ...o }) {
    super({ ...o, p, side: 1, B: { stand: null, step: 1 }, from: { x: p.x, y: p.y, yaw: p.h + Math.PI / 2 } });
    const k = this.k, belly = Math.max(0.3, out - 0.55 * k), knees = 0.95 * k; // (up to hands and knees once the hips are out)
    Object.assign(this, { from, sill, edge, phase: "out", t1: TURN, t2: TURN + belly / BELLY, t3: TURN + belly / BELLY + knees / KNEES, belly, far: belly + knees }); this.end = this.t3 + UP; this.P = this.pose(0);
  }
  /** What they lie and climb on: the side or roof of the vehicle up to the window's edge, then the road. */
  road(x, z) { return super.road(x, z) + (this.sill ? this.sill * (1 - ss((z - this.edge) / 0.25)) : 0); }
  /** The way a joint goes with the hips' own bow (P.bow, rad): on the belly the hips lie as flat as the back. */
  joint(P, [x, y, z], up) { if (P.bow == null) return super.joint(P, [x, y, z], up); const h = super.joint({ ...P, lean: P.bow / 0.55 }, [x, y, z]), u = up ? super.joint({ ...P, hips: [0, 0, 0] }, [0, 0, 0], up) : [0, 0, 0]; return h.map((c, i) => c + u[i]); }
  step(dt) { if (this.done) return this.P; this.el += dt * this.rate; if (this.el >= this.end) this.done = true; return (this.P = this.pose(Math.min(this.el, this.end))); }
  /** 0: still as they sat … 1: wholly in the poses of here. */
  get left() { return ss(this.el / (TURN * 0.9)); }
  pose(t) {
    const { k, t1, t2, t3, belly, far } = this, z = t < t1 ? 0 : t < t2 ? (t - t1) * BELLY : Math.min(far, belly + (t - t2) * KNEES), u = ss((t - t2 + 0.25) / 0.6), v = clamp((t - t3) / UP, 0, 1), y = Math.max(this.road(0, z), this.road(0, z - 0.3 * k)); // (over the edge until the thighs are past it)
    // hands and knees in turn: each hand and the other leg wait on the road while the body goes on over them, then go ahead together
    const go = z / (2 * STEP * k), ahead = (ph) => { const c = (((go + ph) % 1) + 1) % 1, w = c < 0.5 ? 0.5 - 2 * c : -0.5 + ss((c - 0.5) * 2); return [w * STEP * k, c < 0.5 || z >= far ? 0 : 0.05 * k * Math.sin((c - 0.5) * 2 * Math.PI)]; }, [a0, l0] = ahead(0), [a1, l1] = ahead(0.5);
    const lean = 1.24 + (1.12 - 1.24) * u, bow = 1.42 + (0.6 - 1.42) * u, H = (0.15 + (0.43 - 0.15) * u) * k;
    let P = { hips: [0, y + H, z], yaw: 0, twist: 0, look: 0, lean, bow, nod: 0.75 - 0.15 * u, gl: 0.15, gr: 0.15, toes: [TOES, TOES] };
    const sh = this.shoulder(1, P), reach = (0.3 - 0.24 * u) * k, back = (0.66 + (0.36 - 0.66) * u) * k, on = (x, Z, up, yaw = 0) => { const f = this.foot(x, Z, yaw, up + 0.07 * k); return f; }, palm = 0.03;
    P.hl = [0.2 * k, this.road(0.2 * k, sh[2] + reach + a0) + palm + l0, sh[2] + reach + a0]; P.hr = [-0.2 * k, this.road(-0.2 * k, sh[2] + reach + a1) + palm + l1, sh[2] + reach + a1];
    P.fl = on((0.17 - 0.06 * u) * k, z - back + a1 * 0.8, l1 * 0.5); P.fr = on(-(0.17 - 0.06 * u) * k, z - back + a0 * 0.8, l0 * 0.5);
    if (!v) return P;
    // up: a foot goes forward between the hands, the hands leave the road for that knee, up from the leg, the other foot comes beside it
    const Z = z + 0.12 * k, S = this.stands(0, Z, 0), f1 = this.foot(-0.11 * k, z + 0.24 * k, -0.1), T = (...K) => track(K, v), half = (a, b, h) => [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + h, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2];
    const knee = [-0.12 * k, this.road(0, z) + 0.47 * k, z + 0.24 * k], Q = { ...P, hl: P.hl, hr: P.hr };
    P = { ...Q, yaw: 0, twist: 0, look: 0, gl: 0.15, gr: 0.15, toes: [T([0, TOES], [0.56, TOES], [0.76, 0.3], [0.84, 0]), T([0, TOES], [0.17, 0.7], [0.32, 0])],
      hips: T([0, Q.hips], [0.32, [0, y + 0.47 * k, z - 0.03 * k]], [0.5, [0, y + 0.52 * k, z + 0.02 * k]], [0.82, [0, y + 0.76 * k, Z]], [1, S.hips]), lean: T([0, Q.lean], [0.32, 0.8], [0.5, 0.5], [0.82, 0.2], [1, S.lean]), bow: T([0, Q.bow], [0.32, 0.5], [0.5, 0.3], [0.82, 0.1], [1, S.lean * 0.55]), nod: T([0, Q.nod], [0.5, 0.35], [1, 0]),
      fr: T([0, Q.fr], [0.17, half(Q.fr, f1, 0.1 * k)], [0.32, f1], [0.86, f1], [0.93, half(f1, S.fr, 0.03)], [1, S.fr]), fl: T([0, Q.fl], [0.56, Q.fl], [0.7, half(Q.fl, S.fl, 0.09 * k)], [0.84, S.fl]) };
    P.hr = T([0, Q.hr], [0.3, Q.hr], [0.45, knee], [0.66, knee], [1, this.hang(-1, P)]); P.hl = T([0, Q.hl], [0.34, Q.hl], [0.5, [0.12 * k, knee[1], knee[2] - 0.04]], [0.62, [0.14 * k, knee[1] + 0.02, knee[2] - 0.05]], [1, this.hang(1, P)]);
    return v < 1 ? P : { ...S };
  }
}

/** Out of a bus on its wheels: up from the wheel, across to the front door, down its step on to the road and clear of it. The door slides or swings out of their way (s: how far). */
export class Aisle extends Mount {
  /** p {x, y, h}: the bus; D: its door {key, x, z, len, a or slide} (chars.js doors); S: the hips in the seat [x, y, z], the bus's frame; from: their bones as they sat */
  constructor({ D, S, from, ...o }) {
    const side = Math.sign(D.x) || 1; super({ ...o, side, B: { stand: null, step: 1 }, from: o.p });
    const hx = Math.abs(D.x), sx = S[0] * side, zd = D.z - D.len * 0.5, in_ = Math.max(sx + 0.3, hx - 0.75), way = [[sx, S[2]], [sx + 0.3, S[2] + 0.05], [in_, (S[2] + zd) / 2], [hx - 0.4, zd], [hx + 0.95, zd]]; let l = 0;
    this.way = way.map((q, i) => [(l += i ? Math.hypot(q[0] - way[i - 1][0], q[1] - way[i - 1][1]) : 0), q]); Object.assign(this, { from, phase: "out", hx, floor: Math.max(0.2, S[1] - 0.45), key: D.key, long: l, end: 0.8 + l / 0.8 + 0.4, left: 0, s: 0 }); this.P = this.pose(0);
  }
  step(dt) { if (this.done) return this.P; this.el += dt * this.rate; if (this.el >= this.end) this.done = true; this.left = ss(this.el / 0.8); return (this.P = this.pose(Math.min(this.el, this.end))); }
  on(l) { return track(this.way, clamp(l, 0, this.long)); }
  /** The floor under a foot there: the bus's, the step in the door, the road. */
  under(x, z) { const { hx, floor } = this, r = this.road(Math.max(x, hx + 0.1), z); return x > hx + 0.05 ? r : x > hx - 0.28 && floor - r > 0.45 ? (floor + r) / 2 : floor; }
  pose(t) {
    const { k, long, hx } = this, l = clamp((t - 0.8) * 0.8, 0, long), [x, z] = this.on(l), [x1, z1] = this.on(l + 0.25), [x0, z0] = this.on(l - 0.25), yaw = Math.atan2(x1 - x0, z1 - z0), STRIDE = 0.42 * k; this.s = ss((t - 0.5) / 0.7) * (1 - ss((t - (this.end - 0.35)) / 0.35));
    const foot = (sd) => { const n = l / STRIDE + (sd > 0 ? 0 : 1), i = Math.floor(n / 2), u = clamp((n / 2 - i - 0.5) * 2, 0, 1), at = (j) => { const q = clamp((2 * j + (sd > 0 ? 0.5 : -0.5)) * STRIDE, 0, long), [a, b] = this.on(q), [c, d] = this.on(q + 0.2), [e, f] = this.on(q - 0.2), w = Math.atan2(c - e, d - f), X = a + Math.cos(w) * sd * 0.09 * k, Z = b - Math.sin(w) * sd * 0.09 * k; return [X, this.under(X, Z) + 0.0647 * k, Z, w]; }, A = at(i), B = at(i + 1), e = ss(u); return [A[0] + (B[0] - A[0]) * e, A[1] + (B[1] - A[1]) * (B[1] < A[1] ? ss((u - 0.35) / 0.65) : ss(u / 0.65)) + 0.09 * k * Math.sin(Math.PI * u), A[2] + (B[2] - A[2]) * e, A[3] + (B[3] - A[3]) * e]; };
    const fl = foot(1), fr = foot(-1), P = { hips: [x, Math.min(fl[1], fr[1]) * 0.6 + Math.max(fl[1], fr[1]) * 0.4 - 0.0647 * k + 0.785 * k, z], yaw, lean: 0.06 + 0.12 * ss((x - hx + 0.7) / 0.3) * ss((hx + 0.5 - x) / 0.3), twist: 0, look: 0, nod: 0.1, fl, fr, gl: 0.15, gr: 0.15 };
    const Q = this.fit(P), swing = 0.16 * Math.sin((l / STRIDE) * Math.PI) * (l < long ? 1 : 0); for (const [n, s] of [["hl", 1], ["hr", -1]]) { const h = this.hang(s, Q); Q[n] = [h[0] - s * swing * Math.sin(yaw), h[1] + 0.02, h[2] - s * swing * Math.cos(yaw)]; } return Q;
  }
}
