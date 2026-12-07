// C10 interiors: the inside of a pagoda's main hall, a đình, a market hall, a Huế garden house (nhà rường) or a stilt
// house, built on the fly in its own small three.js scene (drawn by the world's renderer instead of the city while the
// player is inside; disposed on leaving). One style per type, from the kit (culture-home, culture-street,
// culture-village, nature, people packs) and procedural wood / tile / bamboo textures: illustrative, not any building's
// own plan. First person, walk only in sacred halls.
//   const room = await buildRoom(type, {getAsset, person, real, hour});  person(id) → a rigged figure (chars.js), or null  room.scene, room.camera, room.solid(x, z), room.size, room.dispose()
import { AmbientLight, BoxGeometry, CanvasTexture, Color, CylinderGeometry, Group, HemisphereLight, Mesh, MeshLambertMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, PointLight, RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace } from "../../../vendor/three/three.module.js";
import { t } from "../../../i18n.js";
import { esc } from "../../../format.js";
import { step as walkStep } from "../logic.js";
import { wiki } from "./index.js";

const WALK = 1.4, RUN = 3.8; // m/s (live.js)
const QUIET = 0.3; // the ambient sound in a sacred hall: a gain while inside, never the saved volume
const TYPE = { pagoda: "the main hall of the pagoda", dinh: "the communal house (đình)", market: "the market hall", garden: "the garden house (nhà rường)", stilt: "the stilt house" };

/** Step inside door's room: builds it, then life.inside = {item, update(dt), draw(), leave()} until the player leaves. */
export async function enterRoom(life, door) {
  const s = life.s, A = await import("../assets.js");
  await A.loadKit(PACKS).catch(() => {});
  const real = (s.look?.state?.().tier ?? "real") === "real", info = life.life.interiors[door.type];
  const Ch = await import("../chars.js").catch(() => null);
  const person = (id) => { const c = Ch?.character(id, { lod: 1 }); if (!c) return null; c.play("idle", 0); c.update(0); c.object.userData.dispose = () => c.dispose(); return c.object; }; // (a still idle pose)
  const room = await buildRoom(door.type, { getAsset: A.getAsset, person, real, hour: s.clock?.h ?? 12 });
  if (life.dead || !s.world) { room.dispose(); return; }
  let x = 0, y = -(room.size[1] / 2 - 1.2);
  const yaw0 = s.yaw, pitch0 = s.pitch;
  const I = {
    item: life.item(`out:${door.type}`, () => t("Go outside"), () => I.leave()),
    leave() {
      if (life.inside !== I) return;
      life.inside = null; s.inside = null; s.el?.classList.remove("gm-in");
      s.snd?.setGain?.(1);
      s.yaw = yaw0 + Math.PI; s.pitch = pitch0; // (back out of the door, facing away from it)
      room.dispose(); s.closeCard?.(); life.refresh();
    },
    /** A frame inside: first-person walking (walk only in a sacred hall), the camera at eye height. */
    update(dt) {
      if (info.sacred && s.snd && I.snd !== s.snd) { I.snd = s.snd; s.snd.setGain?.(QUIET); } // (also a sound switched on inside)
      const k = s.keys, ix = (k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0) + s.stickIn[0], iy = (k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0) + s.stickIn[1];
      const run = !info.sacred && (k.has("run") || Math.hypot(...s.stickIn) > 0.95);
      const st = walkStep(x, y, [ix, iy], s.yaw, run ? RUN : WALK, dt, 1e4);
      if (st) { if (!room.solid(st[0], -y)) x = st[0]; if (!room.solid(x, -st[1])) y = st[1]; }
      const cam = room.camera, c = s.canvas;
      cam.aspect = (c.clientWidth || 1) / (c.clientHeight || 1); cam.updateProjectionMatrix();
      cam.position.set(x, 1.6, -y);
      cam.lookAt(x + Math.sin(s.yaw), 1.6 + Math.tan((0.34 - s.pitch) * 0.9), -y - Math.cos(s.yaw));
      // the prompt: "Go outside" by the door, else nothing
      const it = Math.hypot(x - room.door[0], -y - room.door[1]) < 2.2 ? I.item : null;
      if (it !== s.near) { s.near = it; const pr = s.$(".gm-prompt"); pr.hidden = !it; if (it) pr.innerHTML = `<kbd>E</kbd> ${esc(it.prompt)}`; }
    },
    draw() { s.world.renderer.render(room.scene, room.camera); },
    get pos() { return [x, y]; },
  };
  life.inside = I; s.inside = I;
  s.yaw = 0; s.pitch = 0.34; s.el.classList.add("gm-in");
  s.closeCard?.();
  s.toast(info.sacred ? `🙏 ${t("A place of worship: walk quietly, no running.")}` : `🚪 ${t("You step inside {where}.", { where: door.name })}`);
  s.card(door.name, t("Inside {what}: drawn in one style from its article, not this building's own plan.", { what: t(TYPE[door.type]) }), [
    { text: `“${info.quote}”`, src: wiki(info.url) },
    ...(door.url ? [{ text: t("This place on the map."), src: { label: door.url.includes("wikidata") ? "Wikidata" : door.url.includes("openstreetmap") ? "OpenStreetMap" : "Wikipedia", url: door.url } }] : []),
  ]);
  s.journal?.add({ kind: "architecture", id: `in:${door.type}:${door.name}`.slice(0, 120), name: door.name, url: door.url || info.url });
  life.refresh();
  s.kick?.();
}

// the packs the rooms draw from (assets.js loadKit; each is cached once loaded)
export const PACKS = ["culture-home", "culture-street", "culture-village", "nature", "people"];
// [width (x), depth (z), height] in metres; the door is at +z, the altar or the far wall at -z
export const SIZE = { pagoda: [12, 16, 6.5], dinh: [16, 11, 5.5], market: [24, 18, 7], garden: [12, 8, 4.6], stilt: [10, 7, 4.2] };

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** A canvas texture: draw(c, size) paints it; repeat [u, v]. */
function tex(draw, rep = [1, 1], size = 256) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size;
  const c = cv.getContext("2d"); seed = 7; draw(c, size);
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4;
  return t;
}
const wood = (base, line) => (c, n) => { c.fillStyle = base; c.fillRect(0, 0, n, n); for (let i = 0; i < 90; i++) { c.strokeStyle = line + Math.floor(20 + rnd() * 60).toString(16); c.lineWidth = 0.5 + rnd() * 2; const y = rnd() * n; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(n / 3, y + rnd() * 6 - 3, (2 * n) / 3, y + rnd() * 6 - 3, n, y); c.stroke(); } };
const tiles = (base, grout, k = 4) => (c, n) => { c.fillStyle = grout; c.fillRect(0, 0, n, n); const s = n / k; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const v = Math.floor(rnd() * 24 - 12); c.fillStyle = shade(base, v); c.fillRect(i * s + 2, j * s + 2, s - 4, s - 4); } };
/** Wide, weathered floor planks: a soft grain and thin seams (no stripes). */
const planks = (base, seam) => (c, n) => { wood(base, seam)(c, n); c.globalAlpha = 0.35; c.fillStyle = seam; for (let i = 1; i < 4; i++) c.fillRect(0, (i * n) / 4 - 1, n, 1.5); c.globalAlpha = 1; };
/** Woven bamboo wall (phên tre): a fine two-over-two twill of close tones. */
const weave = (base) => (c, n) => { const k = 48, s = n / k; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { c.fillStyle = shade(base, ((i + Math.floor(j / 2)) % 2 ? -10 : 8) + Math.floor(rnd() * 8 - 4)); c.fillRect(i * s, j * s, s, s); } c.strokeStyle = "rgba(60,40,20,0.18)"; c.lineWidth = 1; for (let i = 0; i <= k; i++) { c.beginPath(); c.moveTo(0, i * s); c.lineTo(n, i * s); c.stroke(); } };
const plaster = (base) => (c, n) => { c.fillStyle = base; c.fillRect(0, 0, n, n); for (let i = 0; i < 600; i++) { c.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`; c.fillRect(rnd() * n, rnd() * n, 3, 3); } };
/** Gilded carving on dark lacquer (a cửa võng): scrolls and a frame, illustrative. */
const carved = (c, n) => { c.fillStyle = "#3a120c"; c.fillRect(0, 0, n, n); c.strokeStyle = "#d9a640"; c.lineWidth = 3; c.strokeRect(6, 6, n - 12, n - 12);
  for (let i = 0; i < 26; i++) { const x = 16 + rnd() * (n - 32), y = 16 + rnd() * (n - 32), r = 6 + rnd() * 14; c.lineWidth = 1 + rnd() * 2.5; c.beginPath(); c.arc(x, y, r, rnd() * 6, rnd() * 6 + 3.5); c.stroke(); } };
function shade(hex, v) { const n = parseInt(hex.slice(1), 16), f = (x) => Math.max(0, Math.min(255, x + v)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }

export async function buildRoom(type, { getAsset, person = null, real = true, hour = 12 } = {}) {
  const [W, D, H] = SIZE[type] || SIZE.pagoda, scene = new Scene(), solids = [], own = [];
  const mat = (o) => { const m = real ? new MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...o }) : new MeshLambertMaterial(o.emissive ? { color: o.color, map: o.map, emissive: o.emissive } : { color: o.color, map: o.map }); own.push(m); if (o.map) own.push(o.map); return m; };
  const add = (geo, m, x, y, z, solid = false) => { const me = new Mesh(geo, m); me.position.set(x, y, z); scene.add(me); own.push(geo); if (solid) { geo.computeBoundingBox(); const b = geo.boundingBox; solids.push([x + b.min.x, z + b.min.z, x + b.max.x, z + b.max.z]); } return me; };
  const box = (w, h, d, m, x, y, z, solid) => add(new BoxGeometry(w, h, d), m, x, y + h / 2, z, solid);
  const kit = (name, x, z, rot = 0, s = 1, y = 0, solid = true) => {
    const a = getAsset?.(name);
    if (!a) return null;
    const m = new Mesh(a.geometry, real ? (kitStd ??= mat({ vertexColors: true, roughness: 0.7 })) : a.material);
    m.position.set(x, y, z); m.rotation.y = rot; m.scale.setScalar(s); scene.add(m);
    const b = a.geometry.boundingBox; // (the kit's own box: its arrays may already be off the CPU, world/materials.js)
    if (solid) { const r = b ? Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * s / 2 : 0.6; solids.push([x - r, z - r, x + r, z + r]); }
    return m;
  };
  let kitStd = null;
  const P = {
    pagoda: { floor: tiles("#9a4a2c", "#5a3a2a"), fr: [W / 2, D / 2], wall: plaster("#d9c08c"), col: "#8e1f18", beam: wood("#4a2a1a", "#1a0c06"), light: "#ffb45a" },
    dinh: { floor: wood("#6b4426", "#2e1a0c"), fr: [W / 3, D / 3], wall: wood("#5a3820", "#24140a"), col: "#5c3a22", beam: wood("#4a2e1a", "#1a0c06"), light: "#ffbe6a" },
    market: { floor: tiles("#9c9a94", "#6c6a66", 6), fr: [W / 2, D / 2], wall: plaster("#cfc7b4"), col: "#7d8a8e", beam: plaster("#8a8f8f"), light: "#f2f4ff" },
    garden: { floor: wood("#7a5030", "#2e1a0c"), fr: [W / 3, D / 3], wall: wood("#6a4426", "#24140a"), col: "#5a3a22", beam: wood("#4a2e1a", "#1a0c06"), light: "#ffc27a" },
    stilt: { floor: planks("#b3a283", "#6e5e46"), fr: [2, 2], wall: planks("#9a7a52", "#5a4430"), col: "#4a3322", beam: wood("#5a4024", "#1a0c06"), light: "#ffb060" }, // (after a Black Thai house, Vietnam Museum of Ethnology: CC0 photo)
  }[type] || {};
  // shell: floor, walls with the doorway, ceiling, beams
  const floorM = mat({ map: tex(P.floor, P.fr), roughness: type === "market" ? 0.6 : 0.85 });
  add(new PlaneGeometry(W, D).rotateX(-Math.PI / 2), floorM, 0, 0, 0);
  const wallM = mat({ map: tex(P.wall, [W / 4, H / 4]), roughness: 0.95 }), ceilM = mat({ map: tex(P.beam, [W / 3, D / 3]), roughness: 0.9 });
  box(W, H, 0.3, wallM, 0, 0, -D / 2 - 0.15);
  box(0.3, H, D, wallM, -W / 2 - 0.15, 0, 0); box(0.3, H, D, wallM, W / 2 + 0.15, 0, 0);
  const dw = type === "market" ? 5 : 2.4, side = (W - dw) / 2; // the door (the light comes in there)
  box(side, H, 0.3, wallM, -(dw + side) / 2, 0, D / 2 + 0.15); box(side, H, 0.3, wallM, (dw + side) / 2, 0, D / 2 + 0.15);
  box(dw, H - 2.6, 0.3, wallM, 0, 2.6, D / 2 + 0.15);
  add(new PlaneGeometry(W, D).rotateX(Math.PI / 2), ceilM, 0, H, 0);
  const day = hour >= 6 && hour < 18;
  const out = add(new PlaneGeometry(dw, 2.6), mat({ color: day ? "#fff3d6" : "#1b2433", emissive: day ? "#fff0c8" : "#0a1220", emissiveIntensity: day ? 1.2 : 0.4 }), 0, 1.3, D / 2 + 0.31);
  out.rotation.y = Math.PI;
  const beamM = mat({ map: tex(P.beam, [4, 1]) });
  for (let z = -D / 2 + 2; z < D / 2; z += 3) box(W, 0.35, 0.3, beamM, 0, H - 0.6, z);
  // columns: two rows (a market: steel posts), red lacquer in a pagoda
  const colM = mat({ color: P.col, roughness: type === "pagoda" ? 0.35 : 0.75 }), colG = new CylinderGeometry(type === "market" ? 0.16 : 0.22, type === "market" ? 0.16 : 0.24, H, 14);
  own.push(colG);
  const cx = type === "stilt" ? [-2.5, 2.5] : [-W / 4, W / 4];
  for (const x of cx) for (let z = -D / 2 + 3; z < D / 2 - 1.5; z += type === "market" ? 6 : 3.2) { const m = new Mesh(colG, colM); m.position.set(x, H / 2, z); scene.add(m); solids.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]); }
  // the type's own pieces
  const red = mat({ color: "#8a1a14", roughness: 0.4 }), dark = mat({ color: "#3a2416", roughness: 0.6 });
  const ZB = -D / 2 + 1.2;
  if (type === "pagoda" || type === "dinh" || type === "garden") {
    // the altar: stepped tiers at the back wall, the kit's altar table and couplets, lanterns over the aisle
    const tiers = type === "pagoda" ? 3 : 1;
    for (let k = 0; k < tiers; k++) box(W * 0.5 - k * 1.2, 0.9 + k * 0.7, 1.4, k === tiers - 1 ? red : dark, 0, 0, ZB + k * 0.1, true);
    if (type !== "garden") box(W * 0.5, 2.2, 0.15, mat({ map: tex(carved, [1, 1]), roughness: 0.35, metalness: 0.5 }), 0, H - 2.6, ZB - 0.4); // cửa võng: the gilded carved panel
    kit("ban_tho", 0, ZB + 2.3, 0, 1.1);
    kit("cau_doi", cx[0], ZB + 3.2 + 0.25, 0, 1, 0, false); kit("cau_doi", cx[1], ZB + 3.2 + 0.25, 0, 1, 0, false);
    for (let z = ZB + 4; z < D / 2 - 2; z += 4) kit("long_den", 0, z, 0, 1, H - 2.2, false);
    if (type === "dinh") for (const x of [-W / 2 + 1.6, W / 2 - 1.6]) box(2.4, 0.5, D - 4, dark, x, 0, 0.5, true); // the raised side floors (sạp)
    if (type === "garden") { kit("cay_quat", -W / 2 + 1, D / 2 - 1.2); kit("cay_quat", W / 2 - 1, D / 2 - 1.2); kit("chum_vai", -W / 2 + 0.8, -D / 4); }
    if (type === "pagoda") kit("incense_fan", W / 2 - 1.2, ZB + 1.5, -Math.PI / 2, 0.6);
  } else if (type === "market") {
    // three rows of stalls, hats and a tea stall, a few traders standing at them
    // (the traders: the crowd's rigged people (person(id): chars.js LOD1, standing); the kit's walkers only when the
    // characters cannot load: one person, one design)
    const walkers = ["walker_nonla", "walker_elderly", "walker_aobaba", "walker_base"], who = ["farmer", "elder", "farmer_f", "man"];
    const trader = (k, x, z) => { const o = person?.(who[k]); if (!o) return kit(walkers[k], x, z, 0, 1, 0, false); o.position.set(x, 0, z); scene.add(o); own.push({ dispose: () => o.userData.dispose() }); return o; };
    let i = 0;
    for (const z of [-D / 2 + 3, -1, D / 2 - 5]) for (let x = -W / 2 + 3; x < W / 2 - 2; x += 4.5) {
      if (Math.abs(x) < 2.6 && z > 0) continue; // (the aisle from the door stays clear)
      kit("market_stall", x, z, 0); i++;
      if (i % 3 === 0) kit("non_la", x + 0.6, z + 0.2, 0, 1, 0.95, false);
      if (i % 2 === 0) trader(i % 4, x, z + 1.5); // (facing the aisle)
    }
    kit("tra_da", W / 2 - 2, D / 2 - 2.5, -Math.PI / 2); kit("ganh_hang_rong", -W / 2 + 2, D / 2 - 2.5, Math.PI / 2);
  } else if (type === "stilt") {
    // the hearth in the middle of the floor, mats, a jar row and baskets by the wall
    box(1.4, 0.15, 1.4, mat({ color: "#5a4a3a", roughness: 1 }), 0, 0, -0.5, true);
    add(new SphereGeometry(0.3, 10, 6).scale(1, 0.25, 1), mat({ color: "#3a1a0a", emissive: "#c84a10", emissiveIntensity: 0.6 }), 0, 0.17, -0.5); // (embers)
    for (const x of [-2.5, 2.5]) add(new PlaneGeometry(1.8, 3).rotateX(-Math.PI / 2), mat({ map: tex(weave("#cdb88a"), [1, 2]), roughness: 0.95 }), x, 0.01, -0.5); // (sleeping mats)
    kit("loom", W / 2 - 1.4, D / 2 - 2.2, -Math.PI / 2, 0.9);
    kit("jar_row", -W / 2 + 0.9, -D / 2 + 1, 0, 0.7); kit("basket_pile", W / 2 - 1, -D / 2 + 1, 0, 0.8);
  }
  // light: the hall's warm lamps (or the hearth), the daylight through the door, a soft sky fill
  scene.add(new HemisphereLight(day ? "#fff4e0" : "#8090b0", "#4a3424", day ? 0.7 : 0.35));
  scene.add(new AmbientLight("#ffffff", real ? 0.15 : 0.3));
  const stilt = type === "stilt", lamp = new PointLight(P.light, type === "market" ? 40 : stilt ? 6 : 30, Math.max(W, D) * 1.2, 1.6); lamp.position.set(0, stilt ? 0.9 : H - 1, stilt ? -0.5 : ZB + 3); scene.add(lamp);
  const lamp2 = new PointLight(P.light, type === "market" ? 40 : stilt ? 4 : 14, Math.max(W, D), 1.8); lamp2.position.set(0, H - 1.2, D / 4); scene.add(lamp2);
  const door = new PointLight(day ? "#fff2d8" : "#405070", day ? 25 : 4, D * 0.8, 1.5); door.position.set(0, 2, D / 2 - 0.6); scene.add(door);
  scene.background = new Color(type === "market" ? "#d8d6cc" : "#140e0a");
  const camera = new PerspectiveCamera(62, 1, 0.1, 80);
  const solid = (x, z, r = 0.35) => Math.abs(x) > W / 2 - r || Math.abs(z) > D / 2 - r + (Math.abs(x) < dw / 2 ? -0.1 : 0) || solids.some((b) => x > b[0] - r && x < b[2] + r && z > b[1] - r && z < b[3] + r);
  return {
    scene, camera, size: [W, D, H], solid, door: [0, D / 2 - 1], altar: type === "market" ? null : [0, ZB + 2.6],
    dispose() { for (const o of own) o.dispose?.(); scene.clear(); },
  };
}
