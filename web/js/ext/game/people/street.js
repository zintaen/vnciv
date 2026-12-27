// The new people in a Crowd (chars.js), a switch: whoever is one is one at every distance. Farther off the crowd draws small figures of the same
// persons (tools/people/far.js) on the older bones; near, the full figure is set on the older one, which goes on doing all the moving (follow.js).
import { BufferAttribute, Color } from "../../../vendor/three/three.module.js";
import { STREET } from "./faces.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { kept, unbox } from "./keep.js";
import { Masks } from "./mask.js";
import { loadMoves } from "./move.js";
import { skinMaterial } from "./skin.js";

const WHO = new Map(STREET.flatMap((s) => s.as.map((a) => [a, s]))), FULL = 12, ONE = 18; // m from the eye: farther than this the figure of 6,000 triangles; and than this the older figure itself is seen, in the far figure's shape (one piece instead of eight)
const ACTS = ["punchT", "hitT", "knockdown", "ko", "getupT", "dizzy", "umbrella", "npcAction", "stoolGesture"]; // what the older bones act out (features/living.js)

let base = null;
/** The bones (D) and the moves (M), read once. */
export const loadBase = (load) => (base ||= Promise.all([load("bones.json").then((r) => r.json()), load("moves.bin.gz").then(loadMoves)]).then(([D, M]) => { D.bone = Object.fromEntries(D.bones.map(([n], i) => [n, i])); D.parent = D.bones.map(([, p]) => (p ? D.bone[p] : -1)); return { D, M }; }, (e) => { base = null; throw e; }));

/** The new persons' far figures in the place of the older ones, in a library (chars.js) just read; without them all stays as it was. */
export async function farFigures(lb, load) {
  const far = await Promise.all([0, 1, 2].map(async (k) => unbox(await load(`street-far${k}.gz`)))); lb.masks = await load("mask.json").then((r) => (r.ok === false ? null : r.json())).catch(() => null); lb.Masks = Masks; lb.fits = new Map(Object.entries(far[0][0].fits));
  for (const [id, lod, g] of far.flatMap((x) => x[1])) { const t = (lod === "1" ? lb.lod1 : lb.lod2).get(id).mesh; g.userData = { _tintMask: 7 }; g.setAttribute("mat", new BufferAttribute(new Uint8Array(g.attributes.position.count).fill(4), 1)); /* (dull: without it all shines like an eye) */ t.geometry = g; }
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
  ready(id) { const s = WHO.get(id), m = this.made.get(s.id); if (m === undefined && !this.busy) { this.busy = true; this.load(`street-${s.id}.gz`).then(kept).then((x) => { joinShade(x.parts); this.made.set(s.id, x); }, (e) => { console.warn("people/street:", s.id, e.message); this.made.set(s.id, null); }).finally(() => { this.busy = false; }); } return !!m && !!this.base; }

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
