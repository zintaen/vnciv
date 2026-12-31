// Pure JS WorldPop 2025 population density helpers for traffic, walkers, and park crowds. No DOM / WebGL.
import { ringMetrics } from "./heights.js";
import { STOREY_M as FLOOR_M } from "../../core/space.js";

/**
 * Scene-wide effective crowd density (people/km^2):
 * sqrt(max(busiest, around / 2) * around)
 */
export function effectiveDensity(busiest, around) {
  const b = Math.max(0, Number(busiest) || 0);
  const a = Math.max(0, Number(around) || 0);
  if (a <= 0) return 0;
  return Math.sqrt(Math.max(b, a / 2) * a);
}

/**
 * Fallback density estimate (people/km^2) from building floor area ratio when pop.json is unavailable.
 */
export function buildingShareDensity(buildings, half = 1500) {
  if (!Array.isArray(buildings) || !buildings.length || !(half > 0)) return 0;
  const sqArea = (2 * half) * (2 * half);
  let floorArea = 0;
  for (const row of buildings) {
    const { area } = ringMetrics(row, 2);
    if (area <= 0) continue;
    const hm = row[0] > 0 ? row[0] / 10 : 7;
    const floors = Math.max(1, hm / FLOOR_M);
    floorArea += area * Math.min(floors, 30);
  }
  if (floorArea <= 0) return 0;
  return Math.round(Math.min(25000, (floorArea / sqArea) * 18000));
}

/**
 * Bilinear local population density (people/km^2) at scene coords (x, y) from an n x n pop.json record.
 */
export function localDensityAt(popRec, half, x, y) {
  if (!popRec) return 0;
  const g = popRec.g;
  if (!Array.isArray(g) || !g.length || !(half > 0)) {
    return effectiveDensity(popRec.busiest, popRec.around);
  }
  const n = popRec.n || Math.round(Math.sqrt(g.length)) || 8;
  if (n < 2) return Number(g[0]) || 0;
  const gx = Math.max(0, Math.min(n - 1.0001, ((x + half) / (2 * half)) * n - 0.5));
  const gy = Math.max(0, Math.min(n - 1.0001, ((y + half) / (2 * half)) * n - 0.5));
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
  const a = g[j * n + i] || 0;
  const b = g[j * n + i + 1] || 0;
  const c = g[(j + 1) * n + i] || 0;
  const d = g[(j + 1) * n + i + 1] || 0;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/**
 * Target walker & vehicle counts calibrated to density (people/km^2) and physical street capacity:
 * - walkers  = 220 * min(1, d / 14000)^1.6, clamped [12..220], capped <= floor(sidewalkM / 6)
 * - vehicles = 420 * min(1, d / 14000)^1.25, clamped [16..420], capped <= floor(laneM / 25)
 */
export function crowdTargets(density, { sidewalkM = Infinity, laneM = Infinity } = {}) {
  const ratio = Math.min(1, Math.max(0, Number(density) || 0) / 14000);
  let walkers = Math.max(12, Math.min(220, Math.round(220 * Math.pow(ratio, 1.6))));
  let vehicles = Math.max(16, Math.min(420, Math.round(420 * Math.pow(ratio, 1.25))));
  if (Number.isFinite(sidewalkM)) {
    walkers = Math.min(walkers, Math.max(0, Math.floor(sidewalkM / 6)));
  }
  if (Number.isFinite(laneM)) {
    vehicles = Math.min(vehicles, Math.max(0, Math.floor(laneM / 25)));
  }
  return { walkers, vehicles };
}

/**
 * Suggested seeded park crowd headcount for one park ring [x0, y0, ...], capped at 48 per park.
 * Samples both the park interior and perimeter margins (Constrained WorldPop can be 0 on bare lawns).
 */
export function parkCrowdCount(popRec, half, parkRing) {
  if (!popRec || !Array.isArray(parkRing) || parkRing.length < 6) return 0;
  const m = ringMetrics(parkRing, 0);
  if (m.area < 40) return 0;
  const pad = 80;
  const dCenter = localDensityAt(popRec, half, m.cx, m.cy);
  const dRing = (
    localDensityAt(popRec, half, m.minX - pad, m.cy)
    + localDensityAt(popRec, half, m.maxX + pad, m.cy)
    + localDensityAt(popRec, half, m.cx, m.minY - pad)
    + localDensityAt(popRec, half, m.cx, m.maxY + pad)
  ) / 4;
  const d = Math.max(dCenter, dRing, popRec.around ? popRec.around * 0.65 : 0);
  if (d <= 0) return 0;
  const areaTerm = Math.sqrt(Math.min(1, m.area / 18000));
  const densTerm = Math.pow(Math.min(1, d / 14000), 1.1);
  return Math.max(0, Math.min(48, Math.round(48 * areaTerm * densTerm)));
}

/** Total polyline length (m) over an array of packed road rows [cls, x0, y0, ...]. */
export function roadLengthM(rows, maxCls = 5) {
  let len = 0;
  for (const row of rows || []) {
    if (!row || row[0] > maxCls) continue;
    for (let i = 1; i + 3 < row.length; i += 2) {
      len += Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]);
    }
  }
  return len;
}
