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
import { CanvasTexture, Group, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from "../../../vendor/three/three.module.js";
import { getAsset, kitInfo, loadPack, packOf } from "../assets.js";

export const SIGN_R = { desk: 140, phone: 70 }, TEXT = { desk: { n: 16, r: 70 }, phone: { n: 6, r: 40 } }, CACHE = 48;
const KERB = 1.0; // m past the carriageway's edge (the sidewalk band starts 0.35 m out)
const BLUE = "#1f5fbf";
const deg = Math.PI / 180;
/** three.js yaw of a +z-facing model whose front looks along map direction (nx, ny) (x east, y north). */
const yawOf = (nx, ny) => Math.atan2(nx, -ny);

/** The kit model of a sign (QCVN 41 group, core/roads.js signInfo) or null (not drawn: supplementary plates, ends of
 *  prohibition, expressway guide boards, codes the kit has no model for). */
export function signModel(s) {
  if (s.code === "P.102") return "sign_noentry";
  return { prohibition: "sign_prohibit", warning: "sign_warn", mandatory: "sign_mandatory", guide: "sign_indicate" }[s.group] || null;
}
/** What is drawn on a sign's face: a speed limit, a turn ban (else nothing: the model's own figure). */
export const signFace = (s) => (s.code === "P.127" && s.value ? `#v${s.value}` : /^P\.12[34]/.test(s.code) ? `#${s.code}` : null);

/**
 * Where the plates and signs stand. core: decodeRoads(...) of the scene; sp: core/space createSpace over the fitted
 * roads (sp.road: carriageways with their drawn half-widths). → [{kind "plate" | "sign", model, x, y, yaw, face}].
 * A plate: builder point 6 m right of its street's centre line → just past that street's kerb; two boards (yaw, yaw +
 * π) across the street. A sign by a road end (P.102, P.127, P.104: on the right of whoever enters there) faces them; a
 * turn ban (P.123a/b, P.124a: 8 m before the junction, the builder's side is the approaching driver's left) moves to
 * their right and faces them; an OSM-tagged sign node (on the centre line, no heading) goes to the kerb on the right of
 * the nearest carriageway's direction, facing its traffic.
 */
export function signSpots(core, sp) {
  const out = [];
  const ok = (x, y) => sp.clear(x, y) >= 0.3 && !sp.hit(x, y, 0.35) && !sp.wet(x, y);
  // the kerb on side s (+1 right of direction (dx, dy)) of the carriageway through centre point (cx, cy)
  const kerb = (cx, cy, dx, dy, s, fallback) => {
    const n = sp.road.nearest(cx, cy, 6), hw = n && n.d - n.hw < 1.5 ? n.hw : fallback;
    for (const k of [KERB, KERB + 0.6, KERB - 0.5]) { const o = s * (hw + k), x = cx + dy * o, y = cy - dx * o; if (ok(x, y)) return [x, y]; }
    return null;
  };
  for (const p of core.plates || []) {
    const dx = Math.cos(p.h * deg), dy = Math.sin(p.h * deg), cx = p.x - dy * 6, cy = p.y + dx * 6; // (back to the centre line)
    const q = kerb(cx, cy, dx, dy, 1, 2.5);
    if (!q) continue;
    // the junction's other streets (the builder's plate is 7 m out along its street from the node): their names on the
    // same post, one board above another, each across its own street (a T-junction or crossroads names every way)
    const names = [[p.name, dx, dy], ...crossing(core, cx - dx * 7, cy - dy * 7, p.name)];
    names.forEach(([name, ex, ey], lift) => {
      const model = name.length > 24 ? "sign_post_plate" : "sign_street", yaw = yawOf(ex, ey);
      out.push({ kind: "plate", model, x: q[0], y: q[1], yaw, face: name, lift }, { kind: "plate", model, x: q[0], y: q[1], yaw: yaw + Math.PI, face: name, lift });
    });
  }
  for (const s of core.signs || []) {
    const model = signModel(s);
    if (!model) continue;
    let q, nx, ny;
    if (s.src === 0) { // an OSM node on the road
      const n = sp.road.nearest(s.x, s.y, 10);
      if (!n || n.d - n.hw > 1) continue;
      const r = n.row, L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1, dx = (r[n.i + 2] - r[n.i]) / L, dy = (r[n.i + 3] - r[n.i + 1]) / L;
      const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t, fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
      q = kerb(fx, fy, dx, dy, 1, n.hw); nx = -dx; ny = -dy;
    } else {
      const dx = Math.cos(s.h * deg), dy = Math.sin(s.h * deg), cx = s.x - dy * 3.5, cy = s.y + dx * 3.5, ban = /^P\.12[34]/.test(s.code);
      q = kerb(cx, cy, dx, dy, ban ? -1 : 1, 3); nx = ban ? dx : -dx; ny = ban ? dy : -dy;
    }
    if (q) out.push({ kind: "sign", model, x: q[0], y: q[1], yaw: yawOf(nx, ny), face: signFace(s) });
  }
  return out;
}

/** The other named streets at the junction node nearest (x, y) (within 4 m): [[name, dx, dy (its way out of the node)]],
 *  one each, not `own`'s, footways aside. */
export function crossing(core, x, y, own) {
  let v = null, bd = 4;
  core.nodes.forEach((n, i) => { const d = Math.abs(n.x - x) < bd && Math.abs(n.y - y) < bd ? Math.hypot(n.x - x, n.y - y) : Infinity; if (d < bd && n.e.length >= 3) { bd = d; v = i; } });
  if (v === null) return [];
  const out = [], seen = new Set([own]);
  for (const id of core.nodes[v].e) {
    const e = core.edges[id];
    if (!e.name || e.cls === 7 || seen.has(e.name)) continue;
    seen.add(e.name);
    const P = e.pts, at = e.a === v, i = at ? 0 : P.length - 2, j = at ? 2 : P.length - 4, L = Math.hypot(P[j] - P[i], P[j + 1] - P[i + 1]) || 1;
    out.push([e.name, (P[j] - P[i]) / L, (P[j + 1] - P[i + 1]) / L]);
  }
  return out;
}

// --- the faces --------------------------------------------------------------------------------------------------------
/** A face texture: a plate's name (white on blue, upper case as the plates are lettered), or a sign's figure. */
function faceCanvas(face, w, h) {
  const c = document.createElement("canvas"), x = c.getContext("2d");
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
  x.strokeStyle = "#ffffff"; x.lineWidth = Math.max(3, H * 0.05); x.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H - H * 0.16);
  x.fillStyle = "#ffffff"; x.textAlign = "center"; x.textBaseline = "middle";
  const t = face.toLocaleUpperCase("vi"), lines = H > 150 && t.length > 18 ? split(t) : [t];
  let size = Math.min(H * (lines.length > 1 ? 0.34 : 0.56), 80);
  const fit = () => { x.font = `bold ${size}px system-ui, "Segoe UI", Roboto, sans-serif`; return Math.max(...lines.map((l) => x.measureText(l).width)); };
  while (fit() > W * 0.88 && size > 10) size -= 2;
  lines.forEach((l, i) => x.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * size * 1.1));
  return c;
}
const split = (t) => { const w = t.split(" "), k = Math.ceil(w.length / 2); return [w.slice(0, k).join(" "), w.slice(k).join(" ")]; };

/**
 * createSigns(core, sp, surface, scene, phone, again) → {relay(x, y, kput), dispose(), stats}: the plates and signs
 * near (x, y) into the kit (kput) and their faces as small textured quads; the nature pack is fetched on the first
 * relay that has any near (again() re-relays once it is in). surface(x, y): world.js's, the sidewalk as drawn.
 */
export function createSigns(core, sp, surface, scene, phone, again) {
  const spots = signSpots(core, sp), R = phone ? SIGN_R.phone : SIGN_R.desk, T = phone ? TEXT.phone : TEXT.desk;
  const tex = new Map(), quads = [], geos = new Map(), stats = { spots: spots.length, near: 0, faces: 0 };
  let asked = false;
  const texOf = (face, w, h) => {
    const key = `${face}|${w}x${h}`;
    let t = tex.get(key);
    if (t) { tex.delete(key); tex.set(key, t); return t; } // (most recent last)
    t = new CanvasTexture(faceCanvas(face, w, h)); t.colorSpace = SRGBColorSpace; t.anisotropy = phone ? 2 : 4;
    tex.set(key, t);
    if (tex.size > CACHE) { const [k, o] = tex.entries().next().value; if (!quads.some((q) => q.mesh.material.map === o)) { o.dispose(); tex.delete(k); } }
    return t;
  };
  const geoOf = (w, h) => { const k = `${w}x${h}`; let g = geos.get(k); if (!g) geos.set(k, (g = new PlaneGeometry(w, h))); return g; };
  function relay(x, y, kput) {
    const near = [];
    for (const s of spots) { const d = Math.hypot(s.x - x, s.y - y); if (d < R) near.push([d, s]); }
    stats.near = near.length;
    if (near.length && !getAsset(near[0][1].model)) { if (!asked) { asked = true; const p = packOf("sign_street"); if (p) loadPack(p).then(() => again?.(), () => {}); } }
    const faces = [];
    for (const [d, s] of near) {
      const g = surface(s.x, s.y) + (s.lift ? s.lift * ((kitInfo(s.model)?.plates?.face?.size[1] ?? 0.3) + 0.06) : 0); // (a crossing street's board above the first)
      kput(s.model, s.x, g, -s.y, s.yaw, 1, 1, 1);
      if (s.face && d < T.r && getAsset(s.model)) faces.push([d, s, g]);
    }
    faces.sort((a, b) => a[0] - b[0]).length = Math.min(faces.length, T.n * 2);
    for (let i = 0; i < faces.length; i++) {
      const [, s, g] = faces[i], f = kitInfo(s.model)?.plates?.face;
      if (!f) continue;
      let q = quads[i];
      if (!q) { q = { grp: new Group(), mesh: new Mesh(geoOf(1, 1), new MeshLambertMaterial({ transparent: true, alphaTest: 0.5 })) }; q.grp.add(q.mesh); quads.push(q); }
      const [w, h] = f.size, t = texOf(s.face, w, h);
      q.mesh.geometry = geoOf(w, h); q.mesh.material.map = t; q.mesh.material.needsUpdate = true;
      q.mesh.position.set(f.center[0], f.center[1], f.center[2] + 0.004); // (just in front of the face)
      q.grp.position.set(s.x, g, -s.y); q.grp.rotation.set(0, s.yaw, 0);
      if (!q.grp.parent) scene.add(q.grp);
    }
    for (let i = faces.length; i < quads.length; i++) quads[i].grp.removeFromParent();
    stats.faces = faces.length;
  }
  function dispose() {
    for (const q of quads) { q.grp.removeFromParent(); q.mesh.material.dispose(); }
    for (const t of tex.values()) t.dispose();
    for (const g of geos.values()) g.dispose();
    tex.clear(); quads.length = 0;
  }
  return { relay, dispose, stats, spots };
}
