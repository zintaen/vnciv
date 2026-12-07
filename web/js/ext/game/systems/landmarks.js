// The landmarks: the shapes drawn from primitives where the data names them (original silhouettes, not copies of
// photographs), the tier-A models (vnkit_lm.py, packs lma-<scene>) with their LOD levels streamed in after the first
// frame (lmLod), the other landmarks.json places shaped from their OSM parts; their accent lights at night.
import { BufferAttribute, ConeGeometry, CylinderGeometry, CatmullRomCurve3, Group, Matrix4, Mesh, MeshLambertMaterial, SphereGeometry, TubeGeometry, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { lodBands, lodFade, lodLevel } from "../look/lod.js";
import { wear } from "../look/shade.js";
import { footprint, LM_PREFETCH } from "../landmarks.js";
import { LM_NIGHT, modelMesh, modelExtras, shapeMesh, lightTick } from "../lmdraw.js";
import { getAsset, kitPlaces, lodEntry, lodFull, packOf, loadPack, needLevel, levelDone, kitInfo, dress } from "../assets.js";
import { M, merge } from "../world/materials.js";
import { box } from "../world/meshes.js";

register("scene", { id: "landmarks", order: 300, build(w) {
  const { C, ground, ground0, scene, camera, renderer } = w;
  const lmRows = C.lmRows || [];
  const lodObjs = []; // (kit models with LOD levels: none placed here since the tier-A landmarks, lmdraw.js)
  const lms = []; // tier-A models (lmLod): {name, x, y, r (row | null), grp, parts: Map(level → Mesh), key, want, seen}
  const lmFades = [], LM_FADE = 0.6;
  let lmBusy = 0;
  const lmGeo = landmarkModels(C, ground);
  w.statueDiscs = (C.statues || []).map((r) => [r.x, r.y, 2.6]); // (systems/placement.js: the plinths hold their ground)
  if (lmGeo) { const lm = new Mesh(lmGeo, new MeshLambertMaterial({ vertexColors: true })); lm.castShadow = lm.receiveShadow = true; scene.add(lm); }
  if (lmRows.length) { // tier A models (vnkit_lm.py, packs lma-<scene>) at the place's x, y unturned, on the lowest
    // ground under their footprint, lit at night by their kit.json `night` (lmdraw.js); the others shaped from their
    // OSM parts with a type template (flat-shaded, both sides)
    const modelled = new Set();
    // (each a Group of the LOD levels loaded so far, lmLod; its levels stream in after the first frame)
    const lmAt = (name, x, y, g, r) => { const grp = new Group(); grp.name = name; grp.position.set(x, g, -y); modelExtras(grp, name); scene.add(grp); const s = { name, x, y, r, grp, parts: new Map(), key: "", want: new Set(), seen: false }; lms.push(s); if (getAsset(name)) lmPart(s, 0); };
    for (const r of lmRows) {
      if (!r.asset || !kitInfo(r.asset)) continue;
      lmAt(r.asset, r.x, r.y, Math.min(...footprint(r, kitInfo(r.asset)).map(([x, y]) => ground0(x, y))), r); // (the unlifted ground: a bridge stands on the river bed)
      modelled.add(r.id);
    }
    for (const [n, a] of kitPlaces(C.id)) lmAt(n, a.place.x, a.place.y, ground0(a.place.x, a.place.y), null); // tier-A models of places with no registry row (kit.json "place": Hồ Con Rùa)
    const lm = shapeMesh(lmRows, ground, modelled);
    if (lm) scene.add(lm);
  }
  // tier-A models with their LOD levels (lod.json, the look/lod.js bands and dithered crossfade, as the kit): a level is
  // fetched when the place falls in its band, or while the camera closes in, within LM_PREFETCH of it (nearest place
  // first, two files at a time; the scene's first frame has only those the build read, assets.js scenePlan); until it
  // lands the nearest loaded level draws that band (finer first); a place's first level fades in over LM_FADE s,
  // compiled off the frame
  const lmV = new Vector3();
  function lmLod(cfg) {
    const cp = camera.position;
    const now = performance.now();
    for (const s of lms) {
      s.d = s.grp.getWorldPosition(lmV).distanceTo(cp);
      if (!(now - s.tRef < 500)) { s.near = s.d < s.dRef - 0.3; s.dRef = s.d; s.tRef = now; } // (closing in: prefetch the finer level)
    }
    if (w.levelsOn) for (const s of [...lms].sort((a, b) => a.d - b.d)) {
      if (lmBusy >= 2) break;
      const F = lodFull(s.name) || { radius: 1, lods: [{ level: 0 }] }, lv = (d) => lodLevel(F, { ...cfg, dist: d }).level;
      for (const l of new Set([lv(s.d), lv(s.near ? s.d / LM_PREFETCH : s.d)])) {
        if (s.parts.has(l) || s.want.has(l) || lmBusy >= 2) continue;
        s.want.add(l);
        if (needLevel(s.name, l)) { lmPart(s, l); continue; }
        lmBusy++;
        const done = () => {
          lmBusy--;
          if (w.disposed) return;
          lmPart(s, l);
          if (!l && !getAsset(s.name) && !s.parts.size && s.r && !s.shape) { s.shape = shapeMesh([s.r], ground); if (s.shape) scene.add(s.shape); } // (no model after all: its parametric form)
        };
        (l ? levelDone(s.name, l) : loadPack(packOf(s.name))).then(done, done);
      }
    }
    for (const s of lms) {
      if (!s.parts.size) continue;
      const key = `${cfg.key}|${[...s.parts.keys()]}`;
      if (s.key !== key) { // which loaded level draws each band, and its crossfade
        s.key = key;
        const F = lodFull(s.name), have = [...s.parts.keys()].sort((a, b) => a - b), bands = F ? lodBands(F, cfg) : [{ level: 0, from: 0, to: Infinity }], use = new Map();
        for (const b of bands) {
          const l = s.parts.has(b.level) ? b.level : have.filter((x) => x < b.level).pop() ?? have[0], u = use.get(l);
          if (u) u.to = b.to; else use.set(l, { level: l, from: b.from, to: b.to });
        }
        for (const [l, m] of s.parts) {
          const b = (m.userData.band = use.get(l) || null);
          if (!b) continue;
          const f = lodFade(b), n = m.geometry.attributes.position.count, arr = new Float32Array(n * 4);
          for (let i = 0; i < n; i++) arr.set(f, i * 4);
          m.geometry.setAttribute("lodF", new BufferAttribute(arr, 4));
        }
      }
      for (const m of s.parts.values()) { const b = m.userData.band; m.visible = !!b && s.d >= b.from * 0.9 - 1 && s.d < b.to * 1.1 + 1; }
    }
    for (let i = lmFades.length - 1; i >= 0; i--) {
      const { mat, t0 } = lmFades[i], f = Math.min(1, (performance.now() / 1000 - t0) / LM_FADE);
      mat.opacity = f; // (the original: look/shade.js sync copies it to the twin; it stays "transparent" at opacity 1, as a
      // switch to opaque would compile another program, on the frame)
      if (f >= 1) lmFades.splice(i, 1);
    }
  }
  /** A loaded level of a tier-A place joins its group (the first one fades in). */
  async function lmPart(s, l) {
    if (s.parts.has(l) || !getAsset(l ? `${s.name}@${l}` : s.name)) return;
    const first = !s.seen;
    const m = modelMesh(l ? `${s.name}@${l}` : s.name, { lod: true, bare: true, ...(first ? { transparent: true, opacity: 0 } : {}) }), mat = m.material;
    m.userData.level = l; m.visible = false; s.parts.set(l, m); s.seen = true; s.key = "";
    if (w.levelsOn) { // (after the first frame: in the look's material (look/shade.js wear: the clean tier's Lambert twin), compiled off the frame)
      m.material = wear(mat, w.lodTier !== "clean");
      try { s.grp.add(m); if (renderer.extensions?.has("KHR_parallel_shader_compile")) await renderer.compileAsync(m, camera, scene); } catch { /* compiled on first draw instead */ }
    }
    if (w.disposed) return;
    s.grp.add(m);
    if (first) { if (w.levelsOn) lmFades.push({ mat, t0: performance.now() / 1000 }); else { mat.opacity = 1; mat.transparent = false; } }
  }
  const lodCfg = { fovY: 0, viewH: 0, tier: "", key: "" };
  return {
    update() { lightTick(scene, camera.position, !!w.chain); }, // landmark accent lights at night (none in the clean look)
    draw() {
      if (lodObjs.length || lms.length) {
        const fovY = (camera.fov * Math.PI) / 180, viewH = renderer.domElement.clientHeight || 900;
        if (lodCfg.fovY !== fovY || lodCfg.viewH !== viewH || lodCfg.tier !== w.lodTier) Object.assign(lodCfg, { fovY, viewH, tier: w.lodTier, minD: 30, key: `${fovY}|${viewH}|${w.lodTier}` });
        for (const o of lodObjs) lodUpdate(o, camera, lodCfg);
        if (lms.length) lmLod(lodCfg);
      }
    },
    setDay({ lit }) { LM_NIGHT.value = lit; }, // (floodlights with the lamps: systems/sky.js lit)
    levels() { for (const s of lms) s.key = ""; },
  };
} });

// --- landmarks drawn from primitives where the data names them (original silhouettes, not copies of photographs) --
/** A kit model with its LOD levels (look/lod.js; a plain Mesh when it has one level): a Group of one mesh per level,
 * lodUpdate() shows the level(s) of the camera's distance and sets their crossfade. */
function lodObject(name) {
  const e = lodEntry(name), a = getAsset(name);
  if (!e) return new Mesh(a.geometry, a.material);
  const g = new Group();
  const parts = e.lods.map((l) => { const x = l.level ? getAsset(`${name}@${l.level}`) : a, m = new Mesh(x.geometry, x.material); dress(m); m.castShadow = m.receiveShadow = true; m.userData.level = l.level; g.add(m); return m; });
  g.userData.lod = { e, parts, key: "" };
  return g;
}
const lodV = new Vector3();
/** cfg = {fovY, viewH, tier, key}: the bands are recomputed when the key changes. */
function lodUpdate(o, camera, cfg) {
  const L = o.userData.lod;
  if (L.key !== cfg.key) {
    L.key = cfg.key;
    const bands = lodBands(L.e, cfg);
    for (const m of L.parts) {
      const b = (m.userData.band = bands.find((x) => x.level === m.userData.level) || null), n = m.geometry.attributes.position.count;
      if (!b) continue;
      const f = lodFade(b), arr = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) arr.set(f, i * 4);
      m.geometry.setAttribute("lodF", new BufferAttribute(arr, 4));
    }
  }
  const d = camera.position.distanceTo(o.getWorldPosition(lodV));
  for (const m of L.parts) { const b = m.userData.band; m.visible = !!b && d >= b.from * 0.9 - 1 && d < b.to * 1.1 + 1; }
}

function landmarkModels(C, ground) {
  const parts = [], by = (re) => (C.landmarks || []).find((l) => re.test(l.name));
  const at = (l, list) => { const g = ground(l.x, l.y); for (const [geom, c, m] of list) parts.push([geom, c, new Matrix4().makeTranslation(l.x, g, -l.y).multiply(m || new Matrix4())]); };
  const tower = (stone, roof) => [ // a small three-tier tower on a round islet
    [new CylinderGeometry(7, 8, 0.8, 18), "#7f8f62", M(0, 0.3, 0)],
    [box(4.4, 3.2, 4.4), stone, M(0, 2.3, 0)], [box(3.6, 2.6, 3.6), stone, M(0, 5.2, 0)], [box(2.6, 2.2, 2.6), stone, M(0, 7.6, 0)],
    [new ConeGeometry(2.4, 1.4, 4), roof, M(0, 9.4, 0, 0, Math.PI / 4)], [box(1.2, 1.6, 4.5), "#3c3a34", M(0, 1.6, 0)], [box(4.5, 1.6, 1.2), "#3c3a34", M(0, 1.6, 0)],
  ];
  // (only where landmarks.json has no row for the place: a row is drawn by its tier-A model or landmarks.js shapes)
  const shaped = (l) => l && C.lmRows?.some((r) => r.wd && r.wd === l.wiki);
  const tr = by(/^Tháp Rùa$/);
  if (tr && !shaped(tr)) at(tr, tower("#d9cfb4", "#8e8a78"));
  const bt = by(/^Chợ Bến Thành$/);
  if (bt && !shaped(bt)) at(bt, [ // the market's clock tower
    [box(6, 14, 6), "#efe2bc", M(0, 7, 0)], [box(7, 1, 7), "#d9c690", M(0, 14.4, 0)], [box(4.6, 4.5, 4.6), "#efe2bc", M(0, 17, 0)],
    ...[0, 1, 2, 3].map((k) => [new CylinderGeometry(1.4, 1.4, 0.2, 18).rotateX(Math.PI / 2), "#fbfbf2", M(Math.sin((k * Math.PI) / 2) * 2.35, 17, Math.cos((k * Math.PI) / 2) * 2.35, 0, (k * Math.PI) / 2)]),
    [new ConeGeometry(3.6, 2.4, 4), "#a8462a", M(0, 20.4, 0, 0, Math.PI / 4)],
  ]);
  for (const re of [/^Nhà thờ Đức Bà/, /^Nhà thờ Lớn$/]) { // twin bell towers of the cathedrals
    const c = by(re);
    if (c && !shaped(c)) at(c, [-1, 1].flatMap((s) => [[box(6, 30, 6), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(s * 9, 15, 0)], [new ConeGeometry(4.3, 13, 4), "#4f5a62", M(s * 9, 36.5, 0, 0, Math.PI / 4)]]).concat([[box(12, 18, 7), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(0, 9, 0)]]));
  }
  // Cầu Rồng: a golden dragon arching from the data's "Dragon's Tail" point to its "Dragon's Head" point
  const head = by(/^Dragon's Head$/), tail = by(/^Dragon's Tail$/);
  if (head && tail && !C.lmRows?.some((r) => r.wd === "Q5305270")) {
    const pts = [];
    for (let k = 0; k <= 60; k++) {
      const f = k / 60, x = tail.x + (head.x - tail.x) * f, y = tail.y + (head.y - tail.y) * f;
      pts.push(new Vector3(x, ground(x, y) + 9 + Math.abs(Math.sin(f * Math.PI * 4.5)) * 16 * Math.sin(f * Math.PI * 0.95 + 0.1), -y));
    }
    parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 160, 1.6, 8), "#d9a521"]);
    const hd = new Vector3(head.x, ground(head.x, head.y) + 14, -head.y), dir = Math.atan2(head.x - tail.x, -(head.y - tail.y));
    parts.push([new SphereGeometry(3.2, 12, 10), "#d9a521", M(hd.x, hd.y, hd.z, 0, dir, 0, 1, 0.8, 1.5)], [new ConeGeometry(0.8, 3, 6), "#b3801a", M(hd.x, hd.y + 3, hd.z, -0.5, dir)]);
  }
  for (const r of C.statues || []) at(r, statue(r)); // (owner 2026-12-06: Lý Thái Tổ, Trần Hưng Đạo, … on their plinths)
  return parts.length ? merge(parts) : null;
}

/** A statue (landmarks.json "Tượng …" rows, tier C: no model, no OSM outline) on a granite plinth: a robed standing
 *  figure from primitives (our own silhouette, not a likeness), bronze, or white stone for a sacred one (Phật, Quan Âm,
 *  Đức Mẹ, Bồ Tát, Thánh); turned by its id (OSM gives no facing). (mode.js C.statues: not the dove, not the rice ear.) */
export function statue(r) {
  // (bronze with its green patina, lit parts a shade lighter so the form reads at a distance; white stone for a sacred one)
  const sacred = /Phật|Quan Âm|Đức Mẹ|Đức Bà|Bồ Tát|Thánh/i.test(r.name);
  const [c, hi, lo] = sacred ? ["#e6e2d6", "#f4f1ea", "#c9c4b6"] : ["#4f5a44", "#6f7d5f", "#363d2e"], g = "#8d8a84", s = 1.9, y = 4.65;
  let h = 0; for (const ch of String(r.id || r.name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  // a "Tượng đài" (a monument: Lý Thái Tổ's figure is 4.6 m on its plinth) at full size; any other "Tượng" (a churchyard's
  // Đức Mẹ, a memorial figure) at half (OSM gives no height: never drawn larger than such a statue is)
  const k = /^Tượng đài/i.test(r.name) ? 1 : 0.5;
  const yaw = (h % 360) * (Math.PI / 180), R = new Matrix4().makeRotationY(yaw).scale(new Vector3(k, k, k)), P = (m) => R.clone().multiply(m);
  const cyl = (r0, r1, l, n = 12) => new CylinderGeometry(r0 * s, r1 * s, l * s, n), ball = (r0) => new SphereGeometry(r0 * s, 12, 9);
  // a limb from (x, y, z) (figure units) leaning a radians forward from upright, l long: its middle, and its far end
  const limb = (x, yy, z, a, l) => [[x, yy + Math.cos(a) * l / 2, z + Math.sin(a) * l / 2], [x, yy + Math.cos(a) * l, z + Math.sin(a) * l]];
  const at = (p, rx = 0, rz = 0) => P(M(p[0] * s, y + p[1] * s, p[2] * s, rx, 0, rz));
  const [ua, el] = limb(0.3, 1.95, 0.02, 0.75, 0.52), [fa, hand] = limb(el[0], el[1], el[2], 0.35, 0.46); // the right arm raised ahead
  return [
    // the plinth: a step, the block with a darker plaque on its face, a cornice
    [box(5, 0.5, 5), g, P(M(0, 0.25, 0))], [box(3.4, 3.8, 3.4), "#9a958c", P(M(0, 2.4, 0))], [box(1.7, 1.0, 0.06), "#6d6962", P(M(0, 2.8, 1.72))],
    [box(3.9, 0.35, 3.9), g, P(M(0, 4.47, 0))],
    // the figure (our own robed silhouette, not a likeness), about 2.6 × s tall, facing +z
    [cyl(0.29, 0.46, 1.4, 16), c, at([0, 0.7, 0])], // robe
    [cyl(0.31, 0.31, 0.09, 16), lo, at([0, 1.42, 0])], // sash
    [cyl(0.26, 0.3, 0.52, 14), c, at([0, 1.72, 0])], // torso
    [ball(0.15), hi, at([-0.28, 1.94, 0])], [ball(0.15), hi, at([0.28, 1.94, 0])], // shoulders
    [cyl(0.08, 0.09, 0.12, 8), c, at([0, 2.04, 0])], [ball(0.15), hi, P(M(0, y + 2.22 * s, 0, 0, 0, 0, 1, 1.15, 1))], // neck, head
    ...(sacred ? [] : [[cyl(0.11, 0.15, 0.15, 12), lo, at([0, 2.43, 0])]]), // a hat
    [cyl(0.07, 0.085, 0.55, 8), c, at([-0.33, 1.68, 0], 0, 0.1)], [cyl(0.06, 0.075, 0.5, 8), c, at([-0.36, 1.2, 0.07], -0.2)], [ball(0.07), hi, at([-0.37, 0.93, 0.12])], // the left arm down
    [cyl(0.07, 0.085, 0.52, 8), hi, at(ua, 0.75)], [cyl(0.06, 0.075, 0.46, 8), hi, at(fa, 0.35)], [ball(0.07), hi, at(hand)], // the right arm raised ahead
  ];
}
