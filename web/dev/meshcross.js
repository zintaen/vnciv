// Do two drawn models go through one another? Their triangles themselves, not the bodies of the physics: a check that asks
// the shapes it is meant to judge sees nothing (two scooters lay in one another, clip 64). Pure but for trianglesOf().

/** The triangles of what is drawn under o (three.js), in the scene's frame: Float64Array, nine numbers each. */
export function trianglesOf(o, V) {
  const out = [], v = new V(); let top = o; while (top.parent) top = top.parent; top.updateMatrixWorld?.(); /* (a figure takes its pose only when it is drawn: from its root on, then its bones, or the body of one picture ago is measured, 0.17 m behind at 5 m/s) */ o.updateMatrixWorld(true);
  o.traverseVisible((m) => {
    if (m.isSkinnedMesh) m.skeleton.update();
    const g = m.isMesh && m.geometry, P = g?.attributes?.position; if (!P || m.material?.transparent && m.material.opacity < 0.2) return;
    const I = g.index, a = g.drawRange.start, n = Math.min(I ? I.count : P.count, a + g.drawRange.count);
    for (let i = a; i + 2 < n; i += 3) for (let k = 0; k < 3; k++) { const j = I ? I.getX(i + k) : i + k; if (m.isSkinnedMesh) { v.fromBufferAttribute(P, j); m.applyBoneTransform(j, v); } else v.fromBufferAttribute(P, j); v.applyMatrix4(m.matrixWorld); out.push(v.x, v.y, v.z); }
  });
  return Float64Array.from(out);
}
/** The same of a figure m (SkinnedMesh), limb by limb → Map(name → triangles): an arm that lies under a wheel can only be judged by itself, all of the body is not lifted off for it. Fingers count as the hand, toes as the foot, all of a dress as "cloth". */
export function limbsOf(m, V) {
  const T = trianglesOf(m, V), g = m.geometry, I = g.index, S = g.attributes.skinIndex, W = g.attributes.skinWeight, a = g.drawRange.start, out = new Map();
  const name = m.skeleton.bones.map((b) => (/^flap/.test(b.name) ? "cloth" : b.name.replace(/^(thumb|index|middle|ring|pinky|little).*(_[LR])$/, "hand$2").replace(/^toes/, "foot")));
  for (let t = 0; t * 9 < T.length; t++) { const j = I ? I.getX(a + t * 3) : a + t * 3; let k = 0; for (let q = 1; q < 4; q++) if (W.getComponent(j, q) > W.getComponent(j, k)) k = q; const n = name[S.getComponent(j, k)], L = out.get(n) || out.set(n, []).get(n); for (let q = 0; q < 9; q++) L.push(T[t * 9 + q]); }
  return new Map([...out].map(([n, L]) => [n, Float64Array.from(L)]));
}
const box = (T, i) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let k = 0; k < 9; k++) { const c = k % 3; b[c] = Math.min(b[c], T[i + k]); b[c + 3] = Math.max(b[c + 3], T[i + k]); } return b; };
const all = (T) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let k = 0; k < T.length; k++) { const c = k % 3; b[c] = Math.min(b[c], T[k]); b[c + 3] = Math.max(b[c + 3], T[k]); } return b; };
const meet = (a, b) => a[0] <= b[3] && b[0] <= a[3] && a[1] <= b[4] && b[1] <= a[4] && a[2] <= b[5] && b[2] <= a[5];
/** How deep the edge p→q goes through triangle T[i]: the shorter of its two ends beyond the plane (m), 0: it misses it. */
function through(T, i, px, py, pz, qx, qy, qz) {
  const ax = T[i], ay = T[i + 1], az = T[i + 2], ux = T[i + 3] - ax, uy = T[i + 4] - ay, uz = T[i + 5] - az, vx = T[i + 6] - ax, vy = T[i + 7] - ay, vz = T[i + 8] - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz); if (l < 1e-10) return 0;
  const a = ((px - ax) * nx + (py - ay) * ny + (pz - az) * nz) / l, b = ((qx - ax) * nx + (qy - ay) * ny + (qz - az) * nz) / l; if (a * b >= 0) return 0;
  const t = a / (a - b), x = px + (qx - px) * t - ax, y = py + (qy - py) * t - ay, z = pz + (qz - pz) * t - az, uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, wu = x * ux + y * uy + z * uz, wv = x * vx + y * vy + z * vz, D = uu * vv - uv * uv; if (D < 1e-16) return 0;
  const s = (wu * vv - wv * uv) / D, r = (wv * uu - wu * uv) / D; return s < 0 || r < 0 || s + r > 1 ? 0 : Math.min(Math.abs(a), Math.abs(b));
}
/** A and B (trianglesOf) → {n: crossings, span: how far apart they lie (m), at}. Two that touch cross in a few places close together, one that lies in the other all along it: span is what counts. */
export function cross(A, B, cell = 0.08) {
  const none = { n: 0, span: 0, at: null }, a = all(A), b = all(B); if (!A.length || !B.length || !meet(a, b)) return none;
  const G = new Map(), key = (x, y, z) => x + 4096 * (y + 4096 * z), o = a.slice(0, 3), c = (v, k) => Math.max(0, Math.floor((v - o[k]) / cell));
  for (let i = 0; i < B.length; i += 9) { const q = box(B, i); if (!meet(a, q)) continue; for (let x = c(q[0], 0); x <= c(Math.min(q[3], a[3]), 0); x++) for (let y = c(q[1], 1); y <= c(Math.min(q[4], a[4]), 1); y++) for (let z = c(q[2], 2); z <= c(Math.min(q[5], a[5]), 2); z++) { const k = key(x, y, z), L = G.get(k); if (L) L.push(i); else G.set(k, [i]); } }
  let n = 0; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], seen = new Set();
  const edges = (T, i, U, j) => { for (let k = 0; k < 3; k++) { const p = i + k * 3, q = i + ((k + 1) % 3) * 3; if (through(U, j, T[p], T[p + 1], T[p + 2], T[q], T[q + 1], T[q + 2])) { n++; for (let e = 0; e < 3; e++) { const m = Math.max(Math.min(T[p + e], T[q + e]), Math.min(U[j + e], U[j + 3 + e], U[j + 6 + e])), M = Math.min(Math.max(T[p + e], T[q + e]), Math.max(U[j + e], U[j + 3 + e], U[j + 6 + e])), w = (m + M) / 2; lo[e] = Math.min(lo[e], w); hi[e] = Math.max(hi[e], w); } } } };
  for (let i = 0; i < A.length; i += 9) { const q = box(A, i); if (!meet(q, b)) continue; seen.clear();
    for (let x = c(q[0], 0); x <= c(q[3], 0); x++) for (let y = c(q[1], 1); y <= c(q[4], 1); y++) for (let z = c(q[2], 2); z <= c(q[5], 2); z++) for (const j of G.get(key(x, y, z)) || []) if (!seen.has(j)) { seen.add(j); edges(A, i, B, j); edges(B, j, A, i); } }
  return n ? { n, span: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), at: lo.map((v, k) => (v + hi[k]) / 2) } : none;
}
/** How far A must be moved, along the way that is shortest of `dirs`, until nothing of it crosses B any more (m): the depth. most: no farther than this. */
export function depthOf(A, B, most = 0.4, step = 0.01) {
  if (!cross(A, B).n) return 0; const near = (T, b) => { const w = [b[0] - most, b[1] - most, b[2] - most, b[3] + most, b[4] + most, b[5] + most], o = []; for (let i = 0; i < T.length; i += 9) if (meet(box(T, i), w)) for (let k = 0; k < 9; k++) o.push(T[i + k]); return Float64Array.from(o); }, a0 = all(A), b0 = all(B); A = near(A, b0); B = near(B, a0); // (only what can meet while A moves)
  const D = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7]], M = new Float64Array(A.length);
  for (let d = step; d <= most; d = d < 0.04 ? d + step : d * 1.4) for (const u of D) { for (let i = 0; i < A.length; i++) M[i] = A[i] + u[i % 3] * d; if (!cross(M, B).n) return d; }
  return most;
}
