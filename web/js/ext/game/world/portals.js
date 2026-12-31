// The mouths of the long tunnels (web/data/game/portals.json): the street tiles leave the tunnels themselves out, and the road ended at a wall of earth. One plain frame of concrete for all of them, and the
// inside of it in one pane (world/holes.js): assumed, no portal of them is measured. The place and the way in are the map's. Pure JS (no three.js).
const OUT = 3.5, BACK = 4, POST = 1.2, LINTEL = 1.6, WING = 5, DARK = 0.5; // m: how far it stands out of the hill, and goes back into it; its posts' width; the beam's height; the wings' length; how far before the road's end the pane is
export const CLEAR = { road: 5.5 };
const STONE = [0.52, 0.51, 0.48];

/** rows → [{x, y, deg, rail, v: half the width of what runs in there, own: is it this tile's}]: carriageways that run together (under 0.3 m between them) are one mouth. Another tile's stay apart. */
const lie = (A, B) => { const a = (A.deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = B.x - A.x, dy = B.y - A.y; return A.rail || B.rail || Math.abs(dx * c + dy * s) > 20 || Math.cos(((B.deg - A.deg) * Math.PI) / 180) < 0.8 ? null : dy * c - dx * s; }; // (m to the left of A, null: not beside it)
const gather = (rows, half) => { const out = [];
  for (const [x, y, deg, rail] of rows) { let m = { x, y, deg, rail, v: half(x, y, !!rail, true), own: half(x, y, !!rail) != null }; if (m.v == null) continue;
    for (let i = 0; i < out.length; i++) { const o = out[i], l = o.own === m.own ? lie(o, m) : null; if (l == null || Math.abs(l) - o.v - m.v > 0.3) continue;
      const L = Math.max(o.v, l + m.v), R = Math.min(-o.v, l - m.v), k = (L + R) / 2, a = (o.deg * Math.PI) / 180; m = { ...o, x: o.x - k * Math.sin(a), y: o.y + k * Math.cos(a), v: (L - R) / 2 }; out.splice(i, 1); i = -1; }
    out.push(m); }
  return out; };
/** The side q (1: left) of the mouth m, whose opening is w wide to there: {w: how far it is open, post: its post's width, wing}. Another road's mouth close beside it takes the room: no wing across its road,
 *  then one post for both, a thin wall on a median too narrow for that, and nothing between two that touch. */
const sideOf = (all, m, q, w) => { let gap = 99; for (const o of all) { const l = o === m ? null : lie(m, o); if (l != null && l * q > 1) gap = Math.min(gap, l * q - w - o.v - 0.5); }
  return gap < 0.25 ? (gap > -0.7 ? { w: w - 0.45, post: (gap + 0.9) / 2 } : { w: w + gap / 2, post: 0 }) : { w, post: Math.min(POST, gap / 2), wing: gap > POST + WING }; };

/** rows [x, y, way in (degrees from +x), 1 a railway's] → {frame, holes}, each {position, color, uv, index}, or null where none finds its road. half(x, y, rail): half the width of what runs in there, null: nothing drawn there; z(x, y): its height. */
export function portals(rows, half, z) {
  const position = [], color = [], uv = [], index = [], H = { position: [], color: [], uv: [], index: [] }, all = gather(rows, half);
  for (const m of all) {
    if (!m.own) continue; const { x, y, deg, rail } = m, w = m.v + 0.5, h = CLEAR.road, a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), g = z(x - c, y - s), E = rail ? null : [1, -1].map((q) => sideOf(all, m, q, w));
    { const u0 = rail ? -0.2 : -0.5, u1 = rail ? 6.3 : h, l1 = rail ? 2.7 : E[0].w, l2 = rail ? 2.7 : E[1].w, b = rail ? 0.28 : DARK, o = H.position.length / 3; for (const [l, u] of [[l1, u0], [-l2, u0], [-l2, u1], [l1, u1]]) { H.position.push(x - b * c - l * s, g + u, -(y - b * s + l * c)); H.color.push(rail ? 1 : 0, w / 20, 0); H.uv.push(l, u); } H.index.push(o, o + 1, o + 2, o, o + 2, o + 3); } // (the pane its inside is seen in: world/holes.js)
    if (rail) continue; // (a railway's mouth is a model, world/railworks_parts.js)
    // (a face by its corners [in, across to the left, up], counter-clockwise from where it is seen; its colours)
    const face = (P, C) => { const o = position.length / 3; P.forEach(([i, l, u], k) => { position.push(x + i * c - l * s, g + u, -(y + i * s + l * c)); color.push(...(Array.isArray(C[0]) ? C[k] : C)); uv.push(i + l, u); }); index.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    const f = -OUT, WL = E[0].w + E[0].post, WR = E[1].w + E[1].post, T = h + LINTEL, grey = (k) => STONE.map((v) => v * k), dim = [STONE, grey(0.8), grey(0.8), STONE];
    for (const q of [1, -1]) {
      const { w, post, wing } = E[q > 0 ? 0 : 1], W = w + post; if (!post) continue;
      const flip = (P) => (q > 0 ? P : P.slice().reverse()), side = (P, C) => face(flip(P.map(([i, l, u]) => [i, l * q, u])), C);
      side([[f, W, -1], [f, w, -1], [f, w, h], [f, W, h]], STONE); // the post's front
      face(flip([[f, w * q, -1], [-DARK, w * q, -1], [-DARK, w * q, h], [f, w * q, h]]), q > 0 ? dim : dim.slice().reverse()); // and its inner side
      side([[BACK, W, -1], [f, W, -1], [f, W, T], [BACK, W, T]], grey(0.92));
      if (!wing) continue;
      side([[f, W + WING, -1], [f, W, -1], [f, W, T - 0.6], [f, W + WING, 1]], grey(0.96)); side([[f, W + WING, 1], [f, W, T - 0.6], [f + 0.5, W, T - 0.6], [f + 0.5, W + WING, 1]], grey(1.05)); // the wing before the slope, its top
      side([[f + 0.5, W, -1], [f + 0.5, W + WING, -1], [f + 0.5, W + WING, 1], [f + 0.5, W, T - 0.6]], grey(0.92)); side([[f + 0.5, W + WING, -1], [f, W + WING, -1], [f, W + WING, 1], [f + 0.5, W + WING, 1]], grey(0.92));
    }
    face([[f, WL, h], [f, -WR, h], [f, -WR, T], [f, WL, T]], grey(1.04)); face([[f, E[0].w, h], [-DARK, E[0].w, h], [-DARK, -E[1].w, h], [f, -E[1].w, h]], [grey(0.7), grey(0.55), grey(0.55), grey(0.7)]);
    face([[f, WL, T], [f, -WR, T], [BACK, -WR, T], [BACK, WL, T]], grey(1.08)); face([[BACK, -WR, -1], [BACK, WL, -1], [BACK, WL, T], [BACK, -WR, T]], grey(0.92));
  }
  const made = (q) => ({ position: new Float32Array(q.position), color: new Float32Array(q.color), uv: new Float32Array(q.uv), index: new Uint32Array(q.index) });
  return H.index.length ? { frame: made({ position, color, uv, index }), holes: made(H) } : null;
}
/** The posts of a portal, for whoever asks what stands there: circles [x, y, r]. */
export const postsOf = (rows, half) => gather(rows, half).flatMap((m, _, all) => { const { x, y, deg, rail } = m, w = rail ? 1.8 : m.v; if (!m.own) return []; const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [1, -1].flatMap((q) => { const { post, wing } = rail ? { post: POST, wing: true } : sideOf(all, m, q, w + 0.5); return (!post ? [] : wing ? [0, 1.6, 3.2, 4.8] : [0]).map((k) => { const l = (w + 0.5 + post / 2 + k) * q; return [x - (OUT - 0.4) * c - l * s, y - (OUT - 0.4) * s + l * c, post / 2 + 0.2]; }); }); });
