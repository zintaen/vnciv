// The small things of a measured street that one can push over: stools, tables, crates, parasols, bins. They are drawn
// in the street's merged meshes (each tagged with its id, mesh.js); one that moves is taken out of them and drawn alone,
// and put back when it is home. physics/street.js moves them, by data/game/physics.json kinds.
import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh } from "../../../vendor/three/three.module.js";
import { runsOf } from "./mesh.js";

const T = new Matrix4();
/** → {add(owner, things, meshes), drop(owner), rows(), take(q), give(q), body(q), busy(owner), onDrop}. A thing: {kind, id, x, y, z (its foot), yaw, w, h, d, r}
 *  whose triangles are tagged `id` in some of the meshes; or {…, kit, k}: a model of the kit (a planter) at scale k. */
export function looseThings(w = {}) {
  const of = new Map(), out = new Map(); // owner → rows; row → what puts it back
  const api = {
    onDrop: null,
    add(owner, things, meshes) { api.drop(owner); of.set(owner, things.map((t) => ({ ...t, owner, runs: meshes.filter(Boolean).flatMap((m) => runsOf(m.geometry, t.id).map(([a, b]) => [m, a, b])) })).filter((t) => t.runs.length || t.kit)); },
    /** They are drawn anew or gone (the shop shut). */
    drop(owner) { const rows = of.get(owner) || []; for (const q of rows) out.delete(q); of.delete(owner); if (rows.length) api.onDrop?.(rows); },
    /** gone: a vehicle knocked it to pieces (world/knock.js). */
    gone: (q) => !!q.kit && !q.t && !!w.isDown?.(q.kit, q.x, q.y), rows: () => [...of.values()].flat(), busy: (owner) => (of.get(owner) || []).some((q) => out.has(q)),
    take(q) { if (q.kit || out.has(q)) return; out.set(q, q.runs.map(([m, a, b]) => { const ix = m.geometry.index, kept = ix.array.slice(a, b); ix.array.fill(ix.array[a], a, b); ix.needsUpdate = true; return () => { ix.array.set(kept, a); ix.needsUpdate = true; }; })); },
    give(q) { if (q.t) { const t = q.t; q.t = null; t.back(); return; } const b = out.get(q); if (!b) return; out.delete(q); for (const f of b) f(); },
    /** Its own mesh (call it before take()), about its foot, turned by its yaw; its geometry is the caller's to dispose. */
    body(q) {
      if (q.kit) { // (the kit takes it out of the street itself; whatever else stands on the spot stays)
        const got = w.loosen?.({ x: q.x, y: q.y, h: 0, L: 0.02, W: 0.02 }, 99) || [], t = got.find((e) => e.name === q.kit); for (const e of got) if (e !== t) e.back(); if (!t) return null;
        q.t = t; const x = new Group(), m = t.mesh(t.g); m.scale.setScalar(q.k); m.position.y = t.y - q.z; x.add(m); return x;
      }
      const o = q.runs[0][0].position; T.makeRotationY(q.yaw).setPosition(q.x - o.x, q.z - o.y, -q.y - o.z).invert(); /* (a street of the tiles is drawn round its own middle) */ const top = new Mesh(undefined, q.runs[0][0].material); let first = null;
      for (const [m, a, b] of q.runs) {
        const g = m.geometry, ix = g.index.array, at = new Map(), I = new Uint16Array(b - a); for (let i = a; i < b; i++) { const v = ix[i]; if (!at.has(v)) at.set(v, at.size); I[i - a] = at.get(v); }
        const n = new BufferGeometry(); for (const k in g.attributes) { const A = g.attributes[k], s = A.itemSize, arr = new A.array.constructor(at.size * s); for (const [v, j] of at) for (let c = 0; c < s; c++) arr[j * s + c] = A.array[v * s + c]; n.setAttribute(k, new BufferAttribute(arr, s, A.normalized)); }
        n.setIndex(new BufferAttribute(I, 1)); n.applyMatrix4(T); n.userData.own = true; n.computeBoundingSphere(); n.computeBoundingBox();
        const x = first ? new Mesh(n, m.material) : top; if (!first) { x.geometry = first = n; } else top.add(x); x.castShadow = m.castShadow; x.receiveShadow = m.receiveShadow; x.name = "street-loose";
      }
      return top;
    },
  };
  return api;
}
