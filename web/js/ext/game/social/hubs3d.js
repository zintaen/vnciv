// The places a player goes back to and the street services, stood in the rows of houses (hub_sites.js chooses where):
// TRẠM Y TẾ 115, CÔNG AN PHƯỜNG, QUÁN PHỞ, TIỆM SỬA XE, TIỆM TRANG PHỤC, BẾN XÍCH LÔ: kit models (pack "service",
// tools/blender/vnkit_d_service.py); this file writes their boards, parks the catalogue vehicles
// that wait there and adds what moves (flag, steam, night light)
import {
  BoxGeometry, CanvasTexture, Group, InstancedMesh, LOD, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
} from "../../../vendor/three/three.module.js";
import { KIT_NIGHT, getAsset, kitInfo, levelDone, levelsOf, loadPack, needLevel, waiting } from "../assets.js";
import { loadCatalogVehicle, loadChars, vehicle } from "../chars.js";
import { track } from "../look/shade.js";
import { hubFronts } from "../systems/lamps.js";
import { flagCloth } from "../systems/vfx.js";
import { SURF, surfaced } from "../lmdraw.js";
import { seeThrough } from "../world/materials.js";
import { PLACES, plinths, toScene } from "./hub_sites.js";

/** The places of the scene as it was built (social/hub_sites.js chose them): "Trạm Y Tế · Cấp Cứu 115" (with `ambulance` {x, y, h}: where its ambulance parks, facing the street),
 *  "Công An Phường", "Quán Phở & Trà Đá", "Tiệm Sửa Xe · Rửa Xe", "Tiệm Trang Phục", "Bến Xích Lô · Xe Ôm"; those the scene has no ground for are left out. */
export function resolveCityHubs(S) {
  const H = S.world?.hubs || {}, out = {}, [bx, bz] = PLACES.hospital.bay, [cx, cz, turn] = PLACES.phoShop.seat;
  const NAMES = { hospital: "Trạm Y Tế · Cấp Cứu 115", station: "Công An Phường", phoShop: "Quán Phở & Trà Đá", repairShop: "Tiệm Sửa Xe · Rửa Xe", tailorShop: "Tiệm Trang Phục", cycloStand: "Bến Xích Lô · Xe Ôm" };
  for (const [id, h] of Object.entries(H)) out[id] = { ...h, name: NAMES[id] };
  if (H.hospital) out.hospital.ambulance = { ...toScene(H.hospital, bx, bz), h: H.hospital.yaw - Math.PI / 2 };
  if (H.phoShop) out.phoShop.stool = { ...toScene(H.phoShop, cx, cz), yaw: Math.PI - H.phoShop.yaw - turn };
  return out;
}

/** A shop or office board from its kit.json row {size [w, h] m, bg, frame?, mark? (cross | star | top: a star above), lines
 *  [[text, colour, share of the height]…]}, the text narrowed to fit. */
function boardTexture({ size: [w, h], bg, frame, mark, lines }) {
  const c = document.createElement("canvas"), k = Math.min(1024 / w, 512 / h, 260);
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext("2d"), W = c.width, H = c.height, m = Math.min(W, H);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (frame) { g.strokeStyle = frame; g.lineWidth = m * 0.035; g.strokeRect(m * 0.05, m * 0.05, W - m * 0.1, H - m * 0.1); }
  const side = mark && mark !== "top" ? H * 0.82 : 0, r = mark === "top" ? H * 0.2 : H * 0.3, mx = mark === "top" ? W / 2 : H * 0.5, my = mark === "top" ? H * 0.32 : H / 2;
  if (mark === "cross") {
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(mx, my, r, 0, 7); g.fill();
    g.fillStyle = "#1f8a4c"; g.fillRect(mx - r * 0.2, my - r * 0.66, r * 0.4, r * 1.32); g.fillRect(mx - r * 0.66, my - r * 0.2, r * 1.32, r * 0.4);
  } else if (mark) {
    g.fillStyle = "#ffd83a"; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.382 : r; g.lineTo(mx + Math.cos(a) * q, my + Math.sin(a) * q); }
    g.fill();
  }
  g.textAlign = "center"; g.textBaseline = "middle";
  const top = mark === "top" ? H * 0.58 : 0, sum = lines.reduce((s, l) => s + l[2] * H, 0), gap = (H - top - sum) / (lines.length + 1);
  let y = top + gap;
  for (const [text, colour, share] of lines) {
    g.fillStyle = colour; g.font = `800 ${share * H}px "Be Vietnam Pro", system-ui, sans-serif`;
    g.fillText(text, side + (W - side) / 2, y + share * H * 0.54, (W - side) * (side ? 0.94 : 0.9));
    y += share * H + gap;
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

/** A lit window seen from outside: a warm ceiling glow, drawn curtains, a mullion (laid over the glass at night). */
function paneTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "#fff0cc"); g.addColorStop(0.45, "#e9c48a"); g.addColorStop(1, "#8a6a45");
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  for (const x0 of [0, 96]) for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? "rgba(120,84,50,.62)" : "rgba(150,110,70,.55)"; x.fillRect(x0 + i * 4, 0, 4, 128); }
  x.fillStyle = "#3a322a"; x.fillRect(62, 0, 4, 128); x.fillRect(0, 34, 128, 3);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

/** A soft round puff of steam. */
function puffTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,.75)"); r.addColorStop(0.5, "rgba(255,255,255,.25)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

/** Wall lines [[x0, z0, x1, z1]…] of a model → the ground's occupancy discs (world/place.js), 0.14 m, no gap to walk through. */
export function wallDiscs(h, lines, r = 0.14) {
  const out = [];
  for (const [x0, z0, x1, z1] of lines) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (r * 1.6));
    for (let i = 0; i <= n; i++) { const p = toScene(h, x0 + ((x1 - x0) * i) / (n || 1), z0 + ((z1 - z0) * i) / (n || 1)); out.push([p.x, p.y, r]); }
  }
  return out;
}

/** Stand the places of resolveCityHubs() in the scene. The kit models come with their pack (`ready` settles then); their
 *  walls take the ground (occupancy), their boards and rooms are lit at night. */
export function createCityHubs3d(scene, world, hubs, from = () => null) {
  const root = new Group();
  root.name = "city_hubs_3d";
  const disposables = [];
  const geo = (g) => { disposables.push(g); return g; };
  const mat = (m) => { disposables.push(m); track(m); return m; };
  const tex = (t) => { disposables.push(t); return t; };
  // (the way down out of the map: only a place in sight of the landing loads its vehicles for it, the rest once the player stands)
  const rideTurn = (h) => { const p = from(); return Promise.resolve(p && Math.hypot(h.x - p[0], h.y - p[1]) > 100 ? waiting() : null); };

  const boards = [], puffs = [], lights = [], rides = [];
  let panes = null, stone = null;
  let gone = false;
  if (world.surface) { const W = world.stage || world; W.plinth = null; W.plinth = plinths(world.hubs || {}, world.surface); for (const id of Object.keys(hubs)) Object.assign(hubs[id], { z: world.hubs?.[id]?.z, foot: world.hubs?.[id]?.foot }); }
  const place = (id) => {
    const { asset, bay } = PLACES[id], h = hubs[id], info = kitInfo(asset)?.service;
    if (!getAsset(asset) || !h) return;
    const g = new Group(), see = id === "cycloStand" ? seeThrough : (m) => m; // (posts and boards, no walls: gone while before the player)
    g.name = asset;
    g.position.set(h.x, h.z ?? 0, -h.y);
    g.rotation.y = h.yaw || 0;
    if (id === "cycloStand" || h.z - h.foot > 0.55) { const [x0, z0, x1, z1] = PLACES[id].plot, d = h.z - h.foot + 0.3, m = new Mesh(geo(new BoxGeometry(x1 - x0, d, z1 - z0)), stone ||= mat(surfaced(new MeshStandardMaterial({ color: "#a8a094", roughness: 0.9 }), SURF.slab))); // its plinth, from under the lowest ground up to its floors (the houses' models have one of 0.6 m)
      m.position.set((x0 + x1) / 2, -d / 2 - 0.004, (z0 + z1) / 2); m.receiveShadow = m.castShadow = true; g.add(m); }
    const lod = new LOD();
    for (const lv of levelsOf(asset)) {
      if (lv === 1) continue; // (3 MB for 45..110 m alone: the full model holds to 90 m instead)
      const add = (m) => {
        if (gone || !m) return;
        const mesh = new Mesh(m.geometry, see(m.material));
        mesh.castShadow = lv < 2; mesh.receiveShadow = true;
        lod.addLevel(mesh, [0, 0, 90, 220][lv]);
      };
      const name = lv ? `${asset}@${lv}` : asset;
      if (needLevel(asset, lv)) add(getAsset(name)); else levelDone(asset, lv).then(() => add(getAsset(name)));
    }
    g.add(lod);
    for (const row of info?.signs || []) {
      const map = tex(boardTexture(row)), m = mat(new MeshStandardMaterial({ map, roughness: 0.42, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.04 }));
      const b = new Mesh(geo(new PlaneGeometry(...row.size)), see(m));
      b.position.set(...row.at); b.rotation.y = row.ry || 0;
      boards.push(m); g.add(b);
    }
    if (info?.windows) {
      panes ||= tex(paneTexture());
      const m = mat(new MeshBasicMaterial({ map: panes, color: 0xb0b0b0, transparent: true, opacity: 0, depthWrite: false }));
      const im = new InstancedMesh(geo(new PlaneGeometry(1, 1)), m, info.windows.length), o = new Object3D();
      info.windows.forEach(([x, y, z, w, hh, ry], i) => {
        o.position.set(x + Math.sin(ry) * 0.006, y, z + Math.cos(ry) * 0.006); o.rotation.y = ry; o.scale.set(w, hh, 1); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      });
      im.visible = false; lights.push(im); g.add(im);
    }
    if (info?.steam) {
      const map = tex(puffTexture());
      for (let i = 0; i < 5; i++) {
        const m = new SpriteMaterial({ map, transparent: true, depthWrite: false }); disposables.push(m);
        const s = new Sprite(m); g.add(s); puffs.push({ s, at: info.steam, phase: i / 5 });
      }
    }
    for (const [id, x, z, yaw] of info?.ride || []) rideTurn(h).then(loadChars).then(() => loadCatalogVehicle(id, true)).then((ok) => {
      if (gone || !ok) return;
      const v = vehicle(id, { light: true, forceBadge: false }), far = new LOD();
      if (!v) return; // (the characters' pack did not come: no vehicles either, as elsewhere)
      v.setKickstand?.(true, true); v.update?.(0, 0, 0);
      { const p = toScene(h, x, z); v.object.position.set(x, world.surface(p.x, p.y) - g.position.y, z); } v.object.rotation.y = yaw;
      far.addLevel(v.object, 0); far.addLevel(new Group(), 80); // (small things: gone beyond 80 m)
      rides.push(v); g.add(far);
    });
    if (info?.flag) {
      const [fx, fz, fh] = info.flag, f = flagCloth([{ x: 0, y: 0, kind: 0, h: fh, yaw: 0 }], () => 0);
      disposables.push(...f.geos, ...f.mats);
      f.im.position.set(fx, 0, fz); g.add(f.im); // (the model has the pole)
    }
    const dep = toScene(h, 0, -1.8); // the room lit at night, from the pool of front lights (systems/lamps.js)
    hubFronts.push([dep.x, g.position.y + 2.6, -dep.y, "#ffe9cf"]);
    world.space?.occ?.add?.(`hub-${id}`, wallDiscs(h, info?.solid || []));
    if (bay && !h.ambulance.parked) world.space?.occ?.add?.("hub-bay", [[h.ambulance.x, h.ambulance.y, 1.2]]); // (kept free until it stands there: live.js parkAmbulance)
    root.add(g);
  };
  world.space?.occ?.set?.("hub-plot", []); // (kept free while the scene was planted: systems/placement.js; from here on their walls hold the ground)
  const ready = loadPack("service").then(() => { if (!gone) for (const id of Object.keys(PLACES)) place(id); });

  scene.add(root);

  return {
    root,
    hubs,
    ready,
    update(now = performance.now()) {
      const lit = KIT_NIGHT.uLamps.value;
      for (const m of boards) m.emissiveIntensity = 0.04 + lit * 0.62;
      for (const im of lights) { im.visible = lit > 0.02; im.material.opacity = lit * 0.9; }
      for (const { s, at, phase } of puffs) {
        const u = (now * 0.00028 + phase) % 1;
        s.position.set(at[0] + Math.sin(u * 5 + phase * 9) * 0.07 * (1 + u), at[1] + u * 0.95, at[2] + Math.cos(u * 4 + phase * 7) * 0.05);
        s.scale.setScalar(0.28 + u * 0.55);
        s.material.opacity = 0.5 * (1 - u) * Math.min(1, u * 5) * (1 - lit * 0.45);
      }
    },
    dispose() {
      gone = true; hubFronts.length = 0; (world.stage || world).plinth = null;
      for (const id of Object.keys(PLACES)) world.space?.occ?.set?.(`hub-${id}`, []);
      world.space?.occ?.set?.("hub-bay", []);
      root.removeFromParent();
      for (const d of [...disposables, ...rides]) d.dispose?.();
    },
  };
}
