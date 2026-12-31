// The one body of everybody in the game: one mesh, one skeleton, any figure. A figure is a few numbers
//   { sex: "f"|"m", age: 24 (years), height: 156 (cm), build: 0 (−1 thin … 1 stout), muscle: 0, shoulder: 0, hip: 0, legs: 0 (−1 … 1), wear: [garments] }
// from which shape() makes its points and joints once, when it is created; nothing of it is computed per frame.
// Data and its sources: tools/people/build.py. Movement: move.js.
import { aodai, cuts, shirt, shorts, singlet, tee, trousers, khan } from "./cloth.js";
import { DRESS } from "./dress.js";
import { shoes } from "./shoes.js";
import { lids, head, eyeballs } from "./head.js";
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";

export const DEF = { sex: "f", age: 24, height: null, build: 0, muscle: 0, shoulder: 0, hip: 0, legs: 0 };
// a build's kg/m²; what a body has at each kg/m² is fitted to measured people (tools/people/build.py grow)
const BMI = { f: [[-2, 13.8], [-1, 16.3], [0, 19], [0.5, 25], [1, 31], [1.3, 34]], m: [[-2, 15], [-1, 18], [0, 21.5], [0.5, 26], [1, 31.5], [1.3, 34]] };
// the levels were fitted at the mean height and age 25; what other heights and ages need to weigh what is asked (fitted over 145–185 cm, 20–80 years; within 1.5 kg/m²)
const OFF = { f: [1.043, 0.059, -0.025, -0.029, 0.01, -0.007, 0.054], m: [1.034, 0.055, -0.01, -0.025, 0.016, -0.007, 0.001] }, off = (c, x, h, a) => c[0] + c[1] * x + c[2] * x * x + c[3] * h + c[4] * h * x + c[5] * a + c[6] * a * x;
// upper arm, forearm and hand (wrist to the middle finger's last joint) of an adult, joint to joint, as shares of the height. Forearm: the ulna of adults in Viet Nam (height = 85.61 + 3.16 ulna in men, 85.80 + 2.97 ulna in women, cm: hospital
// study in Ha Noi, 21-64 years) less 1 cm from the elbow's tip to its joint; upper arm: 26.5 cm of 158.4 and 24.0 of 147.1 in older people of Viet Nam (Tran Chau Quyen's thesis, 2023) less 0.7 from the bone's head to the joint.
// (The arm once fitted to a tailor's tape, from over the shoulder round a bent elbow to the wrist's bone, was 3 to 4 cm too long.)
const ARM = { f: [0.159, 0.148, 0.095], m: [0.163, 0.15, 0.095] };
// from one shoulder joint to the other, as a share of the height: the breadth over the acromions of adults in East Asia (0.224 of the height in both sexes: GB 10000-88, China; 365 and 350 mm in Hong Kong) less 1.5 cm on each side.
// (Men had been fitted to a tailor's tape laid over the shoulders: 5 cm too broad.) Over the upper arms (bideltoid) the same tables have 0.257 in men, 0.253 in women.
const BROAD = { f: 0.205, m: 0.206 };
const CHILD = [[2, 15.8], [5, 15.3], [9, 16.1], [14, 19.5], [18, 21.3]]; // (kg/m² of a middling child: WHO growth reference, rounded)
const AGE = [[1, 0], [11, 0.1875], [18, 0.47], [25, 0.5], [85, 1]], clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerpT = (T, x) => { let i = 0; while (i < T.length - 2 && x > T[i + 1][0]) i++; const [a, b] = [T[i], T[i + 1]]; return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1); };

/** The body data: one packed file in pieces, none over 1 MB, and the forms of faces (tools/people/ict.py). */
export const BODY = [...[0, 1, 2, 3].map((i) => `body.${i}.gz`), "faces.gz"];
/** A packed file (a JSON head, then typed arrays), or its pieces → { …head, name: array }. */
export async function unpack(res) {
  const b = await new Response(new Blob(await Promise.all([res].flat().map((r) => r.blob()))).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(), n = new Uint32Array(b, 0, 1)[0]; return [JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), b, 4 + n];
}
const TYPES = { "<f4": Float32Array, "<i2": Int16Array, "<u2": Uint16Array, u1: Uint8Array, i1: Int8Array };
export async function loadBody(res) {
  const read = async (r) => { const [m, b, at] = await unpack(r); for (const [k, [o, n, t]] of Object.entries(m.a)) m[k] = new TYPES[t](b, at + o, n); return m; }, [m, scan] = await Promise.all([read(res.slice(0, 4)), read(res[4])]); m.scan = scan;
  m.n3 = m.mean.length; m.bone = Object.fromEntries(m.bones.map(([n], i) => [n, i])); m.parent = m.bones.map(([, p]) => (p ? m.bone[p] : -1)); return m;
}

/** The blend of MakeHuman's corner shapes for one macro setting: weights of the basis. */
function mix(D, macro) {
  let w = [1]; for (const [k, ax] of Object.entries(D.axes)) { const v = clamp(macro[k], ax[0] - (k === "weight" ? 0.3 : 0), ax[ax.length - 1] + (k === "weight" ? 1.2 : 0)); let i = 0; while (i < ax.length - 2 && v >= ax[i + 1]) i++; const t = (v - ax[i]) / (ax[i + 1] - ax[i]), o = []; for (const a of w) for (let j = 0; j < ax.length; j++) o.push(j === i ? a * (1 - t) : j === i + 1 ? a * t : 0); w = o; }
  const c = new Float64Array(D.k); w.forEach((a, r) => { if (a) for (let j = 0; j < D.k; j++) c[j] += a * D.coef[r * D.k + j]; }); return c;
}

/** Points, eyes and joints (m, feet at 0, facing +z) of a figure. */
export function shape(D, spec) {
  const s = { ...DEF, ...spec }, M = s.sex === "m" ? 1 : 0, own = D.grow[M ? "m" : "f"], want = s.bmi || lerpT(BMI[s.sex], s.build), kg = clamp(want * off(OFF[s.sex], (want - 21) / 10, s.height ? (s.height - (M ? 169 : 156)) / 10 : 0, clamp((s.age - 20) / 50, 0, 1.2)), own[0][0], own[own.length - 1][0] + 3); // (kg/m²: a measure anyone can check)
  let i = 0; while (i < own.length - 2 && kg > own[i + 1][0]) i++; const [[ka, A], [kb, Z]] = [own[i], own[i + 1]], f = (kg - ka) / (kb - ka), fit = (k) => (A[k] || 0) * (1 - f) + (Z[k] || 0) * f;
  const age = lerpT(AGE, s.age), grown = clamp((age - 0.1875) / 0.3125, 0, 1), loc = {}; for (const k of D.locals) loc[k] = fit(k) * grown;
  const add = (k, v) => { if (v) loc[k] = (loc[k] || 0) + v; };
  add("shoulder", s.shoulder * 1.1); add("hip", s.hip * 1.1); add("upperleg", s.legs * 0.9); add("lowerleg", s.legs * 0.9); add("torso", -s.legs * 0.35);
  for (const k in s.own) add(k, s.own[k]); // (a figure's own forms)
  const mine = {}; for (const [k, v] of Object.entries(D.mean_face[s.sex])) mine[k] = v * grown; for (const [k, v] of Object.entries(s.face || {})) mine[k] = (mine[k] || 0) + v; // (face: the mean Vietnamese face, and how this one differs: names in tools/people/face.py)
  const nf = D.faceat.length, FL = D.faces.flatMap((k, i) => (mine[k] ? [[(2 * i + (mine[k] < 0 ? 1 : 0)) * nf * 3, Math.abs(mine[k]) * 1e-4]] : [])), SC = D.scan.names.flatMap((k, i) => (mine[k] ? [[i * D.scan.at.length * 3, mine[k] * 1e-4]] : []));
  const at = (mid, x, lo, hi) => (x < 0 ? mid + (mid - lo) * x : mid + (hi - mid) * x), macro = { sex: M, age, muscle: at(M ? 0.55 : 0.5, s.muscle, 0.1, 1), weight: grown < 1 ? (0.5 + (s.bmi ? s.bmi / lerpT(CHILD, s.age) - 1 : s.build * 0.2) * 1.4) * (1 - grown) + fit("weight") * grown : fit("weight"), height: 0.5 };
  const L = D.locals.map((k, i) => [2 * i + (loc[k] < 0 ? 1 : 0), Math.abs(loc[k] || 0)]).filter(([, v]) => v > 1e-4), N = D.n3;
  const point = (c, i) => { let y = D.mean[i]; for (let j = 0; j < D.k; j++) y += c[j] * D.bscale[j] * D.basis[j * N + i]; for (const [r, v] of L) y += v * D.lscale[r] * D.local[r * N + i]; const h = D.faceat.indexOf((i / 3) | 0); if (h >= 0) for (const [o, v] of FL) y += v * D.face[o + h * 3 + (i % 3)]; const g = D.scan.at.indexOf((i / 3) | 0); if (g >= 0) for (const [o, v] of SC) y += v * D.scan.form[o + g * 3 + (i % 3)]; return y; };
  if (!D.ends) { let a = 0, b = 0; for (let i = 0; i < D.nb; i++) { if (D.mean[i * 3 + 1] < D.mean[a * 3 + 1]) a = i; if (D.mean[i * 3 + 1] > D.mean[b * 3 + 1]) b = i; } D.ends = [a, b]; } // sole and crown
  const tall = (h) => { const c = mix(D, { ...macro, height: h }); return point(c, D.ends[1] * 3 + 1) - point(c, D.ends[0] * 3 + 1); }; let H = s.height / 100;
  if (s.height) { let a = 0, b = 1; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (tall(m) < H) a = m; else b = m; } macro.height = 0.5 + ((a + b) / 2 - 0.5) * Math.max(grown, 0.15); } // (a child of any height keeps its age's proportions)
  const c = mix(D, macro);
  if (grown) { // (a child's arms are its age's; an old man's hands do not get smaller)
    const I = ["upperarm", "forearm", "hand", "middle_3"].map((n) => D.nb + D.ne + D.heads.indexOf(`${n}_L`)), far = (j) => { const [p, q] = [I[j], I[j + 1]].map((i) => [0, 1, 2].map((k) => point(c, i * 3 + k))); return Math.hypot(...p.map((v, k) => v - q[k])); }, h = tall(macro.height);
    const set = (k, v) => { const i = D.locals.indexOf(k), a = L.findIndex(([r]) => r >> 1 === i), e = [2 * i + (v < 0 ? 1 : 0), Math.abs(v)]; if (a < 0) L.push(e); else L[a] = e; loc[k] = v; }, own = [0, 1, 2].map(far);
    const wide = () => 2 * point(c, I[0] * 3), w0 = wide(); for (let n = 0; n < 3; n++) { const v = loc.shoulder || 0, l = wide(); set("shoulder", v + 0.1); const d = (wide() - l) / 0.1; set("shoulder", clamp(v + (w0 + (h * BROAD[s.sex] * (1 + 0.05 * s.shoulder) - w0) * grown - l) / d, -2, 1.5)); }
    for (let n = 0; n < 3; n++) ["upperarm", "lowerarm", "hand"].forEach((k, j) => { const v = loc[k] || 0, l = far(j); set(k, v + 0.1); const d = (far(j) - l) / 0.1; set(k, clamp(v + (own[j] + (h * ARM[s.sex][j] - own[j]) * grown - l) / d, -2, 1.5)); });
  }
  const X = new Float32Array(D.mean); for (let j = 0; j < D.k; j++) { const f = c[j] * D.bscale[j]; for (let i = 0, o = j * N; i < N; i++) X[i] += f * D.basis[o + i]; } for (const [r, v] of L) { const f = v * D.lscale[r]; for (let i = 0, o = r * N; i < N; i++) X[i] += f * D.local[o + i]; } for (const [o, v] of FL) for (let h = 0; h < nf; h++) for (let k = 0; k < 3; k++) X[D.faceat[h] * 3 + k] += v * D.face[o + h * 3 + k];
  for (const [o, v] of SC) for (let h = 0; h < D.scan.at.length; h++) for (let k = 0; k < 3; k++) X[D.scan.at[h] * 3 + k] += v * D.scan.form[o + h * 3 + k];
  if (!M && grown) { const b = D.bone.head, o = (D.nb + D.ne + D.heads.indexOf("head")) * 3, at = [X[o], X[o + 1], X[o + 2]]; for (let i = 0; i < D.nb + D.ne; i++) { let w = i < D.nb ? 0 : 1; if (i < D.nb) for (let j = 0; j < 4; j++) if (D.ji[i * 4 + j] === b) w += D.jw[i * 4 + j] / 255; if (w) for (let j = 0; j < 3; j++) X[i * 3 + j] -= (X[i * 3 + j] - at[j]) * 0.04 * grown * w; } } // (a woman's head: 216 mm of 1570 in the same tables, this one was 226 of 1560)
  let lo = 9, hi = -9; for (let i = 0; i < D.nb; i++) { const y = X[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; } const k = H ? H / (hi - lo) : 1; H = (hi - lo) * k; for (let i = 0; i < N; i++) X[i] *= k; for (let i = 1; i < N; i += 3) X[i] -= lo * k;
  const J = {}; D.heads.forEach((n, i) => { J[n] = new Vector3().fromArray(X, (D.nb + D.ne + i) * 3); });
  const R = rig(D, J), leg = (D.legs ||= Array.from({ length: D.nb }, (_, i) => { const m = D.bones[D.ji[i * 4]][0].match(/^(?:hip|thigh|thigh_twist|knee|shin)_([LR])$/); return m ? (m[1] === "L" ? 1 : -1) : 0; }));
  // two heavy thighs side by side press each other flat: with the legs under the hips no point of one goes past the middle
  let crotch = 9; for (let i = 0; i < D.nb; i++) if (!leg[i] && Math.abs(X[i * 3]) < 0.012 && X[i * 3 + 1] < J.hips.y) crotch = Math.min(crotch, X[i * 3 + 1]);
  for (const sg of [1, -1]) { const b = D.bone[sg > 0 ? "thigh_L" : "thigh_R"], o = R.pos[b], ex = new Vector3(1, 0, 0).applyQuaternion(R.rot[b]); for (let i = 0; i < D.nb; i++) if (leg[i] === sg) { const j = i * 3, x = (o.x + (X[j] - o.x) * ex.x + (X[j + 1] - o.y) * ex.y + (X[j + 2] - o.z) * ex.z) * sg, d = 0.02 * H, w = clamp((crotch + 0.02 - X[j + 1]) / 0.05, 0, 1); if (x < d) { const to = 0.004 + (d - 0.004) * Math.exp((x - d) / (d - 0.004)); for (let k = 0; k < 3; k++) X[j + k] += sg * (to - x) * w * [ex.x, ex.y, ex.z][k]; } } }
  const eyes = lids(D, X, k, H, s);
  return { spec: s, eyes, V: X.subarray(0, D.nb * 3), E: X.subarray(D.nb * 3, (D.nb + D.ne) * 3), J, H, rig: R };
}

export const HEAD = 12; // (of 255: from this share of the head's turn on, a point belongs to the head's finer mesh: head.js)
const DOWN = new Vector3(0, -1, 0), AT = { shoulder: "upperarm", upperarm_twist: "upperarm", upperarm_mid: "upperarm", elbow: "forearm", forearm_twist: "forearm", hip: "thigh", thigh_twist: "thigh", knee: "shin" };
/** Every bone's place and turn in the mesh's own pose; `off` is where it stands on its parent, in the pose with all turns zero. */
function rig(D, J) {
  const n = D.bones.length, pos = [], rot = [], off = [], arc = (a, b) => new Quaternion().setFromUnitVectors(DOWN, b.clone().sub(a).normalize());
  D.bones.forEach(([b, p], i) => {
    const m = b.match(/^(.*)_([LR])$/), base = m?.[1], s = m?.[2], q = new Quaternion(), helper = m && AT[base];
    pos[i] = b === "root" ? new Vector3() : (J[b] || J[`${helper}_${s}`]).clone();
    if (base === "upperarm") q.copy(arc(J[b], J[`forearm_${s}`])); else if (base === "forearm") q.copy(arc(J[b], J[`hand_${s}`])); else if (base === "hand" || /_\d$/.test(base || "")) q.copy(rot[D.bone[`forearm_${s}`]]);
    else if (base === "thigh") q.copy(arc(J[b], J[`shin_${s}`])); else if (base === "shin") q.copy(arc(J[b], J[`foot_${s}`])); else if (base === "foot" || base === "toes") { const d = J[`toes_${s}`].clone().sub(J[`foot_${s}`]); q.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(d.x, d.z)); }
    rot[i] = q; const P = D.parent[i]; off[i] = P < 0 ? new Vector3() : pos[i].clone().sub(pos[P]).applyQuaternion(rot[P].clone().invert());
  });
  return { n, pos, rot, off };
}

/** Smooth normals of points X under the triangles I; the corners `src` of a seam share one. */
export function normals(X, I, src) {
  const N = new Float32Array(X.length); for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = src ? [src[I[t]] * 3, src[I[t + 1]] * 3, src[I[t + 2]] * 3] : [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N;
}

/** What a figure wears if nothing is said: never less than plain base clothes on an adult; a child is always dressed. */
export const wearOf = (s) => { const w = s.wear || [], up = w.find((g) => !/^(trousers|shorts|singlet)$/.test(g)); if (s.age < 18) return ["trousers", up || "tee"]; if (DRESS[up]) return [...(DRESS[up].skirt ? [] : ["trousers"]), up, ...(s.khan ? ["khan"] : [])]; return [w.includes("trousers") || up === "aodai" ? "trousers" : "shorts", ...(up ? [up] : s.sex === "m" && !w.includes("singlet") ? [] : ["singlet"])]; };
/** What it has on its feet: `feet` of the spec, else shoes or sandals with long trousers, bare feet with base clothes. */
export const feetOf = (s) => s.feet || (wearOf(s)[0] !== "shorts" ? (s.sex === "m" ? "shoes" : "sandals") : "bare");
export function geo(P, N, I, ji, jw, uv) { const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(P, 3)); g.setAttribute("normal", new BufferAttribute(N, 3)); g.setAttribute("skinIndex", new BufferAttribute(ji, 4)); g.setAttribute("skinWeight", new BufferAttribute(jw, 4, true)); if (uv) g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setIndex(new BufferAttribute(I, 1)); return g; }

/** The corrective shapes of a geometry's points (four of three numbers each, their joint and the bone they turn with) as the shader takes them: figure.js. */
export function bent(g, fix, joint, bone) { const n = joint.length; [0, 4, 8].forEach((o, h) => { const a = new Int16Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) a[i * 4 + k] = fix[i * 12 + o + k]; g.setAttribute("fix" + h, new BufferAttribute(a, 4)); }); const j = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { j[i * 4] = joint[i] & 3; j[i * 4 + 1] = joint[i] >> 2; j[i * 4 + 2] = bone[i]; } g.setAttribute("fixj", new BufferAttribute(j, 4)); g.userData.fix = [fix, joint, bone]; return g; }

const MADE = () => ({ ...cuts, khan, aodai, shirt, shorts, singlet, tee, trousers }); // (cloth.js imports this file too)
/** A garment of cloth.js as a geometry. */
function netted({ P, idx, ji, jw, uv, fix, faces, of, fold, hemrow }) { const n = P.length / 3, N = normals(P, idx.subarray(0, faces)); for (const [i, o] of of) N.copyWithin(i * 3, o * 3, o * 3 + 3); const g = bent(geo(P, N, idx, ji, jw, uv), fix?.[0] || new Int16Array(n * 12), fix?.[1] || new Uint8Array(n), fix?.[2] || new Uint8Array(n)); if (fold) g.setAttribute("fold", new BufferAttribute(fold, 2)); g.userData.faces = faces; g.userData.hemrow = hemrow; g.userData.of = of; return g; }

/** The skin (what clothes hide is left out), the eyes and the clothes of a shaped body, as skinned geometries. */
export function geometries(D, B) {
  const wear = wearOf(B.spec), n = D.src.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), nn = (B.N ||= normals(B.V, D.index, D.src)), own = Object.fromEntries(wear.map((g) => [g, MADE()[g](D, B, wear)])), feet = feetOf(B.spec), shod = feet === "bare" ? null : shoes(D, B, feet), hide = [...wear.map((g) => (i) => own[g].depth(i) > (g === "trousers" && own.aodai && B.spec.cut !== "long" ? 0.008 : Math.abs(D.part[i]) === 1 ? 0.013 : 0.03) && !own[g].seen?.(i)), ...(shod ? [(i) => shod.depth(i) > 0.02] : [])];
  B.sole = shod ? shod.sole : 0;
  { const h = DRESS[wear[1]]?.cut?.hem, o = own.trousers; if (o && h < -0.3) { const y = B.J.hips.y + (h + 0.09) * B.H / 1.6, I = [], F = o.idx; let f = 0; for (let t = 0; t < F.length; t += 3) if ([0, 1, 2].some((k) => o.P[F[t + k] * 3 + 1] < y)) { I.push(F[t], F[t + 1], F[t + 2]); if (t < o.faces) f += 3; } o.idx = Uint16Array.from(I); o.faces = f; } } // (trousers under a long robe: only what can be seen of them)
  const V = B.V.slice(); for (let s = 0; s < D.nb; s++) { let d = 0; for (const g of [...Object.values(own), ...(shod ? [shod] : [])]) { const t = (g.depth(s) + 0.006) / 0.02, u = clamp(t, 0, 1); d = Math.max(d, (Math.abs(D.part[s]) === 1 ? 0.007 + 0.003 * clamp(2 * (B.spec.build || 0), 0, 1.6) : 0.006) * u * u * (3 - 2 * u) + (Math.abs(D.part[s]) === 1 ? 0.002 + 0.008 * clamp(2 * (B.spec.build || 0), 0, 1.6) : 0.002) * clamp(t - 1, 0, 1)); } d *= B.H / 1.6; for (let k = 0; k < 3; k++) V[s * 3 + k] -= nn[s * 3 + k] * d; } // (under cloth the skin draws back a little, the head's part of it too: no slit between them)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { N[i * 3 + k] = nn[D.src[i] * 3 + k]; P[i * 3 + k] = V[D.src[i] * 3 + k]; }
  const ji = new Uint8Array(n * 4), jw = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const s = D.src[i]; ji.set(D.ji.subarray(s * 4, s * 4 + 4), i * 4); jw.set(D.jw.subarray(s * 4, s * 4 + 4), i * 4); }
  const I = []; for (let t = 0; t < D.index.length; t += 3) { const v = [0, 1, 2].map((k) => D.src[D.index[t + k]]); const q = t - (t % 6); if (![0, 1, 2, 5].every((k) => D.headw[D.src[D.index[q + k]]] > HEAD) /* (square by square, as head.js takes them) */ && !v.every((i) => hide.some((h) => h(i)))) I.push(D.index[t], D.index[t + 1], D.index[t + 2]); }
  const fx = new Int16Array(n * 12), fj = new Uint8Array(n), fb = new Uint8Array(n); for (let i = 0; i < n; i++) { const s = D.src[i]; fj[i] = D.fixj[s]; fb[i] = D.fixb[s]; for (let k = 0; k < 12; k++) fx[i * 12 + k] = D.fix[s * 12 + k]; }
  const skin = bent(geo(P, N, new Uint16Array(I), ji, jw, D.uv.slice()), fx, fj, fb);
  const eye = eyeballs(D, B), top = head(D, B, V); { const of = D.fine.of, x = top.index.array, o = []; for (let t = 0; t < x.length; t += 3) if (![0, 1, 2].every((k) => { const v = of[x[t + k]]; return D.headw[v] < 160 && hide.some((h) => h(v)); })) o.push(x[t], x[t + 1], x[t + 2]); if (o.length < x.length) top.setIndex(new BufferAttribute(new Uint16Array(o), 1)); } /* (what the head's finer mesh has on the shoulders is left out under clothes like the rest) */
  const worn = wear.map((g) => [g, netted(own[g])]);
  B.cloth = worn.map(([, g]) => [g.attributes.position.array, g.attributes.skinIndex.array, g.attributes.skinWeight.array, g.userData.fix]); // (move.js: what the arms keep clear of)
  return { skin, head: top, eye, hidden: (i) => hide.some((h) => h(i)), wear: worn, shoes: shod };
}
