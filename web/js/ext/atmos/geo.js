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

/** 0 = dry, else rain strength 0.35 / 0.65 / 1 from the precipitation rate (mm/h): under 0.1, under 1, under 4, more. */
export function rainLevel(mm) {
  return !(mm >= 0.1) ? 0 : mm < 1 ? 0.35 : mm < 4 ? 0.65 : 1;
}
