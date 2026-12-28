// Fewer triangles for a figure made by js/ext/game/people/figure.js make(): each part keeps some of its own points (meshoptimizer, MIT), so the
// near and the far version share one set of them. Edges where two parts meet and the lids, which must close on the eye, are kept whole.
import { CUTS } from "../../web/js/ext/game/people/cloth.js";
import { BufferAttribute } from "../../web/js/vendor/three/three.module.js";
import { MeshoptSimplifier as S } from "../../web/dev/vendor/meshoptimizer/simplifier.js";

// triangles by part: [player, street near, street far (from 12 m)]
const SHARE = { skin: [9000, 3000, 640], head: [19000, 8200, 1300], eye: [1872, 560, 96], shoes: [2000, 900, 200], hair: [11000, 6000, 1900], trousers: [6700, 2400, 900], shorts: [2900, 1400, 400], tee: [9000, 3400, 620], shirt: [9000, 4600, 1500], aodai: [9000, 4600, 800], suit: [6000, 6000, 6000] }; for (const n in CUTS) SHARE[n] ||= SHARE.shirt; SHARE.khan = [1200, 900, 240];

/** Hair is ribbons of two points a row (hair.js band): every lock stays and gives up the rows that bend it least; only when one step a lock is still too much, some locks go, evenly. */
export function strands(I, P, most) {
  const L = []; for (let t = 0; t < I.length; t += 6) { const l = L.at(-1); if (l && l.at(-1) === I[t]) l.push(I[t + 5]); else L.push([I[t], I[t + 5]]); }
  const mid = (v) => [0, 1, 2].map((k) => (P[v * 3 + k] + P[v * 3 + 3 + k]) / 2), all = [], worth = L.map((l) => { const C = l.map(mid), W = new Float64Array(l.length), cut = (a, b, top) => { if (b - a < 2) return; const d = C[b].map((x, k) => x - C[a][k]), dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1e-12; let far = -1, at = a + 1; for (let i = a + 1; i < b; i++) { const e = C[i].map((x, k) => x - C[a][k]), s = Math.max(0, Math.min(1, (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / dd)), q = Math.hypot(e[0] - s * d[0], e[1] - s * d[1], e[2] - s * d[2]); if (q > far) { far = q; at = i; } } W[at] = Math.min(far, top); all.push(W[at]); cut(a, at, W[at]); cut(at, b, W[at]); }; cut(0, l.length - 1, 9); return W; });
  const spare = Math.floor(most / 2) - L.length, least = spare >= all.length ? -1 : spare > 0 ? all.sort((a, b) => b - a)[spare] : 9, out = [];
  L.forEach((l, j) => { if (spare < 0 && Math.floor(((j + 1) * most) / 2 / L.length) === Math.floor((j * most) / 2 / L.length)) return; const k = l.filter((_, i) => !i || i === l.length - 1 || worth[j][i] > least); for (let i = 1; i < k.length; i++) { const a = k[i - 1], b = k[i]; out.push(a, a + 1, b + 1, a, b + 1, b); } }); return new I.constructor(out);
}

/** made → the same with thinner parts; levels: which columns of SHARE, the first drawn near, the second (if any) as userData.far. */
export async function thin(made, levels) {
  await S.ready; for (const [kind, name, g] of made.parts) { if (kind === "over") continue; // (stiff pieces are thin already, and their maps would slip)
   
    const n = g.attributes.position.count, P = g.attributes.position.array, N = g.attributes.normal, A = new Float32Array(n * 3), full = Uint32Array.from(g.index.array), lock = new Uint8Array(n), jo = g.attributes.fixj; for (let i = 0; i < n * 3; i++) A[i] = N.normalized ? N.array[i] / 32767 : N.array[i];
    if (kind === "head" && jo) for (let i = 0; i < n; i++) if (jo.array[i * 4] + 4 * jo.array[i * 4 + 1] === 8 && Math.hypot(...[0, 1, 2].map((k) => g.attributes.fix0.array[i * 4 + k])) * 2e-5 > 0.0012) lock[i] = 1; /* (what moves more than 1.2 mm when the eye shuts) */ const row = g.userData.hemrow; if (row) for (const v of row) lock[v] = 1;
    const cut = (from, to, far) => { const t = SHARE[kind === "wear" ? name : kind][to]; if (from.length / 3 <= t) return from; if (kind === "hair") return strands(from, P, t); let e = 0.5, I = from; const L = far ? lock.map((x, i) => (row ? x : 0)) : lock; [I] = S.simplifyWithAttributes(from, P, 3, A, 3, [0.4, 0.4, 0.4], L, t * 3, e, kind === "skin" || kind === "head" ? ["LockBorder"] : far ? ["Permissive", "Prune"] : []); return I; };
    const near = cut(full, levels[0], false); g.setIndex(new BufferAttribute(near, 1)); if (levels[1]) g.userData.far = cut(near, levels[1], true); console.log(kind, name, full.length / 3, near.length / 3, (g.userData.far?.length || 0) / 3, "lock", lock.reduce((a, b) => a + b, 0));
  } return made;
}
