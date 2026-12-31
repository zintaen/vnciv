// Movement of any body of body.js. A clip is turns of the bones, and the pelvis and feet in leg lengths, so it knows nothing
// of the body; the solver puts the feet where the clip has them on the ground, keeps them there while they carry weight, and
// holds arms and thighs clear of a stout trunk. Clips and their sources: tools/people/motion.py.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { unpack } from "./body.js";

export async function loadMoves(res) {
  const [m, b, at] = await unpack(res), nj = m.joints.length, C = {}; for (const c of m.clips) C[c.name] = { ...c, q: new Int16Array(b, at + c.q, c.n * nj * 4), p: new Float32Array(b, at + c.p, c.n * 13), on: new Uint8Array(b, at + c.on, c.n * 2) }; return { joints: m.joints, clips: C };
}
const V = (...p) => new Vector3(...p), Q = () => new Quaternion(), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mod = (x, n) => ((x % n) + n) % n, ss = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const a = V(), b = V(), c = V(), d = V(), e = V(), q = Q(), r = Q(), u = Q(), a2 = V(), w0 = Q(), b_ = V(), b0 = V(), UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0), FWD = new Vector3(0, 0, 1);
// a hand at ease, degrees at knuckle, middle and end joint, index to little finger: the clip "Rest" of Handcraft (MIT, Kevin Ngo; LICENSES/people-motion.md), a tenth more for hanging hands
const REST = [[14, 21, 10], [19, 26, 13], [23, 31, 14], [30, 34, 15]];
/** The turn of q about the unit axis x. */
const twist = (q, x, o) => { const k = q.x * x.x + q.y * x.y + q.z * x.z; return o.set(x.x * k, x.y * k, x.z * k, q.w).normalize(); };

/** The turn that brings a hanging arm to point to d (in the chest's frame; side 1 left, −1 right) without a jump anywhere an arm can point. NATURE: how
    the bone rolls, raised in the plane of the shoulder blade not at all, sideways or forwards so that both end the same. SKIN: how the skin of the
    shoulder follows, by the shortest way from where it lies at rest; what lies between the two is spread along the arm. */
const aim = (x, y, z) => { const a = new Vector3(x, y, z).normalize(); return [a, Q().setFromUnitVectors(DOWN, a)]; }, NATURE = aim(0.539, -0.342, 0.77), SKIN = aim(0.71, -0.5, 0.5), d1 = V();
export function armTurn(d, side, o = new Quaternion(), way = NATURE) { d1.set(d.x * side, d.y, d.z); o.setFromUnitVectors(way[0], d1).multiply(way[1]); if (side < 0) { o.y = -o.y; o.z = -o.z; } return o; }
/** The roll (rad) about its own length that a turn t has beyond the skin's. */
const rollOf = (t, side, d = V().copy(DOWN).applyQuaternion(t)) => { const n = armTurn(d, side, Q(), SKIN).invert().multiply(t); return 2 * Math.atan2(n.w < 0 ? -n.y : n.y, Math.abs(n.w)); };

export class Mover {
  /** D the body data, M the moves, B a shape(); clips: the walk and run it uses (each person their own). */
  constructor(D, M, B, { clips, bones = null, phase = 0, easy = 0 } = {}) {
    this.easy = easy; // (1 or -1: stands with the weight on the left or right leg; 0: on both)
    this.D = D; this.M = M; this.B = B; this.bones = bones; const f = B.spec.sex === "m" ? "m" : "f"; this.set = { idle: "idle", walk: `walk_${f}`, run: "run_m", ...clips };
    const R = B.rig, i = D.bone, n = R.n; this.W = Array.from({ length: n }, Q); this.P = Array.from({ length: n }, V); this.L = Array.from({ length: n }, Q); this.nj = M.joints.map((j) => i[j]); this.phase = phase; this.t = phase * 7;
    this.leg = R.off[i.shin_L].length() + R.off[i.foot_L].length(); this.ankle = R.pos[i.foot_L].y; this.k = Math.sqrt(0.87 / this.leg); // (how quick the steps of these legs are: Froude)
    this.pos = V(); this.yaw = 0; this.speed = 0; this.feet = ["L", "R"].map((s, k) => ({ s, k, at: V(), off: V(), lock: null, air: 0, toe: R.off[i[`toes_${s}`]].clone(), flat: R.off[i[`toes_${s}`]].clone().setY(-this.ankle), jh: R.pos[i[`toes_${s}`]].y, heel: new Vector3(0, -this.ankle, -0.052 * this.leg), hip: i[`thigh_${s}`], knee: i[`shin_${s}`], an: i[`foot_${s}`], toes: i[`toes_${s}`], sg: k ? -1 : 1, twist: 0 }));
    const old = clamp((B.spec.age - 55) / 28, 0, 1.1); this.stoop = old && Object.entries({ spine2: 5, spine3: 9, neck: 7, head: -15, upperarm_L: -12, upperarm_R: -12 }).map(([b, x]) => { const w = R.rot[i[b]]; return [i[b], w.clone().invert().multiply(Q().setFromAxisAngle(new Vector3(1, 0, 0), (x * old) / 57.3)).multiply(w)]; }); // (from about 55 on the upper back rounds, the head comes forward and still looks ahead)
    // how this person walks: everybody a little otherwise; women swing their arms less wide than the one recorded; with age (from about 55) steps and arm swings get shorter, the feet are lifted less, the knees stay bent. The shares are ours, after what gait studies of old people agree on, not one study's numbers
    const h = (n) => { const x = Math.sin((phase + 0.137) * 91.7 * n) * 43758.5; return x - Math.floor(x) - 0.5; }; const far = (n) => clamp((h(n) + h(n + 10) + h(n + 20)) * 2, -1.6, 1.6); /* (as people lie about their mean: one is one standard deviation) */ this.manner = { swing: (f === "f" ? 0.74 : 0.95) * (1 - 0.4 * old) * (1 + 0.3 * far(1)) /* (53 ± 17 degrees in grown people: Mirelman 2015) */, weak: [far(31) > -0.43 ? 1 : 0, 0.55 + 0.4 * (h(5) + 0.5)] /* (one arm swings less, in two of three the right one: Killeen 2018) */, elbow: (f === "f" ? 0.14 : 0.03) + 0.12 * (h(2) + 0.5) + 0.12 * old, stride: (1 - 0.2 * old) * (1 + 0.06 * far(3)), lift: 1 - 0.4 * old, low: 0.02 * old, twist: 1 + 0.5 * h(4) };
    this.run = 0; this.old = old; this.hand(); if (B.kept) { const { wide, fold, rooms, tips, line } = B.kept; Object.assign(this, { wide, fold, rooms, line }); this.feet.forEach((ft, k) => { ft.tip = tips[k]; }); return; } /* (worked out before: keep.js) */ this.girth();
    for (const ft of this.feet) { const o = R.pos[ft.toes], t = V(); let z = -9; for (let v = 0; v < D.nb; v++) if (D.ji[v * 4] === ft.toes) { a.fromArray(B.V, v * 3).sub(o).applyQuaternion(q.copy(R.rot[ft.toes]).invert()); if (a.z > z) { z = a.z; t.copy(a); } } ft.tip = new Vector3(t.x, -ft.jh, z * 0.95); } // the sole under the toes' tips
    this.upright();
  }

  /** How a body stands: ear, shoulder, hip and knee over one line a little before the ankles, a stooped one with the hips back until its weight is over the same place.
      line: [rad the trunk leans, rad the neck (whose head stays level), leg lengths the hips stand further on]. The recorded man stood hips back, and the mesh of a man has its neck forward. */
  upright() {
    const { D, B, P } = this, I = D.bone, h = I.head, S = this.stoop, V_ = B.V, T = this.line = [0, 0, 0]; let far = 0, ear = 0, n = 0; for (let i = 0; i < D.nb; i++) if (D.ji[i * 4] === h) far = Math.max(far, V_[i * 3]); for (let i = 0; i < D.nb; i++) if (D.ji[i * 4] === h && V_[i * 3] > 0.93 * far) { ear += V_[i * 3 + 2]; n++; } const own = V(0, 0, ear / n - B.J.head.z);
    const look = () => { const o = { hip: 0, sh: 0, ear: 0, all: 0, up: 0, neck: 0 }, L = this.poses([["idle", 8]]), z = (b) => (P[I[`${b}_L`]].z + P[I[`${b}_R`]].z) / 2; L.slice(0, 8).forEach((f) => { f(); const a = z("foot"), hip = z("thigh"), sh = z("upperarm"), e = P[h].z + a2.copy(own).applyQuaternion(this.W[h]).z, k = z("shin"); o.hip += (hip - a) / 8; o.sh += (sh - hip) / 8; o.ear += (e - sh) / 8; o.up += (P[I.upperarm_L].y - P[I.spine].y) / 8; o.neck += (P[h].y - P[I.neck].y) / 8; o.all += (0.08 * e + 0.1 * z("forearm") + 0.24 * (sh + hip) + 0.14 * (hip + k) + 0.045 * (k + a) + 0.015 * 2 * a - 1.02 * a) / 8; }); L[8](); return o; }, tuck = this.tuck;
    this.tuck = false; this.stoop = null; for (let i = 0; i < 4; i++) { const o = look(); T[2] += (0.016 * B.H - o.hip) / this.leg; T[0] -= o.sh / o.up; T[1] -= (o.ear - 0.008 * B.H) / o.neck; T[0] = clamp(T[0], -0.13, 0.13); T[1] = clamp(T[1], -0.3, 0.12); }
    if (S) { const w = look().all; this.stoop = S; for (let i = 0; i < 3; i++) T[2] -= (look().all - w) / this.leg; } this.tuck = tuck;
  }

  /** Thick thighs set the feet apart. */
  girth() {
    const { D, B } = this, A = B.J.thigh_L, ax = B.J.shin_L.clone().sub(A), l = ax.length(); ax.divideScalar(l); let m = 0; for (let i = 0; i < D.nb; i++) { if (D.part[i] !== 2) continue; a.fromArray(B.V, i * 3).sub(A); const t = a.dot(ax) / l; if (t > 0.22 && t < 0.5) m = Math.max(m, t * l * ax.x - a.x); } // (inwards)
    this.wide = clamp((m / A.x - 0.79) / 0.16, 0, 1) * 0.028 * this.leg;
    // and a stout calf meets the thigh sooner: how far the knee bends before 0.4 of a thigh's length above and below it they press each other in by more than a quarter
    const K = B.J.shin_L, back = (E) => { const u = E.clone().sub(K), n = u.length(); u.divideScalar(n); let z = 0; for (let i = 0; i < D.nb; i++) { if (D.part[i] !== 2 || B.V[i * 3] < 0) continue; a.fromArray(B.V, i * 3).sub(K); const t = a.dot(u) / l; if (t > 0.34 && t < 0.46) z = Math.max(z, t * l * u.z - a.z); } return z; };
    this.fold = Math.PI - 2 * Math.asin(clamp((0.75 * (back(A) + back(B.J.foot_L))) / (0.8 * l), 0, 0.9));
  }

  /** How the fingers of a hand at ease lie: side by side, softly bent, the little finger most; they give a little with the step. */
  hand() {
    const R = this.B.rig, I = this.D.bone; this.ease = []; for (const [s, sg] of [["L", 1], ["R", -1]]) { const side = (f) => { const o = R.off[I[`${f}_2_${s}`]]; return Math.atan2(o.z, -o.y); }, mid = side("middle");
      const flex = (n) => { const o = R.off[I[`${n}_${s}`]]; return Math.atan2(-sg * o.x, -o.y); };
      ["index", "middle", "ring", "pinky"].forEach((f, i) => { const f2 = flex(`${f}_2`), pip = flex(`${f}_3`) - f2, own = [f2 - flex(`${f}_1`), pip, 0.5 * pip]; /* (how far the mesh's own fingers are bent) */ const sp = q.setFromAxisAngle(b.set(1, 0, 0), side(f) - mid + [0.14, 0.01, -0.08, -0.28][i]).clone(); for (let k = 1; k < 4; k++) { const e = clamp(REST[i][k - 1] / 57.3 - own[k - 1], -0.15, 0.6), m = [1.45, 1.75, 0.95][k - 1] - own[k - 1]; this.ease.push([I[`${f}_${k}_${s}`], k === 1 ? sp : null, -sg * e, -sg * m, sg, 0.5 * i, Q().setFromAxisAngle(V(1, 0, 0), side(f) - mid + [0.08, 0, -0.08, -0.18][i])]); } }); // (last: the fingers lie side by side in a fist, their fan undone before they bend)
      const to = V().set(-sg * 0.42, -0.8, 0.42).normalize(), th = Q().setFromUnitVectors(R.off[I[`thumb_2_${s}`]].clone().normalize(), to); // (the thumb lies beside the index finger)
      const T = [1, 2, 3].map((k) => R.off[I[`thumb_${Math.min(3, k + 1)}_${s}`]].clone().normalize()), G = [V(-sg * 0.7, -0.6, 0.3), V(-sg * 0.62, -0.68, -0.38), V(sg * 0.05, -0.3, -0.95)], C = []; let up = Q(); for (let k = 0; k < 3; k++) { const l = Q().setFromUnitVectors(T[k], G[k].normalize().applyQuaternion(up.clone().invert())); C.push(l); up = up.clone().multiply(l); } // (a fist: the thumb across the bent fingers)
      [[Q().slerp(th, 0.8), 0], [null, -0.05], [null, -0.12]].forEach(([sp, e], k) => { const open = Q().setFromAxisAngle(FWD, sg * e); if (sp) open.premultiply(sp); this.ease.push([I[`thumb_${k + 1}_${s}`], sp, sg * e, 0, sg, 1, C[k], open]); }); }
  }

  /** One joint of a hand, f from at ease (0) to a fist (1); sway: a little more or less of the bend. */
  grip(L, [i, sp, e, m, sg, , shut, open], f, sway = 0) {
    if (open) { L[i].copy(open).slerp(shut, f); return; }
    L[i].setFromAxisAngle(FWD, e + sway + (m - e) * f); q.identity().slerp(shut, f); L[i].multiply(q).premultiply(sp ? r.copy(sp).slerp(q.identity(), f) : q.invert()); // (all three joints bend in one plane)
  }

  /** The natural speed (m/s) of these legs with a clip. */
  natural(k) { return this.M.clips[this.set[k]].speed * this.leg * this.k; }

  /** One step of time at a speed (m/s); `turn` rad/s. ground(x, z) → height, if not flat. */
  update(dt, speed = this.speed, turn = 0, ground = null) {
    const C = this.M.clips, { idle, walk, run } = this.set, vw = this.natural("walk"), vr = this.natural("run"), to = speed > (this.running ? 0.78 : 0.88) * Math.sqrt(vw * vr) ? 1 : 0; // (nobody blends a walk with a run: he changes from one to the other)
    this.running = !!to; this.run = clamp(this.run + Math.sign(to - this.run) * dt / 0.32, 0, 1); const x = ss(this.run), a = speed / vw, b = speed / vr, w = a < 1 ? Math.pow(a, 0.6) : 1; // (slower: shorter steps, and fewer)
    const T = (c, r) => (c.n / c.fps / this.k) / r, cad = 1 / ((1 - x) / T(C[walk], a < 1 ? Math.max(0.35, a / (w || 1)) : Math.pow(a, 0.75)) + x / T(C[run], Math.pow(b, 0.3))) * (1 - (1 - x) * (1 - this.manner.stride)) /* (who takes short steps takes more of them; divided by, the old took the longest: a hip swung 59 degrees at 1.3 m/s, 138 measured walkers 37 to 52, Van Criekinge 2023) */, S = (speed * cad) / this.leg; // seconds a cycle, and its length in legs
    this.rate = (x < 0.5 ? T(C[walk], 1) : T(C[run], 1)) / cad || 1; const nat = (1 - x) * w * C[walk].speed * (C[walk].n / C[walk].fps) + x * C[run].speed * (C[run].n / C[run].fps); this.scale = nat > 1e-4 ? S / nat : 1; this.gait = speed < 0.02 ? 0 : w + x; this.speed = speed; this.t += dt; this.yaw += turn * dt; if (speed > 0.01) this.phase = mod(this.phase + dt / cad, 1);
    this.pos.x += Math.sin(this.yaw) * speed * dt; this.pos.z += Math.cos(this.yaw) * speed * dt;
    this.solve([[C[idle], (1 - x) * (1 - w)], [C[walk], (1 - x) * w], [C[run], x]].filter(([, v]) => v > 1e-5), dt, ground); this.live(dt); return this;
  }

  /** The bones for a set of weighted clips at the present phase. */
  solve(mix, dt, ground) {
    if (this.tuck !== false) for (const [cl] of mix) this.room(cl); // (first: it poses the same bones)
    const { D, M, W, P, L } = this, R = this.B.rig, I = D.bone, nj = this.nj.length, leg = this.leg, H = c.set(0, 0, 0).clone(), F = [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]]; for (const l of L) l.identity(); let acc = 0; this.still = mix.reduce((s, [c, w]) => s + (c.speed ? 0 : w), 0);
    for (const [cl, w] of mix) {
      const x = cl.speed ? this.phase * cl.n : mod(this.t * cl.fps, cl.n), i0 = Math.floor(x) % cl.n, i1 = (i0 + 1) % cl.n, f = x - Math.floor(x); acc += w; const s = w / acc;
      for (let j = 0; j < nj; j++) { const o = i0 * nj * 4 + j * 4, p = i1 * nj * 4 + j * 4; q.fromArray(cl.q, o).normalize(); r.fromArray(cl.q, p).normalize(); q.slerp(r, f); const l = L[this.nj[j]]; if (acc === w) l.copy(q); else l.slerp(q, s); }
      const at = (k) => cl.p[i0 * 13 + k] * (1 - f) + cl.p[i1 * 13 + k] * f; H.x += w * at(0); H.y += w * at(1); H.z += w * at(2);
      for (let k = 0; k < 2; k++) { const o = 3 + k * 5, G = F[k]; for (let z = 0; z < 5; z++) G[z] += w * at(o + z); G[5] += w * (cl.speed ? cl.on[i0 * 2 + k] : 0); G[6] += cl.speed ? w : 0; }
    }
    { const y = this.manner, g = clamp(this.gait || 0, 0, 1) * (1 - this.run), mean = this.mean(mix[mix.length - 1][0]); if (g > 0) for (const s of ["L", "R"]) { const u = I[`upperarm_${s}`]; q.copy(L[u]); L[u].copy(mean[u]).slerp(q, 1 + (y.swing * (y.weak[0] === (s === "L" ? 0 : 1) ? y.weak[1] : 1) - 1) * g); L[I[`forearm_${s}`]].multiply(q.setFromAxisAngle(a.set(1, 0, 0), -y.elbow * g)); } H.y -= y.low * g; if (this.line) H.z += this.line[2] * this.still; H.y += 0.02 * this.still; /* (as high as the legs reach: `drop` lets it down) */ for (const G of F) G[1] = Math.max(0, G[1]) * (1 + (y.lift - 1) * g); }
    if (this.easy && this.still > 0.01) this.rest(L, H, F, this.easy, this.still);
    for (const j of this.ease) this.grip(L, j, Math.max(this.fist || 0, 0.55 * this.run, this.easy ? 0.16 * this.still : 0), -j[4] * 0.05 * Math.min(1, this.gait || 0) * Math.sin(6.2832 * this.phase + (j[4] > 0 ? 0 : 3.14) - j[5])); if (this.line) { const [t, n] = this.line, x = t * this.still; for (const [b, y] of [["hips", x], ["neck", n], ["head", -x - n]]) L[I[b]].multiply(q.setFromAxisAngle(a.set(1, 0, 0), y)); for (const s of ["L", "R"]) L[I[`upperarm_${s}`]].premultiply(q.setFromAxisAngle(a.set(1, 0, 0), -x)); /* (the arms hang) */ } if (this.stoop) for (const [i, k] of this.stoop) L[i].multiply(k); this.shape?.(L); // (posture or an upper body of its own may change turns here)
    const Y = u.setFromAxisAngle(UP, this.yaw).clone(), gy = (x, z) => (ground ? ground(x, z) : 0), base = ground ? gy(this.pos.x, this.pos.z) : 0; W[0].copy(Y); P[0].copy(this.pos); P[0].y = base;
    const hips = I.hips; W[hips].copy(Y).multiply(L[hips]); P[hips].set(H.x * leg, this.ankle + H.y * leg, H.z * leg).applyQuaternion(Y).add(P[0]); this.chain(hips);
    // the feet: the point under the ball or the heel is where the clip has it; once it carries weight it stays
    let drop = 0; for (const ft of this.feet) {
      const G = F[ft.k], h = clamp(G[3], -1, 1), H1 = Math.max(0, h), H2 = Math.max(0, -h), wt = W[ft.toes], yaw = G[4]; a.set(G[0] * leg + ft.sg * this.wide * (1 + this.run), Math.max(0, G[1]) * leg, G[2] * leg * this.scale).applyQuaternion(Y).add(P[0]); a.y += gy(a.x, a.z) - base; const on = G[6] < 0.02 || G[5] > 0.5 * G[6];
      if (!this.held && G[6] < 0.02 && !(ft.step > 0) && ft.off.length() > 0.045 * leg && !this.feet.some((f) => f.step > 0)) ft.step = 0.3; // (standing, turned round over its feet: one foot after the other is set down where it belongs)
      if (ft.step > 0) { ft.step -= dt; ft.lock = null; ft.off.multiplyScalar(Math.exp(-dt * 14)); a.y += 0.035 * leg * Math.sin(Math.PI * clamp(ft.step / 0.3, 0, 1)); } else if (on) { if (!ft.lock) { ft.lock = a.clone().add(ft.off); ft.lock.y = gy(ft.lock.x, ft.lock.z); } ft.off.copy(ft.lock).sub(a); if (ft.off.length() > 0.12 * leg) { ft.lock = null; if (ft.off.length() > 0.35 * leg) { ft.off.set(0, 0, 0); } } /* (put aside by more than a leg gives, walkers.js `around`: the foot goes along; left behind it drew the hips down to the ground) */ } else { ft.lock = null; ft.off.multiplyScalar(Math.exp(-dt * 14)); }
      a.add(ft.off); ft.on = on; if (on) ft.air = 0; ft.h = h; ft.at.copy(a);
      const g0 = gy(a.x, a.z), wa = W[ft.an], place = () => { b.copy(ft.toe).applyQuaternion(wa); b.y -= ft.jh; b.multiplyScalar(H1 - 1); q.setFromAxisAngle(UP, yaw + this.yaw); c.copy(ft.flat).sub(ft.heel).applyQuaternion(q); e.copy(ft.heel).applyQuaternion(wa).add(c); ft.goal.copy(a).add(b).addScaledVector(e, -H1); if (H2) { c.set(ft.tip.x, 0, ft.tip.z).applyQuaternion(q); d.copy(ft.tip).applyQuaternion(wt).sub(c); d.y += ft.jh; ft.goal.addScaledVector(d, -H2); } }; ft.goal ||= V(); place();
      const max = (0.9955 + (0.004 - 0.007 * this.old) * this.still) * leg, over = () => d.copy(ft.goal).sub(P[ft.hip]).length() - max;
let up = 0; a2.set(1, 0, 0).applyQuaternion(wa); w0.copy(wa); const tip = (m) => { wa.copy(w0).premultiply(q.setFromAxisAngle(a2, m)); place(); };
      if (on && h < 0.6 && over() > 0) { let hi = 0.6 * ss((0.6 - h) / 0.55); for (let i = 0; i < 9; i++) { const m = (up + hi) / 2; tip(m); if (over() > 0) up = m; else hi = m; } } // out of reach behind: the heel comes up sooner
      ft.rise = Math.max(Math.min(up, (ft.rise || 0) + dt * 4), (ft.rise || 0) * Math.exp(-dt * 11)); if (ft.rise > 1e-3) tip(ft.rise);
      // never through the ground, and a swinging foot clears it
      const low = () => Math.min(b.copy(ft.toe).applyQuaternion(wa).y - ft.jh, c.copy(ft.heel).applyQuaternion(wa).y, e.copy(ft.toe).applyQuaternion(wa).add(d.copy(ft.tip).applyQuaternion(wt)).y) + ft.goal.y - g0, clear = on ? 0 : 0.02 * leg * Math.min(1, 2.5 * (1 - h * h)) * ss((ft.air = ft.air + dt) / 0.12) * ss(this.until(mix, ft.k) / 0.14), k = clear - low(); if (k > 0) ft.goal.y += k;
      d.copy(ft.goal).sub(P[ft.hip]); const y = Math.sqrt(Math.max(0, max * max - d.x * d.x - d.z * d.z)); const near = on ? 1 : h > 0.5 ? ss(1 - (ft.goal.y - g0 - this.ankle) / (0.09 * leg)) : 0; drop = Math.max(drop, near * (-d.y - y)); // (a heel about to land already counts)
    }
    this.drop = drop = this.drop === undefined ? drop : this.drop + (drop - this.drop) * (1 - Math.exp(-dt * 15)); if (drop > 0) for (let i = hips; i < P.length; i++) P[i].y -= drop;
    for (const ft of this.feet) this.leg2(ft, dt);
    this.rhythm(); if (this.tuck !== false) { const o = [0, 0, 0, 0, 0, 0]; for (const [cl, w] of mix) { const R = this.room(cl), T = R[6], x = T && mod((this.t * cl.fps) / cl.n, 1) * T.length, i = x | 0, f = ss(x - i), g = T && T[i].map((v, j) => v + (T[(i + 1) % T.length][j] - v) * f), at = [0, 1, , , 2, 3]; for (let j = 0; j < 6; j++) o[j] += w * (T && at[j] !== undefined ? g[at[j]] : R[j]); } this.palm("L", o[2]); this.palm("R", o[3]); this.open("L", o[0], o[4]); this.open("R", o[1], o[5]); this.opened = Math.max(o[0], o[1]); } this.helpers(); if (this.bones) this.write();
  }

  /** At ease: the hips over one leg (e: 1 the left, -1 the right) and lower on the other side, whose knee gives and whose foot stands a little forward and out; the trunk comes back over them, the shoulders drop, the elbows give. w: how much of it. */
  rest(L, H, F, e, w) {
    const I = this.D.bone, turn = (n, x, first) => { q.setFromAxisAngle(FWD, x * w); if (first) L[I[n]].premultiply(q); else L[I[n]].multiply(q); }, G = F[e > 0 ? 1 : 0], tilt = 0.075 * e;
    H.x += 0.052 * e * w; H.y -= 0.004 * w; G[0] -= 0.030 * e * w; G[2] += 0.055 * w; G[4] -= 0.16 * e * w;
    turn("hips", tilt, true); turn("spine", -0.75 * tilt); turn("spine3", -0.6 * tilt); turn("neck", 0.2 * tilt); turn("head", 0.35 * tilt);
    for (const [s, k] of [["L", 1], ["R", -1]]) { turn(`clavicle_${s}`, -0.075 * k, true); turn(`upperarm_${s}`, 0.075 * k + 0.35 * tilt, true); L[I[`forearm_${s}`]].multiply(q.setFromAxisAngle(a.set(1, 0, 0), -(k === Math.sign(e) ? 0.20 : 0.30) * w)); }
  }

  /** Where the upper arms are on the mean of a clip. */
  mean(cl) { return ((this.means ||= {})[cl.name] ||= Object.fromEntries(["upperarm_L", "upperarm_R"].map((n) => { const j = this.M.joints.indexOf(n), s = [0, 0, 0, 0], nj = this.nj.length; for (let i = 0; i < cl.n; i++) { const o = (i * nj + j) * 4, sg = cl.q[o] * s[0] + cl.q[o + 1] * s[1] + cl.q[o + 2] * s[2] + cl.q[o + 3] * s[3] < 0 ? -1 : 1; for (let k = 0; k < 4; k++) s[k] += sg * cl.q[o + k]; } return [this.D.bone[n], Q().fromArray(s).normalize()]; }))); }

  /** Share of a cycle until foot k lands. */
  until(mix, k) { const c = mix[mix.length - 1][0], i = this.phase * c.n; if (!c.speed) return 1; let n = 1; while (n < c.n * 0.15 && !c.on[(Math.floor(i + n) % c.n) * 2 + k]) n++; return (n - (i % 1)) / c.n; }

  /** World turns and places of everything under bone i, from L. */
  chain(i) { const { D, W, P, L } = this, R = this.B.rig; for (let j = i + 1; j < W.length; j++) { const p = D.parent[j]; if (p < i) continue; let k = p; while (k > i) k = D.parent[k]; if (k !== i) continue; W[j].copy(W[p]).multiply(L[j]); P[j].copy(R.off[j]).applyQuaternion(W[p]).add(P[p]); } }

  leg2(ft, dt) {
    const { W, P } = this, R = this.B.rig, A = R.off[ft.knee].length(), Z = R.off[ft.an].length(), hip = P[ft.hip], wf = r.copy(W[ft.an]).clone(), wt = W[ft.toes].clone(); d.copy(ft.goal).sub(hip); const k0 = (0.99 + 0.0085 * this.still) * (A + Z), k1 = (0.0075 - 0.0065 * this.still) * (A + Z), dl = d.length(); let l = Math.max(Math.abs(A - Z) + 0.01, dl < k0 ? dl : k0 + k1 * (1 - Math.exp((k0 - dl) / k1))); // (a knee never locks: it straightens softly)
    { const v = (6.8 + 10.7 * this.run) * this.k * Math.max(1, this.rate || 1) * dt; let f = Math.acos(clamp((l * l - A * A - Z * Z) / (2 * A * Z), -1, 1)); if ((!ft.on || ft.h < 0.05) && ft.bend !== undefined && dt) { f = clamp(f, ft.bend - v, ft.bend + v); l = Math.sqrt(A * A + Z * Z + 2 * A * Z * Math.cos(f)); } const k = this.fold - 0.2; if (f > k) { f = k + 0.2 * (1 - Math.exp((k - f) / 0.2)); l = Math.sqrt(A * A + Z * Z + 2 * A * Z * Math.cos(f)); } ft.bend = f; } // (a swinging shin has weight: it cannot whip)
    d.normalize();
    a.copy(DOWN).applyQuaternion(W[ft.hip]); b.copy(FWD).applyQuaternion(W[ft.hip]); e.copy(P[ft.knee]).sub(hip).addScaledVector(b, 0.12 * A).addScaledVector(a2.set(1, 0, 0).applyQuaternion(W[this.D.bone.hips]), ft.sg * this.wide * (0.9 + 1.7 * this.run)); e.addScaledVector(d, -e.dot(d)).normalize(); // the knee's side: as in the clip, forwards when straight
    const x = (A * A + l * l - Z * Z) / (2 * l), h = Math.sqrt(Math.max(0, A * A - x * x)); b.copy(d).multiplyScalar(x).addScaledVector(e, h); c.copy(d).multiplyScalar(l); // knee, ankle from the hip
    q.setFromUnitVectors(a.normalize(), d.copy(b).normalize()); W[ft.hip].premultiply(q); P[ft.knee].copy(hip).add(b); W[ft.knee].premultiply(q); a.copy(DOWN).applyQuaternion(W[ft.knee]); d.copy(c).sub(b).normalize(); q.setFromUnitVectors(a, d); W[ft.knee].premultiply(q);
    P[ft.an].copy(hip).add(c); W[ft.an].copy(wf); P[ft.toes].copy(R.off[ft.toes]).applyQuaternion(wf).add(P[ft.an]); W[ft.toes].copy(wt); this.relocal(ft.hip, ft.knee, ft.an, ft.toes);
  }
  relocal(...ix) { for (const i of ix) this.L[i].copy(this.W[this.D.parent[i]]).invert().multiply(this.W[i]); }

  /** What an arm can touch: the points of the body without its arms, and of what it wears; and the points of the arms from the middle of the upper arm on. */
  touch() {
    const { D, B } = this, X = B.V, J = B.J, R = B.rig, S = B.H / 1.6, body = [], arm = [[], []], top = J.upperarm_L.y - 0.08 * S, low = J.shin_L.y; const el = (J.upperarm_L.x + J.forearm_L.x) / 2;
    for (let i = 0; i < D.nb; i++) { const p = Math.abs(D.part[i]), x = X[i * 3], n = D.bones[D.ji[i * 4]][0]; if (/upperarm|elbow|forearm|hand|thumb|index|middle|ring|pinky/.test(n)) { if (Math.abs(x) > el && (i & 1 || /thumb|index|middle|ring|pinky/.test(n))) { const b = D.bone[n.replace("elbow", "forearm").replace(/_(twist|mid)/, "")]; arm[x > 0 ? 0 : 1].push([b, V().fromArray(X, i * 3).sub(R.pos[b]).applyQuaternion(q.copy(R.rot[b]).invert())]); } } else if (p !== 1 && X[i * 3 + 1] < top && X[i * 3 + 1] > low && Math.abs(x) > 0.03 * S) body.push(i); }
    const pick = (P, ji, jw, fix) => { const n = body.length; return [Float32Array.from({ length: n * 3 }, (_, k) => P[body[(k / 3) | 0] * 3 + (k % 3)]), Uint8Array.from({ length: n * 4 }, (_, k) => ji[body[k >> 2] * 4 + (k & 3)]), Uint8Array.from({ length: n * 4 }, (_, k) => jw[body[k >> 2] * 4 + (k & 3)]), [Int16Array.from({ length: n * 12 }, (_, k) => fix[0][body[(k / 12) | 0] * 12 + (k % 12)]), Uint8Array.from(body, (i) => fix[1][i]), Uint8Array.from(body, (i) => fix[2][i])]]; };
    return { arm, parts: [pick(X, D.ji, D.jw, [D.fix, D.fixj, D.fixb]), ...(B.cloth || []).map((c) => [...c, (i) => /arm|elbow/.test(D.bones[c[1][i * 4]][0])])] }; // (a sleeve is the arm's own)
  }
  /** The body's side as it stands now: for each square centimetre seen from the side, how far out (m) it reaches, left and right. */
  side() {
    const T = (this.touches ||= this.touch()), c = 0.012, F = [new Map(), new Map()], at = this.pos; for (const [X, ji, jw, fix, own] of T.parts) { const Z = this.skin(X, ji, jw, null, undefined, fix); for (let i = 0; i < Z.length; i += 3) { if (own?.(i / 3)) continue; const x = Z[i] - at.x, s = x > 0 ? 0 : 1, y = Math.round(Z[i + 1] / c), z = Math.round((Z[i + 2] - at.z) / c) + 200, v = Math.abs(x); for (let u = -1; u < 2; u++) for (let w = -1; w < 2; w++) { const k = (y + u) * 512 + z + w; if (!(F[s].get(k) >= v)) F[s].set(k, v); } } }
    return F;
  }
  /** How far (m) the arm k is from being 5 mm clear of that side: > 0 touches. */
  inside(k, F) {
    const c = 0.012, at = this.pos, sg = k ? -1 : 1; let worst = -1; for (const [b0, v] of this.touches.arm[k]) { b.copy(v).applyQuaternion(this.W[b0]).add(this.P[b0]); const h = F[k].get(Math.round(b.y / c) * 512 + Math.round((b.z - at.z) / c) + 200); if (h !== undefined) worst = Math.max(worst, h + 0.005 - (b.x - at.x) * sg); } return worst;
  }

  /** Turns the bone i, and all under it, by k (in the world). */
  turn(i, k) { const { D, W, L } = this; W[i].premultiply(k); L[i].copy(W[D.parent[i]]).invert().multiply(W[i]); this.chain(i); }

  /** The arm of a side stands off by x (rad) at the shoulder and hangs down again from the elbow; e leads the forearm outwards past the hip, as the carrying angle of an elbow does. */
  open(s, x, e = 0) { const { D, W } = this, I = D.bone, k = s === "L" ? 1 : -1, z = V().copy(FWD).applyQuaternion(W[I.spine3]); this.turn(I[`upperarm_${s}`], Q().setFromAxisAngle(z, k * x)); this.turn(I[`forearm_${s}`], Q().setFromAxisAngle(z, k * (e - x * 0.85))); }

  /** The hand of a side turned about the forearm by x (rad), so that the palm looks to the thigh. */
  palm(s, x) { const { D, P } = this, I = D.bone, h = I[`hand_${s}`]; this.turn(h, Q().setFromAxisAngle(V().copy(P[I[`forearm_${s}`]]).sub(P[h]).normalize(), x)); }

  /** How far each arm must stand off this trunk and these thighs in a clip (negative: how far it may come in), and how far its palm turns: one angle for the whole of it,
      found once, so that nothing is corrected from frame to frame. */
  room(cl) {
    if ((this.rooms ||= {})[cl.name]) return this.rooms[cl.name]; const o = [0, 0, 0, 0, 0, 0], { phase, t, scale, yaw } = this, I = this.D.bone, hips = I.hips, at = this.pos.clone(), N = 24, bones = this.bones, rest = () => { for (const f of this.feet) { f.lock = null; f.off.set(0, 0, 0); f.air = 0; f.rise = 0; f.bend = undefined; } this.drop = undefined; }; this.bones = null; this.yaw = 0; this.rooms[cl.name] = o; rest(); this.scale = 1; const all = [];
    for (let i = 0; i < N; i++) {
      this.phase = i / N; this.t = this.phase * cl.n / cl.fps; this.pos.z = at.z + this.phase * cl.speed * this.leg * cl.n / cl.fps; this.tuck = false; this.solve([[cl, 1]], 0, null); this.tuck = true; all.push([this.pos.clone(), this.L.map((l) => l.clone()), this.P.map((p) => p.clone()), this.W.map((w) => w.clone()), this.side()]);
      ["L", "R"].forEach((s, k) => { const sg = k ? -1 : 1; a.copy(DOWN).applyQuaternion(this.W[I[`upperarm_${s}`]]); o[k] -= Math.atan2(a.x * sg, -a.y) / N; b.copy(this.P[I[`index_1_${s}`]]).sub(this.P[I[`pinky_1_${s}`]]); o[k + 2] += Math.atan2(-b.x * sg, b.z) / N; });
    }
    ["L", "R"].forEach((s, k) => {
      const sg = k ? -1 : 1, run = cl.speed > 3; o[k + 2] = run ? 0 : sg * clamp(o[k + 2] - 0.12, -0.7, 0.7); o[k] = run ? 0 : clamp(o[k] + 0.07, -0.21, 0); // (an upper arm hangs about four degrees out, not twelve as the markers have it)
      // as near as it can be with the forearm led out by up to 11 degrees; then the forearm no further out than that needs
      const least = (n, hi, put, list) => { for (const [p, L0, P0, W0, F] of list) { this.pos.copy(p); const clear = (x) => { this.L.forEach((l, i) => l.copy(L0[i])); this.P.forEach((l, i) => l.copy(P0[i])); this.W.forEach((l, i) => l.copy(W0[i])); this.palm(s, o[k + 2]); put(x); return this.inside(k, F) < 0; }; if (clear(o[n])) continue; let lo = o[n], h = hi; for (let q = 0; q < 8; q++) { const m = (lo + h) / 2; if (clear(m)) h = m; else lo = m; } o[n] = h; } };
      const out = run || !cl.speed ? 0.05 : 0.19 /* (standing the elbow gives way, not the hand: it hangs at the thigh) */, near = (list) => { least(k, 0.8, (x) => this.open(s, x, out), list); least(k + 4, out, (e) => this.open(s, o[k], e), list); }; if (cl.speed) { near(all); return; }
      // (one who stands sways slowly: each moment its own angles, never less than it needs, softly from one to the next)
      const base = o[k], X = all.map((m) => { o[k] = base; o[k + 4] = 0; near([m]); return [o[k], o[k + 4]]; }), T = (o[6] ||= Array.from({ length: N }, () => [0, 0, 0, 0])), top = [0, 1].map((j) => X.map((_, i) => Math.max(...[-1, 0, 1].map((d) => X[mod(i + d, N)][j])))); T.forEach((r, i) => [0, 1].forEach((j) => { r[k + 2 * j] = +[-1, 0, 1].reduce((q, d) => q + top[j][mod(i + d, N)] / 3, 0).toFixed(4); })); this.rooms[cl.name] = o;
    });
    this.phase = phase; this.t = t; this.scale = scale; this.yaw = yaw; this.pos.copy(at); this.bones = bones; rest(); return o;
  }

  /** The figure standing, or in n moments of a gait, as functions that put it there; the last one puts it back. list: [what, n, share of the full stride, late by a share of a step between two]. */
  poses(list) {
    const { phase, t, scale, yaw, bones, run, gait } = this, at = this.pos.clone(), rest = () => { for (const f of this.feet) { f.lock = null; f.off.set(0, 0, 0); f.air = 0; f.rise = 0; f.bend = undefined; } this.drop = undefined; }, out = []; this.bones = null; this.yaw = 0;
    for (const [k, n, sc = 1, late = 0] of list) { const cl = this.M.clips[this.set[k] || k]; rest(); this.scale = sc; this.run = +(cl.speed > 3); this.gait = +(cl.speed > 0) + this.run; for (let i = 0; i < n; i++) { this.phase = (i + late) / n; this.t = this.phase * cl.n / cl.fps; this.pos.z = at.z + this.phase * cl.speed * sc * this.leg * cl.n / cl.fps; this.solve([[cl, 1]], 0, null); const W = this.W.map((w) => w.clone()), P = this.P.map((p) => p.clone()); out.push(() => { W.forEach((w, j) => this.W[j].copy(w)); P.forEach((p, j) => this.P[j].copy(p)); }); } }
    out.push(() => { rest(); this.phase = phase; this.t = t; this.scale = scale; this.yaw = yaw; this.pos.copy(at); this.bones = bones; this.run = run; this.gait = gait; }); return out;
  }

  /** The figure standing with both arms raised by deg sideways, forwards ("fore") or back, the forearms going on straight. */
  raise(way, deg) {
    const { D, L } = this, I = D.bone, x = (deg * Math.PI) / 180, s = Math.sin(x), y = -Math.cos(x), o = 0.1; for (const l of L) l.identity(); for (const j of this.ease) this.grip(L, j, 0);
    for (const k of [1, -1]) L[I[k > 0 ? "upperarm_L" : "upperarm_R"]].copy(armTurn(V().set((way === "side" ? Math.max(o, s) : o) * k, y, way === "side" ? 0 : way === "back" ? -s : s).normalize(), k));
    this.W[0].identity(); this.P[0].set(0, 0, 0); this.P[I.hips].copy(this.B.J.hips); this.W[I.hips].identity(); this.chain(I.hips); this.rhythm(); this.helpers();
  }

  /** The shoulder goes with the arm: past 30 degrees the collar bone and the blade take about a third of the lift, and reach forwards with it. */
  rhythm() {
    const { D, W } = this, I = D.bone, inv = W[I.spine3].clone().invert(); for (const [s, k] of [["L", 1], ["R", -1]]) {
      const cl = I[`clavicle_${s}`], ua = I[`upperarm_${s}`]; a.copy(DOWN).applyQuaternion(W[ua]).applyQuaternion(inv); b.copy(FWD).applyQuaternion(q.copy(inv).multiply(W[cl])); c.set(k, 0, 0).applyQuaternion(q.copy(inv).multiply(W[cl])); const up = Math.acos(clamp(-a.y, -1, 1)), side = Math.hypot(a.x, a.z), x = up - 0.52, lift = 0.27 * (x + Math.sqrt(x * x + 0.04)) / 2, fore = 0.24 * Math.max(0, a.z) * side, cross = 0.3 * Math.max(0, -k * a.x) * side; // (soft where it begins)
      const more = Math.max(0, lift - 0.05 - Math.asin(clamp(c.y, -1, 1))), Wa = W[ua].clone(); if (more + fore + cross < 1e-3) continue;
      this.turn(cl, Q().setFromAxisAngle(b.copy(FWD).applyQuaternion(W[I.spine3]), k * more)); this.turn(cl, Q().setFromAxisAngle(b.copy(UP).applyQuaternion(W[I.spine3]), -k * (fore + cross))); W[ua].copy(Wa); this.relocal(ua); this.chain(ua);
    }
  }

  /** The bones no clip has (tools/people/rig.py): the skin's turn there is worked out from their two neighbours. */
  helpers() {
    const { D, W, P } = this, R = this.B.rig, I = D.bone, skin = (i, o) => o.copy(W[i]).multiply(u.copy(R.rot[i]).invert()), A = Q(), Z = Q(), S = Q(), ax = V();
    const half = (n, up, lo) => { const i = I[n]; skin(up, A); skin(lo, Z); W[i].copy(A).slerp(Z, 0.5); P[i].copy(P[lo]); };
    for (const s of ["L", "R"]) {
      for (const [tw, up, lo, end] of [[`thigh_twist_${s}`, I.hips, I[`thigh_${s}`], I[`shin_${s}`]]]) { // a limb's upper part does not roll with it
        skin(up, A); skin(lo, Z); S.copy(A).invert().multiply(Z); ax.copy(R.pos[end]).sub(R.pos[lo]).normalize(); twist(S, ax, q); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); q.slerp(r.identity(), 0.35).invert(); W[I[tw]].copy(Z).multiply(q); P[I[tw]].copy(P[lo]);
      }
      { const k = s === "L" ? 1 : -1, ch = W[I.spine3], ua = I[`upperarm_${s}`], cl = I[`clavicle_${s}`], t = Q().copy(ch).invert().multiply(W[ua]), dir = V().copy(DOWN).applyQuaternion(t), r0 = rollOf(R.rot[ua], k), roll = rollOf(t, k) - r0, set = (n, f) => { const i = I[`${n}_${s}`]; armTurn(dir, k, W[i], SKIN).premultiply(ch).multiply(q.setFromAxisAngle(UP, r0 + f * roll)).multiply(u.copy(R.rot[ua]).invert()); P[i].copy(P[ua]); }; set("upperarm_twist", 0.25); set("upperarm_mid", 0.42);
        // the cap of the shoulder goes half the way there, along the arm's own path
        skin(cl, A); const d0 = V().copy(DOWN).applyQuaternion(R.rot[ua]), dc = V().copy(DOWN).applyQuaternion(W[ua]).applyQuaternion(Z.copy(A).invert()).add(d0).normalize(), i = I[`shoulder_${s}`]; armTurn(dc, k, W[i], SKIN).multiply(q.setFromAxisAngle(UP, r0)).multiply(u.copy(R.rot[ua]).invert()).premultiply(A); P[i].copy(P[ua]); }
      { const lo = I[`hand_${s}`], up = I[`forearm_${s}`], i = I[`forearm_twist_${s}`]; skin(up, A); skin(lo, Z); S.copy(A).invert().multiply(Z); ax.copy(R.pos[lo]).sub(R.pos[up]).normalize(); twist(S, ax, q); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); r.identity().slerp(q, 0.6); W[i].copy(A).multiply(r); P[i].copy(P[up]); }
      const tt = I[`thigh_twist_${s}`]; const mix = (n, x, y, at) => { const i = I[n]; W[i].copy(x).slerp(y, 0.5); P[i].copy(P[at]); };
      half(`elbow_${s}`, I[`upperarm_${s}`], I[`forearm_${s}`]); mix(`hip_${s}`, skin(I.hips, A), W[tt], I[`thigh_${s}`]); half(`knee_${s}`, I[`thigh_${s}`], I[`shin_${s}`]);
    }
  }
  /** How far shoulder, elbow, hip and knee are bent, as weights of the corrective shapes (tools/people/skinfit.py): for each side four
      joints of four numbers, all nought in the mesh's own pose. */
  bends(o = (this.bend ||= new Float32Array(48))) {
    const { D, W } = this, R = this.B.rig, I = D.bone, KEY = [[0, -1, 0], [1, 0, 0], [0.17, 0.985, 0], [0, 0, 1]], near = (v, k) => { const x = clamp((v.x * k[0] + v.y * k[1] + v.z * k[2] - 0.05) / 0.95, 0, 1); return x * x; };
    ["L", "R"].forEach((s, g) => {
      const k = g ? -1 : 1, bone = (n) => I[`${n}_${s}`], dir = (up, lo, rest, out) => { if (rest) out.copy(DOWN).applyQuaternion(R.rot[lo]); else out.copy(DOWN).applyQuaternion(W[lo]).applyQuaternion(q.copy(W[up]).invert()); out.x *= k; return out; }, angle = (lo) => (2 * Math.acos(Math.min(1, Math.abs(q.copy(W[D.parent[lo]]).invert().multiply(W[lo]).w)))) / 2, at = g * 16;
      dir(I.spine3, bone("upperarm"), false, a); dir(I.spine3, bone("upperarm"), true, b); KEY.forEach((K, i) => { o[at + i] = near(a, K) - near(b, K); });
      const el = angle(bone("forearm")), e0 = R.rot[bone("upperarm")].angleTo(R.rot[bone("forearm")]) / 2; o[at + 4] = el - e0; o[at + 5] = el * el - e0 * e0; o[at + 6] = o[at + 7] = 0;
      dir(I.hips, bone("thigh"), false, a); dir(I.hips, bone("thigh"), true, b); const f = (v) => Math.atan2(v.z, Math.hypot(v.y, v.x) * (v.y < 0 ? 1 : -1)), x = (v) => v.x; o[at + 8] = f(a) - f(b); o[at + 9] = f(a) * Math.abs(f(a)) - f(b) * Math.abs(f(b)); o[at + 10] = x(a) - x(b); o[at + 11] = x(a) * f(a) - x(b) * f(b);
      const kn = angle(bone("shin")), k0 = R.rot[bone("thigh")].angleTo(R.rot[bone("shin")]) / 2; o[at + 12] = kn - k0; o[at + 13] = kn * kn - k0 * k0; o[at + 14] = ss((kn - 0.55) / 0.35); o[at + 15] = 0; // (the third is for cloth alone: a folding calf lays a trouser leg's back onto the thigh, from 63° to 103°)
    }); return o;
  }
  /** What draws them: three's bones, in the figure's own space (its object stands at pos, turned by yaw). */
  write() { const { W, P, bones: B } = this, Y = q.setFromAxisAngle(UP, -this.yaw); for (let i = 0; i < W.length; i++) { a.copy(P[i]).sub(this.pos).applyQuaternion(Y); r.copy(Y).multiply(W[i]); B[i].matrix.compose(a, r, b.set(1, 1, 1)); B[i].matrixWorldNeedsUpdate = true; } this.bends(); const f = (this.B.H / 1.6) * 2e-5; for (let g = 0; g < 3; g++) { const m = B[W.length + g]?.matrixWorld.elements; if (m) for (let k = 0; k < 16; k++) m[k] = this.bend[g * 16 + k] * (g > 1 && k > 3 && k < 8 ? 1 : f); } }

  /** What goes on in a resting face: blinks at uneven times, eyes that move on in small jumps; and hair that swings after the head. */
  live(dt) {
    const o = (this.bend ||= new Float32Array(48)), l = (this.face ||= { r: Math.floor(this.phase * 9973) + 1, next: 1 + this.phase * 2, shut: 9, look: 0, g: [0, 0], to: [0, 0], gaze: [0, 0], smile: 0, brow: 0, at: null, v: V(), x: V(), dx: V() }), rnd = () => { l.r = (Math.imul(l.r, 1103515245) + 12345) & 0x7fffffff; return l.r / 0x7fffffff; };
    if ((l.next -= dt) < 0) { l.shut = 0; l.next = rnd() < 0.15 ? 0.35 : 1.8 + rnd() * 4.2; } l.shut += dt; const b = l.shut < 0.07 ? ss(l.shut / 0.07) : 1 - ss((l.shut - 0.09) / 0.17); // (down in 0.07 s, up in 0.17)
    if ((l.look -= dt) < 0) { l.look = 0.5 + rnd() * 2.2; l.to = [(rnd() - 0.5) * 0.13, (rnd() - 0.5) * 0.07]; } const e = 1 - Math.exp(-dt / 0.018); for (const k of [0, 1]) l.g[k] += (l.to[k] - l.g[k]) * e;
    const gx = l.g[0] + l.gaze[0], gy = l.g[1] + l.gaze[1], low = clamp(-gy * 0.9, -0.12, 0.6), c = Math.max(this.shutEyes || 0, low + (1 - low) * b); // (an upper lid follows the eye down)
    o[32] = c; o[33] = 4 * c * (1 - c); o[34] = l.smile; /* (how a face rests is its own form: faces.js RESTS) */ o[35] = l.brow; o[36] = gx; o[37] = gy; o[38] = l.dark || 0; o[39] = c; o[44] = l.hue ??= ((this.B.spec.look?.seed ?? this.phase) * 37.7) % 1; /* (each their own brown) */
    const h = this.D.bone.head, p = this.P[h]; if (!l.at || dt <= 0 || p.distanceTo(l.at) > 0.6) { l.at = p.clone(); l.v.set(0, 0, 0); return; } // (a jump in place is not a movement)
    a.copy(p).sub(l.at).divideScalar(dt); l.at.copy(p); b_.copy(a).sub(l.v).divideScalar(Math.max(dt, 1 / 120)).clampLength(0, 14); l.v.lerp(a, 0.5); b_.multiplyScalar(-0.045).addScaledVector(a, -0.05).add(this.wind || b0).applyQuaternion(q.copy(this.W[h]).invert()); for (const k of ["x", "z"]) { for (let i = 0; i < 2; i++) { l.dx[k] += ((b_[k] - l.x[k]) * 90 - l.dx[k] * 9) * dt / 2; l.x[k] = clamp(l.x[k] + l.dx[k] * dt / 2, -1, 1); } }
    o[40] = Math.max(0, l.x.x); o[41] = Math.max(0, -l.x.x); o[42] = Math.max(0, l.x.z); o[43] = Math.max(0, -l.x.z);
  }

  /** The skin's points as the graphics card moves them (checks): points X (of the mesh's own pose) with 4 bones each, and their corrective shapes `fix` → world. */
  skin(X, ji, jw, src, out = new Float32Array(ji.length / 4 * 3), fix = null) {
    const be = fix && this.bends(), S = (this.B.H / 1.6) * 2e-5;
    const { W, P } = this, R = this.B.rig, m = W.map((w, i) => ({ q: w.clone().multiply(R.rot[i].clone().invert()), p: P[i], o: R.pos[i] })), mt = m.map(({ q, p, o }) => { const { x, y, z, w } = q, M = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]; return [...M, p.x - (M[0] * o.x + M[1] * o.y + M[2] * o.z), p.y - (M[3] * o.x + M[4] * o.y + M[5] * o.z), p.z - (M[6] * o.x + M[7] * o.y + M[8] * o.z)]; });
    for (let i = 0; i < out.length / 3; i++) { const o = (src ? src[i] : i) * 3, x = X[o], y = X[o + 1], z = X[o + 2]; let a = 0, b = 0, c = 0; for (let k = 0; k < 4; k++) { const w = jw[i * 4 + k] / 255; if (!w) continue; const t = mt[ji[i * 4 + k]]; a += w * (t[0] * x + t[1] * y + t[2] * z + t[9]); b += w * (t[3] * x + t[4] * y + t[5] * z + t[10]); c += w * (t[6] * x + t[7] * y + t[8] * z + t[11]); } if (fix) { const k0 = fix[1][i], t = mt[fix[2][i]]; let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) { const w = be[(k0 >> 2) * 16 + (k0 & 3) * 4 + k] * S, f = i * 12 + k * 3; x += w * fix[0][f]; y += w * fix[0][f + 1]; z += w * fix[0][f + 2]; } a += t[0] * x + t[1] * y + t[2] * z; b += t[3] * x + t[4] * y + t[5] * z; c += t[6] * x + t[7] * y + t[8] * z; } out[i * 3] = a; out[i * 3 + 1] = b; out[i * 3 + 2] = c; } return out;
  }
}
