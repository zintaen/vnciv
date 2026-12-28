// Role-play diorama (split from world.js by concern): the chibi player figure drawn in code and its live preview.
import {
  AgXToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TubeGeometry, UniformsLib, UniformsUtils, Vector3, WebGLRenderer, Euler, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, PMREMGenerator, Vector2,
} from "../../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { buildings, polygons, ribbons, scatter, hex3, MAT, roadIndex, oldFabric, inside, heightGrid, zebras } from "../geom.js";
import { postChain } from "../post.js";
import { createRain } from "../rain.js";
import { getAsset, kitMaterial, kitPatch } from "../assets.js"; // the GLB kit (G1.5 assets stream); every use keeps a procedural fallback
import { rng, pathOf, planVehicles, roadEnds, vehicleAt, planCrowd, walkerAt, heightAt, decodeLook, LOOK, along, blocker } from "../logic.js";
import { VEH, PAL, SHIRTS, mixFor, pick } from "../../street/mix.js";
import { M, merge } from "./materials.js";
import { box } from "./meshes.js";

// --- people: chibi figures drawn in code (original) ----------------------------------------------------------------
const HAIR = "#1d1a18";
const shade = (h, k) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v * k))).toString(16).padStart(2, "0")).join("")}`; };
/**
 * A person from a look code; ghost = translucent (another player). About 1.55 m tall with a big round head (chibi);
 * faces +z of its group. group.userData.anim(dt, move 0..1, run) swings the legs and arms, bobs and breathes.
 */
function avatar(look, ghost = false) {
  const L = decodeLook(look), g = new Group();
  const col = LOOK.colour[L.colour], skin = LOOK.skin[L.skin], w = [0.86, 1, 1.16][L.build], o = L.outfit;
  const mat = new MeshLambertMaterial({ vertexColors: true, ...(ghost ? { transparent: true, opacity: 0.55, depthWrite: false } : {}) });
  const mesh = (parts, x = 0, y = 0, z = 0) => { const m = new Mesh(merge(parts), mat); m.position.set(x, y, z); m.castShadow = !ghost; g.add(m); return m; };
  const trousers = ["#f7f3ea", "#2b2a33", "#3b4f74", "#3a3d46", "#3b4f74"][o];
  const shoes = o === 0 ? "#d8c7a0" : "#2a2622";
  const hip = 0.56;
  // legs: pivots at the hips, geometry hanging down
  const leg = (sx) => mesh([
    [new CapsuleGeometry(o <= 1 ? 0.11 * w : 0.095 * w, 0.32, 3, 8), trousers, M(0, -0.25, 0)],
    [new SphereGeometry(0.1, 8, 6), shoes, M(0, -0.5, 0.04, 0, 0, 0, 1, 0.6, 1.5)],
  ], sx * 0.1 * w, hip, 0);
  const legL = leg(1), legR = leg(-1);
  // body
  const body = [];
  if (o === 4) body.push([new CapsuleGeometry(0.24 * w, 0.26, 4, 10), col, M(0, 0.82, 0, 0, 0, 0, 1, 1, 0.82)], [box(0.02, 0.36, 0.02), "#2a2622", M(0, 0.82, 0.2)], [new SphereGeometry(0.16, 8, 6), shade(col, 0.8), M(0, 1.02, -0.15, 0, 0, 0, 1.2, 0.6, 0.8)]);
  else body.push([new CapsuleGeometry(0.2 * w, 0.26, 4, 10), col, M(0, 0.82, 0, 0, 0, 0, 1, 1, 0.82)]);
  if (o === 0) body.push([new CylinderGeometry(0.075, 0.08, 0.07, 10), col, M(0, 1.04, 0)], [box(0.04, 0.12, 0.02), shade(col, 0.75), M(0.07, 0.92, 0.16, 0, 0, -0.5)]); // mandarin collar, the side opening
  if (o === 1) for (let k = 0; k < 4; k++) body.push([new SphereGeometry(0.015, 5, 4), "#efe6d2", M(0, 0.95 - k * 0.07, 0.17)]);
  if (o === 1) body.push([new CylinderGeometry(0.2 * w, 0.25 * w, 0.14, 10), col, M(0, 0.62, 0)]);
  if (o === 3) body.push([box(0.2, 0.05, 0.12), "#f7f3ea", M(0, 1.02, 0.08)], [box(0.025, 0.3, 0.02), shade(col, 1.15), M(0, 0.85, 0.165)], [new CylinderGeometry(0.205 * w, 0.205 * w, 0.05, 10), "#3a2a20", M(0, 0.63, 0)]);
  if (o === 2) body.push([new CylinderGeometry(0.07, 0.08, 0.04, 10), shade(col, 0.85), M(0, 1.03, 0)]);
  body.push([new CylinderGeometry(0.06, 0.07, 0.08, 8), skin, M(0, 1.06, 0)]);
  const torso = mesh(body);
  // áo dài flaps: front and back panels from the waist to the ankles (sway with the stride)
  let flapF = null, flapB = null;
  if (o === 0) {
    flapF = mesh([[box(0.3 * w, 0.62, 0.012), col, M(0, -0.31, 0)]], 0, 0.7, 0.125);
    flapB = mesh([[box(0.32 * w, 0.62, 0.012), col, M(0, -0.31, 0)]], 0, 0.7, -0.125);
  }
  // arms: pivots at the shoulders
  const sleeve = o === 2 ? skin : col;
  const arm = (sx) => mesh([
    [new CapsuleGeometry(0.065, 0.12, 3, 6), col, M(0, -0.06, 0)],
    [new CapsuleGeometry(0.058, 0.16, 3, 6), sleeve, M(0, -0.2, 0)],
    [new SphereGeometry(0.065, 8, 6), skin, M(0, -0.33, 0)],
  ], sx * 0.26 * w, 0.98, 0);
  const armL = arm(1), armR = arm(-1);
  // head: the face on +z (eyes with a highlight, brows, blush, a small mouth), hair, hat
  const hd = [[new SphereGeometry(0.3, 18, 14), skin, M(0, 0, 0, 0, 0, 0, 1, 0.94, 0.96)],
    [new SphereGeometry(0.06, 8, 6), skin, M(0.29, -0.02, 0)], [new SphereGeometry(0.06, 8, 6), skin, M(-0.29, -0.02, 0)]];
  for (const sx of [1, -1]) {
    hd.push([new SphereGeometry(0.05, 10, 8), "#241c18", M(sx * 0.105, -0.01, 0.272, 0, 0, 0, 0.85, 1.15, 0.5)]);
    hd.push([new SphereGeometry(0.017, 6, 5), "#ffffff", M(sx * 0.105 + 0.015, 0.02, 0.298)]);
    hd.push([box(0.08, 0.016, 0.02), HAIR, M(sx * 0.11, 0.085, 0.28, 0, 0, sx * -0.12)]);
    hd.push([new SphereGeometry(0.04, 8, 6), "#f29a8e", M(sx * 0.17, -0.08, 0.235, 0, 0, 0, 1, 0.6, 0.4)]);
  }
  hd.push([new SphereGeometry(0.03, 8, 6), "#9c3b2e", M(0, -0.13, 0.272, 0, 0, 0, 1.3, 0.55, 0.5)]);
  const hairC = L.hair === 4 ? shade(skin, 0.55) : HAIR;
  const cap = (r = 0.315) => [new SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairC, M(0, 0.02, -0.015, -0.25)];
  if (L.hair !== 4) hd.push(cap(), [box(0.42, 0.08, 0.1), hairC, M(0, 0.18, 0.22, -0.5)]);
  else hd.push(cap(0.303));
  if (L.hair === 1) hd.push([box(0.5, 0.5, 0.12), hairC, M(0, -0.18, -0.2)], [box(0.08, 0.36, 0.1), hairC, M(0.27, -0.12, 0.05)], [box(0.08, 0.36, 0.1), hairC, M(-0.27, -0.12, 0.05)]);
  if (L.hair === 2) hd.push([new SphereGeometry(0.12, 10, 8), hairC, M(0, 0.2, -0.27)]);
  if (L.hair === 3) for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283; hd.push([new SphereGeometry(0.09, 7, 5), hairC, M(Math.cos(a) * 0.24, 0.17 + (k % 2) * 0.05, Math.sin(a) * 0.24 - 0.04)]); }
  const hatC = L.hat === 2 ? "#c0392b" : col;
  if (L.hat === 1) hd.push([new ConeGeometry(0.56, 0.34, 20, 1), "#e9d8a6", M(0, 0.33, 0)], [new ConeGeometry(0.5, 0.3, 20, 1, true), "#d6c38c", M(0, 0.31, 0)], [box(0.012, 0.32, 0.012), "#8a6a3a", M(0.2, -0.13, 0.12)], [box(0.012, 0.32, 0.012), "#8a6a3a", M(-0.2, -0.13, 0.12)]);
  else if (L.hat === 2) hd.push([new SphereGeometry(0.345, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hatC, M(0, 0.03, -0.02, -0.15)], [new CylinderGeometry(0.2, 0.2, 0.025, 12, 1, false, -0.9, 1.8), "#2a2622", M(0, 0.06, 0.08)], [box(0.012, 0.3, 0.012), "#2a2622", M(0.25, -0.15, 0.06)], [box(0.012, 0.3, 0.012), "#2a2622", M(-0.25, -0.15, 0.06)]);
  else if (L.hat === 3) hd.push([new SphereGeometry(0.325, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hatC, M(0, 0.05, -0.02, -0.2)], [new CylinderGeometry(0.2, 0.2, 0.025, 14, 1, false, -1.1, 2.2), hatC, M(0, 0.14, 0.15, 0.12)]);
  const head = mesh(hd, 0, 1.36, 0);
  let phase = 0, idle = 0;
  g.userData.anim = (dt, move = 0, run = false) => {
    phase += dt * (run ? 11 : 7.5) * (move > 0 ? 1 : 0);
    idle += dt;
    const s = Math.sin(phase), amp = move * (run ? 0.85 : 0.55);
    legL.rotation.x = s * amp; legR.rotation.x = -s * amp;
    armL.rotation.x = -s * amp * 0.9 + (run ? -0.35 : 0) * move; armR.rotation.x = s * amp * 0.9 + (run ? -0.35 : 0) * move;
    armL.rotation.z = 0.12 + (1 - move) * 0.04 * Math.sin(idle * 1.7); armR.rotation.z = -armL.rotation.z;
    const bob = Math.abs(Math.cos(phase)) * 0.045 * move, breathe = (1 - move) * Math.sin(idle * 2.1) * 0.012;
    torso.position.y = bob; torso.scale.y = 1 + breathe; torso.rotation.x = run ? 0.16 * move : 0.04 * move;
    head.position.y = 1.36 + bob + breathe * 0.9; head.rotation.y = (1 - move) * Math.sin(idle * 0.45) * 0.22; head.rotation.x = torso.rotation.x * 0.5;
    armL.position.y = armR.position.y = 0.98 + bob;
    if (flapF) { flapF.rotation.x = -Math.abs(s) * amp * 0.5; flapB.rotation.x = Math.abs(s) * amp * 0.4 + 0.1 * move; flapF.position.y = flapB.position.y = 0.7 + bob; }
  };
  g.userData.anim(0, 0);
  g.userData.dispose = () => { g.traverse((m) => m.geometry?.dispose?.()); mat.dispose(); };
  return g;
}

/**
 * A live preview of a look for the character dialog: its own small renderer on `canvas` (a turntable on a round
 * tile, walking a few seconds, then standing). {set(look), render(t), dispose()}. Drawn by the mode's frame loop.
 * `make(look)` gives the figure (the rigged character once chars.js is loaded), else the procedural avatar().
 */
function preview(canvas, make = avatar) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = AgXToneMapping; renderer.toneMappingExposure = 1.1;
  const scene = new Scene(), cam = new PerspectiveCamera(30, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.1, 50);
  cam.position.set(0, 1.15, 4.1); cam.lookAt(0, 0.88, 0);
  const sun = new DirectionalLight("#fff1d6", 2.4); sun.position.set(2, 4, 3);
  scene.add(new HemisphereLight("#dfeaff", "#b49a78", 1.5), sun);
  const tile = new Mesh(merge([[new CylinderGeometry(1.1, 1.18, 0.16, 32), "#86b45e", M(0, -0.08, 0)], [new CylinderGeometry(1.18, 1.22, 0.1, 32), "#cfc6b4", M(0, -0.2, 0)]]), new MeshLambertMaterial({ vertexColors: true }));
  scene.add(tile);
  // Character dialog preview renders on its own WebGL context while the world's KTX2 textures may clear CPU mipmaps;
  // swap rigged char materials here to a plain vertex-colored fallback (keep hair cards' tiny tHair texture).
  const prevMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  const stripTex = () => { av?.traverse((o) => { if (o.isMesh && o.material?.userData?.gm?.char && o.material !== prevMat) o.material = prevMat; }); };
  let av = null;
  return {
    set(look) { const next = make(look) || avatar(look); if (av && next.userData.char?.wait) return next.userData.dispose(); /* (its pieces are being read: set() comes again) */ if (av) { scene.remove(av); av.userData.dispose(); } av = next; stripTex(); scene.add(av); },
    render(t, dt = 1 / 30) {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w && h && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio()))) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      if (!av) return;
      stripTex();
      const walking = t % 8 < 4.5;
      av.rotation.y = t * 0.55;
      av.userData.anim(dt, walking ? 1 : 0, false);
      renderer.render(scene, cam);
    },
    dispose() { if (av) av.userData.dispose(); tile.geometry.dispose(); tile.material.dispose(); prevMat.dispose(); renderer.dispose(); },
  };
}

export { HAIR, shade, avatar, preview };
