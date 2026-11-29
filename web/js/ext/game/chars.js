// G5a: rigged characters with skeletal animation and drivable vehicles for the role-play mode, made in
// tools/blender/chars.py and shipped as web/assets/game/chars/{people,vehicles}.glb.gz (gzip of KHR_mesh_quantization
// GLBs, no wasm decoder, so no CSP change) with the manifest chars/chars.json. Nothing loads until loadChars().
//
//   await loadChars();                                   // both files (never throws; null when unavailable)
//   const c = character("farmer", { paints: ["#4a4038", "#2a2622"] });
//   scene.add(c.object); c.move(1.2);                    // idle / walk / run picked by speed (m/s), feet stay planted
//   c.play("talk"); c.play("farm");                      // any clip; props (hoe, shoulder pole, stick) follow the clip
//   frame: c.update(dt);                                 // = c.mixer.update(dt)
//   const v = vehicle("scooter", { paint: "#c8d4dc" }); mount(c, v);   // rider on the seat, `ride` pose
//   frame: v.update(dt, speed, steer);                  // wheels spin by distance / radius, front wheels / bars steer
//   const crowd = new Crowd(scene); crowd.add({ char: "vendor", x, y, z, yaw, speed });  crowd.update(dt, eye)
//
// Characters face +z, metres, origin between the feet. Clips are in place: move the object yourself at `speed`
// (character.move sets timeScale = speed / (clip speed × scale), the gait's stride then matches the ground).
// Seated clips put the root on a seat anchor: vehicles' `seat` / `seat2` nodes, or the top centre of the kit's
// stool_plastic (clip "sit", 0.30 m) on the ground.
import {
  AnimationMixer, BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh, LoopRepeat, Matrix3,
  Matrix4, MeshLambertMaterial, Quaternion, Vector3,
} from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "../../vendor/three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "../../vendor/three/addons/utils/BufferGeometryUtils.js";
import { gunzip } from "../../app/worldbin.js";
import { kitMaterial } from "./assets.js";

let env = null; // {fetch, base}
const E = () => (env ??= { fetch: (...a) => fetch(...a), base: document.baseURI });
const url = (p) => new URL(`assets/game/chars/${p}`, E().base).href;
let man = null, lib = null, L = null; // L: the loaded library (sync access once loadChars() resolved)
const hex3 = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

/** Tests (or a non-browser host) set fetch/base; resets the caches. */
export function configure(o) { env = { fetch: (...a) => fetch(...a), base: globalThis.document?.baseURI, ...o }; man = null; lib = null; L = null; paintedCache.clear(); }
export const paintedCount = () => paintedCache.size;

/** chars.json (promise); null when it cannot be read. */
export function manifest() {
  return (man ??= E().fetch(url("chars.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((m) => { if (!m) man = null; return m; })); // (null: asked again next time)
}

async function glb(file) {
  const r = await E().fetch(url(file));
  if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
  const buf = await gunzip(await r.arrayBuffer());
  if (!buf) throw new Error("no DecompressionStream");
  return new GLTFLoader().parseAsync(buf, "");
}

/** A float copy of an attribute's first n components (dequantized). */
function f32(a, n = a.itemSize) {
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k);
  return out;
}

/** COLOR_0 (rgb = colour × AO, a = tint / 2) → "color" (3 floats) + "tint", as the kit's merge() layout. */
function prep(g) {
  const c = g.attributes.color, tint = new Float32Array(c.count);
  for (let i = 0; i < c.count; i++) tint[i] = Math.round(c.getComponent(i, 3) * 2);
  g.setAttribute("color", new BufferAttribute(f32(c, 3), 3));
  g.setAttribute("tint", new BufferAttribute(tint, 1));
  return g;
}

/** A shallow geometry copy whose colours carry paints A/B (sRGB hex) on the tinted parts. One per (geometry, paints):
 * the copies share the template's attributes, so none is ever disposed (that would drop the shared GPU buffers) and
 * the cache keeps their number bounded by the paint palettes instead of growing with every figure or vehicle made. */
const paintedCache = new Map();
function painted(g, a, b) {
  const key = `${g.uuid}|${a}|${b}`;
  let out = paintedCache.get(key);
  if (!out) paintedCache.set(key, (out = paint(g, a, b)));
  return out;
}
function paint(g, a, b) {
  const out = new BufferGeometry();
  for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
  out.setIndex(g.index); out.boundingBox = g.boundingBox; out.boundingSphere = g.boundingSphere;
  if (!a && !b) return out;
  const base = g.attributes.color.array, t = g.attributes.tint.array, col = new Float32Array(base.length);
  const P = [null, a && hex3(a), b && hex3(b)];
  for (let i = 0; i < t.length; i++) {
    const p = P[t[i]];
    for (let k = 0; k < 3; k++) col[i * 3 + k] = p ? base[i * 3 + k] * p[k] : base[i * 3 + k];
  }
  out.setAttribute("color", new BufferAttribute(col, 3));
  return out;
}

/** Load both files once; resolves to the library or null (logged once). */
export function loadChars() {
  return (lib ??= (async () => {
    const m = await manifest();
    if (!m) throw new Error("no chars.json");
    const [p, v] = await Promise.all([glb(m.files.people.file), glb(m.files.vehicles.file)]);
    const mat = new MeshLambertMaterial({ vertexColors: true });
    const glass = new MeshLambertMaterial({ color: 0x9fb4c4, transparent: true, opacity: 0.38, depthWrite: false });
    const lb = { m, mat, glass, chars: new Map(), props: new Map(), clips: new Map(), vehicles: new Map() };
    for (const c of p.animations) lb.clips.set(c.name, c);
    const root = p.scene.getObjectByName("root");
    const kids = [...p.scene.children];
    for (const o of kids) {
      const u = o.userData;
      if (u.kind === "prop") { prep(o.geometry); o.material = mat; o.castShadow = true; lb.props.set(u.id, o); }
    }
    for (const o of kids) {
      if (o.userData.kind !== "char") continue;
      prep(o.geometry); o.material = mat; o.castShadow = true;
      const tmp = new Group();
      tmp.add(root, o);
      const t = cloneSkinned(tmp);
      t.userData.id = o.userData.id;
      lb.chars.set(o.userData.id, t);
    }
    for (const o of v.scene.children) {
      if (o.userData.kind !== "vehicle") continue;
      o.traverse((n) => {
        if (!n.isMesh) return;
        prep(n.geometry);
        n.material = /_glass$/.test(n.name) ? glass : mat;
        n.castShadow = !/_glass$/.test(n.name);
      });
      lb.vehicles.set(o.userData.id, o);
    }
    return (L = lb);
  })().catch((e) => { console.warn("game chars:", e.message); lib = null; return null; })); // (a failed load is tried again on the next call)
}

/** Clip name for a character after its aliases (the elder stoops: idle → idle_old …). */
export function clipFor(id, name) {
  const s = L?.m.characters[id];
  return s?.alias?.[name] || name;
}

/** idle / walk / run for a speed in m/s (the character's scale applied) and the timeScale that keeps feet planted. */
export function gaitClip(id, speed) {
  const s = L.m.characters[id], v = Math.abs(speed) / s.scale;
  const base = v < 0.15 ? "idle" : v < 1.9 ? "walk" : "run", name = clipFor(id, base), c = L.m.clips[name];
  return { name, timeScale: c.speed ? Math.min(3, Math.max(0.4, v / c.speed)) : 1 };
}

class Character {
  constructor(id, o) {
    const s = L.m.characters[id];
    this.id = id; this.spec = s;
    this.object = cloneSkinned(L.chars.get(id));
    this.object.scale.setScalar(s.scale);
    this.object.traverse((n) => { if (n.isSkinnedMesh) this.mesh = n; });
    this.mesh.frustumCulled = false; // (clips move limbs outside the bind-pose bounds; the figure is small)
    this.paints(...(o.paints || s.paints));
    this.mixer = new AnimationMixer(this.object);
    this.actions = new Map(); this.current = null; this.name = null; this.propObjs = new Map();
  }

  /** Repaint (paint A, paint B as #rrggbb). */
  paints(a, b) {
    this.mesh.geometry = painted(L.chars.get(this.id).children.find((n) => n.isSkinnedMesh).geometry, a, b);
  }

  action(name) {
    let a = this.actions.get(name);
    if (!a) {
      const clip = L.clips.get(name);
      if (!clip) throw new Error(`no clip "${name}"`);
      a = this.mixer.clipAction(clip); a.setLoop(LoopRepeat, Infinity);
      this.actions.set(name, a);
    }
    return a;
  }

  /** Cross-fade to a clip (aliases applied); returns its AnimationAction. */
  play(name, fade = 0.25) {
    name = clipFor(this.id, name);
    if (name === this.name) return this.current;
    const a = this.action(name);
    a.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    if (this.current && fade > 0) { a.fadeIn(fade); this.current.fadeOut(fade); } else if (this.current) this.current.stop();
    a.play();
    this.current = a; this.name = name;
    this.showProps(name);
    return a;
  }

  /** Locomotion by speed (m/s, world units): idle/walk/run with the planted-feet timeScale. */
  move(speed, fade = 0.25) {
    const g = gaitClip(this.id, speed);
    const a = this.play(g.name, fade);
    a.timeScale = g.timeScale;
    return g;
  }

  showProps(name) {
    const c = L.m.clips[name], want = new Set([...(c.props || []), ...(c.keepProps ? this.spec.props : [])]);
    for (const p of want) {
      if (this.propObjs.has(p)) continue;
      const t = L.props.get(p), bone = this.object.getObjectByName(L.m.props[p].bone), o = t.clone();
      bone.add(o); this.propObjs.set(p, o);
    }
    for (const [p, o] of this.propObjs) o.visible = want.has(p);
  }

  update(dt) { this.mixer.update(dt); }

  dispose() {
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.object);
    this.mesh.skeleton?.dispose(); // its bone texture (one per figure on the GPU; tools/perf_heap.py saw them pile up per scene)
    this.object.removeFromParent();
  }
}

/** A new animated character (needs loadChars() resolved): {object, mesh, mixer, play, move, paints, update, dispose}. */
export function character(id, o = {}) {
  if (!L) return null;
  if (!L.chars.has(id)) throw new Error(`no character "${id}"`);
  return new Character(id, o);
}

/** Character and vehicle ids, clip names. */
export const charIds = () => (L ? [...L.chars.keys()] : []);
export const vehicleIds = () => (L ? [...L.vehicles.keys()] : []);
export const clipNames = () => (L ? [...L.clips.keys()] : []);

/**
 * A drivable vehicle: {object, spec, wheels: [{node, r, steer}], steer (bikes: raked fork pivot), steering (cars: the
 * steering wheel), seats: {seat, seat2}, update(dt, speed, steerAngle), dispose()}. Speed in m/s along +z; steerAngle
 * in radians, positive = left (+x). Bike lean is the caller's (object.rotation.z).
 */
export function vehicle(id, o = {}) {
  if (!L) return null;
  const spec = L.m.vehicles[id], object = L.vehicles.get(id).clone(true), paint = o.paint || spec.paint;
  object.traverse((n) => { if (n.isMesh && n.userData.tint?.includes(1)) n.geometry = painted(n.geometry, paint, null); });
  const get = (k) => object.getObjectByName(`${id}_${k}`);
  const steer = spec.steer ? get("steer") : null, steering = spec.steering ? get("steering") : null;
  const wheels = spec.wheels.map((w) => {
    const node = get(w.node);
    node.rotation.order = "YXZ";
    return { node, r: w.r, steer: w.steer && node.parent !== steer, spin: 0 };
  });
  const seats = {};
  for (const k in spec.anchors) seats[k] = get(k);
  return {
    object, spec, wheels, steer, steering, seats,
    update(dt, speed = 0, steerAngle = 0) {
      for (const w of wheels) {
        w.spin = (w.spin + (speed * dt) / w.r) % (Math.PI * 2);
        w.node.rotation.x = w.spin;
        if (w.steer) w.node.rotation.y = steerAngle;
      }
      if (steer) steer.rotation.y = steerAngle;
      if (steering) steering.rotation.z = -steerAngle * 3;
    },
    dispose() { object.removeFromParent(); },
  };
}

/** Put a character on a vehicle seat ("seat" = the rider / driver, "seat2" = the passenger) and play its pose. */
export function mount(c, v, seat = "seat") {
  const s = v.seats[seat];
  if (!s) throw new Error(`${v.spec.id || "vehicle"} has no ${seat}`);
  s.add(c.object);
  c.object.position.set(0, 0, 0); c.object.quaternion.identity();
  c.play(v.spec.seats[seat], 0.2);
}

/** Take a character off (it keeps its world position under `parent`) and stand it up. */
export function dismount(c, parent) {
  parent.attach(c.object);
  const yaw = c.object.rotation.y;
  c.object.rotation.set(0, yaw, 0);
  c.play("idle", 0.2);
}

// --- baked poses for far crowds ---------------------------------------------------------------------------------
const baked = new Map();
const _v = new Vector3(), _m = new Matrix4(), _n3 = new Matrix3();

/** The figure (with the clip's props) posed at time t, as a static geometry in the kit layout (position, normal,
 * color, tint), unscaled. Cached per (id, clip, t). */
export function bakePose(id, name, t = 0) {
  name = clipFor(id, name);
  const key = `${id}|${name}|${t.toFixed(3)}`;
  if (baked.has(key)) return baked.get(key);
  const c = new Character(id, { paints: [null, null] });
  c.object.scale.setScalar(1);
  c.play(name, 0); c.mixer.setTime(t);
  c.object.updateMatrixWorld(true);
  const m = c.mesh, g = m.geometry, pos = g.attributes.position, nrm = g.attributes.normal, si = g.attributes.skinIndex;
  const P = new Float32Array(pos.count * 3), N = new Float32Array(pos.count * 3), mats = [];
  m.skeleton.bones.forEach((b, j) => { mats[j] = _n3.clone().getNormalMatrix(_m.multiplyMatrices(b.matrixWorld, m.skeleton.boneInverses[j])); });
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i); m.applyBoneTransform(i, _v); _v.toArray(P, i * 3);
    _v.fromBufferAttribute(nrm, i).applyMatrix3(mats[si.getX(i)]).normalize(); _v.toArray(N, i * 3);
  }
  const body = new BufferGeometry();
  body.setAttribute("position", new BufferAttribute(P, 3)); body.setAttribute("normal", new BufferAttribute(N, 3));
  body.setAttribute("color", g.attributes.color); body.setAttribute("tint", g.attributes.tint); body.setIndex(g.index);
  const parts = [body];
  for (const o of c.propObjs.values()) {
    if (!o.visible) continue;
    const s = o.geometry, pg = new BufferGeometry();
    pg.setAttribute("position", new BufferAttribute(f32(s.attributes.position), 3));
    pg.setAttribute("normal", new BufferAttribute(f32(s.attributes.normal), 3));
    pg.setAttribute("color", s.attributes.color); pg.setAttribute("tint", s.attributes.tint); pg.setIndex(s.index);
    parts.push(pg.applyMatrix4(o.matrixWorld));
  }
  const out = parts.length > 1 ? mergeGeometries(parts) : body;
  out.computeBoundingSphere();
  c.dispose();
  baked.set(key, out);
  return out;
}

// --- crowds: a few animated figures near the eye, baked-pose instancing further out ------------------------------
/**
 * new Crowd(parent, {near: 8, nearR: 30, farR: 150, frames: 8}). Each frame: set each member's x, y, z, yaw (radians,
 * 0 = facing +z), speed (m/s) and optional clip, then crowd.update(dt, eye). The `near` members closest to `eye`
 * within nearR are real skinned characters (a pooled AnimationMixer each); the others within farR are drawn as
 * InstancedMeshes of baked poses (one per character × clip × frame, frames spread over a gait cycle), shrinking in
 * over the last 10 % of farR so nobody pops. Members keep their gait phase across the switch.
 */
export class Crowd {
  constructor(parent, o = {}) {
    this.parent = parent;
    this.o = { near: 8, nearR: 30, farR: 150, frames: 8, ...o };
    this.members = new Set(); this.pool = new Map(); this.batches = new Map();
    this.live = 0;
  }

  add(m) {
    const h = { char: "man", paints: null, x: 0, y: 0, z: 0, yaw: 0, speed: 0, clip: null, phase: Math.random(), c: null, ...m };
    h.paints ||= L.m.characters[h.char].paints;
    this.members.add(h);
    return h;
  }

  remove(h) { this.release(h); this.members.delete(h); }

  release(h) {
    if (!h.c) return;
    h.c.object.removeFromParent();
    (this.pool.get(h.char) || this.pool.set(h.char, []).get(h.char)).push(h.c);
    h.c = null;
  }

  batch(id, name, frame, t) {
    const key = `${id}|${name}|${frame}`;
    let b = this.batches.get(key);
    if (!b) { b = { geo: bakePose(id, name, t).clone(), mesh: null, cap: 0, n: 0 }; this.batches.set(key, b); }
    if (b.n >= b.cap) this.grow(b);
    return b;
  }

  grow(b) {
    const cap = Math.max(16, b.cap * 2), old = b.mesh;
    const A = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3), B = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    if (old) { A.array.set(b.geo.attributes.paintA.array); B.array.set(b.geo.attributes.paintB.array); }
    b.geo.setAttribute("paintA", A); b.geo.setAttribute("paintB", B);
    const mesh = new InstancedMesh(b.geo, kitMaterial(), cap);
    mesh.castShadow = true; mesh.frustumCulled = false;
    if (old) { mesh.instanceMatrix.array.set(old.instanceMatrix.array); old.removeFromParent(); old.dispose(); }
    this.parent.add(mesh);
    b.mesh = mesh; b.cap = cap;
  }

  update(dt, eye) {
    const { near, nearR, farR, frames } = this.o, list = [];
    for (const h of this.members) {
      const s = L.m.characters[h.char];
      let name, ts = 1;
      if (h.clip) name = clipFor(h.char, h.clip);
      else ({ name, timeScale: ts } = gaitClip(h.char, h.speed));
      const c = L.m.clips[name];
      if (name !== h.name) h.name = name;
      h.ts = ts;
      h.phase = (h.phase + (dt * ts) / c.duration) % 1;
      h.d = Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z);
      h.s = s.scale;
      list.push(h);
    }
    // near: the closest ones (a little stickier for those already animated, so the boundary does not flicker)
    const cand = list.filter((h) => h.d < nearR * (h.c ? 1.1 : 1)).sort((a, b) => a.d - (a.c ? 2 : 0) - (b.d - (b.c ? 2 : 0)));
    const nearSet = new Set(cand.slice(0, near));
    for (const h of list) if (h.c && !nearSet.has(h)) this.release(h);
    this.live = 0;
    for (const b of this.batches.values()) b.n = 0;
    for (const h of list) {
      if (nearSet.has(h)) {
        let fresh = false;
        if (!h.c) { h.c = this.pool.get(h.char)?.pop() || new Character(h.char, {}); h.c.paints(...h.paints); h.c.name = null; fresh = true; }
        const c = h.c;
        if (!c.object.parent) this.parent.add(c.object);
        c.object.position.set(h.x, h.y, h.z); c.object.rotation.set(0, h.yaw, 0);
        const a = c.play(h.name, fresh ? 0 : 0.25);
        a.timeScale = h.ts;
        if (fresh) a.time = h.phase * a.getClip().duration;
        c.update(dt);
        this.live++;
      } else if (h.d < farR) {
        const c = L.m.clips[h.name], k = c.speed ? Math.floor(h.phase * frames) % frames : 0;
        const b = this.batch(h.char, h.name, k, c.speed ? (k / frames) * c.duration : 0);
        const f = Math.min(1, (farR - h.d) / (farR * 0.1)) * h.s;
        _m.compose(_v.set(h.x, h.y, h.z), _q.setFromAxisAngle(_up, h.yaw), _s.set(f, f, f));
        b.mesh.setMatrixAt(b.n, _m);
        const pa = hex3(h.paints[0]), pb = hex3(h.paints[1]);
        b.geo.attributes.paintA.setXYZ(b.n, ...pa); b.geo.attributes.paintB.setXYZ(b.n, ...pb);
        b.n++;
      }
    }
    for (const b of this.batches.values()) {
      if (!b.mesh) continue;
      b.mesh.count = b.n; b.mesh.visible = b.n > 0;
      if (b.n) { b.mesh.instanceMatrix.needsUpdate = true; b.geo.attributes.paintA.needsUpdate = true; b.geo.attributes.paintB.needsUpdate = true; }
    }
  }

  dispose() {
    for (const h of this.members) this.release(h);
    for (const cs of this.pool.values()) for (const c of cs) c.dispose();
    for (const b of this.batches.values()) { b.mesh?.removeFromParent(); b.mesh?.dispose(); b.geo.dispose(); }
    this.members.clear(); this.pool.clear(); this.batches.clear();
  }
}
const _q = new Quaternion(), _s = new Vector3(), _up = new Vector3(0, 1, 0);
