// Poses the game's own good models (web/assets/game/vehicles/veh-*.glb.gz, chars/people-*.glb.gz) into one still group
// per kit asset of tools/compose/specs.json, with the game's own clips and seat layer, and reduces the result to a
// kit asset's budget (meshoptimizer), for tools/compose/fleet.py:
//   npm i --prefix X meshoptimizer; MESHOPT=X/node_modules/meshoptimizer node tools/compose/compose.mjs OUT [name …]
// Parts of a spec, in order: {veh: id, at?}, {char: id, seat?: "seat" | "seat2", clip?, t?, at?, hat?, hands?: {L, R}: wrist
// targets (m, group frame), feet?, hide?: [prop],
// scale?, wide?, head?, hairColor?, shirt?}. A scene's workers without `at` stand where loads.py's old figures did.
// at = [x, y, z, yaw, scale, pitch, roll]. Loads come from Blender (tools/compose/loads.py) and are added here from OUT/loads.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Group, Vector3, Quaternion, Matrix3 } from "../../web/js/vendor/three/three.module.js";
import * as C from "../../web/js/ext/game/chars.js";
import { npcLayer, solveTwoBoneVectors } from "../../web/js/ext/game/pose.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const env = { base: `file://${ROOT}/web/`, fetch: async (u) => {
  try { const b = readFileSync(fileURLToPath(String(u))); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
  catch { return { ok: false, status: 404 }; }
} };
C.configure(env);
C.setCharQuality("real");

const place = (o, at = []) => { const [x = 0, y = 0, z = 0, yaw = 0, s = 1, rx = 0, rz = 0] = at; o.position.set(x, y, z); o.rotation.set(rx, yaw, rz, "YXZ"); o.scale.multiplyScalar(s); return o; };

/** Bend an arm or a leg so its end bone stands at the target (group frame); pole = where the elbow or knee points. */
function reach(root, up, lo, end, target, pole) {
  const [U, L, E] = [up, lo, end].map((n) => root.getObjectByName(n));
  root.updateWorldMatrix(true, true);
  const p = U.getWorldPosition(new Vector3()), k = L.getWorldPosition(new Vector3()), e = E.getWorldPosition(new Vector3());
  const r = solveTwoBoneVectors(p, target, k.distanceTo(p), e.distanceTo(k), pole);
  const aim = (bone, from, to) => { // the least turn that takes the bone's child direction to the wanted one
    const q = new Quaternion().setFromUnitVectors(from.normalize(), to), w = bone.getWorldQuaternion(new Quaternion()), pw = bone.parent.getWorldQuaternion(new Quaternion());
    bone.quaternion.copy(pw.invert().multiply(q.multiply(w))); root.updateWorldMatrix(true, true);
  };
  aim(U, k.clone().sub(p), new Vector3(r.upDir.x, r.upDir.y, r.upDir.z));
  L.getWorldPosition(k); E.getWorldPosition(e);
  aim(L, e.clone().sub(k), new Vector3(r.loDir.x, r.loDir.y, r.loDir.z));
}

/** Where the old scene's figure stood (loads.py: one record per worker), for a part that names none: its place, its hands
 * on the work, and for a seated one the hips on the stool and the feet on the ground. */
function stand(p, f) {
  const s = f.s, sit = f.pose !== "stand", foot = { sit: 0.34, chair: 0.34, squat: 0.18 }[f.pose], w = f.pose === "squat" ? 0.17 : 0.15;
  const at = (x, y, z) => [f.at[0] + (x * Math.cos(f.yaw) + z * Math.sin(f.yaw)) * s, f.at[1] + y * s, f.at[2] + (z * Math.cos(f.yaw) - x * Math.sin(f.yaw)) * s];
  p.at ??= [f.at[0], f.at[1] + (sit ? ({ sit: 0.27, chair: 0.46, squat: 0.22 }[f.pose] - 0.3) * s : 0), f.at[2], f.yaw];
  p.hands ??= { L: f.hands[0], R: f.hands[1] };
  if (sit) { p.clip ??= "sit"; p.feet ??= { L: at(w, 0.09, foot), R: at(-w, 0.09, foot) }; }
}

async function build(spec, figs = []) {
  const g = new Group(), seats = [];
  let veh = null, k = 0;
  for (const p of spec.parts) {
    if (p.char && !p.seat && figs[k]) stand(p, figs[k++]);
    if (p.veh) {
      if (!await C.loadCatalogVehicle(p.veh)) throw new Error(`no vehicle ${p.veh}`);
      veh = C.vehicle(p.veh, { forceBadge: false });
      g.userData.used = (g.userData.used || []).concat(veh);
      veh.object.userData.cSrc = `vehicles/veh-${p.veh}.glb.gz`; veh.object.userData.cPart = p;
      g.add(place(veh.object, p.at));
      const lean = veh.setKickstand?.(!!p.parked, true) || 0; veh.update(0, 0, 0);
      if (p.parked && !spec.parts.some((q) => q.seat)) veh.object.rotation.z += lean; // (on its stand, as live.js parks them)
    } else if (p.char) {
      if (!await C.loadChar(p.char)) throw new Error(`no character ${p.char}`);
      const c = C.character(p.char, { ...(p.hat !== undefined ? { hat: p.hat } : {}), ...(p.hair ? { hair: p.hair } : {}), ...(p.hairColor ? { hairColor: p.hairColor } : {}), ...(p.glasses !== undefined ? { glasses: p.glasses } : {}), ...(p.build != null ? { build: p.build } : {}), cards: false });
      c.object.userData.cSrc = `chars/people-${p.char}.glb.gz`; c.object.userData.cPart = p;
      if (p.seat) {
        C.mount(c, veh, p.seat, 0);
        if (p.at) { const [x = 0, y = 0, z = 0] = p.at; c.object.position.set(x, y, z); }
        if (p.scale) c.object.scale.multiplyScalar(p.scale);
        c.layer = npcLayer(c, C.rig());
        Object.assign(c.layer.st, { pose: "seat", dt: 1 / 30, living: { footDown: !!p.parked, pedalPhase: spec.pedal ?? null, vehKind: p.kind || veh.spec.class, vehSteer: 0, vehSpeed: p.parked ? 0 : 6 } });
      } else { g.add(c.object); c.play(p.clip || "idle", 0); place(c.object, p.at); if (p.scale) c.object.scale.multiplyScalar(p.scale); }
      for (let i = 0; i < 45; i++) { g.updateMatrixWorld(true); c.update(i === 0 ? (p.t ?? 0.3) : 1 / 30 * (p.seat ? 1 : 0)); }
      for (const h of p.hide || []) { const o = c.propObjs.get(h); if (o) o.visible = false; }
      if (p.wide) { c.object.scale.x *= p.wide; c.object.scale.z *= p.wide; }
      if (p.head) c.object.getObjectByName("head").scale.multiplyScalar(p.head); // (a child's head is bigger for its height)
      seats.push([c, p]);
      g.userData.used = (g.userData.used || []).concat(c);
    }
  }
  g.updateMatrixWorld(true);
  for (const [c, p] of seats) {
    const side = { L: 1, R: -1 }, at = p.seat === "seat" && !p.hands ? veh?.spec?.anchors || {} : {};
    if (at.grip_l && at.grip_r && /moto|bicycle|trike|scooter/.test(veh.spec.class + veh.spec.chassis + veh.spec.category)) { // fists closed on the grips: the wrists just behind and above them
      const w = p.grip ?? 1, k = c.object.getWorldScale(new Vector3()).x;
      p.hands = Object.fromEntries(Object.keys(side).map((s) => { const g = at[`grip_${s.toLowerCase()}`]; return [s, [g[0] * w + 0.01 * side[s], g[1] + 0.045 * k, g[2] - 0.065 * k]]; }));
    }
    for (const [s, t] of Object.entries(p.hands || {})) reach(c.object, `upperarm_${s}`, `forearm_${s}`, `hand_${s}`, new Vector3(...t), p.elbow || { x: 0.5 * side[s], y: -1, z: -0.3 });
    for (const [s, t] of Object.entries(p.feet || {})) reach(c.object, `thigh_${s}`, `shin_${s}`, `foot_${s}`, new Vector3(...t), p.knee || { x: 0.35 * side[s], y: 0.5, z: 1 });
  }
  g.updateMatrixWorld(true);
  return g;
}

const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };
/** The catalogue bodies carry their photo sheet as six flat projections (left, right, top, bottom, front, rear): each
 * one's map from metres to uv, found from the body's own corners, for the panes, which have no uv of their own. */
function projections(b) {
  const A = [[2, 1], [2, 0], [0, 1]]; // (the two axes seen along x, y, z)
  const out = {};
  for (let ax = 0; ax < 3; ax++) for (const sg of [1, -1]) {
    const pick = [];
    for (let i = 0; i < b.n; i++) if (b.N[i * 3 + ax] * sg > 0.8) pick.push(i);
    if (pick.length < 40) continue;
    const [c1, c2] = A[ax], fit = (c, k) => { // robust line: the median slope between far corners, then the median offset
      const sl = [], R = pick.length;
      for (let q = 0; q < 4000; q++) { const i = pick[(q * 7919) % R], j = pick[(q * 104729 + 13) % R], d = b.P[i * 3 + c] - b.P[j * 3 + c]; if (Math.abs(d) > 0.15) sl.push((b.UV[i * 2 + k] - b.UV[j * 2 + k]) / d); }
      const m = median(sl); return [m, median(pick.map((i) => b.UV[i * 2 + k] - m * b.P[i * 3 + c]))];
    };
    out[`${ax}${sg}`] = { c1, c2, u: fit(c1, 0), v: fit(c2, 1) };
  }
  return out;
}
function paneUV(m, pr) {
  const T = { P: [], N: [], UV: [], C: [], T: [] };
  for (let t = 0; t < m.I.length; t += 3) {
    const n = [0, 1, 2].map((k) => m.N[m.I[t] * 3 + k] + m.N[m.I[t + 1] * 3 + k] + m.N[m.I[t + 2] * 3 + k]), ax = [0, 1, 2].sort((a, b) => Math.abs(n[b]) - Math.abs(n[a]))[0];
    const q = pr[`${ax}${n[ax] < 0 ? -1 : 1}`] || pr[`${ax}${n[ax] < 0 ? 1 : -1}`];
    for (let e = 0; e < 3; e++) { const i = m.I[t + e]; T.P.push(...m.P.subarray(i * 3, i * 3 + 3)); T.N.push(...m.N.subarray(i * 3, i * 3 + 3)); T.UV.push(q.u[0] * m.P[i * 3 + q.c1] + q.u[1], q.v[0] * m.P[i * 3 + q.c2] + q.v[1]); T.C.push(1, 1, 1); T.T.push(0); }
  }
  return { ...m, n: T.T.length, P: Float32Array.from(T.P), N: Float32Array.from(T.N), UV: Float32Array.from(T.UV), C: Float32Array.from(T.C), T: Float32Array.from(T.T), I: Uint32Array.from(T.T.keys()) };
}

/** Every drawn mesh of the group in its frame: positions, normals, uv in its own sheet (null: vertex colours), linear colour, tint code. */
function meshes(g) {
  const out = [];
  const walk = (o, src, part) => {
    if (!o.visible) return;
    src = o.userData.cSrc || src; part = o.userData.cPart || part;
    if (o.isMesh && !/^_veh_|_(interior|steering_mesh|door_\w+_card)/.test(o.name) && !/^_veh_/.test(o.parent?.name || "")) {
      const a = o.geometry.attributes, n = a.position.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), v = new Vector3(), w = new Vector3(), b = new Vector3(), nn = new Vector3(), m3 = new Matrix3().getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < n; i++) {
        o.getVertexPosition(i, v); nn.fromBufferAttribute(a.normal, i);
        if (o.isSkinnedMesh) { b.fromBufferAttribute(a.position, i); w.copy(b).addScaledVector(nn, 0.001); o.applyBoneTransform(i, w); o.applyBoneTransform(i, b); nn.subVectors(w, b); }
        nn.applyMatrix3(m3).normalize().toArray(N, i * 3); v.applyMatrix4(o.matrixWorld).toArray(P, i * 3);
      }
      const f = (at, k, d) => { const r = new Float32Array(n * k).fill(d); if (at) for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) r[i * k + j] = at.getComponent(i, j); return r; };
      const map = !!part.veh ? !!a.uv && a.uv.count > 0 : o.isSkinnedMesh && !/^hat_/.test(o.name) && o.parent.children.find((q) => q.isSkinnedMesh) === o;
      const glass = /_glass/.test(o.name);
      out.push({ name: o.name, veh: !!part.veh, wheel: /wheel/.test(o.name), glass, sheet: map && !glass ? src : null, part, n, P, N, I: o.geometry.index ? Uint32Array.from(o.geometry.index.array) : Uint32Array.from({ length: n }, (_, i) => i),
        UV: f(a.uv, 2, 0), C: f(a.color, 3, 1), T: map && part.veh && !glass ? new Float32Array(n).fill(1) : f(a.tint, 1, 0) });
    }
    for (const ch of o.children) walk(ch, src, part);
  };
  walk(g, null, null);
  const body = out.filter((m) => m.veh && m.sheet).sort((a, b) => b.n - a.n)[0], pr = body && projections(body);
  return out.map((m) => (m.glass && pr ? { ...paneUV(m, pr), sheet: body.sheet } : m));
}

/** Meshes of one sheet joined, then reduced to `tris` triangles (borders of the sheet's islands may close up). */
function reduce(list, tris, share = 1) {
  const lift = share < 1 ? 0.006 : 0; // (the panes stand a little proud of the coarser body, which would cut through them)
  const n = list.reduce((s, m) => s + m.n, 0), P = new Float32Array(n * 3), A = new Float32Array(n * 9), T = new Float32Array(n), I = [];
  let o = 0;
  for (const m of list) {
    const out = m.glass ? lift : !m.sheet && !m.veh && !m.load ? 0.014 : 0; // (and hair over the coarser shirt)
    P.set(out ? m.P.map((x, i) => x + m.N[i] * out) : m.P, o * 3); T.set(m.T, o);
    for (let i = 0; i < m.n; i++) { const k = (o + i) * 9; A.set(m.N.subarray(i * 3, i * 3 + 3), k); A.set(m.UV.subarray(i * 2, i * 2 + 2), k + 3); A.set(m.C.subarray(i * 3, i * 3 + 3), k + 5); A[k + 8] = m.T[i]; }
    for (const i of m.I) I.push(i + o);
    o += m.n;
  }
  const idx = Uint32Array.from(I), sheet = !!list[0].sheet;
  let [R] = idx.length / 3 > tris ? S.simplifyWithAttributes(idx, P, 3, A, 9, sheet ? [0.35, 0.35, 0.35, 4, 4, 0, 0, 0, 0.5] : [0.35, 0.35, 0.35, 0, 0, 0.6, 0.6, 0.6, 0.5], null, tris * 3, share < 0.3 ? 0.6 : 0.2, sheet ? ["Permissive", "Prune"] : share < 0.1 ? ["Permissive", "Prune"] : list[0].wheel || share < 1 ? ["Permissive"] : []) : [idx];
  const used = new Map(), J = [];
  for (const i of R) { if (!used.has(i)) used.set(i, used.size); J.push(used.get(i)); }
  const keep = [...used.keys()], g = (a, w, at) => keep.flatMap((i) => Array.from(a.subarray(i * w + at[0], i * w + at[1]), (x) => +x.toFixed(4)));
  return { sheet: list[0].sheet, veh: list[0].veh, wheel: list[0].wheel, load: !!list[0].load, char: list[0].load ? null : list[0].part.char || null, pos: g(P, 3, [0, 3]), nrm: g(A, 9, [0, 3]), uv: sheet ? g(A, 9, [3, 5]) : null, col: g(A, 9, [5, 8]), tint: keep.map((i) => T[i]), idx: J };
}

/** The asset's load (tools/compose/loads.py), as one more mesh. */
function loadOf(name) {
  try {
    const { figs, groups: [g] } = JSON.parse(readFileSync(join(OUT, "loads", `${name}.json`), "utf8"));
    return [figs, !g ? [] : [{ name: "load", load: true, veh: false, wheel: false, glass: false, sheet: null, part: { char: "load" }, n: g.tint.length, P: Float32Array.from(g.pos), N: Float32Array.from(g.nrm), I: Uint32Array.from(g.idx), UV: new Float32Array(g.tint.length * 2), C: Float32Array.from(g.col), T: Float32Array.from(g.tint) }]];
  } catch (e) { if (e.code !== "ENOENT") throw e; return [[], []]; }
}

// of the budget's triangles, LOD0..3 (as tools/lod.py's); vehicles start at half: side by side at 8 m the halves can't be told
// apart, and every kit triangle costs about 4.5 times its bytes on the way in (tools/perf_heap.py's churn)
const SHARES = [1, 0.5, 0.22, 0.08], VEH_SHARES = [0.5, 0.3, 0.15, 0.06];
// LOD3 is what the 2D and 2.5D maps draw by the thousand, a few px each: at most FAR triangles for the whole asset
const FAR = 400;
const [OUT, ...only] = process.argv.slice(2);
const { MeshoptSimplifier: S } = await import(`file://${process.env.MESHOPT || join(ROOT, "node_modules/meshoptimizer")}/meshopt_simplifier.js`);
await S.ready;
mkdirSync(OUT, { recursive: true });
if (!await C.loadChars()) throw new Error("no characters");
const specs = JSON.parse(readFileSync(join(ROOT, "tools/compose/specs.json"), "utf8")).assets;
for (const [name, spec] of Object.entries(specs)) {
  if (only.length && !only.includes(name)) continue;
  const [figs, load] = loadOf(name), g = await build(spec, figs), all = [...meshes(g), ...load], key = (m) => `${m.veh ? "v" : "c"}|${m.sheet || ""}|${m.wheel ? "w" : ""}|${m.veh ? (m.part.parked && /kickstand/.test(m.name) ? "stand" : "") : m.part.char}`;
  const by = Map.groupBy(all, key), tris = { v: spec.tris?.veh ?? 4000, w: spec.tris?.wheel ?? 1600, c: spec.tris?.char ?? 2400, p: spec.tris?.p ?? 1000 };
  for (const u of g.userData.used) u.dispose?.(); // (the loader keeps 12 vehicles)
  const budget = (l) => Math.min(l.reduce((q, m) => q + m.I.length / 3, 0), l[0].load ? spec.tris?.load ?? 6000 : l[0].wheel ? Math.max(tris.w, 280 * l.length) : l[0].veh ? (l[0].sheet ? tris.v : 500) : l[0].sheet ? tris.c : tris.p);
  const levels = (spec.parts.some((p) => p.veh) ? VEH_SHARES : SHARES).map((share, lv) => {
    const L = [...by.values()], want = L.map((l) => budget(l) * (l[0].load || l[0].wheel ? Math.sqrt(share) : share)), cut = lv === 3 ? Math.min(1, FAR / want.reduce((x, y) => x + y, 0)) : 1;
    return L.map((l, i) => reduce(l, Math.max(24, Math.round(want[i] * cut)), share)).filter((g) => g.idx.length);
  }), groups = levels[0];
  const panes = all.filter((m) => m.veh && m.glass && m.sheet).flatMap((m) => Array.from({ length: m.I.length / 3 }, (_, t) => [0, 1, 2].map((e) => Array.from(m.UV.subarray(m.I[t * 3 + e] * 2, m.I[t * 3 + e] * 2 + 2)))));
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ name, pack: spec.pack, levels, panes }));
  console.log(name, all.reduce((s, x) => s + x.I.length / 3, 0), "→", groups.map((x) => `${x.sheet || "colours"} ${x.idx.length / 3}`).join(", "), "| LOD", levels.map((l) => l.reduce((q, x) => q + x.idx.length / 3, 0)).join(" "));
}
