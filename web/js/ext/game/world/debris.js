// Things knocked loose: parts of crashed vehicles, street props, splinters of glass. Each piece is one rigid box: it
// flies, bounces, slides, tumbles onto its flattest side and rests; walls stop it, a vehicle or a runner kicks it on.
// Bounded: MAX pieces and SHARDS splinters. A piece goes when it is old and out of sight (a prop's `back` then puts the
// prop where it stood). Scene frame: x east, y up, z south.
import { BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, Color } from "../../../vendor/three/three.module.js";
import { track } from "../look/shade.js";

export const MAX = 40, SHARDS = 160;
const G = 9.81, REST_S = 75, FAR_M = 45;
const U = new Vector3(), A = new Vector3(), Q = new Quaternion(), M = new Matrix4(), S1 = new Vector3(), UP = new Vector3(0, 1, 0);

const Q0 = new Quaternion();
/** How far piece b is in a wall, a trunk or a post: its middle near it, its middle in it, a broad one's round (a basket stood half in a tree), and each end of a long one. */
function walled(b, solid) {
  const i = b.h[0] > b.h[1] && b.h[0] > b.h[2] ? 0 : b.h[1] > b.h[2] ? 1 : 2; let n = (solid(b.p.x, b.p.z, 0.12) ? 1 : 0) + (solid(b.p.x, b.p.z, 0.02) ? 1 : 0);
  const r = Math.min(0.3, b.h[0] + b.h[1] + b.h[2] - Math.max(...b.h) - Math.min(...b.h)); if (r > 0.12) for (const k of [1, 0.8, 0.6]) if (solid(b.p.x, b.p.z, r * k)) n++;
  if (b.h[i] > 0.3) { U.set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(b.q).multiplyScalar(b.h[i] * 0.95); for (const s of [-1, 1]) if (solid(b.p.x + U.x * s, b.p.z + U.z * s, 0.02)) n++; }
  return n;
}
/** One step of a piece {p, v, w (rad/s): Vector3, q: Quaternion, h: half sizes [x, y, z]} over ground(x, z) → y; solid(x, z, r): a wall
 *  there. Pure. → true while it moves. */
export function stepPiece(b, dt, ground, solid = null) {
  if (b.still) return false;
  dt = Math.min(dt, 0.05);
  b.v.y -= G * dt;
  const x0 = b.p.x, z0 = b.p.z, in0 = solid && walled(b, solid);
  b.p.addScaledVector(b.v, dt);
  if (solid && walled(b, solid) > in0) { b.p.x = x0; b.p.z = z0; b.v.x *= -0.3; b.v.z *= -0.3; }
  const a = b.w.length(), in1 = solid && walled(b, solid);
  if (a > 1e-4) { Q0.copy(b.q); b.q.premultiply(Q.setFromAxisAngle(A.copy(b.w).divideScalar(a), a * dt)).normalize(); if (solid && walled(b, solid) > in1) { b.q.copy(Q0); b.w.multiplyScalar(-0.3); } } // (a sign's pole turns no further than the wall)
  // the lowest point of the turned box, and the axis it will come to rest on (short ones win: a plate lies flat; a long thin one never stands)
  let low = 0, best = -1, ax = 1, up = 1;
  for (let i = 0; i < 3; i++) {
    const y = U.set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(b.q).y;
    low += Math.abs(y) * b.h[i];
    const s = b.h[i] > 2.4 * (b.h[0] + b.h[1] + b.h[2] - b.h[i] - Math.min(...b.h)) ? 0 : Math.abs(y) / (b.h[i] + 0.02); if (s > best) { best = s; ax = i; up = Math.sign(y) || 1; }
  }
  if (b.on != null) { ax = b.on; up = 1; } // (what always comes to stand on its bottom: a basket)
  const gy = ground(b.p.x, b.p.z) + low;
  if (b.p.y > gy + 0.004) return true;
  b.p.y = gy;
  if (b.v.y < -0.9) b.v.y *= -0.24; else b.v.y = 0;
  const hs = Math.hypot(b.v.x, b.v.z), k = hs ? Math.max(0, hs - (b.mu || 0.55) * G * dt) / hs : 0; b.v.x *= k; b.v.z *= k;
  // over the edge it stands on, gravity turns it down flat
  U.set(+(ax === 0), +(ax === 1), +(ax === 2)).multiplyScalar(up).applyQuaternion(b.q); A.crossVectors(U, UP);
  const tilt = Math.asin(Math.min(1, A.length()));
  b.w.multiplyScalar(Math.exp(-5 * dt)); if (tilt > 1e-3) b.w.addScaledVector(A.normalize(), Math.min(26, 60 * tilt) * dt);
  if (tilt < 0.03 && b.v.lengthSq() < 0.01 && b.w.lengthSq() < 0.2) { b.q.premultiply(Q.setFromUnitVectors(U.normalize(), UP)); b.still = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
  return !b.still;
}

/** @param ground(x, z) scene → height; solid(x, z, r) → truthy at a wall, a trunk, a post. */
export function createDebris(scene, { ground, solid = null }) {
  const list = [], wait = []; // (wait: props whose pieces are gone, {home, back, t}: back where they stood once nobody looks)
  let shards = null, sn = 0, born = 0;
  const sh = Array.from({ length: SHARDS }, () => ({ t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, r: 0, s: 1 }));
  const rnd = (() => { let s = 0x2545f491; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; })(); // (seeded: the same run, the same splinters)
  function drop(b) {
    b.mesh.removeFromParent(); if (b.own) b.mesh.geometry.dispose();
    b.release?.(); list.splice(list.indexOf(b), 1); if (b.back) later(b.home || b.p.clone(), b.back, b.age);
  }
  const later = (home, back, t = 0) => { if (back) wait.push({ home, back, t }); };
  /** o: {mesh, home?: where it stood, v, w: Vector3 (copied), own: dispose its geometry, of: what it came from (all of one thing share it), release(), back() (when it is gone and its home is out of sight), kind} */
  function add(o) {
    while (list.length >= MAX) drop(list.find((b) => b.still) || list[0]);
    const g = o.mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
    const s = g.boundingBox.getSize(new Vector3()).multiply(o.mesh.scale), c = g.boundingBox.getCenter(new Vector3());
    if (c.lengthSq() > 1e-8) { // (turned about its middle: its own copy of the positions, the rest shared)
      const n = new BufferGeometry(), a = g.attributes.position, p = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) { p[i * 3] = a.getX(i) - c.x; p[i * 3 + 1] = a.getY(i) - c.y; p[i * 3 + 2] = a.getZ(i) - c.z; }
      for (const k in g.attributes) n.setAttribute(k, g.attributes[k]);
      n.setAttribute("position", new BufferAttribute(p, 3)); n.setIndex(g.index); for (const q of g.groups) n.addGroup(q.start, q.count, q.materialIndex); n.userData = g.userData; n.computeBoundingSphere();
      if (o.own) g.dispose();
      for (const k of o.mesh.children) k.position.sub(c);
      o.mesh.geometry = n; o.own = true; if (o.mesh.isInstancedMesh) o.mesh.boundingSphere = null; o.mesh.position.add(c.multiply(o.mesh.scale).applyQuaternion(o.mesh.quaternion));
    }
    const b = { ...o, p: o.mesh.position, q: o.mesh.quaternion, v: o.v.clone(), w: o.w.clone(), h: [s.x / 2, s.y / 2, s.z / 2], age: 0, still: false, mu: o.mu };
    o.mesh.castShadow = o.mesh.userData.body = true; scene.add(o.mesh); list.push(b);
    return b;
  }
  /** n splinters bursting from (x, y, z), carried along by (vx, vz). color: "#…"; of: what they came from */
  function burst(x, y, z, vx, vz, n, color = "#cfe3e6", spread = 0.6, size = 1, of = null) {
    if (!shards) {
      const g = new BoxGeometry(0.022, 0.004, 0.016);
      shards = new InstancedMesh(g, track(new MeshStandardMaterial({ roughness: 0.25, side: DoubleSide })), SHARDS); shards.frustumCulled = false; shards.count = SHARDS; shards.name = "shards";
      shards.instanceMatrix.array.fill(0); shards.setColorAt(0, new Color(1, 1, 1)); scene.add(shards);
    }
    const c = new Color(color), gy = ground(x, z);
    for (let i = 0; i < n; i++) {
      const q = sh[sn], a = rnd() * 6.283, v = rnd() * 2.2;
      Object.assign(q, { t: 26 + rnd() * 6, x: x + (rnd() - 0.5) * spread, y: y + (rnd() - 0.5) * spread * 0.6, z: z + (rnd() - 0.5) * spread, vx: vx * (0.3 + rnd() * 0.6) + Math.cos(a) * v, vy: rnd() * 2.4, vz: vz * (0.3 + rnd() * 0.6) + Math.sin(a) * v, g: gy, r: rnd() * 6, s: (0.6 + rnd() * 1.3) * size, of, id: ++born, held: null });
      shards.setColorAt(sn, c); sn = (sn + 1) % SHARDS;
    }
    shards.instanceColor.needsUpdate = true;
  }
  /** A body {x, y (metres north), h, L, W, v} runs into what lies there. */
  function kick(k) {
    const c = Math.cos(k.h), s = Math.sin(k.h), vx = c * k.v, vz = -s * k.v;
    for (const b of list) {
      const dx = b.p.x - k.x, dy = -b.p.z - k.y, f = dx * c + dy * s, l = -dx * s + dy * c;
      if (Math.abs(f) > k.L / 2 + 0.1 || Math.abs(l) > k.W / 2 + 0.05 || b.p.y - ground(b.p.x, b.p.z) > 1.2 || Math.hypot(b.v.x, b.v.z) > Math.abs(k.v) * 0.8) continue;
      const out = Math.sign(l || 1) * Math.abs(k.v) * 0.35;
      b.v.set(vx * 0.9 - s * out, 0.8 + Math.abs(k.v) * 0.08, vz * 0.9 - c * out); b.w.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(Math.min(14, Math.abs(k.v) * 1.6)); b.still = false; b.age = Math.min(b.age, 5);
    }
  }
  /** seen(p: Vector3) → in the picture now; (px, pz): the player. */
  function update(dt, px, pz, seen = () => false) {
    for (let i = list.length; i--;) {
      const b = list[i]; b.age += dt;
      stepPiece(b, dt, ground, solid);
      if (b.age > REST_S && (Math.hypot(b.p.x - px, b.p.z - pz) > FAR_M || !seen(b.p)) && (!b.home || !seen(b.home))) drop(b);
    }
    for (let i = wait.length; i--;) { const q = wait[i]; q.t += dt; if (q.t > REST_S && (Math.hypot(q.home.x - px, q.home.z - pz) > FAR_M || !seen(q.home))) { wait.splice(i, 1); q.back(); } }
    if (!shards) return;
    let on = false;
    for (let i = 0; i < SHARDS; i++) {
      const q = sh[i]; if (q.t <= 0) continue;
      if (q.held) { on = true; M.compose(U.fromArray(q.held.p), Q.fromArray(q.held.q), S1.setScalar(q.held.hide ? 0 : q.s)); shards.setMatrixAt(i, M); continue; } // (on its way back: physics/street.js)
      on = true; if (!q.wait || q.t > 2) q.t -= dt; // (wait: it goes back, it does not fade)
      const fly = q.y > q.g + 0.004;
      if (fly) { q.vy -= G * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.r += 9 * dt; if (q.y <= q.g + 0.004) { if (q.vy < -1.2) { q.y = q.g + 0.005; q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5; } else q.y = q.g + 0.003; } }
      else if (!(q.t < 1)) continue; // (lying: its matrix stands)
      M.compose(U.set(q.x, q.y, q.z), Q.setFromAxisAngle(A.set(fly ? 0.6 : 0, 0.8, 0).normalize(), q.r), S1.setScalar(q.t < 1 ? Math.max(0, q.t) * q.s : q.s)); shards.setMatrixAt(i, M);
    }
    if (on) shards.instanceMatrix.needsUpdate = true;
    shards.visible = on;
  }
  return {
    add, burst, kick, later, update, list, splinters: sh,
    /** How splinter q lies or flies now: [[x, y, z], quaternion]. */
    lies(q) { return [[q.x, q.y, q.z], Q.setFromAxisAngle(A.set(q.y > q.g + 0.004 ? 0.6 : 0, 0.8, 0).normalize(), q.r).toArray()]; },
    /** Splinter q is home: gone from the picture; what broke stands there again when it left nothing but splinters. */
    whole(q) { q.t = 0; q.held = null; M.makeScale(0, 0, 0); shards.setMatrixAt(sh.indexOf(q), M); shards.instanceMatrix.needsUpdate = true; const i = wait.findIndex((w) => w.home === q.of); if (i >= 0) wait.splice(i, 1)[0].back(); },
    /** This piece is home again (physics/street.js): what it came from stands there at once. */
    gone(b) { const f = b.back; b.back = null; if (list.includes(b)) drop(b); f?.(); },
    dispose() { while (list.length) { const b = list[0]; b.back = null; drop(b); } wait.length = 0; if (shards) { shards.removeFromParent(); shards.geometry.dispose(); shards.material.dispose(); shards.dispose(); } },
  };
}
