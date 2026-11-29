// G5a / humans: rigged, near-realistic people (MakeHuman CC0 bodies, smooth skinning, LOD0 + LOD1) and drivable vehicles
// for the role-play mode, made in tools/blender/chars.py + humans.py and shipped as
// web/assets/game/chars/{people,vehicles}.glb.gz (gzip of KHR_mesh_quantization GLBs, no wasm decoder, so no CSP
// change) with the manifest chars/chars.json. Nothing loads until loadChars().
//
//   await loadChars();                                   // both files (never throws; null when unavailable)
//   const c = character("farmer", { paints: ["#4a4038", "#2a2622"], skin: "#b98460", hair: "short", hat: "hat_nonla" });
//   setCharQuality("clean");                             // "real" (PBR-ish) or "clean" (Lambert) for weak devices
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
  Matrix4, MeshLambertMaterial, MeshStandardMaterial, Quaternion, SkinnedMesh, Vector3,
} from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "../../vendor/three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "../../vendor/three/addons/utils/BufferGeometryUtils.js";
import { gunzip } from "../../app/worldbin.js";

let env = null; // {fetch, base}
const E = () => (env ??= { fetch: (...a) => fetch(...a), base: document.baseURI });
const url = (p) => new URL(`assets/game/chars/${p}`, E().base).href;
let man = null, lib = null, L = null; // L: the loaded library (sync access once loadChars() resolved)
const hex3 = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

/** Tests (or a non-browser host) set fetch/base; resets the caches. */
export function configure(o) { env = { fetch: (...a) => fetch(...a), base: globalThis.document?.baseURI, ...o }; man = null; lib = null; L = null; }

/** chars.json (promise); null when it cannot be read. */
export function manifest() {
  return (man ??= E().fetch(url("chars.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null));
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

/** COLOR_0 → "color" (3 floats) + "tint" (0 keep, 1 paint A, 2 paint B, 3 skin tone), as the kit's merge() layout.
 * Props and vehicles: a = tint / 2 (as the kit). People (people = true): a = (tint + 4 × mat) / 16, mat 0 hard,
 * 1 skin, 2 cloth, 3 hair → also a "mat" attribute (the real-quality shading). */
function prep(g, people = false) {
  const c = g.attributes.color, tint = new Float32Array(c.count), mat = new Float32Array(c.count);
  for (let i = 0; i < c.count; i++) {
    const v = Math.round(c.getComponent(i, 3) * (people ? 16 : 2));
    tint[i] = v & 3; mat[i] = v >> 2;
  }
  g.setAttribute("color", new BufferAttribute(f32(c, 3), 3));
  g.setAttribute("tint", new BufferAttribute(tint, 1));
  if (people) g.setAttribute("mat", new BufferAttribute(mat, 1));
  return g;
}

/** A shallow geometry copy whose colours carry paints A/B and the skin tone (sRGB hex) on the tinted parts. */
function painted(g, a, b, skin) {
  const out = new BufferGeometry();
  for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
  out.setIndex(g.index); out.boundingBox = g.boundingBox; out.boundingSphere = g.boundingSphere;
  if (!a && !b && !skin) return out;
  const base = g.attributes.color.array, t = g.attributes.tint.array, col = new Float32Array(base.length);
  const P = [null, a && hex3(a), b && hex3(b), skin && hex3(skin)];
  for (let i = 0; i < t.length; i++) {
    const p = P[t[i]];
    for (let k = 0; k < 3; k++) col[i * 3 + k] = p ? base[i * 3 + k] * p[k] : base[i * 3 + k];
  }
  out.setAttribute("color", new BufferAttribute(col, 3));
  return out;
}

/** The character material for a quality: "real" (standard, a little sheen) or "clean" (Lambert, cheapest). */
function charMat(q) {
  if (q === "clean") return new MeshLambertMaterial({ vertexColors: true });
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = realPatch;
  m.customProgramCacheKey = () => "people-real";
  return m;
}
// "real" shading, procedural (no texture files): per-material roughness; cloth gets a fine woven normal ripple, hair
// strand streaks and a sheen along the strands, skin a soft warm rim; patterns follow the bind-pose position, so they
// stick to the body as it moves.
const VSH = "attribute float mat;\nvarying float vMat;\nvarying vec3 vRest;\n";
function realPatch(s) {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + VSH)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = mat; vRest = position;");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vMat;\nvarying vec3 vRest;\n")
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = vMat < 0.5 ? 0.45 : vMat < 1.5 ? 0.6 : vMat < 2.5 ? 0.9 : 0.5;
      if (vMat > 2.5) { float st = sin(dot(vRest, vec3(820.0, 90.0, 610.0))) * 0.5 + 0.5; diffuseColor.rgb *= 0.82 + 0.3 * st; }`)
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      if (vMat > 1.5 && vMat < 2.5) { vec3 p = vRest * 1300.0; normal = normalize(normal + 0.045 * vec3(sin(p.x + p.y), sin(p.y - p.z), sin(p.z + p.x) * 0.5)); }`)
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      if (vMat > 0.5 && vMat < 1.5) { float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.16, 0.06, 0.04) * rim; }`);
}
/** The hair layers of "real": the hair parts again, pushed out along the normal and cut into strands (alpha test). */
function shellMat(k) {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, alphaTest: 0.5, transparent: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.uK = { value: k };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + VSH)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = mat; vRest = position; transformed += objectNormal * (mat > 2.5 ? 0.0035 * " + k.toFixed(1) + " : 0.0);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vMat;\nvarying vec3 vRest;\n")
      .replace("#include <alphatest_fragment>", `if (vMat < 2.5) discard;
        float st = sin(dot(vRest, vec3(1900.0, 160.0, 1500.0))) * sin(dot(vRest, vec3(-700.0, 380.0, 1100.0)));
        if (st < ${(0.15 * k - 0.2).toFixed(2)}) discard;
        diffuseColor.rgb *= ${(1 + 0.12 * k).toFixed(2)};`);
  };
  m.customProgramCacheKey = () => "people-hair-" + k;
  return m;
}
let shellMats = null;
/** The device's default quality: "clean" on small / weak devices (the look stream's benchmark may call setCharQuality). */
function autoQuality() {
  const n = globalThis.navigator;
  return n && ((n.deviceMemory && n.deviceMemory <= 4) || (n.hardwareConcurrency && n.hardwareConcurrency <= 4) || /Mobi|Android/i.test(n.userAgent || "")) ? "clean" : "real";
}
const live = new Set(); // characters alive (their material follows setCharQuality)

/** Load both files once; resolves to the library or null (logged once). */
export function loadChars() {
  return (lib ??= (async () => {
    const m = await manifest();
    if (!m) throw new Error("no chars.json");
    const [p, v] = await Promise.all([glb(m.files.people.file), glb(m.files.vehicles.file)]);
    const quality = autoQuality();
    const mat = charMat(quality), plain = new MeshLambertMaterial({ vertexColors: true });
    const glass = new MeshLambertMaterial({ color: 0x9fb4c4, transparent: true, opacity: 0.38, depthWrite: false });
    const lb = { m, mat, plain, glass, quality, chars: new Map(), lod1: new Map(), lod2: new Map(), hair: new Map(), props: new Map(), clips: new Map(), vehicles: new Map() };
    for (const c of p.animations) lb.clips.set(c.name, c);
    const root = p.scene.getObjectByName("root");
    const kids = [...p.scene.children];
    for (const o of kids) {
      const u = o.userData;
      if (u.kind === "prop") { prep(o.geometry); o.material = plain; o.castShadow = true; lb.props.set(u.id, o); }
      if (u.kind === "hair") { prep(o.geometry, true); lb.hair.set(u.id, o.geometry); }
    }
    for (const o of kids) {
      const k = o.userData.kind;
      if (k !== "char" && k !== "lod1" && k !== "lod2") continue;
      prep(o.geometry, true); o.material = mat; o.castShadow = true;
      const tmp = new Group();
      tmp.add(root, o);
      const t = cloneSkinned(tmp);
      t.userData.id = o.userData.id;
      (k === "char" ? lb.chars : k === "lod1" ? lb.lod1 : lb.lod2).set(o.userData.id, t);
    }
    for (const o of v.scene.children) {
      if (o.userData.kind !== "vehicle") continue;
      o.traverse((n) => {
        if (!n.isMesh) return;
        prep(n.geometry);
        n.material = /_glass$/.test(n.name) ? glass : plain;
        n.castShadow = !/_glass$/.test(n.name);
      });
      lb.vehicles.set(o.userData.id, o);
    }
    return (L = lb);
  })().catch((e) => { console.warn("game chars:", e.message); return null; }));
}

/** "real" or "clean" (weak devices): swaps the people's material, live characters included. */
export function setCharQuality(q) {
  if (!L || (q !== "real" && q !== "clean") || q === L.quality) return;
  const old = L.mat;
  L.mat = charMat(q); L.quality = q;
  for (const c of live) { for (const m of c.meshes) m.material = L.mat; c.layers(); }
  old.dispose();
}
export const charQuality = () => L?.quality || null;

/** Clip name for a character after its aliases (the elder stoops: idle → idle_old …). */
export function clipFor(id, name) {
  const s = L?.m.characters[id];
  return s?.alias?.[name] || name;
}

/** idle / walk / run for a speed in m/s (the character's scale applied) and the timeScale that keeps feet planted. */
export function gaitClip(id, speed) {
  const s = L.m.characters[id], v = Math.abs(speed) / s.scale;
  const base = v < 0.15 ? "idle" : v < 2.3 ? "walk" : "run", name = clipFor(id, base), c = L.m.clips[name];
  return { name, timeScale: c.speed ? Math.min(3, Math.max(0.4, v / c.speed)) : 1 };
}

const BUILD = [0.93, 1, 1.07]; // logic.js LOOK.build: slim, medium, broad (width only: the stride stays true)

class Character {
  /** o: {paints: [A, B], skin: "#hex", hair: style (player bodies), hat: prop id | null, build: 0..2, lod: 0 | 1} */
  constructor(id, o = {}) {
    const s = L.m.characters[id];
    this.id = id; this.spec = s; this.lod = o.lod || 0;
    this.object = cloneSkinned(this.tpl().get(id));
    this.object.scale.setScalar(s.scale);
    if (o.build != null) this.object.scale.x *= BUILD[o.build] || 1;
    this.object.traverse((n) => { if (n.isSkinnedMesh) this.mesh = n; });
    this.mesh.frustumCulled = false; // (clips move limbs outside the bind-pose bounds; the figure is small)
    this.mesh.material = L.mat;
    this.meshes = [this.mesh];
    this.hairMesh = null;
    if (!this.lod && s.swap_hair) this.setHair(o.hair || s.hair);
    this.hat = o.hat === undefined ? s.hat : o.hat;
    this.skin = o.skin || s.skin;
    this.paints(...(o.paints || s.paints));
    this.mixer = new AnimationMixer(this.object);
    this.actions = new Map(); this.current = null; this.name = null; this.propObjs = new Map();
    if (this.hat) this.showProps(null);
    live.add(this);
  }

  tpl() { return [L.chars, L.lod1, L.lod2][this.lod]; }

  /** Repaint (paint A, paint B as #rrggbb; the skin tone stays unless given). */
  paints(a, b, skin = this.skin) {
    this.pa = [a, b]; this.skin = skin;
    this.mesh.geometry = painted(this.tpl().get(this.id).children.find((n) => n.isSkinnedMesh).geometry, a, b, skin);
    this.layers();
  }

  /** "real" quality, near figures: two strand layers over every hair part (hair cards' look, alpha-tested); none in clean. */
  layers() {
    for (const m of this.shells || []) m.removeFromParent();
    this.shells = [];
    if (this.lod || L.quality !== "real" || !this.mesh.geometry.attributes.mat || (this.hat && this.hat !== "hat_nonla")) return; // (no strands under a helmet)
    shellMats ??= [shellMat(1), shellMat(2)];
    for (const src of [this.mesh, this.hairMesh]) {
      if (!src) continue;
      for (const sm of shellMats) {
        const h = new SkinnedMesh(src.geometry, sm);
        h.bind(this.mesh.skeleton, this.mesh.bindMatrix);
        h.frustumCulled = false;
        this.mesh.parent.add(h); this.shells.push(h);
      }
    }
  }

  /** A hair style from the manifest's `hairs` (the player's bodies only), or null for none. */
  setHair(style) {
    if (this.hairMesh) { this.hairMesh.removeFromParent(); this.meshes = [this.mesh]; this.hairMesh = null; }
    const g = style && L.hair.get(`hair_${style}_${this.spec.body}`);
    if (!g) return;
    const h = new SkinnedMesh(g, L.mat);
    h.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    h.frustumCulled = false; h.castShadow = true;
    this.mesh.parent.add(h);
    this.hairMesh = h; this.meshes = [this.mesh, h];
    if (this.shells) this.layers();
  }

  /** A hat prop id (manifest `hats` or the character's own) or null. */
  setHat(id) { this.hat = id || null; this.showProps(this.name); this.layers(); }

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
    // seated clips are made for the vehicles' and the stool's real seats: drawn at the reference size (scale 1)
    const k = L.m.clips[name].seat ? 1 : this.spec.scale, bx = this.object.scale.x / this.object.scale.y;
    this.object.scale.set(k * bx, k, k);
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
    const c = name ? L.m.clips[name] : {}, want = new Set([...(c.props || []), ...(c.keepProps ? this.spec.props : [])]);
    if (this.hat) want.add(this.hat);
    for (const p of want) {
      if (this.propObjs.has(p)) continue;
      const t = L.props.get(p);
      if (!t) continue;
      const bone = this.object.getObjectByName(L.m.props[p].bone), o = t.clone();
      if (L.m.props[p].bone === "head") { // hats are made for the reference head: fit this body's
        const [dy, hs] = this.spec.hat_fit, top = L.m.rig.head_top - L.m.bones_rest.head[1];
        o.scale.multiplyScalar(hs); o.position.multiplyScalar(hs); o.position.y += top + dy - top * hs;
      }
      bone.add(o); this.propObjs.set(p, o);
    }
    for (const [p, o] of this.propObjs) o.visible = want.has(p);
  }

  update(dt) { this.mixer.update(dt); }

  dispose() {
    live.delete(this);
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.object);
    this.object.removeFromParent();
  }
}

/**
 * A new animated character (needs loadChars() resolved): {object, mesh, mixer, play, move, paints, setHair, setHat,
 * update, dispose}. o: {paints, skin, hair, hat, build} (see Character).
 */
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

/** The LOD1 (or LOD2: a few hundred triangles) figure (default hair and hat, the clip's props) posed at time t, as a
 * static geometry (position, normal, color, tint: 1/2/3 = paint A/B/skin), unscaled. Cached per (id, clip, t, lod). */
export function bakePose(id, name, t = 0, lod = 1) {
  name = clipFor(id, name);
  const key = `${id}|${name}|${t.toFixed(3)}|${lod}`;
  if (baked.has(key)) return baked.get(key);
  const c = new Character(id, { lod });
  c.paints(null, null, null);
  c.object.scale.setScalar(1);
  c.play(name, 0); c.mixer.setTime(t);
  c.object.updateMatrixWorld(true);
  const m = c.mesh, g = m.geometry, pos = g.attributes.position, nrm = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const P = new Float32Array(pos.count * 3), N = new Float32Array(pos.count * 3), mats = [];
  m.skeleton.bones.forEach((b, j) => { mats[j] = new Matrix4().multiplyMatrices(b.matrixWorld, m.skeleton.boneInverses[j]); });
  const _a = new Vector3(), M3 = new Matrix3();
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i); m.applyBoneTransform(i, _v); _v.toArray(P, i * 3);
    _a.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w) _a.addScaledVector(_v.fromBufferAttribute(nrm, i).applyMatrix3(M3.getNormalMatrix(mats[si.getComponent(i, k)])), w);
    }
    _a.normalize().toArray(N, i * 3);
  }
  const body = new BufferGeometry();
  body.setAttribute("position", new BufferAttribute(P, 3)); body.setAttribute("normal", new BufferAttribute(N, 3));
  body.setAttribute("color", g.attributes.color); body.setAttribute("tint", g.attributes.tint); body.setIndex(g.index);
  const parts = [body];
  for (const o of c.propObjs.values()) {
    if (!o.visible || (lod > 1 && o.geometry.index.count > 900)) continue; // (LOD2: no fine props)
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

/** Instanced far-crowd material: tinted parts × the instance's paintA / paintB / skin (paintC). */
let crowdMat = null;
function crowdMaterial() {
  if (crowdMat) return crowdMat;
  crowdMat = new MeshLambertMaterial({ vertexColors: true });
  crowdMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tint;\n#ifdef USE_INSTANCING\nattribute vec3 paintA;\nattribute vec3 paintB;\nattribute vec3 paintC;\n#endif")
      .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? paintA : tint < 2.5 ? paintB : paintC;\n#endif");
  };
  crowdMat.customProgramCacheKey = () => "people-crowd";
  crowdMat.userData.gm = { people: true }; // (the WebGPU path rebuilds it with the paints: gpu.js)
  return crowdMat;
}

// --- crowds: a few animated figures near the eye, baked-pose instancing further out ------------------------------
/**
 * new Crowd(parent, {near: 8, nearR: 30, farR: 150, frames: 8, lod2R: 60, shadows: true}). Each frame: set each
 * member's x, y, z, yaw (radians,
 * 0 = facing +z), speed (m/s) and optional clip, then crowd.update(dt, eye). The `near` members closest to `eye`
 * within nearR are real skinned characters (LOD0, a pooled AnimationMixer each, GPU skinning); the others within
 * farR are drawn as InstancedMeshes of baked LOD1 poses (one per character × clip × frame, frames spread over a gait
 * cycle; beyond lod2R the LOD2 meshes, 4 frames), shrinking in over the last 10 % of farR so nobody pops. Members keep
 * their gait phase across the switch. shadows: false keeps the instanced (far) figures out of the shadow map (phones).
 * A member may carry paints [A, B] and skin "#hex" (else the character's defaults).
 */
export class Crowd {
  constructor(parent, o = {}) {
    this.parent = parent;
    this.o = { near: 8, nearR: 30, farR: 150, frames: 8, lod2R: 60, shadows: true, ...o };
    this.members = new Set(); this.pool = new Map(); this.batches = new Map();
    this.live = 0;
  }

  add(m) {
    const h = { char: "man", paints: null, skin: null, x: 0, y: 0, z: 0, yaw: 0, speed: 0, clip: null, phase: Math.random(), c: null, ...m };
    h.paints ||= L.m.characters[h.char].paints;
    h.skin ||= L.m.characters[h.char].skin;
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

  batch(id, name, frame, t, lod = 1) {
    const key = `${id}|${name}|${frame}|${lod}`;
    let b = this.batches.get(key);
    if (!b) { b = { geo: bakePose(id, name, t, lod).clone(), mesh: null, cap: 0, n: 0 }; this.batches.set(key, b); }
    if (b.n >= b.cap) this.grow(b);
    return b;
  }

  grow(b) {
    const cap = Math.max(16, b.cap * 2), old = b.mesh;
    for (const k of ["paintA", "paintB", "paintC"]) {
      const A = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      if (old) A.array.set(b.geo.attributes[k].array);
      b.geo.setAttribute(k, A);
    }
    const mesh = new InstancedMesh(b.geo, crowdMaterial(), cap);
    mesh.castShadow = this.o.shadows; mesh.frustumCulled = false;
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
      h.s = c.seat ? 1 : s.scale;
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
        if (!h.c) { h.c = this.pool.get(h.char)?.pop() || new Character(h.char, {}); h.c.paints(...h.paints, h.skin); h.c.name = null; fresh = true; }
        const c = h.c;
        if (!c.object.parent) this.parent.add(c.object);
        c.object.position.set(h.x, h.y, h.z); c.object.rotation.set(0, h.yaw, 0);
        const a = c.play(h.name, fresh ? 0 : 0.25);
        a.timeScale = h.ts;
        if (fresh) a.time = h.phase * a.getClip().duration;
        c.update(dt);
        this.live++;
      } else if (h.d < farR) {
        const lod = h.d > this.o.lod2R ? 2 : 1, fr = lod === 2 ? Math.min(4, frames) : frames;
        const c = L.m.clips[h.name], k = c.speed ? Math.floor(h.phase * fr) % fr : 0;
        const b = this.batch(h.char, h.name, k, c.speed ? (k / fr) * c.duration : 0, lod);
        const f = Math.min(1, (farR - h.d) / (farR * 0.1)) * h.s;
        _m.compose(_v.set(h.x, h.y, h.z), _q.setFromAxisAngle(_up, h.yaw), _s.set(f, f, f));
        b.mesh.setMatrixAt(b.n, _m);
        b.geo.attributes.paintA.setXYZ(b.n, ...hex3(h.paints[0])); b.geo.attributes.paintB.setXYZ(b.n, ...hex3(h.paints[1]));
        b.geo.attributes.paintC.setXYZ(b.n, ...hex3(h.skin));
        b.n++;
      }
    }
    for (const b of this.batches.values()) {
      if (!b.mesh) continue;
      b.mesh.count = b.n; b.mesh.visible = b.n > 0;
      if (b.n) { b.mesh.instanceMatrix.needsUpdate = true; for (const k of ["paintA", "paintB", "paintC"]) b.geo.attributes[k].needsUpdate = true; }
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
