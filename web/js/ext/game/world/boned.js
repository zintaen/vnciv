// Animals near the camera with bones and motions of their own (kit.json "rig": the model; it names its motion file, animals/<moves or plan>.glb.gz):
// they walk, graze, sit, lie, sleep, are thrown and get up. Farther off, and until the files are here, the kit's stiff copy is drawn with world/gait.js.
import { AnimationMixer, Frustum, LoopOnce, LoopRepeat, Matrix4, Skeleton, Sphere, Vector3 } from "../../../vendor/three/three.module.js";
import { assetURL } from "../assets.js";
import { refetch } from "../../../app/refetch.js";
import { coatOf, furOf } from "./fur.js";

const at3 = new Vector3(), inv = new Matrix4();
const NEAR = 40, MOST = 8, FUR = 6, FURRED = 3; // m from the camera: with bones (so many of one kind), with fur (so many: each costs about 1 ms on an M4)
const noise = (n) => { const x = Math.sin(n * 127.1) * 43758.5; return x - Math.floor(x); };
// what one does while it stands on its stroll: [from s, motion], a short stop and a long rest (its last: seconds before the end)
const STOPS = [[[0, "idle"]], [[0.4, "sniff"], [-0.8, "idle"]], [[0.4, "sit"], [-0.7, "idle"]], [[0.4, "sit"], [1.4, "scratch"], [3.4, "sit"], [-0.6, "idle"]], [[0.4, "bark"], [2, "idle"]], [[0.4, "pant"], [-0.6, "idle"]]];
const REST = [[0, "idle"], [3, "sit"], [13, "idle"], [14, "down"], [28, "over"], [29.1, "sleep"], ["up", "rise"], [-1.4, "idle"]];
// the same of who grazes (its motions have "graze"); one that chews the cud does it lying
const GRAZES = [[[0, "idle"]], [[0.4, "graze"], [-0.8, "idle"]], [[0.4, "graze"], [-0.8, "idle"]]], CUD = [[0, "graze"], [13, "idle"], [14, "down"], [22, "ruminate"], ["up", "rise"], [-1.4, "idle"]];

/** Things of the kit no animal relieves itself near: altars, shrines, graves, flags, what is food. */
const HELD = /flag|^(ban_tho|shrine|incense|artisan_incense|royal_tomb|martyrs|lang_|lma_|stall_|pho_stall|market_stall|cart_flowers|ganh_|vendor_)/;
/** Is (x, y) within a few metres of what is held in respect or is somebody's food? w: the world (all parts optional): keptAt(x, y): ground of heritage, worship and the state; far.cover(x, y): the map's kind of ground;
 *  kitNear(x, y, r, names): a thing of the kit; heed: [[x, y]…] the altars, flags and market stalls that are not of the kit; sp.occ: statues, and what stands about on a measured street (its goods and tables). */
export function heeded(x, y, w, r = 4) {
  const round = (f) => f(x, y) || [0, 1, 2, 3, 4, 5, 6, 7].some((i) => f(x + r * Math.cos(i * 0.785), y + r * Math.sin(i * 0.785)));
  return !!((w.keptAt && round(w.keptAt)) || (w.far?.cover && round((a, b) => w.far.cover(a, b) === "cemetery")) || w.kitNear?.(x, y, r, HELD) || w.heed?.some(([a, b]) => Math.hypot(a - x, b - y) < r)
    || w.sp?.occ?.near(x, y, r, (k) => k === "statue" || k === "street-loose").length);
}
/** What animal o does about its needs at its n-th stop: "pee" (a dog lifts its leg, only at a post), "pee_squat" (bitches, pups, and dogs without one), "poo", "scrape" (after it), or null. alone: nobody near.
 * As often as counted on dogs' walks of 20 minutes (McGuire et al., Animals 2020: 0.2-0.4 times a minute, bitches 0.10-0.14; every other walk the other; a third scratch after it), a stop every 8 s. */
export function needOf(o, n, post, alone, len) {
  if (!len?.poo || !alone) return null; const q = (n) => noise(n * 3.3 + o.ph * 17), k = q(n), dog = noise(o.ph * 31) < 0.5;
  if (len.scrape && q(n - 1) < 0.0033 && noise(n + o.ph * 5) < 0.33) return "scrape";
  if (k < 0.0033) return "poo"; if (!len.pee) return null;
  return dog && post ? (k < 0.043 ? "pee" : null) : k < (dog ? 0.012 : 0.019) ? "pee_squat" : null;
}
/** The motion of animal o at t: [name, s into it or null (it runs on), pace]. v: m/s it goes; [P, W]: its stroll (logic.js strollOf); X: the motion file's {speed: {walk, trot, run, limp}}, len: {name: s}. */
export function motionOf(o, t, v, [P, W], X, len) {
  const f = o.fall, limps = t < (o.limp || 0);
  if (f) {
    const up = Math.max(0.2, f.down - 0.8), k = (f.t - up) / (f.down + 0.9 - up); // (world/beast.js: on its feet 0.9 s after f.down)
    return k > 0 ? ["rise", k * len.rise, 1] : ["struck", null, 1];
  }
  if (v > 0.05) {
    const S = X.speed, name = limps && v < 1.6 ? "limp" : v < Math.sqrt(S.walk * S.trot) ? "walk" : v < Math.sqrt(S.trot * S.run) ? "trot" : "run";
    return [name, null, v / S[name]]; // (as fast as the ground goes by: no paw slides)
  }
  const u = t + o.ph * P, p = u - Math.floor(u / P) * P, S = P - W; if (S < 2 || p > S || o.st || o.held || limps) return ["idle", null, 1];
  if (o.need && S < 30 && len[o.need]) { const at = S - 0.3 - len[o.need]; return p < at ? [len.sniff ? "sniff" : "idle", null, 1] : p < S - 0.3 ? [o.need, p - at, 1] : ["idle", null, 1]; } // (it noses about first)
  const eats = !!len.graze, K = eats ? GRAZES : STOPS, up = eats ? 1.1 : 0, L = S > 30 ? (eats ? CUD : REST) : K[Math.floor(noise(Math.floor(u / P) + o.ph * 7) * K.length)]; let at = 0, name = "idle";
  if (eats && S < 30) { const own = len.swish ? "swish" : len.rear && o.leaf != null ? "rear" : null; if (own && noise(Math.floor(u / P) * 1.7 + o.ph) < 0.3 && p > 0.6 && p < 0.6 + len[own]) return [own, own === "rear" ? p - 0.6 : null, 1]; } // (flies, or leaves overhead)
  for (const [a, k] of L) { const b = a === "up" ? S - 1.4 - len.rise + up : a < 0 ? S + a : a; if (p >= b) { at = b; name = k; } }
  if (name === "ruminate" && !len.ruminate) name = "lie"; if (name === "down") return p - at < len.rise - 1.1 ? ["rise", len.rise - (p - at), 1] : ["lie", null, 1]; if (name === "over") return ["rise", Math.max(0, 1.1 - (p - at)), 1]; // (down, and over on its side: getting up, backwards; 1.1 s into it the animal lies)
  return [name, name === "rise" ? p - at + up : null, 1]; // (up: one that chewed the cud was not on its side, where "rise" begins)
}
/** A second one of a loaded model: its own bones, the same geometry and materials. */
export function twin(scene) {
  const c = scene.clone(true), a = [], b = []; scene.traverse((o) => a.push(o)); c.traverse((o) => b.push(o));
  a.forEach((o, i) => { if (o.isSkinnedMesh) b[i].bind(new Skeleton(o.skeleton.bones.map((x) => b[a.indexOf(x)]), o.skeleton.boneInverses), o.bindMatrix); });
  c.traverse((o) => { if (o.material?.name === "coat") o.material = o.material.clone(); }); // (its coat's colour is its own)
  return c;
}
/** One animal that plays: play(name, at, pace, dt). A new motion is faded in. */
export class Player {
  constructor(scene, clips, loop) { this.object = scene; this.mixer = new AnimationMixer(scene); this.acts = new Map(clips.map((c) => { const a = this.mixer.clipAction(c); a.setLoop(loop.includes(c.name) ? LoopRepeat : LoopOnce); a.clampWhenFinished = true; return [c.name, a]; })); this.now = null; this.fade = 0;
    this.skin = []; scene.traverse((o) => { if (!o.isSkinnedMesh) return; const P = o.geometry.attributes.position, n = Math.max(1, Math.round(P.count / 120)); let k = 0; for (let i = 0; i < P.count; i++) if (i % n === 0 || (P.getY(i) < 0.03 && k++ % 6 === 0)) this.skin.push([o, i]); }); } // (its paws closely, the rest here and there)
  play(name, at, pace, dt) {
    const a = this.acts.get(name) || this.acts.get("idle"), was = this.now;
    if (a !== was) { a.reset().play(); if (was) a.crossFadeFrom(was, (this.fade = name === "struck" ? 0.1 : /sit|lie|sleep|scratch|graze|ruminate/.test(name + was.getClip().name) ? 0.5 : 0.22)); this.now = a; }
    a.timeScale = pace; if (at != null) { a.time = Math.min(at, a.getClip().duration); a.paused = false; }
    this.mixer.update(dt); if (this.fade <= 0) { this.object.children[0].position.y = 0; return; } this.fade -= dt;
    // half way between two poses something may dip into the ground: it is raised by that much (a sample of its skin)
    const top = this.object.children[0]; top.position.y = 0; this.object.updateMatrixWorld(true); inv.copy(this.object.matrixWorld).invert(); let y = 0;
    for (const [o, i] of this.skin) y = Math.min(y, o.getVertexPosition(i, at3).applyMatrix4(o.matrixWorld).applyMatrix4(inv).y);
    top.position.y = -y;
  }
}

/** The boned animals of world w: draw(o, rig, M, t, v, stroll, dt) → true when it is drawn here; end() after the last of a frame. */
export function bonedAnimals(w, parse) {
  const kinds = new Map(), moves = new Map(), eye = new Vector3(), view = new Frustum(), vp = new Matrix4(), round = new Sphere(); // (round: the beast and the shadow it throws)
  const file = async (f) => { const r = await refetch(assetURL(f)); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return parse(await r.arrayBuffer(), !globalThis.document); };
  const load = async (K, rig) => {
    const m = await file(rig), u = m.scene.children[0].userData, plan = u.moves || u.plan; if (!moves.has(plan)) moves.set(plan, file(`animals/${plan}.glb.gz`));
    const q = await moves.get(plan); if (w.disposed) return;
    m.scene.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; w.keep(o.geometry); for (const x of Object.values(o.material)) if (x?.isTexture) w.keep(x); w.keep(o.material); });
    const coat = m.scene.getObjectByProperty("isSkinnedMesh", true).geometry; coat.computeBoundingSphere(); const ball = new Sphere(coat.boundingSphere.center.clone(), coat.boundingSphere.radius * 1.6); // (wherever its motions take it)
    Object.assign(K, { ball, scene: m.scene, clips: q.animations, X: q.scene.children[0].userData, len: Object.fromEntries(q.animations.map((c) => [c.name, c.duration])) });
  };
  const dye = (p, o) => { const c = coatOf(o.ph); p.object.traverse((x) => { if (x.material?.name === "coat") x.material.color.copy(c); }); };
  return {
    /** The lengths (s) of model rig's motions, once they are here */
    len: (rig) => kinds.get(rig)?.len,
    draw(o, rig, M, t, v, stroll, dt) {
      const e = M.elements, d = eye.setFromMatrixPosition(w.camera.matrixWorld).distanceTo({ x: e[12], y: e[13], z: e[14] }); if (d > NEAR + (o.boned ? 4 : 0)) return false;
      let K = kinds.get(rig); if (!K) { kinds.set(rig, (K = { all: [] })); load(K, rig).catch((x) => console.warn("animal:", x.message)); }
      if (!K.scene) return false;
      let p = K.all.find((x) => x.of === o); if (!p) { p = K.all.find((x) => !x.of); if (p) p.now?.stop(), (p.now = null); else if (K.all.length < MOST) { const c = twin(K.scene); c.matrixAutoUpdate = false; c.traverse((x) => { if (x.isSkinnedMesh) x.boundingSphere = K.ball; }); K.all.push((p = new Player(c, K.clips, K.X.loop))); w.scene.add(c); } else return false; }
      if (p.of !== o) dye(p, o); p.of = o; p.seen = true; o.boned = true; p.object.visible = true;
      const close = d < FUR && (p.furred || K.all.filter((x) => x.of && x.furred).length < FURRED); if (close !== p.furred) { p.furred = close; if (close && !p.fur) { p.fur = []; const coats = []; p.object.traverse((x) => { if (x.isSkinnedMesh) coats.push(x); }); for (const x of coats) { const f = furOf(x); if (f) f.boundingSphere = K.ball, p.fur.push(f); } dye(p, o); } for (const f of p.fur || []) f.visible = close; }
      if (o.fall) o.limp = t + 25; // (it goes home limping; what is hurt mends by itself)
      // out of the picture it is not posed and not drawn, nor its shadow; what it does goes by the clock, so it comes back in the middle of it
      vp.multiplyMatrices(w.camera.projectionMatrix, w.camera.matrixWorldInverse); const s = w.scene.userData.sun?.dir, k = s ? Math.min(30, 2 / Math.max(s.y, 0.02)) / 2 : 0; round.center.set(e[12] - (s?.x ?? 0) * k, e[13], e[14] - (s?.z ?? 0) * k); round.radius = 3 + k; // (2 m high at the most; a low sun draws its shade out)
      if (!view.setFromProjectionMatrix(vp).intersectsSphere(round)) { p.object.visible = false; return true; }
      p.object.matrix.copy(M); p.object.matrixWorldNeedsUpdate = true; p.play(...motionOf(o, t, v, stroll, K.X, K.len), dt);
      return true;
    },
    end() { for (const K of kinds.values()) for (const p of K.all) { if (!p.seen && p.of) { p.of.boned = false; p.of = null; p.object.visible = false; } p.seen = false; } },
  };
}
