// A house that stands wholly on water is a raft or a stilt house, not told which: a plain deck under it, as the country layer's have (systems/tile-houses.js). Before, some 3,900 blocks of
// the scene squares stood bare in a river or the sea.
import { BufferGeometry, Float32BufferAttribute, MeshLambertMaterial } from "../../../vendor/three/three.module.js";

const RIM = 1, UP = 0.35, DEEP = 1.6; // m: the deck round the walls, over the house's foot, its thickness (down past the water's sheet)
let mat = null;
export const deckMat = () => (mat ??= new MeshLambertMaterial({ color: "#8d7a5f" })); // (shared, never disposed)
/** rows: houses [levels, height, x, y, …]; wet(x, y); foot(x, y): m, where a house's foot stands → [{x, y, z: top, c, s: the long side's way, l, w: half sides}] */
export function decksOf(rows, wet, foot) {
  const out = [];
  for (const r of rows) {
    let on = r.length > 7, x = 0, y = 0, L = 0, c = 1, s = 0; const n = (r.length - 2) >> 1;
    for (let i = 2; on && i + 1 < r.length; i += 2) { on = wet(r[i], r[i + 1]); x += r[i] / n; y += r[i + 1] / n; const j = i + 3 < r.length ? i + 2 : 2, dx = r[j] - r[i], dy = r[j + 1] - r[i + 1], d = Math.hypot(dx, dy); if (d > L) { L = d; c = dx / d; s = dy / d; } }
    if (!on || !wet(x, y)) continue;
    let a = Infinity, b = -Infinity, p = Infinity, q = -Infinity; for (let i = 2; i + 1 < r.length; i += 2) { const u = r[i] * c + r[i + 1] * s, v = r[i + 1] * c - r[i] * s; a = Math.min(a, u); b = Math.max(b, u); p = Math.min(p, v); q = Math.max(q, v); }
    const u = (a + b) / 2, v = (p + q) / 2; out.push({ x: u * c - v * s, y: u * s + v * c, z: foot(x, y) + UP, c, s, l: (b - a) / 2 + RIM, w: (q - p) / 2 + RIM });
  }
  return out;
}
/** Their boxes as one geometry (three space), no underside. */
export function decksGeo(list) {
  const P = [], N = [], I = [];
  for (const d of list) {
    const at = (u, v) => [d.x + u * d.l * d.c - v * d.w * d.s, d.y + u * d.l * d.s + v * d.w * d.c], K = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => at(u, v)), face = (q, n) => { const o = P.length / 3; for (const [x, y, z] of q) { P.push(x, z, -y); N.push(...n); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    face(K.map(([x, y]) => [x, y, d.z]), [0, 1, 0]);
    K.forEach((a, i) => { const b = K[(i + 1) % 4], D = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; face([[...a, d.z - DEEP], [...b, d.z - DEEP], [...b, d.z], [...a, d.z]], [(b[1] - a[1]) / D, 0, (b[0] - a[0]) / D]); });
  }
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(P, 3)); g.setAttribute("normal", new Float32BufferAttribute(N, 3)); g.setIndex(I); g.computeBoundingSphere(); return g;
}
