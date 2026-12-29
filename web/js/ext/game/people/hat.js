// A hat on a head: its size and place from the head itself, and which hair is under it. A hat is a shell seen from the middle of the head: in
// every direction its outermost surface, down to its rim; straps that hang from the rim are none of it. Read once for a hat, in its own frame.
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from "../../../vendor/three/three.module.js";

const N = 72, K = 45, LOW = -0.6, W = 4, a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), shells = new WeakMap(), clamp = (x, l, h) => Math.max(l, Math.min(h, x));
/** How much room (m) from the skin to the outside: a helmet has a lining, a cap lies on the hair. Not named: it sits as it is (a cone stands off the head). */
const ROOM = { hat_helmet: 0.016, hat_helmet_34: 0.016, hat_hard: 0.018, hat_fire: 0.016, hat_cap: 0.006, hat_police: 0.006, hat_csgt: 0.006, hat_military: 0.006, hat_militia: 0.006, hat_sunhat: 0.008 };
/** A hat pulled over the head: a cloth wound round the head is off under it. */
export const covers = (id) => id in ROOM;
const cell = (p) => { const l = Math.hypot(p.x, p.z), x = Math.floor((Math.atan2(p.x, p.z) / (2 * Math.PI) + 1) * N) % N, y = Math.floor(((Math.atan2(p.y, l) - LOW) / (Math.PI / 2 - LOW)) * K); return y < 0 ? -1 : Math.min(K - 1, y) * N + x; };

/** The shell of the hat mesh h (its own place on the older head: position, quaternion, scale): { o: from where it is seen, r: how far out in each direction (0: none), rim: its lowest row in each sector }. */
export function shell(h) {
  const g = h.geometry; if (shells.has(g)) return shells.get(g);
  const M = new Matrix4().compose(h.position, h.quaternion, h.scale), P = g.attributes.position, I = g.index?.array, n = I ? I.length : P.count, X = new Float32Array(P.count * 3), r = new Float32Array(N * K); let top = -9, z = 0, m = 0;
  for (let i = 0; i < P.count; i++) { a.fromBufferAttribute(P, i).applyMatrix4(M).toArray(X, i * 3); top = Math.max(top, a.y); } for (let i = 0; i < P.count; i++) if (X[i * 3 + 1] > top - 0.05) { z += X[i * 3 + 2]; m++; } const o = new Vector3(0, top - 0.115, z / m), at = (i, v) => v.fromArray(X, (I ? I[i] : i) * 3).sub(o);
  for (let t = 0; t < n; t += 3) { at(t, a); at(t + 1, b); at(t + 2, c); const q = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.006); b.sub(a); c.sub(a); for (let i = 0; i <= q; i++) for (let j = 0; j <= q - i; j++) { d.copy(a).addScaledVector(b, i / q).addScaledVector(c, j / q); const k = cell(d); if (k >= 0) r[k] = Math.max(r[k], d.length()); } }
  for (let turn = 0; turn < 2; turn++) { const was = r.slice(); for (let y = 0; y < K; y++) for (let x = 0; x < N; x++) { const L = []; for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const q = was[clamp(y + i, 0, K - 1) * N + ((x + j + N) % N)]; if (q) L.push(q); } L.sort((p, q) => p - q); if (L.length > 4) r[y * N + x] = Math.max(was[y * N + x], L[L.length >> 1]); } } // (a pinhole between two triangles, or a bit of lining alone in one, is no opening)
  const wide = (y, x) => r[y * N + x] * Math.cos(LOW + ((y + 0.5) / K) * (Math.PI / 2 - LOW)), low = Array.from({ length: N }, (_, x) => { let y = K - 4, w = 0; while (y > 0 && r[(y - 1) * N + x]) w = Math.max(w, wide(--y, x)); while (y < K - 4 && wide(y, x) < 0.85 * w) y++; return y; }), win = (L, f) => L.map((_, x) => f(...Array.from({ length: 2 * W + 1 }, (_, k) => L[(x + k - W + N) % N])));
  const s = { o, r, rim: win(win(low, Math.max), Math.min) }; shells.set(g, s); return s; // (where it is far from its widest it is a strap; so is a spike down narrower than nine sectors)
}
/** Whether p (the hat's frame) is under or in the hat, and how far (m) it stands out of it; -9: not under it. */
export const out = (S, p) => { const k = cell(d.copy(p).sub(S.o)); return k >= 0 && S.r[k] && Math.floor(k / N) >= S.rim[k % N] ? d.length() - S.r[k] : -9; };

/** The hat `id` (mesh h) on the head whose skin is pts ([x, y, z …] from the head's joint), as `fit` has it so far (the older head's frame → this one's) → the fit with which it sits: as small as goes over that head, its crown on the head's. */
export function sit(id, h, fit, pts) {
  const room = ROOM[id]; if (!room) return fit; const S = shell(h), to = new Matrix4().copy(fit).invert(), X = [], k0 = to.elements[5], step = Math.max(1, Math.floor(pts.length / 3 / 1600)) * 3; for (let i = 0; i < pts.length; i += step) X.push(new Vector3(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(to).sub(S.o));
  const p = new Vector3(), best = { k: 0 }, crown = Math.max(...X.map((q) => q.y)), ring = X.filter((q) => q.y > crown - 0.09 * k0).map((q) => q.z), mid = (Math.min(...ring) + Math.max(...ring)) / 2, up0 = S.r[K * N - 1] || S.r[(K - 2) * N];
  const tryAt = (k) => { let y = up0 - room * k * k0 - crown * k, z = -mid * k, free = -9; for (let turn = 0; turn < 9; turn++) { let up = 9, front = 9, back = 9, side = 9; for (const q of X) { p.set(q.x * k, q.y * k + y, q.z * k + z); const c = cell(p); if (c < 0 || !S.r[c] || Math.floor(c / N) < S.rim[c % N]) continue; const l = p.length(), f = S.r[c] - l; if (p.y > 0.8 * l) up = Math.min(up, f); else if (Math.abs(p.x) > Math.abs(p.z)) side = Math.min(side, f); else if (p.z > 0) front = Math.min(front, f); else back = Math.min(back, f); } free = Math.min(side, front, back); if (up === 9) { y += 0.01; continue; } const dy = up - room * k * k0, dz = front < 9 && back < 9 ? (front - back) / 2 : 0; if (turn === 8 || Math.abs(dy) + Math.abs(dz) < 0.0008) break; y += dy; z += dz; } return { k, y, z, free }; };
  let lo = 0.6, hi = 1.6; for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2, r = tryAt(k); if (r.free >= room * k * k0 - 0.0015) { lo = k; Object.assign(best, r); } else hi = k; }
  if (!best.k) return fit; // the head by k about S.o, moved by y, z, is in the hat: the hat goes the other way
  const T = (v) => new Matrix4().makeTranslation(v.x, v.y, v.z), G = T(S.o).multiply(T(new Vector3(0, best.y, best.z))).multiply(new Matrix4().makeScale(best.k, best.k, best.k)).multiply(T(S.o.clone().negate())).multiply(to); return G.invert();
}
/** Which points of geometry g are under the hat (S), as triangles left when those are gone; to: from g's points to the hat's frame; but: these stay. */
export function below(g, S, to, but) {
  const P = g.attributes.position, I = g.index.array, p = new Vector3(), J = [], under = Uint8Array.from({ length: P.count }, (_, i) => (!but(i) && out(S, p.fromBufferAttribute(P, i).applyMatrix4(to)) > -9 ? 1 : 0)); for (let t = 0; t < I.length; t += 3) if (!under[I[t]] && !under[I[t + 1]] && !under[I[t + 2]]) J.push(I[t], I[t + 1], I[t + 2]);
  const r = new BufferGeometry(); Object.assign(r.attributes, g.attributes); r.setIndex(new BufferAttribute(new I.constructor(J), 1)); return r;
}
const PRESSED = new WeakMap(), DONE = new WeakMap(); // place attribute → Map(key → the pressed one): every coat of paint shares it; geometry → Map(key → the whole of it)
/** Geometry g with what stands out of the hat pressed into it; key: the hat and where it sits. */
export function pressed(g, S, to, key) {
  if (!DONE.has(g)) { DONE.set(g, new Map()); g.addEventListener("dispose", () => { for (const x of DONE.get(g)?.values() || []) x.dispose(); DONE.delete(g); }); } const done = DONE.get(g); if (done.has(key)) return done.get(key);
  const P = g.attributes.position; if (!PRESSED.has(P)) PRESSED.set(P, new Map()); const known = PRESSED.get(P); let at = known.get(key);
  if (!at) { const back = new Matrix4().copy(to).invert(), p = new Vector3(), X = new Float32Array(P.count * 3), room = 0.004 * Math.cbrt(to.determinant()); for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i).applyMatrix4(to); const x = out(S, p); if (x > -room && x > -9) { p.sub(S.o); p.multiplyScalar((p.length() - x - room) / p.length()).add(S.o); p.applyMatrix4(back).toArray(X, i * 3); } else p.fromBufferAttribute(P, i).toArray(X, i * 3); } known.set(key, (at = new BufferAttribute(X, 3))); }
  const r = new BufferGeometry(); for (const k of ["morphAttributes", "morphTargetsRelative", "boundingSphere", "boundingBox", "userData", "groups"]) r[k] = g[k]; Object.assign(r.attributes, g.attributes); r.setAttribute("position", at); const [k0, kn] = g.attributes.tint?.khan || [0, 0], cloth = (i) => i >= k0 && i < k0 + kn; r.setIndex(kn ? new BufferAttribute(g.index.array.filter((_, t, I) => !cloth(I[t - (t % 3)])), 1) : g.index); done.set(key, r); return r; // (tint.khan: the points of its headcloth, street.js)
}
/** The far figure's hats (chars.js Character ch, its head bone): each at the place way(p, mesh) says (the older head's frame → the far head's), and what stands through it pressed in, as its hair is of one piece with it. way null: all as made. Asked again it does only what changed (another hat, another coat of paint). */
export function farHats(ch, head, way, tag = "") {
  const M = ch.mesh, was = ch.far, worn = ch.hatVisible ? ch.hat : null; if (way ? was && was.worn === worn && was.n === ch.propObjs.size && was.geo === M.geometry && was.tag === tag : !was) return;
  if (was?.whole && M.geometry === was.geo) M.geometry = was.whole; let whole = null;
  for (const [p, x] of ch.propObjs) if (!x.isSkinnedMesh && x.parent === head) {
    x.matrixAutoUpdate = !way; if (!way) continue; const F = way(p, x); x.matrix.compose(x.position, x.quaternion, x.scale).premultiply(F); x.matrixWorldNeedsUpdate = true;
    if (p === worn && ROOM[p]) { whole = M.geometry; M.geometry = pressed(whole, shell(x), F.clone().invert().multiply(M.skeleton.boneInverses[M.skeleton.bones.indexOf(head)]).multiply(M.bindMatrix), `${p}|${ch.id}|${tag}`); }
  }
  ch.far = way ? { worn, n: ch.propObjs.size, geo: M.geometry, whole, tag } : null;
}
