// A person of the street as the crowd draws those farther off (js/ext/game/chars.js Crowd): the same body, clothes and hair with few triangles,
// in the place of the older far figure, on its bones. For a page with the older figures loaded (web/dev/bodies.html).
import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from "../../web/js/vendor/three/three.module.js";
import { MeshoptSimplifier as S } from "../../web/dev/vendor/meshoptimizer/simplifier.js";
import { character, loadChar } from "../../web/js/ext/game/chars.js";
import { normals } from "../../web/js/ext/game/people/body.js";
import { CUTS } from "../../web/js/ext/game/people/cloth.js";
import { FAR, HEADCLOTH } from "../../web/js/ext/game/people/dress.js";
import { dress, hairOf } from "../../web/js/ext/game/people/figure.js";
import { Follow } from "../../web/js/ext/game/people/follow.js";

const SHARE = { skin: [500, 200], head: [420, 90], eye: [24, 8], shoes: [120, 24], hair: [420, 90], trousers: [320, 70], shorts: [180, 50], tee: [380, 80], shirt: [420, 90], aodai: [360, 70], panels: [240, 60] }; // triangles nearer than 70 m, and beyond
for (const n in CUTS) SHARE[n] = SHARE.shirt; SHARE.khan = [140, 40];
const TINT = { tee: 1, shirt: 1, aodai: 1, panels: 1, trousers: 2, shorts: 2, ...Object.fromEntries(Object.keys(CUTS).map((n) => [n, 1])) }, SHOE = { shoes: "#2b2a2c", sandals: "#5a4334" };
/** What is worn over a garment (figure.js draws it near): its colour at a point x, y (down from the neck), front, for a figure of 1.6 m. */
const OVER = { vest: (x, y, f) => (Math.abs(x) < 0.15 && y > 0 && !(f && Math.abs(x) < 0.04) ? "#bfe533" : null), field: (x, y, f) => (Math.abs(x) < 0.15 && y > 0 && !(f && Math.abs(x) < 0.04) ? "#746a53" : null), apron: (x, y, f) => (f && y > 0.12 && (y > 0.3 || Math.abs(x) < 0.09) ? "#654c34" : null), blazer: (x, y, f) => (f && y < 0.2 && Math.abs(x) < 0.05 * (1 - y / 0.27) ? "#d8d6d0" : null), pupil: (x, y, f) => (f && y > 0.02 && y < 0.17 && Math.abs(x) < 0.05 - 0.2 * Math.max(0, y - 0.07) ? "#c42024" : null) };
Object.assign(OVER, FAR);
/** The older bones that carry a new one. */
const TO = (n) => { const s = n.slice(-2), b = n.replace(/_[LR]$/, ""); return /^spine|clavicle/.test(n) ? ["spine"] : n === "neck" ? ["spine", "head"] : n === "jaw" ? ["head"] : /^(shoulder|upperarm)/.test(b) ? ["upperarm" + s] : b === "elbow" ? ["upperarm" + s, "forearm" + s] : b === "forearm_twist" ? ["forearm" + s] : /_\d$/.test(b) ? ["hand" + s] : b === "hip" ? ["hips", "thigh" + s] : b === "thigh_twist" ? ["thigh" + s] : b === "knee" ? ["thigh" + s, "shin" + s] : b === "toes" ? ["foot" + s] : [n]; };

/** made: figure.js make(); id: the crowd's figure → [geometry near, geometry far], userData { crown, fit }: the older head's size and the hats' way to the new one. */
export async function far(D, M, made, id) {
  await S.ready; await loadChar(id); const s = made.body.spec, full = character(id, { hat: null }), crown = new Follow(full, dress(D, M, made)).crowns[0], ch = character(id, { lod: 1, hat: null }); full.dispose(); const f = new Follow(ch, dress(D, M, made), crown), m = f.m, I = f.I; f.loose = true; /* (arms hang straight) */ ch.object.updateMatrixWorld(true); for (let i = 0; i < 90; i++) { f.frame(1 / 60, 0, false); f.pose(); }
  const sk = ch.mesh.skeleton, at = (n) => { const i = sk.bones.findIndex((b) => b.name === n); if (i < 0) throw new Error(`${id}: no bone ${n}`); return i; }, H = at("hips"), home = new Matrix4().copy(sk.boneInverses[H]).invert().multiply(new Matrix4().copy(sk.bones[H].matrixWorld).invert());
  const fit = new Matrix4().copy(f.old.head.matrixWorld).invert().multiply(new Matrix4().compose(m.P[I.head], m.W[I.head], new Vector3(1, 1, 1))).multiply(f.fit).toArray(), silk = made.parts.some((x) => x[1] === "aodai"), hair = new Color(hairOf(s, {})), hip = m.P[I.hips];
  const src = made.parts.map(([kind, name, g]) => { const A = g.attributes; return [kind === "wear" ? name : kind, m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, null), g.index.array, A, name]; }), long = f.fig.object.children.find((x) => x.isMesh && !x.isSkinnedMesh); if (long) src.push(["panels", Float32Array.from(long.geometry.attributes.position.array), long.geometry.index.array]);
  const eye = src.find((x) => x[0] === "eye")[1], ey = eye.reduce((t, x, i) => (i % 3 === 1 ? t + x : t), 0) / (eye.length / 3), ez = eye.reduce((t, x, i) => (i % 3 === 2 ? t + x : t), 0) / (eye.length / 3), brow = (X, i) => X[i * 3 + 2] > ez - 0.03 && X[i * 3 + 1] < ey + 0.04 && Math.abs(X[i * 3]) < 0.055; { const h = src.find((x) => x[0] === "hair"); if (h) h[2] = h[2].filter((_, t) => { const k = t - (t % 3); return ![0, 1, 2].some((c) => brow(h[1], h[2][k + c])); }); } // (brows and lashes: a few big triangles would be dark glasses)
  const cell = (x) => Math.round(x / 0.008), under = new Set(), hx = src.find((x) => x[0] === "hair")?.[1] || []; for (let i = 0; i < hx.length; i += 3) if (!brow(hx, i / 3)) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) under.add([cell(hx[i]) + a, cell(hx[i + 1]) + b, cell(hx[i + 2]) + c].join()); // (the scalp under the hair has its colour: few strands are left)
  const Z = made.body.H / 1.6, neck = m.P[I.neck];
  const arm = (A, i) => { let w = 0, all = 0; if (A) for (let h = 0; h < 4; h++) { const x = A.skinWeight.array[i * 4 + h]; all += x; if (/^(upperarm|forearm|hand)/.test(TO(D.bones[A.skinIndex.array[i * 4 + h]][0]).at(-1))) w += x; } return w > 0.3 * all; };
  const over = src.filter(([k]) => TINT[k] === 1).flatMap(([, X, , A]) => Array.from({ length: X.length / 3 }, (_, i) => [X[i * 3], X[i * 3 + 1], X[i * 3 + 2], A, i])).filter((q) => q[1] < hip.y + 0.2 * Z && !arm(q[3], q[4])); // (not the sleeves that hang beside)
  { const wedge = (X, i) => Math.floor((Math.atan2(X[i * 3 + 2] - m.P[I.hips].z, X[i * 3] - m.P[I.hips].x) / Math.PI + 1) * 11.99), hem = new Float32Array(24).fill(9), y0 = m.P[I.hips].y; // legs' cloth under a shirt goes: thinned, the two would come through each other
    for (const [x, y, z, A] of over) if (A) { const w = wedge([x, y, z], 0); hem[w] = Math.min(hem[w], y); }
    for (const e of src) if (TINT[e[0]] === 2) { const X = e[1], J = e[2], in_ = (v) => X[v * 3 + 1] > hem[wedge(X, v)] + 0.03 * Z; e[2] = J.filter((_, t) => { const k = t - (t % 3); return !(in_(J[k]) && in_(J[k + 1]) && in_(J[k + 2])); });
      for (let v = 0; v < X.length / 3; v++) if (X[v * 3 + 1] > hem[wedge(X, v)] - 0.02 * Z) { X[v * 3 + 1] = Math.min(X[v * 3 + 1], hem[wedge(X, v)] + 0.02 * Z); for (const [c, o] of [[0, m.P[I.hips].x], [2, m.P[I.hips].z]]) X[v * 3 + c] = o + (X[v * 3 + c] - o) * 0.84; } } } // (and what is left there stands a little in)
  // seated, thighs and hips went their own way through the shirt: legs' cloth goes with the point of the shirt that is over it, and from its hem down more and more with its own bones
  const shares = (p, A, v, legs) => { const w = new Map(), put = (A, v, by) => { for (let h = 0; h < 4; h++) { const x = A.skinWeight.array[v * 4 + h] * by; if (x) { const B = TO(D.bones[A.skinIndex.array[v * 4 + h]][0]); for (const b of B) w.set(at(b), (w.get(at(b)) || 0) + x / B.length); } } }; let best = null, l = 0.15 * Z;
    if (legs) for (const q of over) if (q[3]) { const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (d < l) { l = d; best = q; } }
    const t = best ? Math.min(1, Math.max(0, 1 - (best[1] - p[1] - 0.01 * Z) / (0.14 * Z))) : 0; if (t) put(best[3], best[4], t); if (t < 1) put(A, v, 1 - t); return w; };
  // near enough to see a belt, a cloth of several colours is cut along them first: a colour of the points alone ran out into clouds between the few that are left
  const cut = src.flatMap((e) => { const [kind, X, J] = e, F = kind === "soldier" ? null : OVER[kind === "trousers" ? s.legs : kind]; if (!F) return [e]; let low = 9; if (kind === "trousers") for (let i = 1; i < X.length; i += 3) low = Math.min(low, X[i]); else low = m.P[I.hips].y + (CUTS[kind]?.hem || 0) * Z; /* (h and w as in figure.js: up from the hem, up from the waist) */
    const by = new Map(); for (let t = 0; t < J.length; t += 3) { const c = [0, 1, 2].map((k) => (X[J[t] * 3 + k] + X[J[t + 1] * 3 + k] + X[J[t + 2] * 3 + k]) / 3), o = F((c[0] - m.pos.x) / Z, (neck.y + 0.012 * Z - c[1]) / Z, c[2] > neck.z, (c[1] - low) / Z, (c[1] - m.P[I.spine].y) / Z - 0.03) || ""; if (!by.has(o)) by.set(o, []); by.get(o).push(J[t], J[t + 1], J[t + 2]); }
    return by.size < 2 ? [e] : [...by].map(([o, j]) => [kind, X, j, e[3], e[4], o || (s.own ? s.own[TINT[kind] - 1] : ""), j.length / J.length]); });
  const cloth = []; // each picture's upper (1) and legs' (2) cloth: [which, from triangle, how many], for sit.test.mjs
  const out = [0, 1].map((lod) => {
    const P = [], C = [], T = [], ji = [], jw = [], ix = [], runs = [];
    for (const [kind, X, idx, A, name, shade, part = 1] of lod ? src : cut) {
      const one = new Map(), first = new Uint32Array(X.length / 3); first.forEach((_, i) => { const q = [0, 1, 2].map((k) => Math.round(X[i * 3 + k] * 5e4)).join(); if (!one.has(q)) one.set(q, i); first[i] = one.get(q); });
      const J = Uint32Array.from(idx, (i) => first[i]), n = Math.ceil(SHARE[kind][lod] * part) * 3, [R] = J.length <= n ? [J] : kind === "hair" ? S.simplifySloppy(J, X, 3, null, n, 1) : S.simplify(J, X, 3, n, 1, part < 1 ? ["LockBorder"] : kind === "skin" || (lod && kind !== "head") ? [] : ["Prune"]), to = new Map();
      for (const v of R) {
        if (!to.has(v)) {
          to.set(v, P.length / 3); const p = [X[v * 3], X[v * 3 + 1], X[v * 3 + 2]], w = kind === "panels" ? new Map() : shares(p, A, v, TINT[kind] === 2), add = (b, x) => w.set(at(b), (w.get(at(b)) || 0) + x); P.push(...p);
          if (kind === "panels") { const F = p[2] > hip.z ? "F" : "B", low = Math.min(1, Math.max(0, (hip.y - p[1]) / 0.5)); add(`flap_${F}`, 1 - low); add(`flap_${F}2`, low); }
          const four = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = four.reduce((a, x) => a + x[1], 0); for (let h = 0; h < 4; h++) { ji.push(four[h]?.[0] || 0); jw.push((four[h]?.[1] || 0) / sum); }
          const own = shade !== undefined ? shade : OVER[kind]?.((p[0] - m.pos.x) / Z, (neck.y + 0.012 * Z - p[1]) / Z, p[2] > neck.z, (p[1] - m.P[I.hips].y) / Z - (CUTS[kind]?.hem || 0), (p[1] - m.P[I.spine].y) / Z - 0.03) || (s.own && TINT[kind] ? s.own[TINT[kind] - 1] : null);
          const c = s.hair === "buzz" && kind === "head" && A.uvh.getZ(v) > 0 ? new Color(s.look.tone).lerp(hair, s.look.roots ?? 0.992) /* (cut to the skin: no strands, painted on it as near by, skin.js) */ : kind === "hair" || (kind === "head" && under.has(p.map(cell).join())) ? hair : new Color(kind === "skin" || kind === "head" ? s.look.tone : kind === "eye" ? "#6a5a52" : kind === "shoes" ? SHOE[name] : own ? own : kind === "khan" ? HEADCLOTH[s.khan][3] : silk && kind === "trousers" ? "#d9d4ca" : "#ffffff"); C.push(c.r, c.g, c.b); T.push(own ? 0 : silk && kind === "trousers" ? 0 : TINT[kind] || 0);
        }
        ix.push(to.get(v));
      }
      if (TINT[kind]) runs.push([TINT[kind], (ix.length - R.length) / 3, R.length / 3]);
    }
    const V = new Float32Array(P), v = new Vector3(); for (let i = 0; i < V.length; i += 3) v.fromArray(V, i).applyMatrix4(home).toArray(V, i);
    const g = new BufferGeometry(); for (const [n, a, w] of [["position", V, 3], ["normal", normals(V, ix, null), 3], ["skinIndex", new Uint8Array(ji), 4], ["skinWeight", new Float32Array(jw), 4], ["color", new Float32Array(C), 3], ["tint", new Uint8Array(T), 1]]) g.setAttribute(n, new BufferAttribute(a, w)); g.setIndex(new BufferAttribute(new Uint16Array(ix), 1)); cloth.push(runs); return g;
  });
  const lift = f.raise; f.dispose(); ch.dispose(); return { out, crown, fit, cloth, lift };
}
