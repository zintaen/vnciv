// Where the street-name plates and QCVN 41 sign posts stand (pure: no DOM, no three.js; the street tiles' worker runs it
// too: detail/tiles.js plan). Split out of world/signs.js, which draws them; see its header for the rules.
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

/** The kit model of a sign (QCVN 41 group, core/roads.js signInfo) or null (not drawn: supplementary plates,
 *  expressway guide boards, codes the kit has no model for). */
export function signModel(s) {
  if (s.code === "P.102") return "sign_noentry";
  if (s.code === "R.122") return "sign_prohibit"; // (Dừng lại: the red octagon drawn on its face, signFace)
  return {
    prohibition: "sign_prohibit",
    "end of prohibition": "sign_prohibit",
    warning: "sign_warn",
    mandatory: "sign_mandatory",
    guide: "sign_indicate",
  }[s.group] || null;
}

/**
 * What is drawn on a sign_prohibit's face (`plates.face` slot): speed limit, turn ban, STOP, no stopping/parking,
 * vehicle bans, or end-of-prohibition. Returns null for models without `plates.face` (`sign_noentry`, `sign_warn`,
 * `sign_mandatory`, `sign_indicate`) so `world/signs.js` keeps its face-budget for textured signs & street plates.
 */
export const signFace = (s) => {
  if (!s?.code) return null;
  if (s.code === "P.127" && s.value) return `#v${s.value}`;
  if (/^P\.12[34]/.test(s.code)) return `#${s.code}`;
  if (s.code === "R.122") return "#stop";
  if (s.code === "P.101" || /^P\.10[346]/.test(s.code) || /^P\.13[01]/.test(s.code) || s.code.startsWith("DP.")) {
    return `#${s.code}${s.value ? `:${s.value}` : ""}`;
  }
  return null;
};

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
  const ok = (x, y) => (
    sp.clear(x, y) >= 0.50
    && !sp.hit(x, y, 0.42)
    && !sp.wet(x, y)
    && !sp.occ?.hit(x, y, 0.25, (k) => k === "street" || k === "statue", 0.05, true)
  );
  // Snap centreline point (cx, cy) onto the fitted carriageway when available so post-fit road shifts never land in asphalt.
  const kerb = (cx, cy, dx, dy, s, fallback, kOffs = [KERB, KERB + 0.5, KERB - 0.4]) => {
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
      if (ok(x, y)) return [x, y];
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
    const model = signModel(s);
    if (!model) continue;
    let q = null, nx = 0, ny = -1;
    if (s.src === 0) { // an OSM node on the road
      const n = sp.road.nearest(s.x, s.y, 10);
      if (!n || n.d - n.hw > 1.5) continue;
      const r = n.row, L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1;
      let dx = (r[n.i + 2] - r[n.i]) / L, dy = (r[n.i + 3] - r[n.i + 1]) / L;
      if (Number.isFinite(s.h) && dx * Math.cos(s.h * deg) + dy * Math.sin(s.h * deg) < 0) {
        dx = -dx; dy = -dy;
      }
      const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t, fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
      for (const back of [0, 2.5, 5.0]) {
        q = kerb(fx - dx * back, fy - dy * back, dx, dy, 1, n.hw, [KERB, KERB + 0.55, KERB - 0.45]);
        if (q) break;
      }
      nx = -dx; ny = -dy;
    } else {
      const dx = Math.cos(s.h * deg), dy = Math.sin(s.h * deg), cx = s.x - dy * 3.5, cy = s.y + dx * 3.5, ban = /^P\.12[34]/.test(s.code);
      const side = ban ? -1 : 1;
      nx = ban ? dx : -dx; ny = ban ? dy : -dy; // faces oncoming driver (`-travelDir`)
      // Upstream direction along the approach is `(nx, ny)`
      for (const back of [0, 2.5, 5.0]) {
        q = kerb(cx + nx * back, cy + ny * back, dx, dy, side, 3, [KERB, KERB + 0.55, KERB + 1.0, KERB - 0.45]);
        if (q) break;
      }
    }
    if (!q) continue;
    // Deduplicate overlapping sign posts at the same kerb spot; shift distinct signs slightly upstream when clear
    const hit = nearSign(q[0], q[1], 1.4);
    if (hit) {
      if (hit.code === s.code && Math.abs(Math.cos(hit.yaw - yawOf(nx, ny))) > 0.7) continue;
      let shifted = null;
      for (const dShift of [2.2, -2.2, 4.0]) {
        const sx = q[0] + nx * dShift, sy = q[1] + ny * dShift;
        if (ok(sx, sy) && !nearSign(sx, sy, 1.4)) { shifted = [sx, sy]; break; }
      }
      if (!shifted) continue;
      q = shifted;
    }
    const spot = { kind: "sign", model, x: q[0], y: q[1], yaw: yawOf(nx, ny), face: signFace(s), code: s.code, hasPost: true, src: s.src };
    out.push(spot);
    addSignToGrid(spot);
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
