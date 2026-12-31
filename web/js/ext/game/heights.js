// Pure JS GHSL height de-biasing (OpenGeoWorld MIT mesh.js unmappedShare & estimateHeight), no DOM / WebGL.
import { free } from "../../core/util.js";
import { STOREY_M as FLOOR_M } from "../../core/space.js";

const DEFAULT_CELL_M = 100;
const ATTACH_PAD_M = 0.8;
const ATTACH_GRID_M = 40;
const KEY_STRIDE = 100003;

const RELIGIOUS_RE = /(?:church|temple|mosque|stupa|worship|pagoda|shrine|monastery|cathedral|chapel|place_of_worship)/i;
const SHED_RE = /^(?:garage|garages|shed|carport|kiosk|roof|hut)$/i;
const HOUSE_RE = /^(?:castle|monument|house|detached|semidetached_house|bungalow|villa|farm|farmhouse|cabin|terrace)$/i;

/** Unsigned polygon area (m^2), centroid [cx, cy], and bounding box of a packed coordinate row. */
export function ringMetrics(row, from = 2) {
  const nPts = (row.length - from) >> 1;
  if (nPts <= 0) return { area: 0, cx: 0, cy: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let area2 = 0, sx = 0, sy = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < nPts; k++) {
    const x0 = row[from + 2 * k], y0 = row[from + 2 * k + 1];
    const nk = k + 1 < nPts ? k + 1 : 0;
    const x1 = row[from + 2 * nk], y1 = row[from + 2 * nk + 1];
    area2 += x0 * y1 - x1 * y0;
    sx += x0; sy += y0;
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x0 > maxX) maxX = x0;
    if (y0 > maxY) maxY = y0;
  }
  return { area: nPts >= 3 ? Math.abs(area2) * 0.5 : 0, cx: sx / nPts, cy: sy / nPts, minX, minY, maxX, maxY };
}

function fillRingMetrics(row, i, areaArr, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr) {
  const nPts = (row.length - 2) >> 1;
  if (nPts <= 0) return;
  let area2 = 0, sx = 0, sy = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < nPts; k++) {
    const x0 = row[2 + 2 * k], y0 = row[3 + 2 * k];
    const nk = k + 1 < nPts ? k + 1 : 0;
    const x1 = row[2 + 2 * nk], y1 = row[3 + 2 * nk];
    area2 += x0 * y1 - x1 * y0;
    sx += x0; sy += y0;
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x0 > maxX) maxX = x0;
    if (y0 > maxY) maxY = y0;
  }
  areaArr[i] = nPts >= 3 ? Math.abs(area2) * 0.5 : 0;
  cxArr[i] = sx / nPts;
  cyArr[i] = sy / nPts;
  minXArr[i] = minX;
  minYArr[i] = minY;
  maxXArr[i] = maxX;
  maxYArr[i] = maxY;
}

function pointSegDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) { const qx = px - ax, qy = py - ay; return qx * qx + qy * qy; }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const qx = px - (ax + t * dx), qy = py - (ay + t * dy);
  return qx * qx + qy * qy;
}

function ringsTouch(a, b, pad2) {
  const na = (a.length - 2) >> 1, nb = (b.length - 2) >> 1;
  if (na < 2 || nb < 2) return false;
  for (let ia = 0; ia < na; ia++) {
    const px = a[2 + 2 * ia], py = a[3 + 2 * ia];
    for (let ib = 0; ib < nb; ib++) {
      const ib2 = ib + 1 < nb ? ib + 1 : 0;
      if (pointSegDist2(px, py, b[2 + 2 * ib], b[3 + 2 * ib], b[2 + 2 * ib2], b[3 + 2 * ib2]) < pad2) return true;
    }
  }
  for (let ib = 0; ib < nb; ib++) {
    const px = b[2 + 2 * ib], py = b[3 + 2 * ib];
    for (let ia = 0; ia < na; ia++) {
      const ia2 = ia + 1 < na ? ia + 1 : 0;
      if (pointSegDist2(px, py, a[2 + 2 * ia], a[3 + 2 * ia], a[2 + 2 * ia2], a[3 + 2 * ia2]) < pad2) return true;
    }
  }
  return false;
}

function buildTagMap(tags) {
  if (!tags || typeof tags.get !== "function" || !tags.size) return null;
  const m = new Map();
  for (const [k, v] of tags) {
    const comma = k.indexOf(",");
    if (comma < 0) continue;
    const x = Number(k.slice(0, comma)), y = Number(k.slice(comma + 1));
    m.set(x * KEY_STRIDE + y, v);
  }
  return m;
}

function tagLookup(tagMap, tags, i, cx, cy) {
  if (tagMap) return tagMap.get(Math.floor(cx + 0.5) * KEY_STRIDE + Math.floor(cy + 0.5)) || null;
  if (Array.isArray(tags) && tags.length) return tags[i] || null;
  return null;
}

function tagMinHeight(tag) {
  if (!tag) return 0;
  if (tag.min) return Number(tag.min) || 0;
  if (tag.min_height != null) {
    const v = parseFloat(String(tag.min_height));
    if (Number.isFinite(v)) return v;
  }
  const ml = tag["building:min_level"];
  if (ml != null) {
    const v = parseFloat(String(ml));
    if (Number.isFinite(v)) return v * FLOOR_M;
  }
  return 0;
}

function classifyTag(tag) {
  if (!tag) return "";
  const ty = String(tag.type || "");
  const bld = String(tag.building || "");
  const amen = String(tag.amenity || "");
  if (ty === "religious" || RELIGIOUS_RE.test(bld) || RELIGIOUS_RE.test(amen)) return "religious";
  if (SHED_RE.test(bld)) return "shed";
  if (ty === "house" || ty === "villa" || HOUSE_RE.test(bld)) return "house";
  return "";
}

function variationFactor(cx, cy) {
  const s = Math.sin(cx * 12.9898 + cy * 78.233 + 5.31) * 43758.5453;
  return 0.8 + 0.4 * (s - Math.floor(s));
}

function touchingFlags(rows, tags, tagMap, padM, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr, attachedOut) {
  const n = rows.length;
  if (n < 2) return;

  const hasTags = !!(tagMap || (Array.isArray(tags) && tags.length > 0));
  const gx0Arr = new Int32Array(n);
  const gy0Arr = new Int32Array(n);
  const gx1Arr = new Int32Array(n);
  const gy1Arr = new Int32Array(n);
  const minH = hasTags ? new Float32Array(n) : null;
  const grid = new Map();
  let totalEntries = 0;
  let cellObj = null, cellNext = null, cellItems = null;

  try {
    for (let i = 0; i < n; i++) {
      if (((rows[i].length - 2) >> 1) < 3) {
        gx1Arr[i] = -1;
        gx0Arr[i] = 0;
        continue;
      }
      if (hasTags) minH[i] = tagMinHeight(tagLookup(tagMap, tags, i, cxArr[i], cyArr[i]));
      const gx0 = Math.floor((minXArr[i] - padM) / ATTACH_GRID_M);
      const gx1 = Math.floor((maxXArr[i] + padM) / ATTACH_GRID_M);
      const gy0 = Math.floor((minYArr[i] - padM) / ATTACH_GRID_M);
      const gy1 = Math.floor((maxYArr[i] + padM) / ATTACH_GRID_M);
      gx0Arr[i] = gx0; gx1Arr[i] = gx1;
      gy0Arr[i] = gy0; gy1Arr[i] = gy1;
      totalEntries += (gx1 - gx0 + 1) * (gy1 - gy0 + 1);
    }

    cellObj = new Int32Array(totalEntries);
    cellNext = new Int32Array(totalEntries);
    let ptr = 0;
    for (let i = 0; i < n; i++) {
      const gx0 = gx0Arr[i], gx1 = gx1Arr[i];
      if (gx1 < gx0) continue;
      const gy0 = gy0Arr[i], gy1 = gy1Arr[i];
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const key = gx * KEY_STRIDE + gy;
          const prev = grid.get(key);
          cellObj[ptr] = i;
          cellNext[ptr] = prev === undefined ? -1 : prev;
          grid.set(key, ptr++);
        }
      }
    }

    let cap = 256;
    cellItems = new Int32Array(cap);
    const pad2 = padM * padM;
    for (const [key, head] of grid) {
      let m = 0;
      for (let p = head; p !== -1; p = cellNext[p]) {
        if (m === cap) {
          cap *= 2;
          const nextBuf = new Int32Array(cap);
          nextBuf.set(cellItems);
          free(cellItems);
          cellItems = nextBuf;
        }
        cellItems[m++] = cellObj[p];
      }
      if (m < 2) continue;
      const gx = Math.round(key / KEY_STRIDE) || 0;
      const gy = key - gx * KEY_STRIDE;
      for (let a = 0; a < m; a++) {
        const i = cellItems[a];
        const x0i = minXArr[i] - padM, y0i = minYArr[i] - padM;
        const x1i = maxXArr[i] + padM, y1i = maxYArr[i] + padM;
        for (let b = a + 1; b < m; b++) {
          const j = cellItems[b];
          if (attachedOut[i] && attachedOut[j]) continue;
          if (Math.max(gx0Arr[i], gx0Arr[j]) !== gx || Math.max(gy0Arr[i], gy0Arr[j]) !== gy) continue;
          if (hasTags && minH[i] !== minH[j]) continue;
          if (x1i < minXArr[j] - padM || maxXArr[j] + padM < x0i || y1i < minYArr[j] - padM || maxYArr[j] + padM < y0i) continue;
          if (ringsTouch(rows[i], rows[j], pad2)) {
            attachedOut[i] = 1;
            attachedOut[j] = 1;
          }
        }
      }
    }
  } finally {
    free(gx0Arr, gy0Arr, gx1Arr, gy1Arr, minH, cellObj, cellNext, cellItems);
  }
}

/** Detect buildings within padM (m) using a 40 m spatial hash grid + vertex-to-segment distance. */
export function touchingBuildings(rows, tags = null, padM = ATTACH_PAD_M, metrics = null) {
  const n = rows.length;
  const attached = new Array(n).fill(false);
  if (n < 2) return attached;

  const areaArr = new Float32Array(n);
  const cxArr = new Float32Array(n);
  const cyArr = new Float32Array(n);
  const minXArr = new Float32Array(n);
  const minYArr = new Float32Array(n);
  const maxXArr = new Float32Array(n);
  const maxYArr = new Float32Array(n);
  const flags = new Uint8Array(n);
  const tagMap = buildTagMap(tags);
  try {
    for (let i = 0; i < n; i++) {
      if (metrics) {
        const m = metrics[i];
        areaArr[i] = m.area; cxArr[i] = m.cx; cyArr[i] = m.cy;
        minXArr[i] = m.minX; minYArr[i] = m.minY; maxXArr[i] = m.maxX; maxYArr[i] = m.maxY;
      } else {
        fillRingMetrics(rows[i], i, areaArr, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr);
      }
    }
    touchingFlags(rows, tags, tagMap, padM, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr, flags);
    for (let i = 0; i < n; i++) if (flags[i]) attached[i] = true;
    return attached;
  } finally {
    free(areaArr, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr, flags);
  }
}

/**
 * De-bias building rows [h_dm, src, x0, y0, ...] with src === 3 GHSL rows
 * per 100 m cell using mapped OSM/MS heights (src in 1, 2, 4) and footprint rules.
 * Returns a non-mutating copy by default, or mutates row[0] in place when inPlace === true.
 */
export function debiasGhslRows(rows, tags = null, cellM = DEFAULT_CELL_M, floorM = FLOOR_M, inPlace = false) {
  if (!Array.isArray(rows) || !rows.length) return inPlace && Array.isArray(rows) ? rows : [];
  const n = rows.length;
  let hasGhsl = false;
  for (let i = 0; i < n; i++) {
    if (rows[i][1] === 3 && rows[i][0] > 0) { hasGhsl = true; break; }
  }
  if (!hasGhsl) return inPlace ? rows : rows.slice();

  const out = inPlace ? rows : rows.slice();
  const areaArr = new Float32Array(n);
  const cxArr = new Float64Array(n);
  const cyArr = new Float64Array(n);
  const minXArr = new Float32Array(n);
  const minYArr = new Float32Array(n);
  const maxXArr = new Float32Array(n);
  const maxYArr = new Float32Array(n);
  const binNext = new Int32Array(n);
  const attached = new Uint8Array(n);
  const bins = new Map();
  const tagMap = buildTagMap(tags);

  try {
    for (let i = 0; i < n; i++) {
      fillRingMetrics(out[i], i, areaArr, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr);
      const key = Math.floor(cxArr[i] / cellM) * KEY_STRIDE + Math.floor(cyArr[i] / cellM);
      const prev = bins.get(key);
      binNext[i] = prev === undefined ? -1 : prev;
      bins.set(key, i);
    }

    touchingFlags(out, tags, tagMap, ATTACH_PAD_M, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr, attached);
    const shares = new Map();

    for (const [key, head] of bins) {
      let mappedVol = 0, mappedArea = 0, ghslVol = 0, ghslArea = 0, unmappedArea = 0;
      for (let i = head; i !== -1; i = binNext[i]) {
        const area = areaArr[i];
        if (area <= 0) continue;
        const hDm = out[i][0], src = out[i][1];
        if ((src === 1 || src === 2 || src >= 4) && hDm > 0) {
          const hm = hDm / 10;
          mappedArea += area;
          mappedVol += area * hm;
        } else {
          unmappedArea += area;
          if (src === 3 && hDm > 0) {
            ghslArea += area;
            ghslVol += area * (hDm / 10);
          }
        }
      }
      if (ghslArea <= 0 || unmappedArea <= 0) continue;
      const cellH = ghslVol / ghslArea;
      if (cellH <= 0) continue;
      const allArea = mappedArea + unmappedArea;
      const raw = (cellH * allArea - mappedVol) / (unmappedArea * cellH);
      shares.set(key, Math.max(0.35, Math.min(1.2, raw)));
    }

    const minDm = Math.round(floorM * 10);
    for (let i = 0; i < n; i++) {
      const row = out[i];
      if (row[1] !== 3 || row[0] <= 0) continue;
      const key = Math.floor(cxArr[i] / cellM) * KEY_STRIDE + Math.floor(cyArr[i] / cellM);
      const share = shares.get(key) ?? 1.0;
      const effH = (row[0] / 10) * share;
      const kind = classifyTag(tagLookup(tagMap, tags, i, cxArr[i], cyArr[i]));

      let nextDm;
      if (kind === "religious") {
        nextDm = Math.round(6.4 * 10);
      } else {
        let floors;
        if (kind === "shed") {
          floors = 1;
        } else if (kind === "house") {
          floors = Math.min(effH / floorM, 2);
        } else if (!attached[i]) {
          if (areaArr[i] < 25) floors = 1;
          else if (areaArr[i] < 220) floors = Math.min(effH / floorM, 2);
          else floors = effH / floorM;
        } else {
          floors = effH / floorM;
        }
        const nFloors = Math.max(1, Math.round(floors * variationFactor(cxArr[i], cyArr[i])));
        nextDm = Math.max(minDm, Math.round(nFloors * floorM * 10));
      }

      if (nextDm !== row[0]) {
        if (inPlace) {
          row[0] = nextDm;
        } else {
          const copy = row.slice();
          copy[0] = nextDm;
          out[i] = copy;
        }
      }
    }

    return out;
  } finally {
    free(areaArr, cxArr, cyArr, minXArr, minYArr, maxXArr, maxYArr, binNext, attached);
  }
}
