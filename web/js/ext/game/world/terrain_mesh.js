// Marching-squares terrain mesh builder with 8-step shoreline bisection, carved riverbeds,
// vertical quay walls facing water, and island preservation. Pure JS (no three.js / WebGL), Node-testable.
// Algorithmic structure for marching-squares bank cutting, bisection crossings, and quay wall quads
// adapted from OpenGeoWorld (MIT License, https://github.com/perezjoan/opengeoworld).
import { reflectance as hex3 } from "../../../core/util.js";
import { polyGrid } from "../../../core/space.js";

const BISECT_STEPS = 8, FINE = 8;
const COL_QUAY_TOP = hex3("#b4ac9d");
const COL_QUAY_BOT = hex3("#6f6a60");
const COL_BANK_TOP = hex3("#7f8a5a"), COL_BANK_BOT = hex3("#8a7a62"); // a natural bank: grass above, earth and stones below

function parseWater(sample) {
  if (sample == null || sample === false) return null;
  if (typeof sample === "number") return Number.isFinite(sample) ? { level: sample, atSea: false } : null;
  if (typeof sample === "object") return { level: sample.level ?? null, atSea: !!sample.atSea };
  return { level: null, atSea: false };
}

/**
 * Water is level (2026-12-26). A mapped body (rows [x, y, …]) lies at the lowest point of its shore; one a river line
 * (rows [width, x, y, …]) runs through lies at the lowest of the shore near the place, so it falls along its length.
 * → {of(k, x, y): the surface's height of row k there; at(x, y): the same for the body over (x, y), null on land}
 */
export function waterLevels(rows, rivers, ground) {
  const CELL = 150, polys = polyGrid(rows); // (ponytail: a river steps down by 150 m squares; a fitted slope if it shows)
  // (the 5th percentile of the shore, not its single lowest point: one bad cell, or an outline drawn in from the true shore
  // at a ditch, would sink the whole body below all its other banks)
  const low5 = (a) => a.sort((x, y) => x - y)[Math.floor(0.05 * (a.length - 1))] ?? Infinity;
  const bodies = rows.map((r) => {
    const bins = new Map(), all = [];
    for (let i = 0; i + 1 < r.length; i += 2) {
      const dx = r[(i + 2) % r.length] - r[i], dy = r[(i + 3) % r.length] - r[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 10));
      for (let k = 0; k < n; k++) {
        const x = r[i] + (dx * k) / n, y = r[i + 1] + (dy * k) / n, z = ground(x, y), q = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
        all.push(z);
        if (!bins.has(q)) bins.set(q, []);
        bins.get(q).push(z);
      }
    }
    return { low: low5(all), near: new Map([...bins].map(([q, a]) => [q, low5(a)])), falls: false };
  });
  for (const l of rivers || []) for (let i = 1; i + 1 < l.length; i += 2) { // (width 0 too: OpenStreetMap seldom gives a river's)
    const k = polys.inside(l[i], l[i + 1]);
    if (k >= 0) bodies[k].falls = true;
  }
  // (two outlines that share a corner are one water, drawn in two pieces: one level where they meet, or the upper one ends in the air as a wall of water)
  const corner = new Map();
  rows.forEach((r, k) => {
    for (let i = 0; i + 1 < r.length; i += 2) {
      const q = `${Math.round(r[i] * 2)},${Math.round(r[i + 1] * 2)}`, m = corner.get(q), a = bodies[m], b = bodies[k];
      if (m === undefined) { corner.set(q, k); continue; }
      if (a.near === b.near) continue;
      for (const [c, z] of b.near) a.near.set(c, Math.min(z, a.near.get(c) ?? Infinity));
      const old = b.near; for (const o of bodies) if (o.near === old || o.near === a.near) { o.near = a.near; o.falls = true; }
    }
  });
  const of = (k, x, y) => {
    const b = bodies[k], a = Math.floor(x / CELL), c = Math.floor(y / CELL);
    let z = Infinity;
    for (let i = -1; b.falls && i <= 1; i++) for (let j = -1; j <= 1; j++) z = Math.min(z, b.near.get(`${a + i},${c + j}`) ?? Infinity);
    return z < Infinity ? z : b.low;
  };
  // (1.5 m past the outline counts too: the shore's lower spots come up to the water there, so it never stands over its bank)
  const around = [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]];
  const find = (x, y) => { for (const [i, j] of around) { const k = polys.inside(x + i, y + j); if (k >= 0) return k; } return -1; };
  // (8 m cells: where no shore comes near, the whole cell lies in one body or on land, so it is asked once; a river's outline
  // through the whole square cost each height of the ground five walks round it, 86 µs a surface() in Cao Bằng)
  const Q = 8, cell = (a, b) => (a + 32768) * 65536 + b + 32768, shore = new Set(), known = new Map();
  for (const r of rows) for (let i = 0; i + 1 < r.length; i += 2) {
    const dx = r[(i + 2) % r.length] - r[i], dy = r[(i + 3) % r.length] - r[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
    for (let k = 0; k <= n; k++) { const a = Math.floor((r[i] + (dx * k) / n) / Q), b = Math.floor((r[i + 1] + (dy * k) / n) / Q); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) shore.add(cell(a + u, b + v)); }
  }
  // (within a shore's cells the same again by 2 m: most of them are not on it, and the drawn ground beside streets is asked there a million times while a scene is made)
  const F = 2, near = new Set(), fine = new Map(), mark = () => { for (const r of rows) for (let i = 0; i + 1 < r.length; i += 2) {
    const dx = r[(i + 2) % r.length] - r[i], dy = r[(i + 3) % r.length] - r[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2));
    for (let k = 0; k <= n; k++) { const a = Math.floor((r[i] + (dx * k) / n) / F), b = Math.floor((r[i + 1] + (dy * k) / n) / F); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) near.add(cell(a + u, b + v)); }
  } };
  const at = (x, y) => {
    const q = cell(Math.floor(x / Q), Math.floor(y / Q));
    let k = known.get(q);
    if (k === undefined) {
      if (!shore.has(q)) known.set(q, (k = find(x, y)));
      else { if (!near.size) mark(); const p = cell(Math.floor(x / F), Math.floor(y / F)); k = fine.get(p); if (k === undefined) { k = find(x, y); if (!near.has(p)) fine.set(p, k); } }
    }
    return k >= 0 ? of(k, x, y) : null;
  };
  return { of, at, find, shore: (x, y) => shore.has(cell(Math.floor(x / Q), Math.floor(y / Q))) };
}

/** The water of a scene's square as the game asks for it (away from streets, whose decks and banks are dry, and from islets): → {lake(x, y): the surface's height, null
 *  on dry ground and on a natural bank's slope, which runs out into the outline; bed(x, y): what lies there under or beside it, null elsewhere: the bed as drawn
 *  (plane), the slope (bankAt), or 1 m of water where the drawn ground has no bed (a pond smaller than its cells)}. One height for feet, wheels and what falls.
 *  dryGround stays above the surface, for what is planted: an islet without an outline, a house on posts. sp: core/space.js; lakes: waterLevels, null on level ground. */
export function waterIn({ half, wet, roadD, paved = null, sp, sea = false, land, lakes, ground0, plane, bankAt }) {
  const isle = land?.length ? polyGrid(land) : null, bank = bankAt || (() => -Infinity), street = (x, y) => (lakes && paved ? paved(x, y) : roadD(x, y) <= 9);
  const over = (x, y) => {
    if (!(Math.abs(x) <= half && Math.abs(y) <= half)) return null;
    const z = lakes?.at(x, y); if (lakes && !sea && z == null && !(sp.rivers.clear(x, y, 1) < 0)) return null; // (most places, the cheap way; an island's sea is no lake: with one pond on the island nobody swam in the sea round it, Trường Sa)
    return wet(x, y) && !street(x, y) && !(isle && isle.inside(x, y) >= 0) ? (z ?? ground0(x, y)) + 0.12 : null;
  };
  // (where the drawn ground stands out of the water inside the outline, or its bed goes on a hand past it, one stands on what is drawn: the edge is cut to 4 m)
  return {
    lake: (x, y) => { const z = over(x, y); return z != null && (bank(x, y) > z || (lakes && plane(x, y) > z - 0.1)) ? null : z; },
    bed: (x, y) => {
      const z = over(x, y); if (z == null && !(lakes?.shore?.(x, y) && Math.abs(x) <= half && Math.abs(y) <= half && !street(x, y))) return null; if (sp.walkway.clear(x, y, 1) < 0) return null;
      const p = plane(x, y); return (z != null && p < z - 0.1) || ((lakes || z == null) && p < ground0(x, y) - 1.5) ? Math.max(bank(x, y), p) : lakes || z == null ? null : z - 1;
    },
  };
}

/** The ground with every water body level: under a water surface never lower than 0.3 m over it (an islet, a house on
 *  posts, a bridge's foot stand dry); elsewhere as it was. */
export const dryGround = (ground, water) => (x, y) => {
  const z = water.at(x, y);
  return z == null ? ground(x, y) : Math.max(ground(x, y), z + 0.3);
};

/**
 * Build a carved terrain grid + vertical stone quay walls along water boundaries.
 * Axes: three.js `(x = east, y = height, z = -north)`.
 * Ground UVs: tiled by `size / 40` across `[0, size/40]^2` matching `systems/ground.js`.
 * terrainSteps: the same a slice at a time (0.8 s in one piece held up the map it is built under).
 */
export const buildTerrainMesh = (o) => all(terrainSteps(o));
/** A generator run to its end at once. */
export function all(g) { for (;;) { const r = g.next(); if (r.done) return r.value; } }
export function* terrainSteps({
  half = 1500,
  size = half * 2 + 1200,
  res = null,
  ground0 = () => 0,
  waterAt = null,
  sea = false,
  hasRelief = false,
  land = null,
  needHeightAt = true,
  shore = [], // the water's outlines [[x, y, …]…]: a cell one runs through is cut in FINE × FINE, so the drawn edge lies on the mapped one and a pond smaller than a cell has a bed
  natural = null, // natural(e, n): nothing built there, so a high bank may run down to the water instead of standing as a wall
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
    yield;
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
  const wallIdx = [], slopeIdx = []; // (slopeIdx: the natural banks' slopes down to the waterline alone, what a foot can stand on)
  const crossings = new Map(), walls = []; // (walls: [crossing, crossing, a point on land], drawn once all are known)
  const cellTris = needHeightAt ? new Map() : null;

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
      e, n, hTop, hLow, foot: null, wl, out: [-dx, -dy], next: [],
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
    const sx = c2.e - c1.e, sy = c2.n - c1.n, len = Math.hypot(sx, sy);
    if (len < 1e-6) return;
    const toLand = (le - c1.e) * sy - (ln - c1.n) * sx;
    // (one upright quad; a natural bank: the slope down to the waterline, then upright under it)
    const bank = c1.foot || c2.foot, mid = (c) => (c.foot ? [c.foot[0], c.wl - 0.1, c.foot[1]] : [c.e, c.wl - 0.1, c.n]);
    const low = (c) => [c.foot?.[0] ?? c.e, c.hLow, c.foot?.[1] ?? c.n], tops = (c) => (c.foot ? COL_BANK_TOP : COL_QUAY_TOP), bots = (c) => (c.foot ? COL_BANK_BOT : COL_QUAY_BOT);
    const quad = (a, b, c, d, ca, cc) => { // (ca, cc: the colours above and below, of each end's own kind)
      const q = [[...a, ca(c1)], [...b, ca(c2)], [...c, cc(c2)], [...d, cc(c1)]];
      const uvs = [[0, a[1] / 3], [len / 3, b[1] / 3], [len / 3, c[1] / 3], [0, d[1] / 3]];
      const order = toLand > 0 ? [0, 1, 2, 0, 2, 3] : [0, 3, 2, 0, 2, 1];
      const base = wallPos.length / 3;
      for (let k = 0; k < 4; k++) {
        const [e, h, n, col] = q[k];
        wallPos.push(e, h, -n);
        wallCol.push(col[0], col[1], col[2]);
        wallUv.push(uvs[k][0], uvs[k][1]);
      }
      for (const k of order) wallIdx.push(base + k);
    };
    const top1 = [c1.e, c1.hTop, c1.n], top2 = [c2.e, c2.hTop, c2.n];
    if (!bank) quad(top1, top2, low(c2), low(c1), tops, bots);
    else {
      quad(top1, top2, mid(c2), mid(c1), tops, bots); slopeIdx.push(...wallIdx.slice(-6));
      quad(mid(c1), mid(c2), low(c2), low(c1), bots, bots);
    }
  };

  const cell = (a, b, c, d, key) => { // a=NW b=NE c=SW d=SE; key: where heightAt finds its triangles, null for a plain cell of the grid
    const ring = [a, b, d, c]; // clockwise seen from above
    const wet = water ? ring.map((v) => !!water[v]) : null;
    if (!wet || wet.every((x) => x === wet[0])) {
      idx.push(a, c, b, b, c, d);
      if (key != null && cellTris) cellTris.set(key, [idx.length - 6, idx.length]);
      return;
    }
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
        walls.push([r.from, r.to, E(landCorner), N(landCorner)]); r.from.next.push(r.to); r.to.next.push(r.from);
      }
    }
    if (runs.length === 4) fan(runs.map((r) => r.from.low));
    if (cellTris) cellTris.set(key, [t0, idx.length]);
  };
  // the cells the shore runs through
  const cut = new Set(), at0 = (v) => Math.floor((v + halfExtent) / step);
  if (water) for (const l of shore) for (let q = 0; q + 1 < l.length; q += 2) {
    const x = l[q], y = l[q + 1], dx = l[(q + 2) % l.length] - x, dy = l[(q + 3) % l.length] - y, m = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 2));
    for (let k = 0; k <= m; k++) { const i = at0(x + (dx * k) / m), j = gridRes - 1 - at0(y + (dy * k) / m); if (i >= 0 && j >= 0 && i < gridRes && j < gridRes) cut.add(j * w + i); }
  }
  for (let j = 0; j < gridRes; j++) for (let i = 0; i < gridRes; i++) { const a = j * w + i; if (water && [a, a + 1, a + w, a + w + 1].some((v) => !!water[v] !== !!water[a])) cut.add(a); }
  const FW = gridRes * FINE + 1, fine = new Map(), fineVert = (u, v) => { // (u, v: the fine grid's; on the side of a cell that is not cut it lies on that side's line, or a crack opens)
    const k = v * FW + u; let id = fine.get(k); if (id !== undefined) return id;
    const i = Math.floor(u / FINE), j = Math.floor(v / FINE), p = u % FINE, q = v % FINE; if (!p && !q) id = j * w + i;
    else {
      const e = -halfExtent + (step * u) / FINE, n = halfExtent - (step * v) / FINE, whole = (j, i) => i >= 0 && j >= 0 && i < gridRes && j < gridRes && !cut.has(j * w + i), open = p && q ? false : p ? whole(j - 1, i) || whole(j, i) : whole(j, i - 1) || whole(j, i);
      const wb = effWaterAt(e, n), g = ground0(e, n), A = j * w + i, B = p ? A + 1 : A + w, t = (p || q) / FINE;
      id = pushVert(e, open ? H(A) * (1 - t) + H(B) * t : wb ? Math.min(g - 0.5, (wb.level ?? g) - 2.2) : g, n); water[id] = open ? water[A] : wb;
    }
    fine.set(k, id); return id;
  };
  for (let j = 0; j < gridRes; j++) for (let i = 0; i < gridRes; i++) {
    const a = j * w + i; if (!cut.has(a)) { cell(a, a + 1, a + w, a + w + 1, null); continue; }
    yield;
    for (let q = 0; q < FINE; q++) for (let p = 0; p < FINE; p++) { const u = i * FINE + p, v = j * FINE + q; cell(fineVert(u, v), fineVert(u + 1, v), fineVert(u, v + 1), fineVert(u + 1, v + 1), v * FW + u); }
  }
  // (a natural bank: 1 down to 2.5 out to the waterline, never past 15 m (a rock island's 25 m stand as a cliff: 60 m out it lay on the sea as a flat wedge) or 45 % of the water ahead (the far bank has its own);
  // the land stays as it is, so nothing on it moves. Square to the shore, its reach evened out along it, never further than its own: a slope for one stretch alone is a tooth)
  if (natural) {
    const shores = [...crossings.values()];
    let k0 = 0; for (const c of shores) {
      if (++k0 % 16 === 0) yield;
      const a = c.next[0], b = c.next[1]; if (a && b) { const u = b.e - a.e, v = b.n - a.n, L = Math.hypot(u, v); if (L > 1e-6) { const t = (v * c.out[0] - u * c.out[1]) / L < 0 ? -1 : 1; c.out = [(v / L) * t, (-u / L) * t]; } }
      c.run = 0; const up = c.hTop - c.wl, [dx, dy] = c.out; if (c.sea || !(up > 1.2) || !natural(c.e, c.n)) continue;
      let reach = 0; while (reach < 6 * up && effWaterAt(c.e + dx * (reach + 2), c.n + dy * (reach + 2))) reach += 2;
      const run = Math.min(2.5 * up, 15, 0.45 * reach); if (run > 0.5 && natural(c.e + dx * run, c.n + dy * run)) c.run = run;
    }
    for (let k = 0; k < 2 * FINE; k++) { for (const c of shores) c.to = c.run && Math.min(c.run, (c.run + c.next.reduce((a, o) => a + o.run, 0)) / (1 + c.next.length)); for (const c of shores) c.run = c.to; }
    for (const c of shores) if (c.run > 0.5) c.foot = [c.e + c.out[0] * c.run, c.n + c.out[1] * c.run];
  }
  for (const q of walls) wallQuad(...q);

  const heightAt = needHeightAt ? (e, n) => {
    const fi = Math.min(gridRes - 1e-6, Math.max(0, ((e + halfExtent) / S) * gridRes));
    const fj = Math.min(gridRes - 1e-6, Math.max(0, ((halfExtent - n) / S) * gridRes));
    const i = Math.floor(fi), j = Math.floor(fj), fx = fi - i, fy = fj - j;
    const cellIdx = j * w + i;
    const tris = cut.has(cellIdx) && cellTris.get(Math.min(gridRes * FINE - 1, Math.floor(fj * FINE)) * FW + Math.min(gridRes * FINE - 1, Math.floor(fi * FINE)));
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
    const Z = (ii, jj) => H(jj * w + ii);
    const A = Z(i, j), B = Z(i + 1, j), C = Z(i, j + 1), D = Z(i + 1, j + 1);
    return fx + fy <= 1 ? A + fx * (B - A) + fy * (C - A) : D + (1 - fx) * (C - D) + (1 - fy) * (B - D);
  } : null;

  const nVerts = pos.length / 3;
  const nWallVerts = wallPos.length / 3;
  const out = {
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
    slopes: slopeIdx.length ? { position: new Float32Array(wallPos), index: slopeIdx } : null,
    res: gridRes,
    heightAt,
  };
  uv.length = 0; crossings.clear(); // (done with; heightAt shares their scope and would hold them for the whole visit)
  return out;
}
