// True island outlines on the 2D map (stream map2d). The atlas's grid draws an island group of one to SMALL land hexes
// as smoothed hex lobes: a 5 km pill for an islet of a few hundred metres (Hoàng Sa's, Trường Sa's, Lý Sơn, the bays).
// From hex radius MIN_RPX this static layer (z 55: after the shore, rivers and borders, before the city tiles) paints
// the sea back over those groups' hexes (the same blurred sea field and ocean texture as the sea round them) and draws
// the OpenStreetMap coastline of every small island (web/data/islands2d.json, pipeline/build/ext_islands2d.py) whose
// middle is on such a group or at sea: land in the cell's terrain colour, a sand rim and a pale waterline. Islands on
// the mainland's or a big island's hexes are left to the grid. Drawing only: the province of a place stays the grid's.
import { seaField, blitSea, blitField, baseField, drawGrain } from "../../render/art/base.js";
import { drawOceanTexture, shoreRegions } from "../../render/art/water.js";
import { drawTerrainGlyphs, landCovers } from "../../render/art/terrain.js";
import { installCoast } from "./coast.js";
import { installBorder } from "./border.js";

// CLAIM: a big island the grid joined to the mainland (Cát Bà) claims its hexes (its edge with the mainland is the OSM
// coast, ./coast.js; its land in the grid's sea hexes gets their donors' ground and trees)
const CLAIM = true;
const MIN_RPX = 3, SMALL = 4, BIG = 80; // (hexes: an island group drawn from its outlines; the mainland is thousands)
const LAND = [176, 184, 128];

export function install(app) {
  const w = app.w, grid = w.grid, R = grid.R;
  let isl = null, groups = null, loading = null, rings = [];
  installCoast(app, () => rings); // (the OSM mainland coast: every ring here is land in its band)
  installBorder(app); // (the land border and the provinces' borders at the same zooms, the land clipped to the line)

  function load() {
    loading ??= Promise.all([app.loadData("islands2d"), app.loadData("islands2d_big").catch(() => null)]).then(([d, db]) => {
      if (!d?.islands) return;
      const q = d.q || 20;
      const ring = (big) => (o) => {
        const n = o.p.length / 2, xs = new Float32Array(n), ys = new Float32Array(n);
        let x = 0, y = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let k = 0; k < n; k++) {
          x += o.p[2 * k]; y += o.p[2 * k + 1];
          xs[k] = x / q; ys[k] = y / q;
          if (xs[k] < x0) x0 = xs[k]; if (xs[k] > x1) x1 = xs[k]; if (ys[k] < y0) y0 = ys[k]; if (ys[k] > y1) y1 = ys[k];
        }
        let mx = 0, my = 0; for (let k = 0; k < n; k++) { mx += xs[k]; my += ys[k]; }
        return { xs, ys, box: [x0, y0, x1, y1], cell: big ? grid.cellAt(mx / n, my / n) : grid.cellAt((x0 + x1) / 2, (y0 + y1) / 2), big };
      };
      isl = d.islands.map(ring(false));
      const bigs = (db?.islands || []).map(ring(true));
      rings = isl.concat(bigs);
      groups = smallGroups(new Set(bigs.map((it) => it.cell)));
      // a big island the grid joined to the mainland (Cát Bà with Hải Phòng): it claims the land hexes whose centre lies
      // inside its outline, and only those (the mainland's own hexes round the channel stay as the grid draws them)
      const pip = (it, x, y) => { let c = false; const xs = it.xs, ys = it.ys; for (let k = 0, j = xs.length - 1; k < xs.length; j = k++) if ((ys[k] > y) !== (ys[j] > y) && x < ((xs[j] - xs[k]) * (y - ys[k])) / (ys[j] - ys[k]) + xs[k]) c = !c; return c; };
      for (const it of CLAIM ? bigs : []) { // (off: Cát Bà is not seamless yet, BACKLOG loop2d MEDIUM)
        if (groups.of.has(it.cell)) continue;
        const cells = [], seen = new Set(), b = it.box;
        for (let y = b[1]; y <= b[3]; y += R / 3) for (let x = b[0]; x <= b[2]; x += R / 3) {
          const c = grid.cellAt(x, y);
          if (c < 0 || seen.has(c)) continue;
          seen.add(c);
          if (!w.water[c] && !groups.of.has(c) && pip(it, grid.cx(c), grid.cy(c))) cells.push(c);
        }
        if (!cells.length) continue;
        it.cell = cells[0];
        const g = { cells, box: [b[0] - R, b[1] - R, b[2] + R, b[3] + R], rgb: w.terrainColors?.[cells[0]] || LAND, claimed: true };
        for (const c of cells) groups.of.set(c, g);
        groups.list.push(g);
      }
      isl = isl.concat(bigs.filter((it) => groups.of.has(it.cell)));
      isl = isl.filter((it) => it.cell < 0 || w.water[it.cell] || groups.of.has(it.cell));
      for (const it of isl) if (it.big) groups.of.get(it.cell).big = it; // (a big island's group: drawn from its outline over its own hexes)
      const m = new Uint8Array(grid.size);
      for (const [c, g] of groups.of) { m[c] = g.big ? 1 : 2; if (!g.claimed) for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0) m[j] ||= m[c]; } } // (a claimed group: its own hexes only, its neighbours are the mainland's; 2: a small group, the sea drawn back over its hexes)
      w.isletCells = m;
      app.requestDraw?.();
    }).catch(() => { loading = null; });
  }

  // land components of at most SMALL hexes, or of at most BIG hexes holding a big island's middle (bigCells: Phú Quốc,
  // Cát Bà, drawn from their real outline, islands2d_big.json): {of: Map(cell → group), list: [{cells, box, rgb}]}
  function smallGroups(bigCells = new Set()) {
    const seen = new Uint8Array(grid.size), of = new Map(), list = [];
    for (let i = 0; i < grid.size; i++) {
      if (seen[i] || w.water[i]) continue;
      const comp = [i], stack = [i];
      seen[i] = 1;
      const lim = bigCells.size ? BIG : SMALL;
      while (stack.length && comp.length <= lim) {
        const c = stack.pop();
        for (let d = 0; d < 6; d++) {
          const j = grid.neighbour(c, d);
          if (j < 0 || seen[j] || w.water[j]) continue;
          seen[j] = 1; comp.push(j); stack.push(j);
        }
      }
      if (comp.length > lim || (comp.length > SMALL && !comp.some((c) => bigCells.has(c)))) { // (a big component: mark the rest seen without keeping it)
        while (stack.length) { const c = stack.pop(); for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && !seen[j] && !w.water[j]) { seen[j] = 1; stack.push(j); } } }
        continue;
      }
      const g = { cells: comp, box: [Infinity, Infinity, -Infinity, -Infinity], rgb: w.terrainColors?.[comp[0]] || LAND };
      for (const c of comp) {
        const x = grid.cx(c), y = grid.cy(c);
        g.box = [Math.min(g.box[0], x - R), Math.min(g.box[1], y - R), Math.max(g.box[2], x + R), Math.max(g.box[3], y + R)];
        of.set(c, g);
      }
      list.push(g);
    }
    return { of, list };
  }

  // is (x, y) on a small group drawn from its real outlines, or next to one? (ext/land skips its surf there)
  const covers = (x, y) => {
    if (!groups) return false;
    const c = grid.cellAt(x, y);
    if (c < 0) return false;
    if (groups.of.has(c)) return true;
    for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && groups.of.has(j)) return true; }
    return false;
  };
  // the islet a point names (a place's label point a few hundred metres off its OpenStreetMap islet): the middle of the
  // nearest outline within reach map units, or null (ext/layers places.js puts an island's name there)
  const near = (x, y, reach = 6) => {
    if (!isl) return null;
    let best = null, bd = reach;
    for (const it of isl) {
      const b = it.box;
      if (x < b[0] - reach || x > b[2] + reach || y < b[1] - reach || y > b[3] + reach) continue;
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, d = Math.max(0, Math.hypot(x - cx, y - cy) - Math.hypot(b[2] - b[0], b[3] - b[1]) / 2);
      if (d < bd) { bd = d; best = [cx, cy]; }
    }
    return best;
  };
  app.islands2d = { covers, near, get count() { return isl?.length ?? 0; } };
  // the land mask over these groups (water.js landAt)
  const inside = (it, x, y) => {
    const b = it.box, xs = it.xs, ys = it.ys;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    let c = false;
    for (let k = 0, j = xs.length - 1; k < xs.length; j = k++) {
      if ((ys[k] > y) !== (ys[j] > y) && x < ((xs[j] - xs[k]) * (y - ys[k])) / (ys[j] - ys[k]) + xs[k]) c = !c;
    }
    return c;
  };
  let byCell = null;
  w.isletAt = (x, y) => {
    if (!byCell) {
      byCell = new Map();
      const put = (c, it) => (byCell.get(c) || byCell.set(c, []).get(c)).push(it);
      for (const it of isl) {
        if (!it.big) { put(it.cell, it); continue; }
        const seen = new Set(), b = it.box; // (a big island in every cell its box spans)
        for (let y = b[1] - R; y <= b[3] + R; y += R / 2) for (let x = b[0] - R; x <= b[2] + R; x += R / 2) { const c = grid.cellAt(x, y); if (c >= 0 && !seen.has(c)) { seen.add(c); put(c, it); } }
      }
    }
    const c = grid.cellAt(x, y);
    for (let d = -1; d < 6; d++) {
      const j = d < 0 ? c : grid.neighbour(c, d);
      for (const it of byCell.get(j) || []) if (inside(it, x, y)) return true;
    }
    return false;
  };
  const inView = (b, vp, pad) => b[2] > vp.x0 - pad && b[0] < vp.x1 + pad && b[3] > vp.y0 - pad && b[1] < vp.y1 + pad;
  const css = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const meanRgb = (cells) => { const m = [0, 0, 0]; for (const c of cells) { const v = w.terrainColors?.[c] || LAND; m[0] += v[0]; m[1] += v[1]; m[2] += v[2]; } return m.map((v) => v / Math.max(1, cells.length)); };

  app.registerStaticLayer({
    id: "islands2d", z: 55, minRpx: MIN_RPX,
    visible: () => { if (!isl) load(); return !!isl; },
    sig: () => (isl ? "i1" : "i0") + (w.coastV || 0),
    draw(ctx, vp, _w, o) {
      if (o.lens) return; // (a lens colours the provinces' hexes: the grid's islands stay)
      const s = vp.s, K = grid.corners, gr = 1.5; // (grown over the lobes' beach, shallows and surf lines)
      const band = w.coastShore?.(o.Rpx)?.band, inBand = (c) => !!band && c >= 0 && band[c] === 1; // (./coast.js draws these)
      // 1. the sea back over the small groups' hexes (grown a little over their shore lines)
      const sea = new Path2D();
      let any = false;
      const bigsIn = [];
      for (const g of groups.list) {
        if (!inView(g.box, vp, R) || g.cells.some(inBand)) continue;
        if (g.big) { bigsIn.push(g); continue; } // (below: its own hexes keep their terrain inside its outline)
        for (const c of g.cells) {
          const x = grid.cx(c), y = grid.cy(c);
          sea.moveTo(x + K[0][0] * gr, y + K[0][1] * gr);
          for (let k = 1; k < 6; k++) sea.lineTo(x + K[k][0] * gr, y + K[k][1] * gr);
          sea.closePath();
          any = true;
        }
      }
      if (any) {
        const F = seaField(w);
        ctx.save();
        ctx.clip(sea);
        if (F) blitSea(ctx, F, vp);
        drawOceanTexture(ctx, vp, { Rpx: o.Rpx });
        ctx.restore();
        o.world();
      }
      // 1b. a big island (Phú Quốc, Cát Bà): the sea over its hexes' smoothed lobes outside its real outline, and its
      // land, in the cell's colour, where the outline runs past the hexes (the grid drew sea there)
      for (const g of bigsIn) {
        const it = g.big, out = new Path2D(), hexes = new Path2D(), inner = new Path2D(), R2 = vp.x1 - vp.x0 + vp.y1 - vp.y0;
        out.rect(vp.x0 - R2, vp.y0 - R2, 3 * R2, 3 * R2);
        out.moveTo(it.xs[0], it.ys[0]); for (let k = 1; k < it.xs.length; k++) out.lineTo(it.xs[k], it.ys[k]); out.closePath();
        for (const c of g.cells) {
          const x = grid.cx(c), y = grid.cy(c);
          for (const [P, f] of [[hexes, gr], [inner, 1]]) { P.moveTo(x + K[0][0] * f, y + K[0][1] * f); for (let k = 1; k < 6; k++) P.lineTo(x + K[k][0] * f, y + K[k][1] * f); P.closePath(); }
        }
        const F = seaField(w);
        const SR = shoreRegions(w);
        ctx.save();
        ctx.clip(hexes); ctx.clip(out, "evenodd"); // (these hexes' lobes and their shore lines, outside the real coast)
        if (F) blitSea(ctx, F, vp);
        drawOceanTexture(ctx, vp, { Rpx: o.Rpx });
        ctx.restore();
        o.world();
        const ring = new Path2D(); ring.moveTo(it.xs[0], it.ys[0]); for (let k = 1; k < it.xs.length; k++) ring.lineTo(it.xs[k], it.ys[k]); ring.closePath();
        // (inside the real coast where the grid drew water, its smoothed shore and shallows included: the island's own
        // ground, the map's land field, which runs a hex out from the land, and its grain; a flat colour, and the old
        // oval's shallows left between it and the hexes, read as a paler band along the old shore, main's review)
        const fill = SR.water;
        ctx.save(); ctx.clip(ring); ctx.clip(fill, "evenodd");
        const LF = baseField(w);
        // (under it the group's mean ground colour: the field reaches only a hex out, and a tail of the island runs farther)
        ctx.fillStyle = css(g.mean ??= meanRgb(g.cells)); ctx.fill(fill, "evenodd");
        ctx.restore(); o.world();
        // (the old smoothed shore's sand and surf lines straddle its edge: covered inside the real coast too)
        ctx.save(); ctx.clip(ring);
        ctx.strokeStyle = css(g.mean); ctx.lineWidth = 7 / vp.s; ctx.lineJoin = "round"; ctx.stroke(fill);
        ctx.clip(fill, "evenodd");
        if (LF) { blitField(ctx, LF, vp); drawGrain(ctx, vp, vp.x0, vp.y0, vp.x1, vp.y1); }
        w.landCover?.(ctx, vp, o, 1);
        ctx.restore(); o.world();
      }
      // 2. the islands: land, a sand rim, a pale waterline
      const px = 1 / s;
      const land = new Map(); // fill colour → Path2D
      const rim = new Path2D(), dots = new Path2D(), ground = new Map(); // ground: a small group → its islands' outlines
      for (const it of isl) {
        if (!inView(it.box, vp, 2 * px)) continue;
        const big = Math.max(it.box[2] - it.box[0], it.box[3] - it.box[1]) * s;
        if (big < 1.5) { // smaller than a pixel and a half: a dot (from the region zoom in, where it reads)
          if (o.Rpx >= 8) { const x = (it.box[0] + it.box[2]) / 2, y = (it.box[1] + it.box[3]) / 2; dots.moveTo(x + 0.9 * px, y); dots.arc(x, y, 0.9 * px, 0, 7); }
          continue;
        }
        const g = groups.of.get(it.cell), col = css(g ? g.rgb : LAND);
        if (inBand(grid.cellAt((it.box[0] + it.box[2]) / 2, (it.box[1] + it.box[3]) / 2))) { rim.moveTo(it.xs[0], it.ys[0]); for (let k = 1; k < it.xs.length; k++) rim.lineTo(it.xs[k], it.ys[k]); rim.closePath(); continue; } // (its ground: ./coast.js)
        let P = land.get(col);
        if (!P) land.set(col, (P = new Path2D()));
        const G = g && !it.big ? ground.get(g) || ground.set(g, new Path2D()).get(g) : null;
        for (const T of it.big ? [rim] : G ? [P, rim, G] : [P, rim]) { // (a big island: its terrain stays, only its shore lines)
          T.moveTo(it.xs[0], it.ys[0]);
          for (let k = 1; k < it.xs.length; k++) T.lineTo(it.xs[k], it.ys[k]);
          T.closePath();
        }
      }
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(240,250,255,.55)"; ctx.lineWidth = 3 * px; ctx.stroke(rim); // the waterline
      ctx.strokeStyle = "#e6d8a8"; ctx.lineWidth = 1.6 * px; ctx.stroke(rim); // sand
      for (const [col, P] of land) { ctx.fillStyle = col; ctx.fill(P, "evenodd"); }
      // 3. a small group's islands keep their hexes' ground inside the outline: the land field, its grain, the texture and
      // the trees the terrain planned there (the sea of step 1 covered them; a flat fill read as a tan cut-out: Lý Sơn)
      if (ground.size) {
        const LF = baseField(w);
        for (const [g, P] of ground) {
          ctx.save(); ctx.clip(P, "evenodd");
          if (LF) { blitField(ctx, LF, vp); drawGrain(ctx, vp, vp.x0, vp.y0, vp.x1, vp.y1); }
          if (!landCovers({ x0: Math.max(vp.x0, g.box[0]), y0: Math.max(vp.y0, g.box[1]), x1: Math.min(vp.x1, g.box[2]), y1: Math.min(vp.y1, g.box[3]) }, o.Rpx)) drawTerrainGlyphs(ctx, g.cells, w, { Rpx: o.Rpx, s, bridges: false });
          ctx.restore(); o.world();
        }
        ctx.lineJoin = "round";
      }
      if (w.landCover && land.size) { // (their true land cover, relief, houses and roads: ext/world)
        const all = new Path2D();
        for (const P of land.values()) all.addPath(P);
        ctx.save(); ctx.clip(all, "evenodd"); w.landCover(ctx, vp, o, 2); ctx.restore(); o.world();
      }
      ctx.fillStyle = "#e6d8a8"; ctx.fill(dots);
    },
  });
}
