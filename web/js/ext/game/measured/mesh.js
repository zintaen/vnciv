// The measured streets' mesh builder: quads and boxes in scene metres (x east, y north, h up) into one geometry with
// colours and, where asked, the surface class of lmdraw.js (surf) or texture coordinates.
import { reflectance } from "../../../core/util.js";
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.module.js";

const known = new Map();
/** "#rrggbb" as seen → the linear colour the light is reckoned in. */
export const col = (h) => known.get(h) || known.set(h, reflectance(h)).get(h);
/** The same for a surface whose colour was read from a photo: the camera balanced the sun to white and the game's sun is
 *  warm, so it is cooled and greyed (measured on walls: saturation 0.45 in the game where the photo has 0.15). */
export const seen = (h) => { const c = col(h), l = c[0] * 0.21 + c[1] * 0.72 + c[2] * 0.07; return c.map((v, i) => (l + (v - l) * 0.86) * [0.98, 1, 1.05][i]); };
export const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

const UNDER = [0.75, 1.05, 1.7]; // (what looks down gets the sky light's sand-coloured ground, systems/sky.js: over paving it is grey)

export class Mesh3 {
  constructor() { this.p = []; this.n = []; this.c = []; this.s = []; this.t = []; this.i = []; this.l = []; this.look = null; this.ids = []; } // (look: [seed, age, tile width, height], matter.js: of what is drawn from here on)
  get count() { return this.p.length / 3; }
  /** One vertex: [x, y, h], normal [x, y, h], colour, surface class, uv. */
  v(P, N, c, s = 0, uv = null) { this.p.push(P[0], P[2], -P[1]); this.n.push(N[0], N[2], -N[1]); this.c.push(c[0], c[1], c[2]); this.s.push(s); this.l.push(this.look); if (uv) this.t.push(uv[0], uv[1]); return this.p.length / 3 - 1; }
  /** What is drawn from here on belongs to `id` (geometry.userData.ids: [[id, the first index of its run], …]; an id may have several runs): one thing of a merged street can be hidden or replaced alone. */
  tag(id) { const n = this.i.length, k = this.ids.length - 1; if (k >= 0 && this.ids[k][1] === n) this.ids[k][0] = id; else if (k < 0 || this.ids[k][0] !== id) this.ids.push([id, n]); }
  tri(a, b, c) { this.i.push(a, b, c); }
  /** A quad of corners A B C D (anticlockwise as seen from outside); c a colour or one for each corner. */
  quad(A, B, C, D, c, s = 0, uv = null, N = null) {
    N ||= normal(A, B, C, D);
    const k = Array.isArray(c[0]) ? c : [c, c, c, c], a = this.v(A, N, k[0], s, uv?.[0]); this.v(B, N, k[1], s, uv?.[1]); this.v(C, N, k[2], s, uv?.[2]); this.v(D, N, k[3], s, uv?.[3]);
    this.i.push(a, a + 1, a + 2, a, a + 2, a + 3);
  }
  /** metres: without coordinates of its own, a picture of that size lies on every face by its place. T: where the mesh will stand ([x, up, -y]). */
  build(metres = 0, T = null) {
    const g = new BufferGeometry(), n = this.count;
    g.setAttribute("position", new BufferAttribute(T ? Float32Array.from(this.p, (v, i) => v - T[i % 3]) : new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(Int8Array.from(this.n, (v) => Math.round(v * 127)), 3, true));
    g.setAttribute("color", new BufferAttribute(Uint16Array.from(this.c, (v, i) => Math.round(Math.max(0, Math.min(1, this.n[i - (i % 3) + 1] < -0.7 ? v * UNDER[i % 3] : v)) * 65535)), 3, true));
    if (this.s.some(Boolean)) g.setAttribute("surf", new BufferAttribute(new Float32Array(this.s), 1));
    if (this.s.some(Boolean) || this.l.some(Boolean)) g.setAttribute("look", new BufferAttribute(Uint8Array.from({ length: 4 * n }, (_, i) => this.l[i >> 2]?.[i & 3] || 0), 4, true));
    if (metres && !this.t.length) for (let i = 0; i < 3 * n; i += 3) {
      const [x, y, z] = [this.p[i], this.p[i + 1], this.p[i + 2]], [nx, ny, nz] = [this.n[i], this.n[i + 1], this.n[i + 2]], L = Math.hypot(nx, nz);
      if (Math.abs(ny) > 0.7) this.t.push(x / metres, -z / metres); else this.t.push((x * nz - z * nx) / L / metres, y / metres);
    }
    if (this.t.length) g.setAttribute("uv", new BufferAttribute(new Float32Array(this.t), 2));
    g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.userData.own = true; if (this.ids.length) g.userData.ids = this.ids;
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
/** Tags every mesh of m (Mesh3 tag). */
export const tag = (m, id) => { for (const g of Object.values(m)) g.tag?.(id); };
/** The index runs [first, end] of `id` and of what hangs on it ("id/…") in a built geometry. */
export const runsOf = (g, id) => (g.userData.ids || []).flatMap(([k, n], i, all) => (k === id || k.startsWith(`${id}/`) ? [[n, all[i + 1]?.[1] ?? g.index.count]] : []));
/** Takes the index run [a, b] out of what a mesh draws; → what puts it back. */
export function takeOut(m, a, b) { const ix = m.geometry.index, kept = ix.array.slice(a, b); ix.array.fill(ix.array[a], a, b); ix.needsUpdate = true; return () => { ix.array.set(kept, a); ix.needsUpdate = true; }; }
/** The unit normal of a quad's corners [x, y, h]. */
export function normal(A, B, C, D) {
  const ux = C[0] - A[0], uy = C[1] - A[1], uz = C[2] - A[2], vx = D[0] - B[0], vy = D[1] - B[1], vz = D[2] - B[2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, L = Math.hypot(x, y, z) || 1;
  return [x / L, y / L, z / L];
}
