// Visible 3D Vietnamese community service hubs ("TRẠM Y TẾ · CẤP CỨU 115" clinic + 115 ambulance, and
// "CÔNG AN PHƯỜNG" patrol post + tea table) placed cleanly at roadside coordinates for meaningful clinic revival and arrest.
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
} from "../../../vendor/three/three.module.js";

const HOSP_RX = /bệnh viện|trạm y tế|phòng khám|y tế|đa khoa|cấp cứu|hospital|clinic/i;
const POLICE_RX = /công an|đồn công an|police/i;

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

function isHubSpotClear(x, y, hit, wet) {
  if (wet && wet(x, y)) return false;
  if (hit) {
    if (hit(x, y, 2.4)) return false;
    for (let a = 0; a < 4; a++) {
      const ang = (a * Math.PI) / 2;
      if (hit(x + Math.cos(ang) * 2.2, y + Math.sin(ang) * 2.2, 1.0)) return false;
    }
  }
  return true;
}

function findLandmarkTarget(S, rx) {
  const half = (S.C?.half_m || 220) - 18;
  for (const src of [S.C?.landmarks, S.C?.lmRows, S.world?.items]) {
    for (const it of src || []) {
      const lbl = String(it?.name || it?.label || it?.kind || "");
      if (!lbl || !rx.test(lbl)) continue;
      if (!Number.isFinite(it.x) || !Number.isFinite(it.y)) continue;
      if (Math.abs(it.x) > half || Math.abs(it.y) > half) continue;
      return { x: it.x, y: it.y, name: lbl };
    }
  }
  return null;
}

function pickRoadsideSpot(S, seedX, seedY, avoid = null, minSep = 55) {
  const hit = S.world?.block?.hit;
  const wet = S.world?.space?.wet;
  const roads = S.C?.roads || [];
  const half = (S.C?.half_m || 220) - 22;

  const evalSpot = (x, y) => {
    if (Math.abs(x) > half || Math.abs(y) > half) return null;
    if (avoid && Math.hypot(x - avoid.x, y - avoid.y) < minSep) return null;
    if (!isHubSpotClear(x, y, hit, wet)) return null;
    const rd = nearestRoadDir(roads, x, y);
    if (roads.length && (rd.roadDist < 3.2 || rd.roadDist > 22)) return null;
    return { x, y, yaw: rd.yaw, score: Math.abs(rd.roadDist - 6.5) };
  };

  let best = null;
  for (let r = 8; r <= 120; r += 6) {
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI * 2) / 16;
      const cand = evalSpot(seedX + Math.cos(a) * r, seedY + Math.sin(a) * r);
      if (cand && (!best || cand.score < best.score)) best = cand;
    }
    if (best) return best;
  }

  for (let r = 4; r <= 75; r += 5) {
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI * 2) / 12;
      const x = seedX + Math.cos(a) * r, y = seedY + Math.sin(a) * r;
      if (Math.abs(x) <= half && Math.abs(y) <= half && isHubSpotClear(x, y, hit, wet)) {
        return { x, y, yaw: nearestRoadDir(roads, x, y).yaw };
      }
    }
  }
  return { x: seedX * 0.5, y: seedY * 0.5, yaw: 0 };
}

/**
 * Resolve clean roadside positions for "Trạm Y Tế · Cấp Cứu 115" and "Công An Phường" inside the city scene.
 */
export function resolveCityHubs(S) {
  const sx = S.C?.start?.x ?? S.px ?? 0;
  const sy = S.C?.start?.y ?? S.py ?? 0;
  const lmHosp = findLandmarkTarget(S, HOSP_RX);
  const hSpot = pickRoadsideSpot(S, lmHosp?.x ?? (sx + 78), lmHosp?.y ?? (sy + 68));
  const lmStat = findLandmarkTarget(S, POLICE_RX);
  const sSpot = pickRoadsideSpot(S, lmStat?.x ?? (sx - 78), lmStat?.y ?? (sy - 68), hSpot, 60);
  return {
    hospital: { ...hSpot, name: lmHosp?.name || "Trạm Y Tế · Cấp Cứu 115" },
    station: { ...sSpot, name: lmStat?.name || "Công An Phường" },
  };
}

function makeSignTexture(title, subtitle, bgHex, fgHex, accentHex) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);

  // emblem left
  ctx.fillStyle = accentHex;
  ctx.fillRect(28, 28, 72, 72);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(58, 38, 12, 52);
  ctx.fillRect(38, 58, 52, 12);

  ctx.fillStyle = fgHex;
  ctx.textBaseline = "middle";
  ctx.font = '800 32px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText(title, 118, 48);
  ctx.font = '600 22px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText(subtitle, 118, 88);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeStationSignTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#a82020";
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = "#f2cf5b";
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);

  // gold 5-point star
  ctx.fillStyle = "#ffd54f";
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 28 : 11;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 62 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#fff5b8";
  ctx.textBaseline = "middle";
  ctx.font = '800 34px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText("CÔNG AN PHƯỜNG", 112, 48);
  ctx.font = '600 21px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillStyle = "#ffffff";
  ctx.fillText("TRỰC BAN · AN NINH TRẬT TỰ", 112, 88);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeAmbulanceBadgeTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 96;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f7f9fb";
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = "#d92b2b";
  ctx.fillRect(0, 34, 256, 22);
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 18px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText("CẤP CỨU 115", 66, 51);
  ctx.fillStyle = "#d92b2b";
  ctx.fillRect(22, 16, 10, 28);
  ctx.fillRect(13, 25, 28, 10);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/**
 * Instantiate the visible 3D Trạm Y Tế 115 clinic (+ parked 115 ambulance) and Công An Phường post.
 */
export function createCityHubs3d(scene, world, hubs) {
  const root = new Group();
  root.name = "city_hubs_3d";
  const disposables = [];
  const geo = (g) => { disposables.push(g); return g; };
  const mat = (m) => { disposables.push(m); return m; };
  const tex = (t) => { disposables.push(t); return t; };

  const matCream = mat(new MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.72 }));
  const matTeal = mat(new MeshStandardMaterial({ color: 0x168074, roughness: 0.52 }));
  const matRed = mat(new MeshStandardMaterial({ color: 0xd62828, emissive: 0x4a0909, roughness: 0.35 }));
  const matGlass = mat(new MeshStandardMaterial({ color: 0x6ca3b8, roughness: 0.14, metalness: 0.25, transparent: true, opacity: 0.78 }));
  const matPlinth = mat(new MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.85 }));
  const matDark = mat(new MeshStandardMaterial({ color: 0x22262b, roughness: 0.75 }));
  const matWhite = mat(new MeshStandardMaterial({ color: 0xfafbfc, roughness: 0.4 }));
  const matOchre = mat(new MeshStandardMaterial({ color: 0xe6cf8b, roughness: 0.72 }));
  const matWood = mat(new MeshStandardMaterial({ color: 0x7b5230, roughness: 0.78 }));
  const matBeaconR = mat(new MeshBasicMaterial({ color: 0xff2b2b }));
  const matBeaconB = mat(new MeshBasicMaterial({ color: 0x268cff }));

  // 1. Trạm Y Tế · Cấp Cứu 115 pavilion + parked 115 ambulance
  const hGrp = new Group();
  const hgY = world.surface ? world.surface(hubs.hospital.x, hubs.hospital.y) : 0;
  hGrp.position.set(hubs.hospital.x, hgY, -hubs.hospital.y);
  hGrp.rotation.y = hubs.hospital.yaw || 0;

  // Steps & porch pavilion shifted behind z=0 so player revives cleanly on sidewalk front clear of step/columns
  const base = new Mesh(geo(new BoxGeometry(5.6, 0.06, 3.4)), matPlinth);
  base.position.set(0, 0.03, -2.0); base.receiveShadow = true;
  const backWall = new Mesh(geo(new BoxGeometry(5.2, 2.8, 2.2)), matCream);
  backWall.position.set(0, 1.46, -2.6); backWall.castShadow = true; backWall.receiveShadow = true;
  const doorGlass = new Mesh(geo(new BoxGeometry(1.7, 2.15, 0.12)), matGlass);
  doorGlass.position.set(0, 1.14, -1.49);
  const doorFrame = new Mesh(geo(new BoxGeometry(1.86, 2.28, 0.14)), matTeal);
  doorFrame.position.set(0, 1.18, -1.53);

  const canopy = new Mesh(geo(new BoxGeometry(5.6, 0.22, 2.3)), matWhite);
  canopy.position.set(0, 2.72, -1.1); canopy.castShadow = true;
  const trimBand = new Mesh(geo(new BoxGeometry(5.68, 0.14, 2.38)), matTeal);
  trimBand.position.set(0, 2.88, -1.1);

  const colGeo = geo(new BoxGeometry(0.24, 2.62, 0.24));
  const colL = new Mesh(colGeo, matCream); colL.position.set(-2.45, 1.37, -0.05); colL.castShadow = true;
  const colR = new Mesh(colGeo, matCream); colR.position.set(2.45, 1.37, -0.05); colR.castShadow = true;

  const signTex = tex(makeSignTexture("TRẠM Y TẾ 115", "CẤP CỨU · CHĂM SÓC SỨC KHỎE", "#ffffff", "#0f5e56", "#d62828"));
  const signMat = mat(new MeshBasicMaterial({ map: signTex }));
  const signBoard = new Mesh(geo(new PlaneGeometry(3.6, 0.88)), signMat);
  signBoard.position.set(0, 3.12, 0.08);

  // Red Cross totem at left curb
  const totBase = new Mesh(geo(new BoxGeometry(0.45, 1.9, 0.45)), matWhite);
  totBase.position.set(-3.1, 0.95, 0.4); totBase.castShadow = true;
  const crossV = new Mesh(geo(new BoxGeometry(0.14, 0.48, 0.5)), matRed);
  crossV.position.set(-3.1, 1.55, 0.4);
  const crossH = new Mesh(geo(new BoxGeometry(0.48, 0.14, 0.5)), matRed);
  crossH.position.set(-3.1, 1.55, 0.4);

  // Parked Xe Cấp Cứu 115 Ambulance beside pavilion
  const amb = new Group();
  amb.position.set(3.85, 0, -0.35);
  amb.rotation.y = Math.PI * 0.12;
  const ambBody = new Mesh(geo(new BoxGeometry(1.88, 1.58, 4.15)), matWhite);
  ambBody.position.set(0, 1.14, -0.1); ambBody.castShadow = true;
  const ambCab = new Mesh(geo(new BoxGeometry(1.84, 1.24, 1.25)), matWhite);
  ambCab.position.set(0, 0.96, 2.25); ambCab.castShadow = true;
  const ambWind = new Mesh(geo(new BoxGeometry(1.70, 0.62, 0.08)), matGlass);
  ambWind.position.set(0, 1.28, 2.86);
  const ambStripe = new Mesh(geo(new BoxGeometry(1.92, 0.18, 5.2)), matRed);
  ambStripe.position.set(0, 0.88, 0.45);
  const badgeTex = tex(makeAmbulanceBadgeTexture());
  const badgeMat = mat(new MeshBasicMaterial({ map: badgeTex }));
  const sideDecalL = new Mesh(geo(new PlaneGeometry(1.75, 0.65)), badgeMat);
  sideDecalL.position.set(0.955, 1.22, 0.05); sideDecalL.rotation.y = Math.PI / 2;
  const sideDecalR = new Mesh(geo(new PlaneGeometry(1.75, 0.65)), badgeMat);
  sideDecalR.position.set(-0.955, 1.22, 0.05); sideDecalR.rotation.y = -Math.PI / 2;
  const ambLightL = new Mesh(geo(new BoxGeometry(0.32, 0.14, 0.18)), matBeaconR);
  ambLightL.position.set(-0.26, 2.0, 1.75);
  const ambLightR = new Mesh(geo(new BoxGeometry(0.32, 0.14, 0.18)), matBeaconB);
  ambLightR.position.set(0.26, 2.0, 1.75);
  const wGeo = geo(new CylinderGeometry(0.36, 0.36, 0.24, 12));
  wGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-0.88, 2.0], [0.88, 2.0], [-0.88, -1.2], [0.88, -1.2]]) {
    const wh = new Mesh(wGeo, matDark);
    wh.position.set(wx, 0.36, wz);
    amb.add(wh);
  }
  amb.add(ambBody, ambCab, ambWind, ambStripe, sideDecalL, sideDecalR, ambLightL, ambLightR);
  hGrp.add(base, backWall, doorFrame, doorGlass, canopy, trimBand, colL, colR, signBoard, totBase, crossV, crossH, amb);

  // 2. Công An Phường patrol post + tea table
  const sGrp = new Group();
  const sgY = world.surface ? world.surface(hubs.station.x, hubs.station.y) : 0;
  sGrp.position.set(hubs.station.x, sgY, -hubs.station.y);
  sGrp.rotation.y = hubs.station.yaw || 0;

  const sBase = new Mesh(geo(new BoxGeometry(4.8, 0.14, 3.2)), matPlinth);
  sBase.position.set(0, 0.07, -1.5); sBase.receiveShadow = true;
  const sWall = new Mesh(geo(new BoxGeometry(4.4, 3.0, 2.0)), matOchre);
  sWall.position.set(0, 1.64, -2.2); sWall.castShadow = true; sWall.receiveShadow = true;
  const sDoor = new Mesh(geo(new BoxGeometry(1.5, 2.2, 0.12)), matGlass);
  sDoor.position.set(0, 1.24, -1.18);
  const sCanopy = new Mesh(geo(new BoxGeometry(4.8, 0.22, 1.9)), matRed);
  sCanopy.position.set(0, 2.98, -0.7); sCanopy.castShadow = true;
  const sTex = tex(makeStationSignTexture());
  const sSign = new Mesh(geo(new PlaneGeometry(3.4, 0.85)), mat(new MeshBasicMaterial({ map: sTex })));
  sSign.position.set(0, 3.45, 0.26);
  const table = new Mesh(geo(new BoxGeometry(0.95, 0.56, 0.65)), matWood);
  table.position.set(1.35, 0.35, -0.25); table.castShadow = true;
  const teapot = new Mesh(geo(new CylinderGeometry(0.08, 0.10, 0.14, 10)), matWhite);
  teapot.position.set(1.35, 0.70, -0.25);
  sGrp.add(sBase, sWall, sDoor, sCanopy, sSign, table, teapot);

  root.add(hGrp, sGrp);
  scene.add(root);

  return {
    root,
    hubs,
    update(now = performance.now()) {
      const pulse = Math.floor(now / 260) % 2 === 0;
      ambLightL.visible = pulse;
      ambLightR.visible = !pulse;
    },
    dispose() {
      root.removeFromParent();
      for (const d of disposables) d.dispose?.();
    },
  };
}
