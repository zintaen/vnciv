// The vehicles parked along the measured streets: a few models (tools/blender/parked.py) near and far, each in its own
// paint, merged by stretches of the street. Rows: [kind ("cars" | "bikes"), x, y, height, turn, a, which model (0–1), which paint (0–1), which street, the fall under it from side to side (m/m)], semi.js rowOf.
import { CanvasTexture, Euler, Matrix4, Mesh, Quaternion, SRGBColorSpace, Vector3 } from "../../../vendor/three/three.module.js";
import { parseGlbRaw } from "../chars.js";
import { Mesh3, col } from "./mesh.js";
import { shown, SHADOW_ONLY } from "../shown.js";
import { drawPlateToCanvas, makePlateSpec } from "../world/plates.js";

/** Paints as they stand in a street's photos: the frequent ones come more than once. */
const PAINT = { cars: ["#ffffff", "#a3161c", "#666b71", "#f6f6f4", "#8f9397", "#565a60", "#fbfbf9", "#24406e", "#5b5f63", "#ffffff", "#6e1a1c"], bikes: ["#efeee9", "#34373b", "#b3201f", "#3a3d40", "#24447c", "#efeee9", "#8b8f93", "#a8272a", "#202224", "#4f6f8c", "#34373b", "#c9b9a4", "#7c1c20"] };
const SOON = 2, NEAR = 16, STRETCH = 12, AWAY = 45, CLOSE = 6, MANY = 8, WIDE = 9, CARS = 2; // m from the camera to a stretch's box: the near models (cars, few and large, 2.2 times as far); its length; as near a stretch keeps its vehicles; motorbikes nearer than CLOSE, MANY at most, and cars nearer than WIDE, CARS at most, stand one by one in their finest level

const MODELS = { cars: ["car_toyota_vios", "car_honda_crv", "car_mazda_cx5", "car_hyundai_accent", "car_toyota_innova"], bikes: ["honda_vision", "honda_wave_rs", "yamaha_sirius", "honda_sh"] };

/** Where each model's plates sit, [place, turn, size]: from assets/game/vehicles/manifest.json (life.test.mjs compares), whose 1.4 MB no first view waits for. */
export const PLATES = {
  car_toyota_vios: [[[0.0, 0.484, 2.2302], [0.0161, 0.0, 0.0], [0.52, 0.11]], [[0.0, 0.748, -2.1139], [-0.4229, 3.1416, 0.0], [0.33, 0.165]]],
  car_honda_crv: [[[0.0, 0.54, 2.3704], [-0.0875, 0.0, 0.0], [0.52, 0.11]], [[0.0, 0.74, -2.2279], [-0.2866, 3.1416, 0.0], [0.52, 0.11]]],
  car_mazda_cx5: [[[0.0, 0.484, 2.3077], [-0.1734, 0.0, 0.0], [0.52, 0.11]], [[0.0, 0.884, -2.1737], [-0.132, 3.1416, 0.0], [0.33, 0.165]]],
  car_hyundai_accent: [[[0.0, 0.404, 2.2499], [0.0018, 0.0, 0.0], [0.52, 0.11]], [[0.0, 0.756, -2.1647], [-0.3494, 3.1416, 0.0], [0.33, 0.165]]],
  car_toyota_innova: [[[0.0, 0.516, 2.3974], [-0.0292, 0.0, 0.0], [0.52, 0.11]], [[0.0, 0.924, -2.2686], [-0.1431, 3.1416, 0.0], [0.33, 0.165]]],
  honda_vision: [[[0.0, 0.4235, -0.9769], [-0.24, 3.1416, 0.0], [0.19, 0.14]]],
  honda_wave_rs: [[[0.0, 0.5315, -0.9423], [-0.24, 3.1416, 0.0], [0.19, 0.14]]],
  yamaha_sirius: [[[0.0, 0.5195, -0.9087], [-0.24, 3.1416, 0.0], [0.19, 0.14]]],
  honda_sh: [[[0.0, 0.7655, -1.1178], [-0.24, 3.1416, 0.0], [0.19, 0.14]]],
};
/** The colours a model was sold in (the same manifest's `colors`, the same test); each copy takes the one nearest the paint its row has, so how often a colour comes stays as the street's photos have it. No entry: the street's paint itself. */
export const COLOURS = { honda_vision: ["#f2efe6", "#232730", "#1e3a6d", "#8d1d24", "#d6ccb8"] };
const own = new Map(); /** The paint of row q's vehicle, a model `id`. */
export function paintOf(id, kind, at) {
  const c = PAINT[kind][Math.floor(at * PAINT[kind].length)], k = id + c, L = COLOURS[id]; if (!L) return col(c); if (own.has(k)) return own.get(k);
  const w = col(c), far = (x) => col(x).reduce((s, v, i) => s + (Math.sqrt(v) - Math.sqrt(w[i])) ** 2, 0), best = L.reduce((a, b) => (far(b) < far(a) ? b : a)); own.set(k, col(best)); return own.get(k);
}
const FAR = 200; // m across: the sun's far cascade, where a motorbike is five texels
/** → {set(rows, now), tick(camera), bikes(), take(row), give(row), model(row), body(row), onMerge} (the last ones: a motorbike out of its row, for physics/street.js): what stands in each stretch of the street. A stretch whose rows changed is merged
 *  anew once its models are here, 6 ms of it a frame, and not before the camera is away from it (now: at once), so nobody sees a
 *  vehicle appear. material(picture), shade (what darkens the ground under them): the scene's; onChange(rows): all that stand now. */
export function park({ add, material, shade, aniso, keep, onChange, plates }) {
  const sheet = globalThis.document && plates ? plates(keep(numbers(aniso))) : null; let first = true, all = false; // (the numbers are invented. first: the first view stands on two models of cars and no close motorbike; the others come after it)
  shown.then(() => { first = false; for (const q of MODELS.cars.slice(SOON)) model(q); }).then(() => Promise.all(MODELS.cars.slice(SOON).map(model))).then(() => { all = true; for (const p of parts.values()) if (p.want.some((q) => q[0] === "cars")) p.dirty = true; });
  const fine = new Map(), close = new Map(), models = new Map(), parts = new Map(), out = new Map(), bodies = new Map(); // (out: row → {p, back: [what puts it back]}, taken by the physics; bodies: its own mesh by model and paint) // stretch → {want, rows (drawn), sig, dirty, now, mesh: [[near, far]], dim}
  const model = (id) => models.get(id) || models.set(id, load(id).then(([levels, map]) => { map.anisotropy = aniso; models.set(id, { levels, mat: painted(material(keep(map))) }); }, (e) => { models.set(id, { levels: null }); console.warn("parked vehicles:", e); })).get(id);
  const which = (q) => { const L = MODELS[q[0]]; return L[Math.floor(q[6] * (q[0] === "cars" && !all ? SOON : L.length))]; }, drop = (x) => { x?.geometry.dispose(); x?.removeFromParent(); };
  let work = null, drawn = 0; // the merge under way; when the last frame was (ms)
  const tell = () => onChange([...parts.values()].flatMap((p) => p.rows || p.want));
  const id = (q) => `${q[0]}@${q[5].toFixed(1)}|${q[8]}`; // (one vehicle's runs in its stretch's meshes: mesh.js runsOf)
  /** One stretch merged anew, a model's level at a time: what stood there stays drawn until the new one is whole. */
  function* merge(p) {
    const by = new Map(), under = new Mesh3(), old = [...p.mesh.flat(), p.dim, p.cast, p.nos], rows = p.want, sig = p.sig, at = new Map(), shades = new Map(), numbers = new Map(), mesh = [], made = [];
    for (const q of rows) { const k = which(q); (by.get(k) || by.set(k, []).get(k)).push([[...q.slice(0, 6), paintOf(k, q[0], q[7]), q[9]], q]); const u0 = under.i.length; shades.set(q, [u0, 0, under.p.length]); dim(under, q, sides(q, rows)); shades.get(q)[1] = under.i.length; }
    for (const [k, list] of by) { const { levels, mat } = models.get(k); if (!levels) continue; const pair = []; mesh.push(pair);
      for (const v of levels) { const m = new Mesh3(); for (const [row, q] of list) { const i0 = m.i.length; m.tag(id(q)); put(m, v, row); if (v === levels[0]) at.set(q, [mesh.length - 1, i0, m.i.length]); else at.get(q).push(i0, m.i.length); }
        const x = add(m, mat, "street-parked"); if (x) { x.visible = false; x.userData.reach = list[0][1][0] === "cars" ? 2.2 : 1; made.push(x); }
        pair.push(x); yield; } }
    const no = new Mesh3(); if (sheet) for (const q of rows) { const i0 = no.i.length; for (const f of PLATES[which(q)]) number(no, f, q); numbers.set(q, [i0, no.i.length]); }
    const nos = no.count ? add(no, sheet, "street-numbers", { recv: false, reach: 40 }) : null; if (nos) made.push(nos);
    const dark = new Mesh3(), casts = new Map(); let wide = 0; for (const kind of ["cars", "bikes"]) { for (const [k, list] of by) if (list[0][1][0] === kind && models.get(k).levels) for (const [row, q] of list) { const i0 = dark.i.length; dark.tag(id(q)); put(dark, models.get(k).levels[1], row); casts.set(q, [i0, dark.i.length]); } if (kind === "cars") wide = dark.i.length; }
    const cast = add(dark, shade, "street-parked-shadows", { cast: true, recv: false }); if (cast) { made.push(cast); cast.layers.set(SHADOW_ONLY); const g = cast.geometry; g.setDrawRange(0, 0); cast.onBeforeShadow = (_r, _o, _c, c) => g.setDrawRange(0, c.right - c.left > FAR ? wide : Infinity); cast.onAfterShadow = () => g.setDrawRange(0, 0); } // (all their shadows in one: the far models', in the far cascade only the cars')
    if (p.sig !== sig) { made.forEach(drop); return; } // (the rows changed meanwhile: dirty still, so merged again)
    const gone = [...out].filter(([, t]) => t.p === p).map(([q]) => q); for (const q of gone) out.delete(q); if (gone.length) api.onMerge?.(gone); // (they stand in the new mesh)
    old.forEach(drop); for (const [q, c] of close) if (c.p === p) { drop(c.x); close.delete(q); }
    Object.assign(p, { at, mesh, under: shades, numbers, nos, cast, casts, dim: add(under, shade, "street-shade", { recv: false }), rows, dirty: false });
  }
  const up = (ix, i0, i1) => { ix.addUpdateRange(i0, i1 - i0); ix.needsUpdate = true; }; // (only its own part goes to the GPU: a stretch's index is megabytes)
  /** Shows or hides one vehicle in its stretch's near mesh (its triangles drawn or folded to a point). */
  function fold({ p, q, keepI }, away) {
    const [k, i0, i1] = p.at.get(q), ix = p.mesh[k][0].geometry.index; if (away) { const c = { keepI: ix.array.slice(i0, i1) }; ix.array.fill(ix.array[i0], i0, i1); up(ix, i0, i1); return c.keepI; }
    ix.array.set(keepI, i0); up(ix, i0, i1);
  }
  /** Folds the triangles i0 … i1 of a mesh to a point → what puts them back. */
  const hide = (mesh, i0, i1) => { const ix = mesh.geometry.index, kept = ix.array.slice(i0, i1); ix.array.fill(ix.array[i0], i0, i1); up(ix, i0, i1); return () => { ix.array.set(kept, i0); up(ix, i0, i1); }; };
  /** Beside row q's vehicle one has gone or come back: the shades of those that stand there reach as far as they do now. */
  const ease = (p, q) => { if (!p.dim) return; const L = p.rows.filter((v) => !out.has(v)), { position: X, color: K } = p.dim.geometry.attributes; for (const v of L) { if (v === q || v[0] !== q[0] || Math.hypot(v[1] - q[1], v[2] - q[2]) > 2 * SHADE[v[0]][1]) continue; const m = new Mesh3(), at = p.under.get(v)[2]; dim(m, v, sides(v, L)); X.array.set(m.p, at); K.array.set(m.c, at); for (const a of [X, K]) { a.addUpdateRange(at, m.p.length); a.needsUpdate = true; } } };
  /** The vehicles within reach in their finest level, one more or one less a frame. */
  function step({ position: C, matrixWorld: { elements: E } }) {
    const d = (q) => { const x = q[1] - C.x, y = q[3] + 0.6 - C.y, z = -q[2] - C.z; return Math.hypot(x, y, z) + (x * E[8] + y * E[9] + z * E[10] > (q[0] === "cars" ? 3 : 1) ? WIDE + 2 : 0); }; // (what is behind the camera takes no place)
    const reach = (q) => (q[0] === "cars" ? WIDE : CLOSE), free = { cars: CARS, bikes: MANY }; for (const q of close.keys()) free[q[0]]--;
    for (const [q, c] of close) if (d(q) > reach(q) + 1) { drop(c.x); fold(c, false); close.delete(q); return; }
    let best = null, D = 1; for (const p of parts.values()) if (p.at) for (const q of p.at.keys()) if (free[q[0]] > 0 && !close.has(q) && !out.has(q)) { const e = d(q) / reach(q); if (e < D) { D = e; best = { p, q }; } }
    if (!best || first) return; const id = which(best.q), lv = fine.get(id);
    if (!lv) { fine.set(id, "wait"); load(id + "-close").then(([L]) => fine.set(id, L.find(Boolean)), (e) => console.warn("parked vehicles:", e)); return; }
    if (lv === "wait") return;
    const q = best.q, m = new Mesh3(); put(m, lv, [...q.slice(0, 6), paintOf(id, q[0], q[7]), q[9]]); const x = add(m, models.get(id).mat, "street-parked"); best.keepI = fold(best, true); close.set(q, { ...best, x });
  }
  const colour = (q) => paintOf(which(q), q[0], q[7]);
  const api = {
    onMerge: null,
    /** They lean on their side stands from now on, `a` rad to the left. */
    lean(a) { if (a === LEAN) return; LEAN = a; for (const x of bodies.values()) drop(x); bodies.clear(); for (const p of parts.values()) p.dirty = p.now = true; },
    /** All that is parked now: [{id, kind, x, y, h}] (tools/law_scene.py). */
    list: () => [...parts.values()].flatMap((p) => p.want.map((q) => ({ id: id(q), kind: q[0] === "cars" ? "sedan" : "scooter", x: q[1], y: q[2], h: q[4] - Math.PI / 2 }))),
    /** The rows of the motorbikes that stand drawn now. */
    bikes: () => [...parts.values()].flatMap((p) => (p.at ? [...p.at.keys()].filter((q) => q[0] === "bikes") : [])),
    /** The rows of every vehicle that stands drawn now, the cars too. */
    rows: () => [...parts.values()].flatMap((p) => (p.at ? [...p.at.keys()] : [])),
    /** The stretches that stand nowhere yet (their models still load). */
    get waiting() { return [...parts.values()].filter((p) => !p.rows).length; },
    /** Its model: {id, points: the near level's vertices [[x, y, z], …]}. */
    model: (q) => { const id = which(q), M = models.get(id); return M?.levels ? { id, points: M.levels[0].v.map((v) => v[0]) } : null; },
    /** Row q's motorbike as a mesh of its own (its frame: x across, y up, z to its front), standing in no scene yet. */
    body(q) {
      const id = which(q), c = colour(q), lv = fine.get(id), L = lv && lv !== "wait" ? lv : models.get(id).levels[0], key = `${id}|${c}|${L === lv}`;
      if (!bodies.has(key)) { const m = new Mesh3(); put(m, L, ["", 0, 0, 0, 0, 0, c, 0]); const x = add(m, models.get(id).mat, "street-loose", { cast: true }); x.removeFromParent(); bodies.set(key, x); }
      const b = bodies.get(key).clone(); b.matrixAutoUpdate = true; /* (add() makes what stands for good: this one moves) */ const no = new Mesh3(); if (sheet) for (const f of PLATES[id]) number(no, f, [q[0], 0, 0, 0, 0, 0, 0, 0, 0, 0], q);
      if (no.count) { const x = add(no, sheet, "street-loose-number", { recv: false }); x.removeFromParent(); b.add(x); }
      return b;
    },
    /** Takes row q's motorbike and its shade out of the row. */
    take(q) {
      if (out.has(q)) return; const p = [...parts.values()].find((v) => v.at?.has(q)); if (!p) return;
      const c = close.get(q); if (c) { drop(c.x); fold(c, false); close.delete(q); }
      const [k, a0, a1, b0, b1] = p.at.get(q), [near, far] = p.mesh[k], [u0, u1] = p.under.get(q); const n = p.nos && p.numbers.get(q); out.set(q, { p, back: [hide(near, a0, a1), hide(p.cast, ...p.casts.get(q)), hide(far, b0, b1), hide(p.dim, u0, u1), ...(n ? [hide(p.nos, ...n)] : [])] }); ease(p, q);
    },
    /** It stands in its row again. */
    give(q) { const t = out.get(q); if (!t) return; out.delete(q); for (const f of t.back) f(); ease(t.p, q); },
    set(rows, now) {
      const by = new Map([...parts.keys()].map((k) => [k, []])); for (const q of rows) { const k = `${q[8]}|${Math.floor(q[5] / STRETCH)}`; (by.get(k) || by.set(k, []).get(k)).push(q); }
      for (const [k, want] of by) { const p = parts.get(k) || parts.set(k, { mesh: [], rows: null }).get(k), sig = want.join("|"); if (p.sig !== sig) Object.assign(p, { want, sig, dirty: true }); p.now = p.dirty && (p.now || now); want.forEach((q) => model(which(q))); }
      tell();
    },
    tick(cam, near = NEAR) {
      const far = (p) => ![...p.rows, ...p.want].some((q) => Math.hypot(q[1] - cam.position.x, -q[2] - cam.position.z) < AWAY);
      const begin = () => { for (const p of [...parts.values()].sort((a, b) => !!a.rows - !!b.rows)) if (p.dirty && (!p.rows || p.now || far(p)) && !p.want.some((q) => model(which(q)) instanceof Promise)) { work = merge(p); break; } }; if (!work) begin(); // (what stands nowhere yet first)
      const t0 = performance.now(), slice = Math.max(6, (t0 - (drawn || t0)) * 0.05); drawn = t0; // (a twentieth of the time between two frames: with one frame in two seconds the rows took over ten minutes to come; no upper limit, as draw.js sliceOf: 60 ms were 1 % where a frame takes six seconds)
      while (work && performance.now() - t0 < slice) if (work.next().done) { work = null; tell(); if (slice > 6) begin(); }
      near === NEAR && step(cam);
      for (const { mesh } of parts.values()) for (const [a, b] of mesh) { a.visible = a.geometry.boundingBox.distanceToPoint(cam.position) < near * a.userData.reach; b.visible = !a.visible; }
    },
  };
  return api;
}

const COLS = 8, ROWS = 16; // plates in the picture: its left half for cars (long), its right half for motorbikes (two lines)
/** A picture of invented number plates: 64 for cars, 64 for motorbikes. */
function numbers(aniso) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), t = document.createElement("canvas"); c.width = c.height = 2048;
  for (let i = 0; i < COLS * ROWS; i++) { const car = i % COLS < 4; t.width = car ? 256 : 160; t.height = car ? 64 : 120; drawPlateToCanvas(t, makePlateSpec({ cityId: "hcm", kind: car ? "sedan" : "scooter", seed: i, id: "parked" }), car ? "long" : "moto"); x.drawImage(t, (i % COLS) * 256, Math.floor(i / COLS) * 128, 256, 128); }
  const T = new CanvasTexture(c); T.colorSpace = SRGBColorSpace; T.anisotropy = aniso; return T;
}
/** The plate f [place, turn, size] of the vehicle at row q, its number by where the vehicle stands (`at`: its row, when it is drawn elsewhere). */
function number(m, [pos, rot, size], q, at = q) {
  T.makeRotationFromQuaternion(Q.setFromAxisAngle(UP, q[4]).multiply(ROLL.setFromAxisAngle(FWD, Math.atan(q[9]) - (q[0] === "bikes" && at === q ? LEAN : 0)))).multiply(new Matrix4().makeRotationFromEuler(new Euler(...rot)).setPosition(...pos));
  const i = Math.floor(((Math.abs(at[1] * 37.7 + at[2] * 91.3) * 7) % 64)), cx = (i & 3) + (q[0] === "cars" ? 0 : 4), cy = i >> 2, u = [cx / COLS, (cx + 1) / COLS], v = [1 - (cy + 1) / ROWS, 1 - cy / ROWS], [w, h] = size, P = (x, y) => { p.set(x, y, 0.004).applyMatrix4(T); return [q[1] + p.x, q[2] - p.z, q[3] + p.y]; };
  m.quad(P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2), [1, 1, 1], 0, [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]]);
}

const SHADE = { cars: [0.85, 2.15, 0.2], bikes: [0.16, 0.8, 0.4] }, SOFT = 0.35; // (half its width and length in m, how dark; how wide it fades)
/** How far the shade of row q's vehicle reaches to its left and right: halfway to who stands beside it, where the two meet (they never darken the ground twice).
 *  ponytail: beside each other and nearly parallel only; two that cross still add up. */
export function sides(q, rows) {
  const [w, l] = SHADE[q[0]], c = Math.cos(q[4]), s = Math.sin(q[4]), R = [w + SOFT, w + SOFT];
  for (const v of rows) { if (v === q || v[0] !== q[0] || Math.abs(Math.sin(v[4] - q[4])) > 0.35) continue; const X = v[1] - q[1], Y = v[2] - q[2], x = X * c + Y * s, z = X * s - Y * c, k = x < 0 ? 0 : 1; if (Math.abs(z) < l && x) R[k] = Math.min(R[k], Math.abs(x) / 2); }
  return R;
}
/** The shade under a vehicle: dark in the middle, fading out round it, as far as `reach` to its left and right. */
export function dim(m, q, reach) {
  const [w, l, k] = SHADE[q[0]], c = Math.cos(q[4]), s = Math.sin(q[4]), P = (x, z) => [q[1] + x * c + z * s, q[2] - z * c + x * s, q[3] + 0.012 + x * q[9]], [a, b] = reach, U = [-a, -Math.min(a, w), Math.min(b, w), b], V = [-l - SOFT, -l, l, l + SOFT];
  const g = (x, z) => 1 - (1 - k) * Math.max(0, 1 - Math.max(0, Math.abs(x) - w) / SOFT) * Math.max(0, 1 - Math.max(0, Math.abs(z) - l) / SOFT), T = (i, j) => { const e = g(U[i], V[j]); return [e, e, e]; };
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m.quad(P(U[i], V[j + 1]), P(U[i + 1], V[j + 1]), P(U[i + 1], V[j]), P(U[i], V[j]), [T(i, j + 1), T(i + 1, j + 1), T(i + 1, j), T(i, j)], 0, null, [0, 0, 1]);
}

/** The colour of a corner (its paint) goes on a point as far as the picture's alpha says there (tools/blender/parked.py): the paint ends where the picture has its edge, not along the triangles. */
function painted(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => { was?.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, smoothstep(0.62, 0.78, diffuseColor.a)); diffuseColor.a = opacity;"); };
  m.customProgramCacheKey = () => `${key.call(m)}|painted`; return m;
}

/** A model's two levels [{v: [[place, normal, colour, uv, painted]], i}] and its picture. */
async function load(id) {
  const f = await fetch(new URL(`assets/game/parked/${id}.glb.gz`, document.baseURI)); if (!f.ok) throw new Error(`HTTP ${f.status}`);
  const G = await parseGlbRaw(await f.arrayBuffer(), false), levels = [];
  let map = null;
  G.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry, at = (n, i) => { const A = g.attributes[n]; return Array.from({ length: A.itemSize }, (_, k) => A.getComponent(i, k)); };
    map = o.material.map || map; levels[+o.userData.name.split("-")[1]] = { i: g.index.array, v: Array.from({ length: g.attributes.position.count }, (_, i) => { const c = at("color", i); return [at("position", i).map((v) => v * o.scale.x), at("normal", i), c.slice(0, 3).map((v) => v ** 2.2), at("uv", i), c[3]]; }) };
    g.dispose();
  });
  return [levels, map];
}
// rad: how far a motorbike leans on its side stand, to its left. ponytail: with the trial's switch it starts at data/game/physics.json's 8° (another value there: physics/street.js draws the rows again, a pause of 0.1 s); one value for all once the trial is on for players.
let LEAN = new URLSearchParams(globalThis.location?.search || "").has("phys") ? (8 * Math.PI) / 180 : 0;
const Q = new Quaternion(), ROLL = new Quaternion(), UP = new Vector3(0, 1, 0), FWD = new Vector3(0, 0, 1), T = new Matrix4(), p = new Vector3();
/** One vehicle into a mesh: model level m turned and set down at row q, its paint q[6] on what is painted. */
function put(mesh, m, q) {
  T.makeRotationFromQuaternion(Q.setFromAxisAngle(UP, q[4]).multiply(ROLL.setFromAxisAngle(FWD, Math.atan(q[7]) - (q[0] === "bikes" ? LEAN : 0)))); const o = mesh.count;
  for (const [P, N, c, uv, painted] of m.v) { p.fromArray(P).applyMatrix4(T); const X = [q[1] + p.x, q[2] - p.z, q[3] + p.y]; p.fromArray(N).applyMatrix4(T); mesh.v(X, [p.x, -p.z, p.y], painted > 0.5 ? c.map((v, i) => v * q[6][i]) : c, q[0] === "cars" ? (painted > 0.9 || P[1] > 0.85 ? 0.8 : 0.001) : painted > 0.9 ? 0.6 : 0.001, uv); }
  for (const i of m.i) mesh.i.push(o + i);
}
