// Street-name plates and the road signs of QCVN 41 in the 3D, from the world core's road file (core/roads.js decodeRoads:
// `plates` at junction corners and `signs` as OSM tags them or the builder derives them; the rules are published in
// pipeline/build/core_roads.py and DATA_CONTRACTS "World core roads"), Mapillary's detections and the measured streets.
// A street name stands on the kit's sign_street / sign_post_plate and is lettered on the model's face slot; a road sign is
// its code: core/signs.js gives plate and face, sign_plate.js the body with post and clamps (one per shape and size).
// Placement (signSpots, pure): the builder's point is moved out to the sidewalk, past the kerb of the fitted
// carriageway it stands by (never on a carriageway, in a building or in water); a plate stands across its street, two
// boards back to back (read walking along it from either side), a sign faces the drivers it is for. Budgets: the
// bodies go through the kit's instancing (world.js kput: LOD, view wedge) within SIGN_R of the player; the drawn faces
// for the nearest TEXT.n within TEXT.r only, their textures cached by text (≤ CACHE). Farther plates show rim and field.
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, Vector3, Vector4 } from "../../../vendor/three/three.module.js";
import { getAsset, kitInfo, loadPack, packOf } from "../assets.js";
import { signSpots } from "./spots.js";
import { seeThrough } from "./materials.js";
import { wear } from "../look/shade.js";
import { junctionsOf, mapillarySceneSpots } from "./mapillary.js";
import { drawStreetName } from "./sign_art.js";
import { FACE_Z, faceGeometry, signKit } from "./sign_plate.js";
import { faceOf, loadFaces, paintSign, signDoc, signOf } from "../../../core/signs.js";

export const SIGN_R = 140, TEXT = { n: 32, r: 100 }, CACHE = 64;
export { signSpots, crossing } from "./spots.js";

/** Light sent back by the sheeting: only from the lamps of the vehicle the viewer rides (it returns to its source, so the
 *  lamps of others do not light a sign up for him). head: where they are and how strong (w), dir: where they point. */
export const RETRO = { uHead: { value: new Vector4(0, 0, 0, 0) }, uHeadDir: { value: new Vector3(0, 0, -1) } };
function sheeting(m) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, RETRO);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec4 uHead;\nuniform vec3 uHeadDir;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
if (uHead.w > 0.0) {
  vec3 rL = -vViewPosition - (viewMatrix * vec4(uHead.xyz, 1.0)).xyz; float rD = length(rL); rL /= rD;
  float rC = smoothstep(0.80, 0.985, dot(rL, normalize((viewMatrix * vec4(uHeadDir, 0.0)).xyz))) * smoothstep(0.35, 0.8, -dot(rL, normalize(vNormal)));
  totalEmissiveRadiance += diffuseColor.rgb * uHead.w * rC * min(1.0, 1600.0 / (rD * rD + 200.0));
}`);
  };
  m.customProgramCacheKey = () => "retro"; return m;
}
/** A sign's face as a canvas: px along the longer side, the whole box filled (the plate's own outline cuts it), a cross cut out by its figure. */
function signFaceCanvas(q, sc = 1) {
  const s = signOf(q.code), px = (q.w > 1.1 || q.h > 1.1 ? 512 : 256) * sc, k = px / Math.max(q.w, q.h), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(q.w * k)); c.height = Math.max(1, Math.round(q.h * k));
  return paintSign(c.getContext("2d"), q.code, c.width, c.height, { values: q.value ?? null, cut: s.shape === "free" || s.shape === "cross" }) ? c : null;
}

const spotKey = (s) => `${s.codes ? "s" : s.model}|${Math.round(s.x * 100)},${Math.round(s.y * 100)}|${Math.round((s.yaw || 0) * 1000)}|${s.lift || 0}|${s.hasPost === false ? 0 : 1}|${s.face || s.codes?.join() || ""}`;

/**
 * createSigns(core, sp, surface, scene, again, {half, more, scale}) →
 * {relay(x, y, kput), addMapillary, dispose, stats, spots}: the plates and signs near (x, y) into the
 * kit (kput) and their faces as small textured quads keyed stably by spot identity.
 */
export function createSigns(core, sp, surface, scene, again, { half = Infinity, more = null, scale = null } = {}) {
  const spots = core ? signSpots(core, sp).filter((s) => Math.abs(s.x) <= half && Math.abs(s.y) <= half) : [], R = SIGN_R, T = TEXT;
  const tex = new Map(), quadMap = new Map(), idleQuads = [], geos = new Map(), stats = { spots: spots.length, near: 0, faces: 0, tiles: 0, mapillary: 0, lost: [] };
  Object.defineProperty(stats, "list", { value: spots }); // (for the checks: where every sign stands; drawn: those near the player, the street tiles' too)
  Object.defineProperty(stats, "drawn", { get: () => nearPool.slice(0, stats.near).map((e) => e.s) });
  const backMat = seeThrough(new MeshLambertMaterial({ color: "#d8dde4" }), true);
  const stackGeo = (w, h) => { const k = `box|${w}x${h}`; let g = geos.get(k); if (!g) geos.set(k, (g = new BoxGeometry(w + 0.06, h + 0.05, 0.03))); return g; };
  let asked = false; const lost = new Set();
  const scOf = () => (typeof scale === "function" ? (scale() || 1) : (scale || 1));
  const texInUse = (o) => { for (const q of quadMap.values()) if (q.face === o) return true; return false; };
  const trimTexCache = () => {
    for (const [k, o] of tex.entries()) {
      if (tex.size <= CACHE) break;
      if (!texInUse(o)) { o.t.dispose(); o.m.dispose(); tex.delete(k); }
    }
  };
  /** A plate's picture and its own material, which never changes: look/shade.js gives a mesh the material's twin and copies the first one's picture over it. */
  const texOf = (f) => {
    const sc = scOf(), key = `${sc}|${f.code ? `${f.code}:${f.value ?? ""}` : f.face}|${f.w}x${f.h}`;
    const old = tex.get(key);
    if (old) { tex.delete(key); tex.set(key, old); return old; } // (most recent last)
    const c = f.code ? signFaceCanvas(f, sc) : drawStreetName(f.face, f.w, f.h, null, sc); if (!c) return null;
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
    const o = { t, m: seeThrough(sheeting(new MeshLambertMaterial({ map: t, transparent: true, alphaTest: 0.5 })), true) };
    tex.set(key, o);
    return o;
  };
  const geoOf = (w, h) => { const k = `${w}x${h}`; let g = geos.get(k); if (!g) geos.set(k, (g = new PlaneGeometry(w, h))); return g; };
  const faceGeo = (q) => { const k = `${q.code}|${q.w}`; let g = geos.get(k); if (!g) geos.set(k, (g = faceGeometry(q))); return g; };
  const nearPool = [], facePool = [], topFaces = [], wanted = new Set(), EMPTY = [];
  /** The drawn faces on the post at (x, y), off it: → objects placed in the scene (a sign knocked over takes them along). */
  function takeFaces(x, y) {
    const out = [];
    for (const [key, q] of [...quadMap]) {
      if (Math.hypot(q.grp.position.x - x, -q.grp.position.z - y) > 0.3) continue;
      q.grp.removeFromParent(); quadMap.delete(key); out.push(q.grp); // (its texture is trimmed only while unused: keep it named)
    }
    return out;
  }
  function relay(x, y, kput, down = null) {
    let nearN = 0, faceN = 0;
    const maxFaces = T.n * 2;
    const addSpot = (s) => {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < R) {
        let e = nearPool[nearN];
        if (!e) nearPool[nearN] = e = { d: 0, s: null };
        e.d = d; e.s = s;
        nearN++;
      }
    };
    const far = more ? more(x, y, R) : EMPTY;
    for (let i = 0; i < spots.length; i++) addSpot(spots[i]);
    for (let i = 0; i < far.length; i++) addSpot(far[i]);
    stats.near = nearN; stats.tiles = far.length;
    if (nearN && !asked && !getAsset("sign_street")) { asked = true; const p = packOf("sign_street"); if (p) loadPack(p).then(() => again?.(), () => {}); }
    if (signDoc()) { const want = new Set(); for (let i = 0; i < nearN; i++) if (!nearPool[i].s.bare) for (const [c] of nearPool[i].s.codes || []) if (!signOf(c)?.w) { lost.add(c); stats.lost = [...lost]; } else if (!faceOf(c)) want.add(c); if (want.size) loadFaces(want).then(() => again?.(), () => {}); }
    const lay = (d, s, g, f, key) => { // the nearest maxFaces plates carry their figure
      if (d >= (quadMap.has(key) ? T.r + 6 : T.r)) return;
      if (faceN >= maxFaces && (d > topFaces[faceN - 1].d || (d === topFaces[faceN - 1].d && key >= topFaces[faceN - 1].key))) return;
      const fe = faceN < maxFaces ? (facePool[faceN] || (facePool[faceN] = { d: 0, s: null, g: 0, f: null, key: "" })) : topFaces[maxFaces - 1];
      fe.d = d; fe.s = s; fe.g = g; fe.f = f; fe.key = key;
      let pos = faceN < maxFaces ? faceN++ : maxFaces - 1;
      while (pos > 0 && (d < topFaces[pos - 1].d || (d === topFaces[pos - 1].d && key < topFaces[pos - 1].key))) { topFaces[pos] = topFaces[pos - 1]; pos--; }
      topFaces[pos] = fe;
    };
    for (let i = 0; i < nearN; i++) {
      const { d, s } = nearPool[i], baseG = surface(s.x, s.y);
      if (s.codes) {
        if (!s.bare && !s.codes.every(([c]) => faceOf(c) || !signOf(c)?.w)) continue; // (the faces are on their way: no blank plate meanwhile)
        const m = signKit(s.codes, s.road, s.hung); if (!m || down?.(m.name, s.x, s.y)) continue;
        kput(m.name, s.x, baseG, -s.y, s.yaw, 1, 1, 1);
        if (!s.bare) m.plates.forEach((q, i) => lay(d, s, baseG, q, `${spotKey(s)}|${i}`));
        continue;
      }
      if (down?.(s.model, s.x, s.y)) continue;
      const slot = kitInfo(s.model)?.plates?.face;
      if (s.hasPost !== false) kput(s.model, s.x, baseG, -s.y, s.yaw, 1, 1, 1);
      if (s.face && slot && getAsset(s.model)) lay(d, s, baseG + (s.lift ? s.lift * (slot.size[1] + 0.08) : 0), slot, spotKey(s));
    }
    wanted.clear();
    for (let i = 0; i < faceN; i++) wanted.add(topFaces[i].key);
    for (const [key, q] of quadMap) {
      if (!wanted.has(key)) {
        q.grp.removeFromParent();
        q.face = null;
        quadMap.delete(key);
        idleQuads.push(q);
      }
    }
    for (let i = 0; i < faceN; i++) {
      const { s, g, f, key } = topFaces[i];
      let q = quadMap.get(key);
      if (!q) {
        q = idleQuads.pop();
        if (!q) {
          const grp = new Group(), mesh = new Mesh(geoOf(1, 1), backMat);
          const plate = new Mesh(stackGeo(1, 0.3), backMat);
          plate.visible = false;
          grp.add(plate, mesh);
          q = { grp, mesh, plate, face: null };
        }
        q.grp.userData.spotKey = key;
        quadMap.set(key, q);
      }
      const [w, h] = f.code ? [f.w, f.h] : f.size, t = texOf(f.code ? f : { face: s.face, w, h });
      const ng = f.code ? faceGeo(f) : geoOf(w, h);
      if (q.mesh.geometry !== ng) q.mesh.geometry = ng;
      q.face = t; q.mesh.visible = !!t; if (t) q.mesh.material = wear(t.m);
      if (f.code) q.mesh.position.set(0, f.y, FACE_Z); else q.mesh.position.set(f.center[0], f.center[1], s.hasPost === false ? 0.018 : f.center[2] + 0.004);
      q.plate.visible = !f.code && s.hasPost === false && (s.lift || 0) > 0;
      if (q.plate.visible) {
        const pg = stackGeo(w, h);
        if (q.plate.geometry !== pg) q.plate.geometry = pg;
        q.plate.position.set(0, f.center[1], 0);
      }
      q.grp.position.set(s.x, g, -s.y); q.grp.rotation.set(0, s.yaw, 0);
      if (!q.grp.parent) scene.add(q.grp);
    }
    trimTexCache();
    stats.faces = quadMap.size;
  }
  function addMapillary(layer, C, space) {
    const base = spots.filter((s) => !s.mapillary);
    const { spots: added, dropIndices } = mapillarySceneSpots(layer, C, space, base, core ? { oneWays: core.edges.filter((e) => e.oneway && e.cls <= 4), junctions: junctionsOf(core) } : {});
    const kept = base.filter((_, i) => !dropIndices.has(i));
    spots.splice(0, spots.length, ...kept, ...added);
    stats.spots = spots.length;
    stats.mapillary = added.length;
    return added.length;
  }
  /** The headlamps of the vehicle the viewer rides (scene x, y, height z, heading h; on: 0 by day or on foot). */
  function lamps(x, y, z, h, on) { RETRO.uHead.value.set(x, z, -y, on > 0.05 ? 0.85 * on : 0); RETRO.uHeadDir.value.set(Math.cos(h), -0.03, -Math.sin(h)); }
  function dispose() {
    lamps(0, 0, 0, 0, 0);
    for (const q of [...quadMap.values(), ...idleQuads]) q.grp.removeFromParent();
    backMat.dispose();
    for (const o of tex.values()) { o.t.dispose(); o.m.dispose(); }
    for (const g of geos.values()) g.dispose();
    tex.clear(); quadMap.clear(); idleQuads.length = 0;
  }
  return { relay, takeFaces, lamps, addMapillary, dispose, stats, spots, lost };
}
