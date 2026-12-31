// Lifting a two-wheeler that lies on the road, and getting on it: where the hips, hands and feet of whoever does it are from moment to moment, and
// how the bike leans, which follows the hands. Which way it fell and why is not asked here. The sequence is that of riding schools (bars turned, down with
// a straight back, one hand on the lower grip and one on the saddle's edge, up from the legs, against the hip, stand down); its times are ours, by eye:
// no recording of it with a licence was found. pose.js (poseMount) sets the bones, features/living.js says who and when.
// All places are in the bike's own frame seen from its rider's side: x towards them, y up from the road under it, z forward (m); `at` brings them to the scene.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { bodyDiscs } from "../world/place.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), UP = new Vector3(0, 1, 0), q = new Quaternion(), v = new Vector3();
const HIP = 0.8, TRUNK = 0.426, WIDE = 0.165, ARM = 0.525, LEG = 0.748, ANKLE = 0.0647, SIT = 0.09, G = 9.81; // (of the older figure at scale 1: chars.json rig; ARM to the palm)
const DOWN = 1.35, HALF = 0.7, FORCE = 680, FAST = 1.9; // rad: lying; where a heavy one is held for a moment; N both hands and the legs behind them can give, m/s with nothing in them. ponytail: one strength for everybody

/** Keys [[t, number or numbers], …] → the value at t, a smooth way through all of them that never overshoots (Fritsch and Carlson). */
export function track(K, t) {
  const n = K.length - 1; if (t <= K[0][0]) return K[0][1]; if (t >= K[n][0]) return K[n][1]; let i = 0; while (K[i + 1][0] < t) i++; const h = (j) => K[j + 1][0] - K[j][0], one = !Array.isArray(K[0][1]), A = (j) => (one ? [K[j][1]] : K[j][1]);
  const u = (t - K[i][0]) / h(i), out = A(i).map((_, c) => { const d = (j) => (A(j + 1)[c] - A(j)[c]) / h(j), m = (j) => { if (j === 0 || j === n) return 0; const a = d(j - 1), b = d(j); return a * b <= 0 ? 0 : (2 * a * b) / (a + b); }, a = A(i)[c], b = A(i + 1)[c]; return a * (1 + 2 * u) * (1 - u) ** 2 + m(i) * h(i) * u * (1 - u) ** 2 + b * u * u * (3 - 2 * u) - m(i + 1) * h(i) * u * u * (1 - u); });
  return one ? out[0] : out;
}

const known = new Map();
const BAR = 0.07; // rad the bar is turned while a fallen one is lifted. ponytail: 0.55 is what people do, but 150 of the models have the cowl round the bar in their body, not on the bar: the grip stood 10 cm off it. More once they are parted
/** What hands and feet find on a vehicle (chars.js vehicle()): the grip, the rest for the foot, the seats, the bars' pivot, half the body's width at (z, y). One side: the other is alike. */
export function places(v3) {
  const key = v3.catalogId || v3.spec.id, A = v3.spec.anchors; if (known.has(key)) return known.get(key);
  const o = v3.object, seat = A.seat, at = (n) => o.worldToLocal(n.getWorldPosition(new Vector3())).toArray(), X = []; o.updateMatrixWorld(true);
  o.traverse((m) => { if (!m.isMesh || m.isSkinnedMesh) return; for (let p = m; p && p !== o; p = p.parent) if (p === v3.steer || p === v3.kickstand || v3.wheels.some((w) => w.node === p) || p === v3.seats.seat || p === v3.seats.seat2) return; const P = m.geometry.attributes.position; for (let i = 0; i < P.count; i++) { o.worldToLocal(m.localToWorld(v.fromBufferAttribute(P, i))); if (v.y > 0.3) X.push(Math.abs(v.x), v.y, v.z); } });
  const wide = (z, y) => { let w = 0; for (let i = 0; i < X.length; i += 3) if (X[i] > 0.04 && Math.abs(X[i + 2] - z) < 0.05 && Math.abs(X[i + 1] - y) < 0.045) w = Math.max(w, X[i]); return w ? clamp(w, 0.07, 0.26) : 0.12; }, abs = (p) => [Math.abs(p[0]), p[1], p[2]], floor = (z) => { let y = 0; for (let i = 0; i < X.length; i += 3) if (X[i] < 0.12 && Math.abs(X[i + 2] - z) < 0.045) y = Math.max(y, X[i + 1]); return y; }; // (how high the frame is at z: a foot steps through where it is lowest)
  const g = abs(A.grip_l || [0.31, 0.985, 0.2]), stand = v3.kickstand, B = { grip: g, rest: abs(A.foot_l || [0.165, seat[1] - 0.391, seat[2] + 0.354]), seat, seat2: A.seat2 || [0, seat[1], seat[2] - 0.45], pivot: v3.steer ? [at(v3.steer), v3.steer.quaternion.clone()] : null, stand: stand ? at(stand) : null, wide, edges: new Map() }; [B.step, B.gap] = [-0.07, -0.02, -0.12].map((d) => [floor(B.rest[2] + d), B.rest[2] + d]).reduce((a, b) => (b[0] < a[0] - 0.03 ? b : a));
  known.set(key, B); return B;
}
/** The lowest points of this very two-wheeler {low: [[x, y, z]], pedals}, however it is rolled (anew: something may have come off): what it carries counts, and the pedals where they stopped (one of its model for all: 16 cm in the road). */
export function lows(v3, anew = false) {
  const turn = v3.crank ? Math.round(8 * Math.atan2(v3.crank.quaternion.x, v3.crank.quaternion.w)) : 0; if (!anew && v3.lows?.turn === turn) return v3.lows; const o = v3.object; o.updateMatrixWorld(true);
  const low = new Map(); o.traverse((m) => { if (!m.isMesh || m.isSkinnedMesh || m.material?.transparent /* (the lamps' beams) */) return; for (let p = m; p && p !== o; p = p.parent) if (p === v3.kickstand) return; const P = m.geometry.attributes.position, ix = m.geometry.index /* (only what is drawn: a mirror that came off keeps its points) */, n = ix ? ix.count : P.count, step = Math.ceil(n / 4001) | 1; for (let k = 0; k < n; k += step) { const i = ix ? ix.getX(k) : k; o.worldToLocal(m.localToWorld(v.fromBufferAttribute(P, i))); for (let d = -110; d <= 110; d += 10) { const a = (d * Math.PI) / 180, h = v.x * Math.sin(a) + v.y * Math.cos(a), id = Math.round(v.z * 12) * 1000 + d, q = low.get(id); if (!q || h < q[3]) low.set(id, [v.x, v.y, v.z, h]); } } });
  return (v3.lows = { turn, pedals: !!v3.crank, low: [...new Map([...low.values()].map((q) => [q.join(), q])).values()] });
}
/** How far a two-wheeler (B: lows) must be raised to lie on its lowest part and not in the ground: rolled by a (rad, as object.rotation.z), its front up by pitch. Nearly upright it is on the tyre's edge, 1 cm: that fades out from 0.8 to 0.4 rad (light ones with pedals 0.1 later), the hands feel it as a jerk. */
export function sole(B, a, pitch = 0) { const near = clamp((Math.abs(a) - (B.pedals ? 0.3 : 0.4)) / 0.4, 0, 1); if (!near) return 0; let m = 9, m0 = 9; const c = Math.cos(a), s = Math.sin(a), C = Math.cos(pitch), P = Math.sin(pitch); for (const [x, y, z] of B.low) { m = Math.min(m, (x * s + y * c) * C + z * P); m0 = Math.min(m0, y); } return (m0 - m) * near; }

/** How much of the way it lay (rest {a, y, pitch}: live.js freed) is still in a two-wheeler that leans a now: 1 … 0 once it nearly stands. */
export const restOf = (rest, a) => clamp((Math.abs(a) - 0.3) / (rest.a - 0.3), 0, 1);

export class Mount {
  /** B: places(); p {x, y, h}: where the bike is; side: 1 from its left, -1 from its right; k: how tall they are (chars.json scale); kg: the bike; W: its breadth as a body; lean: rad it lies towards them (0: it stands; below: away from them);
   *  ground(x, y) → height; tilt [up ahead, up on the left] rad of the road; through: over the step, not over the saddle; rate: how fast; quick: they ride off at once (no stand put down first, on from when they sit: rolls); bike, rider: of the one in front, for whoever helps or sits behind (dz m from the rear seat). */
  constructor({ B, lows = null, p, side = 1, k = 1, kg = 100, W = 0.7, lean = 0, ground = () => 0, tilt = [0, 0], through = B.step < 0.58, rate = 1, quick = false, rider = null, dz = 0, from, rest = null } = {}) {
    this.lows = lows;
    Object.assign(this, { B, p, side, k, kg, W, ground, tilt: [tilt[0], tilt[1] * side], through, rate, quick, rider, dz, rest, t: 0, el: 0, done: false }); this.base = ground(p.x, p.y);
    this.bike = rider?.bike || { a: lean, steer: 0, stand: !lean, push: 0, held: 0, down: Math.abs(lean) > 0.3 }; if (from && lean > 0.3 && !rider) this.bike.steer = 0;
    this.phase = this.bike.down ? "reach" : "board"; this.kick = B.stand && (quick ? !lean : side > 0 || !lean) ? 0.145 * side : 0; /* (the stand is on the left; from the right it is only there to be put up) */ const f = from ? this.local(from.x, from.y) : this.start; this.P = this.stands(f[0], f[2] ?? f[1], from?.yaw != null ? wrap((from.yaw - this.th) * side) : -Math.PI / 2); if (this.bike.down && this.P.yaw > Math.PI / 2) this.P.yaw -= 2 * Math.PI; /* (the short way round to it) */ this.was = this.P; if (!lean && !rider) this.bike.a = this.kick;
  }
  get th() { return this.p.h + Math.PI / 2; } // (the scene's heading of the bike)
  /** A place of the frame → the scene. */
  at([x, y, z], o = new Vector3()) { const c = Math.cos(this.th), s = Math.sin(this.th), X = x * this.side; return o.set(this.p.x + X * c + z * s, this.base + y, -this.p.y - X * s + z * c); }
  local(x, y) { const c = Math.cos(this.th), s = Math.sin(this.th), dx = x - this.p.x, dz = this.p.y - y; return [(dx * c - dz * s) * this.side, 0, dx * s + dz * c]; }
  road(x, z) { this.at([x, 0, z], v); return this.ground(v.x, -v.z) - this.base; }
  /** A place on the bike, as it leans now and is turned at the bars → the frame. far: on its other side; bars: it turns with them. */
  on(p, { far = false, bars = false } = {}) {
    let [x, y, z] = p; if (far) x = -x; const { a, steer } = this.bike;
    if (bars && this.B.pivot && steer) { const [o, r] = this.B.pivot; v.set(x - o[0], y - o[1], z - o[2]).applyQuaternion(q.copy(r).invert()).applyAxisAngle(UP, steer).applyQuaternion(r); x = v.x + o[0]; y = v.y + o[1]; z = v.z + o[2]; }
    const r = a + this.tilt[1], c = Math.cos(r), s = Math.sin(r), K = this.rest ? restOf(this.rest, a) : 0, up = K && K * this.rest.pitch, t = this.tilt[0] + up, X = x * c + y * s, Y = y * c - x * s + this.raise(a, up) + (K && K * this.rest.y); // (raised as live.js draws one that lies)
    return [X, Y * Math.cos(t) + z * Math.sin(t), z * Math.cos(t) - Y * Math.sin(t)];
  }
  raise(a, p) { const id = `${a} ${p}`; if (this.raised?.[0] !== id) this.raised = [id, this.lows ? sole(this.lows, -a * this.side, p) : Math.max(0, 0.49 * Math.sin(Math.abs(a)) - 0.57 * Math.cos(a)) * this.W]; return this.raised[1]; }
  edge(z, down = 0.05) { const y = this.B.seat[1] - down, id = z.toFixed(2) + y.toFixed(2); let x = this.B.edges.get(id); if (!x) this.B.edges.set(id, (x = this.B.wide(z, y))); return [x, y, z]; }
  /** How far out the bike's side is beside the hips, as it leans now. */
  flank(z) { const { B } = this, id = `f${z.toFixed(1)}`; let w = B.edges.get(id); if (!w) B.edges.set(id, (w = Math.max(...[0.45, 0.53, 0.61].map((y) => B.wide(+z.toFixed(1), y))))); return this.on([w, 0.55, z])[0]; }
  /** The two holds of a lift: the near grip and the saddle's edge; of who helps: the edge at the rear seat, twice. */
  holds() { const { B } = this, z = B.grip[2] - 0.62; return this.rider ? [this.on(this.edge(B.seat2[2] + 0.12)), this.on(this.edge(B.seat2[2] - 0.2))] : [this.on(B.grip, { bars: true }), this.on(this.edge(z))]; }
  /** A joint of the body: x, y, z from the hips (turned with them), and from the back's foot (turned with the back). As pose.js sets the bones. */
  joint(P, [x, y, z], up) { const { k } = this, on = (yaw, a, x, y, z) => { const c = Math.cos(a), s = Math.sin(a), Y = y * c - z * s, Z = y * s + z * c, C = Math.cos(yaw), S = Math.sin(yaw); return [x * C + Z * S, Y, Z * C - x * S]; }, h = on(P.yaw, P.lean * 0.55, x, y, z), u = up ? on(P.yaw + P.twist, P.lean * 1.2, ...up) : [0, 0, 0]; return P.hips.map((p, i) => p + (h[i] + u[i]) * k); }
  shoulder(s, P = this.P) { return this.joint(P, [0, 0.147, -0.015], [s * WIDE, 0.28, 0.034]); }
  /** No arm or leg longer than it is: the body goes with a hand that holds and a foot that stands; a little of the way with its back. */
  fit(P) {
    const { k } = this, far = (a, b, l) => { const d = b.map((x, i) => x - a[i]), n = Math.hypot(...d); return n > l ? d.map((x) => (x * (n - l)) / n) : null; }; P = { ...P, hips: [...P.hips] };
    for (let i = 0; i < 12; i++) { let ok = true;
      for (const [s, h, g] of [[1, P.hl, P.gl], [-1, P.hr, P.gr]]) if (g > 0.3) { const w = ss((g - 0.3) / 0.45), e = far(this.shoulder(s, P), h, ARM * k * 0.985), d = e?.map((x) => x * w); if (d) { ok = false; const f = d[0] * Math.sin(P.yaw) + d[2] * Math.cos(P.yaw); P.lean = clamp(P.lean + (0.5 * (Math.abs(f) - d[1])) / (TRUNK * k), 0, 1.15); P.hips = P.hips.map((x, j) => x + d[j] * 0.5); } }
      for (const [s, f] of [[1, P.fl], [-1, P.fr]]) { const d = far(this.joint(P, [s * 0.1, -0.003, -0.003]), f, LEG * k * 0.995); if (d) { ok = false; P.hips = P.hips.map((x, j) => x + d[j] * (this.saddled ? [0.2, 1, 0.2][j] : 1)); } } if (ok) break; }
    return P;
  }
  hang(s, P) { const S = this.shoulder(s, P), y = P.yaw + P.twist; return [S[0] + s * Math.cos(y) * 0.03, S[1] - ARM * this.k * 0.985, S[2] - s * Math.sin(y) * 0.03]; }
  foot(x, z, yaw, up = 0) { return [x, this.road(x, z) + ANKLE * this.k + up, z, yaw]; }
  /** Upright on both feet, the arms hanging. */
  stands(x, z, yaw) {
    const { k } = this, c = Math.cos(yaw), s = Math.sin(yaw), P = { hips: [x, 0, z], yaw, lean: 0.03, twist: 0, look: 0, nod: 0, fl: this.foot(x + c * 0.1 * k, z - s * 0.1 * k, yaw + 0.12), fr: this.foot(x - c * 0.1 * k, z + s * 0.1 * k, yaw - 0.12), gl: 0.15, gr: 0.15 };
    P.hips[1] = this.road(x, z) + HIP * k; P.hl = this.hang(1, P); P.hr = this.hang(-1, P); return P;
  }
  /** Where they stand to begin with [x, 0, z], facing the bike. */
  get start() { const { B, k } = this; if (this.bike.down) { const S = this.squat(); return [S.foot, 0, S.z]; } return [0.52, 0, this.rider ? B.seat2[2] + this.dz + 0.05 : B.seat[2] + 0.1 * k]; }

  /** The body behind the two hands as the bike leans now: arms nearly straight, the back straight, the weight over the feet. */
  squat() {
    const { k } = this, [h1, h2] = this.holds(), M = mix(h1, h2, 0.5), up = ss((M[1] - 0.22) / 0.62), A = ARM * k * 0.97, e = Math.max(0, Math.abs(h1[2] - h2[2]) / 2 - WIDE * k), rx = 0.2 - 0.08 * up, road = this.road(M[0] + 0.4, M[2]);
    const top = (HIP - 0.045) * k + road, lean = 0.2 + (1 - up) * 0.64; let y = Math.min(M[1] + Math.sqrt(Math.max(0.01, A * A - e * e - rx * rx)), top + Math.cos(lean) * TRUNK * k), hip = y - Math.cos(lean) * TRUNK * k, l = lean; const low = 0.4 * k + road;
    if (hip < low) { l = Math.acos(clamp((y - low) / (TRUNK * k), 0.35, 1)); hip = y - Math.cos(l) * TRUNK * k; } const hx = Math.max(M[0] + rx + Math.sin(l) * TRUNK * k, this.flank(M[2]) + 0.26 * k);
    const S = { h1, h2, hips: [hx, hip, M[2]], lean: l, foot: Math.max(M[0] + rx + 0.5 * Math.sin(l) * TRUNK * k + 0.03, hx - 0.08), z: M[2], up }, L = -this.bike.a - this.tilt[1]; if (L < 0.01 || this.rider) return S;
    { // it lies away from them: the feet beside its tyres, bent over it to its upper grip and the saddle's upper edge, and back step by step as it comes up
      const s = Math.sin(L), w = ss(L / 0.2), n = (a, b) => a + (b - a) * w, foot = Math.max(0.2, 0.25 * Math.cos(L) - 0.3 * s + 0.19 + 0.14 * Math.min(1, s / 0.35)), x = foot + 0.03 - 0.11 * s, y = (HIP - 0.015 - 0.055 * s) * k + this.road(foot, M[2]); let l = 0.2; while (l < 1.15 && Math.hypot(x - Math.sin(l) * TRUNK * k - M[0], y + Math.cos(l) * TRUNK * k - M[1]) > Math.sqrt(A * A - e * e)) l += 0.02;
      return { h1, h2, hips: mix(S.hips, [x, y, M[2]], w), lean: n(S.lean, l), foot: n(S.foot, foot), z: M[2], up: n(up, 1 - s * 0.6) };
    }
  }

  /** On by dt s. → the pose; `done` once they sit and the other one too. */
  step(dt) {
    if (this.done) return this.P; this.saddled = !this.rider && (this.phase === "sits" || this.phase === "off"); const { bike, B, k } = this; dt *= this.rate * (this.quick && bike.down ? 0.8 : 1); this.t += dt; this.el += dt; const go = (ph) => { this.phase = ph; this.t = 0; this.was = this.P; }, t = this.t;
    if (this.phase === "reach" || this.phase === "lift" || this.phase === "hold") {
      const S = this.squat(), W = this.was; let P;
      if (this.phase === "reach") { // down beside it, the hands to their holds; the bars turned towards them by the hand that has the grip
        const u = ss(t / 0.8), r = ss((t - 0.05) / 0.8); P = { ...W, hips: mix(W.hips, S.hips, u), yaw: W.yaw + (-Math.PI / 2 - W.yaw) * u, lean: W.lean + (S.lean - W.lean) * u, nod: 0.35 * u, fl: W.fl, fr: W.fr, gl: 0.15 + 0.85 * r, gr: 0.15 + 0.6 * r }; P.hl = mix(this.hang(1, P), S.h1, r); P.hr = mix(this.hang(-1, P), S.h2, r);
        this.walk(P, S, dt); if (!this.rider) bike.steer = BAR * ss((t - 0.8) / 0.35); if (t > (this.quick ? 0.85 : 1.15) && !this.rider) { go("lift"); } if (this.rider && t > 0.8) { go("lift"); bike.help = true; }
      } else {
        if (this.phase === "lift" && !this.rider) { // what is in the hands slows them: the bike's weight at its lean, about the tyres
          const rest = -this.tilt[1], w = bike.a < rest ? -1 : 1 /* (which way it lies) */, a = w * (bike.a - rest), need = (this.kg * G * 0.5 * Math.max(0, Math.sin(a))) / 1.02, F = FORCE * k * (this.quick ? 1.5 : 1) + (bike.help ? 260 : 0), heavy = this.kg > 40 && !this.quick; bike.push = Math.min(1, bike.push + dt / 0.22);
          if (heavy && a < HALF && bike.held < 0.35) { bike.held += dt; bike.push = 0; } else bike.a = rest + w * Math.max(0, a - (clamp(FAST * (1 - need / F) ** 1.5, 0.22, 1.6) * bike.push * (0.3 + 0.7 * ss(a / 0.18)) * dt) / 1.02);
          bike.steer = BAR * ss((a - 0.1) / 0.6); if (a < 0.004) { bike.a = rest; bike.down = false; go(this.kick ? "hold" : "board"); }
        }
        P = { ...this.P, hips: S.hips, yaw: -Math.PI / 2, lean: S.lean, nod: 0.35 - 0.2 * S.up, hl: S.h1, hr: S.h2, gl: 1, gr: 0.75 }; this.walk(P, S, dt);
        if (this.phase === "hold") { // against the hip; the foot finds the stand and puts it down, then the bike is let onto it
          if (!this.planted) { if (!this.square(P)) { this.t = 0; return (this.P = this.fit(P)); } this.planted = P.fr; this.t = 0; }
          const s = B.stand, rf = this.planted, rg = [...rf.slice(0, 3), -0.7], f = (x, y, z) => [x, this.road(x, z) + y, z, -0.6], h = this.t; P.fr = track([[0, rf], [0.12, rf], [0.34, f(s[0] + 0.21, 0.2, s[2] - 0.06)], [0.5, f(s[0] + 0.2, 0.12, s[2] + 0.06)], [0.66, f(s[0] + 0.24, 0.13, s[2] + 0.06)], [0.95, rg]], h); this.free = "fr"; const u = ss(h / 0.35); P.yaw += 0.9 * u; P.hr = mix(P.hr, this.on([0.09, B.seat[1] + 0.015, B.grip[2] - 0.5]), u); P.hips = [P.hips[0] + 0.06 * ss(h / 0.2) /* (out of the knee's way first) */, P.hips[1], P.hips[2]];
          if (h > 0.4) bike.stand = true; bike.a = -this.tilt[1] + (this.kick + this.tilt[1]) * ss((h - 0.68) / 0.3); if (h > 1.02) { this.free = null; go("board"); }
        }
        if (this.rider && !bike.down) { const e = ss(bike.after = (bike.after || 0) + dt / 0.6); if (e >= 1) go("board"); }
      }
      return (this.P = this.fit(P));
    }
    return (this.P = this.fit(this.rider ? this.behind(t) : this.phase === "board" ? this.boards(t) : this.phase === "off" ? this.off(t) : this.sits()));
  }
  /** Both feet stay where they are until the body is too far from over them, then one after the other steps after it. */
  walk(P, S, dt) {
    const want = [["fl", 1], ["fr", -1]].map(([n, s]) => { const x = S.foot - s * 0.05 * (1 - S.up) - (this.phase === "lift" && this.bike.held !== undefined && this.bike.push > 0.5 ? 0.09 : 0) /* (a step ahead of the body) */, z = S.z + s * 0.17 * this.k; return [n, this.foot(x, z, -Math.PI / 2 + s * 0.25)]; }); P.fl = this.P.fl; P.fr = this.P.fr; if (this.free) return;
    if (!this.stride) { const far = want.map(([n, w]) => [Math.hypot(w[0] - P[n][0], w[2] - P[n][2]), n]).sort((a, b) => b[0] - a[0])[0]; if (far[0] > (this.phase === "hold" ? 0.05 : 0.09)) this.stride = { n: far[1], from: P[far[1]], t: 0 }; }
    const s = this.stride; if (s) { s.t += dt / (bigStep(s.from, want.find(([n]) => n === s.n)[1]) ? 0.2 : 0.26); const w = want.find(([n]) => n === s.n)[1], u = ss(s.t), to = mix(s.from, w, u); to[1] = this.road(to[0], to[2]) + ANKLE * this.k + 0.05 * Math.sin(Math.PI * clamp(s.t, 0, 1)); P[s.n] = to; if (s.t >= 1) { P[s.n] = w; this.stride = null; } }
  }
  /** Do both feet stand where they should? */
  /** As a foot stands there when the body sits at S: on its toes as far as the leg is short. */
  toes(x, z, yaw, S) { const f = this.foot(x, z, yaw), l = LEG * this.k * 0.985, d = Math.hypot(Math.abs(x - S[0]) - 0.1 * this.k, z - S[2]); return [x, Math.max(f[1], Math.min(f[1] + 0.13, S[1] - Math.sqrt(Math.max(0, l * l - d * d)))), z, yaw]; }
  square(P) { return !this.stride && ["fl", "fr"].every((n) => Math.abs(P[n][0] - this.squat().foot) < 0.1); }
  /** Seated, as the ride's clip has it. */
  seat(sat = 1) { const { B, k } = this, y = (this.rider ? B.seat2 : B.seat)[1] + SIT, u = !this.rider && y > (LEG + ANKLE) * k + 0.09 ? 1 - sat : 0; /* (a high saddle: they stand before it, over the frame, until they ride off) */ return this.rider ? this.on([0, y, B.seat2[2] + this.dz]) : this.on([0, y + (HIP * k - y) * u, B.seat[2] + 0.24 * u]); }
  get grips() { return [this.on(this.B.grip, { bars: true }), this.on(this.B.grip, { bars: true, far: true })]; }

  /** The rider: the near grip, a look behind, the leg over, down, both hands on, the bike upright, the stand up. */
  boards(t) {
    const { B, k, was: W, bike } = this, [G1, G2] = this.grips, S = this.seat(0), Z = S[2], H = HIP * k, fz = Z + 0.13, r0 = this.road(0.4, Z), near = this.foot(0.36, fz, 0.1), nearUp = this.toes(0.36, fz, 0.1, S), back = this.foot(0.33, Z - 0.19, -0.3), across = this.toes(-0.29, fz + 0.02, -0.1, S), rest = this.on(B.rest, { far: true }), top = Math.max(B.seat[1], B.seat2[1]) + ANKLE * k + 0.08, mid = (a, b, y) => [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + y, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2];
    const over = this.through ? [[1.4, [0.3, Math.max(0.4, B.step + 0.13), B.gap, -0.2]], [1.6, [0.07, Math.max(0.42, B.step + 0.15), B.gap - 0.01, 0]], [1.78, [-0.18, Math.max(0.4, B.step + 0.1), B.gap - 0.02, 0]]] : [[1.36, [0.62, top - 0.05, Z - 0.6, -0.9]], [1.48, [0.42, top + 0.115, Z - 0.6, -0.7]], [1.62, [0.05, top + 0.145, Z - 0.52, -0.5]], [1.82, [-0.32, 0.66, Z - 0.3, -0.2]]], a0 = this.kick < 0 ? this.kick + (0.03 - this.kick) * ss((t - 0.5) / 0.6) : this.kick /* (from the right it leans away from them: the near grip pulls it upright and against the hip before the leg goes over, no arm reaches the far grip else) */, hz = this.through ? Z - 0.13 : Z + 0.02, up = ss((t - 2.12) / 0.35);
    if (this.kick) bike.a = a0 + (-this.tilt[1] - a0) * up; bike.steer = bike.steer * Math.exp(-0.2) || 0; if (t > 2.62) bike.stand = false;
    const kicks = (s, at) => (this.kick * s > 0 ? [[2.4, at], [2.55, [s * 0.32, at[1] + 0.09, fz - 0.05, s * 0.1]], [2.76, [s * 0.31, at[1] + 0.1, fz - 0.36, s * 0.15]], [2.98, at]] : []), end = this.kick ? 3 : 2.25, look = (this.quick ? 0.6 : 1) * track([[0, 0], [0.3, 0], [0.62, 1.15], [0.9, 1.15], [1.2, 0]], t);
    const P = { hips: track([[0, W.hips], [0.5, [Math.max(0.47, this.flank(Z) + 0.28), r0 + H * 0.97, Z + 0.03]], [1.15, [Math.max(0.46, this.flank(Z) + 0.27), r0 + H * 0.97, Z]], [1.36, [this.through ? 0.36 : 0.55, Math.max(r0 + H * 0.985, S[1] + (this.through ? 0.03 : 0.1)), hz]], [1.64, [this.through ? 0.21 : 0.34, Math.max(r0 + H * 0.985, S[1] + (this.through ? 0.04 : 0.11)), hz]], [2.05, S]], t), yaw: track([[0, W.yaw], [0.6, Math.max(-0.5, W.yaw)], [1.15, -0.25], [1.85, 0]], t), lean: track([[0, W.lean], [0.55, 0.1], [1.15, 0.2], [1.6, this.through ? 0.12 : 0.5], [2.15, 0.18]], t), look, twist: 0.3 * look, nod: 0.05 + 0.25 * ss((t - 1.1) / 0.3) * (1 - ss((t - 1.9) / 0.3)), gl: track([[0, W.gl], [0.35, 1]], t), gr: track([[0, W.gr], [0.6, 0.1], [0.95, 0.1], [1.33, 1]], t) };
    P.hl = t < 0.35 ? mix(W.hl, G1, ss(t / 0.35)) : G1; const h = this.hang(-1, P), lift = [G2[0] * 0.2 + 0.1, G2[1] + 0.13, G2[2] - 0.16]; P.hr = t < 0.6 ? mix(W.hr, h, ss(t / 0.6)) : t < 0.85 ? h : track([[0.85, h], [1.12, lift], [1.32, G2]], t);
    P.fl = track([[0, W.fl], [0.12, W.fl], [0.28, mid(W.fl, near, 0.05)], [0.45, near], [1.98, nearUp], ...kicks(1, nearUp)], t); if (t > 0.45 && t < 1.98) P.fl = this.toes(0.36, fz, 0.1, P.hips); /* (flat for as long as the leg reaches) */ P.fr = track([[0, W.fr], [0.45, W.fr], [0.62, mid(W.fr, back, 0.05)], [0.8, back], [1.15, back], ...over, [2.08, across], ...kicks(-1, across)], t);
    if (t >= end) { this.phase = "sits"; this.t = 0; this.was = P; } return P;
  }
  /** Do they sit with both hands on the bars, so that it may be ridden? */
  get rides() { return !this.rider && this.phase === "board" && this.t >= 2.08; }
  /** It is ridden (quick): what is left of the motion goes with it as it is drawn (o: its object; v m/s; steer: rad of its bars), dt s on: the left foot kicks the stand up, the right one finds its rest, at once if it rolls, else once the left one is down again. → is there still something left? */
  rolls(dt, o, v, steer = 0) {
    const { B, k, side } = this, L = side > 0 ? "fl" : "fr", N = side > 0 ? "fr" : "fl", R = (this.roll ||= { t: 0, r: 0, go: 0, W: this.P, kick: !!this.kick }), W = R.W, on = Math.abs(v) > 0.3; this.phase = "rolls"; this.saddled = true; dt = Math.min(dt, 0.05);
    this.p = { x: o.position.x, y: -o.position.z, h: o.rotation.y - Math.PI / 2 }; this.base = o.position.y; this.tilt = [-o.rotation.x, 0]; Object.assign(this.bike, { a: -o.rotation.z * side, steer: steer * side });
    R.t += dt / 0.42; R.go = clamp(R.go + (on ? dt : -dt) / 0.25, 0, 1); if (on || R.t > 1 || !R.kick) R.r = Math.min(1, R.r + dt / 0.28);
    const rest = (n) => [...this.on([B.rest[0], B.rest[1] + ANKLE * k, B.rest[2]], { far: n === "fr" }), 0], up = (n, u, h) => { const p = mix(W[n], rest(n), ss(u)); p[1] += h * Math.sin(Math.PI * clamp(u, 0, 1)); return p; }, s = L === "fl" ? 1 : -1;
    const P = { ...W, hips: this.seat(Math.min(ss(R.go), R.kick ? ss(R.t * 2 - 1) : 1) /* (up on a high saddle once the stand is kicked) */), yaw: W.yaw * (1 - ss(R.t)), lean: W.lean + (0.1 - W.lean) * ss(R.t), look: W.look * (1 - ss(R.t)), twist: W.twist * (1 - ss(R.t)), nod: W.nod * (1 - ss(R.t)), gl: 1, gr: 1 }; [P.hl, P.hr] = this.grips;
    P[N] = up(N, R.r, 0.05); P[L] = up(L, R.go, 0.03); if (R.kick && R.t < 1) { const e = ss(R.t / 0.3) * (1 - ss((R.t - 0.62) / 0.38)), b = ss((R.t - 0.26) / 0.34); P[L] = mix(P[L], [s * 0.315, W[L][1] + 0.1, W[L][2] - 0.05 - 0.31 * b, s * 0.12], e); }
    R.up ||= !R.kick || R.t > 0.42; this.P = this.fit(P); return R.t < 1 || R.r < 1;
  }
  /** Both feet down, holding it for whoever gets on behind. */
  sits() { const P = { ...this.was, hips: this.seat(0) }; [P.hl, P.hr] = this.grips; this.sat = true; if (!this.waits) { this.phase = "off"; this.t = 0; this.was = P; } return P; }
  /** A look over the shoulder, the far foot up on its rest. */
  off(t) {
    const W = this.was, { B, k } = this, rest = this.on([B.rest[0], B.rest[1] + ANKLE * k, B.rest[2]], { far: true }), look = track([[0, 0], [0.3, 1.2], [0.6, 1.2], [0.95, 0]], t), P = { ...W, hips: this.seat(ss((t - 0.55) / 0.4)), look, twist: 0.25 * look, fl: this.seat(0)[1] === this.seat()[1] ? W.fl : track([[0, W.fl], [0.7, W.fl], [0.97, [-rest[0], rest[1] - 0.05, rest[2], 0]]], t + 0.12) /* (from a high saddle no foot reaches the road: the push off) */, fr: track([[0, W.fr], [0.4, W.fr], [0.62, [(W.fr[0] + rest[0]) / 2 - 0.03, rest[1] + 0.05, (W.fr[2] + rest[2]) / 2, 0]], [0.82, [...rest, 0]]], t) };
    [P.hl, P.hr] = this.grips; if (t > 1) this.done = true; return P;
  }
  /** Who sits behind: a hand on the rider's shoulder, a foot on the rest, the leg over the tail, down. */
  behind(t) {
    const R = this.rider, { B, k, was: W } = this; if (!R.sat || this.lets || this.away > 0) { /* (they straighten up and wait; lets: a child gets on in front of them first, they step back for it and up again) */
      const I = (this.idle ??= { P: W, el: this.el, last: this.el }), u = ss((this.el - I.el) / 0.9), a = (this.away = Math.max(0, Math.min(1, (this.away || 0) + ((this.lets ? 1 : -1) * (this.el - I.last)) / 1.5))), go = (f, v) => { if (!a) return f; const e = ss(v), n = ss(v - 2), g = this.foot(f[0], f[2] - 0.35 * (e + n), f[3]); g[1] += 0.07 * Math.abs(Math.sin(Math.PI * (e + n))); return g; } /* (two steps with each foot) */, z = I.P.hips[2] - 0.7 * a * (0.5 + a * (1.5 - a)); I.last = this.el;
      const P = { ...W, fr: go(I.P.fr, a * 4), fl: go(I.P.fl, a * 4 - 1), hips: mix(I.P.hips, [Math.max(I.P.hips[0], 0.44), this.road(0.45, z) + HIP * k * (0.99 - 0.05 * Math.min(1, 6 * a * (1 - a))), z], u), lean: I.P.lean + (0.04 - I.P.lean) * u, nod: I.P.nod + (0.1 - I.P.nod) * u, gl: I.P.gl + (0.15 - I.P.gl) * u, gr: I.P.gr + (0.15 - I.P.gr) * u }; P.hl = mix(I.P.hl, this.hang(1, P), u); P.hr = mix(I.P.hr, this.hang(-1, P), u); this.t = 0; return (this.was = P); } const S = this.seat(), Z = S[2], H = HIP * k, sh = (s) => { const p = R.shoulder(s); return [p[0], p[1] + 0.055, p[2] - 0.02]; }, peg = this.on([0.2, B.seat2[1] - 0.336, Math.max(Z + 0.3, B.seat2[2] + 0.12)]), far = this.on([0.2, B.seat2[1] - 0.336, peg[2]], { far: true }), r0 = this.road(0.45, Z), near = this.foot(0.4, Z + 0.16, -0.5), back = this.foot(0.48, Z - 0.1, -0.7), mid = (a, b, y) => [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + y, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2], top = B.seat2[1] + ANKLE * k + 0.12;
    const P = { hips: track([[0, W.hips], [0.5, [0.47, r0 + H * 0.99, Z + 0.04]], [1, [0.4, r0 + H * 0.99, Z + 0.1]], [1.36, [0.36, Math.min(peg[1] + LEG * k * 0.93, S[1] + 0.28), Z + 0.04]], [1.72, [0.05, S[1] + 0.17, Z]], [2.1, S]], t), yaw: track([[0, W.yaw], [0.5, -0.8], [1, -0.5], [1.8, 0]], t), lean: track([[0, W.lean], [0.8, 0.15], [1.4, 0.35], [2.1, 0.05]], t), look: 0, twist: 0, nod: track([[0, 0], [0.4, 0.3], [0.9, 0.3], [1.6, 0]], t), gl: track([[0, W.gl], [0.45, 0.3]], t), gr: track([[0, W.gr], [0.3, 0.15], [1.6, 0.3]], t) };
    P.hl = t < 0.45 ? mix(W.hl, sh(1), ss(t / 0.45)) : sh(1); const h = this.hang(-1, P); P.hr = t < 0.3 ? mix(W.hr, h, ss(t / 0.3)) : t < 1 ? h : mix(h, sh(-1), ss((t - 1) / 0.45)); if (t > 1 && t < 1.45) P.hr[1] += 0.1 * Math.sin((Math.PI * (t - 1)) / 0.45);
    P.fl = track([[0, W.fl], [0.08, W.fl], [0.2, mid(W.fl, near, 0.05)], [0.34, near], [0.55, near], [0.75, [0.32, peg[1] + 0.09, peg[2] - 0.04, 0]], [0.9, [...peg, 0]]], t); P.fr = track([[0, W.fr], [0.34, W.fr], [0.45, mid(W.fr, back, 0.04)], [0.58, back], [0.98, back], [1.25, [0.42, 0.55, Z - 0.42, -0.5]], [1.48, [0.05, top, Z - 0.42, -0.3]], [1.7, [-0.3, 0.72, Z - 0.16, -0.1]], [2, [...far, 0]]], t);
    if (t > 2.12) { this.done = true; } return P;
  }
}
const _c = new Vector3(), _n = new Vector3(), _d = new Vector3(), _s = new Vector3();
/** Where two hands take the tyre of wheel w of the vehicle v3 from the side u [x, y] (scene, unit): the two spots on its rim, a hand's breadth either way of the one farthest out there, and that one {hands: [Vector3, Vector3], x, y}. */
export function rim(v3, w, [ux, uy]) {
  v3.object.updateWorldMatrix(true, true); w.node.getWorldPosition(_c); _n.set(1, 0, 0).applyQuaternion(v3.object.getWorldQuaternion(q)); _d.set(ux, 0, -uy).addScaledVector(_n, -_n.dot(_d)); if (_d.length() < 0.05) _d.set(0, 1, 0).addScaledVector(_n, -_n.y); _d.normalize(); _s.crossVectors(_n, _d);
  const at = (a) => _c.clone().addScaledVector(_d, w.r * Math.cos(a)).addScaledVector(_s, w.r * Math.sin(a)), m = at(0); return { hands: [at(0.45), at(-0.45)], x: m.x, y: -m.z };
}
/** Whoever cannot take their two-wheeler up where it lies pulls it clear first: at one end of it, bent down, both hands on the tyre, backwards step by step. v3: the vehicle as drawn; w: the wheel; u: the way they pull, [x, y]; from: where they come from {x, y, yaw}.
 *  The frame stays where it is, x along u, so the feet do too; the hands go with the wheel (rim). phase: reach → drag (now it may be moved) → let() → up → done. */
export class Drag extends Mount {
  constructor({ v3, w, u, k = 1, ground = () => 0, from }) { const o = rim(v3, w, u); super({ B: { stand: null }, p: { x: o.x, y: o.y, h: Math.atan2(u[1], u[0]) - Math.PI / 2 }, k, ground, from }); Object.assign(this, { v3, w, u, phase: "reach" }); }
  holds() { return rim(this.v3, this.w, this.u).hands.map((h) => { const [x, , z] = this.local(h.x, -h.z); return [x, h.y - this.base, z]; }).sort((a, b) => b[2] - a[2]); }
  flank() { return -9; }
  let() { if (this.phase === "up") return; this.phase = "up"; this.t = 0; this.was = this.P; }
  step(dt) {
    if (this.done) return this.P; this.t += dt; this.el += dt; const W = this.was, t = this.t; let P;
    if (this.phase === "up") { const u = ss(t / 0.7), S = this.stands((W.fl[0] + W.fr[0]) / 2, (W.fl[2] + W.fr[2]) / 2, W.yaw), n = (k) => W[k] + (S[k] - W[k]) * u; P = { ...S, fl: W.fl, fr: W.fr, hips: mix(W.hips, S.hips, u), lean: n("lean"), nod: n("nod"), gl: n("gl"), gr: n("gr") }; const o = ss(t / 0.4); P.hl = mix(W.hl, this.hang(1, P), o); P.hr = mix(W.hr, this.hang(-1, P), o); this.stride = null; if (u >= 1) this.done = true; return (this.P = this.fit(P)); }
    const S = this.squat(), u = this.phase === "reach" ? ss(t / 0.8) : 1, r = this.phase === "reach" ? ss((t - 0.2) / 0.55) : 1, n = (a, b) => a + (b - a) * u;
    P = { ...W, hips: mix(W.hips, S.hips, u), yaw: n(W.yaw, -Math.PI / 2), lean: n(W.lean, S.lean), twist: 0, look: 0, nod: 0.3 * u, gl: 0.15 + 0.85 * r, gr: 0.15 + 0.85 * r }; P.hl = mix(this.hang(1, P), S.h1, r); P.hr = mix(this.hang(-1, P), S.h2, r); this.walk(P, S, dt);
    if (this.phase === "reach" && t > 0.9) { this.phase = "drag"; this.t = 0; } return (this.P = this.fit(P));
  }
}
const bigStep = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.2, wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const TURN = 1 / 2.2; // 1/m
/** Is somebody at (x, y) right before a two-wheeler at q {x, y, h}, so that it must not set off yet? */
export function inWay(q, x, y) { const c = Math.cos(q.h), s = Math.sin(q.h), f = (x - q.x) * c + (y - q.y) * s, l = Math.abs((y - q.y) * c - (x - q.x) * s); return f > 0.3 && f < 2 && l < (f > 0.9 ? 0.7 : 0.5); }
/** On by e m and round by t rad from (x, y, h), the middle: the back wheel (BACK m behind it) follows where it points, the front one swings. (Turned about its middle, whoever stood along a kerb could not leave it: the tail swung over it, whichever way they steered.) */
const BACK = 0.6, wheel = (x, y, h, t, e) => { const n = h + t; return [x + e * Math.cos(n) + BACK * (Math.cos(n) - Math.cos(h)), y + e * Math.sin(n) + BACK * (Math.sin(n) - Math.sin(h)), n]; };
/** How deep (m) a vehicle at (x, y), heading h, is over the kerb and in a wall, for joins' hit: the two added up. By the deeper of them all, whoever stood on the footway was 0.3 m "in" already, a wall no deeper: one rode from there into a house front on Tôn Thất Thiệp.
 *  built(x, y, r): a wall within r; over(x, y): m past the kerb line (falsy: it stands there anyway). */
export function offRoad(x, y, h, L, W, built, over) {
  let up = 0, wall = 0; if (built(x, y, (L + W) / 2)) for (const [X, Y, r] of bodyDiscs(x, y, h, W, L, true)) for (let t = 0.05; t < r && built(X, Y, r - t); t += 0.1) wall = Math.max(wall, t + 0.1);
  if (over) for (const f of [-0.32, 0, 0.32]) up = Math.max(up, Math.min(0.3, over(x + f * L * Math.cos(h), y + f * L * Math.sin(h)) - 0.1)); // (0.1 m over the line is nothing: a wheel that stood 1 cm over it where the kerb bends got no way on, 37 turns; at the wheels: with a tail that swings over the stone nobody on the kerb's line got away from it. They turned round over the footway, and over a man on it)
  return up + wall;
}
/** Who drives on from q {x, y, h}, where they got on, steers into the lane on their wheels: never sideways, never a jump. a: where the traffic has them {x, y, h, v}, moved to where they are, dt s on; false: they are there.
 *  A little too far forward they paddle back; beside their place in a queue that stands they wait until it moves. stop: somebody is on foot right before them (inWay).
 *  hit(x, y, h) → m, how deep they would stand in something there (hit.run: that is the running traffic, a queue: behind it they wait): they steer round it as tight as the wheel turns, else they wait, and after 1.5 s turn in several goes, as one does by hand: back with the wheel the other way, and on (one rode over the wheel of the bike that still lay before him). */
export function joins(q, a, dt, stop = false, hit = null) {
  const T = (q.trail ||= []), l = T[T.length - 1]; if (!l || Math.hypot(a.x - l.x, a.y - l.y) > 0.4) T.push({ x: a.x, y: a.y, h: a.h, s: l ? l.s + Math.hypot(a.x - l.x, a.y - l.y) : 0 });
  const D2 = (p) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2; while (T.length > 1 && D2(T[1]) <= D2(T[0])) T.shift(); const P = T.length > 1 ? T[0] : a; // (the way the lane took, from beside them on: aimed at where the traffic has them by then, they cut across the block at the next corner, and stuck at the kerb)
  const c = Math.cos(P.h), s = Math.sin(P.h), on = (P.x - q.x) * c + (P.y - q.y) * s + (P === a ? 0 : T[T.length - 1].s - P.s), off = (q.y - P.y) * c - (q.x - P.x) * s, v = a.v || 0, round = Math.abs(wrap(q.h - P.h));
  q.on = on; /* (how far on the traffic has them: the traffic behind looks out for them where they are, live.js strays) */ let w = Math.max(v > 0.3 ? 0 : -0.8, Math.min(v + 2.5, v + 0.8 * on)); if (round > 0.6) w = 2; /* (round first, slowly, as with feet near the ground) */ else for (const p of P === a ? [] : T) if (Math.abs(wrap(p.h - q.h)) > 0.5) { w = Math.min(w, Math.sqrt(4 + 5 * Math.max(0, p.s - P.s - 1))); break; } /* (they brake before the corner) */ q.held = stop ? (q.held || 0) + dt : 0; if (stop && q.held < 4) w = 0; /* (who will not go on is gone round, as whatever stands there) */
  if (hit && w < 0 && hit(q.x - 0.3 * Math.cos(q.h), q.y - 0.3 * Math.sin(q.h), q.h) > hit(q.x, q.y, q.h) + 0.02) w = 0;
  let bend = null; if (hit && w > 0) { // (the way they would take as an arc, and if that is shut the nearest one that is not)
    const now = hit(q.x, q.y, q.h), d0 = (q.deep = Math.min(q.deep ?? 9, now)), D = 1.2 + (q.w || 0) ** 2 / 6, want = clamp(wrap(P.h - Math.max(-0.9, Math.min(0.9, Math.atan2(off, 2.5 + 0.5 * v))) - q.h) / 1.2, -TURN, TURN);
    const roll = (k, D, [x, y, h] = [q.x, q.y, q.h], b = now) => { let l = 0; for (const e = Math.sign(D) * 0.2; l + 0.2 <= Math.abs(D) + 1e-6; l += 0.2) { const p = wheel(x, y, h, k * e, e), v = hit(...p); if (v > b + 0.005) break; [x, y, h] = p; b = Math.max(d0, Math.min(b, v)); } return [l, [x, y, h], b]; }, clear = (k, D) => roll(k, D)[0] > Math.abs(D) - 0.2 - 1e-6; /* (never deeper; out of it they may always go) */
    if (q.rev > 0) { bend = -q.side * TURN; if (clear(bend, -0.3)) { w = -0.6; q.rev -= 0.6 * dt; } else { q.rev = 0; w = 0; } }
    else if (!clear(want, D)) { const queue = hit.run > 1 || (hit.run && round < 1); /* (who still faces against the lane does not wait for one of it who stands: that one waits for them; three stood nose to nose for minutes) */ bend = [-1, -0.6, -0.3, 0, 0.3, 0.6, 1].map((k) => k * TURN).sort((a, b) => Math.abs(a - want) - Math.abs(b - want)).find((k) => clear(k, D)) ?? NaN; if (bend === bend) w = Math.min(w, 1.5); else { bend = w = 0; if (!queue) q.shut = (q.shut || 0) + dt; } }
    if (q.turns > 1) w = Math.min(w, 0.8); /* (walked out, feet down) */ if (!(q.rev > 0) && q.shut > (q.turns > 1 ? 15 : 1.5)) { /* (twice was enough: they put their feet down and wait until a way is free) */ q.shut = 0; if (!q.turns) q.at = [q.x, q.y]; q.turns = (q.turns || 0) + 1; const s = Math.sign(want) || 1, far = (k) => { const [l, p, b] = roll(-k * TURN, -1.2); return l && Math.max(...[k, k / 2, 0].map((u) => roll(u * TURN, 3, p, b)[0])); }, [f, g] = [far(s), far(-s)]; q.side = Math.abs(f - g) > 0.3 ? (f > g ? s : -s) : q.turns % 4 < 2 ? s : -s; /* (the way round that leads furthest; as good as each other: by turns) */ q.rev = 1.2; }
  }
  if (q.turns && Math.hypot(q.x - q.at[0], q.y - q.at[1]) > 3) q.turns = 0; /* (they got away) */ const h0 = q.h; w = q.w = (q.w || 0) + Math.max(-4 * dt, Math.min(2.5 * dt, w - (q.w || 0)));
  const to = wrap(P.h - Math.max(-0.9, Math.min(0.9, Math.atan2(off, 2.5 + 0.5 * v))) - q.h), most = Math.min(Math.max(0, w) * TURN, 2.5 / Math.max(w, 0.1)) * dt; /* (a circle of 2.2 m; never more than 2.5 m/s² to the side) */ const [nx, ny, nh] = wheel(q.x, q.y, q.h, bend === null ? Math.max(-most, Math.min(most, to * Math.min(1, 4 * dt))) : bend * w * dt, w * dt); q.h = nh;
  const in1 = hit && w ? hit(nx, ny, q.h) : 0, more = in1 > (q.deep || 0) + 0.01 ? in1 - hit(q.x, q.y, h0) : 0; if (!more) q.crept = 0; if (more > 0.0002 || (q.crept || 0) + more > 0.015) { /* (deeper, that is: along somebody who touches them they may ride away) */ q.h = h0; w = q.w = 0; q.shut = (q.shut || 0) + dt; } /* (still rolling on when they mean to go back: the brake) */ else { q.x = nx; q.y = ny; q.crept = Math.max(0, (q.crept || 0) + more); } const there = P === a && Math.abs(on) < 0.04 && Math.abs(off) < 0.03 && Math.abs(wrap(q.h - a.h)) < 0.02;
  Object.assign(a, { x: q.x, y: q.y, h: q.h, v: Math.abs(w) }); return !there;
}
