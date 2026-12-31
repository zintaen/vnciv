#!/usr/bin/env node
// tools/rail_decks.mjs: how high every street bridge over a railway lies, and the streets that climb to it, worked out over the whole line across the street tiles, and stored by tile: web/data/game/rail_decks.json.
// (Each tile raises its own piece of a bridge by itself and cannot know where the bridge ends or, past its 40 m, that a track lies under it: at 4.2 m the trains went through the decks.)
// For each: the tiles round it, and those its deck runs on into, are put together into one scene; world/bridges.js raises it there by the rule of the town squares; it is let down from the legal 5.3 m over the rail
// step by step until nothing is steeper than its class allows and nothing ends in a step. What cannot even keep the height the tiles gave it is left as it was and listed.
//   --streets: the same for the bridges with less than 4.5 m over a street that passes under them: 4.5 m free wanted (what TCVN 4054:2005 asks over the smaller roads), 2.2 m at least → web/data/game/street_decks.json (--join --streets …)
//   node tools/rail_decks.mjs <streets archive.pmtiles> [--part i/n] [--only x/y,…] [--list] -o out.json          then: node tools/rail_decks.mjs --join out.0.json out.1.json …
import { readFileSync, writeFileSync } from "node:fs";
import { decodeRoads } from "../web/js/core/roads.js";
import { rowEdges } from "../web/js/core/space.js";
import { detectOsmBridges, gradeOf, rampAt } from "../web/js/ext/game/world/bridges.js";
import { lonLatToMap } from "../web/js/core/util.js";
import { crossingsOf, openStreets, thin } from "./street_tiles.mjs";

const A = process.argv.slice(2), arg = (k) => (A.includes(k) ? A[A.indexOf(k) + 1] : null), H = 400, S = 2 * H, SLAB = 0.65, RAILTOP = 0.3, STREETS = A.includes("--streets"), WANT = STREETS ? 4.5 : 5.3, LEAST = STREETS ? 2.2 : 1.3, ROOM = 4.45, HALFPT = 0.005, STEP = 0.1, LOW = 4, STEEPER = 0.03, OUT = `web/data/game/${STREETS ? "street" : "rail"}_decks.json`, LIST = A.includes("--list");
const RULES = ["Heights over the ground of the streets' bridges over railways and of the streets that climb to them, by street tile \"x/y\": rows [bridge, 1 deck | 0 street, OSM way (0: not known), x, y in dm of the tile's frame, height in cm, then each point less the one before, …].",
  STREETS ? "These are the bridges over other streets, not over rails. Wanted: 4.5 m free over the street that passes under (what TCVN 4054:2005 asks over the smaller roads), at least 2.2 m; slopes as for the bridges over rails. Illustrative: the real decks' heights are not in OpenStreetMap." : "Wanted: 5.3 m free above the rail (Decree 16/2026/ND-CP art. 13(2)(c)); slopes at most 5/6/6/7/8 % by class (TCVN 4054:2005 table 15, the grade of a class assumed), up to 3 % more, at most 9 %, where under 4 m would be free. Illustrative: the real decks' heights are not in OpenStreetMap.",
  "Map data © OpenStreetMap contributors, ODbL 1.0; this file is a derived database under the ODbL."];
/** A stored row [tile, kind, way, x, y, cm, then each point less the one before] that rises 1 m in 10 or more somewhere (over 4 m at least): left out, the tile keeps its own. */
const tooSteep = ([, , , ...p]) => { for (let i = 3; i < p.length; i += 3) { const L = Math.hypot(p[i], p[i + 1]) / 10; if (L >= 4 && Math.abs(p[i + 2]) / 100 / L >= 0.1) return true; } return false; };
if (A[0] === "--join") {
  const tiles = {}, left = [], sum = {}; let from = null; const seen = new Set();
  for (const f of A.slice(1).filter((q) => q !== "--streets")) { const d = JSON.parse(readFileSync(f)); from ??= d.archive; if (from !== d.archive) throw new Error("parts of different archives");
    for (const b of d.bridges) { if (seen.has(b.key)) continue; seen.add(b.key); if (!b.rows || b.rows.some(tooSteep)) { left.push(...b.left.map((q) => (b.rows ? { ...q, why: "steeper than 1 in 10" } : q))); continue; } const n = seen.size + (STREETS ? 1e5 : 0); /* (its own numbers: the game reads both files as one) */ left.push(...b.left); for (const [t, ...row] of b.rows) (tiles[t] ||= []).push([n, ...row]); } }
  const doc = { version: 1, source: "h3_osm_vietnam", archive: from, rules: RULES, tiles: Object.fromEntries(Object.entries(tiles).sort(([a], [b]) => (a < b ? -1 : 1))) }; writeFileSync(OUT, JSON.stringify(doc));
  console.log(OUT, `${(JSON.stringify(doc).length / 1000).toFixed(0)} kB, ${Object.keys(tiles).length} tiles, ${seen.size} bridges; under ${WANT} m: ${left.length}`); for (const l of left.sort((a, b) => a.clear - b.clear)) console.log(" ", JSON.stringify(l)); process.exit(0);
}

const { tiles, getTile } = openStreets(A[0]), held = new Set(tiles.map(([x, y]) => `${x}/${y}`)), memo = new Map();
/** One tile's rows cut at its own edge, with their edges and rails, in the frame of tile (cx, cy). */
async function piece(x, y) {
  const k = `${x}/${y}`; if (memo.has(k)) return memo.get(k); if (memo.size > 80) memo.delete(memo.keys().next().value);
  const T = held.has(k) ? await getTile(x, y) : null, out = { rows: [], rails: [] };
  if (T?.roads && T.core) { const all = decodeRoads(T.core).edges, E = rowEdges(T.roads, all);
    for (const r of T.roads) if (r[0] <= 6) { let e = E.get(r); if (!e) { const parts = []; for (let i = 1; i + 3 < r.length; i += 2) parts.push([r[0], ...r.slice(i, i + 4)]); const m = rowEdges(parts, all).values().next().value; if (m) e = { ...m, osm: 0 }; } /* (its middle lies on no edge: the tile does not know its way, 0 there too) */ for (const q of cut(r)) out.rows.push([q, e]); } }
  for (const r of T?.rail || []) if (r[0] === 0) for (const q of cut(r)) out.rails.push(q);
  if (STREETS) { out.real = out.rails; out.rails = under(out.rows); }
  memo.set(k, out); return out;
}
/** The streets that pass under a bridge (a road's or a lane's, meeting it nowhere there), each as 8 m of "track" across it: world/bridges.js then lifts the deck over them as it does over a railway. */
function under(rows) {
  const out = [], up = rows.filter(([r, e]) => e && e.flags & 8 && !(e.flags & 16) && r[0] !== 5), low = rows.filter(([, e]) => !((e?.flags ?? 0) & 24));
  for (const [u] of up) for (let i = 1; i + 3 < u.length; i += 2) for (const [l] of low) for (let j = 1; j + 3 < l.length; j += 2) {
    const [ax, ay, bx, by] = u.slice(i, i + 4), [cx, cy, dx, dy] = l.slice(j, j + 4); if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx) || Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) continue;
    const ux = bx - ax, uy = by - ay, vx = dx - cx, vy = dy - cy, k = ux * vy - uy * vx, L = Math.hypot(vx, vy); if (Math.abs(k) < 1e-6) continue; const t = ((cx - ax) * vy - (cy - ay) * vx) / k, q = ((cx - ax) * uy - (cy - ay) * ux) / k; if (t <= 0 || t >= 1 || q <= 0 || q >= 1) continue;
    const x = ax + ux * t, y = ay + uy * t, close = (r) => { for (let n = 1; n + 1 < r.length; n += 2) if (Math.hypot(r[n] - x, r[n + 1] - y) < 1) return true; return false; }; if (close(u) && close(l)) continue; // (they meet)
    out.push([0, x - (vx / L) * 4, y - (vy / L) * 4, x + (vx / L) * 4, y + (vy / L) * 4]);
  }
  return out;
}
/** The pieces of a row inside the tile's own box. */
function cut(row) {
  const out = []; let cur = null; const add = (x, y) => { if (!cur) out.push((cur = [row[0]])); const n = cur.length; if (n > 2 && Math.hypot(cur[n - 2] - x, cur[n - 1] - y) < 0.01) return; cur.push(x, y); };
  for (let i = 1; i + 3 < row.length; i += 2) {
    const ax = row[i], ay = row[i + 1], dx = row[i + 2] - ax, dy = row[i + 3] - ay; let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, ax + H], [dx, H - ax], [-dy, ay + H], [dy, H - ay]]) { if (p === 0) { if (q < 0) t1 = -1; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p); }
    if (t0 > t1) { cur = null; continue; } if (t0 > 0) cur = null;
    add(ax + dx * t0, ay + dy * t0); add(ax + dx * t1, ay + dy * t1); if (t1 < 1) cur = null;
  }
  return out.filter((q) => q.length > 4);
}
async function sceneOf(set, cx, cy) {
  const roads = [], rail = [], real = [], edges = new Map();
  for (const k of set) { const [x, y] = k.split("/").map(Number), p = await piece(x, y), ox = (x - cx) * S, oy = -(y - cy) * S, mv = (r) => r.map((v, i) => (i === 0 ? v : i % 2 ? v + ox : v + oy)); for (const [r, e] of p.rows) { const q = mv(r); roads.push(q); if (e) edges.set(q, e); } for (const r of p.rails) rail.push(mv(r)); for (const r of p.real || []) real.push(mv(r)); }
  return { roads, rail, real, edges };
}
const node = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
const at = (x, y) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
/** How far along the row the point of it (x, y) is: which segment, and where on it. */
function alongRow(row, x, y) { let b = 9, at = 0; for (let i = 1; i + 3 < row.length; i += 2) { const dx = row[i + 2] - row[i], dy = row[i + 3] - row[i + 1], t = Math.max(0, Math.min(1, ((x - row[i]) * dx + (y - row[i + 1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(row[i] + dx * t - x, row[i + 1] + dy * t - y); if (d < b - 1e-6) { b = d; at = i + 2 * t; } } return at; }
/** The bridges over railways of a scene, those that share a street put together, each with its pieces sampled every 4 m or less: [{ids, lines: [{deck, osm, cls, p: [[x, y, m]]}], cross}] */
function groupsOf(C, br) {
  const over = br.bridges.filter((b) => b.overRail.length), up = new Map(over.map((b) => [b.id, b.id])), top = (i) => { while (up.get(i) !== i) i = up.get(i); return i; }, own = new Map();
  for (const b of over) for (const g of [...b.segments, ...b.ramps.map((r) => r.seg)]) for (const k of [at(g.ax, g.ay), at(g.bx, g.by)]) { if (own.has(k)) up.set(top(b.id), top(own.get(k))); else own.set(k, b.id); }
  const G = new Map(); for (const b of over) { const g = G.get(top(b.id)) || G.set(top(b.id), { ids: [], cross: [], lines: [] }).get(top(b.id)); g.ids.push(b.id); g.cross.push(...b.overRail); }
  for (const g of G.values()) {
    const byRow = new Map(), of = (r) => byRow.get(r) || byRow.set(r, { segs: [], ramps: [] }).get(r); for (const b of br.bridges) if (g.ids.includes(b.id)) { for (const q of b.segments) of(q.row).segs.push(q); for (const q of b.ramps) of(q.seg.row).ramps.push(q); }
    for (const [row, { segs, ramps }] of byRow) {
      const nodes = new Set(); for (let i = 1; i + 1 < row.length; i += 2) nodes.add(node(row[i], row[i + 1])); /* (its own points in the map: where streets can meet) */ const deck = segs.length > 0, osm = C.edges.get(row)?.osm ?? 0, cls = row[0]; let hs = [];
      if (deck) { segs.sort((a, b) => alongRow(row, (a.ax + a.bx) / 2, (a.ay + a.by) / 2) - alongRow(row, (b.ax + b.bx) / 2, (b.ay + b.by) / 2)); hs.push([segs[0].ax, segs[0].ay, segs[0].za]); for (const q of segs) hs.push([q.bx, q.by, q.zb]); }
      else for (let i = 1; i + 3 < row.length; i += 2) {
        const [ax, ay, bx, by] = row.slice(i, i + 4), L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 4)), here = ramps.filter(({ seg: s }) => (Math.hypot(s.ax - ax, s.ay - ay) < 0.01 && Math.hypot(s.bx - bx, s.by - by) < 0.01) || (Math.hypot(s.ax - bx, s.ay - by) < 0.01 && Math.hypot(s.bx - ax, s.by - ay) < 0.01));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n; hs.push([x, y, Math.max(0, ...here.map((q) => rampAt({ ...q, ax: q.seg.ax, ay: q.seg.ay }, x, y, Math.hypot(x - q.seg.ax, y - q.seg.ay), L)))]); }
      }
      if (!deck && !hs.some((q) => q[2] > 0.02)) continue; let p = []; // (a deck whole; of a street only what is raised, and one point on the ground at either end)
      hs.forEach((q, i) => { const keep = deck || q[2] > 0.005 || hs[i - 1]?.[2] > 0.005 || hs[i + 1]?.[2] > 0.005; if (keep) p.push(q); if (!keep || i === hs.length - 1) { if (p.length > 1) g.lines.push({ deck, osm, cls, p, nodes }); p = []; } });
    }
  }
  return [...G.values()];
}
/** The town squares, [X, Y, half side] in metres over the whole country: their streets know nothing of a bridge outside, so at a square's edge a street from it has to be down. */
const SQ = JSON.parse(readFileSync("web/data/game/manifest.json")).cities.map((c) => { const [mx, my] = lonLatToMap(c.lon, c.lat); return [mx * 200, -my * 200, c.half_m]; });
/** What is wrong with a group: its steepest 8 m over its class, the largest step where streets meet and at a square's edge. (cx, cy): the tile whose frame it is in */
function faults(g, C, cx, cy, more = 0) {
  let steep = -1, max = 0, step = 0; const ends = new Map(), grade = gradeOf(Math.min(...g.lines.filter((l) => l.deck).map((l) => l.cls)), more);
  for (const l of g.lines) {
    let s = 0; const d = l.p.map((q, i) => (s += i ? Math.hypot(q[0] - l.p[i - 1][0], q[1] - l.p[i - 1][1]) : 0));
    for (let i = 0, j = 0; i < l.p.length; i++) { while (j < l.p.length - 1 && d[j] - d[i] < 7.9) j++; if (d[j] - d[i] > 3.9) { const v = Math.abs(l.p[j][2] - l.p[i][2]) / (d[j] - d[i]); max = Math.max(max, v); steep = Math.max(steep, v - Math.max(grade, gradeOf(l.cls, more))); } }
    for (const q of l.p) { const k = node(q[0], q[1]); if (!l.nodes.has(k)) continue; (ends.get(k) || ends.set(k, []).get(k)).push(q[2]); }
  }
  const ox = (cx + 0.5) * S, oy = -(cy + 0.5) * S; for (const [X, Y, half] of SQ) if (Math.max(Math.abs(X - ox), Math.abs(Y - oy)) < half + 3 * S) for (const l of g.lines) for (let i = 1; i < l.p.length; i++) {
    const [a, b] = [l.p[i - 1], l.p[i]], d = ([x, y]) => Math.max(Math.abs(x + ox - X), Math.abs(y + oy - Y)) - half, p = d(a), q = d(b); if (p * q < 0) step = Math.max(step, a[2] + ((b[2] - a[2]) * p) / (p - q)); }
  for (const r of C.roads) for (let i = 1; i + 1 < r.length; i += 2) { const k = node(r[i], r[i + 1]), z = ends.get(k); if (z) z.any = (z.any || 0) + 1; }
  const f = new Map(); for (const [k, z] of ends) { step = Math.max(step, Math.max(...z) - Math.min(...z)); if (z.any > z.length) f.set(k, Math.max(...z)); } for (const v of f.values()) step = Math.max(step, v); // (more streets meet there than are raised: one of them stays on the ground)
  return { steep, max, step };
}
/** How high the group's deck lies at (X, Y). */
function over(g, X, Y) {
  let d = 9, h = 0; for (const l of g.lines) if (l.deck) for (let i = 1; i < l.p.length; i++) { const [ax, ay, ha] = l.p[i - 1], [bx, by, hb] = l.p[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy || 1))), e = Math.hypot(ax + dx * t - X, ay + dy * t - Y); if (e < d - 1e-6) { d = e; h = ha + (hb - ha) * t; } }
  return h;
}

const [pi, pn] = (arg("--part") || "0/1").split("/").map(Number), only = arg("--only")?.split(",").map((s) => s.split("/").map(Number)), bridges = [], done = new Set(), T0 = performance.now();
for (const [x, y] of only || tiles.slice(Math.floor((tiles.length * pi) / pn), Math.floor((tiles.length * (pi + 1)) / pn))) {
  const p0 = await piece(x, y); if (!p0.rails.length) continue;
  const here = p0.rows.filter(([r, e]) => e && e.flags & 8 && !(e.flags & 16)).flatMap(([r]) => crossingsOf(r, p0.rails)); if (!here.length) continue;
  const set = new Set(); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) set.add(`${x + i}/${y + j}`);
  let C, br; for (let turn = 0; turn < 40; turn++) { // (on along the decks until they end)
    C = await sceneOf(set, x, y); br = detectOsmBridges({ ...C, ...(STREETS && { rail_top: WANT + RAILTOP + SLAB }) }, () => 0); let more = false;
    for (const b of br.bridges) if (b.overRail.length) for (const s of [...b.segments, ...b.ramps.map((r) => r.seg)]) for (const [px, py] of [[s.ax, s.ay], [s.bx, s.by]]) for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const k = `${x + Math.round((px + dx) / S)}/${y - Math.round((py + dy) / S)}`; if (!set.has(k) && held.has(k)) { set.add(k); more = true; } }
    if (!more) break;
  }
  const G0 = groupsOf(C, br).filter((g) => g.cross.some(([X, Y]) => here.some((c) => Math.hypot(c[0] - X, c[1] - Y) < 0.5)));
  const was = detectOsmBridges({ ...C, rail: [] }, () => 0), low = (X, Y, h) => h - SLAB - RAILTOP >= was.lift(X, Y) - SLAB - RAILTOP - 0.02;
  const gl = (X, Y) => `${Math.round(x * S + X)},${Math.round(-y * S + Y)}`;
  for (const g0 of G0) {
    const key = g0.cross.map(([X, Y]) => gl(X, Y)).sort()[0]; if (done.has(key)) continue; done.add(key);
    if (STREETS && (g0.cross.every(([X, Y]) => was.lift(X, Y) - SLAB >= ROOM) || g0.lines.some((l) => l.deck && crossingsOf([0, ...l.p.flatMap(([X, Y]) => [X, Y])], C.real).length))) continue; // (room enough as it is; or one over a railway, which has its rows already)
    let best = null, tried = null;
    for (const more of [0, STEEPER]) { if (more && !(best && Math.min(...best.g.cross.map(([X, Y]) => over(best.g, X, Y))) - SLAB - RAILTOP < LOW)) break; // (a train of 3.8 m would not fit: up to 3 % steeper then, at most 9 %)
    for (let w = WANT; w >= LEAST; w -= 0.25) {
      const b2 = w === WANT && !more ? br : detectOsmBridges({ ...C, steeper: more, rail_top: w + RAILTOP + SLAB }, () => 0), g = w === WANT && !more ? g0 : groupsOf(C, b2).find((q) => q.cross.some(([X, Y]) => gl(X, Y) === key)); if (!g) continue;
      const f = faults(g, C, x, y, more); tried ??= f; if (f.steep <= HALFPT + 1e-6 && f.step <= STEP) { if (g.cross.every(([X, Y]) => low(X, Y, over(g, X, Y)))) best = { g, w, f }; break; } // (lower than the tiles had it: left as it was)
    } }
    const clears = g0.cross.map(([X, Y]) => ({ at: gl(X, Y), tile: `${x + Math.round(X / S)}/${y - Math.round(Y / S)}`, clear: best ? +(over(best.g, X, Y) - SLAB - RAILTOP).toFixed(2) : null, ways: [...new Set(g0.lines.filter((l) => l.deck).map((l) => l.osm))].slice(0, 4), cls: Math.min(...g0.lines.filter((l) => l.deck).map((l) => l.cls)), ...(tried && (tried.steep > HALFPT || tried.step > STEP) && { why: `at ${WANT} m: ${(tried.max * 100).toFixed(1)} %, step ${tried.step.toFixed(2)} m` }) }));
    // (a few metres with nothing to climb on, which the tiles would lay in the trains' way: on the ground, a crossing. 998/289: a track of 11 m, 1.1 m up)
    const flat = !STREETS && !best && g0.cross.every(([X, Y]) => was.lift(X, Y) - SLAB - RAILTOP < 3.55) && g0.lines.filter((l) => l.deck).every((l) => l.p.reduce((m, q, i) => (i ? m + Math.hypot(q[0] - l.p[i - 1][0], q[1] - l.p[i - 1][1]) : 0), 0) < 40);
    if (flat) best = { g: { ...g0, lines: g0.lines.filter((l) => l.deck).map((l) => ({ ...l, p: l.p.map(([X, Y]) => [X, Y, 0]) })), cross: g0.cross }, w: 0, f: { max: 0, step: 0 } };
    const rows = !best ? null : best.g.lines.flatMap((l) => { const out = []; // (each tile's own part and 40 m more, as it holds its streets)
      const T = new Set(l.p.flatMap(([X, Y]) => [-40, 40].flatMap((a) => [-40, 40].map((b) => `${x + Math.round((X + a) / S)}/${y - Math.round((Y + b) / S)}`)))); for (const t of T) { if (!held.has(t)) continue; const [tx, ty] = t.split("/").map(Number), ox = (tx - x) * S, oy = -(ty - y) * S;
        let run = []; l.p.forEach(([X, Y, h], i) => { const u = X - ox, v = Y - oy, inside = Math.max(Math.abs(u), Math.abs(v)) <= H + 40.5; if (inside) run.push([u, v, h]); if (!inside || i === l.p.length - 1) { if (run.length > 1) out.push([t, l.deck ? 1 : 0, l.osm, ...thin(run).flatMap(([a, b, z]) => [Math.round(a * 10), Math.round(b * 10), Math.round(z * 100)]).map((q, k, all) => (k < 3 ? q : q - all[k - 3]))]); run = []; } }); } return out; });
    bridges.push({ key, rows, w: best?.w ?? null, max: best ? +best.f.max.toFixed(3) : null, step: best ? +best.f.step.toFixed(2) : null, n: clears.length, left: clears.filter((c) => !(c.clear >= WANT - 0.03)) });
    if (LIST) console.log(`${x}/${y}`, key, "tiles", set.size, "wanted", best?.w ?? "none", best ? `${(best.f.max * 100).toFixed(1)} % step ${best.f.step.toFixed(2)}` : "", clears.map((c) => c.clear).join(" "), clears.find((c) => c.why)?.why || "");
  }
}
if (arg("-o")) writeFileSync(arg("-o"), JSON.stringify({ archive: A[0].split("/").at(-1), bridges }));
console.log(JSON.stringify({ bridges: bridges.length, crossings: bridges.reduce((s, b) => s + b.n, 0), full: bridges.filter((b) => b.rows && !b.left.length).length, lower: bridges.filter((b) => b.rows && b.left.length).length, none: bridges.filter((b) => !b.rows).length, s: Math.round((performance.now() - T0) / 1000) }));
