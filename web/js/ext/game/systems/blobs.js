// Contact shades: the soft dark on the ground under everything that stands or drives near the camera, so nothing floats
// where the sun throws no shadow (clouds, night, under a crown, behind a house) and feet and wheels meet the ground.
// Sources: the instanced pools that ask for it (systems/kit.js pool, userData.blob; the far crowd, chars.js), the
// vehicles drawn one by one (chars.js vehicle()), the rigged figures (the player, the near crowd, other players), the
// bodies the physics moves, and what stands still on the pavement (stalls, tables, posts, trunks). All in one draw.
// A shade goes with its thing: a post or a tree that fades between the camera and the player (materials.js SEE) takes it along.
// The rows of a measured street's parked vehicles have the same shade in their own mesh (measured/parked.js).
import { Box3, CanvasTexture, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, ShadowMaterial, Vector3 } from "../../../vendor/three/three.module.js";
import { getAsset } from "../assets.js";
import { liveChars } from "../chars.js";
import { register } from "../registry.js";
import { SEE_R, SEE_SLIM, SEE_TREE, seeGone, seeOf } from "../world/materials.js";

const CAP = 1024, R = 60, STILL_R = 40; // shades at most; metres from the camera (past it a shade is a pixel), for what stands still
export const SOFT = 0.35; // m it fades out over, outside the footprint (measured/parked.js)
const LOW = 0.6; // m: what reaches the ground is the part below this (a sign's post, not its plate; a parasol's foot, not its cloth)
const FIG = 0.17; // m: half a standing figure's footprint

/** How dark (0…1) under a footprint of half extents hw × hl whose underside is `gap` m above the ground. */
export const darkness = (hw, hl, gap) => (gap >= 0.6 ? 0 : (hw > 0.5 && hl > 0.5 ? 0.8 : 0.6) * Math.min(1, (0.6 - gap) / 0.45));

/** What of a geometry's vertices stands on the ground, in its own frame: {low: [x, z middle, half x, half z], foot (y), mid and half (its box), mass and spread (where most of it is: what a fallen thing shades. A fallen motorbike's box goes out to its mirrors: a black plate of 2.6 × 1.8 m)}. */
export function footOf(parts) {
  const box = new Box3(), low = new Box3(), v = new Vector3(), each = (f) => { for (const [g, m] of parts) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (m) v.applyMatrix4(m); f(v); } } };
  each((q) => box.expandByPoint(q)); const top = box.min.y + LOW; each((q) => { if (q.y <= top) low.expandByPoint(q); });
  let N = 0; const c = new Vector3(), d = new Vector3(); each((q) => { c.add(q); N++; }); c.divideScalar(N || 1); each((q) => { d.x += (q.x - c.x) ** 2; d.y += (q.y - c.y) ** 2; d.z += (q.z - c.z) ** 2; });
  const f = { low: [(low.min.x + low.max.x) / 2, (low.min.z + low.max.z) / 2, (low.max.x - low.min.x) / 2, (low.max.z - low.min.z) / 2], foot: box.min.y, mid: box.getCenter(new Vector3()).toArray(), half: box.getSize(new Vector3()).multiplyScalar(0.5).toArray(), mass: c.toArray() };
  f.spread = d.toArray().map((q, i) => Math.min(f.half[i], 1.4 * Math.sqrt(q / (N || 1)))); return f; // (1.4 σ: nearly all of a wheel or a frame, not what sticks out of it)
}

/** The footprint of a thing with foot f at the matrix a[o…]: writes [x, z, its underside's y, ux, uz (its way, a unit), half along it, half across it] to out. */
export function footprint(f, a, o, out) {
  const s = (i) => Math.hypot(a[o + i], a[o + i + 1], a[o + i + 2]), sx = s(0), sy = s(4), sz = s(8); if (!(sx * sy * sz > 1e-9)) return null;
  if (a[o + 5] / sy > 0.9) { // upright: its low part
    const [x, z, hx, hz] = f.low, k = Math.hypot(a[o], a[o + 2]) || 1;
    out[0] = a[o + 12] + a[o] * x + a[o + 8] * z; out[1] = a[o + 14] + a[o + 2] * x + a[o + 10] * z; out[2] = a[o + 13] + a[o + 5] * f.foot; out[3] = a[o] / k; out[4] = a[o + 2] / k; out[5] = hx * sx; out[6] = hz * sz; return out;
  }
  const h = f.spread || f.half, c = f.mass || f.mid; // lying: where most of it is, along its longest way on the ground
  let ux = 1, uz = 0, L = 0; for (let i = 0; i < 3; i++) { const l = Math.hypot(a[o + i * 4], a[o + i * 4 + 2]) * h[i]; if (l > L) { L = l; const k = Math.hypot(a[o + i * 4], a[o + i * 4 + 2]); ux = a[o + i * 4] / k; uz = a[o + i * 4 + 2] / k; } }
  let along = 0, across = 0, up = 0; for (let i = 0; i < 3; i++) { const x = a[o + i * 4], y = a[o + i * 4 + 1], z = a[o + i * 4 + 2]; along += Math.abs(x * ux + z * uz) * h[i]; across += Math.abs(z * ux - x * uz) * h[i]; up += Math.abs(y) * f.half[i]; }
  const at = (i, [x, y, z]) => a[o + i] * x + a[o + 4 + i] * y + a[o + 8 + i] * z + a[o + 12 + i];
  out[0] = at(0, c); out[1] = at(2, c); out[2] = at(1, f.mid) - up; out[3] = ux; out[4] = uz; out[5] = along; out[6] = across; return out;
}

/** How a thing that stands still fades between the camera and the player, or null: a street tile's (its mesh's material), a kit thing (see: systems/kit.js), a square's tree. */
export const fades = (o) => (o.q?.im ? seeOf(o.q.im.material) : o.cls === "trunk" ? SEE_TREE : o.see ? (o.see > 1 ? SEE_SLIM : SEE_R) : null);

/** The shade's material: three's ShadowMaterial, so each pixel knows if the sun reaches it. There only the sky's share of the light (`sky`) is taken away; where it does not, all of it. */
function shadeMaterial(sky) {
  const m = new ShadowMaterial({ color: "#000000", transparent: true, depthWrite: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSky = sky;
    s.vertexShader = s.vertexShader.replace("void main() {", "attribute vec3 aFoot; varying vec2 vAt; varying vec3 vFoot;\nvoid main() { vFoot = aFoot; vAt = position.xz * aFoot.xy;")
      .replace("#include <project_vertex>", "#include <project_vertex>\ngl_Position = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - 0.1 / max( length( mvPosition.xyz ), 0.5 ) ), 1.0 );"); // (10 cm nearer along the look: a kerb or a bump under it never hides it)
    s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform float uSky; varying vec2 vAt; varying vec3 vFoot;\nvoid main() {")
      .replace("opacity * ( 1.0 - getShadowMask() )", `vFoot.z * mix( 1.0, uSky, getShadowMask() ) * ( 1.0 - smoothstep( 0.0, ${SOFT}, length( max( abs( vAt ) - vFoot.xy + ${SOFT}, 0.0 ) ) ) )`);
  };
  return m;
}

register("scene", { id: "blobs", order: 960, at: { draw: 900 }, build(w) {
  const { scene, camera, surface } = w, sky = { value: 0.4 };
  let mat;
  if (w.gpu) { // (the WebGPU trial takes no such shader: a soft disc)
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.45, "rgba(0,0,0,0.75)"); g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    mat = new MeshBasicMaterial({ color: "#000000", map: w.keep(new CanvasTexture(c)), transparent: true, depthWrite: false, opacity: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  } else mat = shadeMaterial(sky);
  const blobs = new InstancedMesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat, CAP), foot = new InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
  blobs.geometry.setAttribute("aFoot", foot);
  blobs.frustumCulled = false; blobs.castShadow = false; blobs.receiveShadow = !w.gpu; blobs.count = 0; blobs.name = "blobs"; blobs.renderOrder = -1;
  blobs.userData.look = false;
  scene.add(blobs);
  const E = blobs.instanceMatrix.array, F = foot.array, src = [], bsrc = [], figs = [], solo = [], still = [], feet = new WeakMap(), P = new Array(7), inv = new Matrix4(), v = new Vector3();
  let n = 0, k = 0, held = 0, hx = Infinity, hz = 0, heldAt = -1e9;
  const ofGeo = (g) => { let f = feet.get(g); if (!f) feet.set(g, (f = footOf([[g, null]]))); return f; };
  const ofObject = (o) => { // (a vehicle of several meshes; its rider and its lamps' glow are not on the ground)
    let f = feet.get(o); if (f) return f;
    o.updateWorldMatrix(true, true); inv.copy(o.matrixWorld).invert(); const parts = [];
    o.traverse((q) => { if (q.isMesh && !q.isSkinnedMesh && q.geometry?.attributes?.position && !q.material?.transparent) { const m = inv.clone().multiply(q.matrixWorld); if (q.isInstancedMesh) { const i = new Matrix4(); q.getMatrixAt(0, i); m.multiply(i); } parts.push([q.geometry, m]); } });
    if (!parts.length) return null; // (its model is not in yet)
    feet.set(o, (f = footOf(parts))); return f;
  };
  const collect = () => { // (direct top-level scene.children + chars.js liveChars registry every 20 draws: no scene.traverse)
    src.length = bsrc.length = figs.length = solo.length = 0; const roots = new Set();
    for (const o of scene.children) {
      if (o === blobs) continue;
      if (o.userData.anchors || o.userData.body) solo.push(o); // (chars.js vehicle(); a body of the physics or of world/debris.js)
      else if (o.isInstancedMesh && o.userData.blob) src.push([o, ofGeo(o.geometry)]);
      else if (o.isBatchedMesh && o.userData.blob) bsrc.push([o, []]);
      else if (o.isSkinnedMesh) roots.add(o);
    }
    for (const c of liveChars()) { let r = c.object; while (r.parent && r.parent !== scene) r = r.parent; if (r.parent === scene && !r.userData.anchors) roots.add(r); }
    figs.push(...roots);
  };
  /** One shade on the ground at the footprint p, tilted as the ground is there. */
  const put = (p, near = true, see = null) => { // (see: how its thing fades between the camera and the player, materials.js seeOf)
    if (n >= CAP) return;
    const [x, z, y, ux, uz, a, b] = p, g0 = surface(x, -z), under = y < g0 - 0.4, g = under ? y : g0, dark = darkness(a, b, Math.max(0, y - g)); if (dark < 0.02) return; // (under: a deck is above it)
    const A = a + SOFT, B = b + SOFT, slope = (dx, dz, l) => { if (!near || under) return 0; const s = (surface(x + dx * l, -z - dz * l) - surface(x - dx * l, -z + dz * l)) / 2; return Math.abs(s) < l * 0.6 ? s : 0; }; // (steeper: a wall or a quay, not its ground)
    const o = n * 16, q = n++ * 3; E.fill(0, o, o + 16);
    E[o] = ux * A; E[o + 1] = slope(ux, uz, A); E[o + 2] = uz * A; E[o + 5] = 1; E[o + 8] = -uz * B; E[o + 9] = slope(-uz, ux, B); E[o + 10] = ux * B;
    E[o + 12] = x; E[o + 13] = g + 0.045; /* (over a street square's painted ground, 0.03 on the surface; under it nobody touched the ground) */ E[o + 14] = z; E[o + 15] = 1; F[q] = A; F[q + 1] = B; F[q + 2] = dark; if (n > held) { if (see) F[q + 2] *= 1 - seeGone(x, y, z, see); } else still[n - 1] = see && [dark, y, see];
  };
  /** What stands still on the pavement round the camera; kept till it moves on. */
  const stand = (cx, cz) => {
    const x = cx, y = -cz, M = new Matrix4();
    for (const o of [...(w.fixtures?.(x, y, STILL_R) || []), ...(w.far?.fixtures?.(x, y, STILL_R) || [])]) {
      if (o.cls !== "thing") { const r = Math.max(0.05, o.r * 0.8); put([o.x, -o.y, surface(o.x, o.y), 1, 0, r, r], false, fades(o)); continue; }
      const q = o.q?.im, t = q && !o.down ? o.make(o) : null; if (!t) continue; const [p, r, s] = t.stands(); if (footprint(ofGeo(q.geometry), M.compose(p, r, s).elements, 0, P)) put(P, true, seeOf(q.material));
    }
    for (const o of w.loosen?.({ x, y, h: 0, L: STILL_R * 2, W: STILL_R * 2 }, 99, true) || []) { const g = getAsset(o.name)?.geometry; if (!g) continue; M.makeRotationY(o.yaw).setPosition(o.x, o.z, -o.y); if (footprint(ofGeo(g), M.elements, 0, P)) put(P, true, fades(o)); }
  };
  return {
    draw() {
      const turn = k++ % 20 === 0; if (turn) collect();
      const cx = camera.position.x, cz = camera.position.z, far = (x, z) => Math.abs(x - cx) > R || Math.abs(z - cz) > R, near = (x, z) => Math.abs(x - cx) + Math.abs(z - cz) < 35;
      if (Math.hypot(cx - hx, cz - hz) > 8 || k - heldAt > 90) { n = 0; held = CAP; stand(cx, cz); held = n; hx = cx; hz = cz; heldAt = k; }
      n = held; for (let i = 0; i < n; i++) if (still[i]) { const [d, y, see] = still[i]; F[i * 3 + 2] = d * (1 - seeGone(E[i * 16 + 12], y, E[i * 16 + 14], see)); }
      const one = (f, a, o, see) => { if (!far(a[o + 12], a[o + 14]) && footprint(f, a, o, P)) put(P, near(P[0], P[1]), see); };
      for (const [m, f] of src) if (m.visible) { const see = seeOf(m.material); for (let i = 0; i < m.count; i++) one(f, m.instanceMatrix.array, i * 16, see); }
      for (const [m, by] of bsrc) {
        if (!m.visible || !m._matricesTexture) continue;
        const a = m._matricesTexture.image.data, infos = m._instanceInfo, D = m.userData.batchData?.image.data;
        for (let i = 0; i < infos.length; i++) {
          const q = infos[i]; if (!q.active || !q.visible) continue; let f = by[q.geometryIndex];
          if (!f) { const bb = new Box3(); m.getBoundingBoxAt(q.geometryIndex, bb); const c = bb.getCenter(new Vector3()), h = bb.getSize(new Vector3()).multiplyScalar(0.5); f = by[q.geometryIndex] = { low: [c.x, c.z, h.x, h.z], foot: bb.min.y, mid: c.toArray(), half: h.toArray() }; }
          const s = D ? D[i * 16 + 3] : 0; one(f, a, i * 16, s > 1.5 ? SEE_SLIM : s ? SEE_R : null); // (systems/kit.js o.see)
        }
      }
      for (const o of solo) { if (!o.visible || o.parent !== scene || far(o.position.x, o.position.z)) continue; const f = ofObject(o); if (f) { o.updateMatrixWorld(); one(f, o.matrixWorld.elements, 0); } }
      for (const r of figs) {
        if (!r.visible || !r.parent) continue;
        r.getWorldPosition(v); if (!far(v.x, v.z)) put([v.x, v.z, v.y, 1, 0, FIG, FIG], false);
      }
      blobs.count = n; blobs.instanceMatrix.needsUpdate = foot.needsUpdate = true;
    },
    /** In the sun it takes only the sky's share of the light; under clouds that is nearly all of it. */
    setDay({ night = 0 }) {
      if (w.gpu) { mat.opacity = 0.3 + 0.25 * night; return; }
      let s = 0, h = 0; for (const o of scene.children) if (o.isHemisphereLight) h += o.intensity; else if (o.isLight && (o.isSunLight || o.isDirectionalLight)) s += o.intensity * Math.max(0, v.copy(o.position).normalize().y);
      sky.value = h / (h + s || 1);
    },
    dispose() { blobs.geometry.dispose(); mat.dispose(); },
  };
} });
