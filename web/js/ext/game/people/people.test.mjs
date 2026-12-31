// node web/js/ext/game/people/people.test.mjs [-v] [part of a body's name] — one body data, any build, any movement: ten extreme bodies
// go through every gait, and the drawn skin itself is measured. Limits below; one failure = not done.
// Ordinarily one body walks and runs for a second (under a minute); ALL=1, or a body's name, measures it all (an hour and more: only when bodies, clothes or movements change).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Triangle, Vector3 } from "../../../vendor/three/three.module.js";
import { geometries, BODY, loadBody, shape } from "./body.js";
import { settle } from "./cloth.js";
import { loadMoves, Mover } from "./move.js";

const file = (n) => new Response(readFileSync(new URL(`../../../../assets/game/people/${n}`, import.meta.url)));
export const BODIES = {
  "nam cao gầy": { sex: "m", age: 25, height: 184, build: -1 }, "nam cao mập": { sex: "m", age: 30, height: 184, build: 1 }, "nam thấp gầy": { sex: "m", age: 25, height: 154, build: -1 }, "nam thấp mập": { sex: "m", age: 30, height: 154, build: 1 },
  "nữ cao gầy": { sex: "f", age: 25, height: 172, build: -1 }, "nữ cao mập": { sex: "f", age: 30, height: 172, build: 1 }, "nữ thấp gầy": { sex: "f", age: 25, height: 144, build: -1 }, "nữ thấp mập": { sex: "f", age: 30, height: 144, build: 1 },
  "cụ bà": { sex: "f", age: 76, height: 149 }, "trẻ em": { sex: "m", age: 9, height: 130 }, "nam trung bình": { sex: "m", height: 169 }, "nữ trung bình": { sex: "f", height: 156.4 },
  "nam khác": { sex: "m", height: 172, build: 0.5, clips: { walk: "walk_m2" } }, "nữ khác": { sex: "f", height: 160, build: 0.5, clips: { walk: "walk_m2" } }, // (the second man's walk)
  "trẻ 5 tuổi": { sex: "f", age: 5, height: 108 }, "áo thun nam": { sex: "m", height: 169, wear: ["trousers", "tee"] }, "áo thun bà mập": { sex: "f", age: 45, height: 154, build: 1, wear: ["trousers", "tee"] },
  "sơ mi": { sex: "m", age: 40, height: 168, build: 0.3, wear: ["trousers", "shirt"] }, "áo dài": { sex: "f", height: 157, wear: ["aodai"] },
  "áo bà ba": { sex: "f", age: 52, height: 152, build: 0.2, cut: "wide", wear: ["trousers", "baba"] }, "áo khoác": { sex: "m", age: 29, height: 168, build: 0.55, wear: ["trousers", "jacket"] }, "đồng phục trẻ": { sex: "m", age: 10, height: 134, wear: ["trousers", "pupil"] }, "áo blouse": { sex: "f", age: 24, height: 158, build: 0.55, wear: ["trousers", "coat"] },
};
export const LIMIT = { slide: 20, sink: 3, float: 12, cut: 5, legs: 5, knee: 1.6, poke: 5, jerk: 1.25, fast: 1.25 }; // mm a step, mm, mm, mm, mm, times the recording's own fastest bend, mm (soft parts pressed together may give 5 mm), and for elbow, wrist and knuckles seen from the chest: jerk and speed against the recording's own (motion.py holds the loop's seam to the raw recording)

export const ALL = !!process.env.ALL;
const tri = new Triangle(), pt = new Vector3(), cp = new Vector3();
/** How deep the points `ids` lie inside the triangles T (mm), looked at along x towards `dir`. */
function depth(X, ids, T, dir) {
  const c = 0.03, G = new Map(); for (const t of T) { const [i, j, k] = t, y0 = Math.floor(Math.min(X[i + 1], X[j + 1], X[k + 1]) / c), y1 = Math.floor(Math.max(X[i + 1], X[j + 1], X[k + 1]) / c), z0 = Math.floor(Math.min(X[i + 2], X[j + 2], X[k + 2]) / c), z1 = Math.floor(Math.max(X[i + 2], X[j + 2], X[k + 2]) / c); for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) { const q = y * 4096 + z; G.has(q) ? G.get(q).push(t) : G.set(q, [t]); } }
  let worst = 0; for (const p of ids) {
    const px = X[p], py = X[p + 1] + 1e-5, pz = X[p + 2] + 1.3e-5; let w = 0; for (const [i, j, k] of G.get(Math.floor(py / c) * 4096 + Math.floor(pz / c)) || []) {
      const ay = X[i + 1] - py, az = X[i + 2] - pz, by = X[j + 1] - py, bz = X[j + 2] - pz, cy = X[k + 1] - py, cz = X[k + 2] - pz, u = by * cz - bz * cy, v = cy * az - cz * ay, s = ay * bz - az * by; if (!((u > 0 && v > 0 && s > 0) || (u < 0 && v < 0 && s < 0))) continue;
      const x = (u * X[i] + v * X[j] + s * X[k]) / (u + v + s); if ((x - px) * dir > 0) w += u > 0 ? 1 : -1; }
    if (w) { let d = 9; pt.fromArray(X, p); for (const [i, j, k] of T) { if (Math.abs(X[i] - px) + Math.abs(X[i + 1] - py) + Math.abs(X[i + 2] - pz) > 0.15) continue; tri.a.fromArray(X, i); tri.b.fromArray(X, j); tri.c.fromArray(X, k); d = Math.min(d, tri.closestPointToPoint(pt, cp).distanceTo(pt)); } if (d < 1 && d * 1000 > worst) { worst = d * 1000; depth.at = p / 3; } }
  } return worst;
}

/** The arms, 60 pictures a second, against the bare recording on the same skeleton: a correction from picture to picture shows as jerk. */
export function armMotion(D, M, spec, gait, k) {
  const I = D.bone, B = shape(D, spec), J = ["forearm_L", "hand_L", "middle_1_L", "forearm_R", "hand_R", "middle_1_R"].map((n) => I[n]), go = (bare) => {
    const m = new Mover(D, M, B, { clips: spec.clips }), v = m.natural(gait) * k, inv = m.W[0].clone(), P = []; if (bare) for (const f of ["arms", "open", "rhythm"]) m[f] = () => {}; for (let i = 0; i < 90; i++) m.update(1 / 60, v);
    for (let i = 0; i < 240; i++) { m.update(1 / 60, v); inv.copy(m.W[I.spine3]).invert(); P.push(J.map((b) => m.P[b].clone().sub(m.P[I.spine3]).applyQuaternion(inv))); }
    return J.map((_, j) => { let fast = 0, jerk = 0; for (let i = 2; i < P.length - 2; i++) { const p = (n) => P[i + n][j], q = Math.hypot(...["x", "y", "z"].map((a) => (p(2)[a] - 2 * p(1)[a] + 2 * p(-1)[a] - p(-2)[a]) * 108000)); fast = Math.max(fast, p(1).distanceTo(p(-1)) * 30); jerk = Math.max(jerk, q); } return { fast, jerk }; }); };
  const a = go(false), b = go(true), o = { jerk: 0, fast: 0 }; a.forEach((x, j) => { o.jerk = Math.max(o.jerk, x.jerk / Math.max(b[j].jerk, 150)); /* (m/s³: the recording is calm since motion.py calm(), three to five times less than it was; a share of next to nothing says nothing) */ o.fast = Math.max(o.fast, x.fast / b[j].fast); }); return o;
}

/** kg/m² of a body: its volume at 1010 kg/m³. */
export const bmi = (D, B) => { const V = B.V; let v = 0; for (let t = 0; t < D.index.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => D.src[D.index[t + k]] * 3); v += V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) - V[a + 1] * (V[b] * V[c + 2] - V[b + 2] * V[c]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c]); } return ((Math.abs(v) / 6) * 1010) / B.H ** 2; };

export function measure(D, M, spec, speed, secs = 3) {
  const B = shape(D, spec), m = new Mover(D, M, B, { clips: spec.clips }), g = geometries(D, B), I = (settle(D, B, m, g), D.bone), nb = D.nb, left = (i) => B.V[i * 3] > 0, dom = (i) => D.bones[D.ji[i * 4]][0], ARM = /upperarm|elbow|forearm|hand|thumb|index|middle|ring|pinky/, LEG = /thigh|knee|shin|foot|toes/;
  const arm = [], legL = [], sole = []; for (let i = 0; i < nb; i++) { const n = dom(i), W = D.jw[i * 4]; if (/forearm|hand|thumb|index|middle|ring|pinky/.test(n) && left(i)) arm.push(i * 3); if (/thigh|knee|shin/.test(n) && left(i) && B.V[i * 3 + 1] < 0.72 * B.J.thigh_L.y) legL.push(i * 3); if (/foot|toes/.test(n) && B.V[i * 3 + 1] < 0.03 * B.H) sole.push(i); }
  const trunk = [], legR = []; for (let t = 0; t < D.index.length; t += 3) { const v = [0, 1, 2].map((k) => D.src[D.index[t + k]]), n = v.map(dom); if (!n.some((x) => ARM.test(x))) trunk.push(v.map((i) => i * 3)); if (!n.some((x) => ARM.test(x)) && !(v.some(left))) legR.push(v.map((i) => i * 3)); }
  const all = []; for (let t = 0; t < D.index.length; t += 3) { const v = [0, 1, 2].map((k) => D.src[D.index[t + k]] * 3); if (Math.max(...v) < nb * 3) all.push(v); } const near = (X, p) => all.filter(([i, j, k]) => { const y = X[p + 1], z = X[p + 2]; return Math.min(X[i + 1], X[j + 1], X[k + 1]) <= y + 0.0001 && Math.max(X[i + 1], X[j + 1], X[k + 1]) >= y - 0.0001 && Math.min(X[i + 2], X[j + 2], X[k + 2]) <= z + 0.0001 && Math.max(X[i + 2], X[j + 2], X[k + 2]) >= z - 0.0001 || [i, j, k].some((v) => Math.abs(X[v] - X[p]) + Math.abs(X[v + 1] - y) + Math.abs(X[v + 2] - z) < 0.05); });
  const drawn = new Float32Array(nb * 3); D.src.forEach((v, i) => drawn.set(g.skin.attributes.position.array.subarray(i * 3, i * 3 + 3), v * 3));
  const bare = (G) => { const P = G.attributes.position.array, o = []; for (let v = 0; v < P.length / 3; v++) { let best = 9, at = 0; for (let i = 0; i < nb; i++) { const q = (drawn[i * 3] - P[v * 3]) ** 2 + (drawn[i * 3 + 1] - P[v * 3 + 1]) ** 2 + (drawn[i * 3 + 2] - P[v * 3 + 2]) ** 2; if (q < best) { best = q; at = i; } } if (!g.hidden(at)) o.push(v); } return o; };
  const o = { slide: 0, sink: 0, float: 0, cut: 0, legs: 0, knee: 0, poke: 0, drop: 0, open: 0, hang: 0 }, dt = 1 / 60, X = new Float32Array(nb * 3); let old = null, kn = null, N = 0, f0 = m.pos.z;
  for (let i = 0; i < 180; i++) m.update(dt, speed); f0 = m.pos.z; let slid = 0, steps = 0, was = [];
  for (let i = 0; i < secs * 60; i++) {
    m.update(dt, speed); m.skin(B.V, D.ji, D.jw, null, X, [D.fix, D.fixj, D.fixb]); let s = 0, k = 0, lo = 9; for (const v of sole) { const y = X[v * 3 + 1]; lo = Math.min(lo, y); if (old && y < 0.004 && old[v * 3 + 1] < 0.004) { s += Math.hypot(X[v * 3] - old[v * 3], X[v * 3 + 2] - old[v * 3 + 2]); k++; } }
    if (k > 3) slid += (s / k) * 1000; m.feet.forEach((f, j) => { if (f.on && was[j] === false) steps++; was[j] = f.on; }); o.sink = Math.max(o.sink, -lo * 1000); if (m.feet.some((f) => f.on)) o.float = Math.max(o.float, lo * 1000);
    if (i % 4 === 0) { { const c = depth(X, arm, trunk, -1); if (c > o.cut) { o.cut = c; o.where = dom(depth.at); } } o.legs = Math.max(o.legs, depth(X, legL, legR, -1)); }
    if (i % 12 === 0) for (const [n, G] of g.wear) { // cloth inside the skin, wherever skin is drawn beside it
      const cl = m.skin(G.attributes.position.array, G.attributes.skinIndex.array, G.attributes.skinWeight.array, null, undefined, G.userData.fix), Xs = m.skin(drawn, D.ji, D.jw, null, undefined, [D.fix, D.fixj, D.fixb]), Z = new Float32Array(Xs.length + cl.length); Z.set(Xs); Z.set(cl, Xs.length);
      for (const v of (G.near ||= bare(G))) { const q = depth(Z, [Xs.length + v * 3], near(Z, Xs.length + v * 3), 1); if (q > 1) { o.poke = Math.max(o.poke, q); if (process.env.POKE) console.log(n, v, q.toFixed(1), i); } }
    }
    const K = m.feet.map((f) => 2 * Math.acos(Math.min(1, Math.abs(m.L[f.knee].w)))); if (kn) K.forEach((v, j) => { const w = (Math.abs(v - kn[j]) / dt) * 57.3; if (w > o.knee) { o.knee = w; o.at = `${(m.phase + j / 2).toFixed(2)}`; } }); kn = K; o.drop = Math.max(o.drop, m.drop * 1000); o.open = Math.max(o.open, m.opened * 57.3); old = X.slice();
  }
  o.slide = slid / Math.max(1, steps); o.speed = (m.pos.z - f0) / secs; o.gait = m.gait; const own = (n) => { const c = M.clips[m.set[n]], j = M.joints.indexOf("shin_L"), N2 = M.joints.length, A = (i) => 2 * Math.acos(Math.min(1, Math.abs(c.q[((i % c.n) * N2 + j) * 4 + 3]) / 32767)); let x = 0; for (let i = 0; i < c.n; i++) x = Math.max(x, Math.abs(A(i + 1) - A(i)) * 60 * 57.3); return x; }; o.deg = o.knee; o.knee /= speed ? 1 : 1e9; o.knee /= (m.run > 0.5 ? own("run") : own("walk")) * m.k * Math.max(1, m.rate); return o;
}

if (process.argv[1]?.endsWith("people.test.mjs")) {
  const D = await loadBody(BODY.map(file)), M = await loadMoves(file("moves.bin.gz")), bad = [], verbose = process.argv.includes("-v"), only = process.argv.slice(2).find((a) => a !== "-v");
  for (const [x, hs] of [["f", [145, 170]], ["m", [155, 185]]]) for (const age of [20, 75]) for (const h of hs) for (const b of [16, 22, 32]) { const got = bmi(D, shape(D, { sex: x, age, height: h, bmi: b })); assert.ok(Math.abs(got - b) < 1.25, `${x} ${age} ${h} cm asked for ${b} kg/m², has ${got.toFixed(1)}`); }
  for (const [sex, height, want] of [["m", 169, 0.313], ["f", 156, 0.307], ["m", 158, 0.313]]) { const { J, H } = shape(D, { sex, age: height === 158 ? 72 : 24, height }), up = J.upperarm_L.distanceTo(J.forearm_L), fore = J.forearm_L.distanceTo(J.hand_L); assert.ok(Math.abs((up + fore) / H - want) < 0.004 && fore < up, `${sex} ${height}: arm ${((up + fore) / H).toFixed(3)} of the height, forearm ${(fore / up).toFixed(2)} of the upper arm`); }
  // standing: the shoulders' breadth; ear, shoulder, hip and knee over one line 0 to 4.5 cm before the ankles, the knees nearly straight; an old man stoops, his weight over the same place
  for (const [sex, age, height] of [["m", 24, 169], ["f", 24, 156], ["m", 10, 134], ["m", 72, 160]]) {
    const B = shape(D, { sex, age, height }), m = new Mover(D, M, B), I = D.bone, P = m.P, H = B.H, z = (n) => (P[I[`${n}_L`]].z + P[I[`${n}_R`]].z) / 2, old = age > 60; for (let i = 0; i < 30; i++) m.update(1 / 30, 0);
    const wide = B.J.upperarm_L.distanceTo(B.J.upperarm_R) / H, a = z("foot"), off = ["shin", "thigh", "upperarm"].map((n) => (z(n) - a) / H), knee = 57.3 * P[I.shin_L].clone().sub(P[I.thigh_L]).angleTo(P[I.foot_L].clone().sub(P[I.shin_L])), head = (P[I.head].z - z("upperarm")) / H;
    assert.ok(wide < 0.212 && off.every((v) => v > 0 && v < 0.028) && knee < (old ? 13 : 6) && head < (old ? 0.035 : 0.018), `${sex} ${age} stands ${off.map((v) => v.toFixed(3))}, head ${head.toFixed(3)} before the shoulders, knees ${knee.toFixed(1)}°, shoulders ${wide.toFixed(3)}`);
  }
  // put aside in one picture (walkers.js `around`): the feet come along, the hips stay up (1 m drew them 78 cm down)
  for (const v of [0, 0.6, 1.2]) for (const jump of [0.2, 0.5, 1, 1.4]) { const m = new Mover(D, M, shape(D, { sex: "m", height: 169 })), y = () => m.P[D.bone.hips].y; for (let i = 0; i < 60; i++) m.update(1 / 30, v); const was = y(); let low = 0; for (let i = 0; i < 180; i++) { if (i % 45 === 0) m.pos.x += jump; m.update(1 / 30, v); low = Math.max(low, was - y()); } assert.ok(low < 0.06, `${v} m/s, put ${jump} m aside: the hips ${(low * 100).toFixed(0)} cm lower`); }
  for (const [n, c] of Object.entries(M.clips)) for (const j of ["foot_L", "foot_R"]) { const nj = M.joints.length, k = M.joints.indexOf(j); for (let i = 0; i < c.n; i++) { const q = c.q.slice((i * nj + k) * 4, (i * nj + k) * 4 + 4), a = 2 * Math.acos(Math.min(1, Math.abs(q[3]) / Math.hypot(...q))) * 57.3; assert.ok(a < 60, `${n}: ${j} turned ${a.toFixed(0)} degrees against the shin`); } } // (a foot that pointed straight down was turned about once)
  for (const [n, s] of Object.entries(BODIES).filter(([n]) => (only ? n.includes(only) : ALL || n === "nam trung bình"))) { let i = 0; for (const g of [0, 0.5, 1, 1.5, 0.6, 1.0]) { if (++i !== 3 && i !== 6 && !ALL && !only) continue;
    const B = shape(D, s), k = i < 5 ? "walk" : "run", v = new Mover(D, M, B, { clips: s.clips }).natural(k) * g, o = { ...measure(D, M, s, v, ALL || only ? 3 : 1), ...(g ? armMotion(D, M, s, k, g) : {}) }; if (verbose) console.log(n.padEnd(15), `${o.speed.toFixed(2)} m/s`, Object.entries(o).filter(([k]) => k !== "speed").map(([k, x]) => `${k} ${x.toFixed?.(1) ?? x}`).join("  "));
    for (const [k, x] of Object.entries(LIMIT)) if (o[k] > x) bad.push(`${n} ${o.speed.toFixed(2)} m/s: ${k} ${o[k].toFixed(1)} > ${x}`);
  } }
  assert.equal(bad.length, 0, "\n" + bad.join("\n")); console.log("people ok:", ALL ? `${Object.keys(BODIES).length} bodies` : only || "one body (ALL=1: all of them)");
}
