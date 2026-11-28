// Pure helpers for the weather layer (no DOM; tested by geo.test.mjs and tests/test_atmos.py).
import { mapToLonLat } from "../daynight/sun.js";

// lon/lat → map units: pipeline/geo.py MapProjection (Albers equal-area, lat1 11°, lat2 21°, lat0 16°, lon0 106°,
// R 6371.0088 km) with pipeline/build/world.py FRAME min_x / max_y and MARGIN, 5 map units per km — the forward of
// daynight/sun.js mapToLonLat. Keep in sync with those files.
const R = 6371.0088, UNIT = 5, MARGIN = 200, MIN_X = -801.2961167935589, MAX_Y = 822.7997851038526;
const RAD = Math.PI / 180;
const P1 = 11 * RAD, P2 = 21 * RAD, P0 = 16 * RAD, LON0 = 106 * RAD;
const N = (Math.sin(P1) + Math.sin(P2)) / 2;
const C = Math.cos(P1) ** 2 + 2 * N * Math.sin(P1);
const RHO0 = (R * Math.sqrt(C - 2 * N * Math.sin(P0))) / N;

export function lonLatToMap(lon, lat) {
  const rho = (R * Math.sqrt(C - 2 * N * Math.sin(lat * RAD))) / N, th = N * (lon * RAD - LON0);
  const x = rho * Math.sin(th), y = RHO0 - rho * Math.cos(th);
  return [(x - MIN_X) * UNIT + MARGIN, (MAX_Y - y) * UNIT + MARGIN];
}
export { mapToLonLat };

export const SOURCE = "NOAA GFS (public domain)";

/** The pipeline's now.json (pipeline/live/gfs.py) → points [{lat, lon, i, j, t, mm, cloud, rh, ws, wd}] (ws km/h,
 *  wd the compass direction the wind blows FROM), or throws when the file is not a weather file. */
export function parseGfs(doc) {
  const g = doc?.grid, n = g?.nlat * g?.nlon;
  if (doc?.schema !== 1 || doc.source !== SOURCE || !(n > 0) || !doc.valid || !doc.run) throw new Error("not a GFS weather file");
  for (const k of ["t", "rain", "cloud", "u", "v"]) if (!Array.isArray(doc[k]) || doc[k].length !== n) throw new Error(`bad ${k}`);
  const pts = [];
  for (let i = 0; i < g.nlat; i++) {
    for (let j = 0; j < g.nlon; j++) {
      const k = i * g.nlon + j, u = doc.u[k], v = doc.v[k];
      if (!Number.isFinite(doc.t[k])) continue;
      pts.push({ lat: +(g.lat0 + i * g.step).toFixed(2), lon: +(g.lon0 + j * g.step).toFixed(2), i, j, t: doc.t[k],
        mm: doc.rain[k], cloud: doc.cloud[k], rh: doc.rh?.[k] ?? null, ws: Math.hypot(u, v) * 3.6,
        wd: (((Math.atan2(-u, -v) * 180) / Math.PI) + 360) % 360 });
    }
  }
  return pts;
}

/** 0 = no streaks (under 0.5 mm/h: drizzle is left out), else rain strength 0.3 / 0.65 / 1: under 1, under 4, more. */
export function rainLevel(mm) {
  return !(mm >= 0.5) ? 0 : mm < 1 ? 0.3 : mm < 4 ? 0.65 : 1;
}

/** u, v (m/s, towards east / north) at lon / lat, bilinear between the four GFS points around it; NaN outside the box.
 *  out: a reused [u, v]. */
export function windAt(doc, lon, lat, out) {
  const g = doc.grid, fi = (lat - g.lat0) / g.step, fj = (lon - g.lon0) / g.step;
  if (!(fi >= 0 && fj >= 0 && fi <= g.nlat - 1 && fj <= g.nlon - 1)) { out[0] = out[1] = NaN; return out; }
  const i = Math.min(g.nlat - 2, Math.floor(fi)), j = Math.min(g.nlon - 2, Math.floor(fj)), a = fi - i, b = fj - j;
  const k = i * g.nlon + j, n = g.nlon;
  for (const [o, arr] of [[0, doc.u], [1, doc.v]]) {
    out[o] = (arr[k] * (1 - b) + arr[k + 1] * b) * (1 - a) + (arr[k + n] * (1 - b) + arr[k + n + 1] * b) * a;
  }
  return out;
}

/** The 10 m wind resampled once on a map grid every `cell` map units (load time): vx, vy in m/s along the map's +x and
 *  +y (y down), turned by the projection (a meridian is not quite vertical away from 106° E); NaN outside the GFS box. */
export function windField(doc, width, height, cell) {
  const nx = Math.ceil(width / cell) + 1, ny = Math.ceil(height / cell) + 1;
  const vx = new Float32Array(nx * ny), vy = new Float32Array(nx * ny), uv = [0, 0], d = 0.01;
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    const x = c * cell, y = r * cell, [lon, lat] = mapToLonLat(x, y);
    windAt(doc, lon, lat, uv);
    const [x0, y0] = lonLatToMap(lon, lat), [xe, ye] = lonLatToMap(lon + d, lat), [xn, yn] = lonLatToMap(lon, lat + d);
    const le = Math.hypot(xe - x0, ye - y0), ln = Math.hypot(xn - x0, yn - y0);
    vx[r * nx + c] = (uv[0] * (xe - x0)) / le + (uv[1] * (xn - x0)) / ln;
    vy[r * nx + c] = (uv[0] * (ye - y0)) / le + (uv[1] * (yn - y0)) / ln;
  }
  return { nx, ny, cell, vx, vy };
}

/** Bilinear vx, vy (m/s, map axes) at map point x, y from windField(); false (out NaN) outside the box or the map. */
export function sampleField(f, x, y, out) {
  const fx = x / f.cell, fy = y / f.cell;
  if (!(fx >= 0 && fy >= 0 && fx < f.nx - 1 && fy < f.ny - 1)) { out[0] = out[1] = NaN; return false; }
  const c = fx | 0, r = fy | 0, a = fx - c, b = fy - r, k = r * f.nx + c, n = f.nx;
  out[0] = (f.vx[k] * (1 - a) + f.vx[k + 1] * a) * (1 - b) + (f.vx[k + n] * (1 - a) + f.vx[k + n + 1] * a) * b;
  out[1] = (f.vy[k] * (1 - a) + f.vy[k + 1] * a) * (1 - b) + (f.vy[k + n] * (1 - a) + f.vy[k + n + 1] * a) * b;
  return out[0] === out[0];
}

/** Lightning: points whose model precipitation rate is at least this (mm/h). GFS PRATE only (the file has no CAPE):
 *  10 mm/h is well past the AMS Glossary's "heavy rain" line (> 7.6 mm/h), the kind of rate a thunderstorm gives. */
export const LIGHTNING_MM = 10;
