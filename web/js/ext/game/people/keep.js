// A finished figure in a file. Making one from its numbers (figure.js) takes seconds: cloth falls, hair grows. The people of the street
// are made once (tools/people/street.py) and only read here: geometries, bones at rest and the few numbers move.js works out from the skin.
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { unpack } from "./body.js";
import { Panels } from "./panels.js";

const T = { Int16Array, Uint16Array, Uint32Array, Uint8Array }, list = (a) => a.map((v) => v.toArray());
/** Numbers in rows of w, stored column by column as steps from the row before (packs small); floats as 16 bits of each column's largest. → [array, scales] */
export const step = (a, w) => { const f = a instanceof Float32Array, n = a.length / w, k = f && Array.from({ length: w }, (_, j) => { let m = 1e-9; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(a[i * w + j])); return m / 32767; }), v = (i, j) => (i < 0 ? 0 : f ? Math.round(a[i * w + j] / k[j]) : a[i * w + j]), Z = new (f ? Int16Array : a.constructor)(a.length); for (let j = 0; j < w; j++) for (let i = 0; i < n; i++) Z[j * n + i] = v(i, j) - v(i - 1, j); return [Z, k]; };
export const back = (Z, w, k) => { const n = Z.length / w, a = new (k ? Float32Array : Z.constructor)(Z.length), W = new Z.constructor(1); for (let j = 0; j < w; j++) { W[0] = 0; for (let i = 0; i < n; i++) { W[0] += Z[j * n + i]; a[i * w + j] = k ? W[0] * k[j] : W[0]; } } return a; };
/** The points a geometry's triangles use, and no others; `more`: points to keep besides, and userData.all: points everybody's has, first and in this order. → { attributes, index, at: old → new } */
function tight(g, more = []) {
  const I = g.index.array, at = new Map(); for (const v of [...(g.userData.all || []), ...I, ...more]) if (!at.has(v)) at.set(v, at.size); const from = [...at.keys()], A = {};
  for (const [k, a] of Object.entries(g.attributes)) { const w = a.itemSize, Z = new a.array.constructor(from.length * w); from.forEach((v, i) => { for (let j = 0; j < w; j++) Z[i * w + j] = a.array[v * w + j]; }); A[k] = [Z, w, a.normalized]; } return { A, I: (from.length > 65535 ? Uint32Array : Uint16Array).from(I, (v) => at.get(v)), at };
}

/** made: what figure() draws ({ body, mover, parts: [[kind, name, geometry]], hair: its userData }) → bytes. */
export function pack({ body: B, mover: m, parts, hair }) {
  for (const c of ["idle", "walk", "run"]) m.room(m.M.clips[m.set[c]]);
  const long = parts.find((p) => p[1] === "aodai")?.[2];
  const R = B.rig; return box(parts, { hang: long && new Panels(m.D, B, m, long, parts.find(([k]) => k === "wear")[2]).hang, spec: B.spec, H: B.H, sole: B.sole, J: Object.fromEntries(Object.entries(B.J).map(([k, v]) => [k, v.toArray()])), rig: { n: R.n, pos: list(R.pos), rot: list(R.rot), off: list(R.off) }, kept: { wide: m.wide, fold: m.fold, line: m.line, tips: m.feet.map((f) => f.tip.toArray()), rooms: m.rooms }, hair: hair && { part: hair.part, brow: hair.brow, roots: hair.roots } });
}
/** Geometries [[kind, name, geometry]] and what else is to be known (head) → bytes. */
export function box(parts, more) {
  const arrs = [], put = (x, w) => { const [a, k] = step(x, w), o = arrs.reduce((s, x) => s + x.byteLength + (-x.byteLength & 3), 0); arrs.push(a); return [a.constructor.name, o, a.length, w, k]; };
  const geos = parts.map(([kind, name, g]) => { const row = g.userData.hemrow, { A, I, at } = tight(g, row || []); if (A.normal && A.normal[0] instanceof Float32Array) A.normal = [Int16Array.from(A.normal[0], (x) => Math.round(x * 32767)), 3, true]; return { kind, name, row: row && row.map((v) => at.get(v)), index: put(I, 3), far: g.userData.far && put(I.constructor.from(g.userData.far, (v) => at.get(v)), 3), a: Object.fromEntries(Object.entries(A).map(([k, [z, w, n]]) => [k, [put(z, w), w, n]])) }; });
  const head = { ...more, geos };
  const h = new TextEncoder().encode(JSON.stringify(head)), n = h.length + (-h.length & 3), out = new Uint8Array(4 + n + arrs.reduce((s, x) => s + x.byteLength + (-x.byteLength & 3), 0)); new Uint32Array(out.buffer, 0, 1)[0] = n; out.fill(32, 4, 4 + n); out.set(h, 4); let o = 4 + n; for (const a of arrs) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += a.byteLength + (-a.byteLength & 3); } return out;
}

/** A packed figure → what figure.js dresses: { body, parts, hair }. */
export async function kept(res) {
  const [m, parts] = await unbox(res), v = (a) => new Vector3(...a), q = (a) => new Quaternion(...a);
  // (a point's four weights are 255 together: rounded one by one they may be 254, and 450 m from the origin such a point stands 1.8 m off as a spike)
  for (const [, , g] of parts) { const w = g.attributes.skinWeight?.array; if (w instanceof Uint8Array) for (let i = 0; i < w.length; i += 4) { const d = 255 - w[i] - w[i + 1] - w[i + 2] - w[i + 3]; if (d) { let b = i; for (let j = 1; j < 4; j++) if (w[i + j] > w[b]) b = i + j; w[b] += d; } } }
  return { body: { hang: m.hang, spec: m.spec, H: m.H, sole: m.sole, J: Object.fromEntries(Object.entries(m.J).map(([k, a]) => [k, v(a)])), rig: { n: m.rig.n, pos: m.rig.pos.map(v), rot: m.rig.rot.map(q), off: m.rig.off.map(v) }, kept: { ...m.kept, tips: m.kept.tips.map(v) } }, parts, hair: m.hair };
}
/** box() read again → [head, parts]. */
export async function unbox(res) {
  const [m, b, at] = await unpack(res), get = ([t, o, n, w, k]) => back(new T[t](b, at + o, n), w, k);
  const parts = m.geos.map((x) => { const g = new BufferGeometry(); for (const [k, [a, w, n]] of Object.entries(x.a)) g.setAttribute(k, new BufferAttribute(get(a), w, n)); g.setIndex(new BufferAttribute(get(x.index), 1)); const far = x.far && get(x.far); if (x.row) { const A = g.attributes, N = A.position.count, F = new Int16Array(N * 12); for (let i = 0; i < N; i++) for (let h = 0; h < 3; h++) for (let k = 0; k < 4; k++) F[i * 12 + h * 4 + k] = A["fix" + h].array[i * 4 + k]; g.userData = { hemrow: x.row, fix: [F, Uint8Array.from({ length: N }, (_, i) => A.fixj.array[i * 4] + 4 * A.fixj.array[i * 4 + 1]), Uint8Array.from({ length: N }, (_, i) => A.fixj.array[i * 4 + 2])] }; } if (far) { const f = new BufferGeometry(); Object.assign(f.attributes, g.attributes); f.setIndex(new BufferAttribute(far, 1)); g.userData.far = f; } return [x.kind, x.name, g]; });
  return [m, parts];
}
