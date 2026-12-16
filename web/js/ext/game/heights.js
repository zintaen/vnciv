// Pure JS GHSL height de-biasing (OpenGeoWorld MIT mesh.js unmappedShare & estimateHeight), no DOM / WebGL.

const FLOOR_M = 3.2;
const DEFAULT_CELL_M = 100;
const ATTACH_PAD_M = 0.8;
const ATTACH_GRID_M = 40;

const RELIGIOUS_RE = /(?:church|temple|mosque|stupa|worship|pagoda|shrine|monastery|cathedral|chapel|place_of_worship)/i;
const SHED_RE = /^(?:garage|garages|shed|carport|kiosk|roof|hut)$/i;
const HOUSE_RE = /^(?:castle|monument|house|detached|semidetached_house|bungalow|villa|farm|farmhouse|cabin|terrace)$/i;

/** Unsigned polygon area (m^2), centroid [cx, cy], and bounding box of a packed coordinate row. */
export function ringMetrics(row, from = 2) {
  const nPts = Math.floor((row.length - from) / 2);
  if (nPts <= 0) return { area: 0, cx: 0, cy: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let area2 = 0, sx = 0, sy = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < nPts; k++) {
    const x0 = row[from + 2 * k], y0 = row[from + 2 * k + 1];
    const nk = (k + 1) % nPts;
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

function pointSegDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) { const qx = px - ax, qy = py - ay; return qx * qx + qy * qy; }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const qx = px - (ax + t * dx), qy = py - (ay + t * dy);
  return qx * qx + qy * qy;
}

function ringsTouch(a, b, pad2) {
  const na = Math.floor((a.length - 2) / 2), nb = Math.floor((b.length - 2) / 2);
  if (na < 2 || nb < 2) return false;
  for (let ia = 0; ia < na; ia++) {
    const px = a[2 + 2 * ia], py = a[3 + 2 * ia];
    for (let ib = 0; ib < nb; ib++) {
      const ib2 = (ib + 1) % nb;
      if (pointSegDist2(px, py, b[2 + 2 * ib], b[3 + 2 * ib], b[2 + 2 * ib2], b[3 + 2 * ib2]) < pad2) return true;
    }
  }
  for (let ib = 0; ib < nb; ib++) {
    const px = b[2 + 2 * ib], py = b[3 + 2 * ib];
    for (let ia = 0; ia < na; ia++) {
      const ia2 = (ia + 1) % na;
      if (pointSegDist2(px, py, a[2 + 2 * ia], a[3 + 2 * ia], a[2 + 2 * ia2], a[3 + 2 * ia2]) < pad2) return true;
    }
  }
  return false;
}

function tagFor(tags, i, cx, cy) {
  if (!tags) return null;
  if (typeof tags.get === "function") return tags.get(`${Math.floor(cx + 0.5)},${Math.floor(cy + 0.5)}`) || null;
  if (Array.isArray(tags)) return tags[i] || null;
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

/** Detect buildings within padM (m) using a 40 m spatial hash grid + vertex-to-segment distance. */
export function touchingBuildings(rows, tags = null, padM = ATTACH_PAD_M, metrics = null) {
  const n = rows.length;
  const attached = new Array(n).fill(false);
  if (n < 2) return attached;

  const grid = new Map();
  const boxes = new Array(n);
  const minH = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const row = rows[i];
    if (Math.floor((row.length - 2) / 2) < 3) continue;
    const m = metrics ? metrics[i] : ringMetrics(row, 2);
    const x0 = m.minX - padM, y0 = m.minY - padM, x1 = m.maxX + padM, y1 = m.maxY + padM;
    boxes[i] = [x0, y0, x1, y1];
    minH[i] = tagMinHeight(tagFor(tags, i, m.cx, m.cy));
    const gx0 = Math.floor(x0 / ATTACH_GRID_M), gx1 = Math.floor(x1 / ATTACH_GRID_M);
    const gy0 = Math.floor(y0 / ATTACH_GRID_M), gy1 = Math.floor(y1 / ATTACH_GRID_M);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const key = `${gx},${gy}`;
        let bucket = grid.get(key);
        if (!bucket) { bucket = []; grid.set(key, bucket); }
        bucket.push(i);
      }
    }
  }

  const pad2 = padM * padM;
  const seen = new Set();
  for (const list of grid.values()) {
    const m = list.length;
    if (m < 2) continue;
    for (let a = 0; a < m; a++) {
      const i = list[a], bi = boxes[i];
      if (!bi) continue;
      for (let b = a + 1; b < m; b++) {
        const j = list[b];
        if (attached[i] && attached[j]) continue;
        const pKey = i < j ? i * 1048576 + j : j * 1048576 + i;
        if (seen.has(pKey)) continue;
        seen.add(pKey);
        if (minH[i] !== minH[j]) continue;
        const bj = boxes[j];
        if (!bj || bi[2] < bj[0] || bj[2] < bi[0] || bi[3] < bj[1] || bj[3] < bi[1]) continue;
        if (ringsTouch(rows[i], rows[j], pad2)) {
          attached[i] = true;
          attached[j] = true;
        }
      }
    }
  }
  return attached;
}

/**
 * Non-mutating copy of building rows [h_dm, src, x0, y0, ...] with src === 3 GHSL rows
 * de-biased per 100 m cell using mapped OSM/MS heights (src in 1, 2, 4) and footprint rules.
 */
export function debiasGhslRows(rows, tags = null, cellM = DEFAULT_CELL_M, floorM = FLOOR_M) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const out = rows.map((r) => r.slice());
  const n = out.length;
  const metrics = new Array(n);
  const bins = new Map();
  let hasGhsl = false;

  for (let i = 0; i < n; i++) {
    const row = out[i];
    const m = ringMetrics(row, 2);
    metrics[i] = m;
    if (row[1] === 3 && row[0] > 0) hasGhsl = true;
    const key = `${Math.floor(m.cx / cellM)},${Math.floor(m.cy / cellM)}`;
    let list = bins.get(key);
    if (!list) { list = []; bins.set(key, list); }
    list.push(i);
  }
  if (!hasGhsl) return out;

  const attached = touchingBuildings(out, tags, ATTACH_PAD_M, metrics);
  const shares = new Map();

  for (const [key, idxs] of bins) {
    let mappedVol = 0, mappedArea = 0, ghslVol = 0, ghslArea = 0, unmappedArea = 0;
    for (const i of idxs) {
      const area = metrics[i].area;
      if (area <= 0) continue;
      const hDm = out[i][0], src = out[i][1];
      if ((src === 1 || src === 2 || src === 4) && hDm > 0) {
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
    const m = metrics[i];
    const key = `${Math.floor(m.cx / cellM)},${Math.floor(m.cy / cellM)}`;
    const share = shares.get(key) ?? 1.0;
    const effH = (row[0] / 10) * share;
    const kind = classifyTag(tagFor(tags, i, m.cx, m.cy));

    if (kind === "religious") {
      row[0] = Math.round(6.4 * 10);
      continue;
    }
    let floors;
    if (kind === "shed") {
      floors = 1;
    } else if (kind === "house") {
      floors = Math.min(effH / floorM, 2);
    } else if (!attached[i]) {
      if (m.area < 25) floors = 1;
      else if (m.area < 220) floors = Math.min(effH / floorM, 2);
      else floors = effH / floorM;
    } else {
      floors = effH / floorM;
    }

    const nFloors = Math.max(1, Math.round(floors * variationFactor(m.cx, m.cy)));
    row[0] = Math.max(minDm, Math.round(nFloors * floorM * 10));
  }

  return out;
}
