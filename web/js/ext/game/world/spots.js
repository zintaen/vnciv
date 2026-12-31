// Where the street-name plates and QCVN 41 sign posts stand (pure: no DOM, no three.js; the street tiles' worker runs it
// too: detail/tiles.js plan). Split out of world/signs.js, which draws them; see its header for the rules.
import { aside } from "../../../core/streetplan.js";
import { ROAD, plateOf, signDoc, signOf } from "../../../core/signs.js";
import { POST_R, rootedKey } from "./place.js";
const KERB = 1.15; // m past the carriageway's edge (keeps plate/sign well inside sidewalk, never on asphalt)
export const deg = Math.PI / 180;
/** three.js yaw of a +z-facing model whose front looks along map direction (nx, ny) (x east, y north). */
export const yawOf = (nx, ny) => Math.atan2(nx, -ny);

/** True iff OSM node `nodeIdx` joins >= 2 distinct named drivable streets (cls <= 4), rejecting mid-block driveway/footway nodes. */
export function isRealJunction(core, nodeIdx) {
  const node = core?.nodes?.[nodeIdx];
  if (!node?.e?.length) return false;
  const names = new Set();
  for (const id of node.e) {
    const e = core.edges[id];
    if (e && e.cls <= 4 && e.name) names.add(e.name);
    if (names.size >= 2) return true;
  }
  return false;
}

/** What stands on one post, in the order of Article 18 (prohibition, mandatory, warning, guide), at most three with their plates. */
export const onPost = (codes) => codes.map((c, i) => [c, i]).sort(([[a], i], [[b], j]) => RANK(a) - RANK(b) || i - j).map(([c]) => c);
const RANK = (c) => ["P", "DP", "R", "W", "I", "IE"].indexOf(c.split(".")[0]) + 1 || 9;
/** The code as the table writes it, or null: what it does not hold is counted as missing and never drawn as another sign.
 *  A pedestrian crossing noted without its letter takes the walker who heads for the carriageway (p. 152): left of the road
 *  the figure walks to the viewer's right. The chevrons of figure 34 (page 73): black on yellow is IE.469's plate, white on red H.34b. */
export const codeOf = (code, left = false) => { const c = code === "I.423" ? (left ? "I.423a" : "I.423b") : code === "H.34a:left" ? "IE.469b" : code === "H.34a:right" ? "IE.469a" : code === "H.34b:right" ? "H.34b1" : code === "H.34b:left" ? "H.34b2" : code; return !signDoc() || signOf(c)?.w ? c : null; };
/** The road's type for a sign's size: expressway, street in a town (houses round it), open road or narrow road. */
export function roadType(sp, x, y, cls) {
  if (cls === 0) return ROAD.fast;
  let n = 0; for (let i = 0; i < 12 && n < 3; i++) { const a = (i * Math.PI) / 6, r = i % 2 ? 16 : 32; if (sp.hit(x + r * Math.cos(a), y + r * Math.sin(a), 3)) n++; }
  return n > 2 ? ROAD.town : cls >= 5 ? ROAD.narrow : ROAD.open; // ponytail: houses within 32 m stand for the built-up area; its own signs (R.420) once they are mapped
}
/** Half the widest plate's width (m) of these codes. */
export const halfOf = (codes, road) => Math.max(0.35, ...codes.map(([c]) => (plateOf(c, road)?.w || 0) / 2));
/** How far a post stands off the carriageway: the plate's edge 0.5 to 1.7 m from it (Article 18). */
export const offsets = (half) => { const lo = half + 0.5; return [Math.max(KERB, lo), Math.max(KERB, lo) + 0.55, lo, lo + 1.1]; };

/** Find the real junction node nearest (x, y) within maxD (m). */
function nearestJunctionNode(core, x, y, maxD = 10) {
  let bestV = null, bestD = maxD;
  const nodes = core?.nodes || [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (Math.abs(n.x - x) >= bestD || Math.abs(n.y - y) >= bestD) continue;
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < bestD && isRealJunction(core, i)) { bestD = d; bestV = i; }
  }
  return bestV;
}

/**
 * Where the plates and signs stand. core: decodeRoads(...) of the scene; sp: core/space createSpace over the fitted
 * roads (sp.road: carriageways with their drawn half-widths). → [{kind "plate" | "sign", model, x, y, yaw, face, code?, hasPost?, src}].
 * Plates appear ONLY at real intersections (isRealJunction >= 2 named cls<=4 streets) on one corner post stacking all crossing street names.
 */
export function signSpots(core, sp) {
  const out = [];
  const ok = (x, y, half = 0.35) => (
    (sp.posts || sp.clear)(x, y) >= Math.max(0.5, half + 0.45)
    && !sp.hit(x, y, Math.max(0.42, half + 0.05))
    && !sp.wet(x, y)
    && !sp.occ?.hit(x, y, Math.max(half + 0.05, POST_R), (k) => rootedKey(k) || k === "heads" || k === "things" || k === "statue" || k === "parked" || k === "portals", 0.05, true)
  );
  // Snap centreline point (cx, cy) onto the fitted carriageway when available so post-fit road shifts never land in asphalt.
  const kerb = (cx, cy, dx, dy, s, fallback, kOffs = [KERB, KERB + 0.5, KERB - 0.4], half = 0) => {
    const n = sp.road.nearest(cx, cy, 8);
    let ax = cx, ay = cy, hw = fallback;
    if (n && n.d - n.hw < 3.0) {
      hw = n.hw;
      const r = n.row;
      const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t;
      const fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
      const sx = r[n.i + 2] - r[n.i], sy = r[n.i + 3] - r[n.i + 1], sL = Math.hypot(sx, sy) || 1;
      if (Math.abs((sx * dx + sy * dy) / sL) > 0.65) { ax = fx; ay = fy; }
    }
    for (const k of kOffs) {
      const o = s * (hw + k), x = ax + dy * o, y = ay - dx * o;
      if (ok(x, y, half)) return [x, y];
    }
    return null;
  };

  const seenNodes = new Set();
  for (const p of core.plates || []) {
    const dx = Math.cos(p.h * deg), dy = Math.sin(p.h * deg), cx = p.x - dy * 6, cy = p.y + dx * 6; // (back to the centre line)
    const v = nearestJunctionNode(core, cx - dx * 7, cy - dy * 7, 10);
    if (v === null || seenNodes.has(v)) continue;
    seenNodes.add(v);
    let q = kerb(cx, cy, dx, dy, 1, 2.5);
    if (!q) {
      for (const [stepBack, side] of [[2.5, 1], [0, -1], [2.5, -1], [5.0, 1]]) {
        q = kerb(cx + dx * stepBack, cy + dy * stepBack, dx, dy, side, 2.5, [KERB, KERB + 0.6, KERB - 0.45]);
        if (q) break;
      }
    }
    if (!q) continue;
    const node = core.nodes[v];
    const names = [[p.name, dx, dy], ...crossing(core, node.x, node.y, p.name)].slice(0, 3);
    names.forEach(([name, ex, ey], lift) => {
      const model = name.length > 24 ? "sign_post_plate" : "sign_street", yaw = yawOf(ex, ey);
      out.push(
        { kind: "plate", model, x: q[0], y: q[1], yaw, face: name, lift, hasPost: lift === 0, src: 0 },
        { kind: "plate", model, x: q[0], y: q[1], yaw: yaw + Math.PI, face: name, lift, hasPost: false, src: 0 },
      );
    });
  }

  const CELL = 8, signGrid = new Map();
  const nearSign = (x, y, minD = 1.4, pred = null) => {
    const gx0 = Math.floor((x - minD) / CELL), gx1 = Math.floor((x + minD) / CELL);
    const gy0 = Math.floor((y - minD) / CELL), gy1 = Math.floor((y + minD) / CELL);
    const m2 = minD * minD;
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const b = signGrid.get(`${gx},${gy}`);
      if (!b) continue;
      for (let i = 0; i < b.length; i++) {
        const o = b[i];
        const ddx = o.x - x, ddy = o.y - y;
        if (ddx * ddx + ddy * ddy < m2 && (!pred || pred(o))) return o;
      }
    }
    return null;
  };
  const addSignToGrid = (spot) => {
    const k = `${Math.floor(spot.x / CELL)},${Math.floor(spot.y / CELL)}`;
    let b = signGrid.get(k);
    if (!b) signGrid.set(k, (b = []));
    b.push(spot);
  };

  for (const s of core.signs || []) {
    const code = codeOf(s.code);
    if (!code || /^S\./.test(code)) continue; // (an additional plate alone says nothing)
    const codes = [[code, s.value]], nr = sp.road.nearest(s.x, s.y, 12), road = roadType(sp, s.x, s.y, nr?.row[0]), half = halfOf(codes, road), off = offsets(half);
    let q = null, nx = 0, ny = -1;
    if (s.src === 0) { // an OSM node on the road
      const n = nr;
      if (!n || n.d > 10 || n.d - n.hw > 1.5) continue;
      const r = n.row, L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1;
      let dx = (r[n.i + 2] - r[n.i]) / L, dy = (r[n.i + 3] - r[n.i + 1]) / L;
      if (Number.isFinite(s.h) && dx * Math.cos(s.h * deg) + dy * Math.sin(s.h * deg) < 0) {
        dx = -dx; dy = -dy;
      }
      const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t, fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
      for (const back of [0, 2.5, 5.0]) {
        q = kerb(fx - dx * back, fy - dy * back, dx, dy, 1, n.hw, off, half);
        if (q) break;
      }
      nx = -dx; ny = -dy;
    } else {
      const dx = Math.cos(s.h * deg), dy = Math.sin(s.h * deg), cx = s.x - dy * 3.5, cy = s.y + dx * 3.5, ban = /^P\.12[34]/.test(s.code);
      const side = ban ? -1 : 1;
      nx = ban ? dx : -dx; ny = ban ? dy : -dy; // faces oncoming driver (`-travelDir`)
      // Upstream direction along the approach is `(nx, ny)`
      for (const back of [0, 2.5, 5.0]) {
        q = kerb(cx + nx * back, cy + ny * back, dx, dy, side, 3, off, half);
        if (q) break;
      }
    }
    if (!q) continue;
    const yaw = yawOf(nx, ny), hit = nearSign(q[0], q[1], 2 * half + 0.7);
    if (hit) { // two signs at one place: on one post when they face the same way (Article 18: up to three), else a step upstream
      const same = Math.cos(hit.yaw - yaw) > 0.94;
      if (Math.abs(Math.cos(hit.yaw - yaw)) > 0.7 && hit.codes.some(([c]) => c === code)) continue;
      if (same && hit.codes.length < 3) { hit.codes = onPost([...hit.codes, ...codes]); hit.src = Math.min(hit.src, s.src); hit.code = hit.codes[0][0]; continue; }
      let shifted = null;
      for (const dShift of [2.2, -2.2, 4.0]) {
        const sx = q[0] + nx * dShift, sy = q[1] + ny * dShift;
        if (ok(sx, sy, half) && !nearSign(sx, sy, 2 * half + 0.7)) { shifted = [sx, sy]; break; }
      }
      if (!shifted) continue;
      q = shifted;
    }
    const spot = { kind: "sign", codes, code, road, x: q[0], y: q[1], yaw, hasPost: true, src: s.src, ...(code !== s.code && { derived: s.code }) };
    out.push(spot);
    addSignToGrid(spot);
  }
  // a name plate has no mapped place of its own: where a sign or another plate's post stands in it, its post (with all its plates) steps aside
  const posts = new Map(), near = 2 * POST_R; for (const p of out) if (p.kind === "plate") { const k = `${p.x},${p.y}`; (posts.get(k) || posts.set(k, []).get(k)).push(p); }
  for (const all of posts.values()) {
    const [{ x, y }] = all, busy = (u, v) => !!nearSign(u, v, near), free = (u, v) => (ok(u, v, 0.05) ? 1 : -1);
    if (busy(x, y)) { const q = aside(free, x, y, 0.3, undefined, 3, busy) || aside(free, x, y, 0.3, undefined, 9, busy); if (q) for (const p of all) [p.x, p.y] = q; }
    addSignToGrid(all[0]);
  }
  return out;
}

/** The other named drivable streets at the junction node nearest (x, y) (within 10 m): [[name, dx, dy]], one each, not `own`. */
export function crossing(core, x, y, own) {
  const v = nearestJunctionNode(core, x, y, 10);
  if (v === null) return [];
  const out = [], seen = new Set([own]);
  for (const id of core.nodes[v].e) {
    const e = core.edges[id];
    if (!e.name || e.cls > 4 || seen.has(e.name)) continue;
    seen.add(e.name);
    const P = e.pts, at = e.a === v, i = at ? 0 : P.length - 2, j = at ? 2 : P.length - 4, L = Math.hypot(P[j] - P[i], P[j + 1] - P[i + 1]) || 1;
    out.push([e.name, (P[j] - P[i]) / L, (P[j + 1] - P[i + 1]) / L]);
  }
  return out;
}
