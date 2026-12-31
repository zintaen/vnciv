// Manhole covers and kerb inlets on ordinary streets (world/iron.js says where; world/road_surface.js reads what photos show): one
// mesh of flat pictures, laid again round the player every few metres from the square's own list and the street tiles'; within NEAR m
// they are models (pack "streetiron"). Every corner takes the drawn
// road's height, so each lies in the road's plane whatever its slope. A measured street draws its own (measured/ground.js).
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Mesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { corners, ironSoon, modelAt, mouthAt } from "../world/iron.js";
import { getAsset, later } from "../assets.js";
import { instanced } from "../world/materials.js";
import { ironSheet } from "../measured/art.js";
import { track } from "../look/shade.js";

const R = 90, STEP = 8, MAX = 1400, NEAR = 32, SAME = 160, LIFT = 0.02, HIGH = 80; // m seen; m walked before they are laid again; quads; m, models; of one model at most; m over the road: just over its paint (PAVE.mark), which an edge line stops at a grating by; m up, where none is seen

register("scene", { id: "iron", order: 975, build(w) {
  const { C, occ, sea, sp, surface, scene, keep, aniso, baseGround, half } = w, stats = (w.ironStats = { real: 0, inferred: 0, near: 0 });
  if (occ || sea || !C.origin) return {};
  const sheet = ironSheet(aniso); keep(sheet.map);
  const mat = new MeshLambertMaterial({ map: sheet.map, color: "#85827e", alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -9 }); mat.userData.pbr = { roughness: 0.92 }; // (smoother, the low sun lay on it as one orange plate and its slots were gone)
   track(mat); keep(mat); w.wetMats?.push(mat);
  const g = keep(new BufferGeometry()), pos = new BufferAttribute(new Float32Array(MAX * 12), 3).setUsage(DynamicDrawUsage), uv = new BufferAttribute(new Float32Array(MAX * 8), 2).setUsage(DynamicDrawUsage), nor = new Int8Array(MAX * 12), idx = new Uint16Array(MAX * 6);
  for (let i = 0; i < MAX; i++) { for (let k = 0; k < 4; k++) nor[12 * i + 3 * k + 1] = 127; idx.set([0, 1, 2, 0, 2, 3].map((v) => v + 4 * i), 6 * i); }
  g.setAttribute("position", pos); g.setAttribute("uv", uv); g.setAttribute("normal", new BufferAttribute(nor, 3, true)); g.setIndex(new BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  const mesh = new Mesh(g, mat); mesh.name = "street iron"; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh);
  let own = [], at = null, asked = 0, n = 0, models = null; const M = new Matrix4();
  later("streetiron").then(() => { if (w.disposed || !getAsset("mh_round")) return; models = new Map(); at = null; }).catch((e) => console.warn("game: models of the covers", e));
  /** The kit's material with the grain and stains of cast iron and concrete, by the place in the world (the models carry plain colours). */
  let coat = null; const grained = (m) => {
    if (coat) return coat; const ud = m.userData; m.userData = {}; try { coat = keep(m.clone()); } finally { m.userData = ud; } coat.userData = ud; coat.onBeforeRender = m.onBeforeRender; coat.customProgramCacheKey = () => m.customProgramCacheKey() + "|iron"; // (as world/gait.js)
    coat.onBeforeCompile = (s, r) => {
      m.onBeforeCompile(s, r);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vGrain;").replace("#include <project_vertex>", "#include <project_vertex>\n#ifdef USE_INSTANCING\nvGrain = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz;\n#endif");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec2 vGrain;
float gH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gN(vec2 p) { vec2 i = floor(p), f = p - i; f *= f * (3.0 - 2.0 * f); return mix(mix(gH(i), gH(i + vec2(1.0, 0.0)), f.x), mix(gH(i + vec2(0.0, 1.0)), gH(i + 1.0), f.x), f.y); }`).replace("#include <color_fragment>", `#include <color_fragment>
{ float px = max(length(dFdx(vGrain)), length(dFdy(vGrain))), fine = 1.0 - smoothstep(0.15, 0.6, px * 220.0), mid = 1.0 - smoothstep(0.15, 0.6, px * 45.0); // (a grain finer than a pixel would crawl)
  vec3 c0 = diffuseColor.rgb; float rust = smoothstep(0.2, 0.4, (c0.r - c0.g) / max(c0.r, 0.001)); diffuseColor.rgb *= mix(1.0, 0.45 + 0.9 * smoothstep(0.3, 0.75, 0.6 * gN(vGrain * 14.0) + 0.4 * gN(vGrain * 60.0)), rust); // (rust: dark, with brighter spots)
  diffuseColor.rgb *= 1.0 + 0.30 * (gN(vGrain * 7.0) - 0.5) + 0.26 * mid * (gN(vGrain * 45.0) - 0.5) + 0.34 * fine * (gN(vGrain * 220.0) - 0.5); }`);
    };
    return coat;
  };
  const model = (k) => { let im = models.get(k); if (!im) { const a = getAsset(k); if (!a) return null; im = instanced(a.geometry, grained(a.material), SAME, false /* (flush with the street: no shade) */); im.count = 0; im.name = k; im.receiveShadow = true; im.frustumCulled = false; scene.add(im); models.set(k, im); } return im; };
  if (C.coreRoads) ironSoon({ edges: C.coreRoads.edges, nodes: C.coreRoads.nodes, road: sp.road, level: baseGround, lift: (row, x, y) => (w.osmBridges?.liftFor(row)?.(x, y) || 0) + baseGround(x, y) - w.ground0(x, y), wet: sp.wet, real: w.seen.filter((q) => q[0] < 2), keep: (x, y) => Math.abs(x) < half && Math.abs(y) < half }).then((L) => {
    if (w.disposed) return; own = L; at = null;
    for (const q of own) stats[q.src ? "inferred" : "real"]++;
  }).catch((e) => console.warn("game: covers and inlets", e));
  if (w.seen.length) w.opts?.onMapillary?.();
  const round = (x, y) => own.filter((q) => Math.abs(q.x - x) < R && Math.abs(q.y - y) < R && !C.measured?.inside(q.x, q.y, 1)).concat(w.far?.iron?.(x, y, R) || []);
  function lay(x, y) {
    const L = round(x, y); n = L.length; at = [x, y]; stats.near = n;
    if (n > MAX) L.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).length = MAX;
    for (const im of models?.values() || []) im.count = 0;
    let i = 0; for (const q of L) {
      if (!q.at) { // (its corners once: right front, right back, left back, left front of the street's way)
        q.at = corners(q, surface, LIFT);
      }
      if (models && Math.hypot(q.x - x, q.y - y) < NEAR) { const o = modelAt(q), im = o && model(o.n); if (!o) continue; if (q.mouth) { q.gap ??= mouthAt(o, surface) || 0; const g = q.gap && model("mh_mouth"); if (g && g.count < SAME) { g.setMatrixAt(g.count++, M.fromArray(q.gap.m)); g.instanceMatrix.needsUpdate = true; } } if (im && im.count < SAME) { im.setMatrixAt(im.count++, M.fromArray(o.m)); im.instanceMatrix.needsUpdate = true; continue; } }
      pos.array.set(q.at, 12 * i); const [u0, v0, u1, v1] = sheet.uv[q.k] || sheet.uv.slab; uv.array.set([u1, v0, u1, v1, u0, v1, u0, v0], 8 * i++);
    }
    g.setDrawRange(0, 6 * i); pos.needsUpdate = uv.needsUpdate = true;
  }
  return {
    view(x, y, z) { mesh.visible = n > 0 && !(z > HIGH); for (const im of models?.values() || []) im.visible = im.count > 0 && !(z > HIGH); if (!at || Math.hypot(x - at[0], y - at[1]) > STEP) lay(x, y); },
    update(t) { if (!at || Math.abs(t - asked) < 1) return; asked = t; if (round(...at).length !== n) lay(...at); }, // (a street tile came in)
  };
} });
