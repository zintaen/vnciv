// A new figure on an older one (chars.js Character): the older stays, unseen, and everything that moves it (clips, seats, pose.js, falls, the
// hero's poses) moves the new one, since the main bones of both rest alike: limbs hang along -y, the face looks along +z. Standing, walking
// and running are the new figure's own (move.js). Hats and what the head and hands hold stay on the older bones' places.
import { rig } from "../chars.js";
import { BufferAttribute, BufferGeometry, Matrix4, Object3D, Quaternion, Skeleton, Sphere, Vector3 } from "../../../vendor/three/three.module.js";

const ss01 = (x) => Math.max(0, Math.min(1, x * 2.5)), V = () => new Vector3(), Q = () => new Quaternion(), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), DOWN = new Vector3(0, -1, 0), a = V(), b = V(), c = V(), d = V(), q = Q(), r = Q(), m4 = new Matrix4(), one = new Vector3(1, 1, 1);
const SIDE = ["L", "R"], LIMBS = SIDE.flatMap((s) => ["upperarm", "forearm", "hand", "thigh", "shin", "foot"].map((n) => `${n}_${s}`)), SPINE = [["spine", 0.35], ["spine1", 0.7], ["spine2", 0.9], ["spine3", 1]], FINGERS = ["index", "middle", "ring", "pinky"];
const ACTS = ["stance", "blockW", "fallW", "getupW", "actW", "hijackTailW", "kickTailW"]; // what pose.js plays over standing and walking: then the older bones lead

/** A head from above its joint: its top, and how wide, deep and far forward it is 6 to 8 cm lower, where a hat sits. list: [geometry, place of a point in the mesh's own pose]. */
export function crown(list, o, k = 1) {
  const X = []; for (const [g, M] of list) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { a.fromBufferAttribute(p, i); if (M) a.applyMatrix4(M); a.sub(o).multiplyScalar(k); if (a.y > 0.05) X.push([a.x, a.y, a.z]); } }
  const top = X.map((p) => p[1]).sort((x, y) => y - x)[Math.floor(X.length / 400)], ring = X.filter((p) => p[1] < top - 0.06 && p[1] > top - 0.08), ext = (c) => { const v = ring.map((p) => p[c]).sort((x, y) => x - y); return [v[Math.floor(v.length * 0.01)], v[Math.ceil(v.length * 0.99) - 1]]; }, x = ext(0), z = ext(2); return { top, w: x[1] - x[0], l: z[1] - z[0], z: (z[0] + z[1]) / 2 };
}

export class Follow {
  /** ch: the older Character (its `fist` [left, right], 0 to 1, closes the hands); fig: figure.js dress(); head: the older head's size, if its mesh is another by now. */
  constructor(ch, fig, head = null) {
    this.ch = ch; ch.mesh.receiveShadow = true; this.fig = fig; const m = (this.m = fig.mover), o = ch.object, I = (this.I = m.D.bone), bone = (n) => o.getObjectByName(n); this.g = 1; this.t = 0; this.sole = fig.body.sole; m.led = true; this.every = 1; this.hung = 0; this.wait = 0;
    this.old = Object.fromEntries(["hips", "spine", "head", ...LIMBS].map((n) => [n, bone(n)])); this.curl = SIDE.map((s) => FINGERS.map((f) => bone(`${f}_1_${s}`)).filter(Boolean)); this.rest = rig().ankle;
    this.W = m.W.map(Q); this.P = m.P.map(V); this.head = new Object3D(); this.head.matrixWorldAutoUpdate = false; this.fist = [0, 0]; this.hair = fig.meshes.find((x) => x.userData.kind === "hair"); this.full0 = this.hair?.geometry;
    { const e = ch.mesh.skeleton.boneInverses[ch.mesh.skeleton.bones.indexOf(this.old.head)], k = o.scale.y, A = head || crown([[ch.mesh.geometry, e], ...(ch.hairMesh ? [[ch.hairMesh.geometry, e]] : [])], V(), k), N = crown(fig.meshes.filter((x) => x.userData.kind === "head" || x.userData.kind === "hair").map((x) => [x.geometry]), m.B.rig.pos[I.head]), s = Math.sqrt((N.w * N.l) / (A.w * A.l)); this.fit = new Matrix4().makeTranslation(0, N.top, N.z).multiply(m4.makeScale(s, s, s)).multiply(new Matrix4().makeTranslation(0, -A.top, -A.z)).multiply(new Matrix4().makeScale(k, k, k)); this.crowns = [A, N]; } // (hats are made for the older head: moved and sized for this one)
    ch.trunk?.(false); const f = fig.object, me = this, ball = new Sphere(V(), 1.6); /* (all that a person is, round the hips: out of the picture and of the shadow's it is neither drawn nor posed) */ f.matrixAutoUpdate = f.matrixWorldAutoUpdate = false; f.matrixWorld.identity(); for (const x of m.bones) x.matrixWorldAutoUpdate = false; for (const x of fig.meshes) { x.matrixAutoUpdate = x.matrixWorldAutoUpdate = false; x.userData.follow = true; if (x.isSkinnedMesh) { x.frustumCulled = true; x.boundingSphere = ball; } } o.add(f);
    f.updateMatrixWorld = function () { if (me.off) return; /* (else the one who stands in for it is hidden too, and nobody is seen) */ if (!me.met) me.met = !me.known || fig.meshes.every((x) => !x.visible || me.known(x)); /* (until the graphics card has drawn all of it once, admit.js: the older one stays, or nobody is there for some pictures) */ for (const x of [ch.mesh, ch.hairMesh, ch.cards, ch.faceMesh]) if (x) x.visible = !me.met; me.due = true; ball.center.setFromMatrixPosition(me.old.hips.matrixWorld); }; // (the older bones are where they will be drawn: they come before this in the tree)
    const sk = fig.meshes[0].skeleton; sk.update = function () { if (me.due) { me.due = false; if (!me.done) me.pose(); } Skeleton.prototype.update.call(this); };
  }

  /** After the older figure's update. speed m/s; own: it only stands, walks or runs (else the older one leads); ground(x, z) → height; without it, level with where the older one stands (not the sea: a town 7 m up had its people under the street). */
  frame(dt, speed, own, ground = null) {
    this.done = false; // (true: posed for this picture already, hero/cape.js; asked twice while the lead passes from one figure to the other it would give two poses)
    this.holds = [...this.ch.propObjs.values()].some((x) => x.visible && !x.isSkinnedMesh && x.parent !== this.old.head);
    const m = this.m, o = this.ch.object, s = this.ch.layer?.s, lead = !own || this.ch.doll || this.holds || (s && ACTS.some((k) => s[k] > 0.02)); if (this.hair) { const w = this.hair.material.userData.u.uWet; w.value = clamp(w.value + (this.ch.layer?.st?.pose === "swim" ? dt * 4 : -dt / 20), 0, 1); } this.hung += dt; this.g = clamp(this.g + (lead ? -dt / 0.12 : dt / 0.22), 0, 1);
    if (this.g > 0) { const v = Math.max(0, speed); o.updateWorldMatrix(true, false); a.setFromMatrixPosition(o.matrixWorld); m.yaw = o.rotation.y; if (a.distanceTo(m.pos) > 1.5 || this.g < 0.1) for (const f of m.feet) { f.lock = null; f.off.set(0, 0, 0); } this.v = (this.v ?? v) + (v - (this.v ?? v)) * (1 - Math.exp(-dt * 14)); m.pos.set(a.x - Math.sin(m.yaw) * this.v * dt, a.y, a.z - Math.cos(m.yaw) * this.v * dt); m.shape = s ? (L) => { const y = clamp(s.lookYaw || 0, -1, 1), p = clamp(s.lookPitch || 0, -0.5, 0.5); for (const [n, k] of [["neck", 0.4], ["head", 0.6]]) L[this.I[n]].premultiply(q.setFromAxisAngle(b.set(0, 1, 0), y * k)).multiply(q.setFromAxisAngle(b.set(1, 0, 0), p * k)); } : null; const y = a.y; m.update(dt, this.v, 0, ground || (() => y)); m.pos.copy(a); }
    else { m.live(dt); }
  }

  /** The new bones for the older ones as they stand now. */
  pose() {
    const { m, I, old, W, P, g } = this, D = m.D, R = m.B.rig, n = W.length, up = 1 - g;
    if (g > 0) { m.W.forEach((w, i) => W[i].copy(w)); m.P.forEach((p, i) => { P[i].copy(p); P[i].y += this.sole; }); }
    if (up > 0) {
      const at = (n, o) => o.setFromMatrixPosition(old[n].matrixWorld), turn = (n, o) => { old[n].matrixWorld.decompose(d, o, c); return o; }, seat = !!this.ch.current && this.ch.object.userData.seated; let scale = 1;
      this.ch.object.matrixWorld.decompose(m.pos, r, c); scale = c.y; m.yaw = Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y));
      for (const l of m.L) l.identity(); const F = m.W, X = m.P, hips = I.hips, L = m.L; F[0].copy(r); X[0].copy(m.pos); turn("hips", F[hips]); at("hips", X[hips]); this.raise = 0;
      if (!seat && !this.ch.sits) { let long = 0, own = 0, low = 0; for (const s of SIDE) { at(`thigh_${s}`, a); at(`shin_${s}`, b); at(`foot_${s}`, c); long = a.distanceTo(b) + b.distanceTo(c); low = Math.max(low, a.y - c.y); } own = R.off[I.shin_L].length() + R.off[I.foot_L].length(); const more = own - long + this.sole + m.ankle - this.rest * scale; this.raise = more > 0 ? more * clamp(low / long, 0, 1) ** 3 : more * ss01(low / long); X[hips].y += this.raise; } // (legs longer than the older ones: the hips stand higher by that, or the knees would bend)
      const sp = turn("spine", Q()), hd = turn("head", Q()); for (const [n, k] of SPINE) F[I[n]].copy(F[hips]).slerp(sp, k); F[I.neck].copy(sp).slerp(hd, 0.5); F[I.head].copy(hd); for (const s of SIDE) F[I[`clavicle_${s}`]].copy(sp); for (const n of LIMBS) turn(n, F[I[n]]); for (const s of SIDE) F[I[`toes_${s}`]].copy(F[I[`foot_${s}`]]);
      for (const [n] of [...SPINE, ["neck"], ["head"], ...SIDE.map((s) => [`clavicle_${s}`]), ...LIMBS.map((x) => [x]), ...SIDE.map((s) => [`toes_${s}`])]) { const i = I[n]; L[i].copy(F[D.parent[i]]).invert().multiply(F[i]); }
      // the hands' ease or grip
      SIDE.forEach((s, k) => { let f = 0; for (const b of this.curl[k]) f += 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w))) / this.curl[k].length; f = Math.max(this.ch.fist?.[k] || 0, seat ? 0.85 : 0, this.ch.layer?.s?.stance || 0, clamp((f - 0.15) / 0.9, 0, 1)); this.fist[k] = f; for (const j of m.ease) if ((j[4] > 0) === !k) m.grip(L, j, f); });
      m.chain(hips); m.rhythm(); const target = V(), k = this.sole + m.ankle - this.rest * scale;
      if (!this.loose) for (const s of SIDE) { at(`upperarm_${s}`, a); at(`forearm_${s}`, b); at(`hand_${s}`, target); const bent = seat || this.holds ? 1 : ss01(c.copy(b).sub(a).angleTo(a.copy(target).sub(b)) - 0.35); target.y += this.holds ? 0 : this.raise; target.lerpVectors(X[I[`hand_${s}`]], target, bent); /* (an arm that hangs hangs as straight: this one is longer, its elbow stood out) */ this.reach(I[`upperarm_${s}`], I[`forearm_${s}`], I[`hand_${s}`], target, this.bow(`upperarm_${s}`, `forearm_${s}`, `hand_${s}`), seat ? 0.5 : 0); target.set(0, k, 0).applyQuaternion(F[I[`foot_${s}`]]).add(at(`foot_${s}`, a)); this.reach(I[`thigh_${s}`], I[`shin_${s}`], I[`foot_${s}`], target, this.bow(`thigh_${s}`, `shin_${s}`, `foot_${s}`)); }
      m.helpers(); if (g > 0) { const t = up * up * (3 - 2 * up); for (let i = 0; i < n; i++) { W[i].slerp(F[i], t); P[i].lerp(X[i], t); } } else for (let i = 0; i < n; i++) { W[i].copy(F[i]); P[i].copy(X[i]); }
    }
    const B = m.bones; for (let i = 0; i < n; i++) B[i].matrixWorld.compose(P[i], W[i], one); m.write(); this.props();
    if (m.panels) { if (--this.wait <= 0 && this.hung > 0) { this.wait = this.every; m.panels.step(this.hung); this.hung = 0; } m.panels.mesh.matrixWorld.compose(a.copy(m.pos).setY(m.pos.y + g * this.sole), q.setFromAxisAngle(b.set(0, 1, 0), m.yaw), one); } // (every: how many pictures the long panels hang still between two steps)
  }

  /** Seen; or not (fit: 16 numbers), and the older figure in its place, a far figure whose head wears the hats by fit (tools/people/far.js). */
  show(on, fit) {
    if (on === !this.off) return; this.off = !on; this.ch.trunk?.(); this.fig.object.visible = on; if (on) this.hung = this.g = 0; else { (this.farFit ||= new Matrix4()).fromArray(fit); this.props(); for (const x of [this.ch.mesh, this.ch.hairMesh, this.ch.cards, this.ch.faceMesh]) if (x) x.visible = true; }
    for (const x of this.ch.propObjs.values()) if (!x.isSkinnedMesh && x.parent === this.old.head) { x.matrixAutoUpdate = on; if (!on) { x.matrix.compose(x.position, x.quaternion, x.scale).premultiply(this.farFit); x.matrixWorldNeedsUpdate = true; } }
  }

  /** Every triangle, or the few for farther off (keep.js). */
  full(on) { if (on === this.isFull) return; this.isFull = on; for (const x of this.fig.meshes) { const g = (x.userData.near ||= x.geometry), f = on ? g : g.userData.far || g; if (x === this.hair) { this.full0 = f; this.low = null; this.capped = undefined; } else x.geometry = f; } }

  /** To which side of its line the older limb is bent, and how clearly (m). */
  bow(i, j, e, o = V()) { const p = (n, v) => v.setFromMatrixPosition(this.old[n].matrixWorld); p(i, a); p(e, b).sub(a).normalize(); p(j, o).sub(a); return o.addScaledVector(b, -o.dot(b)); }

  /** The limb i-j-e bent so that its end is at t, to the side `to` or, if that says little, where its turns have it. */
  reach(i, j, e, t, to, low = 0) {
    const { W, P } = this.m, R = this.m.B.rig, A = R.off[j].length(), Z = R.off[e].length(), o = P[i], end = W[e].clone(), dir = V().copy(t).sub(o), l = clamp(dir.length(), Math.abs(A - Z) + 0.02, (A + Z) * 0.998), x = (A * A + l * l - Z * Z) / (2 * l), h = Math.sqrt(Math.max(0, A * A - x * x)); dir.normalize();
    const mid = V().copy(P[j]).sub(o), side = mid.clone().addScaledVector(dir, -mid.dot(dir)).clampLength(0, 0.02).addScaledVector(V().set(0, 0, i === this.I.thigh_L || i === this.I.thigh_R ? 1 : -1).applyQuaternion(W[i]), 0.03).add(to); side.normalize().addScaledVector(DOWN, low); side.addScaledVector(dir, -side.dot(dir)).normalize(); /* (low: elbows hang, a hand on a grip) */ mid.copy(dir).multiplyScalar(x).addScaledVector(side, h);
    q.setFromUnitVectors(a.copy(DOWN).applyQuaternion(W[i]).normalize(), b.copy(mid).normalize()); W[i].premultiply(q); W[j].premultiply(q); q.setFromUnitVectors(a.copy(DOWN).applyQuaternion(W[j]).normalize(), b.copy(dir).multiplyScalar(l).sub(mid).normalize()); W[j].premultiply(q); W[e].copy(end); this.m.relocal(i, j, e); this.m.chain(i);
  }

  /** Hats, glasses: from the older head to the new one. Under a hat only the hair below its rim is drawn. */
  props() {
    const on = this.fig.hat || !!(this.ch.hat && this.ch.hatVisible); if (this.hair && on !== !!this.capped) { this.capped = on; this.hair.geometry = on ? this.under() : this.full0; }
    const o = this.old.head, h = this.I.head, H = this.head.matrixWorld.compose(this.P[h], this.W[h], one).multiply(this.fit); for (const [p, x] of this.ch.propObjs) {
      if (x.isSkinnedMesh) { if (x.skeleton !== this.hat) { const s = x.skeleton, i = s.bones.indexOf(o); if (i >= 0) { const B = s.bones.slice(); B[i] = this.head; this.hat = new Skeleton(B, s.boneInverses); this.hat.update = () => { if (this.off) this.head.matrixWorld.multiplyMatrices(o.matrixWorld, this.farFit); Skeleton.prototype.update.call(this.hat); }; } if (this.hat) { (this.lent ||= new Map()).set(x, s); x.bind(this.hat, x.bindMatrix); } } }
      else if (x.parent === o) x.matrixWorld.multiplyMatrices(H, m4.compose(x.position, x.quaternion, x.scale));
    }
  }
  under() {
    if (this.low) return this.low; const g = this.full0, p = g.attributes.position, J = this.m.B.rig.pos[this.I.head], rim = J.y + this.crowns[1].top - 0.085, I = g.index.array, keep = [], hat = this.fig.meshes.find((x) => x.userData.name === "hat")?.geometry.attributes.position, j8 = g.attributes.fixj?.array, low = Float32Array.from({ length: p.count }, (_, i) => { if (j8 && j8[i * 4] + 4 * j8[i * 4 + 1] === 8) return 9; /* (brows and lashes stay) */ let y = rim; if (hat && p.getY(i) > J.y - 0.05) for (let j = 0; j < hat.count; j++) if (Math.hypot(hat.getX(j) - p.getX(i), hat.getZ(j) - p.getZ(i)) < 0.025) y = Math.min(y, hat.getY(j) - 0.004); return y; }); // (a costume's own hat: what would stand through its brim goes too)
    for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].every((k) => p.getY(I[t + k]) < low[I[t + k]])) keep.push(I[t], I[t + 1], I[t + 2]);
    this.low = new BufferGeometry(); Object.assign(this.low.attributes, g.attributes); this.low.setIndex(new BufferAttribute(new I.constructor(keep), 1)); return this.low;
  }
  /** Off again: the older figure is seen. */
  dispose() { this.fig.object.removeFromParent(); for (const [x, s] of this.lent || []) x.bind(s, x.bindMatrix); /* (the hat hangs on the older bones again: the next figure looks for them) */ for (const x of [this.ch.mesh, this.ch.hairMesh, this.ch.cards, this.ch.faceMesh]) if (x) x.visible = true; }
}
