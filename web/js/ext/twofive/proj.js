// The 2.5D entity layer's camera (pure; proj.test.mjs): a fixed plan-oblique orthographic projection. The ground
// (height 0) lands exactly on the 2D map (same pan, zoom and projection, no rotation, no foreshortening) and height
// rises straight up the screen by OBLIQUE × the ground scale, the way the map's own city art stands its buildings up.
// three.js world as the role-play: X = x east, Y = up, Z = −y (north), metres from the scene origin.

export const OBLIQUE = 0.8; // screen px of height per px of ground at the same scale
export const H_MIN = -20, H_MAX = 600; // m: the depth range (the tallest landmark model is under 300 m)

/** Map units of a scene's local metres: aff = [a0, a1, a2, a3, a4, a5], map = [a0 x + a1 y + a4, a2 x + a3 y + a5]. */
export const mapOf = (A, x, y) => [A[0] * x + A[1] * y + A[4], A[2] * x + A[3] * y + A[5]];
/** Map units per metre of the affine fit. */
export const unitsPerM = (A) => Math.hypot(A[0], A[2]);

/**
 * cam {x, y, scale (css px per map unit), w, h (css px)}, A the scene's affine fit → the column-major 4×4 (three.js
 * Matrix4.elements) from three world to clip space. Depth is −height only: along any screen ray of this projection
 * the point nearer the eye is the higher one, so objects south of others and taller parts draw in front.
 */
export function obliqueMatrix(cam, A, out = new Array(16), q = OBLIQUE) {
  const s = cam.scale, k = unitsPerM(A), cx = (2 * s) / cam.w, cy = (-2 * s) / cam.h, dz = -2 / (H_MAX - H_MIN);
  out[0] = cx * A[0]; out[4] = 0; out[8] = -cx * A[1]; out[12] = cx * (A[4] - cam.x);
  out[1] = cy * A[2]; out[5] = (2 * q * k * s) / cam.h; out[9] = -cy * A[3]; out[13] = cy * (A[5] - cam.y);
  out[2] = 0; out[6] = dz; out[10] = 0; out[14] = 1 - dz * H_MIN;
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  return out;
}

/** Css px on screen of a point at local (x, y) metres, height h (what obliqueMatrix draws; tests and lights). */
export function screenOf(cam, A, x, y, h = 0, q = OBLIQUE) {
  const [mx, my] = mapOf(A, x, y), s = cam.scale;
  return [(mx - cam.x) * s + cam.w / 2, (my - cam.y) * s + cam.h / 2 - q * unitsPerM(A) * s * h];
}

/** Local metres of map point (mx, my) (the inverse of the fit). */
export function localOf(A, mx, my) {
  const det = A[0] * A[3] - A[1] * A[2], u = mx - A[4], v = my - A[5];
  return [(A[3] * u - A[1] * v) / det, (-A[2] * u + A[0] * v) / det];
}

/** The ground (local metres, [x0, y0, x1, y1]) whose objects can show in the view: the screen's ground rectangle,
 *  grown south by what stands up to `tall` m high (it rises into view from below the bottom edge) and by `pad` m. */
export function groundView(cam, A, tall = 0, pad = 0, q = OBLIQUE) {
  const s = cam.scale, x0 = cam.x - cam.w / 2 / s, x1 = cam.x + cam.w / 2 / s, y0 = cam.y - cam.h / 2 / s;
  const y1 = cam.y + cam.h / 2 / s + q * unitsPerM(A) * tall;
  const P = [localOf(A, x0, y0), localOf(A, x1, y0), localOf(A, x0, y1), localOf(A, x1, y1)];
  return [Math.min(...P.map((p) => p[0])) - pad, Math.min(...P.map((p) => p[1])) - pad, Math.max(...P.map((p) => p[0])) + pad, Math.max(...P.map((p) => p[1])) + pad];
}

/** Sun direction (unit, three world: x east, y up, z south) from the elevation and azimuth (degrees from north,
 *  clockwise) of the sun; below the horizon it stays at +4° (a dim, low light: the 2D night shade darkens the map). */
export function sunDir(elevDeg, azDeg) {
  const e = (Math.max(4, elevDeg) * Math.PI) / 180, a = (azDeg * Math.PI) / 180;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)];
}

/** Solar azimuth (degrees from north, clockwise) at lat/lon for daynight/sun.js sunState(ms). */
export function azimuthAt(lat, lon, st) {
  const R = Math.PI / 180, ha = ((st.utcMin + st.eqt + 4 * lon) / 4 - 180) * R, p = lat * R;
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(p) - Math.tan(st.decl) * Math.cos(p));
  return ((az / R + 180) % 360 + 360) % 360;
}

/** How much bigger than life an entity is drawn so it reads at this zoom: its length to at least minPx css px, at
 *  most maxEx times life size (an illustrative symbol size, stated in the layer's legend note). */
export const symbolScale = (lenM, pxPerM, minPx = 4, maxEx = 3) => Math.max(1, Math.min(maxEx, minPx / Math.max(1e-6, lenM * pxPerM)));
