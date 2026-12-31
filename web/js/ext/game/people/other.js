// The crowd has some forty persons and often more people: two of the same near by are told at a glance. Whoever comes near a like of theirs wears
// another person's face on their own body (heads all have the same points in the same order: tools/people/thin.js), with that one's hair too where
// both have it short; long hair, and what is tied round the head, stay their own.
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.module.js";
import { HEADS, STREET } from "./faces.js";

export const FACE = new Map([...STREET, ...HEADS].map((s) => [s.id, s]));
const SHORT = new Set(["bob", "bun", "pixie", "curtain", "crop", "fringe", "side", "back", "buzz", "undercut", "curly"]), ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Whether body s gets the hair with the face of f. */
export const whole = (s, f) => !s.khan && !f.khan && SHORT.has(s.hair) && SHORT.has(f.hair) && (s.look.roots === f.look.roots);
/** How badly face f suits body s: sex and age must; then hair like one's own, a head as large, then by chance (0 to 1). */
export const unlike = (s, f, by) => (s.sex !== f.sex && !(s.age < 13 && f.age < 13)) || Math.abs(s.age - f.age) > (s.age < 18 || f.age < 18 ? 5 : 25) ? Infinity : (whole(s, f) ? 0 : s.sex === "m" ? 1.5 : 0.5) + (Math.abs(s.age - f.age) / 10) ** 2 + Math.abs(s.height - f.height) / 20 + by;

const NEAR = 24, R = 12; // m from the eye within which faces are given, all different; m between two of the same when there are not enough
/** A face for everyone near (h.face), so that no two have the same. list: the crowd's members and riders { char, dEye, x, z, c, phase }; who: char → person. Whoever is seen as a whole already keeps theirs. */
export function cast(list, who) {
  const near = [], taken = new Map(), free = (f, h) => (taken.get(f) || []).every((o) => o === h), put = (h) => taken.set(h.face, [...(taken.get(h.face) || []), h]);
  for (const h of list) if (h.dEye < NEAR && who.has(h.char)) { if (h.face && h.c?.follow && !h.c.follow.off) put(h); else near.push(h); }
  near.sort((a, b) => a.dEye - b.dEye); for (const h of near) {
    const s = who.get(h.char); if (!h.face) h.face = s.id; if (!free(h.face, h)) { let best = null, bad = Infinity, i = 0; for (const f of FACE.values()) { let b = unlike(s, f, ((h.phase0 ??= h.phase || 0) * 97 + ++i * 0.618) % 1); if (b === Infinity) continue; if (!free(f.id, h)) { const d = Math.min(...taken.get(f.id).map((o) => Math.hypot(o.x - h.x, o.z - h.z))); b += d > R ? 40 - Math.min(30, d) : 90 - d; } if (b < bad) { bad = b; best = f.id; } } h.face = best || s.id; } put(h);
  }
}

/** Person made (keep.js) with the face of `from` (keep.js too) → { body, parts, hair } as figure.js dresses it; what is not the head is shared. s, f: whose they are (faces.js); hb: the head's bone. */
export function wearing(made, from, s, f, hb) {
  const part = (m, k) => m.parts.find((p) => p[0] === k)?.[2], H = part(made, "head"), G = part(from, "head"), all = whole(s, f), o = made.body.rig.pos[hb], q = from.body.rig.pos[hb], P = H.attributes.position.array, F = G.attributes.position.array, n = P.length / 3, S = made.body.H / 1.6, by = new Float32Array(n), U = H.attributes.uvh.array;
  if (F.length !== P.length) throw new Error(`${s.id}, ${f.id}: heads of other points`);
  // 1: the other's face; 0: one's own neck, and round the face when the hair stays: there it goes under the hairline
  let sum = 0; const d = [0, 0, 0]; for (let i = 0; i < n; i++) { const y = (P[i * 3 + 1] - o.y) / S, z = (P[i * 3 + 2] - o.z) / S; by[i] = ss(-0.106, -0.055, y + 0.4 * z); if (!all) by[i] *= ss(0.028, 0.062, z) * (1 - ss(0.62, 0.7, U[i * 3 + 1])); const e = by[i] * (1 - by[i]); sum += e; for (let k = 0; k < 3; k++) d[k] += e * (P[i * 3 + k] - F[i * 3 + k]); }
  for (let k = 0; k < 3; k++) d[k] = sum ? d[k] / sum : o.getComponent(k) - q.getComponent(k); d[0] = 0; // (laid where the two meet)
  const size = from.body.H / made.body.H, FIX = ["fix0", "fix1", "fix2"]; // (what bends is told in parts of a figure's height)
  const mixed = (a, b, w, off, m = 1) => { const A = new a.array.constructor(a.array); for (let i = 0; i < n; i++) if (by[i]) for (let k = 0; k < w; k++) A[i * w + k] = a.array[i * w + k] * (1 - by[i]) + (b.array[i * w + k] * m + (off ? off[k] : 0)) * by[i]; return new BufferAttribute(A, w, a.normalized); };
  const moved = (g, keep, off = d) => { const x = new BufferGeometry(); Object.assign(x.attributes, g.attributes); if (off) { const A = new Float32Array(g.attributes.position.array); for (let i = 0; i < A.length; i++) A[i] += off[i % 3]; x.setAttribute("position", new BufferAttribute(A, 3)); for (const k of FIX) if (g.attributes[k]) x.setAttribute(k, new BufferAttribute(g.attributes[k].array.map((v) => v * size), 4)); } const I = (h) => new BufferAttribute(keep ? h.index.array.filter((_, t, a) => keep(a[t - (t % 3)])) : h.index.array, 1); x.setIndex(I(g)); if (g.userData.far) { const u = new BufferGeometry(); Object.assign(u.attributes, x.attributes); u.setIndex(I(g.userData.far)); x.userData.far = u; } return x; };
  const head = new BufferGeometry(); Object.assign(head.attributes, H.attributes); for (const [k, ...x] of [["position", 3, d], ["normal", 3], ["ao", 1], ...FIX.map((k) => [k, 4, null, size])]) head.setAttribute(k, mixed(H.attributes[k], G.attributes[k], ...x)); head.setIndex(H.index); if (H.userData.far) { const u = new BufferGeometry(); Object.assign(u.attributes, head.attributes); u.setIndex(H.userData.far.index); head.userData.far = u; }
  const brow = (g) => { const j = g.attributes.fixj.array; return (v) => j[v * 4] + 4 * j[v * 4 + 1] === 8; }, mine = part(made, "hair"), his = part(from, "hair"), hairs = all ? [moved(his)] : [moved(mine, (v) => !brow(mine)(v), null), moved(his, brow(his))]; // (brows and lashes go with the face)
  const hair = hairs.length > 1 ? joined(hairs) : hairs[0], parts = made.parts.filter(([k]) => k !== "head" && k !== "eye" && k !== "hair"); parts.push(["head", "", head], ["eye", "", moved(part(from, "eye"))], ["hair", "", hair]);
  return { ...made, body: { ...made.body, spec: { ...made.body.spec, age: f.age, look: { ...f.look, tone: s.look.tone, ...(all ? {} : { hair: made.body.spec.look?.hair, line: s.look.line }) } } }, parts, hair: { ...(all ? from.hair : made.hair), brow: from.hair.brow } };
}
/** Two geometries with the same kinds of numbers as one, near and far. */
function joined([a, b]) {
  const x = new BufferGeometry(), n = a.attributes.position.count, both = (p, q) => new BufferAttribute(Uint32Array.from([...p.index.array, ...Array.from(q.index.array, (v) => v + n)]), 1); for (const [k, p] of Object.entries(a.attributes)) { const q = b.attributes[k], A = new p.array.constructor(p.array.length + q.array.length); A.set(p.array); A.set(q.array, p.array.length); x.setAttribute(k, new BufferAttribute(A, p.itemSize, p.normalized)); }
  x.setIndex(both(a, b)); if (a.userData.far) { const u = new BufferGeometry(); Object.assign(u.attributes, x.attributes); u.setIndex(both(a.userData.far, b.userData.far)); x.userData.far = u; } return x;
}
