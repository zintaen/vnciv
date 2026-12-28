// The OSM mainland coast on the 2D map (owner 2026-12-02: the full mainland coast, Hà Tiên to Móng Cái). From COAST_RPX
// in, ext/islands2d fetches web/data/coast2d_100.json (100 m), and from FINE_RPX coast2d_10.json (10 m)
// (pipeline/build/ext_islands2d.py). It sets the one land mask of the band of hexes along it (w.coastCells,
// w.coastAt: render/art/water.js landAt, so roads, figures, trees and probe2d follow it), the shore drawing there
// (w.coastShore: water.js drawShore) and the ground: a static layer at z 45 (after the terrain glyphs, before the
// shore) paints the sea over the hexes' land outside the coast, and inside it, where the grid drew water, the land of
// the nearest land hex (its colour, field, texture and trees: terrain.js donor cells). Islands near the coast (all of
// islands2d's rings) are land in the band too. Lake hexes and their neighbours keep the grid's lakes and lagoons.
import { seaField, blitSea, blitField, baseField, drawGrain } from "../../render/art/base.js";
import { drawOceanTexture, linePieces, shoreRegions, shoreLoops, WATER_LAKE } from "../../render/art/water.js";
import { drawTerrainGlyphs, landCovers } from "../../render/art/terrain.js";
import { FOREIGN } from "../../world.js";

export const COAST_RPX = 20, FINE_RPX = 60;
const SURF_DEV = 0.1; // the surf copy may stray this many R (500 m) off the coast
const OCEAN = "#2f6b9a"; // (a band hex with no sea hex beside it: rare)

/** Segment buckets of BK map units over chains ([{xs, ys, side}]): (x, y) → is the point on the land side of the nearest
 *  stretch (null: none within 2 buckets); (x, y, "d2") → its squared distance. (ext/islands2d coast.js, border.js) */
export function segIndex(chains, BK) {
  const B = new Map(), key = (i, j) => i * 65536 + j;
  chains.forEach((ch, c) => {
    for (let k = 0; k + 1 < ch.xs.length; k++) {
      const i0 = Math.floor(Math.min(ch.xs[k], ch.xs[k + 1]) / BK), i1 = Math.floor(Math.max(ch.xs[k], ch.xs[k + 1]) / BK);
      const j0 = Math.floor(Math.min(ch.ys[k], ch.ys[k + 1]) / BK), j1 = Math.floor(Math.max(ch.ys[k], ch.ys[k + 1]) / BK);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) (B.get(key(i, j)) || B.set(key(i, j), []).get(key(i, j))).push(c, k);
    }
  });
  return (x, y, mode) => {
    const bi = Math.floor(x / BK), bj = Math.floor(y / BK);
    let bd = Infinity, bc = -1, bk = 0, bu = 0;
    const m = mode === "d2" ? 1 : 2; // (d2: only asked whether it is within SURF_DEV R)
    for (let i = bi - m; i <= bi + m; i++) for (let j = bj - m; j <= bj + m; j++) {
      const a = B.get(key(i, j));
      if (a) for (let q = 0; q < a.length; q += 2) {
        const ch = chains[a[q]], k = a[q + 1], ax = ch.xs[k], ay = ch.ys[k], dx = ch.xs[k + 1] - ax, dy = ch.ys[k + 1] - ay, l2 = dx * dx + dy * dy;
        const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const d = (x - ax - u * dx) ** 2 + (y - ay - u * dy) ** 2;
        if (d < bd) { bd = d; bc = a[q]; bk = k; bu = u; }
      }
    }
    if (bc < 0) return null;
    if (mode === "d2") return bd; // (the squared distance to the coast)
    const ch = chains[bc], n = ch.xs.length;
    // the water side's normal there: the segment's, or at a vertex the sum of its two segments' (pseudo-normal)
    const nrm = (k) => { const dx = ch.xs[k + 1] - ch.xs[k], dy = ch.ys[k + 1] - ch.ys[k], l = Math.hypot(dx, dy) || 1; return ch.side < 0 ? [-dy / l, dx / l] : [dy / l, -dx / l]; };
    let [nx, ny] = nrm(bk), px = ch.xs[bk] + bu * (ch.xs[bk + 1] - ch.xs[bk]), py = ch.ys[bk] + bu * (ch.ys[bk + 1] - ch.ys[bk]);
    const v = bu <= 0 ? bk : bu >= 1 ? bk + 1 : -1;
    if (v >= 0) { const o = v === bk ? v - 1 : v; if (o >= 0 && o + 1 < n && o !== bk) { const m = nrm(o); nx += m[0]; ny += m[1]; } }
    return (x - px) * nx + (y - py) * ny <= 0;
  };
}

export function installCoast(app, islandRings) {
  const w = app.w, grid = w.grid, R = grid.R, BK = 3 * R; // (buckets: a side test reaches 6 R, the band's far edge)
  const levels = {}; // "100" | "10" → coast
  let C = null, loading = {};

  function decode(d) {
    const q = d.q || 20;
    return d.chains.map((o) => {
      const n = o.p.length / 2, xs = new Float64Array(n), ys = new Float64Array(n);
      let x = 0, y = 0;
      for (let k = 0; k < n; k++) { x += o.p[2 * k]; y += o.p[2 * k + 1]; xs[k] = x / q; ys[k] = y / q; }
      return { xs, ys, side: o.side };
    });
  }

  const index = (chains) => segIndex(chains, BK);

  // a ring added to P wound one way (positive shoelace area in map units): the mainland's clips fill nonzero, so a
  // chain that crosses itself at an estuary stays land, where even-odd cut it back out as sea (landAt: winding())
  function addWound(P, xs, ys, sign = 1) {
    let a = 0;
    for (let k = 0, j = xs.length - 1; k < xs.length; j = k++) a += (xs[j] - xs[k]) * (ys[j] + ys[k]);
    const rev = Math.sign(a) !== sign, n = xs.length, at = (k) => (rev ? n - 1 - k : k);
    P.moveTo(xs[at(0)], ys[at(0)]);
    for (let k = 1; k <= n; k++) P.lineTo(xs[at(k % n)], ys[at(k % n)]); // (back to the first: closePath takes longer with every one in a path, 650 ms for the band's hexes)
  }

  // the mainland's land polygon (the chain closed over the top of the map, as level() draws it), nonzero: the same
  // test as the land clip the map draws with, by horizontal rows of R (a ray east, the segments of its row)
  function winding(chains, fy) {
    const rows = new Map(), segs = [];
    const add = (ax, ay, bx, by) => { const k = segs.length; segs.push(ax, ay, bx, by); for (let r = Math.floor(Math.min(ay, by) / R); r <= Math.floor(Math.max(ay, by) / R); r++) (rows.get(r) || rows.set(r, []).get(r)).push(k); };
    for (const ch of chains) {
      const n = ch.xs.length;
      for (let k = 0; k + 1 < n; k++) add(ch.xs[k], ch.ys[k], ch.xs[k + 1], ch.ys[k + 1]);
      add(ch.xs[n - 1], ch.ys[n - 1], ch.xs[n - 1], fy); add(ch.xs[n - 1], fy, ch.xs[0], fy); add(ch.xs[0], fy, ch.xs[0], ch.ys[0]);
    }
    return (x, y) => {
      let wn = 0;
      for (const k of rows.get(Math.floor(y / R)) || []) {
        const ay = segs[k + 1], by = segs[k + 3];
        if ((ay > y) === (by > y)) continue;
        const ax = segs[k], bx = segs[k + 2], xi = ax + ((y - ay) * (bx - ax)) / (by - ay);
        if (xi > x) wn += by > ay ? 1 : -1;
      }
      return wn !== 0;
    };
  }

  function insideRing(it, x, y) {
    const b = it.box, xs = it.xs, ys = it.ys;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    let c = false; // (even-odd, as the islands' clips: S.rings, S.notIsl)
    for (let k = 0, j = xs.length - 1; k < xs.length; j = k++) if ((ys[k] > y) !== (ys[j] > y) && x < ((xs[j] - xs[k]) * (y - ys[k])) / (ys[j] - ys[k]) + xs[k]) c = !c;
    return c;
  }

  // built once, from the first level that arrives: the band, the donors, the islands in it, the surf's loop
  function setup(chains) {
    const n = grid.size, band = new Uint8Array(n), water = w.water, owner = w.raw?.owner, at = index(chains);
    const near = new Uint8Array(n);
    for (const ch of chains) for (let k = 0; k + 1 < ch.xs.length; k++) {
      const L = Math.hypot(ch.xs[k + 1] - ch.xs[k], ch.ys[k + 1] - ch.ys[k]), m = Math.max(1, Math.ceil(L / (R / 2)));
      for (let t = 0; t <= m; t++) {
        const c = grid.cellAt(ch.xs[k] + ((ch.xs[k + 1] - ch.xs[k]) * t) / m, ch.ys[k] + ((ch.ys[k + 1] - ch.ys[k]) * t) / m);
        if (c >= 0) near[c] = 1;
      }
    }
    for (let ring = 0; ring < 2; ring++) { const add = []; for (let c = 0; c < n; c++) if (near[c] === 1) for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && !near[j]) add.push(j); } for (const j of add) near[j] = 1; }
    const sea = (c) => water[c] && water[c] !== WATER_LAKE;
    for (let c = 0; c < n; c++) {
      let on = near[c] === 1;
      if (!on) { // the grid's own sea shore within 4 R of it: drawn from the OSM coast too (no second shoreline beside it)
        let shore = false;
        for (let d = 0; d < 6 && !shore; d++) { const j = grid.neighbour(c, d); if (j >= 0 && (sea(c) ? !water[j] : sea(j))) shore = true; }
        on = shore && (at(grid.cx(c), grid.cy(c), "d2") ?? Infinity) <= (4 * R) ** 2;
      }
      if (!on || (owner && !water[c] && owner[c] === FOREIGN)) continue;
      let lake = water[c] === WATER_LAKE;
      for (let d = 0; d < 6 && !lake; d++) { const j = grid.neighbour(c, d); lake = j >= 0 && water[j] === WATER_LAKE; }
      // (a sea hex on a neighbour's shore only: that shore is the grid's, drawn whole; in the band its sea was painted over
      // the neighbour's land in hex steps and its shore cut short beside the OSM coast's end, Hà Tiên and Móng Cái)
      if (owner && water[c] && !lake) {
        let fo = false, vn = false;
        for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && !water[j]) owner[j] === FOREIGN ? (fo = true) : (vn = true); }
        lake = fo && !vn;
      }
      if (!lake) band[c] = 1; // (a lake, a lagoon and the hexes round it: the grid's, BACKLOG residue where OSM differs)
    }
    // the islands in the band (every islands2d ring, the ones the grid joined to the mainland included). One ring per
    // piece of land: a ring inside a bigger one (the same island read twice, an islet in a lagoon) is left out, and one
    // on the mainland's side of the coast, else the even-odd clips below would cut it back out as sea. Every hex under a
    // kept island's outline box then joins the band (Cát Bà's hexes, the grid's lobes round Lan Hạ's islets: the sea
    // there is the sea between the real outlines, the land theirs), and the islands those hexes bring in are taken in
    // turn: an islet whose hex only Cát Bà's box brought in was left an unfilled ring (index.js leaves a band islet's
    // ground to this layer)
    const inBand = (it) => { const b = it.box; for (const [x, y] of [[b[0], b[1]], [b[2], b[3]], [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]]) { const c = grid.cellAt(x, y); if (c >= 0 && band[c]) return true; } return false; };
    const area = (it) => (it.box[2] - it.box[0]) * (it.box[3] - it.box[1]);
    const isles = [], tried = new Set(), byCell = new Map(), put = (c, it) => (byCell.get(c) || byCell.set(c, []).get(c)).push(it);
    for (let fresh = islandRings().filter(inBand); fresh.length; fresh = islandRings().filter((it) => !tried.has(it) && inBand(it))) {
      fresh.sort((a, b) => area(b) - area(a));
      const kept = [];
      for (const it of fresh) {
        tried.add(it);
        const x = it.xs[0], y = it.ys[0], c = grid.cellAt(x, y);
        if (at(x, y) || (byCell.get(c) || []).some((o) => insideRing(o, x, y) || insideRing(o, (it.box[0] + it.box[2]) / 2, (it.box[1] + it.box[3]) / 2))) continue; // (inside another ring, or on the mainland's side: a river island)
        kept.push(it);
        const b = it.box, seen = new Set();
        for (let yy = b[1] - R; yy <= b[3] + R; yy += R / 2) for (let xx = b[0] - R; xx <= b[2] + R; xx += R / 2) { const q = grid.cellAt(xx, yy); if (q >= 0 && !seen.has(q)) { seen.add(q); put(q, it); } }
      }
      isles.push(...kept);
      for (const it of kept) {
        const b = it.box;
        for (let y = b[1]; y <= b[3] + R / 2; y += R / 2) for (let x = b[0]; x <= b[2] + R / 2; x += R / 2) {
          const q = grid.cellAt(Math.min(x, b[2]), Math.min(y, b[3]));
          if (q < 0 || band[q] || water[q] === WATER_LAKE || (owner && !water[q] && owner[q] === FOREIGN)) continue;
          let lake = false;
          for (let d = 0; d < 6 && !lake; d++) { const j = grid.neighbour(q, d); lake = j >= 0 && water[j] === WATER_LAKE; }
          if (!lake) band[q] = 1;
        }
      }
    }
    const isleAt = (x, y) => { for (const it of byCell.get(grid.cellAt(x, y)) || []) if (insideRing(it, x, y)) return true; return false; };
    // a water hex of the band gets its ground from its nearest land hex (terrain.js donor), passed along the band
    const donor = new Int32Array(n).fill(-1);
    for (let c = 0; c < n; c++) if (band[c] && water[c]) for (let d = 0; d < 6 && donor[c] < 0; d++) { const j = grid.neighbour(c, d); if (j >= 0 && !water[j]) donor[c] = j; }
    for (let more = true; more;) {
      more = false;
      for (let c = 0; c < n; c++) {
        if (!band[c] || !water[c] || donor[c] >= 0) continue;
        for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && band[j] && donor[j] >= 0) { donor[c] = donor[j]; more = true; break; } }
      }
    }
    // paths: the band's hexes, the rest (even-odd with a frame), and the islands' rings
    const K = grid.corners, bandPath = new Path2D(), rings = new Path2D();
    for (let c = 0; c < n; c++) if (band[c]) { const x = grid.cx(c), y = grid.cy(c); bandPath.moveTo(x + K[0][0], y + K[0][1]); for (let k = 1; k < 6; k++) bandPath.lineTo(x + K[k][0], y + K[k][1]); bandPath.closePath(); }
    for (const it of isles) { rings.moveTo(it.xs[0], it.ys[0]); for (let k = 1; k < it.xs.length; k++) rings.lineTo(it.xs[k], it.ys[k]); rings.closePath(); }
    const fr = [-50 * R, -50 * R, grid.cols * 2 * R + 100 * R, grid.rows * 2 * R + 100 * R];
    const notBand = new Path2D(); notBand.rect(...fr); notBand.addPath(bandPath);
    const notIsl = new Path2D(); notIsl.rect(...fr); notIsl.addPath(rings); // (even-odd: off every island)
    return { band, donor, isleAt, bandPath, notBand, rings, notIsl, fr, isles };
  }

  // per level: the side test, the mainland's land polygon (the chain closed round its land side, off the grid), the
  // sea and land clips, and the shore loops with their coast kinds (from the grid shore hex just inland)
  function kindsOf(L) { // (into L.kinds: the surf's copy shares it)
    const K = w.coastKind;
    if (K) for (let k = 0; k < L.x.length; k++) for (const f of [0.35, 0.8, 0.05, 1.3]) { const c = grid.cellAt(L.x[k] - L.nx[k] * R * f, L.y[k] - L.ny[k] * R * f); if (c >= 0 && K[c] !== 255) { L.kinds[k] = K[c]; break; } }
    return L;
  }
  async function level(chains, S) {
    const sideAt = winding(chains, S.fr[1]);
    await task();
    const land = new Path2D(), sea = new Path2D(), f = S.fr, fy = f[1];
    addWound(sea, [f[0], f[0] + f[2], f[0] + f[2], f[0]], [f[1], f[1], f[1] + f[3], f[1] + f[3]], -1); // (the frame the other way: sea = frame − land)
    for (const ch of chains) {
      // closed over the top of the map through the land side: a chain with the land on its right (side -1) runs north
      // up the coast (Hà Tiên → Móng Cái), so its land lies west: up from its end, west, and down to its start
      const xs = Array.from(ch.xs).concat([ch.xs[ch.xs.length - 1], ch.xs[0]]), ys = Array.from(ch.ys).concat([fy, fy]);
      addWound(land, xs, ys); addWound(sea, xs, ys);
    }
    await task();
    const loops = chains.map((ch) => {
      // resampled every ~0.6 km (the grid's smoothed shore spacing): the surf's runs and the kinds' rims
      const X = [], Y = [];
      for (let k = 0; k + 1 < ch.xs.length; k++) {
        const L = Math.hypot(ch.xs[k + 1] - ch.xs[k], ch.ys[k + 1] - ch.ys[k]), m = Math.max(1, Math.round(L / 3));
        for (let t = 0; t < m; t++) { X.push(ch.xs[k] + ((ch.xs[k + 1] - ch.xs[k]) * t) / m); Y.push(ch.ys[k] + ((ch.ys[k + 1] - ch.ys[k]) * t) / m); }
      }
      const m = X.length, L = { x: Float64Array.from(X), y: Float64Array.from(Y), nx: new Float64Array(m), ny: new Float64Array(m), at: new Uint8Array(m), kinds: new Uint8Array(m).fill(255) };
      for (let k = 0; k < m; k++) {
        const a = Math.max(0, k - 1), b = Math.min(m - 1, k + 1), tx = L.x[b] - L.x[a], ty = L.y[b] - L.y[a], tl = Math.hypot(tx, ty) || 1;
        [L.nx[k], L.ny[k]] = ch.side < 0 ? [-ty / tl, tx / tl] : [ty / tl, -tx / tl];
      }
      return kindsOf(L);
    });
    // the surf's copy: smoothed at the wash's own reach (up to ~R: ext/motion, ext/land), a moving average over ±8
    // points ×3, and none where that runs onto the land, so the wash's offset lines neither loop round a jagged headland
    // nor start on the land; the waterline and the rims keep the exact coast
    await task();
    const near = index(chains); // (the nearest stretch of the exact coast)
    await task();
    const surf = loops.map((L) => {
      const m = L.x.length, W = 8;
      let x = Array.from(L.x), y = Array.from(L.y);
      for (let pass = 0; pass < 3; pass++) {
        const nx = x.slice(), ny = y.slice();
        for (let k = 0; k < m; k++) { let sx = 0, sy = 0, c = 0; for (let j = Math.max(0, k - W); j <= Math.min(m - 1, k + W); j++) { sx += x[j]; sy += y[j]; c++; } nx[k] = sx / c; ny[k] = sy / c; }
        x = nx; y = ny;
      }
      const o = { ...L, x: Float64Array.from(x), y: Float64Array.from(y), nx: new Float64Array(m), ny: new Float64Array(m), at: new Uint8Array(m) };
      for (let k = 0; k < m; k++) {
        const a = Math.max(0, k - 2), b = Math.min(m - 1, k + 2), tx = o.x[b] - o.x[a], ty = o.y[b] - o.y[a], tl = Math.hypot(tx, ty) || 1;
        [o.nx[k], o.ny[k]] = chains[0].side < 0 ? [-ty / tl, tx / tl] : [ty / tl, -tx / tl];
        // (smoothed onto the land, a headland's tip, or more than SURF_DEV from the exact coast, across a bay or an estuary
        // the average cut: no wash there; else its offset crest ran out over open water as a zig-zag, owner 2026-12-03)
        if (sideAt(o.x[k], o.y[k]) || (near(o.x[k], o.y[k], "d2") ?? Infinity) > (SURF_DEV * R) ** 2) o.at[k] = 1;
      }
      return o;
    });
    return { chains, sideAt, land, sea, loops, surf, kindsFor: w.coastKind };
  }

  let S = null;
  // the land landAt has, as clips for the "on land only" layers (water.js clipLand, fillWater, strokeOnLand): with L the
  // grid's land, B the band and C the coast's land, land = (L ∪ B) ∩ (C ∪ ¬B) and water = (¬L ∪ B) ∩ (¬C ∪ ¬B), each a
  // pair of nonzero paths (the grid's shore loops all keep the land on one side: sL, the mainland loop's turn)
  function clips(C) {
    const GL = shoreLoops(w), f = S.fr, fx = [f[0], f[0] + f[2], f[0] + f[2], f[0]], fyy = [f[1], f[1], f[1] + f[3], f[1] + f[3]];
    const big = GL.reduce((a, b) => (b.x.length > a.x.length ? b : a));
    let a = 0;
    for (let k = 0, j = big.x.length - 1; k < big.x.length; j = k++) a += (big.x[j] - big.x[k]) * (big.y[j] + big.y[k]);
    const sL = Math.sign(a) || 1, K = grid.corners, hx = new Array(6), hy = new Array(6);
    const grid_ = (P) => { for (const L of GL) { P.moveTo(L.x[0], L.y[0]); for (let k = 1; k < L.x.length; k++) P.lineTo(L.x[k], L.y[k]); P.lineTo(L.x[0], L.y[0]); } };
    const hexes = (P, sign) => { for (let c = 0; c < grid.size; c++) if (S.band[c]) { const x = grid.cx(c), y = grid.cy(c); for (let k = 0; k < 6; k++) { hx[k] = x + K[k][0]; hy[k] = y + K[k][1]; } addWound(P, hx, hy, sign); } };
    const coast = (P, sign) => {
      for (const ch of C.chains) addWound(P, Array.from(ch.xs).concat([ch.xs[ch.xs.length - 1], ch.xs[0]]), Array.from(ch.ys).concat([f[1], f[1]]), sign);
      for (const it of S.isles) addWound(P, it.xs, it.ys, sign);
    };
    const x = new Path2D(), y = new Path2D(), xw = new Path2D(), yw = new Path2D();
    grid_(x); hexes(x, sL);
    addWound(y, fx, fyy, 1); hexes(y, -1); coast(y, 1);
    addWound(xw, fx, fyy, -sL); grid_(xw); hexes(xw, -sL);
    addWound(yw, fx, fyy, 1); addWound(yw, fx, fyy, 1); coast(yw, -1); hexes(yw, -1);
    const pieces = linePieces(C.loops, false).concat(linePieces(S.isles.map((it) => ({ x: it.xs, y: it.ys })), true)); // (the coast's line)
    return { x, y, xw, yw, pieces, band: S.bandPath, notBand: S.notBand };
  }

  const task = () => new Promise((ok) => setTimeout(ok));
  async function set(lvl, d) { // (in tasks: it lands in the middle of a zoom)
    const chains = decode(d);
    if (!S) { S = setup(chains); await task(); }
    const made = await level(chains, S), best = lvl === "10" || !levels["10"];
    await task();
    const clip = best && clips(made);
    levels[lvl] = made;
    if (!best || (lvl !== "10" && levels["10"])) return; // (the finer came meanwhile)
    C = made;
    w.coastCells = S.band;
    w.coastMinRpx = COAST_RPX; // (water.js coastLive: below it the map draws the grid's shore, and so does every layer)
    w.camRpx ??= () => app.cam.scale * R;
    w.coastAt = (x, y) => S.isleAt(x, y) || C.sideAt(x, y);
    w.coastLoops = C.surf; // (water.js surfArcs: rebuilt once per level)
    w.coastClip = clip;
    w.coastV = (w.coastV || 0) + 1; // (render/map.js glyph tiles, ext/layers roads: rebuilt on the new land mask)
    app.requestDraw?.();
  }
  function want(Rpx) {
    if (!islandRings().length) return; // (after islands2d's rings: they are land in the band)
    for (const [lvl, min] of [["100", COAST_RPX], ["10", FINE_RPX]]) {
      if (Rpx < min || levels[lvl] || loading[lvl]) continue;
      loading[lvl] = app.loadData(`coast2d_${lvl}`).then((d) => d?.chains && set(lvl, d)).catch(() => { loading[lvl] = null; });
    }
  }
  w.coastShore = (Rpx) => {
    if (!C || Rpx < COAST_RPX) return null;
    if (C.kindsFor !== w.coastKind) { C.loops.forEach(kindsOf); C.kindsFor = w.coastKind; C.chunks = null; w.coastLoops = C.surf = C.surf.map((L) => ({ ...L })); } // (coast kinds arrived after: ext/water2d)
    return { band: S.band, loops: C.loops, bandPath: S.bandPath, notBand: S.notBand, notIsl: S.notIsl, sea: C.sea, land: C.land, get chunks() { return C.chunks; }, set chunks(v) { C.chunks = v; } };
  };

  app.registerStaticLayer({
    id: "coast2d", z: 45, minRpx: COAST_RPX,
    visible: () => { want(COAST_RPX); return !!C; }, // (minRpx is checked first: the 100 m level from COAST_RPX)
    sig: () => `c${w.coastV || 0}`,
    draw(ctx, vp, _w, o) {
      want(o.Rpx);
      const CO = w.coastShore(o.Rpx);
      if (!CO || o.lens) return;
      // 1. the sea over the band's hexes outside the coast (their land texture, trees, the grid's shore lobes)
      const F = seaField(w), K = grid.corners, { r0, r1, c0, c1 } = grid.range(vp.x0 - R, vp.y0 - R, vp.x1 + R, vp.y1 + R);
      const hex = (P, i, f = 1.05) => { const x = grid.cx(i), y = grid.cy(i); P.moveTo(x + K[0][0] * f, y + K[0][1] * f); for (let k = 1; k < 6; k++) P.lineTo(x + K[k][0] * f, y + K[k][1] * f); P.closePath(); };
      ctx.save(); ctx.clip(CO.bandPath); ctx.clip(CO.sea); ctx.clip(S.notIsl, "evenodd");
      const seaCol = new Map(); // (under the field, which is not opaque: each band hex in its own or its nearest sea hex's colour)
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const i = r * grid.cols + c;
        if (!S.band[i]) continue;
        let j = w.water[i] ? i : -1;
        for (let d = 0; d < 6 && j < 0; d++) { const q = grid.neighbour(i, d); if (q >= 0 && w.water[q] && w.water[q] !== WATER_LAKE) j = q; }
        const col = j >= 0 ? w.colors[j] : OCEAN;
        hex(seaCol.get(col) || seaCol.set(col, new Path2D()).get(col), i);
      }
      for (const [col, P] of seaCol) { ctx.fillStyle = col; ctx.fill(P); }
      if (F) blitSea(ctx, F, vp);
      drawOceanTexture(ctx, vp, { Rpx: o.Rpx });
      ctx.restore(); o.world();
      // 2. inside the coast where the grid drew water: the donor hex's ground (colour, the land field, grain), then its
      // texture and trees (terrain.js, planned from the donor, placed in this hex; landAt keeps them on the land)
      const cells = [];
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = r * grid.cols + c; if (S.donor[i] >= 0) cells.push(i); }
      if (!cells.length) return;
      const byCol = new Map();
      for (const i of cells) {
        const v = w.terrainColors?.[S.donor[i]] || [176, 184, 128], col = `rgb(${v[0] | 0},${v[1] | 0},${v[2] | 0})`;
        hex(byCol.get(col) || byCol.set(col, new Path2D()).get(col), i);
      }
      const LF = baseField(w), SR = shoreRegions(w);
      // (the mainland, nonzero, then the islands, even-odd: the same rules as landAt's winding() and isleAt)
      for (const landClip of [(c) => c.clip(CO.land), (c) => c.clip(S.rings, "evenodd")]) {
        ctx.save(); ctx.clip(CO.bandPath); landClip(ctx); ctx.clip(SR.water, "evenodd");
        for (const [col, P] of byCol) { ctx.fillStyle = col; ctx.fill(P); }
        if (LF) { blitField(ctx, LF, vp); drawGrain(ctx, vp, vp.x0, vp.y0, vp.x1, vp.y1); }
        ctx.restore(); o.world();
        ctx.save(); ctx.clip(CO.bandPath); landClip(ctx);
        if (!landCovers(vp, o.Rpx)) drawTerrainGlyphs(ctx, cells, w, { Rpx: o.Rpx, s: vp.s, bridges: true, donor: S.donor });
        w.landCover?.(ctx, vp, o);
        ctx.restore(); o.world();
      }
    },
  });
}
