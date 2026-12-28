// The new people in a Crowd (chars.js), a switch: whoever is one is one at every distance. Farther off the crowd draws small figures of the same
// persons (tools/people/far.js) on the older bones; near, the full figure is set on the older one, which goes on doing all the moving (follow.js).
import { BufferAttribute, Color, Matrix4 } from "../../../vendor/three/three.module.js";
import { splitSides } from "../chars.js";
import { STREET } from "./faces.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { farHats } from "./hat.js";
import { kept, unbox } from "./keep.js";
import { Masks } from "./mask.js";
import * as ride from "./ride.js";
import { CUTS } from "./cloth.js";
import { loadMoves } from "./move.js";
import { skinMaterial } from "./skin.js";

const WHO = new Map(STREET.flatMap((s) => s.as.map((a) => [a, s]))), FULL = 12, ONE = 18; // m from the eye: farther than this the figure of 6,000 triangles; and than this the older figure itself is seen, in the far figure's shape (one piece instead of eight)
const ACTS = ["punchT", "hitT", "knockdown", "ko", "getupT", "dizzy", "umbrella", "npcAction", "stoolGesture", "hijackT"]; // what the older bones act out (features/living.js)

let base = null;
/** The bones (D) and the moves (M), read once. */
export const loadBase = (load) => (base ||= Promise.all([load("bones.json").then((r) => r.json()), load("moves.bin.gz").then(loadMoves)]).then(([D, M]) => { D.bone = Object.fromEntries(D.bones.map(([n], i) => [n, i])); D.parent = D.bones.map(([, p]) => (p ? D.bone[p] : -1)); return { D, M }; }, (e) => { base = null; throw e; }));

/** Skin under cloth, in a far figure: what lies wholly under it goes, and a point under its edge goes with the cloth over it. Thinned, each had bones of its own, and with the arms forward the shoulder came through the sleeve.
 *  runs: far.js cloth of this picture, [which, from triangle, how many]. */
export function tuck(g, runs, names) {
  if (!runs?.length) return; const arm = names.map((n) => /arm|hand/.test(n)), of = (v) => { let w = 0; for (let k = 0; k < 4; k++) if (arm[SI[v * 4 + k]]) w += SW[v * 4 + k]; return w; }, P = g.attributes.position.array, N = g.attributes.normal.array, J = g.index.array, from = runs[0][1] * 3, SI = g.attributes.skinIndex.array, SW = g.attributes.skinWeight.array, T = [], F = 14, under = new Set();
  for (const [, first, n] of runs) for (let t = first * 3; t < (first + n) * 3; t += 3) { const [a, b, c] = [J[t] * 3, J[t + 1] * 3, J[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; T.push(Math.min(P[a + 1], P[b + 1], P[c + 1]) - 0.06, Math.max(P[a + 1], P[b + 1], P[c + 1]) + 0.06, uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx, a, b, c, ux, uy, uz, vx, vy, vz); } const Q = Float64Array.from(T);
  for (const v of new Set(J.subarray(0, from))) { // a line along the skin's own way out meets cloth that faces the same way (the thigh beside a hand faces it): from 1.5 cm below the skin to 6 cm above
    const i = v * 3, one = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1, nx = N[i] / one, ny = N[i + 1] / one, nz = N[i + 2] / one; let best = null, near = 0.06; if ([0, 1, 2, 3].some((k) => SW[v * 4 + k] > 0.02 && /foot/.test(names[SI[v * 4 + k]]))) continue; const own = of(v) - 0.6; // (an arm beside the shirt is not in it)
    for (let q = 0; q < Q.length; q += F) {
      if (P[i + 1] < Q[q] || P[i + 1] > Q[q + 1]) continue; const mx = Q[q + 2], my = Q[q + 3], mz = Q[q + 4], d = mx * nx + my * ny + mz * nz; if (d <= 0) continue; const a = Q[q + 5], ox = P[i] - P[a], oy = P[i + 1] - P[a + 1], oz = P[i + 2] - P[a + 2], l = -(mx * ox + my * oy + mz * oz) / d; if (l < -0.015 || Math.abs(l) >= near) continue;
      const b = Q[q + 6], c = Q[q + 7], ux = Q[q + 8], uy = Q[q + 9], uz = Q[q + 10], vx = Q[q + 11], vy = Q[q + 12], vz = Q[q + 13];
      const qx = ox + nx * l, qy = oy + ny * l, qz = oz + nz * l, uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz, qu = qx * ux + qy * uy + qz * uz, qv = qx * vx + qy * vy + qz * vz, D = uu * vv - uv * uv, s = (vv * qu - uv * qv) / D, t = (uu * qv - uv * qu) / D; if (s < 0 || t < 0 || s + t > 1 || of(a / 3) < own) continue; near = Math.abs(l); best = [l, [a / 3, 1 - s - t], [b / 3, s], [c / 3, t]];
    }
    if (!best) continue; under.add(v); const w = new Map(), sink = Math.min(0, best[0] - 0.008); for (const [p, by] of best.slice(1)) for (let k = 0; k < 4; k++) w.set(SI[p * 4 + k], (w.get(SI[p * 4 + k]) || 0) + SW[p * 4 + k] * by);
    const four = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = four.reduce((x, y) => x + y[1], 0); for (let k = 0; k < 4; k++) { SI[v * 4 + k] = four[k]?.[0] || 0; SW[v * 4 + k] = (four[k]?.[1] || 0) / sum; } P[i] += nx * sink; P[i + 1] += ny * sink; P[i + 2] += nz * sink;
  }
  for (let t = 0; t < from; t += 3) if (under.has(J[t]) && under.has(J[t + 1]) && under.has(J[t + 2])) J[t + 1] = J[t + 2] = J[t]; // (no triangle: the numbers of those behind stay)
}

/** The ao dai's panels on a far figure: a half over each leg, and the back one goes with the hem it is sewn to and the trousers over the seat before it hangs: turned with the thighs from the waist on it left her behind bare. runs: as tuck()'s. */
export function dressed(g, sk, runs) {
  const names = sk.bones.map((b) => b.name), B = names.indexOf("flap_B"), I = g.attributes.skinIndex, W = g.attributes.skinWeight, P = g.attributes.position, own = (q) => [...new Set((runs || []).filter((r) => r[0] === q).flatMap(([, a, n]) => [...g.index.array.subarray(a * 3, (a + n) * 3)]))].filter((v) => ![0, 1, 2, 3].some((k) => W.getComponent(v, k) && /flap|arm|hand/.test(names[I.getComponent(v, k)]))), hem = own(1), legs = own(2); if (B < 0) return; let any = false;
  for (let i = 0; i < P.count; i++) for (let k = 0; k < 4; k++) { const w = I.getComponent(i, k) === B ? W.getComponent(i, k) : 0; if (!w) continue; any = true; const t = Math.max(0, Math.min(1, (P.getY(i) + 0.17) / 0.09)), up = t * t * (3 - 2 * t); if (!up) break;
    let near = 9, v = -1; for (const j of P.getY(i) > -0.03 ? hem : legs) { const d = Math.hypot(P.getX(j) - P.getX(i), P.getY(j) - P.getY(i), P.getZ(j) - P.getZ(i)); if (d < near) { near = d; v = j; } } if (v < 0) break; if (P.getY(i) > 0.05) P.setXYZ(i, P.getX(i) * 0.95, P.getY(i) + 0.03, P.getZ(i) * 0.93); /* (its first row, under the hem: seated a gap opened there) */
    const m = new Map(); for (let h = 0; h < 4; h++) for (const [j, by] of [[i, 1 - up], [v, up]]) { const b = I.getComponent(j, h), x = W.getComponent(j, h) * by; if (x) m.set(b, (m.get(b) || 0) + x); } const four = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = four.reduce((x, y) => x + y[1], 0); for (let h = 0; h < 4; h++) { I.setComponent(i, h, four[h]?.[0] || 0); W.setComponent(i, h, (four[h]?.[1] || 0) / sum); } break; }
  if (!any) return; splitSides(g, sk); for (const v of legs) { const y = P.getY(v), z = P.getZ(v); if (y > 0.05) P.setXYZ(v, P.getX(v) * 0.85, y, z * 0.85); else if (z < -0.05 && y > -0.2) P.setZ(v, z + 0.03 * Math.min(1, (y + 0.2) / 0.05)); } // (the trousers stand in a little under it: few triangles, they came through)
}

const long = (n) => CUTS[n]?.hem < -0.3;
/** The new persons' far figures in the place of the older ones, in a library (chars.js) just read; without them all stays as it was. */
export async function farFigures(lb, load) { const sets = new Map();
  const far = await Promise.all([0, 1, 2].map(async (k) => unbox(await load(`street-far${k}.gz`)))); lb.masks = await load("mask.json").then((r) => (r.ok === false ? null : r.json())).catch(() => null); lb.Masks = Masks; lb.fits = new Map(Object.entries(far[0][0].fits)); lb.farHats = (c) => { const F = lb.fits.get(c.id), h = F && (c.headBone ||= c.mesh.skeleton.bones.find((b) => b.name === "head")); if (h) farHats(c, h, () => (F.way ||= new Matrix4().fromArray(F.fit))); };
  for (const [id, lod, g] of far.flatMap((x) => x[1])) { const t = (lod === "1" ? lb.lod1 : lb.lod2).get(id).mesh; const runs = lb.fits.get(id)?.cloth?.[lod - 1], names = t.skeleton.bones.map((b) => b.name), panel = new Set(); { const J = g.attributes.skinIndex, W = g.attributes.skinWeight; for (let i = 0; i < J.count * 4; i++) if (W.array[i] && /flap/.test(names[J.array[i]])) panel.add(i >> 2); } if (runs) sets.set(`${id}|${lod}`, [t, runs, panel]); tuck(g, runs, t.skeleton.bones.map((b) => b.name)); g.userData = { _tintMask: 7 }; g.attributes.tint.khan = lb.fits.get(id)?.khan?.[lod - 1]; g.setAttribute("mat", new BufferAttribute(new Uint8Array(g.attributes.position.count).fill(4), 1)); /* (dull: without it all shines like an eye) */ t.geometry = g; dressed(g, t.skeleton, runs); }
  const made = new Map(); lb.ride = (id, how) => { const e = sets.get(`${id}|1`), w = WHO.get(id)?.wear || [], robe = w.some(long), key = `${id}|${how}`; if (!e || !(robe || e[2].size)) return null; if (!made.has(key)) made.set(key, ride.far(e[0].geometry, e[0].skeleton, e[1], { panel: e[2], robe, lap: how > 1 ? 0.12 : 0.28 })); return made.get(key); }; // (made when somebody in long clothes first rides: some ms)
  skinMaterial({ tone: "#cccccc" }, true); // (its tile of pores takes a fifth of a second to make: now, not at the first person met)
  await loadBase(load);
}

/** One shadow for a person instead of one of every piece: all pieces' few triangles stand behind the skin's own in the same buffers, and only the shadow's picture draws those. */
export function joinShade(parts) {
  const skin = parts.find(([k]) => k === "skin")[2], n = skin.attributes.position.count, from = [], add = [];
  for (const [kind, , g] of parts) if (kind !== "eye") { const to = new Map(); for (const v of (g.userData.far || g).index.array) { if (!to.has(v)) { to.set(v, n + from.length); from.push([g, v]); } add.push(to.get(v)); } }
  const all = Object.fromEntries(Object.entries(skin.attributes).map(([k, a]) => { const b = new BufferAttribute(new a.array.constructor((n + from.length) * a.itemSize), a.itemSize, a.normalized); b.array.set(a.array); from.forEach(([g, v], i) => { const s = g.attributes[k]; const w = a.itemSize, same = s && s.array.constructor === a.array.constructor; if (s) for (let c = 0; c < w; c++) if (same) b.array[(n + i) * w + c] = s.array[v * w + c]; else b.setComponent(n + i, c, s.getComponent(v, c)); }); return [k, b]; }));
  for (const g of [skin, skin.userData.far]) if (g) { const own = g.index.array; for (const k in all) g.setAttribute(k, all[k]); g.setIndex(new BufferAttribute(new (n + from.length > 65535 ? Uint32Array : Uint16Array)([...own, ...add]), 1)); g.userData.own = own.length; g.setDrawRange(0, own.length); }
}
const shadeOn = (r, o, c, s, g) => g.setDrawRange(g.userData.own, Infinity), shadeOff = (r, o, c, s, g) => g.setDrawRange(0, g.userData.own);

export class Street {
  /** fits: the library's; load: (file name under assets/game/people) → Response. */
  constructor(fits, load) { this.known = null; /* (world.js: whether a mesh was drawn once) */ Object.assign(this, { fits, load, made: new Map(), busy: false }); loadBase(load).then((b) => (this.base = b)); }
  has(id) { return this.fits.has(id); }
  /** The figure of this crowd id, if it is read; else one is being read (one at a time), and the far figure stays. */
  ready(id) { const s = WHO.get(id), m = this.made.get(s.id); if (m === undefined && !this.busy) { this.busy = true; this.load(`street-${s.id}.gz`).then(kept).then((x) => { ride.ready(x.parts, joinShade); joinShade(x.parts); this.made.set(s.id, x); }, (e) => { console.warn("people/street:", s.id, e.message); this.made.set(s.id, null); }).finally(() => { this.busy = false; }); } return !!m && !!this.base; }

  /** After c.update(dt): c is the older figure of member h. */
  step(c, h, dt) {
    const s = WHO.get(h.char), key = h.paints.join(); let f = c.follow;
    if (!f) { f = c.follow = new Follow(c, dress(this.base.D, this.base.M, this.made.get(s.id), { move: { phase: h.phase } }), this.fits.get(h.char).crown); f.known = this.known; f.m.t = h.phase * 7; if (h.clip && h.clip !== "idle") f.g = 0; /* (sits: the older bones lead from the first) */ for (const x of f.fig.meshes) if (x.isSkinnedMesh && (x.castShadow = x.userData.kind === "skin")) { x.onBeforeShadow = shadeOn; x.onAfterShadow = shadeOff; } }
    if (f.key !== key) { f.key = key; for (const x of f.fig.object.children) { const n = x.userData.name, k = !x.material || x.userData.kind === "shoes" || !n ? -1 : n === "khan" ? -1 : n !== "trousers" && n !== "shorts" ? 0 : s.wear[1] === "aodai" ? -1 : 1; if (k >= 0) { const c = (s.own || h.paints)[k]; x.material.color.set(c); x.material.sheenColor.set(c).lerp(new Color("#ffffff"), 0.12); } } }
    if (h.dEye > (f.off ? ONE : ONE * 1.1)) { f.show(false, this.fits.get(h.char).fit); return; } f.show(true); f.every = h.dEye < 5 ? 1 : h.dEye < FULL ? 2 : h.dEye < 25 ? 4 : 8; f.full(h.dEye < (f.isFull ? FULL * 1.1 : FULL)); f.frame(dt, h.clip ? 0 : h.gv || 0, h.dEye < (f.g ? ONE - 1 : ONE - 2) /* (farther the older bones lead: at the change both stand alike) */ && (!h.clip || h.clip === "idle") && !ACTS.some((k) => h.living?.[k]));
  }
  /** c in the far figure again. */
  rest(c, h) { c.follow.show(false, this.fits.get(h.char).fit); }
  dispose() { for (const m of this.made.values()) for (const [, , g] of m?.parts || []) { g.userData.far?.dispose?.(); g.dispose(); } this.made.clear(); }
}
