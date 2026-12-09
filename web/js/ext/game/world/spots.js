// Where the street-name plates and QCVN 41 sign posts stand (pure: no DOM, no three.js; the street tiles' worker runs it
// too: detail/tiles.js plan). Split out of world/signs.js, which draws them; see its header for the rules.
const KERB = 1.0; // m past the carriageway's edge (the sidewalk band starts 0.35 m out)
export const deg = Math.PI / 180;
/** three.js yaw of a +z-facing model whose front looks along map direction (nx, ny) (x east, y north). */
export const yawOf = (nx, ny) => Math.atan2(nx, -ny);

/** The kit model of a sign (QCVN 41 group, core/roads.js signInfo) or null (not drawn: supplementary plates, ends of
 *  prohibition, expressway guide boards, codes the kit has no model for). */
export function signModel(s) {
  if (s.code === "P.102") return "sign_noentry";
  if (s.code === "R.122") return "sign_prohibit"; // (Dừng lại: the red octagon drawn on its face, signFace)
  return { prohibition: "sign_prohibit", warning: "sign_warn", mandatory: "sign_mandatory", guide: "sign_indicate" }[s.group] || null;
}
/** What is drawn on a sign's face: a speed limit, a turn ban (else nothing: the model's own figure). */
export const signFace = (s) => (s.code === "P.127" && s.value ? `#v${s.value}` : /^P\.12[34]/.test(s.code) ? `#${s.code}` : s.code === "R.122" ? "#stop" : null);

/**
 * Where the plates and signs stand. core: decodeRoads(...) of the scene; sp: core/space createSpace over the fitted
 * roads (sp.road: carriageways with their drawn half-widths). → [{kind "plate" | "sign", model, x, y, yaw, face, code?, src
 * (core_roads.py sign_src: 0 OSM, 1 OSM data at an illustrative spot, 2 law, 3 an OSM control node's approach; a plate 0)}].
 * A plate: builder point 6 m right of its street's centre line → just past that street's kerb; two boards (yaw, yaw +
 * π) across the street. A sign by a road end (P.102, P.127, P.104: on the right of whoever enters there) faces them; a
* (also R.122, W.208 and I.407a, src 3 and 1, the same way) a
 * turn ban (P.123a/b, P.124a: 8 m before the junction, the builder's side is the approaching driver's left) moves to
 * their right and faces them; an OSM-tagged sign node (on the centre line, no heading) goes to the kerb on the right of
 * the nearest carriageway's direction, facing its traffic.
 */
export function signSpots(core, sp) {
  const out = [];
  const ok = (x, y) => sp.clear(x, y) >= 0.3 && !sp.hit(x, y, 0.35) && !sp.wet(x, y);
  // the kerb on side s (+1 right of direction (dx, dy)) of the carriageway through centre point (cx, cy)
  const kerb = (cx, cy, dx, dy, s, fallback) => {
    const n = sp.road.nearest(cx, cy, 6), hw = n && n.d - n.hw < 1.5 ? n.hw : fallback;
    for (const k of [KERB, KERB + 0.6, KERB - 0.5]) { const o = s * (hw + k), x = cx + dy * o, y = cy - dx * o; if (ok(x, y)) return [x, y]; }
    return null;
  };
  for (const p of core.plates || []) {
    const dx = Math.cos(p.h * deg), dy = Math.sin(p.h * deg), cx = p.x - dy * 6, cy = p.y + dx * 6; // (back to the centre line)
    const q = kerb(cx, cy, dx, dy, 1, 2.5);
    if (!q) continue;
    // the junction's other streets (the builder's plate is 7 m out along its street from the node): their names on the
    // same post, one board above another, each across its own street (a T-junction or crossroads names every way)
    const names = [[p.name, dx, dy], ...crossing(core, cx - dx * 7, cy - dy * 7, p.name)];
    names.forEach(([name, ex, ey], lift) => {
      const model = name.length > 24 ? "sign_post_plate" : "sign_street", yaw = yawOf(ex, ey);
      out.push({ kind: "plate", model, x: q[0], y: q[1], yaw, face: name, lift, src: 0 }, { kind: "plate", model, x: q[0], y: q[1], yaw: yaw + Math.PI, face: name, lift, src: 0 });
    });
  }
  for (const s of core.signs || []) {
    const model = signModel(s);
    if (!model) continue;
    let q, nx, ny;
    if (s.src === 0) { // an OSM node on the road
      const n = sp.road.nearest(s.x, s.y, 10);
      if (!n || n.d - n.hw > 1) continue;
      const r = n.row, L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1, dx = (r[n.i + 2] - r[n.i]) / L, dy = (r[n.i + 3] - r[n.i + 1]) / L;
      const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t, fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
      q = kerb(fx, fy, dx, dy, 1, n.hw); nx = -dx; ny = -dy;
    } else {
      const dx = Math.cos(s.h * deg), dy = Math.sin(s.h * deg), cx = s.x - dy * 3.5, cy = s.y + dx * 3.5, ban = /^P\.12[34]/.test(s.code);
      q = kerb(cx, cy, dx, dy, ban ? -1 : 1, 3); nx = ban ? dx : -dx; ny = ban ? dy : -dy;
    }
    if (q) out.push({ kind: "sign", model, x: q[0], y: q[1], yaw: yawOf(nx, ny), face: signFace(s), code: s.code, src: s.src });
  }
  return out;
}

/** The other named streets at the junction node nearest (x, y) (within 4 m): [[name, dx, dy (its way out of the node)]],
 *  one each, not `own`'s, footways aside. */
export function crossing(core, x, y, own) {
  let v = null, bd = 4;
  core.nodes.forEach((n, i) => { const d = Math.abs(n.x - x) < bd && Math.abs(n.y - y) < bd ? Math.hypot(n.x - x, n.y - y) : Infinity; if (d < bd && n.e.length >= 3) { bd = d; v = i; } });
  if (v === null) return [];
  const out = [], seen = new Set([own]);
  for (const id of core.nodes[v].e) {
    const e = core.edges[id];
    if (!e.name || e.cls === 7 || seen.has(e.name)) continue;
    seen.add(e.name);
    const P = e.pts, at = e.a === v, i = at ? 0 : P.length - 2, j = at ? 2 : P.length - 4, L = Math.hypot(P[j] - P[i], P[j + 1] - P[i + 1]) || 1;
    out.push([e.name, (P[j] - P[i]) / L, (P[j + 1] - P[i + 1]) / L]);
  }
  return out;
}

