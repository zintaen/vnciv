// Street-name plates and QCVN 41 sign posts in the 3D, from the world core's road file (core/roads.js decodeRoads:
// `plates` at junction corners and `signs` as OSM tags them or the builder derives them; the rules are published in
// pipeline/build/core_roads.py and DATA_CONTRACTS "World core roads"). The models are the kit's (nature pack, culture3d:
// sign_street, sign_post_plate, sign_prohibit, sign_noentry, sign_warn, sign_mandatory, sign_indicate); the real street
// name, a speed limit or a turn ban is drawn on the model's face slot (kit.json plates.face) with a CanvasTexture.
// Placement (signSpots, pure): the builder's point is moved out to the sidewalk, just past the kerb of the fitted
// carriageway it stands by (never on a carriageway, in a building or in water); a plate stands across its street, two
// boards back to back (read walking along it from either side), a sign faces the drivers it is for. Budgets: the
// models go through the kit's instancing (world.js kput: LOD, view wedge) within SIGN_R of the player; the drawn faces
// for the nearest TEXT.n within TEXT.r only, their textures cached by text (≤ CACHE).
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from "../../../vendor/three/three.module.js";
import { getAsset, kitInfo, loadPack, packOf } from "../assets.js";
import { signSpots } from "./spots.js";
import { seeThrough } from "./materials.js";
import { mapillarySceneSpots } from "./mapillary.js";
import { drawQcvnSignCanvas } from "./sign_art.js";

export const SIGN_R = 140, TEXT = { n: 24, r: 70 }, CACHE = 48;
const KERB = 1.15; // m past the carriageway's edge (keeps posts well on sidewalk)
const BLUE = "#0047ab";
export { signSpots, crossing, signModel, signFace } from "./spots.js";

let customDrawSignFace = drawQcvnSignCanvas;
let drawSignFaceVer = 0;
/** Register a module-wide custom sign-face drawer (e.g. world/sign_art.js), or pass null for default canvas fallback. */
export function setDrawSignFace(fn) {
  customDrawSignFace = typeof fn === "function" ? fn : null;
  drawSignFaceVer++;
}

// --- the faces --------------------------------------------------------------------------------------------------------
/** A face texture: a plate's name (white on blue, upper case as the plates are lettered), or a sign's figure. */
function faceCanvas(face, w, h) {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  if (face === "#stop") { // R.122 Dừng lại: a red octagon, STOP in white
    c.width = c.height = 128;
    x.fillStyle = "#c8102e"; x.beginPath();
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; x.lineTo(64 + 60 * Math.cos(a), 64 + 60 * Math.sin(a)); }
    x.fill(); x.fillStyle = "#ffffff"; x.font = "bold 34px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("STOP", 64, 66);
    return c;
  }
  if (face[0] === "#") { // a white disc inside the model's red ring: a number or a turn ban
    face = face.slice(1);
    c.width = c.height = 128;
    x.fillStyle = "#ffffff"; x.beginPath(); x.arc(64, 64, 50, 0, Math.PI * 2); x.fill();
    x.fillStyle = x.strokeStyle = "#111111"; x.lineCap = "round"; x.lineJoin = "round";
    if (face.startsWith("v")) { x.font = "bold 52px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(face.slice(1), 64, 68); return c; }
    x.lineWidth = 9; x.beginPath();
    if (face === "P.124a") { x.moveTo(78, 96); x.lineTo(78, 52); x.arc(64, 52, 14, 0, Math.PI, true); x.lineTo(50, 84); } // a U-turn
    else { const s = face === "P.123a" ? -1 : 1; x.moveTo(64, 98); x.lineTo(64, 60); x.lineTo(64 + s * 28, 60); } // a turn left / right
    x.stroke();
    x.beginPath(); const tip = face === "P.124a" ? [50, 96] : [64 + (face === "P.123a" ? -1 : 1) * 36, 60], s2 = face === "P.123a" ? 1 : -1;
    if (face === "P.124a") { x.moveTo(40, 82); x.lineTo(50, 98); x.lineTo(60, 82); } else { x.moveTo(tip[0] + s2 * 12, 48); x.lineTo(tip[0], 60); x.lineTo(tip[0] + s2 * 12, 72); }
    x.fill();
    x.strokeStyle = "#c8102e"; x.lineWidth = 10; x.beginPath(); x.moveTo(30, 30); x.lineTo(98, 98); x.stroke(); // the red bar of a ban
    return c;
  }
  const W = 512, H = Math.round((W * h) / w);
  c.width = W; c.height = H;
  x.fillStyle = BLUE; x.fillRect(0, 0, W, H);
  x.strokeStyle = "#d8dce2"; x.lineWidth = Math.max(2, H * 0.03); x.strokeRect(1, 1, W - 2, H - 2);
  x.strokeStyle = "#ffffff"; x.lineWidth = Math.max(3, H * 0.055); x.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H - H * 0.16);
  x.fillStyle = "#ffffff"; x.textAlign = "center"; x.textBaseline = "middle";
  const t = face.toLocaleUpperCase("vi"), lines = H > 140 && t.length > 18 ? split(t) : [t];
  let size = Math.min(H * (lines.length > 1 ? 0.34 : 0.56), 80);
  const fit = () => { x.font = `700 ${size}px system-ui, "Segoe UI", Roboto, sans-serif`; return Math.max(...lines.map((l) => x.measureText(l).width)); };
  while (fit() > W * 0.86 && size > 10) size -= 2;
  lines.forEach((l, i) => x.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * size * 1.1));
  return c;
}
const split = (t) => { const w = t.split(" "), k = Math.ceil(w.length / 2); return [w.slice(0, k).join(" "), w.slice(k).join(" ")]; };

const spotKey = (s) => `${s.model}|${Math.round(s.x * 100)},${Math.round(s.y * 100)}|${Math.round((s.yaw || 0) * 1000)}|${s.lift || 0}|${s.hasPost === false ? 0 : 1}|${s.face || ""}`;

/**
 * createSigns(core, sp, surface, scene, again, {half, more, drawSignFace}) →
 * {relay(x, y, kput), addMapillary, setDrawSignFace, dispose, stats, spots}: the plates and signs near (x, y) into the
 * kit (kput) and their faces as small textured quads keyed stably by spot identity.
 */
export function createSigns(core, sp, surface, scene, again, { half = Infinity, more = null, drawSignFace = null, scale = null } = {}) {
  const spots = core ? signSpots(core, sp).filter((s) => Math.abs(s.x) <= half && Math.abs(s.y) <= half) : [], R = SIGN_R, T = TEXT;
  const tex = new Map(), quadMap = new Map(), idleQuads = [], geos = new Map(), stats = { spots: spots.length, near: 0, faces: 0, tiles: 0, mapillary: 0 };
  const backMat = seeThrough(new MeshLambertMaterial({ color: "#d8dde4" }));
  const stackGeo = (w, h) => { const k = `box|${w}x${h}`; let g = geos.get(k); if (!g) geos.set(k, (g = new BoxGeometry(w + 0.06, h + 0.05, 0.03))); return g; };
  let asked = false, instDrawFace = typeof drawSignFace === "function" ? drawSignFace : null, instVer = 0;
  const setInstanceDrawSignFace = (fn) => { instDrawFace = typeof fn === "function" ? fn : null; instVer++; };
  const scOf = () => (typeof scale === "function" ? (scale() || 1) : (scale || 1));
  const renderFaceCanvas = (face, w, h, sc = 1) => {
    const custom = instDrawFace ? instDrawFace(face, w, h) : customDrawSignFace ? customDrawSignFace(face, w, h, null, sc) : null;
    return custom || faceCanvas(face, w, h);
  };
  const texInUse = (t) => {
    for (const q of quadMap.values()) if (q.mesh.material.map === t) return true;
    return false;
  };
  const trimTexCache = () => {
    for (const [k, o] of tex.entries()) {
      if (tex.size <= CACHE) break;
      if (!texInUse(o)) { o.dispose(); tex.delete(k); }
    }
  };
  const texOf = (face, w, h) => {
    const sc = scOf();
    const ver = sc !== 1 ? `${drawSignFaceVer}:${instVer}:${sc}` : `${drawSignFaceVer}:${instVer}`;
    const key = `${ver}|${face}|${w}x${h}`;
    let t = tex.get(key);
    if (t) { tex.delete(key); tex.set(key, t); return t; } // (most recent last)
    t = new CanvasTexture(renderFaceCanvas(face, w, h, sc)); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
    tex.set(key, t);
    trimTexCache();
    return t;
  };
  const geoOf = (w, h) => { const k = `${w}x${h}`; let g = geos.get(k); if (!g) geos.set(k, (g = new PlaneGeometry(w, h))); return g; };
  const nearPool = [], facePool = [], topFaces = [], wanted = new Set(), EMPTY = [];
  /** The drawn faces on the post at (x, y), off it: → objects placed in the scene (a sign knocked over takes them along). */
  function takeFaces(x, y) {
    const out = [];
    for (const [key, q] of quadMap) {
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
    if (nearN && !getAsset(nearPool[0].s.model)) { if (!asked) { asked = true; const p = packOf("sign_street"); if (p) loadPack(p).then(() => again?.(), () => {}); } }
    for (let i = 0; i < nearN; i++) {
      const { d, s } = nearPool[i];
      if (down?.(s.model, s.x, s.y)) continue;
      const baseG = surface(s.x, s.y);
      const faceInfo = kitInfo(s.model)?.plates?.face;
      const g = baseG + (s.lift ? s.lift * ((faceInfo?.size[1] ?? 0.3) + 0.08) : 0);
      if (s.hasPost !== false) kput(s.model, s.x, baseG, -s.y, s.yaw, 1, 1, 1);
      if (s.face && faceInfo && getAsset(s.model)) {
        const key = spotKey(s);
        const rLim = quadMap.has(key) ? T.r + 6 : T.r;
        if (d < rLim) {
          const worse = faceN >= maxFaces && (d > topFaces[faceN - 1].d || (d === topFaces[faceN - 1].d && key >= topFaces[faceN - 1].key));
          if (!worse) {
            let fe = faceN < maxFaces ? (facePool[faceN] || (facePool[faceN] = { d: 0, s: null, g: 0, f: null, key: "" })) : topFaces[maxFaces - 1];
            fe.d = d; fe.s = s; fe.g = g; fe.f = faceInfo; fe.key = key;
            let pos = faceN < maxFaces ? faceN++ : maxFaces - 1;
            while (pos > 0 && (d < topFaces[pos - 1].d || (d === topFaces[pos - 1].d && key < topFaces[pos - 1].key))) { topFaces[pos] = topFaces[pos - 1]; pos--; }
            topFaces[pos] = fe;
          }
        }
      }
    }
    wanted.clear();
    for (let i = 0; i < faceN; i++) wanted.add(topFaces[i].key);
    for (const [key, q] of quadMap) {
      if (!wanted.has(key)) {
        q.grp.removeFromParent();
        q.mesh.material.map = null;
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
          const grp = new Group(), mesh = new Mesh(geoOf(1, 1), seeThrough(new MeshLambertMaterial({ transparent: true, alphaTest: 0.5 })));
          const plate = new Mesh(stackGeo(1, 0.3), backMat);
          plate.visible = false;
          grp.add(plate, mesh);
          q = { grp, mesh, plate };
        }
        q.grp.userData.spotKey = key;
        quadMap.set(key, q);
      }
      const [w, h] = f.size, t = texOf(s.face, w, h);
      const zOff = s.hasPost === false ? 0.018 : f.center[2] + 0.004;
      const ng = geoOf(w, h);
      if (q.mesh.geometry !== ng) q.mesh.geometry = ng;
      if (q.mesh.material.map !== t) { q.mesh.material.map = t; q.mesh.material.needsUpdate = true; }
      q.mesh.position.set(f.center[0], f.center[1], zOff);
      q.plate.visible = s.hasPost === false && (s.lift || 0) > 0;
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
    const { spots: added, dropIndices } = mapillarySceneSpots(layer, C, space, base);
    const kept = base.filter((_, i) => !dropIndices.has(i));
    spots.splice(0, spots.length, ...kept, ...added);
    stats.spots = spots.length;
    stats.mapillary = added.length;
    return added.length;
  }
  function dispose() {
    for (const q of quadMap.values()) { q.grp.removeFromParent(); q.mesh.material.dispose(); }
    for (const q of idleQuads) { q.grp.removeFromParent(); q.mesh.material.dispose(); }
    backMat.dispose();
    for (const t of tex.values()) t.dispose();
    for (const g of geos.values()) g.dispose();
    tex.clear(); quadMap.clear(); idleQuads.length = 0;
  }
  return { relay, takeFaces, addMapillary, setDrawSignFace: setInstanceDrawSignFace, dispose, stats, spots };
}
