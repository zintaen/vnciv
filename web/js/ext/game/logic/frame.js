// The role-play's frames (C14): a scene's local metres against the atlas map (logic.js re-exports them).
import { lonLatToMap, mPerDeg } from "../../../core/util.js";

const FRAMES = new WeakMap();
/** C14: a scene's frame against the atlas map. Scenes are cut in equirectangular metres about their origin (game_city.py:
 *  x east, y north; true ones where the file says so, mPerDeg); the map (the country layer, the street tiles, the travel legs) is Albers, turned from that by the
 *  grid convergence and scaled a little. → {a, b, c, d, tx, ty, toM(x, y) → map metres [(mx − map.x)·m, (map.y − my)·m],
 *  toL(X, Y) → local}: an affine fit over the square (central differences at ±half_m), exact at the origin, a few
 *  centimetres off at the edge; the plain scaling when the scene has no origin. */
export function frameOf(city) {
  let f = FRAMES.get(city);
  if (f) return f;
  const m = city.map.m_per_unit || 200, o = city.origin;
  let a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0;
  if (o && Number.isFinite(o.lon) && Number.isFinite(o.lat)) {
    const [kx, ky] = mPerDeg(o), h = city.half_m || 1000;
    const P = (x, y) => { const [mx, my] = lonLatToMap(o.lon + x / kx, o.lat + y / ky); return [(mx - city.map.x) * m, (city.map.y - my) * m]; };
    const e = P(h, 0), w = P(-h, 0), n = P(0, h), s = P(0, -h);
    [tx, ty] = P(0, 0);
    a = (e[0] - w[0]) / (2 * h); c = (e[1] - w[1]) / (2 * h); b = (n[0] - s[0]) / (2 * h); d = (n[1] - s[1]) / (2 * h);
  }
  f = affine(a, b, c, d, tx, ty, m);
  FRAMES.set(city, f);
  return f;
}
// (apart from frameOf: closures made there would share its scope, and so keep the whole scene alive with the frame)
function affine(a, b, c, d, tx, ty, m) {
  const det = a * d - b * c, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return { a, b, c, d, tx, ty, m, angle: Math.atan2(c, a),
    toM: (x, y) => [a * x + b * y + tx, c * x + d * y + ty],
    toL: (X, Y) => { const u = X - tx, v = Y - ty; return [ia * u + ib * v, ic * u + id * v]; } };
}
/** A saved spot {x, y, yaw, m?} in this scene's metres now: one kept before the scene went over to true metres
 *  (origin.m_deg, 2026-12) is in the sphere's, up to 8 m off at the edge. */
export function savedSpot(city, p) {
  if (p.m || !city.origin?.m_deg) return p;
  const [ax, ay] = mPerDeg({ lat: city.origin.lat }), [kx, ky] = city.origin.m_deg;
  return { ...p, x: (p.x * kx) / ax, y: (p.y * ky) / ay, m: 1 };
}
/** Local metres (x east, y north) → atlas map units, from the city's origin (map y grows southward); frameOf. */
export function toMap(city, x, y) {
  const f = frameOf(city), [X, Y] = f.toM(x, y);
  return [city.map.x + X / f.m, city.map.y - Y / f.m];
}
/** Map units (atlas, y south) → a scene's local metres (x east, y north). */
export function toLocal(city, x, y) {
  const f = frameOf(city);
  return f.toL((x - city.map.x) * f.m, (city.map.y - y) * f.m);
}
