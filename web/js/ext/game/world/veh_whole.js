// A vehicle nobody opens or hits is drawn as few meshes: what moves together and wears the same material is one (body, doors,
// lids, mirrors; the glass; each wheel by itself). Its parts stay in the tree, undrawn, and come back when a door opens or it is
// dented. Only for models built to the standard (docs/MODEL_STANDARD.md): all their parts carry the same attributes.
import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Vector3 } from "../../../vendor/three/three.module.js";
import { mergeGeometries } from "../../../vendor/three/addons/utils/BufferGeometryUtils.js";

const made = new WeakMap(); // the first part's geometry → [which parts, their one geometry]; every copy of the model shares it
const V = new Vector3(), M = new Matrix4();

/** g by m, its points as plain numbers (packed ones cannot leave −1..1). */
function moved(g, m) {
  const out = new BufferGeometry(), p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) V.fromBufferAttribute(p, i).applyMatrix4(m).toArray(a, i * 3);
  for (const k in g.attributes) if (k !== "position" && k !== "normal") out.setAttribute(k, g.attributes[k].clone());
  out.setAttribute("position", new BufferAttribute(a, 3));
  const n = g.attributes.normal, b = new Int8Array(p.count * 4);
  for (let i = 0; i < p.count; i++) { V.fromBufferAttribute(n, i).transformDirection(m); for (let k = 0; k < 3; k++) b[i * 4 + k] = Math.round(V.getComponent(k) * 127); }
  out.setAttribute("normal", new BufferAttribute(b, 4, true));
  if (g.index) out.setIndex(g.index.clone());
  return out;
}

/** @param {Mesh["parent"]} object @param {any[]} moving nodes that turn by themselves → (on) => void: drawn whole or in its parts. */
export function vehicleWhole(object, moving) {
  const own = new Set([object, ...moving.filter(Boolean)]), groups = new Map();
  object.updateMatrixWorld(true);
  object.traverse((n) => {
    if (!n.isMesh || !n.geometry.attributes.color) return; // (a sign or a stripe put on it carries no colours of its own)
    let up = n; while (!own.has(up)) up = up.parent;
    const k = `${up.id}|${n.material.id}|${Object.keys(n.geometry.attributes).sort()}`;
    (groups.get(k) || groups.set(k, { up, parts: [] }).get(k)).parts.push(n);
  });
  const sets = [...groups.values()].filter((s) => s.parts.length > 1);
  for (const s of sets) {
    const first = s.parts[0].geometry, key = s.parts.map((n) => n.geometry.uuid).join(), had = made.get(first);
    let g = had?.[0] === key ? had[1] : null;
    if (!g) {
      const L = s.parts.map((n) => moved(n.geometry, M.copy(s.up.matrixWorld).invert().multiply(n.matrixWorld)));
      g = mergeGeometries(L); if (!g) { s.parts = []; continue; }
      made.set(first, [key, g]); first.addEventListener("dispose", () => g.dispose());
    }
    s.mesh = new Mesh(g, s.parts[0].material); s.mesh.name = "whole"; s.mesh.castShadow = s.parts.some((n) => n.castShadow); s.mesh.receiveShadow = s.parts[0].receiveShadow; s.mesh.renderOrder = s.parts[0].renderOrder;
    s.masks = s.parts.map((n) => n.layers.mask);
  }
  let is = false;
  return (on) => {
    if (on === is) return; is = on;
    for (const s of sets) if (s.mesh) { if (on) { s.mesh.material = s.parts[0].material; s.up.add(s.mesh); } else s.mesh.removeFromParent(); s.parts.forEach((n, i) => { n.layers.mask = on ? 0 : s.masks[i]; }); }
  };
}
