// The national land border and the provinces' borders at the zooms where the map draws the OSM coast (owner 2026-12-03,
// Trảng Bàng: the 0.3 km border read as a zig-zag up close, and the land's fill followed the 5 km hexes, a blob off the
// line). From COAST_RPX ext/islands2d fetches web/data/border2d_100.json (land border 100 m), from FINE_RPX
// border2d_10.json (10 m; pipeline/build/ext_islands2d_border.py). It hands the lines to render/map.js drawAdminBorders
// (w.borderFine: nation, inner) and clips the land to the same line: a static layer at z 47 paints, in the band of
// hexes along the land border, the neighbour's ground over the hexes' Vietnamese land beyond the line, and inside the
// line, where the grid gave a hex to the neighbour, the ground of the nearest Vietnamese hex (its colour, grain,
// texture and trees: terrain.js donor cells). One geometry: the line drawn is the edge of the fill.
import { blitField, drawGrain, fieldPixels } from "../../render/art/base.js";
import { drawTerrainGlyphs, builtKey, landCovers } from "../../render/art/terrain.js";
import { clipLand, linePieces } from "../../render/art/water.js";
import { FOREIGN } from "../../world.js";
import { COAST_RPX, FINE_RPX, segIndex } from "./coast.js";

const BAND_HEXES = 2, REACH = 6; // the band: hexes within BAND_HEXES of the line or of a hex on its wrong side, within REACH
const FOG = [150, 150, 140]; // (a band hex with no neighbour's hex near: rare)

export function installBorder(app) {
  const w = app.w, grid = w.grid, R = grid.R;
  const levels = {}, loading = {};
  let S = null, F = null; // S: the band (built once), F: the finest level in

  function decode(d) {
    const q = d.q || 20, xy = (p) => { const n = p.length / 2, o = new Float64Array(2 * n); let x = 0, y = 0; for (let k = 0; k < n; k++) { x += p[2 * k]; y += p[2 * k + 1]; o[2 * k] = x / q; o[2 * k + 1] = y / q; } return o; };
    const ring = xy(d.ring), vn = new Path2D(), nation = new Path2D(), inner = new Path2D();
    vn.moveTo(ring[0], ring[1]); for (let k = 2; k < ring.length; k += 2) vn.lineTo(ring[k], ring[k + 1]); vn.closePath();
    for (const [a, b] of d.land) { nation.moveTo(ring[2 * a], ring[2 * a + 1]); for (let k = a + 1; k <= b; k++) nation.lineTo(ring[2 * k], ring[2 * k + 1]); }
    const pieces = linePieces(d.land.map(([a, b]) => { const x = [], y = []; for (let k = a; k <= b; k++) { x.push(ring[2 * k]); y.push(ring[2 * k + 1]); } return { x, y }; }), false);
    return { ring, land: d.land, vn, nation, inner, pieces };
  }

  // the band and its donors, from the first level in: every hex within BAND_HEXES of the land border's line or of a hex
  // whose middle is on the other side of it than the grid's owner says (not water, not the coast's band); a neighbour's hex inside the line takes the nearest Vietnamese land hex's ground, a
  // Vietnamese hex beyond it the nearest neighbour's hex's colour
  function setup(L, side) {
    const n = grid.size, owner = w.raw.owner, water = w.water, band = new Uint8Array(n), near = new Uint8Array(n);
    for (const [a, b] of L.land) for (let k = a; k < b; k++) {
      const x0 = L.ring[2 * k], y0 = L.ring[2 * k + 1], x1 = L.ring[2 * k + 2], y1 = L.ring[2 * k + 3], m = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (R / 2)));
      for (let t = 0; t <= m; t++) { const c = grid.cellAt(x0 + ((x1 - x0) * t) / m, y0 + ((y1 - y0) * t) / m); if (c >= 0) near[c] = band[c] = 1; }
    }
    const grow = (A, steps, ok = () => true) => { for (let r = 0; r < steps; r++) { const add = []; for (let c = 0; c < n; c++) if (A[c]) for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && !A[j] && ok(j)) add.push(j); } for (const j of add) A[j] = 1; } };
    // (the grid's Natural Earth border can lie hexes off the line: every hex within REACH of it whose middle is on the
    // other side of the line than its owner says joins the band too; by land only: over the sea it took in the north of
    // Phú Quốc, an island beyond the ring, and a grey sheet of the neighbour's ground lay on its woods)
    grow(near, REACH, (c) => !water[c]);
    for (let c = 0; c < n; c++) { if (!near[c] || band[c]) continue; const sd = side(grid.cx(c), grid.cy(c)); if (sd != null && sd !== (owner[c] !== FOREIGN)) band[c] = 1; }
    grow(band, BAND_HEXES - 1);
    for (let c = 0; c < n; c++) if (band[c] && (water[c] || w.coastCells?.[c])) band[c] = 0;
    const vnDonor = new Int32Array(n).fill(-1), fgDonor = new Int32Array(n).fill(-1);
    const isFg = (c) => owner[c] === FOREIGN;
    for (let c = 0; c < n; c++) if (band[c]) { if (isFg(c)) fgDonor[c] = c; else vnDonor[c] = c; }
    // (passed along the band, then from just outside it: each cell's nearest of each kind, in hex steps)
    for (const [D, want] of [[vnDonor, (c) => !isFg(c) && !water[c]], [fgDonor, (c) => isFg(c) && !water[c]]]) {
      let front = [];
      for (let c = 0; c < n; c++) if (band[c] && D[c] < 0) for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && want(j)) { D[c] = j; front.push(c); break; } }
      while (front.length) {
        const next = [];
        for (const c of front) for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && band[j] && D[j] < 0) { D[j] = D[c]; next.push(j); } }
        front = next;
      }
    }
    // (bandPath: the paint's clip, its hexes a little large so no sliver of the grid's land shows between them; exact
    // and notBand, the band and the rest without overlap: water.js strokeOnLand draws an outline once in each)
    const K = grid.corners, bandPath = new Path2D(), exact = new Path2D();
    for (let c = 0; c < n; c++) if (band[c]) for (const [P, m] of [[bandPath, 1.02], [exact, 1]]) { const x = grid.cx(c), y = grid.cy(c); P.moveTo(x + K[0][0] * m, y + K[0][1] * m); for (let k = 1; k < 6; k++) P.lineTo(x + K[k][0] * m, y + K[k][1] * m); P.closePath(); }
    const f = [-50 * R, -50 * R, grid.cols * 2 * R + 100 * R, grid.rows * 2 * R + 100 * R];
    const notBand = new Path2D(); notBand.rect(...f); notBand.addPath(exact);
    // the neighbour's ground over the band as the base map paints ground (render/art/base.js: blended, not a flat
    // colour a hex, whose edges showed in the fog beyond the line at Trảng Bàng): the field of the band's hexes, each
    // in its neighbour donor's colour
    const T = w.terrainColors, cols = T && T.map((v, c) => (band[c] ? T[fgDonor[c]] || FOG : v));
    const field = cols && bandField(cols, band, water);
    return { band, vnDonor, fgDonor, bandPath, exact, notBand, field, frame: f };
  }

  // the field faded out over the band's last hex: the paint over the neighbour's land differs a little from the map's
  // there (the layers under it), and a field cut at the band's hexes ended on a straight edge across China's land
  // north-east of Móng Cái. Every land hex in its colour, so the fade blends the colours too; alpha the band's (and the
  // water's: the coast keeps the band's ground), blurred
  function bandField(cols, band, water) {
    if (typeof document === "undefined") return null;
    const { px, W, H, k } = fieldPixels(w, 2, cols, (c) => !water[c]);
    let A = new Float32Array(W * H), B = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = grid.cellAt((x + 0.5) / k, (y + 0.5) / k); A[y * W + x] = c < 0 || band[c] || water[c] ? 1 : 0; }
    for (let pass = 0; pass < 2; pass++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = y * W + x, x0 = x - dx, y0 = y - dy, x1 = x + dx, y1 = y + dy;
        B[p] = (A[p] + A[x0 >= 0 && y0 >= 0 ? y0 * W + x0 : p] + A[x1 < W && y1 < H ? y1 * W + x1 : p]) / 3;
      }
      [A, B] = [B, A];
    }
    for (let p = 0; p < W * H; p++) px[4 * p + 3] *= A[p];
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    canvas.getContext("2d").putImageData(new ImageData(px, W, H), 0, 0);
    return { canvas, k };
  }

  // the neighbour's side of the land border: the line closed round the map's frame on that side. (Beyond the ring alone
  // was also the coast's outside: where the admin ring's coast runs inland of the OSM coast, south of Móng Cái, the
  // Vietnamese shore got China's ground in pink hex lobes and dark spikes)
  function beyondPath(chains, g) {
    const P = new Path2D(), [x0, y0, W, H] = S.frame, x1 = x0 + W, y1 = y0 + H;
    for (const ch of chains) {
      const n = ch.xs.length, m = Math.max(0, Math.floor(n / 2) - 1), dx = ch.xs[m + 1] - ch.xs[m], dy = ch.ys[m + 1] - ch.ys[m], l = Math.hypot(dx, dy) || 1;
      const mx = (ch.xs[m] + ch.xs[m + 1]) / 2, my = (ch.ys[m] + ch.ys[m + 1]) / 2, ox = (ch.side * dy / l) * 0.5, oy = (-ch.side * dx / l) * 0.5; // (the neighbour's side: +o)
      // each end carried on along its last 5 units out past the frame: the border goes on into the sea there (the
      // Beilun's mouth at Móng Cái), and a closure straight to the frame from the end cut the neighbour's ground off on a
      // straight edge
      const far = Math.hypot(W, H), ray = (e, d) => { let k = e; while (k !== e + d * (n - 1) && Math.hypot(ch.xs[k + d] - ch.xs[e], ch.ys[k + d] - ch.ys[e]) < 5) k += d; k += d;
        if (k < 0 || k >= n) k = e + d; const ux = ch.xs[e] - ch.xs[k], uy = ch.ys[e] - ch.ys[k], ul = Math.hypot(ux, uy) || 1; return [ch.xs[e] + (ux / ul) * far, ch.ys[e] + (uy / ul) * far]; };
      const [ax, ay] = ray(0, 1), [bx, by] = ray(n - 1, -1);
      for (const close of [[[bx, y0], [x0, y0], [x0, ay]], [[bx, y1], [x1, y1], [x1, ay]], [[x1, by], [x1, y0], [ax, y0]], [[x0, by], [x0, y1], [ax, y1]]]) {
        const Q = new Path2D();
        Q.moveTo(ax, ay); for (let k = 0; k < n; k++) Q.lineTo(ch.xs[k], ch.ys[k]); Q.lineTo(bx, by);
        for (const [x, y] of close) Q.lineTo(x, y);
        Q.closePath();
        if (g.isPointInPath(Q, mx + ox, my + oy) && !g.isPointInPath(Q, mx - ox, my - oy)) { P.addPath(Q); break; }
      }
    }
    return P;
  }

  function set(lvl, d) {
    const L = decode(d);
    // the side test (the nearest stretch of the line, its Vietnamese side: coast.js segIndex): each stretch's side from
    // one point just off its middle, inside the ring or not
    const g = new OffscreenCanvas(1, 1).getContext("2d"), chains = L.land.map(([a, b]) => {
      const xs = new Float64Array(b - a + 1), ys = new Float64Array(b - a + 1);
      for (let k = a; k <= b; k++) { xs[k - a] = L.ring[2 * k]; ys[k - a] = L.ring[2 * k + 1]; }
      const m = Math.max(0, Math.floor(xs.length / 2) - 1), dx = xs[m + 1] - xs[m], dy = ys[m + 1] - ys[m], l = Math.hypot(dx, dy) || 1;
      const px = (xs[m] + xs[m + 1]) / 2 - (dy / l) * 0.05, py = (ys[m] + ys[m + 1]) / 2 + (dx / l) * 0.05; // (side +1: the land at (-dy, dx), as coast2d's)
      return { xs, ys, side: g.isPointInPath(L.vn, px, py) ? 1 : -1 };
    });
    const sideAt = segIndex(chains, 3 * R);
    S ??= setup(L, sideAt);
    const out = new Path2D(); out.rect(...S.frame); out.addPath(L.vn); // (even-odd: beyond the ring)
    levels[lvl] = { ...L, out, beyond: beyondPath(chains, g), side: sideAt };
    F = levels["10"] || levels["100"];
    // in Vietnam by the line (in the band; elsewhere the grid's hexes say): the 2.5D seam leaves out a figure beyond it
    w.borderAt = (x, y) => { const c = grid.cellAt(x, y); return c < 0 || !S.band[c] || F.side(x, y) !== false; };
    w.borderFine = { nation: F.nation, inner: F.inner, minRpx: COAST_RPX }; // (render/map.js drawAdminBorders, the 34)
    w.borderBand = S.band;
    // an outline on land (water.js strokeOnLand) from this zoom on, with the band in view: in the band the unit is cut
    // to Vietnam by the line, and the line's part inside it drawn (where admin_geo's line runs inside Vietnam, that
    // line stays the edge); body(line) draws the outline, inView(pieces) the pieces of a line in view
    w.borderStroke = (ctx, T, body, inView, seen) => {
      if ((Math.hypot(T.a, T.b) / (globalThis.devicePixelRatio || 1)) * R < COAST_RPX || !F.pieces.some((p) => seen(p.box, 8 * R))) return false;
      ctx.save(); ctx.clip(S.notBand, "evenodd"); body(null); ctx.restore();
      ctx.save(); ctx.clip(S.exact); ctx.clip(F.vn); body(inView(F.pieces)); ctx.restore();
      return true;
    };
    // a focused province's part beyond the line steps back with the rest (render/map.js drawSelectedState)
    w.borderDim = (ctx, s, path) => {
      if (s * R < COAST_RPX) return;
      ctx.save(); ctx.clip(S.exact); ctx.clip(F.out, "evenodd"); ctx.clip(path, "evenodd"); ctx.fill(S.exact); ctx.restore();
    };
    w.borderV = (w.borderV || 0) + 1;
    app.requestDraw?.();
  }
  function want(Rpx) {
    for (const [lvl, min] of [["100", COAST_RPX], ["10", FINE_RPX]]) {
      if (Rpx < min || levels[lvl] || loading[lvl]) continue;
      loading[lvl] = app.loadData(`border2d_${lvl}`).then((d) => d?.ring && set(lvl, d)).catch(() => { loading[lvl] = null; });
    }
  }

  app.registerStaticLayer({
    id: "border2d", z: 47, // (over the season's flood tint, living-flood z 46, and the plants of z 45: the land beyond the line is the neighbour's)
    minRpx: COAST_RPX,
    visible: () => { want(COAST_RPX); return !!F; },
    sig: () => `b${w.borderV || 0}|${builtKey()}`,
    draw(ctx, vp, _w, o) {
      want(o.Rpx);
      if (!F || o.lens) return;
      const K = grid.corners, { r0, r1, c0, c1 } = grid.range(vp.x0 - R, vp.y0 - R, vp.x1 + R, vp.y1 + R);
      const hex = (P, i) => { const x = grid.cx(i), y = grid.cy(i); P.moveTo(x + K[0][0] * 1.05, y + K[0][1] * 1.05); for (let k = 1; k < 6; k++) P.lineTo(x + K[k][0] * 1.05, y + K[k][1] * 1.05); P.closePath(); };
      const inn = new Map(), cells = [];
      const put = (M, col, i) => hex(M.get(col) || M.set(col, new Path2D()).get(col), i);
      let any = false;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const i = r * grid.cols + c;
        if (!S.band[i]) continue;
        any = true;
        const vd = S.vnDonor[i];
        if (w.raw.owner[i] === FOREIGN && vd >= 0) { const t = w.terrainColors?.[vd] || [176, 184, 128]; put(inn, `rgb(${t[0] | 0},${t[1] | 0},${t[2] | 0})`, i); cells.push(i); }
      }
      if (!any) return;
      if (S.field) {
        // 1. beyond the line: the neighbour's ground (the field: the band's hexes in their neighbour donors' colours, the
        // rest as the base map blends them), over the Vietnamese hexes' land, fields and trees there; on land only: the
        // ring is the land's outline, so beyond it is the sea too (Móng Cái's and Hà Tiên's bays took the neighbour's
        // ground in the hexes' shapes). The map's land clip, water.js clipLand, not the coast's land alone (./coast.js:
        // each coast chain closed over the map's top, which at the Beilun's mouth cut China's land on a straight line
        // north from the coast's end, the band's paint on one side and the map's on the other)
        ctx.save(); ctx.clip(F.out, "evenodd"); clipLand(ctx, w);
        ctx.clip(F.beyond); // (and on the neighbour's side of the land border: beyond the ring's coast is Vietnam's shore)
        blitField(ctx, S.field, vp);
        ctx.clip(S.bandPath); drawGrain(ctx, vp, vp.x0, vp.y0, vp.x1, vp.y1); // (past the band the map's own grain shows)
        ctx.restore(); o.world();
      }
      if (!cells.length) return;
      // 2. inside the line, the neighbour's hexes: the nearest Vietnamese hex's ground, grain, texture and trees
      // (on land only, as 1.: the true land cover has the tidal flats and mangrove too, and lay green over Móng Cái's bay)
      ctx.save(); ctx.clip(S.bandPath); ctx.clip(F.vn); clipLand(ctx, w);
      for (const [col, P] of inn) { ctx.fillStyle = col; ctx.fill(P); }
      drawGrain(ctx, vp, vp.x0, vp.y0, vp.x1, vp.y1);
      ctx.restore(); o.world();
      ctx.save(); ctx.clip(S.bandPath); ctx.clip(F.vn); clipLand(ctx, w);
      if (landCovers(vp, o.Rpx)) w.landCover(ctx, vp, o); // (the true land cover up to the line, as elsewhere)
      else drawTerrainGlyphs(ctx, cells, w, { Rpx: o.Rpx, s: vp.s, bridges: true, donor: S.vnDonor });
      ctx.restore(); o.world();
    },
  });
  return { get level() { return F; } };
}
