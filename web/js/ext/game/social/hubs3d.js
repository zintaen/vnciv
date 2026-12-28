// The places a player goes back to and the street services, stood at free roadside plots:
// TRẠM Y TẾ 115, CÔNG AN PHƯỜNG, QUÁN PHỞ, TIỆM SỬA XE, TIỆM TRANG PHỤC, BẾN XÍCH LÔ: kit models (pack "service",
// tools/blender/vnkit_d_service.py); this file only finds their plot, writes their boards, parks the catalogue vehicles
// that wait there and adds what moves (flag, steam, night light)
import {
  CanvasTexture, Group, InstancedMesh, LOD, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
} from "../../../vendor/three/three.module.js";
import { SIDEWALK, widthOf } from "../../../core/space.js";
import { KIT_NIGHT, getAsset, kitInfo, levelDone, levelsOf, loadPack, needLevel, waiting } from "../assets.js";
import { loadCatalogVehicle, loadChars, vehicle } from "../chars.js";
import { track } from "../look/shade.js";
import { hubFronts } from "../systems/lamps.js";
import { flagCloth } from "../systems/vfx.js";
import { seeThrough } from "../world/materials.js";

// The kit model of each place and the ground it takes: plot [x0, z0, x1, z1] m (the origin is the front door, where the
// player comes back; the street is toward +z), bay [x, z] the ambulance's parking spot, seat [x, z, turn] the eater's stool.
const PLACES = {
  hospital: { asset: "svc_clinic", kind: "clinic", plot: [-7.3, -6.9, 7.3, 8.2], bay: [4.5, 4.75] },
  station: { asset: "svc_police", kind: "police", plot: [-5.3, -7.0, 5.3, 4.8] },
  phoShop: { asset: "svc_pho", kind: "pho", plot: [-3.2, -7.3, 3.2, 2.4], seat: [-1.19, -1.35, -Math.PI / 2] },
  repairShop: { asset: "svc_repair", plot: [-3.0, -6.1, 3.0, 2.3] },
  tailorShop: { asset: "svc_tailor", plot: [-2.9, -6.0, 2.9, 1.8] },
  cycloStand: { asset: "svc_cyclo", plot: [-2.8, -1.3, 2.8, 1.9] },
};
/** A model's point (lx, lz) → scene metres. */
const toScene = (h, lx, lz) => ({ x: h.x + lx * Math.cos(h.yaw) + lz * Math.sin(h.yaw), y: h.y + lx * Math.sin(h.yaw) - lz * Math.cos(h.yaw) });

function nearestRoadDir(roads, x, y) {
  let bestD = Infinity, rx = x + 1, ry = y;
  for (const row of roads || []) {
    for (let i = 1; i + 3 < row.length; i += 2) {
      const ax = row[i], ay = row[i + 1], bx = row[i + 2], by = row[i + 3];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      if (l2 < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      const px = ax + dx * t, py = ay + dy * t;
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; rx = px; ry = py; }
    }
  }
  const vx = rx - x, vy = ry - y;
  if (Math.hypot(vx, vy) < 0.2) return { roadDist: bestD, yaw: 0 };
  return { roadDist: bestD, yaw: Math.atan2(vy, vx) + Math.PI / 2 };
}

function isHubSpotClear(x, y, hit, wet, occHit = null) {
  if (wet && wet(x, y)) return false;
  if (occHit && occHit(x, y, 2.8)) return false;
  if (hit && hit(x, y, 2.6)) return false;
  for (let a = 0; a < 8; a++) {
    const ang = (a * Math.PI) / 4;
    const px = x + Math.cos(ang) * 2.6, py = y + Math.sin(ang) * 2.6;
    if (hit && hit(px, py, 1.0)) return false;
    if (occHit && occHit(px, py, 1.1)) return false;
  }
  return true;
}

/** Whether a plot is free, level ground: no building, water, carriageway, rail, park (unless `parks`) or placed thing,
 *  and no street tree on it or in front of its door (unless `trees`). */
function plotFree(S, h, [x0, z0, x1, z1], { parks, trees, bay }) {
  const W = S.world, sp = W?.space, pts = [], c = Math.cos(h.yaw), s = Math.sin(h.yaw);
  if (!trees && W?.crowns?.(h.x, h.y, 24).some(([tx, , ty]) => {
    const lx = (tx - h.x) * c + (ty - h.y) * s, lz = (tx - h.x) * s - (ty - h.y) * c;
    return lz > z0 - 0.5 && (lz < z1 + 0.5 ? lx > x0 - 0.5 && lx < x1 + 0.5 : lz < z1 + 5 && Math.abs(lx) < 2.4);
  })) return false;
  const nx = Math.ceil((x1 - x0) / 1.6), nz = Math.ceil((z1 - z0) / 1.6);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const p = toScene(h, x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz);
    if (W?.block?.hit?.(p.x, p.y, 0.5) || S.C?.measured?.inside(p.x, p.y) || sp?.wet?.(p.x, p.y) || sp?.clear?.(p.x, p.y) < 0.5 || sp?.rail?.(p.x, p.y) < 1) return false;
    if (!parks && W?.park?.(p.x, p.y) > -Infinity) return false;
    pts.push(p);
  }
  if (W?.surface) { const g = pts.map((p) => W.surface(p.x, p.y)); if (Math.max(...g) - Math.min(...g) > 0.6) return false; }
  // (the ambulance's way out of its bay to the carriageway: no trunk, post or sign in it)
  if (bay && sp?.occ?.hit) for (let z = bay[1]; z < z1 + 12; z += 1) { const p = toScene(h, bay[0], z); if (sp.occ.hit(p.x, p.y, 1.2)) return false; if (sp.clear?.(p.x, p.y) < -1) break; }
  return !sp?.occ?.hit || !pts.some((p) => sp.occ.hit(p.x, p.y, 0.5));
}

/** Would a place at (x, y) stand in the first view of whoever enters (world.start {x, y, yaw}): within 60 m, 45 degrees to either side? Seen from behind there, it stood on the open square before Bến Thành market. */
export const inFirstView = (at, x, y) => { if (!at) return false; const dx = x - at.x, dy = y - at.y, d = Math.hypot(dx, dy); return d < 60 && dx * Math.sin(at.yaw || 0) + dy * Math.cos(at.yaw || 0) > 0.7 * d; };

/** The free plot nearest (sx, sy) within `reach` m that fronts a street squarely, or null. */
function pickPlot(S, sx, sy, plot, { reach = 150, avoid = [], minSep = 40, parks = false, trees = false, bay = null } = {}) {
  const half = (S.C?.half_m || 220) - 12, cands = [];
  for (const row of S.C?.roads || []) {
    if (row[0] === 5 || row[0] === 7) continue; // (a street an ambulance can use)
    const off = widthOf(row) / 2 + SIDEWALK(row[0]) / 2 + 0.6 + plot[3];
    for (let i = 1; i + 3 < row.length; i += 2) {
      const ax = row[i], ay = row[i + 1], dx = row[i + 2] - ax, dy = row[i + 3] - ay, L = Math.hypot(dx, dy);
      const t = L && ((sx - ax) * dx + (sy - ay) * dy) / L; // (the foot of the seed on this segment: far ones are skipped whole)
      if (!(L > 1) || Math.hypot(ax + (dx * Math.max(0, Math.min(L, t))) / L - sx, ay + (dy * Math.max(0, Math.min(L, t))) / L - sy) > reach + off) continue;
      for (let u = 2; u < L; u += 4) for (const s of [1, -1]) {
        const nx = (-dy / L) * s, ny = (dx / L) * s, x = ax + (dx / L) * u + nx * off, y = ay + (dy / L) * u + ny * off, d = Math.hypot(x - sx, y - sy);
        if (d <= reach && Math.abs(x) < half && Math.abs(y) < half && !inFirstView(S.world?.start, x, y) && !avoid.some((a) => Math.hypot(x - a.x, y - a.y) < minSep)) cands.push({ x, y, yaw: Math.atan2(-nx, ny), d });
      }
    }
  }
  return cands.sort((a, b) => a.d - b.d).find((h) => plotFree(S, h, plot, { parks, trees, bay })) || null;
}

/** A service place's plot: beside a real one the map has (C.services, pipeline/build/game_services.py), else the nearest
 *  free plot to (sx, sy), then one in a park, then any clear spot. */
function siteOf(S, id, sx, sy, avoid, minSep) {
  const P = PLACES[id], real = S.C?.services?.[P.kind] || [];
  for (const trees of [false, true]) for (const [x, y, name] of real) {
    const h = pickPlot(S, x, y, P.plot, { avoid, minSep, trees, bay: P.bay });
    if (h) return { x: h.x, y: h.y, yaw: h.yaw, near: name };
  }
  const h = pickPlot(S, sx, sy, P.plot, { reach: 600, avoid, minSep, bay: P.bay }) || pickPlot(S, sx, sy, P.plot, { reach: 600, avoid, minSep, parks: true, trees: true, bay: P.bay });
  return h ? { x: h.x, y: h.y, yaw: h.yaw } : pickRoadsideSpot(S, sx, sy, avoid, minSep);
}

function pickRoadsideSpot(S, seedX, seedY, avoid = null, minSep = 55) {
  const hit = S.world?.block?.hit;
  const occHit = S.world?.space?.occ?.hit;
  const wet = S.world?.space?.wet;
  const roads = S.C?.roads || [];
  const half = (S.C?.half_m || 220) - 22;
  const avoids = Array.isArray(avoid) ? avoid.filter(Boolean) : avoid ? [avoid] : [];

  const evalSpot = (x, y) => {
    if (Math.abs(x) > half || Math.abs(y) > half) return null;
    if (avoids.some((a) => Math.hypot(x - a.x, y - a.y) < minSep)) return null;
    if (S.C?.measured?.inside(x, y, 1) || !isHubSpotClear(x, y, hit, wet, occHit)) return null;
    const rd = nearestRoadDir(roads, x, y);
    if (roads.length && (rd.roadDist < 3.2 || rd.roadDist > 22)) return null;
    return { x, y, yaw: rd.yaw, score: Math.abs(rd.roadDist - 6.5) };
  };

  let best = null;
  for (let r = 6; r <= 120; r += 6) {
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI * 2) / 16;
      const cand = evalSpot(seedX + Math.cos(a) * r, seedY + Math.sin(a) * r);
      if (cand && (!best || cand.score < best.score)) best = cand;
    }
    if (best) return best;
  }

  for (let r = 4; r <= 80; r += 5) {
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI * 2) / 12;
      const x = seedX + Math.cos(a) * r, y = seedY + Math.sin(a) * r;
      if (avoids.some((a0) => Math.hypot(x - a0.x, y - a0.y) < minSep * 0.7)) continue;
      if (Math.abs(x) <= half && Math.abs(y) <= half && isHubSpotClear(x, y, hit, wet, occHit)) {
        return { x, y, yaw: nearestRoadDir(roads, x, y).yaw };
      }
    }
  }
  return { x: seedX * 0.5, y: seedY * 0.5, yaw: 0 };
}

/**
 * Resolve the plots of "Trạm Y Tế · Cấp Cứu 115" (with `ambulance` {x, y, h}: where its ambulance parks, facing the
 * street), "Công An Phường", "Quán Phở & Trà Đá", and the spots of "Tiệm Sửa Xe · Rửa Xe", "Tiệm Trang Phục",
 * "Bến Xích Lô · Xe Ôm".
 */
export function resolveCityHubs(S) {
  const sx = S.C?.start?.x ?? S.px ?? 0;
  const sy = S.C?.start?.y ?? S.py ?? 0;
  const at = { x: sx, y: sy }; // (the start spot: nothing is built round a player who enters)
  const hSpot = siteOf(S, "hospital", sx + 78, sy + 68, [at], 25);
  const sSpot = siteOf(S, "station", sx - 78, sy - 68, [hSpot, at], 40);
  const pSpot = siteOf(S, "phoShop", sx + 28, sy - 24, [hSpot, sSpot, at], 22);
  const rSpot = siteOf(S, "repairShop", sx - 36, sy + 32, [hSpot, sSpot, pSpot, at], 22);
  const tSpot = siteOf(S, "tailorShop", sx + 42, sy + 24, [hSpot, sSpot, pSpot, rSpot, at], 22);
  const cSpot = siteOf(S, "cycloStand", sx - 20, sy - 38, [hSpot, sSpot, pSpot, rSpot, tSpot, at], 18);
  const [bx, bz] = PLACES.hospital.bay, [cx, cz, turn] = PLACES.phoShop.seat;
  return {
    hospital: { ...hSpot, name: "Trạm Y Tế · Cấp Cứu 115", ambulance: { ...toScene(hSpot, bx, bz), h: hSpot.yaw - Math.PI / 2 } },
    station: { ...sSpot, name: "Công An Phường" },
    phoShop: { ...pSpot, name: "Quán Phở & Trà Đá", stool: { ...toScene(pSpot, cx, cz), yaw: Math.PI - pSpot.yaw - turn } },
    repairShop: { ...rSpot, name: "Tiệm Sửa Xe · Rửa Xe" },
    tailorShop: { ...tSpot, name: "Tiệm Trang Phục" },
    cycloStand: { ...cSpot, name: "Bến Xích Lô · Xe Ôm" },
  };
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
  let panes = null;
  let gone = false;
  const place = (id) => {
    const { asset, bay } = PLACES[id], h = hubs[id], info = kitInfo(asset)?.service;
    if (!getAsset(asset) || !h) return;
    const g = new Group(), see = id === "cycloStand" ? seeThrough : (m) => m; // (posts and boards, no walls: gone while before the player)
    g.name = asset;
    g.position.set(h.x, world.surface ? world.surface(h.x, h.y) : 0, -h.y);
    g.rotation.y = h.yaw || 0;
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
    for (const [id, x, z, yaw, up] of info?.ride || []) rideTurn(h).then(loadChars).then(() => loadCatalogVehicle(id)).then((ok) => {
      if (gone || !ok) return;
      const v = vehicle(id, { forceBadge: false }), far = new LOD();
      v.setKickstand?.(true, true); v.update?.(0, 0, 0);
      v.object.position.set(x, up, z); v.object.rotation.y = yaw;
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
      gone = true; hubFronts.length = 0;
      for (const id of Object.keys(PLACES)) world.space?.occ?.set?.(`hub-${id}`, []);
      world.space?.occ?.set?.("hub-bay", []);
      root.removeFromParent();
      for (const d of [...disposables, ...rides]) d.dispose?.();
    },
  };
}
