// The heroes' moves (test page; the game's travel mode will call this later): change of clothes, crouch, leap, flight,
// landing on three points, standing up; and one unbroken camera shot over them all.
// A move is a list of key poses. Between keys every bone turns with the key's ease; a move that breaks off another starts from
// the pose shown, carrying its speed on for a moment. Feet that stand in both keys are held in place by the leg solver.
//   const m = moves(h, scene); m.place(x, y, z, yaw); m.on((move, stage) => …); m.play("transform" | "crouch" | "leap" | "fly" | "land" | "rise" | "idle");
//   each frame: h.update(dt, wind) — m.bank (rad), m.brake (0..1) steer the flight loop; m.dispose()
import * as THREE from "../js/vendor/three/three.module.js";
import { POSES, OWN, cutAt } from "./hero.js";
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], UP = new V3(0, 1, 0);
const BONES = ["hips", "spine", "head", "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R", "upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R", "hand_R"], N = BONES.length, SIDES = ["L", "R"];
const NECK = { M: -0.008, F: 0.008 }; // (m from the head's joint: where the traveller's own neck ends)
const LAG = BONES.map((b) => (/forearm|hand/.test(b) ? 1.35 : b === "head" ? 0.75 : 1)); // (the look leads, the hands follow)

// key poses: t = turns as in POSES; on: feet that stand; hand: wrists put to a place (m, reference size, from the feet), pole: where the elbow points
const K = {
  // the drum is beaten with an upright pestle, as on the bronze drums: both fists lift it, and drive it into the ground
  gia: { t: [["spine", X, -7], ["head", X, -6], ["thigh_L", X, -3], ["shin_L", X, 5], ["foot_L", X, -2], ["thigh_R", X, -3], ["shin_R", X, 5], ["foot_R", X, -2]], hand: { L: [0.035, 1.44, 0.24], R: [-0.03, 1.27, 0.27] }, fist: [1, 1], on: "LR" },
  nen: { t: [["thigh_L", X, -46], ["shin_L", X, 78], ["foot_L", X, -32], ["thigh_R", X, -46], ["shin_R", X, 78], ["foot_R", X, -32], ["thigh_L", Y, 14], ["thigh_R", Y, -14], ["spine", X, 27], ["head", X, 4]], hand: { L: [0.035, 0.98, 0.38], R: [-0.03, 0.81, 0.38] }, fist: [1, 1], on: "LR" },
  mo: { t: [["spine", X, -9], ["head", X, -9], ["upperarm_L", X, 14], ["upperarm_R", X, 14], ["upperarm_L", Z, 40], ["upperarm_R", Z, -40], ["forearm_L", X, -14], ["forearm_R", X, -14], ["hand_L", Z, 12], ["hand_R", Z, -12]], fist: [0.05, 0.05], spread: [0.8, 0.8], on: "LR" },
  "vanh-non": { t: [["spine", Y, 6], ["head", X, 7], ["head", Y, -6], ["upperarm_L", Z, 12], ["forearm_L", X, -14]], hand: { R: [-0.205, 1.425, 0.205] }, pole: [-1, -0.7, -0.1], fist: [0.9, 0.42], on: "LR" }, // two fingers to the brim of the hat
  nhun: { ...POSES.nhun, on: "LR", low: 1 },
  bat: { t: [["hips", X, 12], ["thigh_L", X, -8], ["shin_L", X, 10], ["foot_L", X, 46], ["thigh_R", X, 4], ["shin_R", X, 6], ["foot_R", X, 46], ["spine", X, -8], ["head", X, -22], ["upperarm_R", X, -150], ["forearm_R", X, -12], ["upperarm_L", X, 24], ["upperarm_L", Z, 10], ["forearm_L", X, -8]], fist: [1, 1], on: "LR", low: 1 },
  bay: { ...POSES.bay, up: 0 },
  ham: { t: [["hips", X, 24], ["spine", X, -14], ["head", X, -10], ["thigh_L", X, -34], ["shin_L", X, 48], ["foot_L", X, 34], ["thigh_R", X, -4], ["shin_R", X, 42], ["foot_R", X, 40], ["upperarm_L", X, -14], ["upperarm_R", X, -14], ["upperarm_L", Z, 62], ["upperarm_R", Z, -62], ["forearm_L", X, -26], ["forearm_R", X, -26]], fist: [0.1, 0.1], spread: [0.8, 0.8] }, // braking: the body comes upright, the arms take the air
  roi: { t: [["hips", X, 16], ["spine", X, 12], ["head", X, 6], ["thigh_L", X, -62], ["shin_L", X, 66], ["foot_L", X, 4], ["thigh_R", X, -6], ["shin_R", X, 74], ["foot_R", X, 20], ["upperarm_R", X, -58], ["upperarm_R", Z, -14], ["forearm_R", X, -34], ["upperarm_L", X, 22], ["upperarm_L", Z, 66]], fist: [0.3, 1] },
  dap: { ...POSES["dap-dat"], on: "LR", low: 1, gather: 1 },
  lun: { ...POSES["dap-dat"], t: [...POSES["dap-dat"].t, ["spine", X, 9], ["head", X, 13], ["upperarm_R", X, -9], ["upperarm_L", Z, 9]], on: "LR", low: 1, gather: 1 }, // the blow runs through the back
  ngang: { ...POSES["dap-dat"], t: [...POSES["dap-dat"].t, ["head", X, -14], ["spine", X, -5], ["upperarm_R", X, 5]], on: "LR", low: 1, gather: 1 }, // the eyes come up first
  len: { t: [["hips", X, 6], ["thigh_L", X, -78], ["shin_L", X, 88], ["foot_L", X, -16], ["thigh_R", X, -20], ["shin_R", X, 74], ["foot_R", X, 24], ["spine", X, 20], ["head", X, -14], ["upperarm_R", X, -16], ["forearm_R", X, -30], ["upperarm_L", X, 12], ["upperarm_L", Z, 20], ["forearm_L", X, -26]], fist: [0.4, 0.7], on: "L", gather: 0.4 },
};
const EASE = { io: smooth, in: (x) => x * x, out: (x) => 1 - (1 - x) ** 2, lin: (x) => x };
// heroes.json `moves`: keys [time, pose of K, ease in, stage told]; then: what follows by itself (none: the last pose is held); light: when the line climbs; rise, fall: when it leaves or reaches the ground
const GROUND = new Set(["transform", "crouch", "leap", "rise", "idle"]);

/** Bends a chain a → b → c so that c comes to the place T (world); pole: the way b points (default: as it does now). */
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _q = new Q4(), _r = new Q4();
function turnTo(bone, from, to) { _q.setFromUnitVectors(_d.copy(from).normalize(), _e.copy(to).normalize()); bone.parent.getWorldQuaternion(_r); bone.quaternion.premultiply(_r.clone().invert().multiply(_q).multiply(_r)); bone.updateMatrixWorld(true); }
export function reach(a, b, c, T, pole, front) {
  const A = a.getWorldPosition(new V3()), B0 = b.getWorldPosition(new V3()), C = c.getWorldPosition(new V3()), l1 = A.distanceTo(B0), l2 = B0.distanceTo(C), D = new V3().subVectors(T, A), d = clamp(D.length(), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995); D.normalize();
  const n = pole ? pole.clone() : new V3().subVectors(B0, A); n.addScaledVector(D, -n.dot(D)); if (front) { const f = front.addScaledVector(D, -front.dot(D)).normalize(), c = n.dot(f); if (c < 0.06) n.addScaledVector(f, 0.06 - c); } if (n.lengthSq() < 1e-8) return; n.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), B1 = A.clone().addScaledVector(D, x).addScaledVector(n, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
  turnTo(a, B0.sub(A), _a.subVectors(B1, A)); b.getWorldPosition(_b); c.getWorldPosition(_c); turnTo(b, _c.sub(_b), _a.copy(A).addScaledVector(D, d).sub(_b));
}

const blank = () => ({ q: Array.from({ length: N }, () => new Q4()), hip: new V3(), o: new V3(), fist: [0.2, 0.2], spread: [0, 0], on: "", foot: { L: { p: new V3(), q: new Q4() }, R: { p: new V3(), q: new Q4() } }, gather: 0, lee: 0.45 });

/** The drum's face as light on the ground (its map drawn once): star of 14 rays, circles, teeth, a ring of flying lạc birds. */
let face = null;
function drumFace() {
  if (face) return face;
  const n = 1024, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d"), P = (r, a) => [n / 2 + Math.sin(a) * r * n / 2, n / 2 - Math.cos(a) * r * n / 2], ring = (r, w = 3) => { g.lineWidth = w; g.beginPath(); g.arc(n / 2, n / 2, r * n / 2, 0, 7); g.stroke(); }, poly = (pts) => { g.beginPath(); pts.forEach((p) => g.lineTo(...p)); g.closePath(); g.fill(); };
  g.fillStyle = "#000"; g.fillRect(0, 0, n, n); g.strokeStyle = g.fillStyle = "#fff"; const A = Math.PI * 2;
  poly(Array.from({ length: 28 }, (_, i) => P(i % 2 ? 0.07 : 0.235, (i / 28) * A)));
  for (let i = 0; i < 14; i++) for (const r of [0.15, 0.18, 0.21]) { g.lineWidth = 2; g.beginPath(); g.moveTo(...P(r + 0.03, ((i + 0.36) / 14) * A)); g.lineTo(...P(r - 0.01, ((i + 0.5) / 14) * A)); g.lineTo(...P(r + 0.03, ((i + 0.64) / 14) * A)); g.stroke(); }
  for (const r of [0.26, 0.275, 0.335, 0.35, 0.41, 0.63, 0.69, 0.705, 0.765, 0.84, 0.955, 0.975]) ring(r);
  for (let i = 0; i < 40; i++) { const [x, y] = P(0.305, (i / 40) * A); g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
  for (let i = 0; i < 64; i++) { const [x, y] = P(0.735, (i / 64) * A); g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
  for (const [r0, r1, k] of [[0.355, 0.4, 56], [0.64, 0.68, 84], [0.775, 0.83, 96], [0.85, 0.945, 72]]) for (let i = 0; i < k; i++) poly([P(r0, (i / k) * A), P(r1, ((i + 0.5) / k) * A), P(r0, ((i + 1) / k) * A)]);
  for (let i = 0; i < 14; i++) { g.save(); g.translate(...P(0.52, (i / 14) * A)); g.rotate((i / 14) * A); g.scale(1.12, 1.12); // a bird in flight: long bill, crest, spread wing, long tail
    g.beginPath(); g.moveTo(-54, 3); g.lineTo(-26, -4); g.quadraticCurveTo(-20, -12, -10, -12); g.lineTo(-14, -5); g.quadraticCurveTo(-2, 0, 8, -3); g.lineTo(-6, -38); g.lineTo(20, -34); g.lineTo(26, -3); g.lineTo(58, 2); g.lineTo(58, 12); g.lineTo(24, 8); g.lineTo(14, 34); g.lineTo(-2, 34); g.lineTo(4, 9); g.quadraticCurveTo(-14, 10, -26, 3); g.closePath(); g.fill(); g.restore(); }
  face = new THREE.CanvasTexture(c); face.anisotropy = 8; return face;
}

export function moves(h, S) {
  const { moves: MOVES, light: LIGHT } = h.data;
  const B = h.B, root = h.root, sc = h.scale, bones = BONES.map((b) => B[b]), others = h.skel.bones.filter((b) => !BONES.includes(b.name) && !/^(index|middle|ring|pinky|thumb)_/.test(b.name)), hears = new Set(), base = new V3(), rootQ = new Q4();
  const m = h.moves = { name: null, t: 0, base, yaw: 0, bank: 0, brake: 0, lift: 0, fly: h.data.flight_height /* m up at the top of a leap */ }, keys = {}, cur = blank(), past = blank(), from = blank(), omega = Array.from({ length: N }, () => new V3()), vel = { hip: new V3(), o: new V3(), lift: 0 };
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.022, 1.5, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(...LIGHT.pestle), transparent: true })); rod.visible = false; S.add(rod); // the pestle, made of light
  const at0 = new V3(); let ride = 0, queue = null, rate = 1, fired = 0, far_ = 1, lift0 = 0, ran = 0, dtLast = 1 / 60, dressed = true;
  const put = (s, on = true) => { bones.forEach((b, i) => b.quaternion.copy(s.q[i])); B.hips.position.copy(s.hip); if (on) root.position.copy(s.o).applyQuaternion(rootQ).add(base); root.position.y += m.lift; root.quaternion.copy(rootQ); root.updateMatrixWorld(true); };
  const feet = (s) => { for (const f of SIDES) { const b = B["foot_" + f], inv = rootQ.clone().invert(); b.getWorldPosition(s.foot[f].p).sub(base).applyQuaternion(inv); s.foot[f].p.y -= m.lift; b.getWorldQuaternion(s.foot[f].q).premultiply(inv); } };
  const tell = (stage) => { for (const f of hears) f(m.name, stage); };

  // the shared clips (idle, walk, run) as a table of poses: the mixer is not needed again
  const tables = {}, mixed = (name) => { if (tables[name]) return tables[name];
    const c = h.char, a = c.play(name, 0), T = a.getClip().duration, n = Math.max(2, Math.round(T * 20)), L = []; base.set(0, 0, 0); rootQ.identity(); const lift = m.lift; m.lift = 0; root.position.set(0, 0, 0); root.quaternion.identity();
    for (let i = 0; i < n; i++) { c.mixer.setTime((i / n) * T); root.updateMatrixWorld(true); const s = blank(); bones.forEach((b, j) => s.q[j].copy(b.quaternion)); s.hip.copy(B.hips.position); s.on = name === "idle" ? "LR" : ""; feet(s); L.push(s); }
    c.mixer.stopAllAction(); m.lift = lift; return (tables[name] = { T, L }); };
  const idle = mixed("idle"), stand = idle.L[0], ankle = stand.foot.L.p.clone();
  const compile = (name) => { // a key pose; standing ones are set so that the left foot is where it stands at rest
    const k = K[name], s = blank(); POSES._ = k; root.position.set(0, 0, 0); root.quaternion.identity(); h.setPose("_"); delete POSES._; root.position.y = k.low ? root.position.y : 0; root.updateMatrixWorld(true);
    for (const f of SIDES) if (k.hand?.[f]) reach(B["upperarm_" + f], B["forearm_" + f], B["hand_" + f], new V3(...k.hand[f]).multiplyScalar(sc).add(root.position), k.pole ? new V3(...k.pole) : new V3(f === "L" ? 1 : -1, -0.55, -0.2));
    bones.forEach((b, i) => s.q[i].copy(b.quaternion)); s.hip.copy(B.hips.position); Object.assign(s, { fist: k.fist || [0.2, 0.2], spread: k.spread || [0, 0], on: k.on || "", gather: k.gather || 0 }); s.o.y = root.position.y;
    if (s.on) { const p = B.foot_L.getWorldPosition(new V3()); s.o.x = ankle.x - p.x; s.o.z = ankle.z - p.z; if (!k.low) s.o.y = ankle.y - p.y; }
    base.set(0, 0, 0); rootQ.identity(); const l = m.lift; m.lift = 0; put(s); feet(s); m.lift = l; return s; };
  keys.idle0 = stand; for (const n of Object.keys(K)) keys[n] = compile(n);
  for (const b of others) b.quaternion.identity(); h.pose = "moves"; root.position.set(0, 0, 0);

  // before the change: the game's own traveller on the same bones, with the hero's own head and whole hair; in the light's line the two swap
  const old = []; h.char.object.traverse((o) => { if (o.isMesh && o !== h.wig && !h.meshes.includes(o)) old.push(o); }); for (const o of old) { o.userData.whole = o.material; const w = (q) => cutAt(headless(q, o.skeleton), h.cut, -1); o.material = Array.isArray(o.material) ? o.material.map(w) : w(o.material); }
  function headless(q, sk) { // without its own hair, and nothing above the neck (y in the head's frame)
    const c = q.clone(), f = q.onBeforeCompile, key = q.customProgramCacheKey() + "-headless", e = sk.boneInverses[sk.bones.indexOf(B.head)].elements, back = h.id === "F" ? 0.012 : 0.002; // (m behind its place: her braid hangs over the shirt)
    c.onBeforeCompile = function (s, r) { f.call(q, s, r); const has = s.vertexShader.includes("attribute float mat;");
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nvarying float vOff;${has ? "" : " attribute float mat;"}`).replace("#include <project_vertex>", `#include <project_vertex>\n mvPosition.xyz *= 1.0 + ${back} / length(mvPosition.xyz); gl_Position = projectionMatrix * mvPosition; vOff = mat > 2.5 && mat < 3.5 ? 1.0 : ${e[1].toFixed(5)} * position.x + ${e[5].toFixed(5)} * position.y + ${e[9].toFixed(5)} * position.z + ${(e[13] - NECK[h.id]).toFixed(5)};`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vOff;").replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n if (vOff > 0.0) discard;"); };
    c.customProgramCacheKey = () => key; return c; }
  const show = () => { const y = h.cut.y.value - base.y, on = y > 0, off = y < 2.2; for (const q of h.meshes) if (!h.sheet.includes(q)) q.visible = on || OWN.has(q.userData.mat); for (const c of h.cloths) c.mesh.visible = on; for (const o of old) o.visible = off; if (h.wig) h.wig.visible = off; };
  m.dress = (on) => { dressed = on; h.cut.y.value = on ? 99 : -9; show(); };

  // the light on the ground, and the dust of a landing
  const U = { tex: { value: drumFace() }, r: { value: 0 }, a: { value: 0 } }, disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: "varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D tex; uniform float r, a; varying vec2 vP; void main() { float d = length(vP); if (d > 1.0) discard; float s = texture2D(tex, vP * 0.5 + 0.5).r, front = exp(-pow((d - r) * 16.0, 2.0)), in_ = smoothstep(r, r - 0.05, d);
      float k = (in_ * (s * 0.95 + 0.10) + front * 0.8) * a * smoothstep(1.0, 0.97, d); gl_FragColor = vec4(mix(vec3(2.0, 0.75, 0.10), vec3(3.4, 1.9, 0.55), front + s * 0.35), clamp(k, 0.0, 1.0)); #include <colorspace_fragment>
    }`.replace(" #include <colorspace_fragment>", "") })); disc.scale.setScalar(5.2); disc.visible = false; disc.renderOrder = 2; S.add(disc);
  const glow = new THREE.PointLight(LIGHT.ground, 0, LIGHT.ground_reach, 2); S.add(glow); let pulse = null; // {t, T, r}
  const G = 46, dp = new Float32Array(G * 3), dv = Array.from({ length: G }, (_, i) => { const a = i * 2.39996, s = 1.4 + ((i * 7919) % 100) / 60; return [Math.sin(a) * s, 0.25 + ((i * 104729) % 100) / 130, Math.cos(a) * s]; }), DU = { a: { value: 0 }, px: { value: 1 } };
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(dp, 3)), new THREE.ShaderMaterial({ uniforms: DU, transparent: true, depthWrite: false, vertexShader: "uniform float a; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = (0.75 - 0.45 * a) * projectionMatrix[1][1] * 420.0 / -p.z; }", fragmentShader: "uniform float a; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(0.46, 0.40, 0.33, a * a * 0.20 * smoothstep(1.0, 0.0, d)); }" })); dust.visible = false; dust.frustumCulled = false; dust.renderOrder = 3; S.add(dust); let dustT = 9;
  const flash = (r, T) => { pulse = { t: 0, T, r }; disc.position.set(base.x, base.y + 0.012, base.z); disc.rotation.y = m.yaw; };
  function effects(dt) {
    { const t = m.name === "transform" ? m.t : 9; rod.visible = t < 0.7; if (rod.visible) { const l = B.hand_L.getWorldPosition(new V3()), r = B.hand_R.getWorldPosition(_a), d = l.clone().sub(r).normalize(), f = _b.set(0, 0, 0.05 * sc).applyQuaternion(rootQ), a = smooth(t / 0.16) * (1 - smooth((t - 0.5) / 0.2)); rod.position.copy(l).add(r).multiplyScalar(0.5).add(f).addScaledVector(d, -0.22 * sc); rod.quaternion.setFromUnitVectors(UP, d); rod.scale.set(a * sc, sc * (0.3 + 0.7 * a), a * sc); rod.material.opacity = a; } }
    if (pulse) { const p = pulse, u = (p.t += dt) / p.T; disc.visible = u < 1; U.r.value = (1 - (1 - clamp(u / 0.55)) ** 3) * p.r; U.a.value = clamp(u / 0.04) * (1 - smooth((u - 0.45) / 0.55)); glow.position.set(base.x, base.y + 0.10, base.z); glow.intensity = LIGHT.ground_power * U.a.value * p.r; if (u >= 1) { pulse = null; glow.intensity = 0; } }
    if (dustT < 1.3) { dustT += dt; const e = 0.55 * (1 - Math.exp(-dustT / 0.55)); for (let i = 0; i < G; i++) { const v = dv[i]; dp[i * 3] = v[0] * (0.12 + e); dp[i * 3 + 1] = 0.06 + v[1] * e; dp[i * 3 + 2] = v[2] * (0.12 + e); } dust.geometry.attributes.position.needsUpdate = true; DU.a.value = clamp(1 - dustT / 1.3); dust.visible = dustT < 1.3; }
  }

  m.on = (f) => { hears.add(f); return () => hears.delete(f); };
  m.place = (x, y, z, yaw = m.yaw) => { base.set(x, y, z); m.yaw = yaw; };
  /** Begin a move from whatever is shown now. In the air a ground move lands first; standing, "fly" leaps first. */
  m.play = (name) => {
    if (!MOVES[name] && !h.char.action) throw new Error(`no move "${name}"`); if (!MOVES[name]) mixed(name);
    queue = null; if (name === "leap" && m.lift > 0.05) name = "fly"; if (GROUND.has(name) && m.lift > 0.05 && name !== "idle") { queue = name; name = "land"; } else if (name === "idle" && m.lift > 0.05) { queue = "rise"; name = "land"; } else if (name === "fly" && m.lift < 0.05) name = "leap";
    if (name === "transform") { m.dress(false); }
    else if (!dressed) m.dress(true);
    start(name); };
  function start(name) {
    for (let i = 0; i < N; i++) { from.q[i].copy(cur.q[i]); _q.copy(past.q[i]).invert().premultiply(cur.q[i]); if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w); omega[i].set(_q.x, _q.y, _q.z).multiplyScalar(2 / dtLast).clampLength(0, 12); }
    vel.hip.subVectors(cur.hip, past.hip).divideScalar(dtLast).clampLength(0, 3); vel.o.subVectors(cur.o, past.o).divideScalar(dtLast).clampLength(0, 3);
    from.hip.copy(cur.hip); from.o.copy(cur.o); from.fist = [...cur.fist]; from.spread = [...cur.spread]; from.gather = cur.gather; from.on = cur.on; for (const f of SIDES) { from.foot[f].p.copy(cur.foot[f].p); from.foot[f].q.copy(cur.foot[f].q); }
    { const b = MOVES[name] && !MOVES[name].loop && keys[MOVES[name].keys[0][1]]; far_ = 1; if (b) for (const f of SIDES) if (from.on.includes(f) && b.on.includes(f)) far_ = Math.max(far_, 1 + 2.2 * (Math.hypot(from.foot[f].p.x - b.foot[f].p.x, from.foot[f].p.z - b.foot[f].p.z) - 0.2)); } // (a long step takes its time)
    const low = m.name === "crouch" && m.t > 0.2; m.name = name; m.t = 0; fired = 0; ran = 0; lift0 = m.lift; vel.lift = 0; rate = name === "land" ? 1 / clamp(Math.sqrt(m.lift / 3.2), 0.5, 1) : 1; if (name === "leap" && low) m.t = 0.24; tell("start");
  }
  const A = blank(), Bk = blank(), KEY = new V3();
  const copy = (d, s) => { for (let i = 0; i < N; i++) d.q[i].copy(s.q[i]); d.hip.copy(s.hip); d.o.copy(s.o); d.fist = [...s.fist]; d.spread = [...s.spread]; d.on = s.on; d.gather = s.gather; for (const f of SIDES) { d.foot[f].p.copy(s.foot[f].p); d.foot[f].q.copy(s.foot[f].q); } return d; };
  const mix = (d, a, b, w, lag = true) => { for (let i = 0; i < N; i++) d.q[i].slerpQuaternions(a.q[i], b.q[i], lag ? w ** LAG[i] : w); d.hip.lerpVectors(a.hip, b.hip, w); d.o.lerpVectors(a.o, b.o, w); for (const j of [0, 1]) { d.fist[j] = a.fist[j] + (b.fist[j] - a.fist[j]) * w; d.spread[j] = a.spread[j] + (b.spread[j] - a.spread[j]) * w; } d.gather = a.gather + (b.gather - a.gather) * w; };
  function looped(name, t) { // idle and the shared clips play their table; the flight breathes, banks and brakes
    if (name !== "fly") { const { T, L } = tables[name], x = ((t / T) % 1) * L.length, i = Math.floor(x); mix(Bk, L[i % L.length], L[(i + 1) % L.length], x - i, false); Bk.on = L[0].on; for (const f of SIDES) { Bk.foot[f].p.copy(L[0].foot[f].p); Bk.foot[f].q.copy(L[0].foot[f].q); } return Bk; }
    mix(Bk, keys.bay, keys.ham, smooth(m.brake)); Bk.on = ""; const s = (k, a, w) => Bk.q[BONES.indexOf(k)].multiply(_q.setFromAxisAngle(KEY.set(...a), w)), g = Math.sin(t * 2.1) * 0.02, e = Math.sin(t * 3.4 + 1) * 0.018; s("spine", X, g); s("thigh_L", X, e); s("thigh_R", X, -e); s("upperarm_L", Z, 0.04 + g * 1.5);
    Bk.q[0].premultiply(_q.setFromAxisAngle(KEY.set(0, 0, 1), m.bank)); s("head", Z, -m.bank * 0.35); s("upperarm_L", Z, Math.max(0, -m.bank) * 0.35); return Bk;
  }
  function pose(dt) {
    const M = MOVES[m.name] || MOVES.idle, L = M.keys, end = L[L.length - 1][0]; m.t += dt * rate / (m.t < L[0][0] ? far_ : 1); ran += dt; const t = m.t;
    while (fired < L.length && t >= L[fired][0]) { const st = L[fired++][3]; if (st) { if (st === "impact") { dustT = 0; flash(0.55, 0.9); } if (st === "strike") flash(1, 1.5); tell(st); if (m.t !== t) return pose(0); } }
    if (t >= end && M.then) { const over = (t - end) / rate; tell("done"); if (m.t !== t) return pose(0); start(M.then); return pose(over); }
    if (queue && m.name === "land" && t >= 1.05) { const q = queue; queue = null; start(q); return pose(0); }
    let i = 0; while (i < L.length - 1 && t >= L[i][0]) i++;
    const loop = M.loop && t >= end; let w = 1, b;
    if (loop) copy(cur, looped(m.name, t - end)); else {
      const t0 = i ? L[i - 1][0] : m.name === "leap" && from.t ? 0 : 0; w = EASE[L[i][2]](clamp((t - t0) / (L[i][0] - t0))); b = M.loop ? looped(m.name, 0) : keys[L[i][1]]; let a = i ? keys[L[i - 1][1]] : A;
      if (!i) { copy(A, from); const tau = 0.09, k = tau * (1 - Math.exp(-ran / tau)); for (let j = 0; j < N; j++) { const an = omega[j].length() * k; if (an > 1e-5) A.q[j].premultiply(_q.setFromAxisAngle(_a.copy(omega[j]).normalize(), an)); } A.hip.addScaledVector(vel.hip, k); A.o.addScaledVector(vel.o, k); }
      mix(cur, a, b, w); cur.on = "";
      for (const f of SIDES) if (a.on.includes(f) && b.on.includes(f)) { cur.on += f; const p = cur.foot[f].p, d = Math.hypot(a.foot[f].p.x - b.foot[f].p.x, a.foot[f].p.z - b.foot[f].p.z); p.lerpVectors(a.foot[f].p, b.foot[f].p, w); if (d > 0.02) p.y += Math.sin(Math.PI * w) * Math.min(0.1, d * 0.5); cur.foot[f].q.slerpQuaternions(a.foot[f].q, b.foot[f].q, w); } // (a foot that must move takes a step)
    }
    if (M.rise) { const u = clamp((t - M.rise[0]) / (end - M.rise[0] + 0.25)); m.lift = lift0 + Math.max(0, m.fly - lift0) * (1 - (1 - u) ** 2.4); }
    else if (M.fall) m.lift = lift0 * (1 - clamp(t / M.fall) ** 2);
    else if (m.name === "fly") { const u = clamp(ran / 0.35); m.lift = lift0 + Math.max(0, m.fly - lift0) * (1 - (1 - u) ** 2); }
    else m.lift = 0;
    if (M.light) { const u = (t - M.light[0]) / (M.light[1] - M.light[0]); h.cut.y.value = u <= 0 ? -9 : u >= 1 ? 99 : base.y - 0.1 + 2.15 * u ** 1.15; if (u >= 1) dressed = true; show(); }
  }
  /** The feet that stand are put back exactly, and no foot sinks into the ground. */
  function plant() {
    const inv = _r.copy(rootQ).invert().clone(); for (const f of SIDES) { const foot = B["foot_" + f], on = cur.on.includes(f), T = foot.getWorldPosition(new V3()), min = base.y + stand.foot[f].p.y;
      if (on) T.copy(cur.foot[f].p).applyQuaternion(rootQ).add(base); else if (T.y < min) T.y = min; else continue;
      const q = foot.getWorldQuaternion(new Q4()); reach(B["thigh_" + f], B["shin_" + f], foot, T, null, _b.set(0, 0, 1).applyQuaternion(rootQ).clone()); // (a knee always knows where front is)
      const pq = foot.parent.getWorldQuaternion(new Q4()).invert(); foot.quaternion.copy(on ? pq.multiply(rootQ).multiply(cur.foot[f].q) : pq.multiply(q)); foot.updateMatrixWorld(true); }
    bones.forEach((b, i) => cur.q[i].copy(b.quaternion)); feet(cur); void inv;
  }
  const upd = h.update; h.update = (dt, wind) => {
    if (m.name && dt > 0) { for (let i = 0; i < N; i++) past.q[i].copy(cur.q[i]); past.hip.copy(cur.hip); past.o.copy(cur.o); rootQ.setFromAxisAngle(UP, m.yaw); pose(dt); put(cur); plant(); SIDES.forEach((s, i) => h.hand(s, cur.fist[i], cur.spread[i])); dtLast = dt; effects(dt);
      h.eyes(dt, h.lookAt);
      h.lee = 0.45; h.front = null; h.rear = _c.set(0, m.lift > 0.3 ? -7 : 0, m.lift > 0.3 ? 0 : 2.5).clone().applyQuaternion(rootQ); drape(); }
    // in the flight there is always air to ride on, even hanging on the spot
    const flying = m.name === "fly" || (m.name === "leap" && m.lift > 1), sp = dt > 0 ? _a.subVectors(base, at0).divideScalar(dt).length() : 0; at0.copy(base); ride += ((flying ? Math.max(0, 9 * (1 - 0.7 * m.brake) - sp) : m.name === "land" ? 4.5 * smooth(1.3 - m.t) : 0) - ride) * Math.min(1, dt * 5);
    upd(dt, _b.set(0, 0, -ride).applyQuaternion(rootQ).add(wind).clone());
  };
  /** Down on one knee the dress's front panel is laid in pleats along the inner side of the front leg (a line the cloth is drawn to). */
  function drape() { for (const c of h.cloths) if (c.first) { c.gather = cur.gather; if (!cur.gather) continue; const g = (c.goal ||= new Float32Array(c.n * 3)), { nu, nv, rest } = c, H = B.thigh_L.getWorldPosition(new V3()), kn = B.shin_L.getWorldPosition(new V3()), an = B.foot_L.getWorldPosition(new V3()), s = new V3(-1, 0, 0).applyQuaternion(rootQ), fw = new V3(0, 0, 1).applyQuaternion(rootQ), top = new V3().addVectors(H, B.thigh_R.getWorldPosition(_a)).multiplyScalar(0.5).addScaledVector(fw, 0.12 * sc).addScaledVector(UP, 0.05 * sc);
    const curve = new THREE.CatmullRomCurve3([top, new V3().lerpVectors(H, kn, 0.62).addScaledVector(s, 0.12 * sc).addScaledVector(UP, 0.045 * sc), kn.clone().addScaledVector(s, 0.125 * sc).addScaledVector(fw, -0.01).addScaledVector(UP, -0.03), new V3().lerpVectors(kn, an, 0.55).addScaledVector(s, 0.115 * sc).addScaledVector(fw, 0.0), an.clone().addScaledVector(s, 0.12 * sc).addScaledVector(UP, 0.01)]), len = curve.getLength(), Lh = rest[(c.n - 1) * 2 + 1] * 0.96;
    for (let j = 0; j < nv; j++) { const v = rest[j * nu * 2 + 1] * 0.96, P = curve.getPointAt(clamp(v / Math.max(len, Lh))), wd = 0.085 * sc * (0.75 + 0.5 * j / nv); for (let i = 0; i < nu; i++) { const u = (i / (nu - 1)) * 2 - 1, k = (j * nu + i) * 3; _a.copy(P).addScaledVector(fw, u * wd * c.sideOf).addScaledVector(s, 0.022 * sc * Math.cos(u * Math.PI * 2.5)).sub(root.position).toArray(g, k); } } } }
  for (const c of h.cloths) c.sideOf = Math.sign(c.bind[c.nu - 1][0].x) || 1;
  m.reset = () => { copy(cur, idle.L[0]); copy(past, cur); m.lift = 0; pulse = null; disc.visible = dust.visible = false; glow.intensity = 0; dustT = 9; rootQ.setFromAxisAngle(UP, m.yaw); start("idle"); m.t = 1; put(cur); h.capsules(); for (const c of h.cloths) c.reset(); };
  /** How fast the ground passes under a shared clip (m/s): what the foot that carries the weight does. */
  m.speed = (name) => { const { T, L } = mixed(name), dt = T / L.length, v = []; for (const f of SIDES) L.forEach((s, i) => { const a = s.foot[f].p, b = L[(i + 1) % L.length].foot[f].p; if (Math.min(a.y, b.y) < ankle.y + 0.025) v.push((a.z - b.z) / dt); }); return v.sort((a, b) => a - b)[Math.floor(v.length * 0.6)] || 0; };
  m.feet = () => SIDES.map((f) => ({ on: cur.on.includes(f), p: B["foot_" + f].getWorldPosition(new V3()) }));
  const kill = h.dispose; h.dispose = m.dispose = () => { hears.clear(); rod.removeFromParent(); rod.geometry.dispose(); rod.material.dispose(); disc.removeFromParent(); disc.geometry.dispose(); disc.material.dispose(); dust.removeFromParent(); dust.geometry.dispose(); dust.material.dispose(); glow.removeFromParent(); for (const o of old) { [o.material].flat().forEach((q) => q.dispose()); o.material = o.userData.whole; } kill(); };
  for (const q of h.meshes) { const j = q.morphTargetDictionary?.smile; if (j != null) q.morphTargetInfluences[j] = h.fig.smile; }
  m.reset(); h.play = m.play; h.on = m.on; return m;
}

/** One unbroken shot over the whole journey: change of clothes, crouch, leap, flight from A to B, landing, standing up. The camera
 * circles the hero, stays above the ground and in front of whatever stands between (walls: meshes). {update(dt), skip(), done, T} */
export function shot(h, cam, A, Bp, walls = [], over = () => {}) {
  const m = h.moves, sc = h.scale, len = A.distanceTo(Bp), dir = new V3().subVectors(Bp, A), side = new V3(dir.z, 0, -dir.x).normalize(), C = new V3().lerpVectors(A, Bp, 0.5).addScaledVector(side, len * 0.10), curve = new THREE.QuadraticBezierCurve3(A, C, Bp), ray = new THREE.Raycaster(), look = new V3(), P = new V3(), O = new V3();
  // [s, round from the front (rad), up (rad), away (m), looks at (m above the hips), lens (°)]
  const Q = h.data.shot, cue = Q.camera; // (it ends behind the hero, where the game's own camera stands: the cape at rest, the star whole)
  const at = (t, j) => { let i = 1; while (i < cue.length - 1 && t > cue[i][0]) i++; const p = (k) => cue[clamp(k, 0, cue.length - 1)], a = p(i - 1), b = p(i), u = clamp((t - a[0]) / (b[0] - a[0])), T = b[0] - a[0], tan = (k) => (k <= 0 || k >= cue.length - 1 ? 0 : (p(k + 1)[j] - p(k - 1)[j]) / (p(k + 1)[0] - p(k - 1)[0]) * T); return (2 * u ** 3 - 3 * u * u + 1) * a[j] + (u ** 3 - 2 * u * u + u) * tan(i - 1) + (3 * u * u - 2 * u ** 3) * b[j] + (u ** 3 - u * u) * tan(i); };
  const s = { t: 0, T: Q.length, done: false }, go = Q.leaves, hit = Q.arrives; let step = 0, r1 = 9, yaw0 = Math.atan2(curve.getTangent(0).x, curve.getTangent(0).z);
  m.place(A.x, A.y, A.z, yaw0); m.bank = m.brake = 0; m.play("transform");
  const cues = Q.moves;
  function path(t) { const u = smooth(clamp((t - go) / (hit - go))), p = curve.getPoint(u), q = curve.getTangent(u), mid = smooth((t - go) / 0.7) * (1 - smooth((t - 3.9) / 0.6)); m.place(p.x, p.y, p.z, Math.atan2(q.x, q.z)); m.bank = -Q.banks * mid; m.brake = smooth((t - 3.75) / 0.5); m.fly = h.data.flight_height + Math.min(4, len * 0.08) * Math.sin(Math.PI * clamp((t - go) / (hit - go))); }
  s.update = (dt) => { if (s.done) return; s.t += dt; while (step < cues.length && s.t >= cues[step][0]) m.play(cues[step++][1]); path(s.t); if (s.t >= s.T) { s.done = true; over(false); } };
  s.camera = (dt) => { // after h.update
    h.lookAt = Q.looks_at_camera.some(([a, b]) => s.t > a && s.t < b) ? cam.position : null;
    h.B.hips.getWorldPosition(O); if (s.t <= dt || !look.lengthSq()) look.copy(O); look.x += (O.x - look.x) * Math.min(1, dt * 26); look.z += (O.z - look.z) * Math.min(1, dt * 26); look.y += (O.y - look.y) * Math.min(1, dt * 14);
    const az = m.yaw + at(s.t, 1), el = at(s.t, 2), T = P.copy(look).setY(look.y + at(s.t, 4) * sc); let r = at(s.t, 3); const d = new V3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    ray.set(T, d); ray.far = r + 0.5; const w = walls.length ? ray.intersectObjects(walls, false)[0] : null; if (w) r = Math.max(1.3, w.distance - 0.5); r1 = r < r1 ? r : r1 + (r - r1) * Math.min(1, dt * 3); cam.position.copy(T).addScaledVector(d, r1); const y0 = m.base.y + 0.28; if (cam.position.y < y0) cam.position.y = y0; cam.fov = at(s.t, 5); cam.updateProjectionMatrix(); cam.lookAt(T); };
  /** Straight to the end: standing at B. */
  s.skip = () => { if (s.done) return; s.t = s.T; const q = curve.getTangent(1); m.place(Bp.x, Bp.y, Bp.z, Math.atan2(q.x, q.z)); m.bank = m.brake = 0; m.dress(true); m.reset(); look.set(0, 0, 0); r1 = 9; s.camera(1); s.done = true; over(true); };
  return s;
}
