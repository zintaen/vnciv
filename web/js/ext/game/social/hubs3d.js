// Walkable open-front 3D Vietnamese interiors placed cleanly at roadside coordinates:
// 1. "TRẠM Y TẾ · CẤP CỨU 115" open clinic pavilion + reception/exam bed + parked 115 ambulance
// 2. "CÔNG AN PHƯỜNG" ward trực ban room + desk/flag + trà đá table
// 3. "PHỞ BÒ · TRÀ ĐÁ" tile-roofed street shophouse + steaming broth counter + tables/stools + menu board
import {
  BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace,
} from "../../../vendor/three/three.module.js";
import { track } from "../look/shade.js";

const HOSP_RX = /bệnh viện|trạm y tế|phòng khám|y tế|đa khoa|cấp cứu|hospital|clinic/i;
const POLICE_RX = /công an|đồn công an|police/i;
const PHO_RX = /phở|bún|quán ăn|trà đá|cơm tấm|hủ tiếu|noodle|pho/i;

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
  const occHit = S.world?.space?.occ?.hit;
  const wet = S.world?.space?.wet;
  const roads = S.C?.roads || [];
  const half = (S.C?.half_m || 220) - 22;
  const avoids = Array.isArray(avoid) ? avoid.filter(Boolean) : avoid ? [avoid] : [];

  const evalSpot = (x, y) => {
    if (Math.abs(x) > half || Math.abs(y) > half) return null;
    if (avoids.some((a) => Math.hypot(x - a.x, y - a.y) < minSep)) return null;
    if (!isHubSpotClear(x, y, hit, wet, occHit)) return null;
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
 * Resolve clean roadside positions for "Trạm Y Tế · Cấp Cứu 115", "Công An Phường",
 * "Quán Phở & Trà Đá", "Tiệm Sửa Xe · Rửa Xe", "Tiệm Trang Phục", and "Bến Xích Lô · Xe Ôm".
 */
export function resolveCityHubs(S) {
  const sx = S.C?.start?.x ?? S.px ?? 0;
  const sy = S.C?.start?.y ?? S.py ?? 0;
  const lmHosp = findLandmarkTarget(S, HOSP_RX);
  const hSpot = pickRoadsideSpot(S, lmHosp?.x ?? (sx + 78), lmHosp?.y ?? (sy + 68));
  const lmStat = findLandmarkTarget(S, POLICE_RX);
  const sSpot = pickRoadsideSpot(S, lmStat?.x ?? (sx - 78), lmStat?.y ?? (sy - 68), hSpot, 60);
  const lmPho = findLandmarkTarget(S, PHO_RX);
  const pSpot = pickRoadsideSpot(S, lmPho?.x ?? (sx + 28), lmPho?.y ?? (sy - 24), [hSpot, sSpot], 22);
  const rSpot = pickRoadsideSpot(S, sx - 36, sy + 32, [hSpot, sSpot, pSpot], 22);
  const tSpot = pickRoadsideSpot(S, sx + 42, sy + 24, [hSpot, sSpot, pSpot, rSpot], 22);
  const cSpot = pickRoadsideSpot(S, sx - 20, sy - 38, [hSpot, sSpot, pSpot, rSpot, tSpot], 18);
  const pyaw = pSpot.yaw || 0;
  const lx = 0.90, lz = -1.30;
  const stool = {
    x: pSpot.x + lx * Math.cos(pyaw) + lz * Math.sin(pyaw),
    y: pSpot.y + lx * Math.sin(pyaw) - lz * Math.cos(pyaw),
    yaw: pyaw + Math.PI * 0.25,
  };
  return {
    hospital: { ...hSpot, name: lmHosp?.name || "Trạm Y Tế · Cấp Cứu 115" },
    station: { ...sSpot, name: lmStat?.name || "Công An Phường" },
    phoShop: { ...pSpot, stool, name: lmPho?.name || "Quán Phở & Trà Đá" },
    repairShop: { ...rSpot, name: "Tiệm Sửa Xe · Rửa Xe" },
    tailorShop: { ...tSpot, name: "Tiệm Trang Phục" },
    cycloStand: { ...cSpot, name: "Bến Xích Lô · Xe Ôm" },
  };
}

function makeSignTexture(title, subtitle, bgHex, fgHex, accentHex, emblem = "cross") {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);

  if (emblem === "cross") {
    ctx.fillStyle = accentHex;
    ctx.fillRect(28, 28, 72, 72);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(58, 38, 12, 52);
    ctx.fillRect(38, 58, 52, 12);
  } else if (emblem === "wrench") {
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(42, 86);
    ctx.lineTo(84, 44);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(86, 42, 14, 0.7, Math.PI * 2 - 0.1);
    ctx.stroke();
  } else if (emblem === "hanger") {
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(64, 38, 10, Math.PI, Math.PI * 2.1);
    ctx.moveTo(64, 48);
    ctx.lineTo(32, 78);
    ctx.lineTo(96, 78);
    ctx.closePath();
    ctx.stroke();
  } else if (emblem === "sign") {
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(64, 64, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bgHex;
    ctx.beginPath();
    ctx.arc(54, 68, 10, 0, Math.PI * 2);
    ctx.arc(76, 68, 10, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // steaming bowl emblem
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(64, 72, 28, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 5;
    for (const sx of [52, 64, 76]) {
      ctx.beginPath();
      ctx.moveTo(sx, 38);
      ctx.quadraticCurveTo(sx - 5, 29, sx + 2, 20);
      ctx.stroke();
    }
  }

  ctx.fillStyle = fgHex;
  ctx.textBaseline = "middle";
  ctx.font = '800 32px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText(title, 118, 48);
  ctx.font = '600 21px "Be Vietnam Pro", system-ui, sans-serif';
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

function makePhoMenuTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 192;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff6dc";
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = "#9c2a1b";
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 244, 180);
  ctx.fillStyle = "#9c2a1b";
  ctx.fillRect(6, 6, 244, 38);
  ctx.fillStyle = "#ffd54f";
  ctx.textBaseline = "middle";
  ctx.font = '800 20px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText("THỰC ĐƠN QUÁN", 42, 26);
  ctx.fillStyle = "#3a2518";
  ctx.font = '600 17px "Be Vietnam Pro", system-ui, sans-serif';
  const lines = [
    "• Phở Bò Tái Nạm .... 45k",
    "• Bún Chả Hà Nội .... 40k",
    "• Bánh Mì Thịt Chả .. 25k",
    "• Trà Đá Miễn Phí! ..  0k",
  ];
  lines.forEach((ln, i) => ctx.fillText(ln, 18, 66 + i * 30));
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeAwningStripeTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 64;
  const ctx = c.getContext("2d");
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#c83b2b" : "#f7efe0";
    ctx.fillRect(i * 32, 0, 32, 64);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeCheckerTileTexture() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const ctx = c.getContext("2d");
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    ctx.fillStyle = (x + y) % 2 === 0 ? "#efe4d0" : "#cfa988";
    ctx.fillRect(x * 32, y * 32, 32, 32);
  }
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
 * Instantiate 3 genuinely walkable open-front 3D Vietnamese interiors:
 * Trạm Y Tế 115 (+ parked 115 ambulance), Công An Phường (trực ban desk/flag/trà đá), and Quán Phở & Trà Đá.
 */
export function createCityHubs3d(scene, world, hubs) {
  const root = new Group();
  root.name = "city_hubs_3d";
  const disposables = [];
  const geo = (g) => { disposables.push(g); return g; };
  const mat = (m) => { disposables.push(m); track(m); return m; };
  const tex = (t) => { disposables.push(t); return t; };

  const matCream = mat(new MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.72 }));
  const matMintFloor = mat(new MeshStandardMaterial({ color: 0xe6f2ef, roughness: 0.55 }));
  const matTeal = mat(new MeshStandardMaterial({ color: 0x168074, roughness: 0.52 }));
  const matRed = mat(new MeshStandardMaterial({ color: 0xd62828, emissive: 0x4a0909, roughness: 0.35 }));
  const matGlass = mat(new MeshStandardMaterial({ color: 0x6ca3b8, roughness: 0.14, metalness: 0.25, transparent: true, opacity: 0.62 }));
  const matPlinth = mat(new MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.85 }));
  const matDark = mat(new MeshStandardMaterial({ color: 0x22262b, roughness: 0.75 }));
  const matWhite = mat(new MeshStandardMaterial({ color: 0xfafbfc, roughness: 0.4 }));
  const matOchre = mat(new MeshStandardMaterial({ color: 0xe8d08e, roughness: 0.72 }));
  const matTerra = mat(new MeshStandardMaterial({ color: 0xb64c2d, roughness: 0.68 }));
  const matSteel = mat(new MeshStandardMaterial({ color: 0xc5ccd2, roughness: 0.28, metalness: 0.75 }));
  const matWood = mat(new MeshStandardMaterial({ color: 0x7b5230, roughness: 0.74 }));
  const matGold = mat(new MeshStandardMaterial({ color: 0xf2c849, roughness: 0.35, metalness: 0.4 }));
  const matStoolB = mat(new MeshStandardMaterial({ color: 0x2568a8, roughness: 0.45 }));
  const matStoolR = mat(new MeshStandardMaterial({ color: 0xc6322b, roughness: 0.45 }));
  const matBeaconR = new MeshBasicMaterial({ color: 0xff2b2b }); disposables.push(matBeaconR);
  const matBeaconB = new MeshBasicMaterial({ color: 0x268cff }); disposables.push(matBeaconB);
  const matWarmLamp = new MeshBasicMaterial({ color: 0xffe4a0 }); disposables.push(matWarmLamp);
  const matCoolLamp = new MeshBasicMaterial({ color: 0xf0fcf8 }); disposables.push(matCoolLamp);

  // -----------------------------------------------------------------------------------------------
  // 1. Walkable Open-Front TRẠM Y TẾ · CẤP CỨU 115 + parked 115 Ambulance
  // -----------------------------------------------------------------------------------------------
  const hGrp = new Group();
  const hgY = world.surface ? world.surface(hubs.hospital.x, hubs.hospital.y) : 0;
  hGrp.position.set(hubs.hospital.x, hgY, -hubs.hospital.y);
  hGrp.rotation.y = hubs.hospital.yaw || 0;

  const hFloor = new Mesh(geo(new BoxGeometry(5.6, 0.04, 4.0)), matMintFloor);
  hFloor.position.set(0, 0.02, -1.4); hFloor.receiveShadow = true;
  const hBack = new Mesh(geo(new BoxGeometry(5.6, 2.85, 0.22)), matCream);
  hBack.position.set(0, 1.44, -3.3); hBack.castShadow = true; hBack.receiveShadow = true;
  const hSideGeo = geo(new BoxGeometry(0.22, 2.85, 3.6));
  const hWallL = new Mesh(hSideGeo, matCream); hWallL.position.set(-2.69, 1.44, -1.5); hWallL.castShadow = true; hWallL.receiveShadow = true;
  const hWallR = new Mesh(hSideGeo, matCream); hWallR.position.set(2.69, 1.44, -1.5); hWallR.castShadow = true; hWallR.receiveShadow = true;
  const hRoof = new Mesh(geo(new BoxGeometry(5.8, 0.22, 4.3)), matWhite);
  hRoof.position.set(0, 2.94, -1.35); hRoof.castShadow = true;
  const hTrim = new Mesh(geo(new BoxGeometry(5.88, 0.14, 4.38)), matTeal);
  hTrim.position.set(0, 3.10, -1.35);
  const hLampBar = new Mesh(geo(new BoxGeometry(2.8, 0.06, 0.18)), matCoolLamp);
  hLampBar.position.set(0, 2.80, -1.5);

  const signTex = tex(makeSignTexture("TRẠM Y TẾ 115", "CẤP CỨU · CHĂM SÓC SỨC KHỎE", "#ffffff", "#0f5e56", "#d62828", "cross"));
  const signMat = new MeshBasicMaterial({ map: signTex }); disposables.push(signMat);
  const signBoard = new Mesh(geo(new PlaneGeometry(3.8, 0.90)), signMat);
  signBoard.position.set(0, 3.24, 0.86);

  // Clinic interior: back-left reception counter, back-right exam bed + curtain, medicine cabinet, left bench
  const desk = new Mesh(geo(new BoxGeometry(1.55, 0.92, 0.56)), matWhite);
  desk.position.set(-1.55, 0.50, -2.55); desk.castShadow = true;
  const deskTop = new Mesh(geo(new BoxGeometry(1.62, 0.06, 0.62)), matTeal);
  deskTop.position.set(-1.55, 0.98, -2.55);
  const bedFrame = new Mesh(geo(new BoxGeometry(1.85, 0.42, 0.88)), matSteel);
  bedFrame.position.set(1.45, 0.25, -2.40); bedFrame.castShadow = true;
  const mattress = new Mesh(geo(new BoxGeometry(1.78, 0.16, 0.82)), matWhite);
  mattress.position.set(1.45, 0.52, -2.40);
  const pillow = new Mesh(geo(new BoxGeometry(0.36, 0.10, 0.56)), matTeal);
  pillow.position.set(2.10, 0.63, -2.40);
  const curtain = new Mesh(geo(new BoxGeometry(0.06, 2.0, 1.35)), matTeal);
  curtain.position.set(0.45, 1.68, -2.45);
  const medCab = new Mesh(geo(new BoxGeometry(0.82, 0.92, 0.24)), matWhite);
  medCab.position.set(-0.2, 1.65, -3.08);
  const medCrossV = new Mesh(geo(new BoxGeometry(0.10, 0.36, 0.04)), matRed);
  medCrossV.position.set(-0.2, 1.65, -2.95);
  const medCrossH = new Mesh(geo(new BoxGeometry(0.36, 0.10, 0.04)), matRed);
  medCrossH.position.set(-0.2, 1.65, -2.95);
  const bench = new Mesh(geo(new BoxGeometry(0.45, 0.44, 1.5)), matTeal);
  bench.position.set(-2.22, 0.26, -1.15);

  // Red Cross totem at left curb
  const totBase = new Mesh(geo(new BoxGeometry(0.45, 1.9, 0.45)), matWhite);
  totBase.position.set(-3.3, 0.95, 0.65); totBase.castShadow = true;
  const crossV = new Mesh(geo(new BoxGeometry(0.14, 0.48, 0.5)), matRed);
  crossV.position.set(-3.3, 1.55, 0.65);
  const crossH = new Mesh(geo(new BoxGeometry(0.48, 0.14, 0.5)), matRed);
  crossH.position.set(-3.3, 1.55, 0.65);

  // Parked Xe Cấp Cứu 115 Ambulance beside pavilion
  const amb = new Group();
  amb.position.set(4.15, 0, -0.35);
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
  const badgeMat = new MeshBasicMaterial({ map: badgeTex }); disposables.push(badgeMat);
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
  hGrp.add(hFloor, hBack, hWallL, hWallR, hRoof, hTrim, hLampBar, signBoard, desk, deskTop, bedFrame, mattress, pillow, curtain, medCab, medCrossV, medCrossH, bench, totBase, crossV, crossH, amb);

  // -----------------------------------------------------------------------------------------------
  // 2. Walkable Open-Front CÔNG AN PHƯỜNG trực ban room + flag + trà đá guest table
  // -----------------------------------------------------------------------------------------------
  const sGrp = new Group();
  const sgY = world.surface ? world.surface(hubs.station.x, hubs.station.y) : 0;
  sGrp.position.set(hubs.station.x, sgY, -hubs.station.y);
  sGrp.rotation.y = hubs.station.yaw || 0;

  const sFloor = new Mesh(geo(new BoxGeometry(5.0, 0.04, 3.8)), matPlinth);
  sFloor.position.set(0, 0.02, -1.3); sFloor.receiveShadow = true;
  const sBack = new Mesh(geo(new BoxGeometry(5.0, 2.95, 0.22)), matOchre);
  sBack.position.set(0, 1.50, -3.1); sBack.castShadow = true; sBack.receiveShadow = true;
  const sSideGeo = geo(new BoxGeometry(0.22, 2.95, 3.4));
  const sWallL = new Mesh(sSideGeo, matOchre); sWallL.position.set(-2.39, 1.50, -1.4); sWallL.castShadow = true; sWallL.receiveShadow = true;
  const sWallR = new Mesh(sSideGeo, matOchre); sWallR.position.set(2.39, 1.50, -1.4); sWallR.castShadow = true; sWallR.receiveShadow = true;
  const sRoof = new Mesh(geo(new BoxGeometry(5.2, 0.22, 4.1)), matRed);
  sRoof.position.set(0, 3.04, -1.25); sRoof.castShadow = true;
  const sGoldTrim = new Mesh(geo(new BoxGeometry(5.26, 0.10, 4.16)), matGold);
  sGoldTrim.position.set(0, 3.18, -1.25);
  const sLamp = new Mesh(geo(new BoxGeometry(2.2, 0.06, 0.16)), matWarmLamp);
  sLamp.position.set(0, 2.88, -1.4);
  const sTex = tex(makeStationSignTexture());
  const sSignMat = new MeshBasicMaterial({ map: sTex }); disposables.push(sSignMat);
  const sSign = new Mesh(geo(new PlaneGeometry(3.6, 0.88)), sSignMat);
  sSign.position.set(0, 3.35, 0.85);

  // Trực ban desk, outdoor waving flag on corner flagpole, and right-side trà đá guest table + stools
  const sDesk = new Mesh(geo(new BoxGeometry(1.75, 0.78, 0.68)), matWood);
  sDesk.position.set(-0.65, 0.43, -2.35); sDesk.castShadow = true;
  const sDeskLamp = new Mesh(geo(new CylinderGeometry(0.08, 0.11, 0.24, 10)), matTeal);
  sDeskLamp.position.set(-1.25, 0.94, -2.30);
  const flagPole = new Mesh(geo(new CylinderGeometry(0.022, 0.026, 2.35, 8)), matSteel);
  flagPole.position.set(-2.35, 2.05, 0.35);
  const flagPivot = new Group();
  flagPivot.position.set(-2.35, 2.95, 0.35);
  const flagBg = new Mesh(geo(new BoxGeometry(0.95, 0.62, 0.03)), matRed);
  flagBg.position.set(0.49, 0, 0);
  const flagStar = new Mesh(geo(new CylinderGeometry(0.13, 0.13, 0.04, 5)), matGold);
  flagStar.rotation.x = Math.PI / 2;
  flagStar.position.set(0.49, 0, 0);
  flagPivot.add(flagBg, flagStar);
  const teaTable = new Mesh(geo(new BoxGeometry(0.92, 0.54, 0.64)), matWood);
  teaTable.position.set(1.55, 0.31, -1.65); teaTable.castShadow = true;
  const teapot = new Mesh(geo(new CylinderGeometry(0.08, 0.10, 0.14, 10)), matWhite);
  teapot.position.set(1.55, 0.65, -1.65);
  const sStool1 = new Mesh(geo(new CylinderGeometry(0.17, 0.19, 0.34, 10)), matWood);
  sStool1.position.set(1.12, 0.21, -1.05);
  const sStool2 = new Mesh(geo(new CylinderGeometry(0.17, 0.19, 0.34, 10)), matWood);
  sStool2.position.set(1.92, 0.21, -1.05);
  sGrp.add(sFloor, sBack, sWallL, sWallR, sRoof, sGoldTrim, sLamp, sSign, sDesk, sDeskLamp, flagPole, flagPivot, teaTable, teapot, sStool1, sStool2);

  // -----------------------------------------------------------------------------------------------
  // 3. Walkable Open-Front QUÁN PHỞ & TRÀ ĐÁ shophouse with pitched terracotta roof & steaming broth pot
  // -----------------------------------------------------------------------------------------------
  const pGrp = new Group();
  const pgY = world.surface ? world.surface(hubs.phoShop.x, hubs.phoShop.y) : 0;
  pGrp.position.set(hubs.phoShop.x, pgY, -hubs.phoShop.y);
  pGrp.rotation.y = hubs.phoShop.yaw || 0;

  const tileTex = tex(makeCheckerTileTexture());
  const pFloorMat = mat(new MeshStandardMaterial({ map: tileTex, roughness: 0.62 }));
  const pFloor = new Mesh(geo(new BoxGeometry(5.2, 0.04, 4.0)), pFloorMat);
  pFloor.position.set(0, 0.02, -1.4); pFloor.receiveShadow = true;

  const pBack = new Mesh(geo(new BoxGeometry(5.2, 2.85, 0.22)), matOchre);
  pBack.position.set(0, 1.44, -3.3); pBack.castShadow = true; pBack.receiveShadow = true;
  const pSideGeo = geo(new BoxGeometry(0.22, 2.85, 3.6));
  const pWallL = new Mesh(pSideGeo, matOchre); pWallL.position.set(-2.49, 1.44, -1.5); pWallL.castShadow = true; pWallL.receiveShadow = true;
  const pWallR = new Mesh(pSideGeo, matOchre); pWallR.position.set(2.49, 1.44, -1.5); pWallR.castShadow = true; pWallR.receiveShadow = true;

  // Pitched terracotta-tile overhang roof + striped Vietnamese cloth front awning
  const pRoofHip = new Mesh(geo(new ConeGeometry(3.8, 1.15, 4)), matTerra);
  pRoofHip.rotation.y = Math.PI / 4;
  pRoofHip.scale.set(1.02, 1, 0.72);
  pRoofHip.position.set(0, 3.48, -1.55); pRoofHip.castShadow = true;
  const pCeiling = new Mesh(geo(new BoxGeometry(5.4, 0.14, 4.2)), matWood);
  pCeiling.position.set(0, 2.88, -1.4);
  const awnTex = tex(makeAwningStripeTexture());
  const awnMat = mat(new MeshStandardMaterial({ map: awnTex, roughness: 0.72 }));
  const pAwning = new Mesh(geo(new BoxGeometry(5.3, 0.08, 1.25)), awnMat);
  pAwning.position.set(0, 2.48, 0.85);
  pAwning.rotation.x = 0.22;
  pAwning.castShadow = true;

  const pSignTex = tex(makeSignTexture("PHỞ BÒ · TRÀ ĐÁ", "NÓNG HỔI · HỒI SỨC NGAY", "#a82020", "#ffe985", "#ffd54f", "bowl"));
  const pSignMat = new MeshBasicMaterial({ map: pSignTex }); disposables.push(pSignMat);
  const pSign = new Mesh(geo(new PlaneGeometry(3.7, 0.86)), pSignMat);
  pSign.position.set(0, 3.18, 0.96);
  const pSignBack = new Mesh(geo(new BoxGeometry(3.78, 0.92, 0.08)), matDark);
  pSignBack.position.set(0, 3.18, 0.91);

  const menuTex = tex(makePhoMenuTexture());
  const menuMat = new MeshBasicMaterial({ map: menuTex }); disposables.push(menuMat);
  const menuBoard = new Mesh(geo(new PlaneGeometry(1.15, 0.86)), menuMat);
  menuBoard.position.set(1.25, 1.78, -3.17);

  // Back-left stainless broth counter + steaming pot + hanging amber lamps
  const counter = new Mesh(geo(new BoxGeometry(2.15, 0.88, 0.74)), matSteel);
  counter.position.set(-1.25, 0.48, -2.55); counter.castShadow = true;
  const glassCase = new Mesh(geo(new BoxGeometry(0.95, 0.48, 0.56)), matGlass);
  glassCase.position.set(-1.75, 1.16, -2.55);
  const brothPot = new Mesh(geo(new CylinderGeometry(0.24, 0.23, 0.38, 14)), matSteel);
  brothPot.position.set(-0.65, 1.11, -2.55); brothPot.castShadow = true;

  for (const lx of [-0.95, 1.05]) {
    const cord = new Mesh(geo(new CylinderGeometry(0.015, 0.015, 0.55, 6)), matDark);
    cord.position.set(lx, 2.55, -1.65);
    const shade = new Mesh(geo(new ConeGeometry(0.18, 0.14, 12)), matRed);
    shade.position.set(lx, 2.26, -1.65);
    const bulb = new Mesh(geo(new SphereGeometry(0.06, 8, 6)), matWarmLamp);
    bulb.position.set(lx, 2.18, -1.65);
    pGrp.add(cord, shade, bulb);
  }

  // Two street tables with plastic stools + iced tea jug
  const stoolGeo = geo(new CylinderGeometry(0.16, 0.18, 0.32, 10));
  for (const [tx, tz, sc] of [[1.35, -1.65, matStoolB], [-1.35, -0.75, matStoolR]]) {
    const tbl = new Mesh(geo(new BoxGeometry(0.88, 0.54, 0.64)), matSteel);
    tbl.position.set(tx, 0.31, tz); tbl.castShadow = true;
    const jug = new Mesh(geo(new CylinderGeometry(0.07, 0.08, 0.22, 8)), sc);
    jug.position.set(tx + 0.14, 0.69, tz);
    const bowl = new Mesh(geo(new CylinderGeometry(0.11, 0.06, 0.09, 10)), matWhite);
    bowl.position.set(tx - 0.16, 0.63, tz - 0.05);
    const st1 = new Mesh(stoolGeo, matStoolR); st1.position.set(tx - 0.45, 0.20, tz + 0.35);
    const st2 = new Mesh(stoolGeo, matStoolB); st2.position.set(tx + 0.42, 0.20, tz - 0.35);
    pGrp.add(tbl, jug, bowl, st1, st2);
  }

  // Reusable rising steam puffs over broth pot
  const steamGeo = geo(new SphereGeometry(0.14, 7, 6));
  const steamPuffs = [];
  for (let i = 0; i < 4; i++) {
    const sm = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.38, depthWrite: false });
    disposables.push(sm);
    const puff = new Mesh(steamGeo, sm);
    puff.position.set(-0.65, 1.40 + i * 0.22, -2.55);
    pGrp.add(puff);
    steamPuffs.push({ mesh: puff, mat: sm, phase: i * 0.25 });
  }

  pGrp.add(pFloor, pBack, pWallL, pWallR, pRoofHip, pCeiling, pAwning, pSignBack, pSign, menuBoard, counter, glassCase, brothPot);

  root.add(hGrp, sGrp, pGrp);

  // -----------------------------------------------------------------------------------------------
  // 4. Walkable Open-Front TIỆM SỬA XE · RỬA XE (repair & repaint bay)
  // -----------------------------------------------------------------------------------------------
  if (hubs.repairShop) {
    const rGrp = new Group();
    const rgY = world.surface ? world.surface(hubs.repairShop.x, hubs.repairShop.y) : 0;
    rGrp.position.set(hubs.repairShop.x, rgY, -hubs.repairShop.y);
    rGrp.rotation.y = hubs.repairShop.yaw || 0;

    const matTinBlue = mat(new MeshStandardMaterial({ color: 0x1e4c7a, roughness: 0.45, metalness: 0.35 }));
    const matShopBlue = mat(new MeshStandardMaterial({ color: 0x2a669e, roughness: 0.65 }));
    const rFloor = new Mesh(geo(new BoxGeometry(5.4, 0.04, 4.0)), matPlinth);
    rFloor.position.set(0, 0.02, -1.4); rFloor.receiveShadow = true;
    const rBack = new Mesh(geo(new BoxGeometry(5.4, 2.9, 0.22)), matShopBlue);
    rBack.position.set(0, 1.47, -3.3); rBack.castShadow = true; rBack.receiveShadow = true;
    const rSideGeo = geo(new BoxGeometry(0.22, 2.9, 3.6));
    const rWallL = new Mesh(rSideGeo, matShopBlue); rWallL.position.set(-2.59, 1.47, -1.5); rWallL.castShadow = true;
    const rWallR = new Mesh(rSideGeo, matShopBlue); rWallR.position.set(2.59, 1.47, -1.5); rWallR.castShadow = true;
    const rRoof = new Mesh(geo(new BoxGeometry(5.7, 0.16, 4.3)), matTinBlue);
    rRoof.position.set(0, 2.98, -1.35); rRoof.castShadow = true;
    const rLamp = new Mesh(geo(new BoxGeometry(2.6, 0.06, 0.16)), matCoolLamp);
    rLamp.position.set(0, 2.84, -1.5);

    const rSignTex = tex(makeSignTexture("TIỆM SỬA XE · RỬA XE", "SỬA MÁY · ĐỔI MÀU SƠN", "#1e4c7a", "#ffe985", "#f2a93b", "wrench"));
    const rSignMat = new MeshBasicMaterial({ map: rSignTex }); disposables.push(rSignMat);
    const rSign = new Mesh(geo(new PlaneGeometry(3.8, 0.88)), rSignMat);
    rSign.position.set(0, 3.28, 0.86);

    const rBench = new Mesh(geo(new BoxGeometry(2.0, 0.88, 0.65)), matRed);
    rBench.position.set(-1.35, 0.48, -2.65); rBench.castShadow = true;
    const rBenchTop = new Mesh(geo(new BoxGeometry(2.06, 0.06, 0.70)), matSteel);
    rBenchTop.position.set(-1.35, 0.94, -2.65);
    const rComp = new Mesh(geo(new CylinderGeometry(0.22, 0.22, 0.78, 12)), matRed);
    rComp.rotation.z = Math.PI / 2;
    rComp.position.set(1.55, 0.36, -2.55); rComp.castShadow = true;
    const tyreGeo = geo(new CylinderGeometry(0.32, 0.32, 0.18, 14));
    for (let ti = 0; ti < 3; ti++) {
      const tyre = new Mesh(tyreGeo, matDark);
      tyre.position.set(1.95, 0.13 + ti * 0.19, -1.35);
      tyre.castShadow = true;
      rGrp.add(tyre);
    }
    const ramp = new Mesh(geo(new BoxGeometry(1.4, 0.06, 2.2)), matGold);
    ramp.position.set(0.2, 0.07, -1.2);
    rGrp.add(rFloor, rBack, rWallL, rWallR, rRoof, rLamp, rSign, rBench, rBenchTop, rComp, ramp);
    root.add(rGrp);
  }

  // -----------------------------------------------------------------------------------------------
  // 5. Walkable Open-Front TIỆM TRANG PHỤC (outfits & nón lá boutique)
  // -----------------------------------------------------------------------------------------------
  if (hubs.tailorShop) {
    const tGrp = new Group();
    const tgY = world.surface ? world.surface(hubs.tailorShop.x, hubs.tailorShop.y) : 0;
    tGrp.position.set(hubs.tailorShop.x, tgY, -hubs.tailorShop.y);
    tGrp.rotation.y = hubs.tailorShop.yaw || 0;

    const matRose = mat(new MeshStandardMaterial({ color: 0x7b2d43, roughness: 0.6 }));
    const tFloor = new Mesh(geo(new BoxGeometry(5.0, 0.04, 3.8)), matWood);
    tFloor.position.set(0, 0.02, -1.3); tFloor.receiveShadow = true;
    const tBack = new Mesh(geo(new BoxGeometry(5.0, 2.85, 0.22)), matCream);
    tBack.position.set(0, 1.44, -3.1); tBack.castShadow = true; tBack.receiveShadow = true;
    const tSideGeo = geo(new BoxGeometry(0.22, 2.85, 3.4));
    const tWallL = new Mesh(tSideGeo, matCream); tWallL.position.set(-2.39, 1.44, -1.4); tWallL.castShadow = true;
    const tWallR = new Mesh(tSideGeo, matCream); tWallR.position.set(2.39, 1.44, -1.4); tWallR.castShadow = true;
    const tRoof = new Mesh(geo(new BoxGeometry(5.2, 0.20, 4.1)), matRose);
    tRoof.position.set(0, 2.94, -1.25); tRoof.castShadow = true;
    const tLamp = new Mesh(geo(new BoxGeometry(2.4, 0.06, 0.16)), matWarmLamp);
    tLamp.position.set(0, 2.80, -1.4);

    const tSignTex = tex(makeSignTexture("TIỆM TRANG PHỤC", "ÁO DÀI · ÁO BÀ BA · NÓN LÁ", "#7b2d43", "#fff6dc", "#ecd08e", "hanger"));
    const tSignMat = new MeshBasicMaterial({ map: tSignTex }); disposables.push(tSignMat);
    const tSign = new Mesh(geo(new PlaneGeometry(3.6, 0.86)), tSignMat);
    tSign.position.set(0, 3.22, 0.85);

    // Clothing rack with colourful garments + mirror + nón lá shelf
    const rackBar = new Mesh(geo(new CylinderGeometry(0.025, 0.025, 2.1, 8)), matSteel);
    rackBar.rotation.z = Math.PI / 2;
    rackBar.position.set(-0.6, 1.48, -2.35);
    const rackLegGeo = geo(new BoxGeometry(0.06, 1.48, 0.45));
    const rl1 = new Mesh(rackLegGeo, matDark); rl1.position.set(-1.62, 0.76, -2.35);
    const rl2 = new Mesh(rackLegGeo, matDark); rl2.position.set(0.42, 0.76, -2.35);
    const robeGeo = geo(new BoxGeometry(0.22, 0.92, 0.34));
    for (const [gx, col] of [[-1.3, 0xc23b4e], [-0.95, 0x2e86c1], [-0.6, 0xe6b422], [-0.25, 0x1e8449], [0.1, 0xf4f6f8]]) {
      const gm = mat(new MeshStandardMaterial({ color: col, roughness: 0.68 }));
      const gMesh = new Mesh(robeGeo, gm);
      gMesh.position.set(gx, 1.0, -2.35);
      tGrp.add(gMesh);
    }
    const mirrorFrame = new Mesh(geo(new BoxGeometry(0.86, 1.78, 0.08)), matGold);
    mirrorFrame.position.set(1.55, 1.05, -2.75);
    const mirrorGlass = new Mesh(geo(new PlaneGeometry(0.74, 1.66)), matGlass);
    mirrorGlass.position.set(1.55, 1.05, -2.70);
    const tCounter = new Mesh(geo(new BoxGeometry(1.15, 0.84, 0.56)), matWood);
    tCounter.position.set(1.45, 0.44, -1.25); tCounter.castShadow = true;
    const hatCone = new Mesh(geo(new ConeGeometry(0.24, 0.16, 14)), matOchre);
    hatCone.position.set(1.45, 0.94, -1.25);
    tGrp.add(tFloor, tBack, tWallL, tWallR, tRoof, tLamp, tSign, rackBar, rl1, rl2, mirrorFrame, mirrorGlass, tCounter, hatCone);
    root.add(tGrp);
  }

  // -----------------------------------------------------------------------------------------------
  // 6. Roadside BẾN XÍCH LÔ · XE ÔM dispatch marker
  // -----------------------------------------------------------------------------------------------
  if (hubs.cycloStand) {
    const cGrp = new Group();
    const cgY = world.surface ? world.surface(hubs.cycloStand.x, hubs.cycloStand.y) : 0;
    cGrp.position.set(hubs.cycloStand.x, cgY, -hubs.cycloStand.y);
    cGrp.rotation.y = hubs.cycloStand.yaw || 0;

    const cMatGreen = mat(new MeshStandardMaterial({ color: 0x1f7a4c, roughness: 0.55 }));
    const cPole = new Mesh(geo(new CylinderGeometry(0.05, 0.06, 2.25, 10)), matSteel);
    cPole.position.set(-1.1, 1.12, 0); cPole.castShadow = true;
    const cSignTex = tex(makeSignTexture("BẾN XÍCH LÔ · XE ÔM", "ĐÓN KHÁCH · DU LỊCH", "#1f7a4c", "#ffffff", "#ffd54f", "sign"));
    const cSignMat = new MeshBasicMaterial({ map: cSignTex }); disposables.push(cSignMat);
    const cBoard = new Mesh(geo(new BoxGeometry(1.55, 0.46, 0.08)), cMatGreen);
    cBoard.position.set(-0.35, 2.05, 0);
    const cFace = new Mesh(geo(new PlaneGeometry(1.48, 0.40)), cSignMat);
    cFace.position.set(-0.35, 2.05, 0.045);
    const cBench = new Mesh(geo(new BoxGeometry(1.4, 0.44, 0.44)), matWood);
    cBench.position.set(0.45, 0.22, -0.35); cBench.castShadow = true;
    cGrp.add(cPole, cBoard, cFace, cBench);
    root.add(cGrp);
  }
  scene.add(root);

  return {
    root,
    hubs,
    update(now = performance.now()) {
      const pulse = Math.floor(now / 260) % 2 === 0;
      ambLightL.visible = pulse;
      ambLightR.visible = !pulse;
      const t = (now * 0.00055) % 1;
      flagPivot.rotation.y = Math.sin(now * 0.0034) * 0.22 + Math.sin(now * 0.0071) * 0.06;
      for (const sp of steamPuffs) {
        const u = (t + sp.phase) % 1;
        sp.mesh.position.set(-0.65 + Math.sin(u * Math.PI * 2) * 0.06, 1.38 + u * 0.85, -2.55);
        sp.mesh.scale.setScalar(0.65 + u * 1.15);
        sp.mat.opacity = 0.42 * (1 - u) * Math.min(1, u * 4);
      }
    },
    dispose() {
      root.removeFromParent();
      for (const d of disposables) d.dispose?.();
    },
  };
}
