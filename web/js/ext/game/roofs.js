// Polygon-clipped pitched roofs (adapted from OpenGeoWorld apps/web/src/roofs.js, MIT License,
// Copyright (c) 2026 Urban Geo Analytics and OpenGeoWorld contributors).
// Pure JS (no DOM or WebGL), coordinates in local map metres [east, north].
// A roof is the lower envelope of linear planes height(p) = eaves + min_k f_k(p),
// each face clipped by half-planes f_k - f_j <= 0 so ridges are crisp and walls flush via wallTop().

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Signed area of a 2D polygon ring [[e, n], ...] (positive = counter-clockwise). */
export function polygonArea(r) {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Counter-clockwise convex hull of 2D points [[e, n], ...] (Andrew's monotone chain). */
export function convexHull(points) {
  if (!points || points.length <= 1) return points ? points.map((p) => [p[0], p[1]]) : [];
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const pts = [];
  for (const p of sorted) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-9) pts.push(p);
  }
  if (pts.length <= 2) return pts.map((p) => [p[0], p[1]]);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Minimum-area oriented bounding box: { o (centre), u (long axis), v (short axis), L, W, area, hullArea } with L >= W. */
export function orientedBox(ring) {
  const hull = convexHull(ring);
  if (hull.length < 3) return null;
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const e = sub(hull[(i + 1) % hull.length], hull[i]);
    const len = Math.hypot(e[0], e[1]);
    if (len < 1e-6) continue;
    const u = [e[0] / len, e[1] / len], v = [-u[1], u[0]];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of hull) {
      const x = dot(p, u), y = dot(p, v);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area) best = { area, u, v, x0, x1, y0, y1 };
  }
  if (!best) return null;
  let { u, v, x0, x1, y0, y1 } = best;
  if (x1 - x0 < y1 - y0) {
    [u, v] = [v, [-u[0], -u[1]]];
    [x0, x1, y0, y1] = [y0, y1, -x1, -x0];
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return {
    o: [u[0] * cx + v[0] * cy, u[1] * cx + v[1] * cy],
    u,
    v,
    L: x1 - x0,
    W: y1 - y0,
    area: best.area,
    hullArea: Math.abs(polygonArea(hull)),
    hull,
  };
}

const cleanPoly = (raw) => {
  const clean = [];
  for (const p of raw) {
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-6) clean.push(p);
  }
  if (clean.length > 1 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) <= 1e-6) clean.pop();
  // Remove 180-degree collinear hairpin spikes created when a cut line grazes a concave vertex
  let changed = true;
  while (changed && clean.length >= 3) {
    changed = false;
    for (let i = 0; i < clean.length; i++) {
      const a = clean[(i - 1 + clean.length) % clean.length], b = clean[i], c = clean[(i + 1) % clean.length];
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
      const ul = Math.hypot(ux, uy), vl = Math.hypot(vx, vy);
      if (ul < 1e-6 || vl < 1e-6) { clean.splice(i, 1); changed = true; break; }
      const cr = Math.abs(ux * vy - uy * vx) / (ul * vl);
      const dt = (ux * vx + uy * vy) / (ul * vl);
      if (cr < 1e-6 && dt < -0.999999) { clean.splice(i, 1); changed = true; break; }
    }
  }
  return clean;
};

const splitPinched = (poly) => {
  const stack = [poly], out = [];
  while (stack.length) {
    const cur = cleanPoly(stack.pop());
    if (cur.length < 3) continue;
    let split = false;
    for (let i = 0; i < cur.length && !split; i++) {
      for (let j = i + 1; j < cur.length; j++) {
        if (Math.hypot(cur[i][0] - cur[j][0], cur[i][1] - cur[j][1]) <= 1e-6) {
          stack.push(cur.slice(i, j), [...cur.slice(j), ...cur.slice(0, i)]);
          split = true;
          break;
        }
      }
    }
    if (!split && Math.abs(polygonArea(cur)) > 1e-4) out.push(cur);
  }
  return out;
};

/** Clip a polygon by the half-plane f(p) <= 0 (f linear: { a, b, c } -> a*e + b*n + c). */
export function clipHalf(poly, f) {
  if (!poly || poly.length < 3) return [];
  const val = (p) => f.a * p[0] + f.b * p[1] + f.c;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const vp = val(p), vq = val(q);
    if (vp <= 1e-9) out.push(p);
    if ((vp <= 1e-9) !== (vq <= 1e-9)) {
      const denom = vp - vq;
      if (Math.abs(denom) > 1e-12) {
        const t = vp / denom;
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return cleanPoly(out);
}

/** Multi-component half-plane clipper for non-convex polygons; avoids zero-width bridges and pinched loops. */
function clipHalfLoops(poly, f) {
  if (!poly || poly.length < 3) return [];
  const fnLen = Math.hypot(f.a, f.b);
  if (fnLen < 1e-12) return f.c <= 1e-9 ? [poly] : [];
  const val = (p) => f.a * p[0] + f.b * p[1] + f.c;
  const vs = poly.map(val);
  let anyIn = false, anyOut = false;
  for (const v of vs) { if (v < -1e-8) anyIn = true; if (v > 1e-8) anyOut = true; }
  if (!anyIn) return [];
  if (!anyOut) return [poly];

  const n = poly.length, chains = [];
  const dirX = -f.b / fnLen, dirY = f.a / fnLen;
  const proj = (p) => p[0] * dirX + p[1] * dirY;
  let start = -1;
  for (let i = 0; i < n; i++) if (vs[i] >= -1e-8) { start = i; break; }
  let cur = null;
  for (let step = 0; step < n; step++) {
    const i = (start + step) % n, j = (i + 1) % n;
    const vi = vs[i], vj = vs[j];
    const inI = vi < -1e-8, inJ = vj < -1e-8;
    if (!inI && inJ) {
      const t = vi / (vi - vj);
      const pt = [poly[i][0] + t * (poly[j][0] - poly[i][0]), poly[i][1] + t * (poly[j][1] - poly[i][1])];
      cur = { pts: [pt], sEntry: proj(pt) };
    }
    if (inJ) cur.pts.push(poly[j]);
    if (inI && !inJ) {
      const t = vi / (vi - vj);
      const pt = [poly[i][0] + t * (poly[j][0] - poly[i][0]), poly[i][1] + t * (poly[j][1] - poly[i][1])];
      cur.pts.push(pt);
      cur.sExit = proj(pt);
      chains.push(cur);
      cur = null;
    }
  }
  if (!chains.length) return [];
  if (chains.length === 1) return splitPinched(chains[0].pts);

  const events = [
    ...chains.map((c, idx) => ({ idx, type: "entry", s: c.sEntry })),
    ...chains.map((c, idx) => ({ idx, type: "exit", s: c.sExit })),
  ].sort((a, b) => a.s - b.s || (a.type === "exit" ? -1 : 1));
  const nextChain = new Array(chains.length).fill(-1);
  for (let k = 0; k + 1 < events.length; k += 2) {
    const a = events[k], b = events[k + 1];
    if (a.type === "exit" && b.type === "entry") nextChain[a.idx] = b.idx;
    else if (b.type === "exit" && a.type === "entry") nextChain[b.idx] = a.idx;
    else return chains.flatMap((c) => splitPinched(c.pts));
  }
  const used = new Array(chains.length).fill(false), out = [];
  for (let i = 0; i < chains.length; i++) {
    if (used[i]) continue;
    const raw = [];
    let k = i;
    while (k >= 0 && !used[k]) { used[k] = true; raw.push(...chains[k].pts); k = nextChain[k]; }
    out.push(...splitPinched(raw));
  }
  return out;
}

const lin = (a, b, c) => ({ a, b, c });
const evalF = (f, p) => f.a * p[0] + f.b * p[1] + f.c;
/** Linear function = s * (signed distance from the line through p0 with inward unit normal n). */
const distFn = (n, p0, s) => lin(n[0] * s, n[1] * s, -dot(n, p0) * s);

/**
 * Decide and build the polygon-clipped roof of one building footprint.
 * outer: CCW ring [[e, n], ...]; holes: inner rings; shape: "flat" | "gabled" | "hipped" | "pyramidal" | "skillion" | "auto";
 * rise: roof height above the eaves (m, <= 0 except -1 = auto plausible pitch); minFill: minimum area/OBB ratio for non-convex shapes;
 * across: gabled ridge across the long side (roof:orientation=across) instead of along it; maxRise: cap in metres.
 * Returns { kind, rise, fns, faces: [{ poly, fn }], heightAt(p), wallTop(p0, p1) -> [[t, h], ...] }.
 */
export function makeRoof(outer, holes = [], shape = "auto", rise = -1, minFill = 0.55, across = false, maxRise = 12) {
  const flat = (kind = "flat") => ({
    kind,
    rise: 0,
    fns: [],
    faces: [{ poly: outer, fn: null, holes: holes || [] }],
    heightAt: () => 0,
    wallTop: () => [[0, 0], [1, 0]],
  });
  if (!outer || outer.length < 3 || shape === "flat" || (holes && holes.length) || !(rise > 0.15 || rise < 0)) return flat();

  const ring = polygonArea(outer) < 0 ? [...outer].reverse() : outer;
  const box = orientedBox(ring);
  if (!box || box.W < 2.5 || box.hullArea < 1e-6) return flat();
  if (rise < 0) rise = Math.min(4, box.W * 0.35);

  const area = Math.abs(polygonArea(ring));
  const convex = area / box.hullArea > 0.99;
  const rectish = area / box.area > minFill;
  if (!convex && !rectish) return flat();
  rise = Math.min(rise, box.W * (maxRise > 12 ? 0.75 : 0.7), maxRise);

  let kind = shape;
  if (kind === "auto") kind = box.L / box.W >= 1.8 ? "gabled" : "hipped";
  if (kind === "pyramidal") kind = "hipped";
  if (!["gabled", "hipped", "skillion"].includes(kind)) kind = "hipped";

  const { o, u, v, L, W } = box;
  const vNeg = [-v[0], -v[1]], uNeg = [-u[0], -u[1]];
  const at = (x, y) => [o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y];

  let fns;
  if (kind === "skillion") {
    fns = [distFn(v, at(0, -W / 2), rise / W)];
  } else if (kind === "gabled" && across) {
    const s = rise / (L / 2);
    fns = [distFn(u, at(-L / 2, 0), s), distFn(uNeg, at(L / 2, 0), s)];
  } else if (kind === "gabled") {
    const s = rise / (W / 2);
    fns = [distFn(v, at(0, -W / 2), s), distFn(vNeg, at(0, W / 2), s)];
  } else if (convex) {
    const hull = box.hull;
    fns = [];
    for (let i = 0; i < hull.length; i++) {
      const p = hull[i], q = hull[(i + 1) % hull.length];
      const e = sub(q, p), len = Math.hypot(e[0], e[1]);
      if (len < 0.3) continue;
      fns.push(distFn([-e[1] / len, e[0] / len], p, 1));
    }
    if (fns.length < 3) {
      fns = [distFn(v, at(0, -W / 2), 1), distFn(vNeg, at(0, W / 2), 1), distFn(u, at(-L / 2, 0), 1), distFn(uNeg, at(L / 2, 0), 1)];
    }
  } else {
    fns = [distFn(v, at(0, -W / 2), 1), distFn(vNeg, at(0, W / 2), 1), distFn(u, at(-L / 2, 0), 1), distFn(uNeg, at(L / 2, 0), 1)];
  }

  let faces = [];
  if (convex) {
    for (let k = 0; k < fns.length; k++) {
      let poly = ring;
      for (let j = 0; j < fns.length && poly.length >= 3; j++) {
        if (j === k) continue;
        poly = clipHalf(poly, lin(fns[k].a - fns[j].a, fns[k].b - fns[j].b, fns[k].c - fns[j].c));
      }
      if (poly.length >= 3 && Math.abs(polygonArea(poly)) > 0.05) faces.push({ poly, fn: fns[k] });
    }
  } else {
    for (let k = 0; k < fns.length; k++) {
      let polys = [ring];
      for (let j = 0; j < fns.length && polys.length; j++) {
        if (j === k) continue;
        const half = lin(fns[k].a - fns[j].a, fns[k].b - fns[j].b, fns[k].c - fns[j].c);
        polys = polys.flatMap((p) => clipHalfLoops(p, half));
      }
      for (const poly of polys) {
        if (poly.length >= 3 && Math.abs(polygonArea(poly)) > 0.05) faces.push({ poly, fn: fns[k] });
      }
    }
  }
  if (!faces.length) return flat();

  if (kind === "hipped") {
    let top = 0;
    for (const f of faces) for (const p of f.poly) top = Math.max(top, evalF(f.fn, p));
    if (top < 0.1) return flat();
    const s = rise / top;
    fns = fns.map((f) => lin(f.a * s, f.b * s, f.c * s));
    faces = faces.map((f) => ({ poly: f.poly, fn: lin(f.fn.a * s, f.fn.b * s, f.fn.c * s) }));
  }

  const heightAt = (p) => {
    let best = Infinity;
    for (let i = 0; i < fns.length; i++) {
      const f = fns[i], v = f.a * p[0] + f.b * p[1] + f.c;
      if (v < best) best = v;
    }
    return best > 0 ? best : 0;
  };
  const wallTop = (p0, p1) => {
    const ts = [0, 1];
    for (let i = 0; i < fns.length; i++) {
      const fi = fns[i];
      for (let j = i + 1; j < fns.length; j++) {
        const fj = fns[j];
        const a0 = fi.a * p0[0] + fi.b * p0[1] + fi.c - (fj.a * p0[0] + fj.b * p0[1] + fj.c);
        const a1 = fi.a * p1[0] + fi.b * p1[1] + fi.c - (fj.a * p1[0] + fj.b * p1[1] + fj.c);
        if ((a0 > 0) !== (a1 > 0) && Math.abs(a0 - a1) > 1e-9) {
          const t = a0 / (a0 - a1);
          if (t > 1e-4 && t < 1 - 1e-4) ts.push(t);
        }
      }
    }
    if (ts.length > 2) ts.sort((a, b) => a - b);
    const dedup = [ts[0]];
    for (let i = 1; i < ts.length; i++) {
      if (ts[i] - dedup[dedup.length - 1] > 1e-4) dedup.push(ts[i]);
    }
    if (dedup[dedup.length - 1] < 1) dedup[dedup.length - 1] = 1;
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const out = new Array(dedup.length);
    for (let k = 0; k < dedup.length; k++) {
      const t = dedup[k], x = p0[0] + t * dx, y = p0[1] + t * dy;
      let best = Infinity;
      for (let i = 0; i < fns.length; i++) {
        const f = fns[i], v = f.a * x + f.b * y + f.c;
        if (v < best) best = v;
      }
      out[k] = [t, best > 0 ? best : 0];
    }
    return out;
  };

  return { kind, rise, fns, faces, heightAt, wallTop };
}
