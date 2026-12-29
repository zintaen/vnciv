// The sun's three shadow cascades (SunLightShadow) by turns: the near and the middle one (to about 75 m) every time the
// shadows are drawn, the far one every second time (or when the view has moved 2 m or turned a degree since: world.js drawAll), and in the last two nothing that would be a speck. (The far one every
// fourth time let the shadow of a fast scooter trail it by more than a metre.)
// They lie side by side in one texture, near to far, so the first n are a rectangle: the scissor keeps the rest.
import { DepthTexture, Frustum, LessEqualCompare, LinearFilter, Matrix4, MeshBasicMaterial, RedFormat, Sphere, UnsignedIntType, Vector3, WebGLRenderTarget } from "../../../vendor/three/three.module.js";

/** What a cascade is for: the shade that lies in its slice of the view (camera: from near to far metres before it), nowhere lower than y0. As seen from the sun that slice is a flat
 *  convex outline; what stands outside it, or wholly behind all of it, throws no shade anyone sees. → (centre, radius) => can it? pad: metres the view may move before the next picture. Pure. */
const P = new Vector3(), Q = new Vector3();
export function slice(camera, near, far, sun, y0, pad = 0) {
  const at = [], add = (p) => { const q = p.clone().applyMatrix4(sun.matrixWorldInverse); at.push([q.x, q.y, q.z]); }, C = [];
  for (const d of [near, far]) for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.set(x, y, 0.5).applyMatrix4(camera.projectionMatrixInverse); C.push(P.multiplyScalar(-d / P.z).clone().applyMatrix4(camera.matrixWorld)); }
  for (const p of C) if (p.y >= y0) add(p);
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { const a = C[i].y - y0, b = C[j].y - y0; if (a * b < 0) add(Q.lerpVectors(C[i], C[j], a / (a - b))); } // (where it goes into the ground)
  if (at.length < 3) return () => false;
  const low = Math.min(...at.map((p) => p[2])), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), H = [];
  at.sort((a, b) => a[0] - b[0] || a[1] - b[1]); for (const L of [at, [...at].reverse()]) { const h = []; for (const p of L) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); H.push(...h); } // (the outline, anticlockwise)
  const E = H.map((a, i) => { const b = H[(i + 1) % H.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, ny = (a[0] - b[0]) / l; return [nx, ny, nx * a[0] + ny * a[1]]; });
  return (c, r) => { P.copy(c).applyMatrix4(sun.matrixWorldInverse); r += pad; if (P.z + r < low) return false; for (const [x, y, k] of E) if (x * P.x + y * P.y - k > r) return false; return true; };
}
// What a group of copies (an InstancedMesh) or a thing of many materials is made into for the shadow pictures; undone before the camera's own (assets.js castCoarse: lift).
const cut = new Map(), dressed = [], B = new Sphere(), N = new Matrix4();
const copyBall = (o, i) => { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); return B.copy(g.boundingSphere).applyMatrix4(N.fromArray(o.instanceMatrix.array, 16 * i).premultiply(o.matrixWorld)); };
const shown = (o, i, f) => copyBall(o, i).radius > 1e-6 && f.intersectsSphere(B); // (one of no size is hidden)
/** Copies are drawn from the first on, so the last ones that throw no shade here are left off: whoever lays them out puts the nearest first. → does any? */
export function trim(o, f) {
  if (!o.instanceMatrix.array) return o.count > 0; // (placed once, its places on the GPU only: all or none, by the ball that holds them)
  const n = cut.get(o) ?? o.count; let k = n; while (k > 0 && !shown(o, k - 1, f)) k--;
  if (k !== n) cut.set(o, n); o.count = k; return k > 0;
}
const plain = (m) => !m.transparent && !(m.alphaTest > 0) && !m.alphaToCoverage && !m.displacementMap && !m.wireframe && m.shadowSide == null, BLACK = [0, 1, 2].map((side) => new MeshBasicMaterial({ side }));
/** The parts of a thing that differ only in what they wear are one black shape in a shadow picture: a run of them that shows the same side is one draw. */
export function joinParts(o) {
  const L = o.material, g = o.geometry; if (!Array.isArray(L) || L[0] === BLACK[0] || o.customDepthMaterial || g.groups.length < 2) return;
  const key = L.map((m) => (m?.visible ? (plain(m) ? m.side : "own") : "")).join(); let u = g.userData.shade;
  if (u?.key !== key || u.of !== g.groups) {
    const out = []; for (const { start, count, materialIndex: i } of g.groups) { const m = L[i], p = out[out.length - 1]; if (!m?.visible) continue; const at = plain(m) ? m.side : 3 + i; if (p && at < 3 && p.materialIndex === at && p.start + p.count === start) p.count += count; else out.push({ start, count, materialIndex: at }); }
    u = g.userData.shade = { key, of: g.groups, groups: out.length < g.groups.length ? out : null };
  }
  if (u.groups) { dressed.push([o, L, g, g.groups]); g.groups = u.groups; o.material = [...BLACK, ...L]; }
}
/** All as it was. */
export function lift() { for (const [o, n] of cut) o.count = n; cut.clear(); while (dressed.length) { const [o, m, g, q] = dressed.pop(); o.material = m; g.groups = q; } }
/** Copies that move about: no ball holds them all for long, so each picture, the camera's and every cascade's, asks after each of them (and no one need work out the ball). */
export function byMember(mesh) {
  mesh.frustumCulled = true; mesh.userData.members = true;
  mesh.intersectsFrustum = function (f) { if (f.cascade) return f.intersectsObject(this); for (let i = 0; i < this.count; i++) if (shown(this, i, f)) return true; return false; };
  return mesh;
}
/** The frustum of each cascade's camera, with its rule for specks: who draws by lists of his own asks it (viewcull.js). */
export const frustumOf = new WeakMap();
const SPECK = [0, 3, 2.5], SLACK = [[0.5, 0.02], [0.5, 0.02], [2, 0.02]]; // SPECK: texels, a caster with a smaller radius is left out of the cascade. SLACK: how far (m, and per metre of depth) the view may go before the next picture
/** The renderer's own map for shadows by comparison (PCF), but with the smallest picture beside the depths: a framebuffer has one, nobody reads it, and in RGBA it took as much as they do (48 MB of the sun's 96). */
function thinMap(sh) {
  const w = sh.mapSize.x * sh.getFrameExtents().x, h = sh.mapSize.y * sh.getFrameExtents().y, m = new WebGLRenderTarget(w, h, { format: RedFormat }), d = (m.depthTexture = new DepthTexture(w, h, UnsignedIntType));
  d.name = "sun.shadowMap"; d.compareFunction = LessEqualCompare; d.minFilter = d.magFilter = LinearFilter; return m;
}
/** lowest(camera, metres): the lowest ground in that much of its view. */
/** Makes sh draw by turns: → turn(all), to be called right before every shadow pass; all: every cascade now (the camera moved or was cut). → how many are drawn. */
export function byTurns(sh, lowest = () => -Infinity) {
  const count = sh.getViewportCount(), M = sh._matrices, old = M.map(() => new Matrix4()), update = sh.updateMatrices, view = sh.getViewportCount; let n = count, k = 0;
  const sees = [];
  sh._frustums.forEach((f, i) => { frustumOf.set(sh._cameras[i], f); f.cascade = true;
    f.intersectsObject = (o) => { // (one that lays out its own list for each picture is let be: street_measured.js)
      if (!o.userData.members && !Frustum.prototype.intersectsObject.call(f, o)) return false;
      if (o.isInstancedMesh && !Object.hasOwn(o, "onBeforeShadow") && !trim(o, f)) return false;
      joinParts(o); return true;
    };
    f.intersectsSphere = (s) => { const c = sh._cameras[i]; return s.radius > (SPECK[i] * (c.right - c.left)) / sh.mapSize.x && (!sees[i] || sees[i](s.center, s.radius)) && Frustum.prototype.intersectsSphere.call(f, s); }; });
  const end = sh.dispose; sh.dispose = function () { for (const f of sh._frustums) { delete f.intersectsObject; delete f.intersectsSphere; } end.call(this); }; // (a renderer that is gone keeps the last frustum it drew with, and through these the whole world of this sun: 490 MB for each lost context)
  sh.getViewportCount = function () { return n < count ? n : view.call(this); };
  sh.updateMatrices = function (light, camera) { // (the renderer asks for the count, then for this; whoever asks later gets them all)
    if (!camera) return; const m = n; n = count; for (let i = m; i < count; i++) old[i].copy(M[i]);
    update.call(this, light, camera); { const y0 = lowest(camera, sh.camera.far), D = sh._cascadeData; for (let i = 0; i < m; i++) sees[i] = slice(camera, i ? D[i].x : camera.near, D[i].y, sh._cameras[i], y0, SLACK[i][0] + SLACK[i][1] * D[i].y); }
    for (let i = m; i < count; i++) M[i].copy(old[i]); // (a cascade not drawn now keeps the place its picture was taken from)
  };
  return (all) => {
    if (all || !sh.map) k = 0; sh.map ??= thinMap(sh); n = k % 2 === 0 ? count : count - 1; k++;
    sh.map.scissorTest = n < count; sh.map.scissor.set(0, 0, n * sh.mapSize.x, sh.mapSize.y);
    return n;
  };
}
