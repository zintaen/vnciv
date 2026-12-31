// Street things a vehicle (or a runner) knocks over: what each weighs, how it falls apart, and the model cut into the
// pieces that fly (world/debris.js moves them). The kit (systems/kit.js loosen) takes the thing out of the street and
// puts it back when its last piece is gone and nobody looks.
import { fail } from "../../../core/rules/material.js";
import { BufferAttribute, BufferGeometry, Color, Group, Vector3 } from "../../../vendor/three/three.module.js";

/** kg (typical, filled); v: m/s from which it gives way (a runner, 65 kg, moves what is light); clay: [m² of its wall, m thick]
 *  (estimated from the models' size): it breaks into shards of its colour, the plant falls out; bike: a parked motorbike, which falls as the vehicle it is. */
export const THINGS = {
  stool_plastic: { kg: 1.2, v: 1.2 }, stools_set: { kg: 9, v: 1.6 }, table_plastic: { kg: 5, v: 1.4 }, tra_da: { kg: 14, v: 2 }, sign_frame_v: { kg: 9, v: 1.8 },
  ban_tho_ong_dia: { kg: 7, v: 1.8 }, o_du_via_he: { kg: 22, v: 2.5 }, pot_plant: { kg: 14, v: 2.2, clay: [0.45, 0.015] }, pot_tall: { kg: 28, v: 3, clay: [0.7, 0.02] }, planter_box: { kg: 60, v: 3.5, clay: [1.1, 0.025] },
  stall_cart: { kg: 85, v: 2.5 }, stall_banhmi: { kg: 75, v: 2.5 }, stall_coffee: { kg: 65, v: 2.5 }, stall_nuocmia: { kg: 95, v: 2.5 },
  sign_street: { kg: 30, v: 4, post: true },
  moto_park_scooter: { kg: 115, v: 1, bike: "scooter" }, moto_park_underbone: { kg: 105, v: 1, bike: "underbone" },
};
/** Half extents (m) of a sign's post on the ground (the other things: world/place.js FRONT_BODY). */
export const POST = 0.08;
let CLAY = null;
/** data/game/physics.json, once at the start (live.js): what clay stands. Without it pots only fall over. */
export const setClay = ({ materials: { ceramic: m } }) => { CLAY = { state: m.state, fails: m.fails, thick: m.thick.v, holds: m.holds.v, through: m.through.v }; };
/** Whether thing `name` breaks when its own weight at v m/s goes into its wall. */
export const shatters = (name, v) => { const { kg, clay } = THINGS[name] || {}; return !!(clay && CLAY) && fail(CLAY, 0.5 * kg * v * v, ...clay).degree > 0; };
/** Kit thing `name` at (x, y) out of the street, whatever else stands on the spot stays: what throwThing() needs of it, or null. */
export function pullOne(W, name, x, y) { const all = W.loosen?.({ x, y, h: 0, L: 0.02, W: 0.02 }, 99) || [], t = all.find((e) => e.name === name && Math.hypot(e.x - x, -e.z - y) < 0.1); for (const e of all) if (e !== t) e.back(); return t || null; }

/** The triangles idx (vertex triples of g; groups: [start, count, material] over them) as a geometry of its own. */
export function cutOut(g, idx, groups = null) {
  const at = new Map(), ids = [], I = new Uint32Array(idx.length), out = new BufferGeometry();
  for (let q = 0; q < idx.length; q++) { let k = at.get(idx[q]); if (k === undefined) { at.set(idx[q], (k = ids.length)); ids.push(idx[q]); } I[q] = k; }
  for (const k in g.attributes) {
    const a = g.attributes[k]; if (a.isInstancedBufferAttribute) continue;
    const b = new BufferAttribute(new a.array.constructor(ids.length * a.itemSize), a.itemSize, a.normalized);
    ids.forEach((i, j) => { for (let c = 0; c < a.itemSize; c++) b.setComponent(j, c, a.getComponent(i, c)); }); out.setAttribute(k, b);
  }
  out.setIndex(new BufferAttribute(I, 1)); for (const q of groups || []) out.addGroup(...q);
  out.userData = { ...g.userData };
  return out;
}

/** g's triangles by the connected parts it is made of: → [{tris, min, max, painted: vertices that take the paint}]. Pure. */
export function islands(g) {
  const p = g.attributes.position, ix = g.index, T = (ix ? ix.count : p.count) / 3, up = new Int32Array(p.count).map((_, i) => i), key = new Map();
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, vi = (t, k) => (ix ? ix.getX(t * 3 + k) : t * 3 + k);
  for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`, j = key.get(k); if (j === undefined) key.set(k, i); else up[find(i)] = find(j); }
  for (let t = 0; t < T; t++) { const a = find(vi(t, 0)); up[find(vi(t, 1))] = a; up[find(vi(t, 2))] = find(a); }
  const parts = new Map(), tint = g.attributes.tint;
  for (let t = 0; t < T; t++) {
    const r = find(vi(t, 0)); let q = parts.get(r); if (!q) parts.set(r, (q = { tris: [], min: [9, 9, 9], max: [-9, -9, -9], painted: 0 }));
    q.tris.push(t);
    for (let k = 0; k < 3; k++) { const i = vi(t, k), v = [p.getX(i), p.getY(i), p.getZ(i)]; for (let c = 0; c < 3; c++) { q.min[c] = Math.min(q.min[c], v[c]); q.max[c] = Math.max(q.max[c], v[c]); } if (tint && tint.getX(i) > 0.5) q.painted++; }
  }
  return [...parts.values()];
}
/** Islands grouped by what stands on or against what: a table with its glasses, each stool on its own. */
function clusters(isl) {
  const groups = [];
  for (const q of isl) {
    const hit = groups.filter((o) => o.list.some((b) => touch(q, b, 0.015)));
    if (!hit.length) groups.push({ list: [q] });
    else { hit[0].list.push(q); for (const o of hit.slice(1)) { hit[0].list.push(...o.list); groups.splice(groups.indexOf(o), 1); } }
  }
  return groups;
}
const touch = (a, b, gap) => [0, 1, 2].every((c) => a.min[c] - gap < b.max[c] && b.min[c] - gap < a.max[c]);

/** The model of thing `name` as pieces: [{geometry, kg share, clay: this is the pot}] (once per name). Separate parts fall
 *  apart; of a stall's goods the small ones on top fly off on their own (up to `loose`). */
export function pieces(name, g, loose = 8) {
  const spec = THINGS[name] || {}, isl = islands(g), groups = [];
  const triMat = (t) => { for (const q of g.groups) if (t * 3 >= q.start && t * 3 < q.start + q.count) return q.materialIndex || 0; return 0; };
  const size = (q) => Math.max(q.max[0] - q.min[0], q.max[1] - q.min[1], q.max[2] - q.min[2]);
  if (/^stall|tra_da/.test(name)) { // goods: small things standing at the counter's height or above, spread over the stall
    const top = isl.filter((q) => q.min[1] > 0.55 && size(q) < 0.4 && size(q) > 0.05 && q.tris.length >= 8).sort((a, b) => Math.sin(a.min[0] * 91 + a.min[2] * 57) - Math.sin(b.min[0] * 91 + b.min[2] * 57)).slice(0, loose);
    for (const q of top) groups.push({ list: [q] });
    groups.push(...clusters(isl.filter((q) => !top.includes(q)))); loose += groups.length; // (its table, stools and cabinet each fall by themselves)
  } else if (spec.clay) { // the pot (it is what takes the paint) and what grows in it
    const pot = isl.filter((q) => q.painted > q.tris.length), rest = isl.filter((q) => !pot.includes(q));
    if (pot.length && rest.length) groups.push({ list: pot, clay: true }, { list: rest }); else groups.push({ list: isl, clay: true });
  } else { // parts that do not touch: a table and its stools
    groups.push(...clusters(isl));
  }
  const all = groups.reduce((n, o) => n + o.list.reduce((m, q) => m + q.tris.length, 0), 0) || 1;
  return groups.filter((o) => o.list.length).slice(0, loose + 1).map((o) => {
    const by = new Map(); for (const q of o.list) for (const t of q.tris) { const m = triMat(t); (by.get(m) || by.set(m, []).get(m)).push(t); }
    const idx = [], gr = [];
    for (const [m, ts] of [...by].sort((a, b) => a[0] - b[0])) { gr.push([idx.length, ts.length * 3, m]); for (const t of ts) for (let k = 0; k < 3; k++) idx.push(g.index ? g.index.getX(t * 3 + k) : t * 3 + k); }
    return { geometry: cutOut(g, idx, g.groups.length ? gr : null), clay: !!o.clay, share: o.list.reduce((m, q) => m + q.tris.length, 0) / all };
  });
}
const cache = new Map();

/** Throw thing t {name, x, y, z (scene), yaw, pa, pb (paints, linear rgb), g, mesh(geometry) → its Mesh, faces: Object3D[], back()} away
 *  from a body moving at (vx, vy m/s east, north) with energy for speed v. */
export function throwThing(debris, t, vx, vy) {
  const spec = THINGS[t.name], v = Math.hypot(vx, vy), c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  let parts = cache.get(t.name); if (!parts) cache.set(t.name, (parts = pieces(t.name, t.g)));
  const smash = shatters(t.name, v), home = new Vector3(t.x, t.y + 0.4, t.z), left = { n: 0 }, gone = () => { if (--left.n <= 0) t.back?.(); };
  parts.forEach((q, i) => {
    if (q.clay && smash) {
      const hex = `#${new Color(...(t.pa || [0.45, 0.2, 0.12])).getHexString()}`;
      debris.burst(t.x, t.y + 0.25, t.z, vx * 0.6, -vy * 0.6, 26, hex, 0.45, 3.2, home); debris.burst(t.x, t.y + 0.2, t.z, vx * 0.4, -vy * 0.4, 22, "#3b2a1c", 0.4, 2, home);
      return;
    }
    const mesh = t.mesh(q.geometry); mesh.name = `_loose_${t.name}`;
    mesh.position.set(t.x, t.y, t.z); mesh.rotation.set(0, t.yaw, 0); mesh.updateMatrix();
    for (const f of i ? [] : t.faces || []) { mesh.updateMatrixWorld(true); const a = new Group(); a.add(f); mesh.add(a); a.matrix.copy(mesh.matrixWorld).invert(); a.matrix.decompose(a.position, a.quaternion, a.scale); }
    g0(q.geometry); const h = q.geometry.boundingBox, cx = (h.min.x + h.max.x) / 2, cy = (h.min.y + h.max.y) / 2, cz = (h.min.z + h.max.z) / 2, tall = h.max.y - h.min.y;
    const ox = c * cx + s * cz, oz = -s * cx + c * cz, near = Math.hypot(ox, oz) || 1, k = 0.75 + 0.3 * Math.sin(i * 7.3 + t.x), light = Math.min(1, 20 / (spec.kg * q.share + 1)); // (light things take the bumper's speed, heavy ones less)
    const go = spec.post ? 0.35 : 0.45 + 0.45 * light;
    left.n++;
    debris.add({
      mesh, own: false, kind: t.name, home, of: home, back: gone, mu: 0.6, release: i ? null : () => { for (const f of t.faces || []) f.traverse((n) => n.material?.map && n.material.dispose()); },
      v: new Vector3(vx * go * k + (ox / near) * 0.5, Math.min(4, 0.6 + v * (cy > 0.5 && !spec.post ? 0.22 : 0.1)), -vy * go * k + (oz / near) * 0.5),
      // (struck low: the top comes back over the bumper; a post sheared off at its foot most of all)
      w: new Vector3(vy, 0, vx).multiplyScalar((spec.post ? 0.42 : 0.5) / Math.max(0.35, tall)).add(new Vector3(0, Math.sin(i * 3.1) * 2, 0)),
    });
  });
  if (!left.n) debris.later(home, t.back);
}
const g0 = (g) => { if (!g.boundingBox) g.computeBoundingBox(); };
