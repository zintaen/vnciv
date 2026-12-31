// How far a person's joints go: one table for every body, every clip, seat, blend and fall. Degrees from standing upright with the arms hanging.
// [C] CDC, Normal Joint Range of Motion Study (Soucie et al., Haemophilia 2010), the published means for women and men of 20-44, the larger of the two:
//     archive.cdc.gov/www_cdc_gov/ncbddd/jointrom. A mean is not a border, half of all people go past it: SPREAD is added (our estimate).
// [E] our own estimate: the study measured five joints in eleven movements, nothing of neck, back, wrist, or of side and twist.
//     The shoulder's back, in, behind, twist and raised are such estimates, measured on nobody: back 60 and twist in 70 are the round figures clinics commonly use for a healthy shoulder (from memory, no page read);
//     behind 34 was then set so that a man of middle build gets his palm about as high up his back as clinics call usual, near the seventh vertebra of the chest (reach.test.mjs prints it).
// fore/back: about the line from side to side; out/in: away from the body's middle or towards it; twist [in, out] about the limb itself.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";

export const SPREAD = 12;
export const LIMITS = {
  spine: { up: true, fore: 85, back: 30, out: 35, in: 35, twist: [-45, 45] }, // [E] (all of the back above the hips in one joint)
  neck: { up: true, fore: 35, back: 40, out: 30, in: 30, twist: [-50, 50] }, // [E] (with the head's joint: 80 to a side)
  head: { up: true, fore: 50, back: 55, out: 40, in: 40, twist: [-80, 80] }, // [E]
  upperarm: { high: true, fore: 172, back: 60, out: 175, in: 50, behind: 34, twist: [-70, 95], raised: 25 }, // fore [C], the others [E]; raised: so much further in it turns once it is lifted (60 to 120 degrees); high: round() below, its fore and out are the bones' own end
  forearm: { hinge: true, fore: 150, back: 5, out: 12, in: 12, twist: [-82, 91] }, // bend, straight, palm down and up [C]; the carrying angle [E]
  hand: { fore: 25, back: 40, out: 85, in: 80, twist: [-15, 15] }, // [E] a hanging hand has its palm to the thigh: in is the palm bent to the forearm, out the back of the hand (as with the body's weight on it), fore to the thumb, back to the little finger
  thigh: { fore: 134, back: 18, out: 50, in: 30, twist: [-45, 50] }, // fore, back [C]
  shin: { hinge: true, fore: 2, back: 142, out: 6, in: 6, twist: [-15, 15] }, // the knee: never forward [C]
  foot: { fore: 35, back: 62, out: 25, in: 25, twist: [-25, 25] }, // toes down [C]; toes up 14 [C] lying free, 35 [E] under the body's own weight in a squat
};
// By age, the same study's means (the larger of women's and men's), [until this age, hip back, hip fore, knee back, knee fore, toes up lying free, toes down, arm up, elbow fore, elbow back, palm down, palm up]. Its oldest are 69; for older people no number was found, so they have the row of 45-69.
const AGES = [[8, 28, 141, 153, 5, 25, 67, 179, 153, 7, 85, 94], [19, 21, 135, 142, 2, 17, 57, 172, 150, 6, 81, 90], [44, 18, 134, 142, 2, 14, 62, 172, 150, 5, 82, 91], [999, 17, 131, 138, 1, 12, 57, 168, 148, 4, 81, 87]], TABLES = new Map();
/** The table for somebody of so many years. What the study did not measure goes with what it did: the mean of its five joints against 20-44. */
export function limitsAt(age = 30) {
  const i = AGES.findIndex((x) => age <= x[0]); if (AGES[i][0] === 44) return LIMITS; if (TABLES.has(i)) return TABLES.get(i); const [, hb, hf, kb, kf, up, down, arm, ef, eb, pd, pu] = AGES[i], g = [2, 3, 6, 7, 8].reduce((t, k) => t + AGES[i][k] / AGES[2][k], 0) / 5, L = structuredClone(LIMITS);
  for (const [k, l] of Object.entries(L)) for (const w in l) if (typeof l[w] === "number" && !/^(raised|fore)$/.test(w) || (w === "fore" && l.up)) l[w] *= g; else if (w === "twist") l[w] = l[w].map((x) => x * g);
  Object.assign(L.thigh, { back: hb, fore: hf }); Object.assign(L.shin, { back: kb, fore: kf }); Object.assign(L.foot, { back: down, fore: (LIMITS.foot.fore * up) / 14 }); L.upperarm.fore = arm; Object.assign(L.forearm, { fore: ef, back: eb, twist: [-pd, pu] }); TABLES.set(i, L); return L;
}
export const JOINTS = Object.entries(LIMITS).flatMap(([k, l]) => (l.up ? [[k, k, 1]] : [[k + "_L", k, 1], [k + "_R", k, -1]]));
let play = SPREAD; const D = 180 / Math.PI, q = new Quaternion(), v = new Vector3();
const HARD = { shin: "fore", forearm: "back" }, wide = (k, way, x) => (HARD[k] === way ? x : x + play); // (what no sound joint does gets no spread)

/** A joint's turn in the table's words, degrees: [about the side-to-side line, + fore; sideways, + out; twist, + outwards]. */
export function bend(rot, up, s, o = [0, 0, 0]) {
  v.set(0, up ? 1 : -1, 0).applyQuaternion(rot); const y = up ? v.y : -v.y, a = Math.atan2(Math.hypot(v.x, v.z), y), n = Math.hypot(v.x, v.z), k = n > 1e-9 ? (a * D) / n : 0;
  o[0] = v.z * k; o[1] = v.x * k * s; const t = Math.atan2(rot.y, rot.w) * 2; o[2] = (Math.atan2(Math.sin(t), Math.cos(t))) * D * s; return o;
}

/** Past SOFT of the way to its end a joint goes on ever slower and never beyond: no jump where the end begins. */
export const SOFT = 0.93;
const ease = (r) => (r <= SOFT ? r : SOFT + (1 - SOFT) * (1 - Math.exp((SOFT - r) / (1 - SOFT))));
const x = [0, 0, 0], q2 = new Quaternion(), Y = new Vector3(0, 1, 0), turn = (a) => ((a % 360) + 540) % 360 - 180;

/** The shoulder's ends, each a side it may not lean to further than so many degrees: [which way, how far, from what height it opens, where it is open]. Straight up there is no in or back; behind the back and across it opens last. [E] */
const ENDS = [[-90, "in", 90, 150], [-180, "back", 110, 165], [-135, "behind", 135, 178]];
/** Brings a shoulder's swing x within ENDS: below LOW (degrees from hanging) by lifting it less, above by going round to where there is room, at its own height. Returns by how many degrees it was past; changes x only if asked (k). */
const LOW = 115; function round(x, a, L, k) {
  const room = ([, w, l, h], a) => { const e = Math.min(1, Math.max(0, (a - l) / (h - l))), r = L[w] + play; return r + (180 - r) * e * e * (3 - 2 * e); }; let z = Math.atan2(x[1], x[0]) * D; if (z > 45) z -= 360; // (0 ahead, -90 across the chest, -180 behind, -270 to the side)
  if (a < LOW) { const far = (a) => Math.max(...ENDS.map((E) => (a * Math.cos((z - E[0]) / D)) / room(E, a))), r = far(a); if (r <= SOFT) return 0; if (k) { let m = ease(r) / r; for (let i = 0; i < 8; i++) { const e = far(a * m); if (e > ease(r) + 1e-4) m *= ease(r) / e; } x[0] *= m; x[1] *= m; } return r > 1 ? a * (1 - 1 / r) : 0; }
  const G = []; for (const E of ENDS) { const r = room(E, a), h = a > r ? Math.acos(r / a) * D : 0; if (h) G.push([E[0] - h, E[0] + h]); } G.sort((p, q) => p[0] - q[0]); const U = []; for (const g of G) { const u = U.at(-1); if (u && g[0] <= u[1]) u[1] = Math.max(u[1], g[1]); else U.push(g); }
  let g = -Infinity, to = 0, s = 1; for (const [l, h] of U) { const p = Math.min(z - l, h - z); if (p > g) { g = p; [to, s] = z - l < h - z ? [l, -1] : [h, 1]; } } if (g <= -5) return 0;
  const n = (to + s * 5 * Math.exp((-g - 5) / 5)) / D; if (k) { x[0] = a * Math.cos(n); x[1] = a * Math.sin(n); } return Math.max(0, g);
}

/** The last step of every pose (chars.js update): each joint of J (joints()) brought within its end. undo: takes [bone, its turn before]; told(joint, past swing, past twist, turn): only counts then, nothing moves; told() begins a figure's frame.
 *  more: degrees past the published means; for every pose SPREAD (nobody is stopped who could be natural), 0 for what an average person reaches (reach.js).
 *  The palm's turn is the forearm's: skeletons that turn it in the hand's joint are asked for both together. A bent elbow or knee that points aside is an upper arm or thigh turned about itself, so it is their twist that is asked. */
export function within(J, undo, told, more = SPREAD, dt = 0) {
  if (!told && dt > 0) return smooth(J, undo, more, dt);
  pass(J, undo, told, more); if (told) return;
  // (a limb brought within its ends changes what of the next one's bend is its own: again until nothing moves; three times are enough for any pose, limits.test.mjs)
  for (let k = 0, n = undo.length; k < 2 && n; k++) { const next = []; pass(J, next, undefined, more); n = next.length; for (const u of next) if (!undo.some((w) => w[0] === u[0])) undo.push(u); }
}
function pass(J, undo, told, more) { told?.(); play = more; own.fill(NaN);
  for (const [b, n, k, s, B = LIMITS] of J) {
    const L = B[k], up = PARENT[k], P = up && own[(UPS[k] << 1) + (s > 0)]; bend(b.quaternion, L.up, s, x); if (k === "hand") byPalm(x, x[2]); let [f, o, t] = x, r = 0, m = 1, d = 0, e = 0, past = 0;
    if (L.high) { past = round(x, Math.hypot(f, o), L, !told); [f, o] = x; }
    else if (L.hinge && Number.isFinite(P)) { // a: the bend, z: where it points off the joint's own way, d: the part of it that is the limb above turned
      const a = Math.hypot(f, o), z = turn(Math.atan2(o, f) * D - (L.back > L.fore ? 180 : 0)), side = Math.abs(a * Math.sin(z / D)), free = 0.5 * (L.out + play); d = side > free ? z - Math.sign(z) * Math.asin(free / a) * D : 0; e = d ? over(P + d, B[up].twist) : 0; const z2 = z - d + (L.back > L.fore ? 180 : 0); f = a * Math.cos(z2 / D); o = a * Math.sin(z2 / D); }
    const lift = L.high ? Math.min(1, Math.max(0, (Math.hypot(f, o) - 60) / 60)) : 0, T = k === "hand" ? B.forearm.twist : lift ? [L.twist[0] - lift * L.raised, L.twist[1]] : L.twist, w = t - d + (k === "hand" ? P || 0 : 0); if (IDS[k] !== undefined) own[(IDS[k] << 1) + (s > 0)] = L.hinge ? t - d : t;
    if (!L.high) { r = Math.hypot(f / wide(k, f > 0 ? "fore" : "back", f > 0 ? L.fore : L.back), o / wide(k, o > 0 ? "out" : "in", o > 0 ? L.out : L.in)); if (r > SOFT) m = ease(r) / r; if (r > 1) past = Math.hypot(f, o) * (1 - 1 / r); }
    const c = over(w, T);
    if (told) { const y = Math.max(0, w - T[1] - play, T[0] - play - w), y2 = d ? Math.max(0, P + d - B[up].twist[1] - play, B[up].twist[0] - play - P - d) : 0; if (past > 0 || y > 0 || y2 > 0) told(n, past, Math.max(y, y2), x); continue; }
    if (m === 1 && !c && !e && !(L.high && (x[0] !== f || x[1] !== o || past))) { if (!L.high) continue; bend(b.quaternion, L.up, s, y3); if (k === "hand") byPalm(y3, y3[2]); if (Math.abs(y3[0] - f) + Math.abs(y3[1] - o) < 1e-9) continue; }
    undo.push([b, b.quaternion.clone()]); const g = k === "hand" ? (t - c) / D : (d - e) / D, F = f * m, O = o * m, f2 = (F * Math.cos(g) - O * Math.sin(g)) / D, o2 = ((F * Math.sin(g) + O * Math.cos(g)) * s) / D, a = Math.hypot(f2, o2), h = a > 1e-9 ? Math.sin(a / 2) / a : 0;
    q2.set(L.up ? f2 * h : -f2 * h, 0, L.up ? -o2 * h : o2 * h, Math.cos(a / 2)); b.quaternion.copy(q2).multiply(q.setFromAxisAngle(Y, ((t - e - c) * s) / D)); if (L.hinge) own[(IDS[k] << 1) + (s > 0)] -= c; // (the swing, then the turn about itself)
  }
}
/** The same from picture to picture: a joint turned more than half round past its range has its nearest end now on this side, now on the other. Where the end jumps so, the joint goes after it from where it was drawn, never faster than PACE in all, until it is there (fading only the jump at PACE, the arm's own turn came on top: a hand went 41 cm in a thirtieth of a second); for the rest it follows its pose at once. */
const PACE = 400, HELD = 10; // degrees a second, degrees [E]
function smooth(J, undo, more, dt) {
  const was = (J.was ||= J.map(() => ({ pose: new Quaternion(), end: new Quaternion(), out: new Quaternion(), back: false, held: false, seen: false }))), may = (PACE / D) * dt; let any = false; for (let i = 0; i < J.length; i++) was[i].pose.copy(J[i][0].quaternion);
  within(J, undo, undefined, more);
  for (let i = 0; i < J.length; i++) { const b = J[i][0].quaternion, w = was[i], held = w.pose.angleTo(b) * D > HELD;
    if (w.seen && (held || w.held) && w.end.angleTo(b) > may + HELD / D) w.back = true;
    w.end.copy(b); w.held = held; w.seen = true; if (!w.back) continue; const far = w.out.angleTo(b); if (far > may) { b.copy(q2.copy(w.out).slerp(b, may / far)); any = true; } else w.back = false; }
  if (any) within(J, [], undefined, more); // (on its way a joint may be a little past its end)
  for (let i = 0; i < J.length; i++) { const b = J[i][0], w = was[i]; if (any && !b.quaternion.equals(w.pose) && !undo.some((u) => u[0] === b)) undo.push([b, w.pose.clone()]); w.out.copy(b.quaternion); }
}
/** A wrist bends the way the palm looks, and the palm's turn may lie in the same joint: fore and out as the turned hand has them. */
export function byPalm(x, t) { const c = Math.cos(t / D), n = Math.sin(t / D), f = x[0]; x[0] = f * c + x[1] * n; x[1] = x[1] * c - f * n; }
const PARENT = { forearm: "upperarm", shin: "thigh", hand: "forearm" }, y3 = [0, 0, 0], IDS = { upperarm: 0, thigh: 1, forearm: 2, shin: 3 }, UPS = { forearm: 0, shin: 1, hand: 2 }, own = new Float64Array(8);
/** By how much a twist w has to go back to be within T, softly. */
const over = (w, T) => { const l = (w > 0 ? T[1] : -T[0]) + play, u = Math.abs(w) / l; return u > SOFT ? w * (1 - ease(u) / u) : 0; };
/** The joints there are under o: [bone, name, row, side, table (o.userData.limits, else 20-44)], the forearm before its hand. */
export const joints = (o) => JOINTS.map(([n, k, s]) => [o.getObjectByName(n), n, k, s, o.userData.limits]).filter(([b]) => b);

/** The p for which the squares of cost(p) (a list) add up to least, from p on: Levenberg and Marquardt, slopes by trial. step: the most a number moves at once. → [p, sum] */
export function least(cost, p, turns = 12, step = 10, d = 0.5) {
  const n = p.length, sq = (r) => r.reduce((x, y) => x + y * y, 0); let r = cost(p), F = sq(r), lam = 0.01; p = p.slice();
  for (let it = 0; it < turns; it++) {
    const J = p.map((_, i) => { const o = p.slice(); o[i] += d; const r2 = cost(o); return r2.map((x, k) => (x - r[k]) / d); }), H = J.map((x) => J.map((y) => x.reduce((t, v, k) => t + v * y[k], 0))), G = J.map((x) => -x.reduce((t, v, k) => t + v * r[k], 0)); let done = false;
    for (let tr = 0; tr < 8; tr++) {
      const M = H.map((h, i) => [...h.map((v, j) => (i === j ? v * (1 + lam) + 1e-6 : v)), G[i]]); for (let i = 0; i < n; i++) { let k = i; for (let j = i; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[k][i])) k = j; [M[i], M[k]] = [M[k], M[i]]; for (let j = 0; j < n; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let c = i; c <= n; c++) M[j][c] -= f * M[i][c]; } }
      const o = p.map((x, i) => x + Math.max(-step, Math.min(step, M[i][n] / M[i][i]))), r2 = cost(o), F2 = sq(r2); if (F2 < F) { done = F - F2 < 1e-4 * F; p = o; r = r2; F = F2; lam = Math.max(1e-6, lam / 5); break; } lam *= 6; if (tr === 7) done = true;
    } if (done) break;
  }
  return [p, F];
}
/** A pose that reaches its places but goes past a joint's end: pose(x) sets it with the body's other joints giving way by x (degrees, what each costs in price); the least of it that brings the joints J within, a few degrees to spare. pose may return what else is to be kept small (a list, about a degree each). from: the x of the picture before, to go on from. → x, all noughts when nothing was past. */
export function giveWay(J, price, pose, spare = 5, from = null) {
  const nought = price.map(() => 0), pasts = () => { const l = J.flatMap(() => [0, 0]), at = Object.fromEntries(J.map(([, n], i) => [n, i])); within(J, null, (n, a, t) => { if (n) { l[at[n] * 2] = a; l[at[n] * 2 + 1] = t; } }, SPREAD - spare); return l; };
  pose(nought); if (!pasts().some((x) => x > 0)) return nought; const [x] = least((x) => { const more = pose(x) || []; return [...pasts(), ...more, ...x.map((v, i) => v * price[i])]; }, from || nought); pose(x); return x;
}
