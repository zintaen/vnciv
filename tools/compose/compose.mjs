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
import { Group, Vector3, Quaternion, Matrix3, Triangle } from "../../web/js/vendor/three/three.module.js";
import * as C from "../../web/js/ext/game/chars.js";
import { npcLayer, solveTwoBoneVectors } from "../../web/js/ext/game/pose.js";
import { sitBehind } from "../../web/js/ext/game/people/pillion.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const env = { base: `file://${ROOT}/web/`, fetch: async (u) => {
  try { const b = readFileSync(fileURLToPath(String(u))); return new Response(b); }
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
      const c = C.character(p.char, { ...(p.light && { lod: 1 }), ...(p.hat !== undefined ? { hat: p.hat } : {}), ...(p.hair ? { hair: p.hair } : {}), ...(p.hairColor ? { hairColor: p.hairColor } : {}), ...(p.glasses !== undefined ? { glasses: p.glasses } : {}), ...(p.build != null ? { build: p.build } : {}), cards: false });
      c.object.userData.cSrc = `chars/people-${p.char}.glb.gz`; c.object.userData.cPart = p;
      if (p.seat) {
        C.mount(c, veh, p.seat, 0);
        if (p.at) { const [x = 0, y = 0, z = 0] = p.at; c.object.position.set(x, y, z); }
        if (p.scale) c.object.scale.multiplyScalar(p.scale);
        const front = p.seat === "seat2" && seats.findLast(([, q]) => q.seat === "seat" && !q.at)?.[0];
        if (front) { g.updateMatrixWorld(true); sitBehind(c, veh, front, { id: 1, fare: /xeom/.test(front.id) }); c.layer.st.dt = 1 / 30; }
        else Object.assign((c.layer = npcLayer(c, C.rig())).st, { pose: "seat", dt: 1 / 30, living: { footDown: !!p.parked, pedalPhase: spec.pedal ?? null, vehKind: p.kind || veh.spec.class, vehSteer: 0, vehSpeed: p.parked ? 0 : 6 } });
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
    const pick = [...new Set(look([b], [[sg, 0, 0], [0, 0, sg], [0, -sg, 0]][ax], 500).id)].flatMap((t) => (t < 0 ? [] : [0, 1, 2].map((e) => b.I[t * 3 + e]))).filter((i) => b.N[i * 3 + ax] * sg > 0.6); // (what that view shows: the rest lies in pieces beside it, and on a light truck those were the most)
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
      if (process.env.STRAY && part.char && o.isSkinnedMesh) { const l = (Q, i, j) => Math.hypot(Q(i, 0) - Q(j, 0), Q(i, 1) - Q(j, 1), Q(i, 2) - Q(j, 2)), J = o.geometry.index.array, was = (i, k) => a.position.getComponent(i, k), now = (i, k) => P[i * 3 + k]; let most = 0, many = 0; for (let t = 0; t < J.length; t += 3) { let x = 0; for (let e = 0; e < 3; e++) { const i = J[t + e], j = J[t + (e + 1) % 3], l0 = l(was, i, j), l1 = l(now, i, j); if (l1 > 1.9 * l0) x = Math.max(x, l1 - l0); } if (x > 0.12) many++; most = Math.max(most, x); } console.log(`drawn ${part.char} ${(most * 100).toFixed(1)} cm, ${many} triangles over 12 cm`); } // (as people/torn.test.mjs)
      const f = (at, k, d) => { const r = new Float32Array(n * k).fill(d); if (at) for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) r[i * k + j] = at.getComponent(i, j); return r; };
      const map = !!part.veh ? !!a.uv && a.uv.count > 0 : !part.light && o.isSkinnedMesh && !/^hat_/.test(o.name) && o.parent.children.find((q) => q.isSkinnedMesh) === o;
      const glass = /_glass/.test(o.name);
      out.push({ name: o.name, veh: !!part.veh, wheel: /wheel/.test(o.name), glass, sheet: map && !glass ? src : null, person: !!part.light && o.isSkinnedMesh && !/^hat_/.test(o.name), part, n, P, N, I: o.geometry.index ? Uint32Array.from(o.geometry.index.array) : Uint32Array.from({ length: n }, (_, i) => i),
        UV: f(a.uv, 2, 0), C: f(a.color, 3, 1), T: map && part.veh && !glass ? new Float32Array(n).fill(1) : f(a.tint, 1, 0) });
    }
    for (const ch of o.children) walk(ch, src, part);
  };
  walk(g, null, null);
  const body = out.filter((m) => m.veh && m.sheet).sort((a, b) => b.n - a.n)[0], pr = body && projections(body);
  return out.map((m) => (m.glass && pr ? { ...paneUV(m, pr), sheet: body.sheet, pr } : m.veh && m.sheet ? { ...m, pr } : m));
}

const VIEWS = [[0, 0, 1], ...[[0, 14], [0.35, 10], [0.8, 8]].flatMap(([e, n]) => Array.from({ length: n }, (_, i) => { const a = ((i + (e ? 0.5 : 0)) / n) * Math.PI * 2; return [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)]; }))];
/** Draws the meshes as seen from `dir` (z up), px points across: → {id: the triangle in front at each point (-1: none), at(point) → [across, up] (m)}. */
function look(list, dir, px) {
  const [dx, dy, dz] = dir, h = Math.hypot(dx, dy), r = h > 1e-6 ? [-dy / h, dx / h, 0] : [1, 0, 0], u = [dy * r[2] - dz * r[1], dz * r[0] - dx * r[2], dx * r[1] - dy * r[0]], pts = list.map((m) => { // (the game's y is up)
    const o = new Float32Array(m.n * 3); for (let i = 0; i < m.n; i++) { const x = m.P[i * 3], y = -m.P[i * 3 + 2], z = m.P[i * 3 + 1]; o[i * 3] = x * r[0] + y * r[1] + z * r[2]; o[i * 3 + 1] = x * u[0] + y * u[1] + z * u[2]; o[i * 3 + 2] = x * dx + y * dy + z * dz; } return o; });
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; list.forEach((m, k) => { for (const i of m.I) { const x = pts[k][i * 3], y = pts[k][i * 3 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } });
  const s = px / Math.max(x1 - x0, y1 - y0, 1e-3), W = Math.ceil((x1 - x0) * s) + 1, H = Math.ceil((y1 - y0) * s) + 1, id = new Int32Array(W * H).fill(-1), Z = new Float32Array(W * H).fill(-1e9); let t = 0; const mid = [];
  list.forEach((m, k) => { const p = pts[k]; for (let q = 0; q < m.I.length; q += 3, t++) {
    const [a, b, c] = [m.I[q] * 3, m.I[q + 1] * 3, m.I[q + 2] * 3], ax = (p[a] - x0) * s, ay = (p[a + 1] - y0) * s, bx = (p[b] - x0) * s, by = (p[b + 1] - y0) * s, cx = (p[c] - x0) * s, cy = (p[c + 1] - y0) * s, D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    mid.push([(ax + bx + cx) / 3, (ay + by + cy) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3]); if (Math.abs(D) < 1e-6) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), Y = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5)); y <= Y; y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), X = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)); x <= X; x++) {
      const fx = x + 0.5 - ax, fy = y + 0.5 - ay, v = (fx * (cy - ay) - (cx - ax) * fy) / D, w = ((bx - ax) * fy - fx * (by - ay)) / D; if (v < 0 || w < 0 || v + w > 1) continue;
      const z = p[a + 2] + v * (p[b + 2] - p[a + 2]) + w * (p[c + 2] - p[a + 2]), o = y * W + x; if (z > Z[o]) { Z[o] = z; id[o] = t; }
    } } });
  return { W, H, id, Z, mid, at: (o) => [(o % W + 0.5) / s + x0, (Math.floor(o / W) + 0.5) / s + y0] };
}
/** Each corner's number, one for all that lie on one place, and the three edges of a triangle by those numbers. */
function weld(m) {
  const ids = new Map(), at = Array.from({ length: m.n }, (_, i) => { const k = [0, 1, 2].map((e) => Math.round(m.P[i * 3 + e] * 2e3)).join(); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
  return { at, edges: (t) => [0, 1, 2].map((e) => { const a = at[m.I[t * 3 + e]], b = at[m.I[t * 3 + ((e + 1) % 3)]]; return a < b ? a * 1e7 + b : b * 1e7 + a; }) };
}
/** The meshes with those of their triangles alone that somebody outside can see, from the road's height up to right above: what lies inside a body took most of a far copy's triangles. */
function outside(list) {
  const seen = new Uint8Array(list.reduce((q, m) => q + m.I.length / 3, 0));
  for (const d of VIEWS) { const L = look(list, d, 700); for (const t of L.id) if (t >= 0) seen[t] = 1; L.mid.forEach(([x, y, z], t) => { const o = Math.floor(y) * L.W + Math.floor(x); if (z > L.Z[o] - 0.004) seen[t] = 1; }); }
  let t0 = 0; return list.map((m) => {
    const T = m.I.length / 3, my = seen.subarray(t0, t0 + T), { edges } = weld(m); t0 += T;
    for (let k = 0; k < 2; k++) { // (small gaps in what is seen are closed: each hole is an edge that cannot be thinned out)
      const E = new Set(), add = []; for (let t = 0; t < T; t++) if (my[t]) for (const e of edges(t)) E.add(e);
      for (let t = 0; t < T; t++) if (!my[t] && edges(t).filter((e) => E.has(e)).length > 1) add.push(t); for (const t of add) my[t] = 1;
    }
    return { ...m, I: m.I.filter((_, i) => my[Math.floor(i / 3)]) };
  }).filter((m) => m.I.length);
}
/** The panels' edges brought together: a corner on the edge of one goes onto the nearest of another's within 2 cm (a pane's within `d` m), so that what is left of both is one skin (daylight showed between the doors, and body and pane tore apart; the gap itself is on the sheet). */
function zip(list, d = 0.05) {
  const parts = [], grid = new Map(), cell = (p, o = [0, 0, 0]) => p.map((x, e) => Math.floor(x / d) + o[e]).join();
  for (const m of list) {
    const { at, edges } = weld(m), top = [...at.keys()], root = (i) => { while (top[i] !== i) i = top[i] = top[top[i]]; return i; }, n = new Map(), rim = new Map(), size = new Map(); m.P = m.P.slice();
    for (let t = 0; t < m.I.length / 3; t++) { const [a, b, c] = [0, 1, 2].map((e) => root(at[m.I[t * 3 + e]])); top[b] = a; top[root(c)] = root(a); for (const e of edges(t)) n.set(e, (n.get(e) || 0) + 1); }
    const on = new Set(); for (const [e, k] of n) if (k === 1) { on.add(Math.floor(e / 1e7)); on.add(e % 1e7); }
    for (const i of new Set(m.I)) { const r = root(at[i]); size.set(r, (size.get(r) || 0) + 1); if (on.has(at[i])) { if (!rim.has(r)) rim.set(r, []); rim.get(r).push(i); } }
    for (const [r, l] of rim) parts.push({ m, l, n: size.get(r) });
  }
  parts.sort((a, b) => b.n - a.n).forEach(({ m, l }, k) => { const own = [];
    for (const i of l) { const p = Array.from(m.P.subarray(i * 3, i * 3 + 3)); let to = null, near = m.glass ? d : 0.02;
      for (let o = 0; o < 27; o++) for (const q of grid.get(cell(p, [(o % 3) - 1, (Math.floor(o / 3) % 3) - 1, Math.floor(o / 9) - 1])) || []) { const s = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (s < near) { near = s; to = q; } }
      if (to) m.P.set(to, i * 3); else own.push(p); }
    for (const p of own) { const c = cell(p); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(p); } });
  for (const m of list) m.zipped = true;
  return list;
}
/** A car's wheel as a round one of n sides: tyre, rim and hub in the colours it shows from outside, ring by ring (between open spokes it is dark). */
function round(m, n) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], m.P[i]); hi[i % 3] = Math.max(hi[i % 3], m.P[i]); }
  const c = lo.map((x, i) => (x + hi[i]) / 2), R = Math.max(hi[1] - lo[1], hi[2] - lo[2]) / 2, out = Math.sign(c[0]) || 1, L = look([m], [out, 0, 0], 128), rings = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
  L.id.forEach((t, o) => { const [a, up] = L.at(o), r = Math.hypot(a * out - -c[2], up - c[1]) / R, g = rings[Math.floor(r * 16)]; if (!g) return; g[3]++; const lit = Math.max(0.12, 1 - (Math.abs(out > 0 ? hi[0] : lo[0]) - L.Z[o]) / 0.09) * 0.75; if (t >= 0) for (let k = 0; k < 3; k++) g[k] += (lit * (m.C[m.I[t * 3] * 3 + k] + m.C[m.I[t * 3 + 1] * 3 + k] + m.C[m.I[t * 3 + 2] * 3 + k])) / 3; }); // (what lies behind the spokes is in the shade)
  const col = rings.map((g) => [0, 1, 2].map((k) => g[k] / Math.max(g[3], 1))), lum = col.map((q) => q[0] * 0.21 + q[1] * 0.72 + q[2] * 0.07), top = Math.max(...lum.slice(0, 13)), edge = Math.max(9, Math.min(12, lum.slice(0, 13).findLastIndex((x) => x > Math.max(0.04, 0.35 * top)) + 1)), rt = edge / 16;
  const mean = (a, b) => [0, 1, 2].map((k) => col.slice(a, b).reduce((q, x) => q + x[k], 0) / (b - a)), tyre = mean(13, 15), P = [], N = [], C = [], I = [];
  const ring = (x, r, nx, nr, k) => { const at = P.length / 3; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2, C_ = Math.cos(a), S_ = Math.sin(a); P.push(x, c[1] + r * R * C_, c[2] + r * R * S_); N.push(nx, nr * C_, nr * S_); C.push(...k); } return at; };
  const join = (a, b) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n, q = [a + i, b + i, b + j, a + i, b + j, a + j]; I.push(...(out > 0 ? q : q.toReversed())); } };
  const xo = out > 0 ? hi[0] : lo[0], w = hi[0] - lo[0], far = n < 9, hub = P.length / 3; P.push(xo - out * 0.03, c[1], c[2]); N.push(out, 0, 0); C.push(...mean(0, far ? edge : 4));
  const fan = (r) => { for (let i = 0; i < n; i++) I.push(...(out > 0 ? [hub, r + i, r + ((i + 1) % n)] : [hub, r + ((i + 1) % n), r + i])); };
  if (far) fan(ring(xo - out * 0.03, 1, out, 0, tyre)); // (on the maps: a light middle that turns into the tyre's black)
  else { const r1 = ring(xo - out * 0.03, rt * 0.55, out, 0, mean(4, 7)), r2 = ring(xo - out * 0.02, rt, out, 0, mean(edge - 2, edge)); fan(r1); join(r1, r2); join(ring(xo - out * 0.004, rt, out, 0, tyre), ring(xo - out * 0.12 * w, 1, out * 0.6, 0.8, tyre)); }
  join(ring(xo - out * 0.12 * w, 1, out * 0.6, 0.8, tyre), ring(xo - out * 0.9 * w, 1, -out * 0.5, 0.85, tyre));
  return { ...m, n: P.length / 3, P: Float32Array.from(P), N: Float32Array.from(N), C: Float32Array.from(C), UV: new Float32Array((P.length / 3) * 2), T: new Float32Array(P.length / 3), I: Uint32Array.from(I), whole: true };
}
/** A triangle whose corners lie on two pieces of the sheet drew all that is between them, as a shard: it takes its picture from the view that it faces (paneUV). */
function flat(g, pr) {
  if (!pr) return g; const o = { ...g, pos: [...g.pos], nrm: [...g.nrm], uv: [...g.uv], col: [...g.col], tint: [...g.tint], idx: [...g.idx] }, s = median(Object.values(pr).map((q) => Math.abs(q.u[0]))), P = (i) => g.pos.slice(i * 3, i * 3 + 3);
  for (let t = 0; t < g.idx.length; t += 3) {
    const v = [0, 1, 2].map((e) => g.idx[t + e]), p = v.map(P); if ([0, 1, 2].every((e) => { const a = v[e], b = v[(e + 1) % 3]; return Math.hypot(g.uv[a * 2] - g.uv[b * 2], g.uv[a * 2 + 1] - g.uv[b * 2 + 1]) < 1.6 * s * Math.hypot(...p[e].map((x, k) => x - p[(e + 1) % 3][k])) + 0.006; })) continue;
    const n = new Vector3(...p[1]).sub(new Vector3(...p[0])).cross(new Vector3(...p[2]).sub(new Vector3(...p[0]))).toArray(), ax = [0, 1, 2].sort((a, b) => Math.abs(n[b]) - Math.abs(n[a]))[0], q = pr[`${ax}${n[ax] < 0 ? -1 : 1}`] || pr[`${ax}${n[ax] < 0 ? 1 : -1}`]; if (!q) continue;
    v.forEach((i, e) => { o.idx[t + e] = o.tint.length; o.pos.push(...p[e]); o.nrm.push(...g.nrm.slice(i * 3, i * 3 + 3)); o.uv.push(q.u[0] * p[e][q.c1] + q.u[1], q.v[0] * p[e][q.c2] + q.v[1]); o.col.push(...g.col.slice(i * 3, i * 3 + 3)); o.tint.push(g.tint[i]); });
  }
  return o;
}
/** Normals by the shape that is left: smooth over a bend, sharp where two faces meet at more than 38 degrees (those of the whole body, on a corner here and there, made a thin one look crumpled). */
function shade(g) {
  const T = g.idx.length / 3, F = [], U = [], at = new Map(), key = (i) => `${g.pos[i * 3]},${g.pos[i * 3 + 1]},${g.pos[i * 3 + 2]}`;
  for (let t = 0; t < T; t++) { const [a, b, c] = [0, 1, 2].map((e) => g.pos.slice(g.idx[t * 3 + e] * 3, g.idx[t * 3 + e] * 3 + 3)), n = new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...c).sub(new Vector3(...a))); F.push(n); U.push(n.clone().normalize()); for (let e = 0; e < 3; e++) { const k = key(g.idx[t * 3 + e]); if (!at.has(k)) at.set(k, []); at.get(k).push(t); } }
  const o = { ...g, pos: [], nrm: [], uv: g.uv && [], col: [], tint: [], idx: [] }, had = new Map(), n = new Vector3();
  for (let i = 0; i < g.idx.length; i++) { const v = g.idx[i], t = Math.floor(i / 3); n.set(0, 0, 0); for (const f of at.get(key(v))) if (U[f].dot(U[t]) > 0.79) n.add(F[f]); n.normalize(); const q = n.toArray().map((x) => +x.toFixed(3)), k = `${v}|${q}`;
    if (!had.has(k)) { had.set(k, o.tint.length); o.pos.push(...g.pos.slice(v * 3, v * 3 + 3)); o.nrm.push(...q); if (g.uv) o.uv.push(...g.uv.slice(v * 2, v * 2 + 2)); o.col.push(...g.col.slice(v * 3, v * 3 + 3)); o.tint.push(g.tint[v]); } o.idx.push(had.get(k)); }
  return o;
}

/** A made part as a mesh again: the maps' level of a vehicle is thinned out of its first one (out of the whole bodies whole shells went: 63 of 144 were four wheels or a bicycle without its rider on the map). */
const again = (g) => ({ ...g, n: g.tint.length, P: Float32Array.from(g.pos), N: Float32Array.from(g.nrm), C: Float32Array.from(g.col), UV: Float32Array.from(g.uv || new Array(g.tint.length * 2).fill(0)), T: Float32Array.from(g.tint), I: Uint32Array.from(g.idx.filter((_, i) => !down(g, i - (i % 3)))), part: { char: g.char }, person: g.person, body: true });
const down = (g, t) => { const [a, b, c] = [0, 1, 2].map((e) => new Vector3().fromArray(g.pos, g.idx[t + e] * 3)), n = b.sub(a).cross(c.sub(a)); return n.y < -0.95 * n.length(); }; // (the maps look from above)
/** Meshes of one sheet joined, then reduced to `tris` triangles (borders of the sheet's islands may close up). */
function reduce(list, tris, share = 1) {
  const lift = share < 1 && !list[0].zipped ? 0.006 : 0; // (the panes stand a little proud of the coarser body, which would cut through them)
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
  let [R] = idx.length / 3 > tris && !list[0].whole ? S.simplifyWithAttributes(idx, P, 3, A, 9, sheet ? [0.35, 0.35, 0.35, 4, 4, 0, 0, 0, 0.5] : [0.35, 0.35, 0.35, 0, 0, 0.6, 0.6, 0.6, 0.5], null, tris * 3, share < 0.3 ? 0.6 : 0.2, list[0].body ? ["Permissive"] : sheet ? ["Permissive", "Prune"] : share < 0.1 ? ["Permissive", "Prune"] : list[0].wheel || share < 1 ? ["Permissive"] : []) : [idx];
  const used = new Map(), J = [];
  for (const i of R) { if (!used.has(i)) used.set(i, used.size); J.push(used.get(i)); }
  const keep = [...used.keys()], g = (a, w, at) => keep.flatMap((i) => Array.from(a.subarray(i * w + at[0], i * w + at[1]), (x) => +x.toFixed(4)));
  return { sheet: list[0].sheet, veh: list[0].veh, wheel: list[0].wheel, load: !!list[0].load, ...(list[0].person && { person: true }), char: list[0].load ? null : list[0].part.char || null, pos: g(P, 3, [0, 3]), nrm: g(A, 9, [0, 3]), uv: sheet ? g(A, 9, [3, 5]) : null, col: g(A, 9, [5, 8]), tint: keep.map((i) => T[i]), idx: J };
}

/** How far (m) the thinned triangles of a person lie from the figure they were made of, and the farthest place: cloth spanned from the trunk to the elbow is 10 cm and more off. */
function stray(g, list) {
  const T = [], a = new Vector3(), b = new Vector3(), c = new Vector3(), q = new Vector3(), n = new Vector3(), tri = new Triangle(); let worst = [0];
  for (const m of list) for (let t = 0; t < m.I.length; t += 3) { const [x, y, z] = [0, 1, 2].map((e) => new Vector3().fromArray(m.P, m.I[t + e] * 3)), mid = x.clone().add(y).add(z).divideScalar(3); T.push([x, y, z, mid, Math.max(mid.distanceTo(x), mid.distanceTo(y), mid.distanceTo(z))]); }
  for (let t = 0; t < g.idx.length; t += 3) {
    a.fromArray(g.pos, g.idx[t] * 3); b.fromArray(g.pos, g.idx[t + 1] * 3); c.fromArray(g.pos, g.idx[t + 2] * 3); const k = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.04));
    for (let i = 0; i <= k; i++) for (let j = 0; i + j <= k; j++) { q.copy(a).multiplyScalar(1 - (i + j) / k).addScaledVector(b, i / k).addScaledVector(c, j / k); let d = 9; for (const [x, y, z, mid, r] of T) { if (q.distanceTo(mid) - r > d) continue; d = Math.min(d, tri.set(x, y, z).closestPointToPoint(q, n).distanceTo(q)); if (d <= worst[0]) break; } if (d > worst[0]) worst = [d, ...q.toArray().map((x) => +x.toFixed(2))]; }
  }
  return worst;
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
/** The models of the streets (web/js/ext/street/fleet.js) as they are seen from 30 m on: st_<id> as each drives, pk_<id> a two-wheeler on its stand. By rule, no rows in specs.json:
 *  pack "fleet", sheet "models"; whose paint has a mask (vehicles/paint/paint.json) takes the colour it is given. Only two levels: the role-play draws the first at any distance, the maps the last. */
{
  const V = join(ROOT, "web/assets/game/vehicles"), man = JSON.parse(readFileSync(join(V, "manifest.json"))).vehicles, paint = JSON.parse(readFileSync(join(V, "paint/paint.json")));
  const names = new Set(readFileSync(join(ROOT, "web/js/ext/street/fleet.js"), "utf8").match(/\w+/g)), WHO = ["woman", "man", "office_f", "office", "univ_student", "rider", "sunjacket_f", "shorts_m"]; let n = 0;
  for (const id of Object.keys(man).filter((k) => names.has(k)).sort()) {
    const { category: c, colors, dims_m, anchors } = man[id], own = paint[id], v = { veh: id, tile: dims_m[0] > 10 ? 512 : 256, ...(own ? { body: colors[0] } : { paint: false }) }, two = c === "moto" || c === "bicycle", nonla = c === "bicycle" && n % 2;
    const base = { pack: "fleet", atlas: "models", far: [0, 3], tris: c === "trike" ? { veh: 2400, wheel: 1000, char: 1200, p: 400 } : { veh: two ? 1500 : dims_m[0] > 9 ? 5000 : dims_m[0] > 5.2 ? 4000 : 3200, wheel: c === "bicycle" ? 1000 : 520, char: 1200, p: 400 } };
    if (own) base.colours = own.colours;
    if (two) specs[`pk_${id}`] = { ...base, parts: [{ ...v, parked: true }] };
    specs[`st_${id}`] = { ...base, ...(c === "moto" && { seat2: anchors.seat2.slice(1) }), parts: [v, ...(two ? [{ char: WHO[n++ % 8], light: true, seat: "seat", hat: nonla ? "hat_nonla" : "hat_helmet" }] : id === "trike_xichlo" ? [{ char: "cyclo_driver", light: true, seat: "seat" }] : c === "trike" ? [{ char: "rider", light: true, seat: "seat", hat: "hat_helmet" }] : [])] };
  }
  // What is put on them (fleet.js addsOf): a cube of 1 m, drawn at any size and colour (a taxi's sign, a courier's box, the services' lamps), and veh_cargo's goods, from the seat behind.
  const L = join(OUT, "loads"), G = JSON.parse(readFileSync(join(L, "veh_cargo.json"))), [, y, z] = man[specs.veh_cargo.parts[0].veh].anchors.seat2, cube = { pos: [], nrm: [], col: [], tint: [], idx: [] };
  G.groups[0].pos = G.groups[0].pos.map((q, i) => q - [0, y, z][i % 3]);
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) { const o = cube.tint.length; for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [], m = [0, 0, 0]; m[ax] = s; p[ax] = s / 2; p[(ax + 1) % 3] = u * s / 2; p[(ax + 2) % 3] = w / 2; cube.pos.push(...p); cube.nrm.push(...m); cube.col.push(1, 1, 1); cube.tint.push(1); } cube.idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  for (const [n, load] of [["add_box", { figs: [], groups: [cube] }], ["add_goods", G]]) { writeFileSync(join(L, `${n}.json`), JSON.stringify(load)); specs[n] = { pack: "fleet", atlas: "models", far: [0, 3], tris: { load: 1600 }, parts: [] }; }
}
const FOUR = new Set(Object.entries(JSON.parse(readFileSync(join(ROOT, "web/assets/game/vehicles/manifest.json"))).vehicles).filter(([, v]) => /car|truck|bus/.test(v.category)).map(([k]) => k)); // (their bodies and wheels: outside, round, shade)
for (const [name, spec] of Object.entries(specs)) {
  if (only.length && !only.includes(name)) continue;
  const [figs, load] = loadOf(name), g = await build(spec, figs), car = spec.parts.some((p) => FOUR.has(p.veh)), drawn = meshes(g), seen = car ? outside(drawn) : drawn, all = [...(car ? [...zip(seen.filter((m) => m.veh && !m.wheel)), ...seen.filter((m) => !m.veh || m.wheel)] : seen), ...load], key = (m) => `${m.veh ? "v" : "c"}|${m.sheet || ""}|${m.wheel ? "w" : ""}|${m.veh ? (m.part.parked && /kickstand/.test(m.name) ? "stand" : "") : `${m.part.char}${m.person ? "|person" : ""}`}`;
  const by = Map.groupBy(all, key), tris = { v: spec.tris?.veh ?? 4000, w: spec.tris?.wheel ?? 1600, c: spec.tris?.char ?? 2400, p: spec.tris?.p ?? 1000 };
  for (const u of g.userData.used || []) u.dispose?.(); // (the loader keeps 12 vehicles)
  const count = (l) => l.reduce((q, m) => q + m.I.length / 3, 0), budget = (l) => Math.min(count(l), l[0].load ? spec.tris?.load ?? 6000 : l[0].wheel ? Math.max(tris.w, spec.far ? 0 : 280 * l.length) : l[0].veh ? (l[0].sheet ? tris.v : 500) : l[0].sheet || l[0].person ? tris.c : tris.p);
  let first = null; const rides = spec.parts.some((p) => p.veh), levels = (rides ? VEH_SHARES : SHARES).map((share, lv) => {
    if (spec.far && !spec.far.includes(lv)) return [];
    const L = [...by.values()].map((l) => (car && l[0].wheel ? l.map((m) => round(m, lv === 3 ? 8 : lv ? 10 : 14)) : l)), made = L.reduce((q, l) => q + (l[0].whole ? count(l) : 0), 0), want = L.map((l) => (l[0].whole ? 0 : budget(l) * (l[0].load || l[0].wheel ? Math.sqrt(share) : share))), cut = lv === 3 ? Math.min(1, (FAR - made) / want.reduce((x, y) => x + y, 0)) : 1;
    let made1; for (let k = 1; k > 0.2; k *= 0.9) { made1 = L.map((l, i) => reduce((rides || spec.far) && lv === 3 && !l[0].whole && first[i].idx.length ? [again(first[i])] : l, Math.max(Math.round(24 * k), Math.round(want[i] * cut * k)), share)); if (lv < 3 || made1.reduce((q, x) => q + x.idx.length / 3, 0) <= FAR + 20) break; } // (small parts keep more than their share)
    made1 = made1.map((g) => (car && g.veh && !g.wheel ? shade(g.sheet ? flat(g, L.flat().find((m) => m.pr)?.pr) : g) : g)); first ??= made1;
    if (process.env.STRAY) made1.forEach((g, i) => { if (process.env.DUMP && g.char && !lv) writeFileSync(join(OUT, `src-${name}-${i}.json`), JSON.stringify({ src: L[i].map((m) => ({ pos: Array.from(m.P, (x) => +x.toFixed(4)), idx: [...m.I], tint: [...m.T] })), out: { pos: g.pos, idx: g.idx, tint: g.tint, nrm: g.nrm } })); if (g.char && g.idx.length) console.log(`stray ${name} ${L[i][0].part.char} L${lv} ${L[i][0].sheet ? "body" : "parts"} ${g.idx.length / 3} ${stray(g, L[i]).map((x, k) => (k ? x : (x * 100).toFixed(1) + " cm")).join(" ")}`); });
    made1.forEach((g, i) => { if (g.sheet && first[i].idx.length > 300 && g.idx.length < 60) throw new Error(`${name}: nothing is left of ${L[i][0].name} at level ${lv}`); });
    return made1.filter((g) => g.idx.length);
  }), groups = levels[0];
  const panes = all.filter((m) => m.veh && m.glass && m.sheet).flatMap((m) => Array.from({ length: m.I.length / 3 }, (_, t) => [0, 1, 2].map((e) => Array.from(m.UV.subarray(m.I[t * 3 + e] * 2, m.I[t * 3 + e] * 2 + 2)))));
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ name, pack: spec.pack, ...(spec.far && { spec }), levels, panes }));
  console.log(name, all.reduce((s, x) => s + x.I.length / 3, 0), "→", groups.map((x) => `${x.sheet || "colours"} ${x.idx.length / 3}`).join(", "), "| LOD", levels.map((l) => l.reduce((q, x) => q + x.idx.length / 3, 0)).join(" "));
}
