// Tile improvements: roads, railroads, ports, airports and freight "trade routes", drawn in code as strategy-map art.
//
// Everything here is drawn into the CACHED static map (see ext/layers/, which registers the layers), never per frame:
//   * Roads and rail come from infrastructure.json as links between neighbouring hex centres. prepareNetwork() turns
//     them into Path2D pieces once (bucketed into ~300 km tiles so a draw only strokes what is on screen). Inside a hex
//     a road with exactly two links of its class is a smooth quadratic curve through the centre, so a run of links
//     reads as one winding road rather than a zigzag; junctions and dead ends are straight spokes. Rail sharing a link
//     with a road is shifted to one side so the two read as parallel lines.
//   * Ports and airports are small painted glyphs (sprites, sized in css px by zoom and by rank / hub class).
//   * Trade routes are dashed caravan arcs between the two anchor cities (the ends of trade.json `path`), weighted by
//     value and coloured by the dominant mode, with a cart / boat / barrel marker at the middle. Static: no animation.
//
// Exports
//   prepareNetwork(w, infra) → net                     once per data load
//   drawRoads(ctx, net, vp, o) / drawRail(ctx, net, vp, o)   world transform (km), o = the static-layer options
//   ROAD_MIN_RPX, MAJOR_MIN_RPX, RAIL2_MIN_RPX           zoom thresholds (hex radius in css px)
//   portTier(port), drawPort(ctx, x, y, sizeKm, opts), drawAirport(ctx, x, y, sizeKm, opts)   (any transform)
//   prepareRoutes(w, trade) → routes; drawTradeRoutes(ctx, routes, vp, o); hitRoute(routes, x, y, Rpx, s)
//   MODE_STYLE                                          per transport mode: colour, dash, marker kind, label
//   routeArc(grid, cellA, cellB, bow) → arc               the trade-route arc geometry (for advisors drawing the same)
//   drawTradeMarker(ctx, kind, x, y, sizePx)              the medallion marker (screen units)
import { bucketPx, deviceScale, getSprite, drawSprite, symbolSprite, SYM } from "./sprites.js";
import { landAt, riverBank } from "./water.js";
import { segDist } from "../../core/util.js";
import { roadGrowth } from "../../core/scale.js";

const H = Math.sqrt(3) / 2; // edge-midpoint distance in hex radii
const TILE_KM = 300;
const DIR_COS = [0, 1, 2, 3, 4, 5].map((d) => Math.cos((d * Math.PI) / 3));
const DIR_SIN = [0, 1, 2, 3, 4, 5].map((d) => Math.sin((d * Math.PI) / 3));

export const ROAD_MIN_RPX = 10; // Expressways and main-line rail from the region view ("mid") in
export const MAJOR_MIN_RPX = 18; // major highways and secondary rail once hexes are big enough to read them
export const RAIL2_MIN_RPX = 18;
const DETAIL_RPX = 30; // cobbles, centre dashes, sleepers

const grounds = new WeakMap(); // bridges array → predicate
/** Where a road or a railway may run (every land line of the network): land, or on a real long bridge
 *  (infrastructure.json bridges), within BRIDGE_REACH of its span.
 *  (Half a hex round any bridge let the hex roads run out over Đà Nẵng's bay beside the Nam Ô bridge, loop 2D: no road
 *  over water but on a mapped bridge.) */
export const BRIDGE_REACH = 0.12; // hex radii
/** (x, y) on a real long bridge (infrastructure.json bridges), within BRIDGE_REACH of its span: a predicate. */
export function onBridge(w, bridges) {
  const r = BRIDGE_REACH * w.grid.R, B = bridges || [];
  return (x, y) => B.some((b) => segDist(x, y, b[0], b[1], b[2], b[3]) <= r);
}
export function roadGround(w, bridges) {
  const key = bridges || grounds;
  let f = grounds.get(key);
  if (!f) {
    const on = onBridge(w, bridges);
    f = (x, y) => (landAt(w, x, y) && !(riverBankAt(w, x, y)?.wide)) || on(x, y);
    grounds.set(key, f);
  }
  return f;
}

/** A road point moved onto the mapped bridge it runs along (infrastructure.json bridges): a hex link that crosses water
 *  is drawn where the real road crosses, not on the hex row beside it (loop 2D r6: Móng Cái's expressway ran 0.8 km south
 *  of its mapped spans, cut into pills on the estuary's sandbars). snap(x, y, dx, dy) → [x, y] onto the nearest span
 *  within SNAP_FULL hex radii whose direction is within 60° of (dx, dy), blended back to (x, y) by SNAP_REACH; null
 *  off every span. One rule for the drawing (buildPieces) and the movers (ext/street/geom.js chainRoads). */
export const SNAP_FULL = 0.2, SNAP_REACH = 0.4; // hex radii
const snaps = new WeakMap(); // bridges array → snap
export function bridgeSnap(R, bridges) {
  if (!bridges?.length) return null;
  let f = snaps.get(bridges);
  if (f) return f;
  const C = 4 * R, cells = new Map(), full = SNAP_FULL * R, reach = SNAP_REACH * R;
  // (only spans in a mapped crossing a hex or more long, its segments joined end to end: a short river bridge keeps the
  // hex road, which crosses there anyway)
  // (ends within 1.5 units joined: the mapped carriageways leave gaps of up to ~1 unit between spans; 237 bridges, once)
  const up = bridges.map((_, i) => i), find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
  bridges.forEach((b, i) => { for (let j = 0; j < i; j++) { const c = bridges[j]; if ([[b[0], b[1]], [b[2], b[3]]].some(([x, y]) => Math.hypot(x - c[0], y - c[1]) < 1.5 || Math.hypot(x - c[2], y - c[3]) < 1.5)) up[find(i)] = find(j); } });
  const len = new Map(); bridges.forEach((b, i) => len.set(find(i), (len.get(find(i)) || 0) + Math.hypot(b[2] - b[0], b[3] - b[1]) / 2)); // (both carriageways: half)
  const long = bridges.filter((_, i) => len.get(find(i)) >= R);
  if (!long.length) return null;
  for (const b of long) for (let gx = Math.floor((Math.min(b[0], b[2]) - reach) / C); gx <= Math.floor((Math.max(b[0], b[2]) + reach) / C); gx++)
    for (let gy = Math.floor((Math.min(b[1], b[3]) - reach) / C); gy <= Math.floor((Math.max(b[1], b[3]) + reach) / C); gy++) {
      const k = `${gx},${gy}`; (cells.get(k) || cells.set(k, []).get(k)).push(b);
    }
  f = (x, y, dx, dy) => {
    const list = cells.get(`${Math.floor(x / C)},${Math.floor(y / C)}`);
    if (!list) return null;
    const dl = Math.hypot(dx, dy) || 1;
    let best = null, bd = reach;
    for (const b of list) {
      const ux = b[2] - b[0], uy = b[3] - b[1], ul = Math.hypot(ux, uy) || 1;
      if (Math.abs((ux * dx + uy * dy) / (ul * dl)) < 0.5) continue; // (a road beside a bridge, not along it: within 60°, a hex chord's slack)
      const t = Math.max(0, Math.min(1, ((x - b[0]) * ux + (y - b[1]) * uy) / (ul * ul))), qx = b[0] + t * ux, qy = b[1] + t * uy, d = Math.hypot(x - qx, y - qy);
      if (d < bd) { bd = d; best = [qx, qy]; }
    }
    if (!best) return null;
    const a = bd <= full ? 1 : (reach - bd) / (reach - full);
    return [x + (best[0] - x) * a, y + (best[1] - y) * a];
  };
  f.near = (x, y) => { const gx = Math.floor(x / C), gy = Math.floor(y / C); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (cells.has(`${gx + i},${gy + j}`)) return true; return false; }; // (a mapped bridge within a few hexes)
  snaps.set(bridges, f);
  return f;
}

/** A road or railway point on a drawn river ribbon (water.js riverBank at BANK_S, widest in map units): null off it,
 *  else {x, y} on its own bank BANK_PAD past the edge; wide on water over 2 × BANK_WIDE (no land line, roadGround).
 *  A crossing keeps its line: each half goes to its own bank. (Loop 2D: 46 road and 7 rail runs along the ribbons.) */
export const BANK_S = 8, BANK_PAD = 0.4, BANK_WIDE = 0.85; // css px per map unit; map units (80 m, 170 m)
const banks = new WeakMap(); // w → {rw: the measured widths (ext/water2d) it was built for, f}
export function riverBankAt(w, x, y) {
  let b = banks.get(w);
  if (!b || b.rw !== w.riverWidths) banks.set(w, (b = { rw: w.riverWidths, f: w.raw?.rivers?.length ? riverBank(w, BANK_S, BANK_PAD) : null }));
  const p = b.f?.(x, y);
  if (p) p.wide = p.hw > BANK_WIDE;
  return p || null;
}

// --- network geometry ----------------------------------------------------------------------------------------------

/** Direction 0..5 from cell a to its neighbour b, or -1. */
function dirTo(grid, a, b) {
  for (let d = 0; d < 6; d++) if (grid.neighbour(a, d) === b) return d;
  return -1;
}

/**
 * Build Path2D pieces for a list of links ([a, b, cls, ...]).
 * classes: the class values in drawing order; each tile gets one Path2D per class.
 * offsetOf(a, b) → km to shift the link sideways (0 = on the centre line). The shift goes to one fixed physical side
 * of the line (below it, leaning right), so it is the same seen from either end and a run of links never swaps sides.
 */
function buildPieces(w, links, classes, offsetOf = null, ground = null, bank = null, snap = null) {
  const { grid } = w;
  const R = grid.R;
  // (a piece leaving the ground is sampled and cut there; one on a river is moved to its bank, bank(x, y) → {x, y} | null)
  const N = 96, px = new Float64Array(N + 1), py = new Float64Array(N + 1);
  const toBank = () => {
    let moved = false;
    if (bank) for (let k = 0; k <= N; k++) {
      const b = bank(px[k], py[k]);
      if (b) { px[k] = b.x; py[k] = b.y; moved = true; }
    }
    return moved;
  };
  // (onto a mapped bridge the piece runs along, bridgeSnap: then drawn as its samples, cut only where still off the ground)
  const snapped = (dx, dy) => { // (dx, dy): the piece's chord, as street/geom.js chainRoads snaps it
    let moved = false;
    if (snap) for (let k = 0; k <= N; k++) {
      const q = snap(px[k], py[k], dx, dy);
      if (q) { px[k] = q[0]; py[k] = q[1]; moved = true; }
    }
    return moved;
  };
  const nearSpan = (dx, dy) => { if (snap) for (let k = 0; k <= N; k++) if (snap(px[k], py[k], dx, dy)) return true; return false; };
  const cut = (p) => {
    let pen = false;
    for (let k = 0; k <= N; k++) {
      if (!ground(px[k], py[k])) { pen = false; continue; }
      if (pen && !ground((px[k - 1] + px[k]) / 2, (py[k - 1] + py[k]) / 2)) pen = false; // (a step from bank to bank over wide water)
      if (pen) p.lineTo(px[k], py[k]); else { p.moveTo(px[k], py[k]); pen = true; }
    }
  };
  // (every third sample first: most pieces are clear and keep their curve)
  const clear = () => { for (let k = 0; k <= N; k += 3) if (!ground(px[k], py[k]) || bank?.(px[k], py[k])) return false; return true; };
  const allOn = () => { for (let k = 0; k <= N; k++) if (!ground(px[k], py[k])) return false; return true; };
  const byCell = new Map(); // cell → [{d, cls, vx, vy}]
  const add = (i, d, cls, vx, vy) => {
    let l = byCell.get(i);
    if (!l) byCell.set(i, (l = []));
    l.push({ d, cls, vx, vy });
  };
  for (const [a, b, cls] of links) {
    const d = dirTo(grid, a, b);
    if (d < 0) continue;
    const off = offsetOf ? offsetOf(a, b) : 0;
    let px = -DIR_SIN[d], py = DIR_COS[d];
    if (py + 0.3 * px < 0) { px = -px; py = -py; }
    add(a, d, cls, off * px, off * py);
    add(b, (d + 3) % 6, cls, off * px, off * py);
  }
  const tiles = new Map(); // "tx,ty" → {x0, y0, x1, y1, paths: {cls: Path2D}}
  for (const [i, list] of byCell) {
    const cx = grid.cx(i), cy = grid.cy(i);
    const key = `${Math.floor(cx / TILE_KM)},${Math.floor(cy / TILE_KM)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, paths: {} }));
    t.x0 = Math.min(t.x0, cx - R); t.y0 = Math.min(t.y0, cy - R);
    t.x1 = Math.max(t.x1, cx + R); t.y1 = Math.max(t.y1, cy + R);
    for (const cls of classes) {
      const mine = list.filter((p) => p.cls === cls);
      if (!mine.length) continue;
      const p = t.paths[cls] || (t.paths[cls] = new Path2D());
      // end of a piece: the shared edge midpoint (+ the link's sideways shift); hub: the centre + the mean shift
      const ends = mine.map((q) => [cx + R * H * DIR_COS[q.d] + q.vx, cy + R * H * DIR_SIN[q.d] + q.vy]);
      let hx = 0, hy = 0;
      for (const q of mine) { hx += q.vx; hy += q.vy; }
      hx = cx + hx / mine.length; hy = cy + hy / mine.length;
      if (mine.length === 2) {
        // a through road: one smooth curve, tangent to both links where it crosses the hex edges
        if (ground) for (let k = 0; k <= N; k++) { const u = k / N, a = 1 - u; px[k] = a * a * ends[0][0] + 2 * a * u * hx + u * u * ends[1][0]; py[k] = a * a * ends[0][1] + 2 * a * u * hy + u * u * ends[1][1]; }
        const dx = ends[1][0] - ends[0][0], dy = ends[1][1] - ends[0][1];
        if (ground && (!clear() || nearSpan(dx, dy)) && (snapped(dx, dy) | toBank() || !allOn())) cut(p);
        else { p.moveTo(ends[0][0], ends[0][1]); p.quadraticCurveTo(hx, hy, ends[1][0], ends[1][1]); }
      } else {
        for (const e of ends) {
          if (ground) for (let k = 0; k <= N; k++) { px[k] = hx + ((e[0] - hx) * k) / N; py[k] = hy + ((e[1] - hy) * k) / N; }
          if (ground && (!clear() || nearSpan(e[0] - hx, e[1] - hy)) && (snapped(e[0] - hx, e[1] - hy) | toBank() || !allOn())) cut(p); // (cut, not left out: the movers run every link, street/geom chainRoads)
          else { p.moveTo(hx, hy); p.lineTo(e[0], e[1]); }
        }
      }
    }
  }
  return [...tiles.values()];
}

/**
 * infrastructure.json → {roads: tiles, rail: tiles, roadLinks: Set, ports, airports, counts}.
 * Road classes: 0 expressway (cao tốc), 1 national highway (quốc lộ). Rail tiers: 0 main, 1 secondary.
 */
export function prepareNetwork(w, infra) {
  const roads = Array.isArray(infra?.roads) ? infra.roads : [];
  const rail = Array.isArray(infra?.rail) ? infra.rail : [];
  const roadLinks = new Map(); // "a,b" → class
  for (const [a, b, cls] of roads) roadLinks.set(a < b ? `${a},${b}` : `${b},${a}`, cls);
  const R = w.grid.R;
  // Rail on a road link runs alongside it (a fifth of a hex to the side); elsewhere on the centre line.
  const railOff = (a, b) => (roadLinks.has(a < b ? `${a},${b}` : `${b},${a}`) ? 0.2 * R : 0);
  const ground = roadGround(w, infra?.bridges), reach = BRIDGE_REACH * R, B = infra?.bridges || [];
  const bank = (x, y) => { const b = riverBankAt(w, x, y); return b && !b.wide && !B.some((q) => segDist(x, y, q[0], q[1], q[2], q[3]) <= reach) ? b : null; };
  const roadTiles = buildPieces(w, roads, [1, 0], null, ground, bank, bridgeSnap(R, infra?.bridges));
  bridgeSpans(w, roads, infra?.bridges || [], roadTiles);
  return {
    roads: roadTiles,
    // (the rail on the same ground: its 5 km hex links ran out over the sea along the coast, Đà Nẵng's bay, Nha Trang,
    // Quảng Ngãi, Nghệ An; owner, Đà Nẵng: a railway over the sea)
    rail: buildPieces(w, rail, [1, 0], railOff, ground, bank),
    roadLinks,
    counts: { roads: roads.length, rail: rail.length },
  };
}

// The real span of each long bridge a road link crosses water by (its midpoint within half a hex of the link): drawn
// as that link's road, so a crossing stays connected now that a hex road over water is cut a short reach off the span
// (roadGround). A bridge no drawn road reaches is left to the bridges layer (ext/poi).
function bridgeSpans(w, links, bridges, tiles) {
  if (!bridges.length || !links.length) return;
  const g = w.grid, R = g.R, byKey = new Map(tiles.map((t) => [`${Math.floor((t.x0 + R) / TILE_KM)},${Math.floor((t.y0 + R) / TILE_KM)}`, t]));
  for (const b of bridges) {
    const mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2;
    let cls = -1, bd = 0.5 * R;
    for (const [a, c, k] of links) { const d = segDist(mx, my, g.cx(a), g.cy(a), g.cx(c), g.cy(c)); if (d < bd) { bd = d; cls = k; } }
    if (cls < 0) continue;
    const key = `${Math.floor(mx / TILE_KM)},${Math.floor(my / TILE_KM)}`;
    let t = byKey.get(key);
    if (!t) { t = { x0: mx - R, y0: my - R, x1: mx + R, y1: my + R, paths: {} }; tiles.push(t); byKey.set(key, t); }
    t.x0 = Math.min(t.x0, b[0], b[2]); t.y0 = Math.min(t.y0, b[1], b[3]); t.x1 = Math.max(t.x1, b[0], b[2]); t.y1 = Math.max(t.y1, b[1], b[3]);
    const p = t.paths[cls] || (t.paths[cls] = new Path2D());
    p.moveTo(b[0], b[1]); p.lineTo(b[2], b[3]);
  }
}

function visibleTiles(tiles, vp, pad) {
  const out = [];
  for (const t of tiles) {
    if (t.x1 < vp.x0 - pad || t.x0 > vp.x1 + pad || t.y1 < vp.y0 - pad || t.y0 > vp.y1 + pad) continue;
    out.push(t);
  }
  return out;
}

function strokeAll(ctx, tiles, cls) {
  for (const t of tiles) if (t.paths[cls]) ctx.stroke(t.paths[cls]);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Road widths in css px at a zoom (exported for the legend / gallery). */
export function roadWidths(Rpx) {
  const g = roadGrowth(Rpx);
  return { inter: clamp(Rpx * 0.095, 1.7, 9) * g, major: clamp(Rpx * 0.06, 1.1, 5.5) * g };
}
/** Lanes of a drawn road of class cls (the class default). */
export const roadLanes = (cls) => (cls ? 2 : 4);

/** Paved expressways (stone kerbs, pale paving, cobble joints when close) and dirt-track national highways. */
export function drawRoads(ctx, net, vp, o) {
  if (!net || o.Rpx < ROAD_MIN_RPX) return;
  const s = vp.s, Rpx = o.Rpx;
  const tiles = visibleTiles(net.roads, vp, 2 * (o.Rpx / s));
  if (!tiles.length) return;
  const { inter, major } = roadWidths(Rpx);
  const fade = clamp((Rpx - ROAD_MIN_RPX) / 4, 0.55, 1); // softer while just switched on
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const a0 = ctx.globalAlpha;
  ctx.globalAlpha = a0 * fade;
  // Major highways: a packed-earth track with a darker rut edge.
  if (Rpx >= MAJOR_MIN_RPX) {
    ctx.strokeStyle = "rgba(74,56,34,.55)";
    ctx.lineWidth = (major + 1.4) / s;
    strokeAll(ctx, tiles, 1);
    ctx.strokeStyle = "#c9ab78";
    ctx.lineWidth = major / s;
    strokeAll(ctx, tiles, 1);
    if (Rpx >= DETAIL_RPX) {
      ctx.strokeStyle = "rgba(120,92,56,.45)";
      ctx.lineWidth = Math.max(0.6, major * 0.18) / s;
      ctx.setLineDash([major * 0.9 / s, major * 1.6 / s]);
      strokeAll(ctx, tiles, 1);
      ctx.setLineDash([]);
    }
  }
  // Expressways: dark stone kerb, pale paving, then (close) a cobble rhythm and a faint crown line.
  ctx.strokeStyle = "rgba(52,40,26,.8)";
  ctx.lineWidth = (inter + 2.2) / s;
  strokeAll(ctx, tiles, 0);
  ctx.strokeStyle = "#a98f63";
  ctx.lineWidth = (inter + 0.8) / s;
  strokeAll(ctx, tiles, 0);
  ctx.strokeStyle = "#e6d6ad";
  ctx.lineWidth = inter / s;
  strokeAll(ctx, tiles, 0);
  if (Rpx >= DETAIL_RPX) {
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(138,112,72,.5)";
    ctx.lineWidth = inter / s; // (joints kerb to kerb: the paving's edge is broken by them, not one long straight step)
    ctx.setLineDash([0.7 / s, inter * 0.75 / s]);
    strokeAll(ctx, tiles, 0);
    ctx.setLineDash([]);
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,250,232,.55)";
    ctx.lineWidth = Math.max(0.6, inter * 0.16) / s;
    strokeAll(ctx, tiles, 0);
  }
  ctx.globalAlpha = a0;
}

/** Railroads: a ballast bed, sleepers (near), a steel line with a bright edge. Secondary lines thinner, nearer. */
export function drawRail(ctx, net, vp, o) {
  if (!net || o.Rpx < ROAD_MIN_RPX) return;
  const s = vp.s, Rpx = o.Rpx;
  const tiles = visibleTiles(net.rail, vp, 2 * (Rpx / s));
  if (!tiles.length) return;
  const fade = clamp((Rpx - ROAD_MIN_RPX) / 4, 0.55, 1);
  const a0 = ctx.globalAlpha;
  ctx.globalAlpha = a0 * fade;
  ctx.lineJoin = "round";
  const tiers = Rpx >= RAIL2_MIN_RPX ? [1, 0] : [0];
  for (const tier of tiers) {
    const k = tier === 0 ? 1 : 0.72;
    const tie = clamp(Rpx * 0.11, 2.6, 9) * k; // sleeper length (css px)
    const steel = clamp(Rpx * 0.022, 0.9, 2.4) * k;
    // ballast bed: a pale casing, so the line reads on dark forest as well as on pale plains
    ctx.lineCap = "round";
    ctx.strokeStyle = Rpx >= 16 ? "rgba(168,154,132,.55)" : "rgba(226,214,190,.5)";
    ctx.lineWidth = (Rpx >= 16 ? tie + 1 : steel + 2.6) / s;
    strokeAll(ctx, tiles, tier);
    if (Rpx >= 16) {
      // sleepers: a dashed line as wide as a sleeper is long
      ctx.lineCap = "butt";
      ctx.strokeStyle = tier === 0 ? "#4a3424" : "rgba(74,52,36,.85)";
      ctx.lineWidth = tie / s;
      const gap = clamp(Rpx * 0.06, 2.2, 6);
      ctx.setLineDash([Math.max(0.9, gap * 0.45) / s, gap / s]);
      strokeAll(ctx, tiles, tier);
      ctx.setLineDash([]);
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = "#2a2522";
    ctx.lineWidth = (steel + (Rpx >= 16 ? 0 : 0.5)) / s;
    strokeAll(ctx, tiles, tier);
    if (Rpx >= DETAIL_RPX) {
      ctx.strokeStyle = "rgba(210,214,222,.7)";
      ctx.lineWidth = Math.max(0.5, steel * 0.35) / s;
      strokeAll(ctx, tiles, tier);
    }
  }
  ctx.globalAlpha = a0;
}

// --- shared sprite helpers -------------------------------------------------------------------------------------------

/** Stamp a sprite of an art box (art units: 1 = half the glyph's size) at (x, y), sizeU user units across. */
function stamp(ctx, key, x, y, size, box, paint) {
  const k = size / 2; // user units per art unit
  const upx = bucketPx(deviceScale(ctx) * k, { min: 3, max: 200 });
  const spr = getSprite(key, upx, box, paint);
  symbolSprite(ctx, spr, x, y, k); // (an icon: a constant size on screen, kept out of the scaled bitmap)
}

const BOX = { x0: -1.25, y0: -1.25, x1: 1.25, y1: 1.25 };

function shadow(g, y = 0.78, rx = 0.9, ry = 0.22, a = 0.32) {
  g.fillStyle = `rgba(20,14,6,${a})`;
  g.beginPath();
  g.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
}

function inkStroke(g, upx, wPx = 1.1, col = "rgba(28,20,10,.9)") {
  g.lineWidth = wPx / upx;
  g.strokeStyle = col;
  g.stroke();
}

// --- ports ----------------------------------------------------------------------------------------------------------

/** 0: 100M+ short tons, 1: 25–100M, 2: under 25M (the research's tonnage tiers). */
export function portTier(p) {
  const t = p?.tons;
  return t == null ? 2 : t >= 1e8 ? 0 : t >= 2.5e7 ? 1 : 2;
}

/**
 * A harbour: timber quay on the water line, a gantry crane (big ports) or a derrick (small ones), and containers
 * for coastal ports or a coal barge for Great Lakes / river ports. Painted upright; size = glyph width (user units).
 */
export function drawPort(ctx, x, y, size, { tier = 1, type = "coastal" } = {}) {
  const river = type === "inland" || type === "great_lakes";
  stamp(ctx, `imp:port:${tier}:${river ? "r" : "c"}`, x, y, size, BOX, (g, upx) => paintPort(g, upx, tier, river));
}

function paintPort(g, upx, tier, river) {
  // water strip under the quay
  g.fillStyle = "#3f7fa6";
  g.beginPath();
  g.moveTo(-1.05, 0.45); g.lineTo(1.05, 0.45); g.lineTo(0.95, 0.95); g.lineTo(-0.95, 0.95); g.closePath();
  g.fill();
  g.strokeStyle = "rgba(220,240,255,.75)";
  g.lineWidth = 1 / upx;
  g.beginPath();
  g.moveTo(-0.8, 0.72); g.quadraticCurveTo(-0.65, 0.64, -0.5, 0.72);
  g.moveTo(0.1, 0.84); g.quadraticCurveTo(0.25, 0.76, 0.4, 0.84);
  g.stroke();
  // timber quay
  g.fillStyle = "#8a6238";
  g.beginPath();
  g.rect(-1.0, 0.28, 2.0, 0.2);
  g.fill();
  inkStroke(g, upx, 1);
  g.strokeStyle = "rgba(40,24,10,.6)";
  g.lineWidth = 0.8 / upx;
  g.beginPath();
  for (let k = -0.8; k <= 0.85; k += 0.27) { g.moveTo(k, 0.48); g.lineTo(k, 0.6); }
  g.stroke();
  if (river) {
    // barge with coal heaps on the water
    g.fillStyle = "#5a4a3a";
    g.beginPath();
    g.moveTo(-0.95, 0.56); g.lineTo(0.15, 0.56); g.lineTo(0.05, 0.78); g.lineTo(-0.85, 0.78); g.closePath();
    g.fill();
    inkStroke(g, upx, 1);
    g.fillStyle = "#24211f";
    g.beginPath();
    g.ellipse(-0.6, 0.57, 0.18, 0.12, 0, Math.PI, 0); g.ellipse(-0.22, 0.57, 0.18, 0.12, 0, Math.PI, 0);
    g.fill();
  } else {
    // stacked containers on the quay
    const box = (bx, by, c) => {
      g.fillStyle = c;
      g.beginPath();
      g.rect(bx, by, 0.36, 0.2);
      g.fill();
      inkStroke(g, upx, 0.9);
    };
    box(-0.95, 0.08, "#c2553a"); box(-0.57, 0.08, "#3a78a8");
    if (tier <= 1) { box(-0.76, -0.12, "#d8a23a"); box(-0.19, 0.08, "#4a8a4a"); }
    if (tier === 0) box(-0.38, -0.12, "#c2553a");
  }
  // crane
  const col = "#d86a2a";
  g.strokeStyle = col;
  g.lineCap = "butt";
  if (tier <= 1) {
    // gantry: two legs, a girder, a boom out over the water
    const h = tier === 0 ? -0.95 : -0.72;
    g.lineWidth = Math.max(1.6 / upx, 0.09);
    g.beginPath();
    g.moveTo(0.25, 0.3); g.lineTo(0.3, h); g.moveTo(0.75, 0.3); g.lineTo(0.7, h);
    g.stroke();
    g.fillStyle = col;
    g.beginPath();
    g.rect(0.12, h - 0.08, 1.0, 0.14);
    g.fill();
    inkStroke(g, upx, 0.9);
    g.strokeStyle = "rgba(30,20,10,.8)";
    g.lineWidth = 0.9 / upx;
    g.beginPath();
    g.moveTo(1.0, h + 0.06); g.lineTo(1.0, 0.1);
    g.stroke();
    g.fillStyle = "#3a3a3a";
    g.fillRect(0.93, 0.08, 0.14, 0.08);
    // cross bracing
    g.strokeStyle = "rgba(150,60,20,.9)";
    g.lineWidth = 0.9 / upx;
    g.beginPath();
    g.moveTo(0.27, -0.1); g.lineTo(0.73, h + 0.2); g.moveTo(0.73, -0.1); g.lineTo(0.27, h + 0.2);
    g.stroke();
  } else {
    // derrick: mast, jib and a hook
    g.lineWidth = Math.max(1.4 / upx, 0.08);
    g.beginPath();
    g.moveTo(0.45, 0.3); g.lineTo(0.45, -0.55); g.lineTo(0.95, -0.2);
    g.stroke();
    g.strokeStyle = "rgba(30,20,10,.8)";
    g.lineWidth = 0.9 / upx;
    g.beginPath();
    g.moveTo(0.95, -0.2); g.lineTo(0.95, 0.2);
    g.stroke();
  }
  // bollards
  g.fillStyle = "#2a2520";
  for (const bx of [-0.2, 0.55]) { g.beginPath(); g.arc(bx, 0.3, 0.05, 0, Math.PI * 2); g.fill(); }
}

// --- airports -------------------------------------------------------------------------------------------------------

const HUB_ORDER = { L: 0, M: 1, S: 2, N: 3 };
/** 0 large hub … 3 nonhub, 4 cargo-only (no FAA hub class). */
export const airportTier = (a) => (a?.hub && HUB_ORDER[a.hub] != null ? HUB_ORDER[a.hub] : 4);

/**
 * An airfield: a diagonal runway with threshold bars and centre dashes, a terminal and tower for hubs, a hangar for
 * small and cargo fields, a parked plane for large and medium hubs.
 */
export function drawAirport(ctx, x, y, size, { tier = 2 } = {}) {
  stamp(ctx, `imp:air:${tier}`, x, y, size, BOX, (g, upx) => paintAirport(g, upx, tier));
}

function plane(g, upx, x, y, k, rot, col = "#f4f1ea") {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(k, k);
  g.beginPath();
  g.moveTo(0, -1); g.quadraticCurveTo(0.12, -0.9, 0.12, -0.55);
  g.lineTo(0.12, -0.2); g.lineTo(0.95, 0.15); g.lineTo(0.95, 0.32); g.lineTo(0.12, 0.12);
  g.lineTo(0.1, 0.62); g.lineTo(0.38, 0.8); g.lineTo(0.38, 0.92); g.lineTo(0, 0.84);
  g.lineTo(-0.38, 0.92); g.lineTo(-0.38, 0.8); g.lineTo(-0.1, 0.62); g.lineTo(-0.12, 0.12);
  g.lineTo(-0.95, 0.32); g.lineTo(-0.95, 0.15); g.lineTo(-0.12, -0.2); g.lineTo(-0.12, -0.55);
  g.quadraticCurveTo(-0.12, -0.9, 0, -1);
  g.closePath();
  g.fillStyle = col;
  g.fill();
  g.lineWidth = 0.9 / upx / k;
  g.strokeStyle = "rgba(28,24,30,.9)";
  g.stroke();
  g.restore();
}

function paintAirport(g, upx, tier) {
  shadow(g, 0.7, 1.0, 0.26, 0.22);
  // grass apron
  g.fillStyle = "rgba(120,140,80,.55)";
  g.beginPath();
  g.ellipse(0, 0.25, 1.08, 0.62, -0.42, 0, Math.PI * 2);
  g.fill();
  // runway
  const len = tier <= 1 ? 1.12 : tier <= 3 ? 0.95 : 0.88, wid = tier <= 1 ? 0.2 : 0.15;
  g.save();
  g.translate(0, 0.25);
  g.rotate(-0.42);
  g.fillStyle = "#4a4a4e";
  g.beginPath();
  g.rect(-len, -wid / 2, 2 * len, wid);
  g.fill();
  inkStroke(g, upx, 0.9, "rgba(20,20,24,.8)");
  g.strokeStyle = "#f2efe4";
  g.lineWidth = Math.max(0.8 / upx, wid * 0.12);
  g.setLineDash([0.12, 0.09]);
  g.beginPath();
  g.moveTo(-len + 0.22, 0); g.lineTo(len - 0.22, 0);
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 0.8 / upx;
  g.beginPath();
  for (const e of [-1, 1]) for (let k = -2; k <= 2; k++) {
    const yy = (k / 2.6) * (wid / 2);
    g.moveTo(e * (len - 0.04), yy); g.lineTo(e * (len - 0.15), yy);
  }
  g.stroke();
  // second runway for large hubs
  if (tier === 0) {
    g.fillStyle = "#55555a";
    g.beginPath();
    g.rect(-len * 0.7, -0.42, 1.4 * len, wid * 0.8);
    g.fill();
    inkStroke(g, upx, 0.8, "rgba(20,20,24,.7)");
  }
  g.restore();
  if (tier <= 2) {
    // terminal block with blue glazing and a control tower
    const tw = tier === 0 ? 0.95 : tier === 1 ? 0.75 : 0.5;
    g.fillStyle = "#e7e2d6";
    g.beginPath();
    g.rect(-0.95, -0.55, tw, 0.34);
    g.fill();
    inkStroke(g, upx, 1);
    g.fillStyle = "#4a86b8";
    g.fillRect(-0.9, -0.48, tw - 0.1, 0.1);
    g.fillStyle = "#d9d3c4";
    g.beginPath();
    g.rect(-0.95 + tw + 0.04, -0.95, 0.16, 0.74);
    g.fill();
    inkStroke(g, upx, 1);
    g.fillStyle = "#4a86b8";
    g.beginPath();
    g.moveTo(-0.95 + tw - 0.01, -1.02); g.lineTo(-0.95 + tw + 0.25, -1.02);
    g.lineTo(-0.95 + tw + 0.22, -0.88); g.lineTo(-0.95 + tw + 0.02, -0.88); g.closePath();
    g.fill();
    inkStroke(g, upx, 0.9);
  } else {
    // hangar: a curved roof shed (cargo fields get a crate beside it)
    g.fillStyle = tier === 4 ? "#8a8f96" : "#b9a888";
    g.beginPath();
    g.moveTo(-0.95, -0.2); g.lineTo(-0.95, -0.4); g.quadraticCurveTo(-0.65, -0.78, -0.35, -0.4); g.lineTo(-0.35, -0.2);
    g.closePath();
    g.fill();
    inkStroke(g, upx, 1);
    if (tier === 4) {
      g.fillStyle = "#b8874a";
      g.beginPath();
      g.rect(-0.28, -0.42, 0.24, 0.22);
      g.fill();
      inkStroke(g, upx, 0.9);
    }
  }
  if (tier <= 1 || tier === 4) plane(g, upx, 0.55, -0.35, tier === 0 ? 0.48 : 0.4, 0.55, tier === 4 ? "#d9dee6" : "#f4f1ea");
}

// --- trade routes ---------------------------------------------------------------------------------------------------

/** Per transport mode: line colour (saturated, to read on any terrain over a parchment halo), dash pattern (in line widths;
 * null = solid), marker kind and a label. */
export const MODE_STYLE = {
  truck: { color: "#ee8a1e", dash: [2.4, 1.1], marker: "cart", label: "Truck" },
  rail: { color: "#d2402f", dash: [3.2, 0.9], marker: "rail", label: "Rail" },
  water: { color: "#1f8ad2", dash: [2.4, 1.1], marker: "boat", label: "Water" },
  air: { color: "#18a99a", dash: [1.4, 1.2], marker: "plane", label: "Air" },
  multiple: { color: "#9b4fd0", dash: [2.4, 1.1], marker: "cart", label: "Multiple modes" },
  pipeline: { color: "#3a3430", dash: null, dots: "#f0a830", marker: "barrel", label: "Pipeline" },
  other: { color: "#7d7466", dash: [1.6, 1.4], marker: "cart", label: "Other / unknown" },
};

export const TOP_ROUTES = 10; // drawn wider and fully opaque; the rest thinner and lighter

/**
 * The arc between two hexes as the map draws it (world km): a quadratic curve from the west end, bowing by `bow`
 * (a signed fraction of the chord; positive = north). Exported so an advisor can draw the same geometry.
 *   routeArc(grid, cellA, cellB, bow) → {pts: Float64Array [x,y,…], path: Path2D, ends: [ax, ay, bx, by], len, bbox}
 */
export function routeArc(grid, ca, cb, bow = 0.16) {
  let ax = grid.cx(ca), ay = grid.cy(ca), bx = grid.cx(cb), by = grid.cy(cb);
  if (bx < ax) [ax, ay, bx, by] = [bx, by, ax, ay];
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1;
  const nx = dy / d, ny = -dx / d; // left of west→east: up on the map
  const qx = (ax + bx) / 2 + nx * bow * d, qy = (ay + by) / 2 + ny * bow * d;
  const N = 32;
  const pts = new Float64Array((N + 1) * 2);
  for (let k = 0; k <= N; k++) {
    const t = k / N, u = 1 - t;
    pts[2 * k] = u * u * ax + 2 * u * t * qx + t * t * bx;
    pts[2 * k + 1] = u * u * ay + 2 * u * t * qy + t * t * by;
  }
  let len = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < pts.length; k += 2) {
    if (k) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
    x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
  }
  const path = new Path2D();
  path.moveTo(ax, ay);
  path.quadraticCurveTo(qx, qy, bx, by);
  return { pts, path, ends: [ax, ay, bx, by], len, bbox: [x0, y0, x1, y1] };
}

/**
 * trade.json → [{route, a, b, pts: Float64Array [x,y,…] (a sampled arc), path, ends, len, bbox, weight, top, bow, style}],
 * biggest first. Each route is drawn as a gentle arc between its two anchor cities (the ends of trade.json `path`),
 * like a caravan route on a strategy map: arcs keep the 30 routes legible where a road-following drawing would bundle
 * them along the same expressways. Routes that share an anchor fan out (alternating sides, growing bow by rank) so
 * they leave it as a spray rather than a single wedge. Neither form is data: the route data assigns no path.
 */
export function prepareRoutes(w, trade) {
  const { grid } = w;
  const zones = new Map((trade?.zones || []).map((z) => [z.id, z]));
  const val = (r) => r.value_musd ?? r.airlines ?? 0; // freight value (US build) or airlines per air route (Vietnam)
  const list = [...(trade?.routes || [])].sort((p, q) => val(q) - val(p));
  const vmax = Math.max(1, ...list.map(val));
  const seen = new Map(); // anchor cell → routes so far
  const routes = [];
  for (const r of list) {
    const za = zones.get(r.a), zb = zones.get(r.b);
    const ca = Array.isArray(r.path) && r.path.length ? r.path[0] : za?.anchor?.cell;
    const cb = Array.isArray(r.path) && r.path.length ? r.path[r.path.length - 1] : zb?.anchor?.cell;
    if (ca == null || cb == null || ca === cb) continue;
    const ia = seen.get(ca) || 0, ib = seen.get(cb) || 0;
    seen.set(ca, ia + 1);
    seen.set(cb, ib + 1);
    const idx = Math.max(ia, ib);
    const bow = (idx % 2 ? -1 : 1) * Math.min(0.42, 0.12 + 0.08 * Math.ceil(idx / 2));
    const arc = routeArc(grid, ca, cb, bow);
    routes.push({
      route: r, a: za || null, b: zb || null, ...arc, bow,
      weight: Math.sqrt(val(r) / vmax), top: routes.length < TOP_ROUTES,
      style: MODE_STYLE[r.top_mode] || MODE_STYLE.other,
    });
  }
  return routes;
}

/** Route line width in css px at a zoom. */
export function routeWidth(rt, Rpx) {
  const base = clamp(1.3 + Rpx * 0.04, 1.4, 3.8);
  return base * (rt.top ? 1.1 + 1.0 * rt.weight : 0.55 + 0.5 * rt.weight);
}

// Point at fraction t along the polyline.
function along(pts, len, t) {
  let goal = len * t;
  for (let k = 2; k < pts.length; k += 2) {
    const l = Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
    if (goal <= l || k === pts.length - 2) {
      const f = l ? Math.min(1, goal / l) : 0;
      return [pts[k - 2] + (pts[k] - pts[k - 2]) * f, pts[k - 1] + (pts[k + 1] - pts[k - 1]) * f];
    }
    goal -= l;
  }
  return [pts[0], pts[1]];
}

const MARKER_EVERY_PX = 240; // one medallion per this much route on screen (up to 4)

/**
 * Draw the routes (world transform). Smallest first so the biggest flows sit on top. Each is a parchment halo (with a
 * faint dark edge) under dashes in the mode colour; the top routes are wider and opaque, the rest thinner and lighter.
 * Marker medallions every ~240 css px along a route (the top routes at any zoom, the rest from the region view in).
 * opts.highlight: a route object to emphasise (others fade).
 */
export function drawTradeRoutes(ctx, routes, vp, o, opts = {}) {
  if (!routes?.length) return;
  const s = vp.s, Rpx = o.Rpx;
  const pad = 40 / s;
  const shown = [];
  for (let k = routes.length - 1; k >= 0; k--) {
    const rt = routes[k];
    const [x0, y0, x1, y1] = rt.bbox;
    if (x1 < vp.x0 - pad || x0 > vp.x1 + pad || y1 < vp.y0 - pad || y0 > vp.y1 + pad) continue;
    shown.push(rt);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const alphaOf = (rt) => (opts.highlight && opts.highlight !== rt ? 0.3 : rt.top || opts.highlight === rt ? 1 : 0.72);
  for (const rt of shown) {
    const wpx = routeWidth(rt, Rpx);
    const path = rt.path;
    ctx.globalAlpha = alphaOf(rt);
    const halo = wpx * 1.5 + 2;
    ctx.strokeStyle = "rgba(30,20,8,.35)";
    ctx.lineWidth = (halo + 1.4) / s;
    ctx.stroke(path);
    ctx.strokeStyle = "rgba(250,241,214,.9)";
    ctx.lineWidth = halo / s;
    ctx.stroke(path);
    const st = rt.style;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = wpx / s;
    if (st.dash) {
      ctx.lineCap = "butt";
      ctx.setLineDash(st.dash.map((d) => (d * wpx) / s));
    }
    ctx.stroke(path);
    ctx.setLineDash([]);
    ctx.lineCap = "round";
    if (st.dots) {
      // pipeline: amber beads along a dark pipe
      ctx.strokeStyle = st.dots;
      ctx.lineWidth = (wpx * 0.55) / s;
      ctx.setLineDash([0.01 / s, (wpx * 2.4) / s]);
      ctx.stroke(path);
      ctx.setLineDash([]);
    }
  }
  ctx.globalAlpha = 1;
  // anchor studs where routes start and end
  ctx.fillStyle = "#f3e6c4";
  ctx.strokeStyle = "rgba(18,12,6,.8)";
  ctx.lineWidth = 1 / s;
  const studs = new Set();
  for (const rt of shown) for (const k of [0, 2]) {
    const key = `${rt.ends[k]},${rt.ends[k + 1]}`;
    if (studs.has(key)) continue;
    studs.add(key);
    ctx.beginPath();
    ctx.arc(rt.ends[k], rt.ends[k + 1], clamp(2 + Rpx * 0.06, 2.4, 4.5) / s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // markers in screen space, spaced along each route
  const sizeFor = (rt) => clamp(10 + Rpx * 0.22, 11, 19) * (rt.top ? 0.95 + 0.25 * rt.weight : 0.78);
  const m0 = clamp(10 + Rpx * 0.22, 11, 19);
  SYM.law = (rpx) => clamp(10 + rpx * 0.22, 11, 19) / m0;
  o.screen();
  for (const rt of shown) {
    rt._markers = [];
    if (Rpx < 8 && !rt.top) continue;
    const n = clamp(Math.round((rt.len * s) / MARKER_EVERY_PX), 1, 4);
    const size = sizeFor(rt);
    ctx.globalAlpha = alphaOf(rt);
    for (let i = 0; i < n; i++) {
      const [mx, my] = along(rt.pts, rt.len, (i + 0.5) / n);
      const [sx, sy] = o.toScreen(mx, my);
      drawTradeMarker(ctx, rt.style.marker, sx, sy, size, rt.style.color);
      rt._markers.push([mx, my, size / 2]);
    }
  }
  SYM.law = null;
  ctx.globalAlpha = 1;
  o.world();
}

/** The route nearest to (x, y) km within a few css px of its line or one of its markers, or null. */
export function hitRoute(routes, x, y, Rpx, s) {
  let best = null, bestD = Infinity;
  for (const rt of routes || []) {
    const tol = (routeWidth(rt, Rpx) * 0.75 + 4) / s;
    const [x0, y0, x1, y1] = rt.bbox;
    if (x < x0 - tol - 30 / s || x > x1 + tol + 30 / s || y < y0 - tol - 30 / s || y > y1 + tol + 30 / s) continue;
    for (const [mx, my, r] of rt._markers || []) {
      if (Math.hypot(x - mx, y - my) <= (r + 2) / s) return rt;
    }
    const p = rt.pts;
    for (let k = 2; k < p.length; k += 2) {
      const d = segDist(x, y, p[k - 2], p[k - 1], p[k], p[k + 1]);
      if (d < tol && d < bestD) { bestD = d; best = rt; }
    }
  }
  return best;
}

/** A round marker for a route: a bronze-rimmed disk with a cart, boat, train, plane or barrel. Screen units. */
export function drawTradeMarker(ctx, kind, x, y, size, ring = "#c9a45c") {
  stamp(ctx, `imp:mk:${kind}:${ring}`, x, y, size, { x0: -1.2, y0: -1.2, x1: 1.2, y1: 1.3 }, (g, upx) => paintMarker(g, upx, kind, ring));
}

function paintMarker(g, upx, kind, ring) {
  g.fillStyle = "rgba(10,6,2,.35)";
  g.beginPath(); g.arc(0, 0.1, 1.02, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#2a2016";
  g.beginPath(); g.arc(0, 0, 0.98, 0, Math.PI * 2); g.fill();
  g.lineWidth = Math.max(1.4 / upx, 0.14);
  g.strokeStyle = ring;
  g.stroke();
  g.fillStyle = "#f3e6c4";
  g.strokeStyle = "#f3e6c4";
  g.lineWidth = Math.max(1 / upx, 0.09);
  g.beginPath();
  if (kind === "boat") {
    g.moveTo(-0.62, 0.05); g.lineTo(0.62, 0.05); g.lineTo(0.42, 0.38); g.lineTo(-0.45, 0.38); g.closePath();
    g.fill();
    g.beginPath(); g.rect(-0.38, -0.28, 0.3, 0.3); g.rect(-0.04, -0.28, 0.3, 0.3); g.fill();
    g.beginPath(); g.moveTo(-0.7, 0.55); g.quadraticCurveTo(-0.35, 0.45, 0, 0.55); g.quadraticCurveTo(0.35, 0.65, 0.7, 0.55); g.stroke();
  } else if (kind === "rail") {
    g.rect(-0.62, -0.38, 0.7, 0.62); g.rect(0.12, -0.18, 0.5, 0.42);
    g.fill();
    g.fillStyle = "#2a2016";
    g.beginPath(); g.rect(-0.5, -0.26, 0.24, 0.2); g.fill();
    g.fillStyle = "#f3e6c4";
    g.beginPath(); for (const cx of [-0.42, 0, 0.42]) { g.moveTo(cx + 0.14, 0.36); g.arc(cx, 0.36, 0.14, 0, Math.PI * 2); } g.fill();
  } else if (kind === "plane") {
    g.moveTo(0.7, 0); g.lineTo(-0.5, -0.12); g.lineTo(-0.2, -0.62); g.lineTo(-0.38, -0.62); g.lineTo(-0.72, -0.1);
    g.lineTo(-0.72, 0.1); g.lineTo(-0.38, 0.62); g.lineTo(-0.2, 0.62); g.lineTo(-0.5, 0.12); g.closePath();
    g.fill();
  } else if (kind === "barrel") {
    g.ellipse(0, -0.42, 0.4, 0.13, 0, 0, Math.PI * 2);
    g.moveTo(-0.4, -0.42); g.lineTo(-0.4, 0.42); g.ellipse(0, 0.42, 0.4, 0.13, 0, Math.PI, 0, true); g.lineTo(0.4, -0.42);
    g.fill();
    g.strokeStyle = "#2a2016";
    g.lineWidth = Math.max(0.9 / upx, 0.07);
    g.beginPath(); g.moveTo(-0.4, -0.12); g.lineTo(0.4, -0.12); g.moveTo(-0.4, 0.16); g.lineTo(0.4, 0.16); g.stroke();
  } else {
    // covered cart
    g.moveTo(-0.62, 0.15); g.lineTo(0.5, 0.15); g.lineTo(0.5, -0.1); g.quadraticCurveTo(-0.06, -0.75, -0.62, -0.1); g.closePath();
    g.fill();
    g.beginPath(); g.moveTo(0.5, 0.02); g.lineTo(0.78, -0.08); g.stroke();
    g.fillStyle = "#2a2016";
    g.beginPath(); g.moveTo(-0.38, -0.32); g.quadraticCurveTo(-0.06, -0.52, 0.26, -0.32); g.lineWidth = 0.8 / upx; g.strokeStyle = "#2a2016"; g.stroke();
    g.fillStyle = "#f3e6c4";
    g.beginPath(); for (const cx of [-0.38, 0.3]) { g.moveTo(cx + 0.2, 0.38); g.arc(cx, 0.38, 0.2, 0, Math.PI * 2); } g.fill();
    g.fillStyle = "#2a2016";
    g.beginPath(); for (const cx of [-0.38, 0.3]) { g.moveTo(cx + 0.06, 0.38); g.arc(cx, 0.38, 0.06, 0, Math.PI * 2); } g.fill();
  }
}
