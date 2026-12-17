// Marching-squares terrain mesh builder with 8-step shoreline bisection, carved riverbeds,
// vertical quay walls facing water, and island preservation. Pure JS (no three.js / WebGL), Node-testable.
// Algorithmic structure for marching-squares bank cutting, bisection crossings, and quay wall quads
// adapted from OpenGeoWorld (MIT License, https://github.com/perezjoan/opengeoworld).
import { polyGrid } from "../../../core/space.js";

const BISECT_STEPS = 8;
const hex3 = (h) => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];
const COL_QUAY_TOP = hex3("#b4ac9d");
const COL_QUAY_BOT = hex3("#6f6a60");

function parseWater(sample) {
  if (sample == null || sample === false) return null;
  if (typeof sample === "number") return Number.isFinite(sample) ? { level: sample, atSea: false } : null;
  if (typeof sample === "object") return { level: sample.level ?? null, atSea: !!sample.atSea };
  return { level: null, atSea: false };
}

/**
 * Build a carved terrain grid + vertical stone quay walls along water boundaries.
 * Axes: three.js `(x = east, y = height, z = -north)`.
 * Ground UVs: tiled by `size / 40` across `[0, size/40]^2` matching `systems/ground.js`.
 */
export function buildTerrainMesh({
  half = 1500,
  size = half * 2 + 1200,
  res = null,
  ground0 = () => 0,
  waterAt = null,
  sea = false,
  onRamp = null,
  hasRelief = false,
  land = null,
  needHeightAt = true,
} = {}) {
  const S = size;
  const halfExtent = S * 0.5;
  const hasWater = !sea && typeof waterAt === "function";
  const gridRes = res ?? (hasWater ? 64 : hasRelief ? 48 : 1);
  const w = gridRes + 1;
  const step = S / gridRes;

  const landGrid = !sea && land?.length ? polyGrid(land) : null;
  const effWaterAt = !hasWater
    ? null
    : (e, n) => {
        if (landGrid && landGrid.inside(e, n) >= 0) return null;
        return parseWater(waterAt(e, n));
      };

  const pos = [];
  const uv = [];
  const idx = [];
  const water = effWaterAt ? new Array(w * w) : null;

  const pushVert = (e, h, n) => {
    pos.push(e, h, -n);
    uv.push((e + halfExtent) / 40, (n + halfExtent) / 40);
    return pos.length / 3 - 1;
  };

  for (let j = 0; j <= gridRes; j++) {
    const n = halfExtent - step * j;
    for (let i = 0; i <= gridRes; i++) {
      const e = -halfExtent + step * i;
      const h0 = ground0(e, n);
      const wb = effWaterAt ? effWaterAt(e, n) : null;
      if (water) water[j * w + i] = wb;
      const h = wb ? Math.min(h0 - 0.5, (wb.level ?? h0) - 2.2) : h0;
      pushVert(e, h, n);
    }
  }

  const E = (v) => pos[v * 3];
  const H = (v) => pos[v * 3 + 1];
  const N = (v) => -pos[v * 3 + 2];

  const wallPos = [];
  const wallCol = [];
  const wallUv = [];
  const wallIdx = [];
  const crossings = new Map();
  const cellTris = needHeightAt ? new Map() : null;
  const mixed = needHeightAt ? new Set() : null;

  const crossing = (p, q) => {
    const k = p < q ? `${p}-${q}` : `${q}-${p}`;
    if (crossings.has(k)) return crossings.get(k);
    const pe = E(p), pn = N(p), qe = E(q), qn = N(q);
    let lo = 0, hi = 1;
    for (let it = 0; it < BISECT_STEPS; it++) {
      const m = (lo + hi) * 0.5;
      if (effWaterAt(pe + (qe - pe) * m, pn + (qn - pn) * m)) hi = m;
      else lo = m;
    }
    const t = (lo + hi) * 0.5;
    const e = pe + (qe - pe) * t, n = pn + (qn - pn) * t;
    const dl = Math.hypot(pe - qe, pn - qn) || 1;
    const dx = (pe - qe) / dl, dy = (pn - qn) / dl;
    const hTop = Math.max(ground0(e, n), ground0(e + dx * 1.5, n + dy * 1.5));
    const wb = water[q] || effWaterAt(qe, qn);
    const wl = wb?.level ?? ground0(e, n);
    const hLow = Math.min(hTop - 0.5, wl - 2.2);
    const c = {
      e, n, hTop, hLow,
      top: pushVert(e, hTop, n),
      low: pushVert(e, hLow, n),
      sea: !!wb?.atSea,
    };
    crossings.set(k, c);
    return c;
  };

  const fan = (vs) => {
    for (let k = 1; k < vs.length - 1; k++) idx.push(vs[0], vs[k + 1], vs[k]);
  };

  const wallQuad = (c1, c2, le, ln) => {
    if (c1.sea || c2.sea) return;
    if (onRamp && (onRamp(c1.e, c1.n) || onRamp(c2.e, c2.n))) return;
    const sx = c2.e - c1.e, sy = c2.n - c1.n, len = Math.hypot(sx, sy);
    if (len < 1e-6) return;
    const toLand = (le - c1.e) * sy - (ln - c1.n) * sx;
    const q = [
      [c1.e, c1.hTop, c1.n, COL_QUAY_TOP],
      [c2.e, c2.hTop, c2.n, COL_QUAY_TOP],
      [c2.e, c2.hLow, c2.n, COL_QUAY_BOT],
      [c1.e, c1.hLow, c1.n, COL_QUAY_BOT],
    ];
    const uvs = [
      [0, c1.hTop / 3],
      [len / 3, c2.hTop / 3],
      [len / 3, c2.hLow / 3],
      [0, c1.hLow / 3],
    ];
    const order = toLand > 0 ? [0, 1, 2, 0, 2, 3] : [0, 3, 2, 0, 2, 1];
    const base = wallPos.length / 3;
    for (let k = 0; k < 4; k++) {
      const [e, h, n, c] = q[k];
      wallPos.push(e, h, -n);
      wallCol.push(c[0], c[1], c[2]);
      wallUv.push(uvs[k][0], uvs[k][1]);
    }
    for (const k of order) wallIdx.push(base + k);
  };

  for (let j = 0; j < gridRes; j++) {
    for (let i = 0; i < gridRes; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1; // a=NW b=NE c=SW d=SE
      const ring = [a, b, d, c]; // clockwise seen from above
      const wet = water ? ring.map((v) => !!water[v]) : null;
      if (!wet || wet.every((x) => x === wet[0])) {
        idx.push(a, c, b, b, c, d);
        continue;
      }
      if (mixed) mixed.add(a);
      const t0 = idx.length;
      const border = [];
      for (let k = 0; k < 4; k++) {
        const p = ring[k], q = ring[(k + 1) % 4];
        border.push({ v: p, wet: wet[k] });
        if (wet[k] !== wet[(k + 1) % 4]) {
          border.push({ x: wet[k] ? crossing(q, p) : crossing(p, q) });
        }
      }
      const s0 = border.findIndex((s) => s.x);
      const seq = [...border.slice(s0), ...border.slice(0, s0)];
      const runs = [];
      for (let k = 0; k < seq.length; k++) {
        if (!seq[k].x) continue;
        const run = { from: seq[k].x, corners: [], to: null };
        for (let m = k + 1; m <= seq.length; m++) {
          const s = seq[m % seq.length];
          if (s.x) { run.to = s.x; break; }
          run.corners.push(s);
        }
        runs.push(run);
      }
      for (const r of runs) {
        const isWet = r.corners[0].wet;
        fan([isWet ? r.from.low : r.from.top, ...r.corners.map((s) => s.v), isWet ? r.to.low : r.to.top]);
        if (!isWet) {
          const landCorner = r.corners[0].v;
          wallQuad(r.from, r.to, E(landCorner), N(landCorner));
        }
      }
      if (runs.length === 4) fan(runs.map((r) => r.from.low));
      if (cellTris) cellTris.set(a, [t0, idx.length]);
    }
  }

  const heightAt = needHeightAt ? (e, n) => {
    const fi = Math.min(gridRes - 1e-6, Math.max(0, ((e + halfExtent) / S) * gridRes));
    const fj = Math.min(gridRes - 1e-6, Math.max(0, ((halfExtent - n) / S) * gridRes));
    const i = Math.floor(fi), j = Math.floor(fj), fx = fi - i, fy = fj - j;
    const cellIdx = j * w + i;
    const tris = cellTris.get(cellIdx);
    if (tris) {
      for (let k = tris[0]; k < tris[1]; k += 3) {
        const A = idx[k], B = idx[k + 1], C = idx[k + 2];
        const ax = E(A), ay = N(A), bx = E(B), by = N(B), cx = E(C), cy = N(C);
        const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (Math.abs(den) < 1e-9) continue;
        const l1 = ((by - cy) * (e - cx) + (cx - bx) * (n - cy)) / den;
        const l2 = ((cy - ay) * (e - cx) + (ax - cx) * (n - cy)) / den;
        const l3 = 1 - l1 - l2;
        if (l1 >= -1e-4 && l2 >= -1e-4 && l3 >= -1e-4) {
          return l1 * H(A) + l2 * H(B) + l3 * H(C);
        }
      }
    }
    if (mixed.has(cellIdx) && effWaterAt && !effWaterAt(e, n)) return ground0(e, n);
    const Z = (ii, jj) => H(jj * w + ii);
    const A = Z(i, j), B = Z(i + 1, j), C = Z(i, j + 1), D = Z(i + 1, j + 1);
    return fx + fy <= 1 ? A + fx * (B - A) + fy * (C - A) : D + (1 - fx) * (C - D) + (1 - fy) * (B - D);
  } : null;

  const nVerts = pos.length / 3;
  const nWallVerts = wallPos.length / 3;
  return {
    terrain: {
      position: new Float32Array(pos),
      uv: new Float32Array(uv),
      index: (nVerts > 65535 ? Uint32Array : Uint16Array).from(idx),
    },
    walls: {
      position: new Float32Array(wallPos),
      color: new Float32Array(wallCol),
      uv: new Float32Array(wallUv),
      index: (nWallVerts > 65535 ? Uint32Array : Uint16Array).from(wallIdx),
    },
    res: gridRes,
    heightAt,
  };
}
