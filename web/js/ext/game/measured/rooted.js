// What stands rooted in a measured street and gives way to a hard blow: its trees (rows of the crowns' instanced meshes) and
// its posts (runs of the street's merged meshes, as in loose.js). physics/around.js fixtures() takes them as it takes the
// street tiles' and the square's: {key, cls, name, x, y, r, make}.
import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { getAsset, putInstance } from "../assets.js";
import { rootedKey } from "../world/place.js";
import { runsOf } from "./mesh.js";

const ONE = new Vector3(1, 1, 1), UP = new Vector3(0, 1, 0), M = new Matrix4();
/** The first corner of a run lies within m of (x, y): the same mark across the street is another post. */
const by = ([m, a], x, y, m0 = 1.6) => { const P = m.geometry.attributes.position, i = m.geometry.index.array[a]; return Math.hypot(P.getX(i) + m.position.x - x, P.getZ(i) + m.position.z + y) < m0; };
/** The box of runs about the foot (x, y, z), in a frame turned by yaw. */
function boxOf(runs, x, y, z, yaw = 0) { const c = Math.cos(yaw), s = Math.sin(yaw), b = { min: new Vector3(1e9, 1e9, 1e9), max: new Vector3(-1e9, -1e9, -1e9) }, v = new Vector3(); for (const [m, a, e] of runs) for (let i = a; i < e; i++) { v.fromBufferAttribute(m.geometry.attributes.position, m.geometry.index.array[i]).add(m.position); v.set(v.x - x, v.y - z, v.z + y); v.set(v.x * c - v.z * s, v.y, v.x * s + v.z * c); b.min.min(v); b.max.max(v); } return b; }

/** @param w the scene; crowns: systems/street_measured.js's list [[row, …], [near, far], shadows, street]; loose: a looseThings of its own; resort(): the crowns are listed anew.
 *  → {add(st, posts [{id, x, y, z, r, name}], trees' ids and places, meshes), drop(st), near(x, y, R)}. */
export function rootedThings(w, crowns, loose, resort) {
  const posts = new Map(), extra = new Map(); // street → its posts; a tree's id@street → what is fixed to its trunk (stakes, its number)
  const runs = (meshes, q) => meshes.filter(Boolean).flatMap((m) => runsOf(m.geometry, q.id).map(([a, b]) => [m, a, b])).filter((r) => r[2] > r[1] && by(r, q.x, q.y));
  const ground = (o) => { let disc = []; return { hold() {}, fell() { disc = w.sp?.occ?.take(o.x, o.y, o.cls === "box" ? o.r * 2 : 0.25, rootedKey) || []; o.down = true; }, rise() { if (!o.down) return; o.down = false; if (o.alive()) for (const d of disc) w.sp.occ.add(d[3] || "street", [d]); disc = []; } }; };
  function post(o) {
    const { q, st } = o; let size = null;
    return Object.assign(o, ground(o), { alive: () => posts.has(st) && !w.disposed, size: () => (size ||= boxOf(q.runs, q.x, q.y, q.z, q.yaw)), stands: () => [new Vector3(q.x, q.z, -q.y), new Quaternion().setFromAxisAngle(UP, q.yaw), ONE.clone()], lift: () => { const m = loose.body(q); loose.take(q); return m; }, back: () => loose.give(q) });
  }
  function tree(o) {
    const { t, C } = o, [at, both, , st] = C, full = () => M.fromArray(t[2]).premultiply(both[0].matrixWorld), g = both[0].geometry, q = extra.get(st)?.get(t[3]); let mesh = null, cast = null;
    return Object.assign(o, ground(o), {
      alive: () => crowns.includes(C) && !w.disposed, size: () => { if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; },
      stands: () => { const p = new Vector3(), r = new Quaternion(), s = new Vector3(); full().decompose(p, r, s); return [p, r, s]; },
      lift: () => {
        const [p, r] = o.stands(), G = new Group(); mesh = new InstancedMesh(g, both[0].material, 1); mesh.name = "street-trees"; mesh.receiveShadow = true; mesh.frustumCulled = false; cast = new InstancedMesh(both[1].geometry, both[1].material, 1); cast.castShadow = true; cast.frustumCulled = false; cast.count = 0; cast.onBeforeShadow = () => { cast.count = 1; }; cast.onAfterShadow = () => { cast.count = 0; }; /* (as the street's own: in the picture's draw the kind of mesh that is known, so it is there at once, admit.js) */ // (exactly as it stood: it leans out over the road by a shear, which no turn gives)
        const inv = new Matrix4().compose(p, r, ONE).invert(); mesh.setMatrixAt(0, full().premultiply(inv)); cast.setMatrixAt(0, M); G.add(mesh, cast); if (q) { const m = loose.body(q); m.position.set(q.x, q.z, -q.y).applyMatrix4(inv); m.quaternion.setFromRotationMatrix(inv); G.add(m); loose.take(q); }
        const i = at.indexOf(t); if (i >= 0) at.splice(i, 1); resort(); return G;
      },
      back: () => { if (!mesh) return; mesh.dispose(); cast.dispose(); mesh = null; if (q) loose.give(q); if (!at.includes(t)) at.push(t); resort(); },
    });
  }
  return {
    add(st, rows, trees, meshes) {
      posts.set(st, rows.map((q) => ({ yaw: 0, ...q, runs: runs(meshes, q) })).filter((q) => q.runs.length).map((q) => ({ ...q, z: boxOf(q.runs, q.x, q.y, 0).min.y })));
      extra.set(st, new Map(trees.map((t) => [t.id, { id: t.id, x: t.x, y: t.y, z: t.z, yaw: 0, runs: t.id ? runs(meshes, t) : [] }]).filter(([, q]) => q.runs.length)));
    },
    drop(st) { posts.delete(st); extra.delete(st); },
    near(x, y, R) {
      const out = [], here = (a, b) => Math.abs(a - x) < R && Math.abs(b - y) < R;
      for (const [st, L] of posts) L.forEach((q, i) => { if (here(q.x, q.y)) out.push({ key: `${st.doc.file || st.doc.id}|${q.id}|${i}`, cls: q.cls || "post", name: q.name, kg: q.kg, x: q.x, y: q.y, r: q.r, q, st, make: post }); });
      for (const C of crowns) for (const t of C[0]) { const E = C[1][0].matrixWorld.elements, a = t[2][12] + E[12], b = -(t[2][14] + E[14]); if (t[4] > 2.5 && here(a, b)) out.push({ key: `tree|${t[3]}|${Math.round(a * 10)}|${Math.round(b * 10)}`, cls: "trunk", name: "tree", x: a, y: b, r: 0.018 * t[4], t, C, make: tree }); } // (r: the trunk's, trees.js thick)
      return out;
    },
  };
}

/** Posts drawn as rows of instanced meshes that share their matrices (systems/lamps.js; called while each mesh still holds every row: later systems/kit.js farSet keeps
 *  only the near ones in some, and leaves out those in userData.gone): spots [[x, y], …], meshes: drawn, and what only casts their shadow. → near(x, y, R). */
export function instancedPosts(w, spots, meshes, name, r = 0.09) {
  const lead = meshes[0], rows = lead.instanceMatrix.array.slice(), tint = meshes.map((x) => x.instanceColor?.array.slice()), zero = new Matrix4().makeScale(0, 0, 0), at = new Matrix4();
  for (const x of meshes) x.userData.gone = new Set();
  const show = (i, on) => { for (const x of meshes) { x.userData.gone[on ? "delete" : "add"](i); if (x.userData.base) { if (i * 16 < x.userData.base.length) putInstance(x, i, on ? at.fromArray(rows, i * 16) : zero); } else if (x.count === spots.length) { x.setMatrixAt(i, on ? at.fromArray(rows, i * 16) : zero); x.instanceMatrix.needsUpdate = true; } } w.farAgain?.(); };
  const make = (o) => {
    const own = new Matrix4().fromArray(rows, o.i * 16); let disc = [], made = null;
    return Object.assign(o, {
      alive: () => !w.disposed, hold() {}, size: () => { if (!lead.geometry.boundingBox) lead.geometry.computeBoundingBox(); return lead.geometry.boundingBox; },
      stands: () => { const p = new Vector3(), q = new Quaternion(), s = new Vector3(); own.decompose(p, q, s); return [p, q, s]; },
      fell() { disc = w.sp?.occ?.take(o.x, o.y, 0.25, rootedKey) || []; o.down = true; }, rise() { if (!o.down) return; o.down = false; for (const d of disc) w.sp.occ.add(d[3] || "street", [d]); disc = []; },
      lift: () => { const G = new Group(), s = new Matrix4().makeScale(...o.stands()[2].toArray()); made = meshes.map((x, k) => { const m = new InstancedMesh(x.geometry, x.material, 1); m.setMatrixAt(0, s); m.castShadow = x.castShadow || !!x.userData.base; m.receiveShadow = x.receiveShadow; m.frustumCulled = false; if (tint[k]) m.setColorAt(0, new Color().fromArray(tint[k], o.i * 3)); G.add(m); return m; }); show(o.i, false); return G; },
      back: () => { if (!made) return; for (const m of made) m.dispose(); made = null; show(o.i, true); },
    });
  };
  return (x, y, R) => spots.flatMap(([a, b], i) => (Math.abs(a - x) < R && Math.abs(b - y) < R ? [{ key: `${name}|${i}`, cls: "post", name, x: a, y: b, r, i, make }] : []));
}

/** The kit's own posts near the player (systems/kit.js): list() → [[name, its instances {n, mx}], …], pull(name, instances, i, post, r): one out of the street. → near(x, y, R). */
export function kitPosts(w, { list, pull, isDown }) {
  const make = (o) => {
    const own = new Matrix4().fromArray(o.at), pole = o.name.startsWith("pole"); let e = null, made = null;
    return Object.assign(o, {
      alive: () => !w.disposed, hold() {}, fell() { o.down = true; }, rise() { o.down = false; }, // (its ground goes and comes with it: pull)
      size: () => { const g = getAsset(o.name).geometry; if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; },
      stands: () => { const p = new Vector3(), q = new Quaternion(), s = new Vector3(); own.decompose(p, q, s); return [p, q, s]; },
      lift: () => {
        const G = new Group(), inv = own.clone().invert(), of = list().find(([k]) => k === o.name)?.[1]; let i = -1; if (of) for (let k = 0; k < of.n; k++) if (Math.hypot(of.mx[k * 16 + 12] - o.x, of.mx[k * 16 + 14] + o.y) < 0.05) i = k;
        e = i >= 0 ? pull(o.name, of, i, true, 0.3) : null; if (!e) return G; // (laid anew just now without it: nothing to show)
        made = e.mesh(e.g); made.frustumCulled = false; G.add(made); for (const f of e.faces || []) { f.applyMatrix4(inv); G.add(f); } if (pole) w.poleDown?.(o.x, o.y, true); return G;
      },
      back: () => { if (!e) return; for (const f of e.faces || []) f.removeFromParent(); made.dispose(); e.back(); if (pole) w.poleDown?.(o.x, o.y, false); e = made = null; },
    });
  };
  return (x, y, R) => { const out = []; for (const [name, of] of list()) for (let i = 0; i < of.n; i++) { const q = i * 16, a = of.mx[q + 12], b = -of.mx[q + 14]; if (Math.abs(a - x) < R && Math.abs(b - y) < R && of.mx[q + 13] > -400 && !isDown(name, a, -b)) out.push({ key: `${name}|${Math.round(a * 10)}|${Math.round(b * 10)}`, cls: "post", name, x: a, y: b, r: name.startsWith("pole") ? 0.15 : 0.05, kg: name.startsWith("pole") ? 1100 : 0 /* (a concrete pole of 10 m with its transformer: chosen) */, at: [...of.mx.subarray(q, q + 16)], make }); } return out; };
}
