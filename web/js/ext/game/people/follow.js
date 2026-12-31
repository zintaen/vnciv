// A new figure on an older one (chars.js Character): the older stays, unseen, and everything that moves it (clips, seats, pose.js, falls, the
// hero's poses) moves the new one, since the main bones of both rest alike: limbs hang along -y, the face looks along +z. Standing, walking
// and running are the new figure's own (move.js). Hats and what the head and hands hold stay on the older bones' places.
import { floorAt } from "../climb.js";
import { nearBy } from "./afar.js";
import { rig } from "../chars.js";
import { CUTS } from "./cloth.js";
import { near } from "./ride.js";
import { below, covers, farHats, shell, sit } from "./hat.js";
import { BufferAttribute, BufferGeometry, Matrix4, Object3D, Quaternion, Skeleton, Sphere, Vector3 } from "../../../vendor/three/three.module.js";

const ss01 = (x) => Math.max(0, Math.min(1, x * 2.5)), V = () => new Vector3(), Q = () => new Quaternion(), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), DOWN = new Vector3(0, -1, 0), a = V(), b = V(), c = V(), d = V(), q = Q(), r = Q(), m4 = new Matrix4(), one = new Vector3(1, 1, 1);
const SIDE = ["L", "R"], LIMBS = SIDE.flatMap((s) => ["upperarm", "forearm", "hand", "thigh", "shin", "foot"].map((n) => `${n}_${s}`)), SPINE = [["spine", 0.35], ["spine1", 0.7], ["spine2", 0.9], ["spine3", 1]], FINGERS = ["index", "middle", "ring", "pinky"];
const ACTS = ["stance", "blockW", "fallW", "getupW", "actW", "hijackTailW", "kickTailW", "mountW"]; // what pose.js plays over standing and walking: then the older bones lead

/** A head from above its joint: its top, and how wide, deep and far forward it is 6 to 8 cm lower, where a hat sits. list: [geometry, place of a point in the mesh's own pose]. */
export function crown(list, o, k = 1) {
  const X = []; for (const [g, M] of list) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { a.fromBufferAttribute(p, i); if (M) a.applyMatrix4(M); a.sub(o).multiplyScalar(k); if (a.y > 0.05) X.push([a.x, a.y, a.z]); } }
  const top = X.map((p) => p[1]).sort((x, y) => y - x)[Math.floor(X.length / 400)], ring = X.filter((p) => p[1] < top - 0.06 && p[1] > top - 0.08), ext = (c) => { const v = ring.map((p) => p[c]).sort((x, y) => x - y); return [v[Math.floor(v.length * 0.01)], v[Math.ceil(v.length * 0.99) - 1]]; }, x = ext(0), z = ext(2); return { top, w: x[1] - x[0], l: z[1] - z[0], z: (z[0] + z[1]) / 2 };
}

export class Follow {
  /** ch: the older Character (its `fist` [left, right], 0 to 1, closes the hands); fig: figure.js dress(); head: the older head's size, if its mesh is another by now. */
  constructor(ch, fig, head = null) {
    this.ch = ch; ch.near = this; ch.mesh.receiveShadow = true; this.fig = fig; const m = (this.m = fig.mover), o = ch.object, I = (this.I = m.D.bone), bone = (n) => o.getObjectByName(n); this.g = 1; this.t = 0; this.sole = fig.body.sole; m.led = true; this.every = 1; this.hung = 0; this.wait = 0;
    this.old = Object.fromEntries(["hips", "spine", "head", ...LIMBS].map((n) => [n, bone(n)])); this.curl = SIDE.map((s) => FINGERS.map((f) => bone(`${f}_1_${s}`)).filter(Boolean)); this.rest = rig().ankle;
    this.W = m.W.map(Q); this.P = m.P.map(V); this.head = new Object3D(); this.head.matrixWorldAutoUpdate = false; this.fist = [0, 0]; this.hair = fig.meshes.find((x) => x.userData.kind === "hair"); this.full0 = this.hair?.geometry;
    { const e = ch.mesh.skeleton.boneInverses[ch.mesh.skeleton.bones.indexOf(this.old.head)], k = o.scale.y, A = head || crown([[ch.mesh.geometry, e], ...(ch.hairMesh ? [[ch.hairMesh.geometry, e]] : [])], V(), k), N = crown(fig.meshes.filter((x) => x.userData.kind === "head" || x.userData.kind === "hair").map((x) => [x.geometry]), m.B.rig.pos[I.head]), s = Math.sqrt((N.w * N.l) / (A.w * A.l)); this.fit = new Matrix4().makeTranslation(0, N.top, N.z).multiply(m4.makeScale(s, s, s)).multiply(new Matrix4().makeTranslation(0, -A.top, -A.z)).multiply(new Matrix4().makeScale(k, k, k)); this.crowns = [A, N]; } // (hats are made for the older head: moved and sized for this one)
    farHats(ch, this.old.head, null); ch.trunk?.(false); const f = fig.object, me = this, ball = new Sphere(V(), 1.6); /* (all that a person is, round the hips: out of the picture and of the shadow's it is neither drawn nor posed) */ f.matrixAutoUpdate = f.matrixWorldAutoUpdate = false; f.matrixWorld.identity(); for (const x of m.bones) x.matrixWorldAutoUpdate = false; for (const x of fig.meshes) { x.matrixAutoUpdate = x.matrixWorldAutoUpdate = false; x.userData.follow = true; if (x.isSkinnedMesh) { x.frustumCulled = true; x.boundingSphere = ball; } } o.add(f);
    f.updateMatrixWorld = function () { if (me.off) return; /* (else the one who stands in for it is hidden too, and nobody is seen) */ if (!me.met) me.met = !me.known || fig.meshes.every((x) => !x.visible || me.known(x)); /* (until the graphics card has drawn all of it once, admit.js: the older one stays, or nobody is there for some pictures) */ for (const x of [ch.mesh, ch.hairMesh, ch.cards, ch.faceMesh]) if (x) x.visible = !me.met; me.due = true; ball.center.setFromMatrixPosition(me.old.hips.matrixWorld); nearBy(sk, ball.center); ball.center.sub(sk.near); if (!sk.near.equals(told)) { told.copy(sk.near); for (const x of fig.meshes) if (x.isSkinnedMesh) x.matrixWorld.makeTranslation(told.x, told.y, told.z); } /* (far from the origin its bones are told from a place near by: afar.js) */ }; // (the older bones are where they will be drawn: they come before this in the tree)
    const sk = fig.meshes[0].skeleton, told = V(); this.now = () => { if (me.due) { me.due = false; if (!me.done) me.pose(); } }; sk.update = function () { me.now(); Skeleton.prototype.update.call(this); };
  }

  /** After the older figure's update. speed m/s; own: it only stands, walks or runs (else the older one leads); ground(x, z) → height; without it, level with where the older one stands (not the sea: a town 7 m up had its people under the street). */
  frame(dt, speed, own, ground = null) {
    this.dt = dt; this.done = false; // (true: posed for this picture already, hero/cape.js; asked twice while the lead passes from one figure to the other it would give two poses)
    this.holds = [...this.ch.propObjs.values()].some((x) => x.visible && !x.isSkinnedMesh && x.parent !== this.old.head) || (this.ch.layer?.s?.mountW || 0) > 0.02;
    if (!!this.ch.astride !== !!this.rides) this.ride(!!this.ch.astride);
    const m = this.m, o = this.ch.object, s = this.ch.layer?.s, lead = !own || (this.ch.doll && !this.ch.steps) || this.holds || (s && ACTS.some((k) => s[k] > 0.02)); if (this.hair) { const w = this.hair.material.userData.u.uWet; w.value = clamp(w.value + (this.ch.layer?.st?.pose === "swim" ? dt * 4 : -dt / 20), 0, 1); } this.hung += dt; const g0 = this.g; if (lead) this.slow = (s?.getupW || 0) > 0.02 || (this.slow && g0 > 0); this.g = clamp(g0 + (lead ? -dt / 0.12 : dt / (this.slow ? 0.45 : 0.22)), 0, 1); this.ground = ground;
    if (this.g > 0) { const v = Math.max(0, speed); o.updateWorldMatrix(true, false); a.setFromMatrixPosition(o.matrixWorld); m.yaw = o.rotation.y; if (a.distanceTo(m.pos) > 1.5 || !g0) for (const f of m.feet) { f.lock = null; f.off.set(0, 0, 0); } this.v = (this.v ?? v) + (v - (this.v ?? v)) * (1 - Math.exp(-dt * 14)); m.pos.set(a.x - Math.sin(m.yaw) * this.v * dt, a.y, a.z - Math.cos(m.yaw) * this.v * dt); const top = this.ch.doll && this.ch.upper; m.fist = (m.fist || 0) + ((top ? Math.max(...(this.ch.fist || [0])) : 0) - (m.fist || 0)) * (1 - Math.exp(-dt / 0.1)); /* (upper: what is above the hips is held otherwise over his own gait, steps: which leads, hero/pose.js) */ m.shape = s ? (L) => { if (top) return top(L, this.I); const y = clamp(s.lookYaw || 0, -1, 1), p = clamp(s.lookPitch || 0, -0.5, 0.5); for (const [n, k] of [["neck", 0.4], ["head", 0.6]]) L[this.I[n]].premultiply(q.setFromAxisAngle(b.set(0, 1, 0), y * k)).multiply(q.setFromAxisAngle(b.set(1, 0, 0), p * k)); } : null; const y = a.y; m.held = this.g < 1; /* (no step before the lead has passed over) */ m.update(dt, this.v, 0, ground || (() => y)); m.pos.copy(a);
      if (!g0 && (v < 0.05 || this.ch.steps)) for (const f of m.feet) { const p = this.P[f.an], z = b.copy(p).sub(m.P[f.an]).setY(0); if (z.length() < (this.ch.steps ? 0.45 : 0.25) && p.y - y - (ground ? ground(p.x, p.z) - ground(a.x, a.z) : 0) < m.ankle + this.sole + 0.05) { f.off.add(z); f.lock?.add(z); } } } // (they stand where the older one's feet stood, and step from there if they must, move.js; they slid)
    else { m.live(dt); }
  }

  /** The new bones for the older ones as they stand now. */
  pose() {
    const { m, I, old, W, P, g } = this, D = m.D, R = m.B.rig, n = W.length, up = 1 - g;
    if (g > 0) { m.W.forEach((w, i) => W[i].copy(w)); m.P.forEach((p, i) => { P[i].copy(p); P[i].y += this.sole; }); }
    if (up > 0) {
      const at = (n, o) => o.setFromMatrixPosition(old[n].matrixWorld), turn = (n, o) => { old[n].matrixWorld.decompose(d, o, c); return o.normalize(); /* (a turn a little too long grew tenfold with every pass below: hands and shoes metres wide) */ }, seat = !!this.ch.current && (this.ch.object.userData.seated || this.ch.layer?.st?.pose === "seat"); let scale = 1; /* (seat: the player at the wheel, or anyone who drives: hands stay where the older ones hold; without it a straight arm hung beside the grip) */
      this.ch.object.matrixWorld.decompose(m.pos, r, c); scale = c.y; m.yaw = Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y));
      for (const l of m.L) l.identity(); const F = m.W, X = m.P, hips = I.hips, L = m.L; F[0].copy(r); X[0].copy(m.pos); turn("hips", F[hips]); at("hips", X[hips]); this.raise = 0;
      if (!seat && !this.ch.sits) { let long = 0, own = 0, low = 0; for (const s of SIDE) { at(`thigh_${s}`, a); at(`shin_${s}`, b); at(`foot_${s}`, c); long = a.distanceTo(b) + b.distanceTo(c); low = Math.max(low, a.y - c.y); } own = R.off[I.shin_L].length() + R.off[I.foot_L].length(); const more = own - long + this.sole + m.ankle - this.rest * scale; this.raise = more > 0 ? more * clamp(low / long, 0, 1) ** 3 : more * ss01(low / long); X[hips].y += this.raise; } // (legs longer than the older ones: the hips stand higher by that, or the knees would bend)
      const sp = turn("spine", Q()), hd = turn("head", Q()); for (const [n, k] of SPINE) F[I[n]].copy(F[hips]).slerp(sp, k); F[I.neck].copy(sp).slerp(hd, 0.5); F[I.head].copy(hd); for (const s of SIDE) { F[I[`clavicle_${s}`]].copy(sp); if (this.ch.shrug) F[I[`clavicle_${s}`]].multiply(q.setFromAxisAngle(b.set(0, 1, 0), s === "L" ? -this.ch.shrug : this.ch.shrug)); } /* (shrug, rad: the shoulders drawn forward, people/pillion.js) */ for (const n of LIMBS) turn(n, F[I[n]]); for (const s of SIDE) F[I[`toes_${s}`]].copy(F[I[`foot_${s}`]]);
      for (const [n] of [...SPINE, ["neck"], ["head"], ...SIDE.map((s) => [`clavicle_${s}`]), ...LIMBS.map((x) => [x]), ...SIDE.map((s) => [`toes_${s}`])]) { const i = I[n]; L[i].copy(F[D.parent[i]]).invert().multiply(F[i]); }
      // the hands' ease or grip
      const lv = this.ch.layer?.st?.living, flat = lv?.climb ? 1 : lv?.rise?.climb ? clamp(2.5 - 4 * (lv.getupT || 0), 0, 1) : 0; /* (out of the water: on their hands; on a ladder round its rungs) */
      SIDE.forEach((s, k) => { const open = flat * (1 - (lv?.climb?.plan.grip?.[k] || 0)); let f = 0; for (const b of this.curl[k]) f += 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w))) / this.curl[k].length; f = Math.max(this.ch.fist?.[k] || 0, seat && !this.ch.grasps ? 0.85 : 0, this.ch.layer?.s?.stance || 0, clamp((f - 0.15) / 0.9, 0, 1)) * (1 - open) /* (whatever they do in the clip under it: half closed, the fingertips were 6 cm in the stone) */ - (this.ch.flat?.[k] || 0.32 * open) /* (< 0: straighter than at ease, a hand laid flat on somebody) */; this.fist[k] = f; for (const j of m.ease) if ((j[4] > 0) === !k) m.grip(L, j, f); });
      m.chain(hips); m.rhythm(); if (seat) SIDE.forEach((s) => { const h = I[`hand_${s}`], x = at(`hand_${s}`, a).distanceTo(X[I[`upperarm_${s}`]]) - 0.99 * (R.off[I[`forearm_${s}`]].length() + R.off[h].length()); if (x > 0) { const w = F[h].clone(); m.turn(I[`clavicle_${s}`], q.setFromAxisAngle(b.copy(X[I[`upperarm_${s}`]]).sub(X[I[`clavicle_${s}`]]).cross(a.sub(X[I[`upperarm_${s}`]])).normalize(), Math.min(0.45, x / 0.1))); F[h].copy(w); } }); /* (a grip out of reach: the shoulder comes forward) */ const rs = this.ch.layer?.s, climb = this.ch.layer?.st?.living?.climb, plan = this.ch.layer?.st?.living?.rise, on = clamp(((rs?.getupU || 0) * (rs?.plan?.ms || 2400)) / 400, 0, 1), up_ = climb ? ss01(climb.t / 0.2) : plan?.climb ? 1 : Math.min(1, 2 * (rs?.getupW || 0)) * on * on * (3 - 2 * on) /* (0 to 1: how much they are getting up; over the first 0.4 s, as rise.js: at once, the hips sprang up by a hand) */, floor = climb ? floorAt(climb.plan) : plan?.ground ? (x, z) => plan.ground(x, -z) : this.ground || (() => m.pos.y), knee = climb || plan?.climb ? this.kneeHigh() : 0.045 * scale, target = V(), k = this.sole + m.ankle - this.rest * scale;
      const lift = (this.lift ||= { L: [0], R: [0] }); for (const s of SIDE) { const l = lift[s]; if (!this.ch.upper || !this.ch.doll || !(this.dt > 0)) { l[0] = 0; l[1] = null; continue; } at(`foot_${s}`, a); const p = P[I[`foot_${s}`]], v = Math.max(l[1] ? Math.hypot(a.x - l[1].x, a.z - l[1].z) / this.dt : 0, this.g > 0 && this.g < 1 ? Math.hypot(a.x - p.x, a.z - p.z) / 0.12 : 0); (l[1] ||= V()).copy(a); l[0] += (clamp((v - 0.15) * 0.08, 0, 0.05) - l[0]) * (1 - Math.exp(-this.dt / 0.03)); } // (into a blow's stance and round to its aim: a foot that goes to another place is taken up, not drawn over the ground)
      if (!this.loose) for (let again = 0; again < 4; again++) { for (const s of SIDE) { at(`upperarm_${s}`, a); at(`forearm_${s}`, b); at(`hand_${s}`, target); const bent = seat || this.holds || this.ch.grasps ? 1 : Math.max(up_, ss01(c.copy(b).sub(a).angleTo(a.copy(target).sub(b)) - 0.35)); target.y += this.holds ? 0 : this.raise * (1 - up_); target.lerpVectors(X[I[`hand_${s}`]], target, bent); /* (an arm that hangs hangs as straight: this one is longer, its elbow stood out) */ this.reach(I[`upperarm_${s}`], I[`forearm_${s}`], I[`hand_${s}`], target, this.bow(`upperarm_${s}`, `forearm_${s}`, `hand_${s}`), this.ch.object.userData.seated ? 0.5 : 0); target.set(0, k, 0).applyQuaternion(F[I[`foot_${s}`]]).add(at(`foot_${s}`, a)); const tip = Math.max(up_, lift[s][1] ? 1 - this.g : 0); if (tip > 0) { const p = c.copy(R.off[I[`toes_${s}`]]).applyQuaternion(F[I[`foot_${s}`]]).add(target); target.y += tip * Math.max(0, this.toe(s, p, floor)); } target.y += lift[s][0]; /* (on tiptoe: the ball of the foot and the toes on the ground, not in it) */ this.reach(I[`thigh_${s}`], I[`shin_${s}`], I[`foot_${s}`], target, this.bow(`thigh_${s}`, `shin_${s}`, `foot_${s}`)); }
        const dy = up_ > 0 ? up_ * Math.max(0, ...SIDE.map((s) => { const p = X[I[`shin_${s}`]]; return floor(p.x, p.z) + knee - p.y; })) : 0; if (dy < 1e-3 || again > 2) break; X[hips].y += dy * 1.05; m.chain(hips); } // (these thighs are of another length: a knee on the ground, not in it)
      if (up_ > 0) for (const s of SIDE) { const t = I[`toes_${s}`]; this.toe(s, X[t], floor); F[t].slerp(this.bent, up_); } // (the heel is up: the toes bend and lie on the ground)
      m.helpers(); if (g > 0) { const t = up * up * (3 - 2 * up); for (let i = 0; i < n; i++) { W[i].slerp(F[i], t); P[i].lerp(X[i], t); } } else for (let i = 0; i < n; i++) { W[i].copy(F[i]); P[i].copy(X[i]); }
    }
    const B = m.bones; for (let i = 0; i < n; i++) B[i].matrixWorld.compose(P[i], W[i], one); m.write(); this.props();
    if (m.panels) { m.panels.seated = !!this.ch.current && this.ch.onPanel; m.panels.room = this.ch.room || 9; if (--this.wait <= 0 && this.hung > 0) { this.wait = this.every; m.panels.step(this.hung); this.hung = 0; } m.panels.mesh.matrixWorld.compose(a.copy(m.pos).setY(m.pos.y + g * this.sole), q.setFromAxisAngle(b.set(0, 1, 0), m.yaw), one); } // (every: how many pictures the long panels hang still between two steps)
  }

  /** The toes of one foot, their joint at p: how they bend so that they lie on the ground (this.bent). → how deep the foot's front is in it all the same (m) */
  toe(s, p, floor) {
    const i = this.I[`toes_${s}`], f = this.m.W[this.I[`foot_${s}`]], hi = this.m.B.rig.pos[i].y + this.sole, y = floor(p.x, p.z) - p.y, tip = b.set(0, 0, 1).applyQuaternion(f).y, x = clamp(Math.asin(clamp((y + hi) / 0.08, -1, 1)) - Math.asin(clamp(tip, -1, 1)), 0, 1.1); (this.bent ||= Q()).copy(f); if (y === -Infinity) return 0; this.bent.multiply(q.setFromAxisAngle(b.set(1, 0, 0), -x));
    let low = 9; for (const [u, v, w] of [[-0.04, -hi, 0], [0.04, -hi, 0], [-0.03, -hi, 0.065], [0.03, -hi, 0.065], [-0.03, 0.01, 0.075], [0.03, 0.01, 0.075]]) low = Math.min(low, b.set(u, v, w).applyQuaternion(this.bent).y); return y - low;
  }

  /** How high a knee's joint lies over the ground he kneels on, in what he wears (m). */
  kneeHigh() {
    return (this.high ||= this.fig.meshes.reduce((r, x) => { if (!/skin|wear/.test(x.userData.kind)) return r; const p = (x.userData.near || x.geometry).attributes.position; for (const s of SIDE) { const k = this.m.B.rig.pos[this.I[`shin_${s}`]]; for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - k.y) < 0.05 && Math.abs(p.getX(i) - k.x) < 0.07) r = Math.max(r, p.getZ(i) - k.z); } return r; }, 0));
  }

  /** Seen; or not (fit: 16 numbers), and the older figure in its place, a far figure whose head wears the hats by fit (tools/people/far.js). */
  show(on, fit) {
    if (on !== !this.off) { this.off = !on; this.ch.trunk?.(); this.fig.object.visible = on; if (on) { this.hung = this.g = 0; farHats(this.ch, this.old.head, null); } else { (this.farFit ||= new Matrix4()).fromArray(fit); this.props(); for (const x of [this.ch.mesh, this.ch.hairMesh, this.ch.cards, this.ch.faceMesh]) if (x) x.visible = true; } }
    if (!on) farHats(this.ch, this.old.head, (p, x) => { const s = this.seat(p, x); return s ? new Matrix4().copy(this.fit).invert().multiply(s).premultiply(this.farFit) : this.farFit; }, "seat");
  }

  /** On a motorbike long clothes and wide silk trousers are others (ride.js); off it the first ones again. */
  ride(on) {
    this.rides = on; const M = this.fig.meshes, name = (x) => (x.userData.kind === "wear" ? x.userData.name : ""), robe = (x) => CUTS[name(x)]?.hem < -0.3, robes = M.some(robe), geos = new Map(), was = (x) => (x.userData.stands ||= x.userData.near || x.geometry); if (!robes && !this.m.panels) return;
    for (const x of M) if (robe(x) || name(x) === "trousers") geos.set(was(x), near(was(x), this.m.D, this.m.B, robe(x), robes)); if (this.m.panels) { const x = M.find((q) => name(q) === "trousers"), H = this.m.panels; if (x) H.low = on ? geos.get(was(x)) : was(x); H.tops = null; } const skin = M.find((x) => x.userData.kind === "skin"), made = skin && was(skin).userData; if (made?.riding) geos.set(was(skin), (made.rode ||= made.riding(geos)));
    for (const x of M) if (geos.has(x.userData.stands)) { x.userData.near = on ? geos.get(x.userData.stands) : x.userData.stands; const f = this.isFull === false && x.userData.near.userData.far; x.geometry = f || x.userData.near; if (x.material.userData.hug) x.material.userData.hug.value = on ? 0 : 1; }
  }

  /** Every triangle, or the few for farther off (keep.js). */
  full(on) { if (on === this.isFull) return; this.isFull = on; for (const x of this.fig.meshes) { const g = (x.userData.near ||= x.geometry), f = on ? g : g.userData.far || g; if (x === this.hair) { this.full0 = f; this.low = null; this.capped = undefined; } else x.geometry = f; } }

  /** To which side of its line the older limb is bent, and how clearly (m). */
  bow(i, j, e, o = V()) { const p = (n, v) => v.setFromMatrixPosition(this.old[n].matrixWorld); p(i, a); p(e, b).sub(a).normalize(); p(j, o).sub(a); return o.addScaledVector(b, -o.dot(b)); }

  /** The limb i-j-e bent so that its end is at t, to the side `to` or, if that says little, where its turns have it. */
  reach(i, j, e, t, to, low = 0) {
    const { W, P } = this.m, R = this.m.B.rig, A = R.off[j].length(), Z = R.off[e].length(), o = P[i], end = W[e].clone(), dir = V().copy(t).sub(o), l = clamp(dir.length(), Math.abs(A - Z) + 0.02, (A + Z) * 0.998), x = (A * A + l * l - Z * Z) / (2 * l), h = Math.sqrt(Math.max(0, A * A - x * x)); dir.normalize();
    const mid = V().copy(P[j]).sub(o), side = mid.clone().addScaledVector(dir, -mid.dot(dir)).clampLength(0, 0.02).addScaledVector(V().set(0, 0, i === this.I.thigh_L || i === this.I.thigh_R ? 1 : -1).applyQuaternion(W[i]), 0.03).add(to); side.normalize().addScaledVector(DOWN, low); side.addScaledVector(dir, -side.dot(dir)).normalize(); /* (low: elbows hang, a hand on a grip) */ mid.copy(dir).multiplyScalar(x).addScaledVector(side, h);
    q.setFromUnitVectors(a.copy(DOWN).applyQuaternion(W[i]).normalize(), b.copy(mid).normalize()); W[i].premultiply(q); W[j].premultiply(q); q.setFromUnitVectors(a.copy(DOWN).applyQuaternion(W[j]).normalize(), b.copy(dir).multiplyScalar(l).sub(mid).normalize()); W[j].premultiply(q); W[i].normalize(); W[j].normalize(); W[e].copy(end); this.m.relocal(i, j, e); this.m.chain(i);
  }

  /** The way from the older head to this one for the hat p (mesh x), so that it sits (hat.js), found once for the two; null: no hat, or one that sits as it is. */
  seat(p, x) {
    const head = this.fig.meshes.find((k) => k.userData.kind === "head"); if (p !== this.ch.hat || x.isSkinnedMesh || !head) return null; const g = head.userData.near || head.geometry, known = (g.userData.hats ||= new Map()), key = `${p}|${this.ch.id}`; if (known.has(key)) return known.get(key);
    const J = this.m.B.rig.pos[this.I.head], P = g.attributes.position.array, X = []; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > J.y + 0.04) X.push(P[i] - J.x, P[i + 1] - J.y, P[i + 2] - J.z); const f = sit(p, x, this.fit, X); known.set(key, f === this.fit ? null : f); return known.get(key);
  }
  /** Hats, glasses: from the older head to the new one. Under a hat only the hair below its rim is drawn. */
  props() {
    const on = this.ch.hat && this.ch.hatVisible ? this.ch.hat : !!this.fig.hat; if (this.hair && on !== (this.capped || false)) { this.capped = on; this.low = null; this.hair.geometry = on ? this.under() : this.full0; }
    if (this.khan ??= this.fig.meshes.find((x) => x.userData.name === "khan") || false) this.khan.visible = !(this.ch.hatVisible && covers(this.ch.hat)); // (a helmet does not go over it)
    const o = this.old.head, h = this.I.head, H = this.head.matrixWorld.multiplyMatrices((this.stand ||= new Matrix4()).compose(this.P[h], this.W[h], one), this.fit); for (const [p, x] of this.ch.propObjs) {
      if (x.isSkinnedMesh) { if (x.skeleton !== this.hat) { const s = x.skeleton, i = s.bones.indexOf(o); if (i >= 0) { const B = s.bones.slice(); B[i] = this.head; this.hat = new Skeleton(B, s.boneInverses); this.hat.update = () => { this.now(); /* (drawn before the body it hung where the head had been a picture before) */ if (this.off) this.head.matrixWorld.multiplyMatrices(o.matrixWorld, this.farFit); Skeleton.prototype.update.call(this.hat); }; } if (this.hat) { (this.lent ||= new Map()).set(x, s); x.bind(this.hat, x.bindMatrix); } } }
      else if (x.parent === o) { x.onBeforeRender = this.now; x.matrixWorld.compose(x.position, x.quaternion, x.scale).premultiply(this.seat(p, x) || this.fit).premultiply(this.stand); }
    }
  }
  under() {
    if (this.low) return this.low; const g = this.full0, brow = g.attributes.fixj?.array, worn = this.ch.propObjs.get(this.ch.hat), S = this.ch.hatVisible && worn ? this.seat(this.ch.hat, worn) : null, J = this.m.B.rig.pos[this.I.head]; if (S) return (this.low = below(g, shell(worn), new Matrix4().copy(S).invert().multiply(m4.makeTranslation(-J.x, -J.y, -J.z)), (i) => brow && brow[i * 4] + 4 * brow[i * 4 + 1] === 8 /* (brows and lashes stay) */));
    const p = g.attributes.position, rim = J.y + this.crowns[1].top - 0.085, I = g.index.array, keep = [], hat = this.fig.meshes.find((x) => x.userData.name === "hat")?.geometry.attributes.position, j8 = g.attributes.fixj?.array, low = Float32Array.from({ length: p.count }, (_, i) => { if (j8 && j8[i * 4] + 4 * j8[i * 4 + 1] === 8) return 9; /* (brows and lashes stay) */ let y = rim; if (hat && p.getY(i) > J.y - 0.05) for (let j = 0; j < hat.count; j++) if (Math.hypot(hat.getX(j) - p.getX(i), hat.getZ(j) - p.getZ(i)) < 0.025) y = Math.min(y, hat.getY(j) - 0.004); return y; }); // (a costume's own hat: what would stand through its brim goes too)
    for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].every((k) => p.getY(I[t + k]) < low[I[t + k]])) keep.push(I[t], I[t + 1], I[t + 2]);
    this.low = new BufferGeometry(); Object.assign(this.low.attributes, g.attributes); this.low.setIndex(new BufferAttribute(new I.constructor(keep), 1)); return this.low;
  }
  /** Off again: the older figure is seen. */
  dispose() { if (this.ch.near === this) this.ch.near = null; this.fig.object.removeFromParent(); for (const k of [this.fig.meshes[0].skeleton, this.hat, this.low, this.m.panels?.geo]) k?.dispose(); /* (its own on the graphics card; made again if it is worn again: live.js tryOn) */ for (const [x, s] of this.lent || []) x.bind(s, x.bindMatrix); /* (the hat hangs on the older bones again: the next figure looks for them) */ for (const x of [this.ch.mesh, this.ch.hairMesh, this.ch.cards, this.ch.faceMesh]) if (x) x.visible = true; }
}
