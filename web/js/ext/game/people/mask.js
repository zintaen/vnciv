// Face masks: one shape (tools/people/mask.mjs) and one draw for all who wear one, each brought to its own head. Nobody's skin comes through:
// the shape is the outermost of all heads. The heads' places are read when the picture's are known, for those with a full figure too.
import { BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, Color, Matrix4, MeshStandardMaterial, Vector3 } from "../../../vendor/three/three.module.js";
import { STREET } from "./faces.js";

const WHO = new Map(STREET.flatMap((s) => s.as.map((a) => [a, s.id]))), MOST = 48, one = new Matrix4(), col = new Color();
/** The way of the one shape to a head, from its joint. */
export const wayTo = ([x, y, z, ty, tz, k], o = new Matrix4()) => o.set(x, 0, 0, 0, 0, y, 0, ty, 0, k, z, tz, 0, 0, 0, 1);
/** A hat's way on the new head (follow.js fit), backwards: from the new head to the hat's own. A: the older head's crown, k: how large the older figure is. */
const unhat = ([, , , , , , top, w, l, z], A, k) => { const s = Math.sqrt((w * l) / (A.w * A.l)); return new Matrix4().makeTranslation(0, top, z).scale(size(s)).multiply(new Matrix4().makeTranslation(0, -A.top, -A.z)).scale(size(k)).invert(); };
const V = new Vector3(), size = (s) => V.setScalar(s);

export class Masks {
  /** data: mask.json; fits: the far figures' (street.js); all: where the crowd is drawn. */
  constructor(data, fits, all) {
    const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(data.pos, 3)); g.setAttribute("uv", new Float32BufferAttribute(data.uv, 2)); g.setIndex(data.index); g.computeVertexNormals();
    this.pleat = new InstancedBufferAttribute(new Float32Array(MOST), 1); g.setAttribute("aPleat", this.pleat);
    const m = new MeshStandardMaterial({ roughness: 0.95, side: DoubleSide }); m.customProgramCacheKey = () => "people-mask"; m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPleat; varying vec3 vWorn;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvWorn = vec3(uv, aPleat);");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWorn;").replace("#include <color_fragment>", `#include <color_fragment>
{ float rim = max(smoothstep(0.93, 0.97, max(vWorn.y, 1.0 - vWorn.y)), smoothstep(0.955, 0.975, max(vWorn.x, 1.0 - vWorn.x))), seam = 1.0 - smoothstep(0.004, 0.009, abs(vWorn.x - 0.5));
  if (vWorn.x > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75), vWorn.z); /* (paper masks hang on white rubber) */
  else { diffuseColor.rgb *= 1.0 - 0.13 * rim - 0.25 * seam * (1.0 - vWorn.z); float p = fract(vWorn.y * 5.0); if (vWorn.z > 0.5 && vWorn.y > 0.2 && vWorn.y < 0.8 && rim < 0.5) diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.82, 1.0, p); } }`)
        .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
if (vWorn.z > 0.5 && vWorn.x < 1.5 && vWorn.y > 0.2 && vWorn.y < 0.8) normal = normalize(normal + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * (0.5 - fract(vWorn.y * 5.0)) * 0.5);`);
    };
    const mesh = (this.mesh = new InstancedMesh(g, m, MOST)); mesh.name = "masks"; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false; mesh.setColorAt(0, col.set("#ffffff")); // (its shade falls with the head's)
    this.data = data; this.fits = fits; this.all = all; this.near = []; this.ways = new Map(); mesh.updateMatrixWorld = () => this.place();
  }
  /** For crowd figure id: [from the new head, from the older one]. */
  way(id, k) { let w = this.ways.get(id); if (!w) { const d = this.data.who[WHO.get(id)], f = this.fits.get(id); w = d && f ? [wayTo(d)] : null; if (w) w[1] = new Matrix4().fromArray(f.fit).multiply(unhat(d, f.crown, k)).multiply(w[0]); this.ways.set(id, w); } return w; }
  begin() { this.n = 0; this.near.length = 0; }
  put([c, pleated]) { const i = this.n++; this.mesh.setColorAt(i, col.set(c)); this.pleat.setX(i, pleated); return i; }
  /** On an older Character (chars.js) with or without its new figure. */
  on(c, mask) { let w = this.n < MOST && this.way(c.id, c.spec.scale); const d = w && this.data.who[c.follow?.face]; if (d) w = [wayTo(d), w[1]]; /* (another's face: other.js) */ if (w) this.near.push([c, w, this.put(mask)]); }
  /** On one that is only an instance: at its place, head where its pose has it. */
  far(at, head, id, mask, k) { const w = this.n < MOST && this.way(id, k); if (w) this.mesh.setMatrixAt(this.put(mask), one.multiplyMatrices(at, head).multiply(w[1])); }
  end() { const m = this.mesh; m.count = this.n; m.visible = this.n > 0; if (!this.n) return; if (this.all.children.at(-1) !== m) this.all.add(m); /* (last: after whoever's bones it reads) */ m.instanceColor.needsUpdate = this.pleat.needsUpdate = m.instanceMatrix.needsUpdate = true; }
  /** Once a picture, when all bones stand. */
  place() {
    for (const [c, w, i] of this.near) { const f = c.follow; let seen = c.object.parent; for (let o = c.object; o; o = o.parent) if (!o.visible) seen = null; if (!seen) { this.mesh.setMatrixAt(i, one.makeScale(0, 0, 0)); continue; }
      if (f && !f.off && f.met) { if (f.due) { f.due = false; if (!f.done) f.pose(); } this.mesh.setMatrixAt(i, one.compose(f.P[f.I.head], f.W[f.I.head], size(1)).multiply(w[0])); } else { this.head ||= new Map(); let h = this.head.get(c); if (!h) this.head.set(c, (h = c.mesh.skeleton.bones.find((b) => b.name === "head"))); this.mesh.setMatrixAt(i, one.multiplyMatrices(h.matrixWorld, w[1])); } }
    if (this.near.length) this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
