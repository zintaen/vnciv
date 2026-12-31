#!/usr/bin/env node
// tools/deck_cuts.mjs: how high a street bridge lies where the side of a street tile cuts it, for the straight line from its one end to its other: kept in web/data/game/rail_decks.json as rows [-1, 2, 0, x, y (dm in the tile's frame), cm over the ground].
// And the decks whose heights are stored (rail_decks.json, street_decks.json: worked out over level ground) are raised to that same line where the ground under them falls away: one lay on the river between its high banks (Lào Cai's Cầu Phú Thịnh again).
// (A tile knows its own 40 m only: it laid every deck 4.2 m over the ground at its side, and a bridge from bank to bank high over a river went down to the water there and up again. Lào Cai's Cầu Phú Thịnh: from 15 m to 6 m and back to 13 m.)
//   node tools/deck_cuts.mjs <streets archive.pmtiles> [--web FOLDER] [--write]      reads the country's heights as the game does (web/data/game/country.json); from FOLDER what is not in this tree's web/; without --write only the count
import { closeSync, existsSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { decodeRoads } from "../web/js/core/roads.js";
import * as K from "../web/js/ext/game/country.js";
import { heightIn } from "../web/js/ext/game/countrylife.js";
import { openStreets, thin } from "./street_tiles.mjs";

const S = 800, M = K.M_PER_UNIT, OUT = "web/data/game/rail_decks.json", WIDE = 5, LEAST = 0.5, WEB = process.argv[process.argv.indexOf("--web") + 1]; // (m: a deck's half width that has to come out of a slope; less over the ground is not worth a row)
/** Bridges whose height over the ground is published: none lies higher. */
const TALL = JSON.parse(readFileSync(new URL("../pipeline/build/bridge_heights.json", import.meta.url))).ways, most = (osm, up) => Math.min(up, TALL[osm]?.m ?? Infinity);
const { tiles, getTile } = openStreets(process.argv[2]), held = new Set(tiles.map((t) => t.join("/"))), ways = new Map();
K.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => { const q = new URL(u).pathname, p = existsSync("web" + q) ? "web" + q : WEB + q, m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!m) return new Response(readFileSync(p)); const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 }); } });
for (const [x, y] of tiles) { const T = await getTile(x, y); if (!T?.core) continue; const ox = (x + 0.5) * S, oy = -(y + 0.5) * S;
  for (const e of decodeRoads(T.core).edges) if (e.flags & 8 && !(e.flags & 16) && e.cls !== 5 && e.cls !== 7) { const p = Array.from(e.pts, (v, i) => v + (i % 2 ? oy : ox)), k = [p[0], p[1], p.at(-2), p.at(-1)].map((v) => Math.round(v)).join(); if (!ways.has(k) || ways.get(k).length < p.length) ways.set(k, Object.assign(p, { osm: e.osm })); } }
const ends = new Map(), at = (x, y) => `${Math.round(x)},${Math.round(y)}`; for (const w of ways.values()) for (const [x, y] of [[w[0], w[1]], [w.at(-2), w.at(-1)]]) (ends.get(at(x, y)) || ends.set(at(x, y), []).get(at(x, y))).push(w);
const near = (x, y) => [0, 1, -1].flatMap((a) => [0, 1, -1].flatMap((b) => ends.get(at(x + a, y + b)) || [])).sort((p, q) => q.length - p.length); // (the longest first: a tile may hold only a piece of a way)
/** On along the bridge from (x, y), the points `run` first, the straightest way at each joint: [m, x, y, its direction] of its end. */
function on(w, run, x, y) {
  const seen = new Set([w]); let m = 0, dx = 0, dy = 0;
  for (let k = 0; k < 60; k++) {
    for (let i = 0; i < run.length; i += 2) { const d = Math.hypot(run[i] - x, run[i + 1] - y); if (d > 0.01) { dx = (run[i] - x) / d; dy = (run[i + 1] - y) / d; } m += d; x = run[i]; y = run[i + 1]; }
    let best = null, c = 0.5; for (const q of near(x, y)) if (!seen.has(q)) { const back = Math.hypot(q[0] - x, q[1] - y) > 1.5, p = back ? Array.from({ length: q.length }, (_, i) => q[q.length - 2 - (i - (i % 2)) + (i % 2)]) : q, L = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1, s = ((p[2] - p[0]) * dx + (p[3] - p[1]) * dy) / L; if (s > c) { c = s; best = [q, p]; } }
    if (!best) break; seen.add(best[0]); run = best[1];
  }
  return [m, x, y, dx, dy];
}
const s9 = K.side(9), t9 = new Map(), ground = async (x, y) => { const u = x / M, v = -y / M, X = Math.floor(u / s9), Y = Math.floor(v / s9), k = `${X}/${Y}`;
  if (!t9.has(k)) { if (t9.size > 60) t9.delete(t9.keys().next().value); const t = await K.getTile(9, X, Y).catch(() => null), f = t && (await K.fineHeights(X, Y).catch(() => null)); t9.set(k, t && (f ? K.withFine(t, f) : t)); } const t = t9.get(k); return t ? heightIn(t, (u - X * s9) * M, (v - Y * s9) * M) : null; };
const high = async ([, x, y, dx, dy]) => { const h = []; for (const v of [-WIDE, 0, WIDE]) h.push(await ground(x - dy * v, y + dx * v)); return h.includes(null) ? null : Math.max(...h); };
const rows = {}, best = new Map(), hist = { all: 0, over: 0, m2: 0, m5: 0, m10: 0 }, top = [], cross = [];
for (const w of ways.values()) for (let i = 0; i + 3 < w.length; i += 2) for (const c of [0, 1]) { const a = w[i + c], b = w[i + 2 + c]; for (let q = Math.ceil(Math.min(a, b) / S) * S; q < Math.max(a, b); q += S) { if (q === a) continue; const t = (q - a) / (b - a); cross.push([w, i, w[i] + (w[i + 2] - w[i]) * t, w[i + 1] + (w[i + 3] - w[i + 1]) * t, c]); } }
cross.sort((p, q) => Math.floor(p[2] / 6400) - Math.floor(q[2] / 6400) || p[3] - q[3]);
for (const [w, i, x, y, c] of cross) {
  const back = []; for (let k = i; k >= 0; k -= 2) back.push(w[k], w[k + 1]);
  const A = on(w, back, x, y), B = on(w, w.slice(i + 2), x, y), za = await high(A), zb = await high(B), g = await ground(x, y); if (za == null || zb == null || g == null) continue;
  // (the same way whole in one tile and cut short in another: the longest line counts, the short one ended in mid air, on the ground of the valley)
  const key = `${w.osm}/${Math.round(x)}/${Math.round(y)}`; if ((best.get(key)?.[0] ?? 0) >= A[0] + B[0]) continue; best.set(key, [A[0] + B[0], x, y, c, za, zb, A[0], B[0], g, w.osm]);
}
for (const [, x, y, c, za, zb, a, b, g, osm] of best.values()) {
  hist.all++; const up = most(osm, za + ((zb - za) * a) / (a + b || 1) - g); if (up < LEAST) continue; hist.over++; if (up > 2) hist.m2++; if (up > 5) hist.m5++; if (up > 10) hist.m10++;
  const two = c ? [0, 1].map((d) => [Math.floor(x / S), Math.round(-y / S) - d]) : [0, 1].map((d) => [Math.round(x / S) - d, Math.floor(-y / S)]);
  for (const [X, Y] of two) if (held.has(`${X}/${Y}`)) (rows[`${X}/${Y}`] ||= []).push([-1, 2, 0, Math.round((x - (X + 0.5) * S) * 10), Math.round((y + (Y + 0.5) * S) * 10), Math.round(up * 100)]);
  top.push([+up.toFixed(1), two[0].join("/"), Math.round(a), Math.round(b)]);
}
if (!best.size && cross.length) throw new Error("no ground anywhere: is the country archive that web/data/game/country.json names here (web/dev/country, or --web)?"); // (it wrote both tables without one raised deck)
const byWay = new Map(), raised = { decks: 0, points: 0, m1: 0, m5: 0, unknown: 0, bridges: new Set(), ways: new Set(), steep: [], was: 0 }, STEP = 8; for (const w of ways.values()) (byWay.get(w.osm) || byWay.set(w.osm, []).get(w.osm)).push(w);
const endsOf = async (w) => { const back = Array.from({ length: w.length - 2 }, (_, i) => w[w.length - 4 - (i - (i % 2)) + (i % 2)]), A = on(w, back, w.at(-2), w.at(-1)), B = on(w, w.slice(2), w[0], w[1]); return [A[0], await high(A), B[0], await high(B)]; };
/** How high the straight line between the ends of way osm's bridge lies over the ground at (x, y); 0: not on it. */
async function lineOver(osm, x, y) {
  let far = -1, w = null, m = 0; for (const q of byWay.get(osm) || []) { let d = 1.5, on1 = -1; for (let i = 0, s = 0; i + 3 < q.length; i += 2) { const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], L = Math.hypot(dx, dy) || 1, t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / (L * L))), e = Math.hypot(q[i] + dx * t - x, q[i + 1] + dy * t - y); if (e < d - 1e-6) { d = e; on1 = s + L * t; } s += L; }
    if (on1 < 0) continue; q.ends ??= await endsOf(q); if (q.ends[0] + q.ends[2] > far) { far = q.ends[0] + q.ends[2]; w = q; m = on1; } } // (of a way that one tile holds cut short the whole one)
  if (!w) { raised.unknown++; return 0; }
  const [la, za, lb, zb] = w.ends, L = w.reduce((n, v, i) => n + (i > 1 && i % 2 ? Math.hypot(w[i - 1] - w[i - 3], v - w[i - 2]) : 0), 0), a = la - (L - m), b = lb - m, g = await ground(x, y); return za == null || zb == null || g == null ? 0 : most(osm, za + ((zb - za) * a) / (a + b || 1) - g);
}
/** The pieces of a deck of 4 m and more that climb over 12 %. */
async function steep(line, ox, oy) { const o = []; let last = null; for (const [x, y, z] of line) { const q = [x, y, z + ((await ground(x + ox, y + oy)) ?? 0)], L = last ? Math.hypot(q[0] - last[0], q[1] - last[1]) : 9; if (L < 4) continue; if (last && Math.abs(q[2] - last[2]) / L > 0.12) o.push(+(Math.abs(q[2] - last[2]) / L).toFixed(2)); last = q; } return o; }
/** A stored deck, raised to that line where it lies under it. */
async function raise(k, row) {
  const [X, Y] = k.split("/").map(Number), ox = (X + 0.5) * S, oy = -(Y + 0.5) * S, p = [], [c, kind, osm, ...q] = row; if (kind !== 1) return row; for (let i = 3; i < q.length; i++) q[i] += q[i - 3]; for (let i = 0; i < q.length; i += 3) p.push([q[i] / 10, q[i + 1] / 10, q[i + 2] / 100]);
  const out = []; let up = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[i + 1], n = b ? Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP)) : 1; for (let j = 0; j < n; j++) { const [x, y, h] = b ? a.map((v, m) => v + ((b[m] - v) * j) / n) : a, z = await lineOver(osm, x + ox, y + oy); if (z - h > LEAST) { up = Math.max(up, z - h); raised.points++; } out.push([x, y, z - h > LEAST ? z : h]); } }
  if (!up) return row; raised.decks++; raised.bridges.add(c); raised.ways.add(osm); raised.was += (await steep(p, ox, oy)).length; for (const g of await steep(out, ox, oy)) raised.steep.push([k, osm, g]); if (up > 1) raised.m1++; if (up > 5) raised.m5++;
  return [c, kind, osm, ...thin(out).flatMap(([a, b, z]) => [Math.round(a * 10), Math.round(b * 10), Math.round(z * 100)]).map((v, i, all) => (i < 3 ? v : v - all[i - 3]))];
}
const files = [OUT, "web/data/game/street_decks.json"].map((f) => [f, JSON.parse(readFileSync(f))]);
for (const [f, d] of files) { for (const k of Object.keys(d.tiles)) for (const [i, r] of d.tiles[k].entries()) d.tiles[k][i] = await raise(k, r); d.raised = [...new Set([...(d.raised || []), ...raised.ways])].sort((a, b) => a - b); console.log(f, JSON.stringify({ ...raised, bridges: raised.bridges.size, ways: raised.ways.size, steep: raised.steep.length }), JSON.stringify(raised.steep.sort((a, b) => b[2] - a[2]).slice(0, 12))); raised.ways.clear(); }
console.log(JSON.stringify({ ways: ways.size, ...hist, tiles: Object.keys(rows).length, kB: Math.round(JSON.stringify(rows).length / 1000) }), JSON.stringify(top.sort((a, b) => b[0] - a[0]).slice(0, 12)));
if (process.argv.includes("--write")) { writeFileSync(files[1][0], JSON.stringify(files[1][1])); const d = files[0][1]; for (const k in d.tiles) { d.tiles[k] = d.tiles[k].filter((r) => r[1] !== 2); if (!d.tiles[k].length) delete d.tiles[k]; } for (const k in rows) (d.tiles[k] ||= []).push(...rows[k]);
  const R = "Rows [-1, 2, 0, x, y, cm]: where a tile's side cuts a bridge, how high the straight line between the bridge's ends lies over the ground there (tools/deck_cuts.mjs)."; if (!d.rules.includes(R)) d.rules.splice(1, 0, R); d.tiles = Object.fromEntries(Object.entries(d.tiles).sort(([a], [b]) => (a < b ? -1 : 1))); writeFileSync(OUT, JSON.stringify(d)); console.log(OUT, readFileSync(OUT).length); }
