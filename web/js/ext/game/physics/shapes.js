// Bodies cut from the models' own points, so a new model needs no shape of its own. Pure.

/** The points of P that lie outermost in n directions spread over the sphere and along the axes (a hull needs no others). */
export function outer(P, n = 40) {
  const out = new Set();
  for (let i = 0; i < n + 6; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = i < n ? [Math.cos(a) * r, y, Math.sin(a) * r] : [0, 1, 2].map((c) => (c === (i - n) >> 1 ? 1 - 2 * (i & 1) : 0)); let b = null, m = -Infinity;
    for (const p of P) { const k = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (k > m) { m = k; b = p; } }
    if (b) out.add(b);
  }
  return [...out];
}
/** The box round points P: {min, max}. */
export const boxed = (P) => ({ min: [0, 1, 2].map((c) => P.reduce((m, p) => Math.min(m, p[c]), Infinity)), max: [0, 1, 2].map((c) => P.reduce((m, p) => Math.max(m, p[c]), -Infinity)) });
/** A thing of points P as one body: the hull of its outermost points; a sheet or a rod, which has none: its box. */
export function hullParts(P) {
  const { min, max } = boxed(P), half = min.map((v, i) => (max[i] - v) / 2);
  return Math.min(...half) < 0.03 ? [{ box: half.map((v) => Math.max(0.015, v)), at: min.map((v, i) => v + half[i]) }] : [{ hull: outer(P) }];
}
const LIES = [-1, 1].flatMap((s) => [65, 72, 80, 90].flatMap((a) => [-15, -8, 0, 8, 15].map((b) => [s * Math.sin(a / 57.3) * Math.cos(b / 57.3), Math.cos(a / 57.3) * Math.cos(b / 57.3), Math.sin(b / 57.3)]))); // the ways up of one that lies, in its own frame
/** What of P would stand in the road when it lies, past the hulls (a bicycle's stand, a wide footrest, a folded stand): a small ball each. Not in the hull: that grows over the empty space beside it, and two that lay on one another came apart. */
function stubs(P, parts) {
  const H = parts.flatMap((p) => p.hull || []), low = (L, d) => { let m = Infinity, w = null; for (const p of L) { const k = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (k < m) { m = k; w = p; } } return [m, w]; }, out = [];
  const far = LIES.map((d) => [d, low(P, d), low(H, d)[0]]);
  for (let n = 0; n < 6; n++) { let w = null, most = 0.015; for (const [d, [m, p], h] of far) { const by = Math.min(h, ...out.map((o) => o.at[0] * d[0] + o.at[1] * d[1] + o.at[2] * d[2] - o.ball)) - m; if (by > most) { most = by; w = [p, d]; } } if (!w) break; out.push({ ball: 0.015, at: w[0].map((v, i) => v + w[1][i] * 0.015) }); }
  return out;
}
/** Up to where a two-wheeler H m high, its grips at y = grip, is handlebar: what stands higher at its sides are the mirrors, which come off (world/veh_damage.js). One of 60 without mirrors, 0.1 m over its grips at most (with: 0.16 and more), has nothing to lose: half its handlebar went. */
export const barTop = (H, grip) => (H - (grip ?? 1.02) < 0.127 ? Infinity : Math.max(H * 0.81, grip == null ? 0 : grip + 0.04));
/** A parked two-wheeler of points P ([x across, y up, z to the front], metres): its wheels, body, handlebar and the
 *  foot of its side stand, on the left (+x), `foot` m out, which carries it at `lean` (rad). bar: half the handlebar (m).
 *  foot null: it is on its way down, the stand up, the front end a part of its own. → {parts, up: how far its own zero stands over the ground then}. */
export function bikeParts(P, { foot, lean, bar, grip }) {
  const cut = (f) => P.filter(f), z0 = Math.min(...P.map((p) => p[2])), z1 = Math.max(...P.map((p) => p[2])), H = Math.max(...P.map((p) => p[1])), top = Math.min(foot == null ? Math.max(1.02, barTop(H, grip)) : 1.02, H); // (the grips are about a metre up; the mirrors over them turn in at a touch and carry nothing. On one that lies the grip carries it: up to where the mirrors come off, world/veh_damage.js)
  const low = P.filter((p) => p[1] < 0.03 && Math.abs(p[0]) < 0.1), mid = (z0 + z1) / 2, axle = (s) => { const w = low.filter((p) => (p[2] - mid) * s > 0.2).map((p) => p[2]); return w.length ? (Math.min(...w) + Math.max(...w)) / 2 : mid + s * 0.6; };
  const parts = [1, -1].map((s) => ({ hull: outer(cut((p) => Math.abs(p[0]) < 0.07 && Math.abs(p[2] - axle(s)) < 0.37 && p[1] < 0.6 && Math.hypot(p[1] - 0.29, p[2] - axle(s)) < (p[1] > 0.3 ? 0.37 : 0.32)), 28) })); // (with the mudguard over the tyre: without it one walked 5 cm into its front)
  parts.push({ hull: outer(cut((p) => p[1] > 0.12 && (p[1] < 0.88 || foot == null && p[1] < 1.05 && p[2] < 0) && Math.abs(p[0]) < 0.3 && p[2] < axle(1) - 0.1), foot == null ? 160 : 40) }); // (one that lies rests on its footrests, levers and a racing bicycle's high saddle: finer, or they are missed)
  parts.push({ hull: outer(cut((p) => p[1] > top - 0.32 && p[1] <= top && p[2] > 0).map(([x, y, z]) => [Math.max(-bar, Math.min(bar, x)), y, z]), 28) });
  const front = cut((p) => p[1] > 0.3 && p[1] <= top - 0.25 && Math.abs(p[0]) < 0.3 && p[2] > axle(1) - 0.4); // (the leg shield, the fork and the lamp between the body and the bars: two that lay on one another went through there)
  const c = Math.cos(lean), s = Math.sin(lean), low0 = Math.min(...parts.slice(0, 2).flatMap((p) => p.hull.map(([x, y]) => y * c - x * s))); // (the tyres' lowest point as it leans)
  parts.push({ ball: 0.025, at: [foot, (low0 + 0.025 + foot * s) / c, 0.05] });
  if (foot == null) { parts.pop(); if (front.length > 3) parts.push({ hull: outer(front, 28) }); } // (knocked over: its stand is up)
  if (foot == null) parts.push(...stubs(cut((p) => p[1] < 0.9), parts));
  return { parts: parts.filter((p) => !p.hull || p.hull.length > 3), up: -low0 };
}
/** A two-wheeler of the traffic as who falls meets it, L x W x H m (BODY), its wheels on the ground at 0, its front +z: wheels, engine and saddle, shield, bars; before the saddle its footwell or its frame, low (measured on the parked models). */
export function rideParts(L, W, H, light = false) {
  const l = L / 2, wheel = (s) => ({ box: [light ? 0.025 : 0.045, 0.29, 0.29], at: [0, 0.3, s * (l - 0.33)] }), bars = { box: [W / 2, 0.05, 0.05], at: [0, H - 0.05, 0.1 * L] };
  if (light) return [wheel(1), wheel(-1), { box: [0.03, 0.2, 0.3], at: [0, 0.5, 0] }, { box: [0.07, 0.04, 0.12], at: [0, 0.82, -0.12 * L] }, bars];
  return [wheel(1), wheel(-1), { box: [0.19, 0.12, 0.29 * L], at: [0, 0.32, -0.14 * L] }, { box: [0.13, 0.17, 0.22 * L], at: [0, 0.6, -0.24 * L] }, { box: [0.15, 0.32, 0.05 * L], at: [0, 0.6, 0.13 * L] }, bars];
}
/** The turn of a model about its own axis to the front that leans it `lean` rad to the left (+x), as a quaternion. */
export const leaned = (lean) => [0, 0, Math.sin(-lean / 2), Math.cos(lean / 2)];
/** A small thing of the street w × h × d m (measured/loose.js), its foot at 0: {parts, com}. */
/** What a thing covers of the ground, seen from above in its own frame: [centre x, z, half x, half z] of all its parts. */
export function footOf(parts) {
  const b = [1e9, 1e9, -1e9, -1e9]; for (const { box, hull, at: [x, , z] = [0, 0, 0] } of parts) for (const [u, , v] of hull || [[-box[0], 0, -box[2]], [box[0], 0, box[2]]]) { b[0] = Math.min(b[0], x + u); b[1] = Math.min(b[1], z + v); b[2] = Math.max(b[2], x + u); b[3] = Math.max(b[3], z + v); }
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, (b[2] - b[0]) / 2, (b[3] - b[1]) / 2];
}
export function thingParts({ kind, w, h, d, z0 = 0.4 }) {
  if (kind === "parasol") { // (a foot, a pole, the cloth: a low cone)
    const R = w / 2, y = h - 0.42, ring = (r, q) => Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * r, q, Math.sin((i * Math.PI) / 4) * r]);
    return { parts: [{ box: [0.22, 0.05, 0.22], at: [0, 0.05, 0] }, { box: [0.03, h / 2 - 0.05, 0.03], at: [0, h / 2, 0] }, { hull: [...ring(R * 0.95, y - 0.05), ...ring(R * 0.5, y + 0.18), [0, h, 0]] }], com: [0, 0.35, 0] };
  }
  if (kind === "board") { // (a plate on two legs with feet)
    const l = w / 2 - 0.06; return { parts: [{ box: [w / 2, (h - z0) / 2, 0.02], at: [0, (h + z0) / 2, 0] }, ...[-l, l].flatMap((x) => [{ box: [0.02, z0 / 2, 0.02], at: [x, z0 / 2, 0] }, { box: [0.02, 0.02, d / 2], at: [x, 0.02, 0] }])], com: [0, h * 0.45, 0] };
  }
  if (kind === "aboard") return { parts: [{ hull: [-w / 2, w / 2].flatMap((x) => [[x, 0, d / 2], [x, 0, -d / 2], [x, h, 0.02], [x, h, -0.02]]) }], com: [0, h * 0.4, 0] };
  if (kind === "cone") return { parts: [{ box: [w / 2, 0.015, d / 2], at: [0, 0.015, 0] }, { hull: [...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * 0.16, 0.03, Math.sin((i * Math.PI) / 4) * 0.16]), [0.03, h, 0], [-0.03, h, 0.02], [0, h, -0.03]] }], com: [0, h * 0.25, 0] };
  if (kind === "planter") return { parts: [{ box: [w * 0.45, h * 0.18, d * 0.45], at: [0, h * 0.18, 0] }, { box: [w * 0.2, h * 0.25, d * 0.2], at: [0, h * 0.6, 0] }], com: [0, h * 0.2, 0] }; // (the pot, what grows in it)
  if (kind === "bin") return { parts: [{ box: [w * 0.42, h / 2, d * 0.42], at: [0, h / 2, 0] }], com: [0, h * 0.45, 0] };
  if (kind === "crate") return { parts: [{ box: [w / 2, h / 2, d / 2], at: [0, h / 2, 0] }], com: [0, h * 0.45, 0] };
  const e = 0.025, l = w * 0.4 - e / 2; // (a stool, a low table: a top on four legs)
  return { parts: [{ box: [w / 2, 0.025, d / 2], at: [0, h - 0.025, 0] }, ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ box: [e, h / 2 - 0.03, e], at: [a * l, h / 2 - 0.025, b * l] }))], com: [0, h * 0.7, 0] };
}
/** Boxes [x0, z0, x1, z1] (in cells) that cover the set cells of an n × n raster, those of one value together: runs, then equal runs of the rows below. */
export function cover(n, on) {
  const used = new Uint8Array(n * n), out = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (!on[j * n + i] || used[j * n + i]) continue;
    const v = on[j * n + i]; let w = 1, h = 1; while (i + w < n && on[j * n + i + w] === v && !used[j * n + i + w]) w++;
    const row = (k) => { for (let a = i; a < i + w; a++) if (on[k * n + a] !== v || used[k * n + a]) return false; return true; };
    while (j + h < n && row(j + h)) h++;
    for (let k = j; k < j + h; k++) used.fill(1, k * n + i, k * n + i + w);
    out.push([i, j, i + w, j + h]);
  }
  return out;
}
