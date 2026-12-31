// Fewer triangles for a figure made by js/ext/game/people/figure.js make(): each part keeps some of its own points (meshoptimizer, MIT), so the
// near and the far version share one set of them. Edges where two parts meet and the lids, which must close on the eye, are kept whole.
import { CUTS } from "../../web/js/ext/game/people/cloth.js";
import { geometries, shape } from "../../web/js/ext/game/people/body.js";
import { head } from "../../web/js/ext/game/people/head.js";
import { STREET } from "../../web/js/ext/game/people/faces.js";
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

/** Every head of the street keeps the same points in the same order, so that one can wear another's face (js/ext/game/people/other.js): thinned once, where neither young nor old, broad nor narrow of LIKE loses its form. cut(g, normals) → (triangles, column of SHARE, far) → fewer. → [near, far, the points] */
const LIKE = ["w23", "w72", "m78", "m45", "b10"]; let same = null;
const alike = (D, cut) => { if (!same) { const G = LIKE.map((id) => { const B = shape(D, STREET.find((s) => s.id === id)); geometries(D, B); return head(D, B); }), n = G[0].attributes.position.count, w = 3 * G.length, A = new Float32Array(n * w); G.forEach((g, h) => { const N = g.attributes.normal; for (let i = 0; i < n * 3; i++) A[Math.floor(i / 3) * w + h * 3 + (i % 3)] = N.normalized ? N.array[i] / 32767 : N.array[i]; }); const c = cut(G[0], A), near = c(Uint32Array.from(G[0].index.array), 1, false); same = [near, c(near, 2, true), [...new Set(near)]]; } return same; };

/** made → the same with thinner parts; levels: which columns of SHARE, the first drawn near, the second (if any) as userData.far. */
export async function thin(made, levels) {
  await S.ready; const cutter = (kind, name, g, all) => {
    const n = g.attributes.position.count, P = g.attributes.position.array, N = g.attributes.normal, A = all || new Float32Array(n * 3), w = A.length / n, lock = new Uint8Array(n), jo = g.attributes.fixj; if (!all) for (let i = 0; i < n * 3; i++) A[i] = N.normalized ? N.array[i] / 32767 : N.array[i];
    if (kind === "head" && jo) for (let i = 0; i < n; i++) if (jo.array[i * 4] + 4 * jo.array[i * 4 + 1] === 8 && Math.hypot(...[0, 1, 2].map((k) => g.attributes.fix0.array[i * 4 + k])) * 2e-5 > 0.0012) lock[i] = 1; /* (what moves more than 1.2 mm when the eye shuts) */ const row = g.userData.hemrow; if (row) for (const v of row) lock[v] = 1;
    return (from, to, far) => { const t = SHARE[kind === "wear" ? name : kind][to]; if (from.length / 3 <= t) return from; if (kind === "hair") return strands(from, P, t); let e = 0.5, I = from; const L = far ? lock.map((x, i) => (row ? x : 0)) : lock; [I] = S.simplifyWithAttributes(from, P, 3, A, w, Array(w).fill(1.2 / w), L, t * 3, e, kind === "skin" || kind === "head" ? ["LockBorder"] : far ? ["Permissive", "Prune"] : []); return I; };
  };
  for (const [kind, name, g] of made.parts) { if (kind === "over") continue; // (stiff pieces are thin already, and their maps would slip)
    const full = Uint32Array.from(g.index.array); let near, far;
    if (kind === "head" && levels[0] === 1) { const seen = new Set(full), on = (I) => { const o = []; for (let t = 0; t < I.length; t += 3) if (seen.has(I[t]) || seen.has(I[t + 1]) || seen.has(I[t + 2])) o.push(I[t], I[t + 1], I[t + 2]); return Uint32Array.from(o); }, [a, b, all] = alike(made.mover.D, (h, A) => cutter(kind, name, h, A)); near = on(a); far = levels[1] && on(b); g.userData.all = all; } /* (what lies under clothes is left out of each one's own triangles) */
    else { const cut = cutter(kind, name, g); near = cut(full, levels[0], false); far = levels[1] && cut(near, levels[1], true); }
    g.setIndex(new BufferAttribute(near, 1)); if (far) g.userData.far = far; console.log(kind, name, full.length / 3, near.length / 3, (far?.length || 0) / 3);
  } return made;
}
