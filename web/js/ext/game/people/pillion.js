// How the one behind sits on a motorbike: which hold (by who the two are, kept for the whole ride), where its hands lie, and a layer
// (chars.js Character.layer) that puts them there each picture: on the vehicle's own rail or saddle edge, on the body of the one in front as wide
// as that body is, on the own thighs. Everything is measured from the figures' and the vehicle's own meshes and skeletons, once per kind.
import { BoxGeometry, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { armJoints, curlFist, HAND_BONES, HOLD, solveArmWithin, solveLegIKWithPole, solveTwoBoneVectors } from "../pose.js";

/** The holds: what each hand has (the first is the left; `swap`: as often the other way round), how far the back leans forward (rad),
 * close: the breast on the back of the one in front; less: the hold for whom this one is out of reach; grip: how closed the hands are, 0 to 1. */
export const HOLDS = {
  rail: { hands: ["rail", "rail"], lean: 0, grip: 0.8, less: "edge" },
  waist: { hands: ["waist", "waist"], lean: 0.03, grip: 0.22, less: "thighs" },
  shoulders: { hands: ["shoulder", "shoulder"], lean: 0.02, grip: 0.3, less: "thighs" },
  round: { hands: ["round", "round"], lean: 0.05, grip: 0.1, close: true, less: "waist" },
  phone: { hands: ["rail", "phone"], lean: 0.02, grip: 0.8, swap: true, less: "phone_edge" },
  // where there is no rail in reach: a hand on the seat's end or the tail behind, leaning on it a little, the other on the thigh or with the phone
  edge: { hands: ["edge", "thigh"], lean: 0, grip: 0.1, swap: true, less: "thighs" },
  phone_edge: { hands: ["edge", "phone"], lean: 0, grip: 0.1, swap: true, less: "phone_thigh" },
  phone_thigh: { hands: ["thigh", "phone"], lean: 0.02, grip: 0.12, swap: true, less: "thighs" },
  thighs: { hands: ["thigh", "thigh"], lean: 0.02, grip: 0.12 },
};
/** How often each hold is seen, of a hundred, by who the two are. ponytail: an estimate by eye, not counted: count street photos when there is a detector for it. */
export const SHARES = {
  couple: { round: 40, waist: 28, rail: 11, thighs: 13, phone: 8 }, // man and woman, neither old nor a pupil: half of such pairs (COUPLES)
  others: { thighs: 34, rail: 31, phone: 17, waist: 10, shoulders: 8 }, // friends, colleagues, family
  elder: { waist: 38, rail: 28, thighs: 18, shoulders: 16 }, // one of the two is old
  child: { waist: 100 }, // the child holds on to who sits before it (its arms do not go round a grown-up)
  carer: { waist: 70, rail: 30 }, // who sits behind a child holds the child (not round it: its own arms are in the way)
  fare: { rail: 42, thighs: 34, phone: 24 }, // a passenger of a motorbike taxi
};
export const COUPLES = 0.5;

const h = (id, k) => { let x = Math.imul((id | 0) + 0x9e37 * (k + 1), 0x9e3779b1); x = Math.imul(x ^ (x >>> 15), 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
const sexOf = (s) => (/^f/.test(s.body) || s.body === "el" ? "f" : "m"), old = (s) => /^el/.test(s.body);
const PUPILS = new Set(["school_boy", "student_aodai"]); // (not grown up: never a couple)
/** How the two are to each other: back, front: characters' specs (chars.json) with their ids, id: of the ride. */
export function relation(back, front, id, fare = false) {
  if (back.role === "child") return "child";
  if (front.role === "child") return "carer";
  return fare ? "fare" : old(back) || old(front) ? "elder" : !PUPILS.has(back.id) && !PUPILS.has(front.id) && sexOf(back) !== sexOf(front) && h(id, 1) < COUPLES ? "couple" : "others";
}
/** The hold for this ride: always the same for the same id. */
export function holdFor(id, rel) { const t = Object.entries(SHARES[rel]); let r = h(id, 2) * t.reduce((s, [, w]) => s + w, 0); return t.find(([, w]) => (r -= w) < 0)?.[0] || t[0][0]; }

// --- measured once: a body's and a vehicle's sections ------------------------------------------------------------------------------------------
const V = () => new Vector3(), Q = () => new Quaternion(), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), SIDES = [["L", 1], ["R", -1]];
const a = V(), b = V(), c = V(), d = V(), e = V(), n = V(), pole = V(), q = Q(), q2 = Q(), m = new Matrix4(), AX = new Vector3(1, 0, 0), AY = new Vector3(0, 1, 0), AZ = new Vector3(0, 0, 1);
/** Where the plane axis = at cuts triangles T ([x, y, z] × 3 each): f(x, y, z) at both ends of every cut. */
function cut(T, axis, at, f) {
  for (let t = 0; t < T.length; t += 9) for (let k = 0; k < 3; k++) { const i = t + k * 3, j = t + ((k + 1) % 3) * 3, u = T[i + axis] - at, w = T[j + axis] - at; if (u < 0 === w < 0) continue; const s = u / (u - w); f(T[i] + (T[j] - T[i]) * s, T[i + 1] + (T[j + 1] - T[i + 1]) * s, T[i + 2] + (T[j + 2] - T[i + 2]) * s); }
}
/** The mesh's triangles that hang on bones like `of`, in the frame of the bone `at` as at rest. */
function part(ch, at, of) {
  const M = ch.mesh, g = M.geometry, P = g.attributes.position, J = g.attributes.skinIndex, W = g.attributes.skinWeight, S = M.skeleton, I = g.index, on = S.bones.map((x) => of.test(x.name)), T = [], N = I ? I.count : P.count; m.multiplyMatrices(S.boneInverses[S.bones.findIndex((x) => x.name === at)], M.bindMatrix);
  const mine = (i) => { let k = 0; for (let j = 1; j < 4; j++) if (W.getComponent(i, j) > W.getComponent(i, k)) k = j; return on[J.getComponent(i, k)]; };
  for (let t = 0; t < N; t += 3) { const v = [0, 1, 2].map((k) => (I ? I.getX(t + k) : t + k)); if (v.every(mine)) for (const i of v) { a.fromBufferAttribute(P, i).applyMatrix4(m); T.push(a.x, a.y, a.z); } }
  return T;
}
const EASE = 0.45, /* s: once on the seat, into the hold */ TIGHT = 0.004, /* m that an arm may be in somebody over what gives way (arms()): more, and it is not the hold for this body on this vehicle */ STEP = 0.04, LOW = -0.28, shapes = new Map(), rails = new Map(), settled = new Map();
/** A body: rows of the trunk [half its width, its back, its front] every STEP from LOW up, in the spine's frame; the top of the shoulders; how thick the thighs are above and beside their bone; the arm's half thickness. */
export function shapeOf(ch) {
  const key = `${ch.id}|${ch.lod}`; if (shapes.has(key)) return shapes.get(key);
  const T = part(ch, "spine", /^(hips|spine)/), rows = [], bone = (x) => ch.mesh.skeleton.bones.find((y) => y.name === x), joint = bone("upperarm_L").position, L = bone("shin_L").position.length();
  for (let y = LOW; y < 0.44; y += STEP) { const r = [0, 9, -9, []]; for (const k of [-0.01, 0.01]) cut(T, 1, y + k, (x, _, z) => { r[0] = Math.max(r[0], Math.abs(x)); r[1] = Math.min(r[1], z); r[2] = Math.max(r[2], z); r[3].push(x, z); }); rows.push(r[0] ? r : null); }
  for (let i = 0; i < rows.length; i++) rows[i] ||= rows.slice(0, i).findLast(Boolean) || rows.find(Boolean) || [0.15, -0.1, 0.1, []];
  let top = -9; cut(part(ch, "spine", /^spine/), 0, joint.x - 0.055, (_, y, z) => { if (Math.abs(z - joint.z) < 0.05) top = Math.max(top, y); });
  const th = [0, 0]; cut(part(ch, "thigh_L", /^thigh_L/), 1, -0.6 * L, (x, _, z) => { th[0] = Math.max(th[0], z); th[1] = Math.max(th[1], x); });
  let arm = 0; const fl = bone("hand_L").position.length(); cut(part(ch, "forearm_L", /^forearm_L/), 1, -0.5 * fl, (x) => { arm = Math.max(arm, Math.abs(x)); });
  const s = { rows, joint: joint.clone(), top: top > joint.y ? top : joint.y + 0.06 /* (a narrow person's shoulder hangs on the arm: what the cut finds then is her breast) */, thigh: [clamp(th[0] || 0.075, 0.05, 0.12), clamp(th[1] || 0.075, 0.05, 0.12)], arm: clamp(arm || 0.04, 0.025, 0.06) }; shapes.set(key, s); return s;
}
const row = (s, y) => s.rows[clamp(Math.round((y - LOW) / STEP), 0, s.rows.length - 1)];
/** The trunk's own surface in row r towards x, z (from its middle): how many times that way. */
function skin([, z0, z1, C], x, z) { const mid = (z0 + z1) / 2; let k = 0; for (let i = 0; i < C.length; i += 4) { const ax = C[i], az = C[i + 1] - mid, dx = C[i + 2] - ax, dz = C[i + 3] - C[i + 1], D = x * dz - z * dx; if (Math.abs(D) < 1e-12) continue; const t = (ax * dz - az * dx) / D, u = (ax * z - az * x) / D; if (u >= -0.01 && u <= 1.01) k = Math.max(k, t); } return k || 1; }
/** How deep (m) a ball of radius r round p (the spine's frame) is in the trunk. */
function deep(s, p, r) {
  if (p.y < LOW - 0.02 || p.y > 0.42) return 0; const [w, z0, z1] = row(s, p.y), A = w + r + 0.012 * clamp((p.y - 0.06) / 0.1, 0, 1) /* (below the armpits the cloth stands out 2 cm further than at rest once the arms go to the handlebar; 1 cm of it gives way) */, B = (z1 - z0) / 2 + r, k = Math.cbrt(Math.abs(p.x / A) ** 3 + Math.abs((p.z - (z0 + z1) / 2) / B) ** 3); /* (rounder than a box, fuller than an ellipse) */ return k < 1 ? (1 - k) * Math.min(A, B) : 0;
}
/** The same for the seat of who sits (the hips' frame): hips and, on ahead of them, the thighs. */
function lap(s, p, r) { if (Math.abs(p.y) > 0.13) return 0; const [w, z0, z1] = row(s, -0.16), A = Math.max(w, 0.095 + s.thigh[1]) + r, B = (z1 - z0) / 2 + r, k = Math.hypot(p.x / A, Math.min(0, p.z) / B); return k < 1 ? (1 - k) * Math.min(A, B) : 0; }
/** How deep a ball of radius r round p is in the rod x–y of half thickness w. */
function rod(p, r, x, y, w) { d.copy(y).sub(x); const u = clamp(e.copy(p).sub(x).dot(d) / d.lengthSq(), 0, 1); return Math.max(0, r + w - d.multiplyScalar(u).add(x).distanceTo(p)); }
/** The corners of the triangles round v's seat S (s: its place in the vehicle's frame, I: from the world into that), put into T. */
function corners(v, S, I, s, T) {
  v.object.traverse((o) => { if (!o.isMesh || o.isSkinnedMesh || !o.visible || /kickstand|steer|badge|plate/i.test(o.name)) return; for (let p = o; p; p = p.parent) if (p === S || p === v.seats.seat || /^_var/.test(p.name)) return; const P = o.geometry.attributes.position, X = o.geometry.index, N = X ? X.count : P.count, A = new Float32Array(P.count * 3); m.multiplyMatrices(I, o.matrixWorld);
    for (let i = 0; i < P.count; i++) a.fromBufferAttribute(P, i).applyMatrix4(m).toArray(A, i * 3);
    for (let t = 0; t < N; t += 3) { const [i, j, k] = [0, 1, 2].map((q) => 3 * (X ? X.getX(t + q) : t + q)), lo = (x) => Math.min(A[i + x], A[j + x], A[k + x]), hi = (x) => Math.max(A[i + x], A[j + x], A[k + x]); if (hi(1) > s.y - 0.55 && lo(1) < s.y + 0.25 && hi(2) > s.z - 0.5 && lo(2) < s.z + 0.5) for (const q of [i, j, k]) T.push(A[q], A[q + 1], A[q + 2]); }
  });
}
/** The vehicle's outer edge beside and behind the seat: z (m from the seat, back is −) → [x, y] in the vehicle's frame, or null: a rail where there is one, else the saddle's own edge; top(z, x): how high what one can lay a hand on is there, or null. */
export function railOf(v) {
  const key = v.catalogId || v.spec?.id, S = v.seats.seat2; if (key && rails.has(key)) return rails.get(key);
  const T = [], I = new Matrix4(); v.object.updateMatrixWorld(true); I.copy(v.object.matrixWorld).invert(); const s = S.getWorldPosition(V()).applyMatrix4(I);
  corners(v, S, I, s, T); // (on its own: what is kept below for every vehicle of this make must not hold this one, nor its city)
  const edge = (z, lo, hi) => { let w = 0, C = []; cut(T, 2, s.z + z, (x, y) => { if (y > s.y + lo && y < s.y + hi && Math.abs(x) < 0.3) { C.push([Math.abs(x), y]); w = Math.max(w, Math.abs(x)); } }); C = C.filter(([x]) => x > w - 0.012); return w ? [w, Math.max(...C.map((p) => p[1]))] : null; };
  const W = new Map(), lines = (z) => { const k = `${z}|l`; if (!W.has(k)) { const L = []; cut(T, 2, s.z + z / 100, (x, y) => L.push(x, y)); W.set(k, L); } return W.get(k); }, top = (z, x) => { const L = lines(Math.round(z * 100)); let y = -9; for (let i = 0; i + 3 < L.length; i += 4) { const [ax, ay, bx, by] = [L[i], L[i + 1], L[i + 2], L[i + 3]]; if ((ax - x) * (bx - x) <= 0) y = Math.max(y, Math.abs(bx - ax) < 1e-6 ? Math.max(ay, by) : ay + ((by - ay) * (x - ax)) / (bx - ax)); } return y > s.y - 0.12 && y < s.y + 0.2 ? y : null; };
  const R = { seat: s, top, at: (z, sx) => { // the uppermost lip on that side, outwards from the middle: a grab rail or, without one, the saddle's or the tail's own edge
    const k = `${Math.round(z * 100)}|${sx}`; if (!W.has(k)) { let x = 0.02, y = top(z, sx * x); while (y != null && x < 0.26) { const n = top(z, sx * (x + 0.01)); if (n == null || y - n > 0.018) break; x += 0.01; y = n; } W.set(k, y != null && x > 0.03 ? [x + 0.005, y] : edge(z, -0.075, 0.07)); } return W.get(k); }, wide: (z, y) => { const k = `${Math.round(z * 50)}|${Math.round(y * 25)}`; if (!W.has(k)) W.set(k, edge(Math.round(z * 50) / 50, Math.round(y * 25) / 25 - s.y - 0.05, Math.round(y * 25) / 25 - s.y + 0.05)?.[0] || 0); return W.get(k); } }; if (key) rails.set(key, R); return R;
}

// --- the layer ---------------------------------------------------------------------------------------------------------------------------------
const BONES = ["spine", "head", ...["L", "R"].flatMap((s) => ["thigh", "shin", "foot", "upperarm", "forearm", "hand"].map((x) => `${x}_${s}`)), ...HAND_BONES];
/** The hand's turn: its fingers along f, its palm to the side p. */
function handQ(sx, f, p, o) { const y = c.copy(f).normalize().negate(), x = d.copy(p).addScaledVector(y, -p.dot(y)).normalize().multiplyScalar(-sx), z = e.crossVectors(x, y); return o.setFromRotationMatrix(m.makeBasis(x, y, z)); }
/** How open a hand lies on what it holds (a fist's fingers went 3 cm into who was held). */
const FLAT = { waist: 0.5, round: 0.45, shoulder: 0.75, thigh: 0.8 }, lifts = new Map(), lying = (w) => w in FLAT;
const drawn = (ch) => (ch.near && !ch.near.off ? "n" : "f");
/** The cloth (or, hand: a name's end, that hand) of a figure as it is drawn, near or far: corners of triangles, or points, in the scene. */
export function surface(ch, hand = null) {
  const N = ch.near && !ch.near.off ? ch.near : null, out = [], v = V(), arm = hand ? new RegExp(`^(hand|\\w+_\\d)_${hand}$`) : /forearm|hand|_\d_/, take = (g, names, at) => { const { skinIndex: J, skinWeight: W } = g.attributes, I = g.index.array, on = (i) => { let w = 0, all = 0; for (let k = 0; k < 4; k++) { const x = W.getComponent(i, k); all += x; if (arm.test(names[J.getComponent(i, k)])) w += x; } return w > (hand ? 0.8 : 0.3) * all; };
    if (hand) { for (const i of new Set(I)) if (on(i)) out.push(at(i, V())); } else for (let t = 0; t < I.length; t += 3) if (!on(I[t]) && !on(I[t + 1]) && !on(I[t + 2])) for (let k = 0; k < 3; k++) out.push(at(I[t + k], V())); };
  if (N) { N.pose(); for (const x of N.fig.meshes) if (x.userData.kind === (hand ? "skin" : "wear")) { const g = x.userData.near || x.geometry, A = g.attributes, X = N.m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, g.userData.fix || null); take(g, N.m.D.bones.map((b) => b[0]), (i, o) => o.fromArray(X, i * 3)); } }
  else { const M = ch.mesh; M.skeleton.update(); take(M.geometry, M.skeleton.bones.map((b) => b.name), (i, o) => M.applyBoneTransform(i, o.fromBufferAttribute(M.geometry.attributes.position, i)).applyMatrix4(M.matrixWorld)); }
  return out;
}
/** How much farther out (m, along `out`) the hand has to be to lie on the cloth T: at nine of ten of its points it is not in it. */
function clear(P, T, out) {
  const x = V().set(0.31, 0.77, -0.55).cross(out).normalize(), y = V().crossVectors(out, x), o = P[0], at = (p) => { v3.copy(p).sub(o); return [v3.dot(x), v3.dot(y), v3.dot(out)]; }, H = P.map(at), h0 = Math.min(...H.map((q) => q[2])), F = [], need = [];
  for (let t = 0; t < T.length; t += 3) { if (T[t].distanceToSquared(o) > 0.09) continue; const [p, q, r] = [at(T[t]), at(T[t + 1]), at(T[t + 2])], D = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); if (D > 1e-9 && Math.max(p[2], q[2], r[2]) > h0 - 0.12 && Math.min(p[2], q[2], r[2]) < h0 + 0.14) F.push([p, q, r, D]); } // (what faces the hand)
  for (const [a0, b0, c0] of H) { let top = -9; for (const [p, q, r, D] of F) { const u = ((a0 - p[0]) * (r[1] - p[1]) - (b0 - p[1]) * (r[0] - p[0])) / D, w = ((q[0] - p[0]) * (b0 - p[1]) - (q[1] - p[1]) * (a0 - p[0])) / D; if (u >= 0 && w >= 0 && u + w <= 1) top = Math.max(top, p[2] + (q[2] - p[2]) * u + (r[2] - p[2]) * w); } if (top > -9) need.push(top - c0); }
  return need.length > 8 ? need.sort((p, q) => p - q)[Math.floor(need.length * 0.9)] : 0;
}
/** Not two such measurements closer together than this (ms): a street full of new riders would stand still for them. */
export const PACE = { ms: 120, last: 0 };
const v3 = V(), SHRUG = 0.36; // rad about the breastbone
const BALL = [-0.6, 0, 0.5, 1].flatMap((u) => [...Array(14).keys()].map((k) => [u, (k * Math.PI) / 7]));
let phone = null;
const phoneMesh = () => { phone ||= [new BoxGeometry(0.009, 0.152, 0.073), new MeshStandardMaterial({ color: 0x17191d, roughness: 0.25, metalness: 0.1 })]; const o = new Mesh(...phone); o.castShadow = true; o.name = "_pillion_phone"; return o; };

/**
 * ch sits on v's seat2 (mounted there) behind the figure `front` (on `seat`, or the child between the two), dz: where on the seat. Sets ch.layer; before ch.update set
 * ch.layer.st = {dt, bank: rad the bike leans (+ right), brake: 0..1}. leave(ch) takes it off again.
 */
export function sitBehind(ch, v, front, { id = 0, dz = 0, hold = null, fare = false } = {}) {
  // the back panel of an ao dai lies over the seat behind: no hand goes through it to the edge
  const free = (k) => { while (/aodai/.test(ch.id) && HOLDS[k].hands.some((w) => /rail|edge/.test(w))) k = HOLDS[k].less; return k; };
  leave(ch); const o = ch.object, B = {}, bone = (x) => (B[x] ??= o.getObjectByName(x)), F = (x) => front.object.getObjectByName(x), fs = shapeOf(front), me = shapeOf(ch), rail = railOf(v), S = (x) => v.object.worldToLocal(x);
  let kind = hold || holdFor(id, relation({ ...ch.spec, id: ch.id }, { ...front.spec, id: front.id }, id, fare)), H = HOLDS[kind = free(kind)], swap = h(id, 3) < 0.5, sit = null, key = null, t = h(id, 4) * 60, yaw = 0, pitch = 0, bank = 0, brake = 0, tool = null, taken = 0;
  let air = 0, lift = [0, 0], out = lift /* (where lift goes) */, laid = "", tries = 0, bent = false; const level = () => Math.abs(bank) < 0.06 && brake < 0.06, side = h(id, 5) < 0.5 ? 1 : -1; let size1 = 1; /* (the trunk with its arms is drawn smaller on a small person) */ const palm = (bone("middle_1_L") || bone("index_1_L"))?.position.length() || 0.085, arm = bone("forearm_L").position.length() + bone("hand_L").position.length(), fSpine = F("spine"), st = { dt: 0, bank: 0, brake: 0 };
  const what = (i) => H.hands[swap && H.swap ? 1 - i : i];
  /** The hand's place and turn for what it holds → tgt[i] {p: the wrist, q, on: the palm's middle, all in the scene; want: where the palm is to lie; p after the arms: where the wrist came}. */
  const tgt = [0, 1].map(() => ({ p: V(), q: Q(), on: V(), out: V(), want: V() })), local = V(), f = V(), quat = Q(), body = Q(), size = V();
  function aim(i) {
    const [sd, sx] = SIDES[i], w = what(i), T = tgt[i]; let gap = 0.018 + (lift[i] || 0), far = 1; // (half a hand's thickness; a bar lies in the bent fingers, not in the palm)
    if (w === "waist" || w === "round") {
      const lies = w === "round" && sit.round > 1.2 && sx === (h(id, 6) < 0.5 ? 1 : -1), y = fs.joint.y * (w === "waist" ? 0.24 : sit.round > 1.2 ? sit.up : sit.up + (sx > 0 ? -0.1 : 0.1)) /* (hands that meet lie on one another, else one over the other) */, [W, z0, z1] = row(fs, y), th = w === "waist" ? -0.25 : sit.round, C = Math.cos(th), D = (z1 - z0) / 2, s = Math.sin(th);
      const k = skin(row(fs, y), sx * W * C, D * s); local.set(sx * W * C * k, y, (z0 + z1) / 2 + D * s * k); n.set((sx * C) / W, 0, s / D).normalize(); f.set(-sx * W * s, w === "waist" ? -0.03 : 0, D * C).normalize();
      if (w === "round") { f.addScaledVector(n, sit.round > 1.2 ? -0.1 : -0.14).normalize(); far = 1.15; } else f.addScaledVector(n, -0.1).normalize(); /* (the wrist bent: the forearm stands off the flank) */ if (w === "round") gap += lies ? 0.036 : 0.012; T.on.copy(local).applyMatrix4(fSpine.matrixWorld); fSpine.getWorldQuaternion(quat);
    } else if (w === "shoulder") {
      local.set(sx * (fs.joint.x - 0.045), fs.top, fs.joint.z - 0.035); n.set(sx * 0.3, 0.9, -0.4).normalize(); f.set(-sx * 0.12, 0.2, 1); /* (up the slope of his back: with the fingers down, her wrist and elbow stood above his shoulder) */ T.on.copy(local).applyMatrix4(fSpine.matrixWorld); fSpine.getWorldQuaternion(quat);
    } else if (w === "thigh") {
      const L = bone(`shin_${sd}`).position.length(); local.set(sx * 0.012, -0.8 * L, me.thigh[0]) /* (further up, on a high rear seat, the wrist would have to bend past its end and the hand sinks into the thigh) */; n.set(sx * 0.1, 0, 1).normalize(); f.set(-sx * 0.25, -1, 0); const th = bone(`thigh_${sd}`); T.on.copy(local).applyMatrix4(th.matrixWorld); th.getWorldQuaternion(quat);
    } else if (w === "rail" || w === "edge") { // over the edge from above and outside, the thumb on top, the fingers round and under it, the hand in line with the forearm
      const [x, y, z] = w === "rail" ? [...sit.rail[i], sit.z] : sit.edge; gap = 0.014; far = 0.9; local.set(sx * x, y, rail.seat.z + z); T.on.copy(local).applyMatrix4(v.object.matrixWorld); v.object.getWorldQuaternion(quat);
      S(bone(`upperarm_${sd}`).getWorldPosition(f)); f.subVectors(local, f).normalize(); f.set(-sx * 0.36, -0.93, 0.1 + clamp(f.z, -0.6, 0.1)); n.set(sx * 0.93, 0.36, 0).normalize();
    } else { // the phone: before the breast, its face to the eyes
      gap = 0.022; local.set(sx * 0.07, me.joint.y - 0.17, me.joint.z + 0.23); n.set(0, -0.55, 0.83).normalize(); f.set(-sx * 0.3, 0.85, 0.5); T.on.copy(local).applyMatrix4(bone("spine").matrixWorld); bone("spine").getWorldQuaternion(quat);
    }
    n.applyQuaternion(quat); f.applyQuaternion(quat); T.out.copy(n); handQ(sx, f, local.copy(n).negate(), T.q); T.p.set(0, palm * far * size1, 0).applyQuaternion(T.q).add(T.on).addScaledVector(n, gap); return T;
  }
  const over = () => { let x = -9, z = 0; for (let i = 0; i < 2; i++) { const k = aim(i).p.distanceTo(bone(`upperarm_${SIDES[i][0]}`).getWorldPosition(a)) - 0.985 * arm * size1; if (k > x) { x = k; b.copy(tgt[i].p).sub(a); d.set(1, 0, 0).transformDirection(v.object.matrixWorld).cross(c.copy(a).sub(bone("spine").getWorldPosition(e))); z = clamp(b.dot(d) / (b.length() * d.length() || 1) / 0.2, -1, 1); } } return [x, z]; }; // (z: whether leaning forward (1) or back (-1) brings that shoulder nearer to its hand)
  /** The shoulders drawn forward by w of what they can, as arms that go round somebody have them. */
  const shoulders = ["L", "R"].map((s) => bone(`upperarm_${s}`)?.position.clone()), shrug = (w) => { ch.shrug = w * SHRUG; SIDES.forEach(([s, sx], i) => { const p = shoulders[i]; bone(`upperarm_${s}`).position.set(p.x * Math.cos(ch.shrug), p.y, p.z + Math.abs(p.x) * Math.sin(ch.shrug)); }); };
  const base = Q(), lean = (p, r = 0) => { bone("spine").quaternion.copy(base).multiply(q.setFromAxisAngle(AX, p)).premultiply(q2.setFromAxisAngle(AZ, r)); }, place = (s) => { o.position.z = dz + s; };
  /** The two trunks' and heads' free way between them (m) as they stand now. */
  function gap() {
    let g = 9; for (let y = -0.16; y <= 0.32; y += 0.08) { S(a.set(0, y, row(me, y)[2]).applyMatrix4(bone("spine").matrixWorld)); let z = 9; for (let k = -0.24; k <= 0.42; k += 0.04) { S(b.set(0, k, row(fs, k)[1]).applyMatrix4(fSpine.matrixWorld)); if (Math.abs(b.y - a.y) < 0.03) z = Math.min(z, b.z - a.z); } g = Math.min(g, z); }
    S(a.set(0, 0.1, 0.02).applyMatrix4(bone("head").matrixWorld)); S(b.set(0, 0.1, 0.02).applyMatrix4(F("head").matrixWorld)); size.copy(b).sub(a); const w = size.length(); if (!H.close) return Math.min(g, w - (H.hands.includes("phone") ? 0.325 : 0.305)); // (two helmets of 0.3 m; who looks at a phone bows the head)
    air = g; let k = 9; const mine = m.copy(bone("head").matrixWorld).clone(), his = new Matrix4().copy(F("head").matrixWorld).invert(); for (const y of [0.4, 0.8, 1.2]) for (const [u, w] of BALL) { a.set(0.112 * Math.cos(u) * Math.sin(w), 0, 0.15 * Math.cos(u) * Math.cos(w)).applyAxisAngle(AY, side * y); a.y = 0.12 * Math.sin(u); a.add(b.set(0, 0.11, 0.02)).applyMatrix4(mine).applyMatrix4(his).sub(b); k = Math.min(k, Math.hypot(a.x / 0.112, a.y / 0.12, a.z / 0.15)); } // (head beside head, the face turned away: helmets as long as they are, not as balls)
    return Math.min(g + 0.008, (k - 1) * 0.12 - 0.014);
  }
  /** The elbows for the pose as it is: out and down, turned about the line shoulder–wrist until the arms are free; → how much (m, summed along them) they still are in somebody; `press`: the deepest place, over what cloth and flesh give way (m, > 0: too deep). */
  let press = 0, touch = 0, high = 0; // (touch: how near his arms, the near figures' own being a little longer)
  function arms() {
    o.getWorldQuaternion(body); let sum = 0; press = touch = high = -1; const hip = new Matrix4().copy(bone("hips").matrixWorld).invert(), mine = new Matrix4().copy(bone("spine").matrixWorld).invert(), his = new Matrix4().copy(fSpine.matrixWorld).invert(), rods = SIDES.flatMap(([s]) => { const [x, y, z] = ["upperarm", "forearm", "hand"].map((k) => F(`${k}_${s}`).getWorldPosition(V())); return [[x, y], [y, z]]; }), hit = (p, r) => deep(fs, e.copy(p).applyMatrix4(his), r) + deep(me, e.copy(p).applyMatrix4(mine), r) + rods.reduce((k, [x, y]) => k + rod(p, r, x, y, fs.arm + 0.015), 0);
    for (let i = 0; i < 2; i++) {
      const [sd, sx] = SIDES[i], A = bone(`upperarm_${sd}`).getWorldPosition(V()), T = aim(i).p.clone(); let least = 1e9, in_ = 0; for (let k = 0; k < 24; k++) { const w = (k * Math.PI) / 12; elbow(sx, w, A, T); const r = solveTwoBoneVectors(A, T, bone(`forearm_${sd}`).position.length() * size1, bone(`hand_${sd}`).position.length() * size1, pole); let x = 0; for (let u = 0.3; u <= 1; u += 0.1) x += hit(a.copy(A).lerp(r.knee, u), me.arm + 0.02) + hit(b.copy(r.knee).lerp(r.target, u - 0.2), me.arm + 0.016); const turn = Math.min(k, 24 - k), y = x * 60 + turn * 0.12 + (H.close ? Math.max(0, turn - 4) * 0.5 : 0); if (y < least) { least = y; in_ = x; sit.elbow[i] = w; } } sum += in_;
      const behind = /rail|edge/.test(what(i)); elbow(sx, sit.elbow[i], A, T); const r = solveTwoBoneVectors(A, T, bone(`forearm_${sd}`).position.length() * size1, bone(`hand_${sd}`).position.length() * size1, pole); if (what(i) === "shoulder") high = Math.max(high, r.knee.y - A.y, 0.85 - d.set(0, 1, 0).transformDirection(fSpine.matrixWorld).y); for (let u = 0; u <= 1; u += 0.125) for (const [x, y, w] of [[A, r.knee, 0.03], [r.knee, r.target, 0.025]]) { a.copy(x).lerp(y, u); press = Math.max(press, deep(fs, e.copy(a).applyMatrix4(his), w) - (H.close ? 0.001 : H.hands.includes("phone") ? -0.001 : 0.006), behind ? lap(me, e.copy(a).applyMatrix4(hip), w) - 0.02 : -1, w > 0.025 && u < 0.45 ? -1 : deep(me, e.copy(a).applyMatrix4(mine), w) - (behind ? 0.004 : 0.011)); rods.forEach(([m1, m2], j) => { touch = Math.max(touch, rod(a, 0.03, m1, m2, j % 2 ? 0.045 : 0.055)); }); press = Math.max(press, touch - 0.003); }
    }
    return sum;
  }
  /** Once for this pair: how far forward it sits and leans so that the hands reach, which way elbows and knees go so that they are in nobody. */
  function settle() {
    if (H.close) lift = [0.02, 0.02]; /* (as far as his clothes will hold her hands off him: planned without it, her arm came into his) */
    sit = { s: 0, lean: H.lean, round: 1.25, up: 0.3, elbow: [0, 0], knee: 0, roll: H.close ? -0.15 * side : 0, edge: null, z: -0.17, rail: [0, 1].map(() => [0.13, rail.seat.y - 0.02]) };
    const near = [...Array(24).keys()].map((k) => (k - 11) * 0.025).filter((s) => s > (front.spec.role === "child" ? -0.21 : -0.13)) /* (back a little where the two seats lie close) */, back = H.hands.includes("rail") || H.hands.includes("edge") ? [0, -0.05, -0.1, -0.15] : [0, 0.05, 0.1, 0.15, 0.2, 0.26, 0.32, -0.06, -0.12, -0.18], put = (s, p) => { shrug(H.close ? 1 : 0); place(s); lean(p, sit.roll); o.updateMatrixWorld(true); };
    if (H.hands.includes("rail")) { const R = []; let best = 9; for (let z = dz - 0.08; z > dz - 0.31; z -= 0.02) { const r = SIDES.map(([, sx]) => rail.at(z, sx)); if (r.some((x) => !x || x[0] < 0.055)) continue; sit.z = z; sit.rail = r; put(0, H.lean); const j = what(0) === "rail" ? 0 : 1, A = bone(`upperarm_${SIDES[j][0]}`).getWorldPosition(V()); let k = Math.max(0, over()[0]) * 8 + Math.abs(z - dz + 0.17) + Math.max(0, 0.12 - r[j][0]); m.copy(bone("spine").matrixWorld).invert(); let own = 0; for (let u = 0.6; u <= 1; u += 0.1) { const x = deep(me, e.copy(A).lerp(tgt[j].p, u).applyMatrix4(m), me.arm + 0.035) /* (who sits is broader there than standing) */; own = Math.max(own, x); k += 16 * x; } /* (past the own hip) */ if (k < 9) R.push([k, z, r]); } R.sort((x, y) => x[0] - y[0]); for (const [k, z, r] of R) { if (k >= best) break; sit.z = z; sit.rail = r; arms(); const y = k + Math.max(0, press) * 60; if (y < best) { best = y; sit.best = [z, r]; } } if (sit.best) [sit.z, sit.rail] = sit.best; }
    if (H.hands.includes("edge")) { // the best place behind for one hand, moving up on the seat and leaning to it if need be
      const R = [], j = what(0) === "edge" ? 0 : 1, sx = SIDES[j][1], A = V(); let best = 99; sit.prop = null;
      for (const s of H.hands.includes("phone") ? [0] : [0, 0.04, 0.08, 0.12]) for (const [x0, tip] of [[0, 0], [0, 0.1], [-0.08, 0.1], [-0.08, 0.2], [-0.14, 0.2]]) { sit.roll = -sx * tip; put(s, H.lean + x0); if (gap() < 0.012) continue; bone(`upperarm_${SIDES[j][0]}`).getWorldPosition(A); for (let z = dz - 0.06; z > dz - 0.34; z -= 0.02) { const e = rail.at(z, sx); if (!e || e[0] < 0.055) continue; sit.edge = [...e, z]; const l = aim(j).p.distanceTo(A) / (arm * size1); R.push([Math.max(0, l - 0.985) * 12 * arm + Math.max(0, l - 0.95) * 0.8 /* (the elbow a little bent) */ + s + Math.abs(x0) * 0.5 + tip * 0.4, [...sit.edge, s, x0, tip]]); } }
      R.sort((x, y) => x[0] - y[0]); for (const [k, p] of R.slice(0, 40)) { if (k >= best) break; sit.edge = p.slice(0, 3); sit.roll = -sx * p[5]; put(p[3], H.lean + p[4]); arms(); const y = k + Math.max(0, press) * 60; if (y < best) { best = y; sit.prop = p; } } // (of the likeliest places, the one with the arm free)
      sit.edge = sit.prop?.slice(0, 3) || [0.09, rail.seat.y, dz - 0.2]; if (sit.prop) { near.length = 0; near.push(sit.prop[3]); back.length = 0; back.push(sit.prop[4]); sit.roll = -sx * sit.prop[5]; }
    }
    if (H.close) { // the breast on the back: as far forward as the bodies and the two heads let it, then as far round as the arms reach
      const L = []; for (const x of [0, 0.05, 0.1, 0.15, 0.2, 0.26, 0.32, 0.38]) { let s = 0.42; for (; s > -0.13; s -= 0.015) { put(s, H.lean + x); if (gap() >= 0) break; } if (s <= -0.13) continue; const free = Math.max(0, air); for (const up of [0.18, 0.3, 0.42, 0.54, 0.66]) for (const round of [1.4, 1.3, 1.22, 1.05, 0.85, 0.65, 0.45]) { sit.up = up; sit.round = round; L.push([Math.max(0, over()[0]) * 40 + (1.4 - round) * 0.7 + free * 9 + x * 0.5 + Math.abs(up - 0.3) * 0.25, { s, lean: H.lean + x, round, up, air: free }]); } }
      L.sort((x, y) => x[0] - y[0]); let best = 99, way = L[0]?.[1]; for (const [k, w] of L.slice(0, 30)) { if (k >= best) break; Object.assign(sit, w); put(sit.s, sit.lean); const y = k + Math.max(0, arms() - 0.05) * 0.25 + Math.max(0, press) * 60 + Math.max(0, touch) * 15; if (y < best) { best = y; way = w; } } Object.assign(sit, way); // (of the ways to reach round, the one with the arms in nobody)
    } else {
      const ways = near.flatMap((s) => back.map((x) => [(dz > 0.1 ? 0.3 - s : Math.abs(s)) + Math.abs(x) * 0.7 /* (a child between two right up to the rider: it leaves room behind it) */, s, x])).sort((x, y) => x[0] - y[0]); let best = 99, wide = -9; // (nowhere free, on a very short seat: where there is most room)
      for (const [w, s, x] of ways) { if (w >= best) break; put(s, H.lean + x); const free = gap(); if (free < 0.012) { if (best === 99 && free > wide) { wide = free; sit.s = s; sit.lean = H.lean + x; } continue; } const k = Math.max(0, over()[0]) * 40 + w; if (k < best) { best = k; sit.s = s; sit.lean = H.lean + x; } }
    }
    put(sit.s, sit.lean); sit.over = over()[0]; arms(); if (H.less && (press > TIGHT || high > 0 /* (his seat stands high over hers: she would hold her elbows over her own shoulders; or he lies forward over a sports bike's tank, his shoulders out of the way) */ ||  (H.hands.includes("rail") && !sit.best) || (H.hands.includes("edge") && !sit.prop))) sit.over = 9; const seat = new Matrix4().copy(F("hips").matrixWorld).invert(), legs = SIDES.map(([s]) => ["thigh", "shin", "foot"].map((k) => F(`${k}_${s}`).getWorldPosition(V()))), kick = (p, r) => { let k = lap(fs, e.copy(p).applyMatrix4(seat), r); for (const [x, y, z] of legs) k += rod(p, r, x, y, 0.07) + rod(p, r, y, z, 0.045); if (p !== a) { S(e.copy(p)); if (e.y < rail.seat.y - 0.02) k += Math.max(0, Math.min(0.3, rail.wide(e.z - rail.seat.z, e.y)) + 0.04 - Math.abs(e.x)); } return k; };
    let least = 1e9; for (let w = 0.05; w < 1.3; w += 0.05) { const [K, A] = leg(0, w), r = solveTwoBoneVectors(A, K, bone("shin_L").position.length(), bone("foot_L").position.length(), pole); let x = 0; for (let u = 0.3; u <= 1; u += 0.1) x += kick(a.copy(A).lerp(r.knee, u), 0.065) + kick(b.copy(r.knee).lerp(r.target, u - 0.05), 0.05); const y = x * 60 + w * 0.12; if (y < least) { least = y; sit.knee = w; } }
    put(sit.s, sit.lean); sit.room = H.close ? 0.07 : clamp((gap() - 0.018) / 0.55, 0, 0.1); /* (how far a brake may throw it forward before the heads or bodies meet) */ footing(); sit.over = Math.max(sit.over, over()[0]); if (H.less && Math.max(short(0), short(1)) > 0.018) sit.over = 9; if (H.hands.includes("edge") && Math.max(...SIDES.map(([s], i) => (what(i) === "edge" ? wrist(s) : 0))) > 0.75) sit.over = 9;
  }
  const elbow = (sx, w, A, T) => { (H.close ? pole.set(sx * 0.4, -0.88, -0.25) : pole.set(sx * 0.62, -0.62, -0.48)).applyQuaternion(body).normalize(); return pole.applyQuaternion(q.setFromAxisAngle(c.copy(T).sub(A).normalize(), sx * w)); };
  /** The arm to its hold as far as its joints go. → tgt[i], p: where the wrist came. */
  function reach(i) { const [s, sx] = SIDES[i], T = aim(i); T.want.set(0, -HOLD[1] * bone(`forearm_${s}`).getWorldScale(b).y, 0).applyQuaternion(T.q).add(T.p); elbow(sx, sit.elbow[i], bone(`upperarm_${s}`).getWorldPosition(b), T.p); solveArmWithin(o, armJoints(o)[s === "L" ? 0 : 1], bone(`upperarm_${s}`), bone(`forearm_${s}`), bone(`hand_${s}`), T.p, pole.clone(), T.q); bone(`hand_${s}`).getWorldPosition(T.p); return T; }
  /** How far (m) the palm stays from its hold: the arm may be long enough and the shoulder not turn that way. */
  const short = (i) => { const h = bone(`hand_${SIDES[i][0]}`), T = reach(i); return a.set(0, -HOLD[1] * h.parent.getWorldScale(b).y, 0).applyQuaternion(h.getWorldQuaternion(quat)).add(T.p).distanceTo(T.want); };
  /** How far (rad) the wrist is bent. */
  const wrist = (s) => { const h = bone(`hand_${s}`); return a.set(0, -1, 0).applyQuaternion(h.getWorldQuaternion(quat)).angleTo(h.getWorldPosition(b).sub(h.parent.getWorldPosition(c))); };
  /** A foot's place on its peg, beside the bodywork, and the hip; the knee turned out by w (→ pole). */
  function leg(i, w) { const [sd, sx] = SIDES[i], A = bone(`thigh_${sd}`).getWorldPosition(V()), K = V().fromArray(foot[i]); v.object.localToWorld(K); pole.set(sx * Math.sin(w), 0.1, Math.cos(w)).applyQuaternion(body); return [K, A]; }
  let foot = null;
  function footing() { o.updateMatrixWorld(true); o.getWorldQuaternion(body); const Z = body.clone().multiply(new Quaternion().setFromAxisAngle(AX, 0.05)); for (let i = 0; i < 2; i++) { const [K] = leg(i, sit.knee), s = SIDES[i][0]; solveLegIKWithPole(o, bone(`thigh_${s}`), bone(`shin_${s}`), bone(`foot_${s}`), K, pole, Z, 1); } o.updateMatrixWorld(true); }
  const layer = (_, dt = st.dt) => {
    const D = Math.max(0, dt || 0), U = (ch.undo = []); for (const x of BONES) if (bone(x)) U.push([bone(x), bone(x).quaternion.clone(), null, null]);
    v.object.updateWorldMatrix(true, true); base.copy(bone("spine").quaternion);
    const now = `${bone("spine").scale.y}|${fSpine.scale.y}|${o.scale.y}`; if (key !== now) { // (the older trunk is drawn at another size once the new figure is on it: chars.js trunk)
      key = now; size1 = bone("spine").scale.y * o.scale.y; place(0); v.object.updateMatrixWorld(true); foot = SIDES.map(([sd, sx]) => { const p = S(bone(`foot_${sd}`).getWorldPosition(a)); const w = Math.max(...[-0.04, 0, 0.04, 0.08].flatMap((z) => [-0.02, 0.03, 0.08, 0.14].map((y) => rail.wide(p.z - rail.seat.z + z, p.y + y)))); return [sx * Math.max(Math.abs(p.x), Math.min(0.33, w + 0.045)), p.y, p.z]; });
      const pair = `${ch.id}|${front.id}|${v.catalogId || v.spec?.id}|${hold || kind}|${dz}|${swap}|${side}|${now}`, bike = v.catalogId || v.spec?.id, known = bike && settled.get(pair); // (the same two on the same motorbike sit the same: a street has few kinds of either)
      if (known) { kind = known.kind; H = HOLDS[kind]; sit = known.sit; } else { settle(); for (let i = 0; i < 4 && H.less && ch.spec.role !== "child" && sit.over > (/rail|edge/.test(H.hands) ? 0.009 : 0.012); i++) { kind = front.spec.role === "child" && kind !== "waist" ? "waist" : free(H.less); H = HOLDS[kind]; settle(); } if (settled.size > 400) settled.clear(); if (bike) settled.set(pair, { kind, sit }); } ch.flat = [0, 1].map((i) => FLAT[what(i)] || 0); lift = out = lifts.get((laid = `${pair}|${kind}|${drawn(ch)}${drawn(front)}`)) || [0, 0]; // (arms too short to go round: the hands at the sides; no rail in reach: a hand on the seat behind; not that either: on the thighs, or on the child in front)
      if (H.hands.includes("phone") !== !!tool) { if (tool) { tool.removeFromParent(); tool = null; } else { const i = what(0) === "phone" ? 0 : 1; tool = phoneMesh(); tool.position.set(-SIDES[i][1] * 0.03, -palm - 0.015, 0.0); bone(`hand_${SIDES[i][0]}`).add(tool); } }
    }
    t += D; const go = (x, to, T) => x + (to - x) * (D ? 1 - Math.exp(-D / T) : 0); bank = go(bank, clamp(st.bank || 0, -0.6, 0.6), 0.25); brake = go(brake, clamp(st.brake || 0, 0, 1), 0.12); lift = lift.map((x, i) => go(x, out[i], 0.15));
    const held = /rail|edge/.test(H.hands); /* (an arm behind holds the body back) */ shrug(H.close ? 1 : 0); place(sit.s); footing(); /* (before the arms: a hand may lie on a thigh) */ const p0 = sit.lean + 0.012 * Math.sin(t * 1.7) + (held ? Math.min(0.015, sit.room) : sit.room) * brake; let p = p0; const r0 = sit.roll + (held ? 0.03 : H.close ? 0 : 0.18) * bank; lean(p, r0); o.updateMatrixWorld(true);
    for (let k = 0, f = 1; k < 4; k++) { const [x, z] = over(); if (x <= 0.001) break; f *= 1 - 0.4 * Math.min(1, x / 0.02) /* (little by little: else the trunk jumps at the first millimetre) */; p = clamp(p + z * Math.min(0.12, x / (0.42 * o.scale.y)), -0.2, sit.lean + 0.12); lean(p, sit.roll + (r0 - sit.roll) * f); o.updateMatrixWorld(true); } // (thrown forward, or leaning in: never so far that a hand comes off)
    o.getWorldQuaternion(body);
    for (let i = 0; i < 2; i++) { const [s, sx] = SIDES[i], T = reach(i), w = what(i); /* (the palm lies where it was to lie; the wrist where it can) */ curlFist(bone, s, w === "phone" ? 0.42 : w === "thigh" ? 0.12 + 0.15 * brake : w === "rail" || w === "edge" ? 0.7 + 0.2 * brake : w === "round" || w === "waist" ? 0.02 + 0.1 * brake : H.grip + 0.18 * brake); }
    // a look aside now and then, down on the phone; the head stays upright in a bend
    const k = Math.floor(t / 4.2), u = h(id, 20 + k), on = H.hands.includes("phone") && u < 0.7, to = H.close ? side * (u < 0.45 ? 1.15 : 0.5 + 0.3 * u) /* (the cheek at the shoulder, or looking past it) */ : brake > 0.4 ? 0 : on ? 0.12 * (swap ? 1 : -1) : u < 0.4 ? 0 : (u < 0.7 ? 1 : -1) * (0.3 + 0.9 * Math.abs(u - 0.7)); yaw = go(yaw, to, 0.35); pitch = go(pitch, on ? 0.42 : 0.02, 0.3);
    bone("head").quaternion.setFromAxisAngle(AZ, -0.5 * bank).multiply(q.setFromAxisAngle(AY, yaw)).multiply(q.setFromAxisAngle(AX, pitch - p * 0.7));
    if (taken < 1) { taken = Math.min(1, taken + D / EASE); const w = taken * taken * (3 - 2 * taken); place(sit.s * w); if (H.close) shrug(w); for (const [x, was] of U) x.quaternion.slerp(was, 1 - w); } // (just sat down: from the clip's own pose into the hold)
    o.updateMatrixWorld(true);
    const now2 = key && laid.replace(/..$/, drawn(ch) + drawn(front)); if (now2 !== laid) { laid = now2; tries = 0; bent = false; out = lifts.get(laid) || out; }
    if (taken === 1 && D && (level() || !bent) && !lifts.has(laid) && performance.now() - PACE.last >= PACE.ms && [0, 1].some((i) => lying(what(i)))) { // (once for these two, in three pictures: a hand moved out turns a little)
      let own = null, his = null; const was = out; out = lift.map((x, i) => (lying(what(i)) ? clamp(x + clear(surface(ch, SIDES[i][0]), what(i) === "thigh" ? (own ||= surface(ch)) : (his ||= surface(front)), tgt[i].out), what(i) === "round" ? 0 : -0.03, what(i) === "shoulder" ? 0.15 : 0.09) : 0)); if (!level()) bent = true; /* (measured in a bend or braking: good for now, never kept) */ else if (++tries > 2 || out.every((x, i) => Math.abs(x - was[i]) < 0.003)) { if (lifts.size > 400) lifts.clear(); lifts.set(laid, out); } PACE.last = performance.now();
    }
  };
  ch.ahead = front; layer.st = st; layer.s = {}; layer.tgt = tgt; layer.info = () => ({ kind, press, swap, ...sit }); layer.off = () => { tool?.removeFromParent(); shrug(0); }; ch.grasps = true; ch.layer = layer; return layer;
}
/** The figure as it was, for the pool or another seat. */
export function leave(ch) {
  if (!ch?.layer?.info) return; ch.layer.off(); ch.layer = ch.ahead = null; ch.shrug = 0; ch.grasps = false; ch.flat = null; if (ch.undo) for (const [o, x] of ch.undo) o.quaternion.copy(x); ch.undo = null;
}
