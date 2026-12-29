// Lifting a two-wheeler that lies on the road, and getting on it: where the hips, hands and feet of whoever does it are from moment to moment, and
// how the bike leans, which follows the hands. Which way it fell and why is not asked here. The sequence is that of riding schools (bars turned, down with
// a straight back, one hand on the lower grip and one on the saddle's edge, up from the legs, against the hip, stand down); its times are ours, by eye:
// no recording of it with a licence was found. pose.js (poseMount) sets the bones, features/living.js says who and when.
// All places are in the bike's own frame seen from its rider's side: x towards them, y up from the road under it, z forward (m); `at` brings them to the scene.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";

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

export class Mount {
  /** B: places(); p {x, y, h}: where the bike is; side: 1 from its left, -1 from its right; k: how tall they are (chars.json scale); kg: the bike; W: its breadth as a body; lean: rad it lies towards them (0: it stands);
   *  ground(x, y) → height; tilt [up ahead, up on the left] rad of the road; through: over the step, not over the saddle; rate: how fast; bike, rider: of the one in front, for whoever helps or sits behind (dz m from the rear seat). */
  constructor({ B, p, side = 1, k = 1, kg = 100, W = 0.7, lean = 0, ground = () => 0, tilt = [0, 0], through = B.step < 0.58, rate = 1, rider = null, dz = 0, from } = {}) {
    Object.assign(this, { B, p, side, k, kg, W, ground, tilt: [tilt[0], tilt[1] * side], through, rate, rider, dz, t: 0, el: 0, done: false }); this.base = ground(p.x, p.y);
    this.bike = rider?.bike || { a: lean, steer: 0, stand: !lean, push: 0, held: 0, down: lean > 0.3 }; if (from && lean > 0.3 && !rider) this.bike.steer = 0;
    this.phase = this.bike.down ? "reach" : "board"; this.kick = B.stand && (side > 0 || !lean) ? 0.145 * side : 0; /* (the stand is on the left; from the right it is only there to be put up) */ const f = from ? this.local(from.x, from.y) : this.start; this.P = this.stands(f[0], f[2] ?? f[1], from?.yaw != null ? wrap((from.yaw - this.th) * side) : -Math.PI / 2); if (this.bike.down && this.P.yaw > Math.PI / 2) this.P.yaw -= 2 * Math.PI; /* (the short way round to it) */ this.was = this.P; if (!lean && !rider) this.bike.a = this.kick;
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
    const r = a + this.tilt[1], c = Math.cos(r), s = Math.sin(r), t = this.tilt[0], X = x * c + y * s, Y = y * c - x * s + Math.max(0, 0.49 * Math.sin(Math.abs(a)) - 0.57 * Math.cos(a)) * this.W; // (raised as live.js draws one that lies)
    return [X, Y * Math.cos(t) + z * Math.sin(t), z * Math.cos(t) - Y * Math.sin(t)];
  }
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
    return { h1, h2, hips: [hx, hip, M[2]], lean: l, foot: Math.max(M[0] + rx + 0.5 * Math.sin(l) * TRUNK * k + 0.03, hx - 0.08), z: M[2], up };
  }

  /** On by dt s. → the pose; `done` once they sit and the other one too. */
  step(dt) {
    if (this.done) return this.P; this.saddled = !this.rider && (this.phase === "sits" || this.phase === "off"); const { bike, B, k } = this; dt *= this.rate; this.t += dt; this.el += dt; const go = (ph) => { this.phase = ph; this.t = 0; this.was = this.P; }, t = this.t;
    if (this.phase === "reach" || this.phase === "lift" || this.phase === "hold") {
      const S = this.squat(), W = this.was; let P;
      if (this.phase === "reach") { // down beside it, the hands to their holds; the bars turned towards them by the hand that has the grip
        const u = ss(t / 0.8), r = ss((t - 0.2) / 0.55); P = { ...W, hips: mix(W.hips, S.hips, u), yaw: W.yaw + (-Math.PI / 2 - W.yaw) * u, lean: W.lean + (S.lean - W.lean) * u, nod: 0.35 * u, fl: W.fl, fr: W.fr, gl: 0.15 + 0.85 * ss((t - 0.2) / 0.7), gr: 0.15 + 0.6 * ss((t - 0.2) / 0.7) }; P.hl = mix(this.hang(1, P), S.h1, r); P.hr = mix(this.hang(-1, P), S.h2, r);
        this.walk(P, S, dt); if (!this.rider) bike.steer = BAR * ss((t - 0.8) / 0.35); if (t > 1.15 && !this.rider) { go("lift"); } if (this.rider && t > 0.8) { go("lift"); bike.help = true; }
      } else {
        if (this.phase === "lift" && !this.rider) { // what is in the hands slows them: the bike's weight at its lean, about the tyres
          const rest = -this.tilt[1], a = bike.a - rest, need = (this.kg * G * 0.5 * Math.max(0, Math.sin(a))) / 1.02, F = FORCE * k + (bike.help ? 260 : 0), heavy = this.kg > 40; bike.push = Math.min(1, bike.push + dt / 0.22);
          if (heavy && a < HALF && bike.held < 0.35) { bike.held += dt; bike.push = 0; } else bike.a = Math.max(rest, bike.a - (clamp(FAST * (1 - need / F) ** 1.5, 0.22, 1.6) * bike.push * (0.3 + 0.7 * ss(a / 0.18)) * dt) / 1.02);
          bike.steer = BAR * ss((a - 0.1) / 0.6); if (a < 0.004) { bike.a = rest; bike.down = false; go(this.kick ? "hold" : "board"); }
        }
        P = { ...this.P, hips: S.hips, yaw: -Math.PI / 2, lean: S.lean, nod: 0.35 - 0.2 * S.up, hl: S.h1, hr: S.h2, gl: 1, gr: 0.75 }; this.walk(P, S, dt);
        if (this.phase === "hold") { // against the hip; the foot finds the stand and puts it down, then the bike is let onto it
          if (!this.planted) { if (!this.square(P)) { this.t = 0; return (this.P = this.fit(P)); } this.planted = P.fr; this.t = 0; }
          const s = B.stand, rf = this.planted, rg = [...rf.slice(0, 3), -0.7], f = (x, y, z) => [x, this.road(x, z) + y, z, -0.6], h = this.t; P.fr = track([[0, rf], [0.12, rf], [0.34, f(s[0] + 0.21, 0.2, s[2] - 0.06)], [0.5, f(s[0] + 0.2, 0.12, s[2] + 0.06)], [0.66, f(s[0] + 0.24, 0.13, s[2] + 0.06)], [0.95, rg]], h); this.free = "fr"; const u = ss(h / 0.35); P.yaw += 0.9 * u; P.hr = mix(P.hr, this.on([0.09, B.seat[1] + 0.015, B.grip[2] - 0.5]), u); P.hips = [P.hips[0] + 0.06 * u, P.hips[1], P.hips[2]];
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
    const over = this.through ? [[1.4, [0.3, Math.max(0.4, B.step + 0.13), B.gap, -0.2]], [1.6, [0.07, Math.max(0.42, B.step + 0.15), B.gap - 0.01, 0]], [1.78, [-0.18, Math.max(0.4, B.step + 0.1), B.gap - 0.02, 0]]] : [[1.36, [0.62, top - 0.16, Z - 0.6, -0.9]], [1.62, [0.05, top + 0.1, Z - 0.52, -0.5]], [1.82, [-0.32, 0.66, Z - 0.3, -0.2]]], a0 = this.kick, hz = this.through ? Z - 0.13 : Z + 0.02, up = ss((t - 2.12) / 0.35);
    if (this.kick) bike.a = a0 + (-this.tilt[1] - a0) * up; bike.steer = bike.steer * Math.exp(-0.2) || 0; if (t > 2.62) bike.stand = false;
    const kicks = (s, at) => (this.kick * s > 0 ? [[2.4, at], [2.55, [s * 0.32, at[1] + 0.09, fz - 0.05, s * 0.1]], [2.76, [s * 0.31, at[1] + 0.1, fz - 0.36, s * 0.15]], [2.98, at]] : []), end = this.kick ? 3 : 2.25, look = track([[0, 0], [0.3, 0], [0.62, 1.15], [0.9, 1.15], [1.2, 0]], t);
    const P = { hips: track([[0, W.hips], [0.5, [Math.max(0.47, this.flank(Z) + 0.28), r0 + H * 0.97, Z + 0.03]], [1.15, [Math.max(0.46, this.flank(Z) + 0.27), r0 + H * 0.97, Z]], [1.36, [this.through ? 0.36 : 0.55, Math.max(r0 + H * 0.985, S[1] + (this.through ? 0.03 : 0.1)), hz]], [1.64, [this.through ? 0.21 : 0.34, Math.max(r0 + H * 0.985, S[1] + (this.through ? 0.04 : 0.11)), hz]], [2.05, S]], t), yaw: track([[0, W.yaw], [0.6, Math.max(-0.5, W.yaw)], [1.15, -0.25], [1.85, 0]], t), lean: track([[0, W.lean], [0.55, 0.1], [1.15, 0.2], [1.6, this.through ? 0.12 : 0.5], [2.15, 0.18]], t), look, twist: 0.3 * look, nod: 0.05 + 0.25 * ss((t - 1.1) / 0.3) * (1 - ss((t - 1.9) / 0.3)), gl: track([[0, W.gl], [0.35, 1]], t), gr: track([[0, W.gr], [0.6, 0.1], [0.95, 0.1], [1.33, 1]], t) };
    P.hl = t < 0.35 ? mix(W.hl, G1, ss(t / 0.35)) : G1; const h = this.hang(-1, P), lift = [G2[0] * 0.2 + 0.1, G2[1] + 0.13, G2[2] - 0.16]; P.hr = t < 0.6 ? mix(W.hr, h, ss(t / 0.6)) : t < 0.85 ? h : track([[0.85, h], [1.12, lift], [1.32, G2]], t);
    P.fl = track([[0, W.fl], [0.12, W.fl], [0.28, mid(W.fl, near, 0.05)], [0.45, near], [1.98, nearUp], ...kicks(1, nearUp)], t); if (t > 0.45 && t < 1.98) P.fl = this.toes(0.36, fz, 0.1, P.hips); /* (flat for as long as the leg reaches) */ P.fr = track([[0, W.fr], [0.45, W.fr], [0.62, mid(W.fr, back, 0.05)], [0.8, back], [1.15, back], ...over, [2.08, across], ...kicks(-1, across)], t);
    if (t >= end) { this.phase = "sits"; this.t = 0; this.was = P; } return P;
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
const bigStep = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.2, wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
/** Who drives on from q {x, y, h}, where they got on, steers into the lane on their wheels: never sideways, never a jump. a: where the traffic has them {x, y, h, v}, moved to where they are, dt s on; false: they are there.
 *  A little too far forward they paddle back; beside their place in a queue that stands they wait until it moves. */
export function joins(q, a, dt) {
  const c = Math.cos(a.h), s = Math.sin(a.h), on = (a.x - q.x) * c + (a.y - q.y) * s, off = (q.y - a.y) * c - (q.x - a.x) * s, v = a.v || 0, round = Math.abs(wrap(q.h - a.h));
  let w = Math.max(v > 0.3 ? 0 : -0.8, Math.min(v + 2.5, v + 0.8 * on)); if (round > 0.6) w = 2; /* (round first, slowly, as with feet near the ground) */ w = q.w = (q.w || 0) + Math.max(-4 * dt, Math.min(2.5 * dt, w - (q.w || 0)));
  const to = wrap(a.h - Math.max(-0.9, Math.min(0.9, Math.atan2(off, 2.5 + 0.5 * v))) - q.h), most = Math.min(Math.max(0, w) / 2.2, 2.5 / Math.max(w, 0.1)) * dt; /* (a circle of 2.2 m; never more than 2.5 m/s² to the side) */ q.h += Math.max(-most, Math.min(most, to * Math.min(1, 4 * dt)));
  q.x += Math.cos(q.h) * w * dt; q.y += Math.sin(q.h) * w * dt; const there = Math.abs(on) < 0.04 && Math.abs(off) < 0.03 && Math.abs(wrap(q.h - a.h)) < 0.02;
  Object.assign(a, { x: q.x, y: q.y, h: q.h, v: Math.abs(w) }); return !there;
}
