// The built-up land of the whole country as it is, between the region view and the real footprints (index.js, s 25–30):
// from the role-play's country tiles (game/country.js, read by range, nothing at start). z7 (400 m cells) from hex
// radius TINT_RPX: the land classed built-up or industrial, a soft tint in its true shape. z9 from HOUSE_RPX: the same at
// 100 m, and its mapped houses (one per 25 m, true place, size and turn), in the footprints' roof colours: they take over
// from the illustrative city tiles in one band (index.js builtFade). At night the same tiles light up: windows of a share
// of the houses by the hour, lamps along the main roads.
import { paving } from "../../render/art/improvements.js";
import { getTile, side, M_PER_UNIT } from "../game/country.js";
import { hash01 } from "../../core/util.js";
import { turn } from "../../app/motion.js";
import { litShare } from "../daynight/sun.js";
import { now as clockNow } from "../../core/clock.js";
import { snowSeason } from "../../render/art/terrain.js";
import { ROOFS, roofOf } from "./footprints.js";
import { KINDS, SNOW_M, TURNS, paintLand, texture, textureScale } from "./land.js";

export const TINT_RPX = 36; // s 1.4
const FINE_S = [20, 34]; // css px per map unit from which the land is painted in fine parts, 2 × 2 a tile (12 m a pixel), then 4 × 4 (6 m)
const URBAN = [196, 170, 146], INDUSTRY = [184, 180, 178], GLOW = [255, 178, 92];
const G = 64, KEEP = { 7: 400, 9: 110 }, ART_PX = 90e6; // tiles kept; device px of house art kept
const SHADOW = "rgba(70,52,40,0.5)", LAMP_M = 45, SHORE_M = 160, STILTS_M = 8, WET = 1024, KEEP_SHORES = 24; // SHORE_M: a water cell nearer than this to a mapped shore is that water
const getShores = (n) => fetch(new URL(`data/shores/${n}.json`, document.baseURI)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`shores ${n}: ${r.status}`))));

/** Points every `gap` tile steps along a tile line's flat xy, as f(x, y). */
export function along(xy, gap, f) {
  for (let i = 0, left = gap / 2; i + 3 < xy.length; i += 2) {
    const dx = xy[i + 2] - xy[i], dy = xy[i + 3] - xy[i + 1], L = Math.hypot(dx, dy);
    for (; left <= L; left += gap) f(xy[i] + (dx * left) / L, xy[i + 1] + (dy * left) / L);
    left -= L;
  }
}
/** A tile line's points into path P: bends rounded (the lines are simplified at about 100 m, a stream was a zig-zag up
 *  close; through every segment's middle and the two ends, so tiles still meet), or straight (canals). */
function trace(P, q, X, Y, S, straight = false) {
  const n = q.length / 2, x = (i) => X * S + (q[2 * i] * S) / 65535, y = (i) => Y * S + (q[2 * i + 1] * S) / 65535;
  P.moveTo(x(0), y(0));
  for (let i = 1; i < n - 1; i++) if (straight) P.lineTo(x(i), y(i)); else P.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
  P.lineTo(x(n - 1), y(n - 1));
}
/** A shores file (web/data/shores, pipeline/build/ext_shores.py) of square (X, Y): {water: [{P: Path2D (even-odd), box}…], streams: Path2D} in map units. */
export function decodeShores(d, X, Y, S, Path = Path2D) {
  const line = (P, l, box) => { let x = X * S, y = Y * S; for (let k = 0; k < l.length; k += 2) { x += l[k] / d.q; y += l[k + 1] / d.q; if (k) P.lineTo(x, y); else P.moveTo(x, y); if (box) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } } };
  const streams = new Path();
  for (const l of d.streams) line(streams, l);
  const afloat = Float64Array.from(d.afloat || []); // [x, y, …] of the buildings mapped on the water
  for (let k = 0, x = X * S, y = Y * S; k < afloat.length; k += 2) { afloat[k] = x += afloat[k] / d.q; afloat[k + 1] = y += afloat[k + 1] / d.q; }
  return { afloat, streams, water: d.water.map((rings) => { const P = new Path(), box = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of rings) { line(P, r, box); P.closePath(); } return { P, box }; }) };
}
/** The houses {x, y} (0..65535 of a tile at (x0, y0), q map units a step) that stay: those on dry ground, and the ones mapped afloat (within 3 m of a point of afloat). → their indices */
export function dryHouses(all, dry, afloat, x0, y0, q) {
  const out = [], tol = 3 / M_PER_UNIT;
  for (let i = 0; i < all.x.length; i++) {
    let ok = dry(i);
    if (!ok && afloat) { const x = x0 + all.x[i] * q, y = y0 + all.y[i] * q; for (let k = 0; k < afloat.length && !ok; k += 2) ok = Math.abs(afloat[k] - x) < tol && Math.abs(afloat[k + 1] - y) < tol; }
    if (ok) out.push(i);
  }
  return out;
}
/** The trees a z9 tile's woods show at city level: [x, y (0..1 of the tile), rank 0..1, name, kind, variant]… on its forest
 *  and mangrove cells, in groups. Palms and orchard trees in the low south, conifers from 1,000 m. Where the woods are is data,
 *  where a tree stands is illustrative. */
export function groveOf(t, G) {
  const out = [], STEP = 4;
  for (let j = 0; j < G; j += STEP) for (let i = 0; i < G; i += STEP) {
    const h = (n) => hash01(t.x * G + i, (t.y * G + j) * 16 + n), x = i + STEP * h(0), y = j + STEP * h(1), c = t.cls[Math.floor(y) * G + Math.floor(x)];
    if (c !== 4 && c !== 12) continue;
    const el = (t.h?.[Math.floor(y) * (G + 1) + Math.floor(x)] || 0) / 10, low = c === 4 && el < 12 && t.y >= 236; // (y 236: south of about 10.9° N)
    if (el > SNOW_M + 250) continue; // (the highest summits: dwarf bamboo and rock)
    const group = hash01(Math.floor((t.x * G + i) / 12), Math.floor((t.y * G + j) / 12) * 3 + 1); // (1.2 km: thick here, thin there)
    out.push([x / G, y / G, h(2) / (0.35 + 1.1 * group), low && h(3) < 0.5 ? "palm" : "clump", low || c === 12 || el < 700 ? "decid" : el > SNOW_M ? "conifsnow" : el > 1100 ? "conif" : "mixed", Math.floor(6 * h(4))]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}
const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const canvas = (w, h = w) => Object.assign(document.createElement("canvas"), { width: w, height: h });

export const WILD = new Set([0, 1, 4, 5, 12]); // sea, water, forest, shrub, mangrove (web/data/game/country.json)
/** The cells of a G × G tile with a house in them or beside them (houses {x, y} in tile units 0..65536, or none). */
export function houseCells(houses, G) {
  const near = new Uint8Array(G * G), k = G / 65536;
  for (let h = 0; h < (houses?.x.length || 0); h++) {
    const i = Math.floor(houses.x[h] * k), j = Math.floor(houses.y[h] * k);
    for (let b = Math.max(0, j - 1); b <= Math.min(G - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(G - 1, i + 1); a++) near[b * G + a] = 1;
  }
  return near;
}
/** A mapped place's cell on a G × G tile of classes cls: its own, or where no house is by it (near: houseCells),
 *  the nearest cell with houses or built-up land within 2 km, on open land 1 km: a village's name stands at the village. → [i, j] or null (it stays) */
export function seatOf(cls, near, G, i, j) {
  const at = cls[j * G + i], R = WILD.has(at) ? 20 : 10;
  if (at === 7 || at === 8 || near[j * G + i]) return null;
  let best = null, bd = R * R + 1;
  for (let b = Math.max(0, j - R); b <= Math.min(G - 1, j + R); b++) for (let a = Math.max(0, i - R); a <= Math.min(G - 1, i + R); a++) {
    const c = cls[b * G + a], d = (a - i) ** 2 + (b - j) ** 2;
    if (d < bd && (c === 7 || c === 8 || (near[b * G + a] && !WILD.has(c)))) { bd = d; best = [a, b]; }
  }
  return best;
}
/** @param {{changed: (why?: string) => void, sea?: ((x: number, y: number) => boolean) | null}} o sea: is the sea within a hexagon of map point (x, y)? */
export function createBuilt({ changed, sea = null }) {
  const T = new Map(); // "z/x/y" → {state: 0 loading | 1 in, shown, cls, houses, roads, art, lit}; least recently wanted first
  let want = [], mosaics = {}, artPx = 0, size = 512, pump = 0, better = false; // better: a shown tile has a new picture
  const each = (z, v, f) => { const S = side(z); for (let y = Math.floor(v.y0 / S); y * S <= v.y1; y++) for (let x = Math.floor(v.x0 / S); x * S <= v.x1; x++) f(`${z}/${x}/${y}`, x, y, S); };
  const dropArt = (e, k) => { if (e[k]) { artPx -= e[k].width ** 2; e[k] = null; } };
  // the tiles' pictures, one a task (10 ms each over a big city): the first before the tile shows, a sharper one, or the
  // night's, whenever it is ready
  const jobs = [];
  const near = (e) => (dx, dy) => T.get(`${e.z}/${e.x + dx}/${e.y + dy}`), KEEP_FINE = 72; // close up: a z9 tile's land in parts, only those in view
  const fine = new Map(); // "tile#i,j" → its pictures, or null while asked for; least recently drawn first
  const queue = (e, k) => {
    if (k === "land" ? e.land && !e.lone : !e.houses?.x.length || e[k]?.width === size || jobs.some((j) => j[0] === e && j[1] === k)) return;
    jobs.push([e, k]);
    pump ||= turn().then(work);
  };
  /** f(pictures, x0, y0, side, null | [u, v, w] of them) for the land in view: whole tiles, or close up their fine parts (what is not painted yet: that part of the tile's own). */
  function parts(z, v, f) {
    each(z, v, (key, x, y, S) => {
      const e = T.get(key);
      if (!e?.shown || !e.land) return;
      if (z !== 9 || v.s < FINE_S[0]) return f(e, x * S, y * S, S, null);
      const FINE = v.s < FINE_S[1] ? 2 : 4, s = S / FINE;
      for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
        const x0 = x * S + i * s, y0 = y * S + j * s, id = `${key}#${FINE},${i},${j}`;
        if (x0 > v.x1 || y0 > v.y1 || x0 + s < v.x0 || y0 + s < v.y0) continue;
        const p = fine.get(id);
        if (p === undefined) { fine.set(id, null); jobs.push([{ id, part: { K: FINE, i, j, key } }, "part"]); pump ||= turn().then(work); } else { fine.delete(id); fine.set(id, p); }
        if (p) f(p, x0, y0, s, null); else f(e, x0, y0, s, [i / FINE, j / FINE, 1 / FINE]);
      }
    });
    let n = fine.size - KEEP_FINE;
    for (const id of fine.keys()) { if (n-- <= 0) break; fine.delete(id); }
  }
  function work() {
    pump = 0;
    // (the land last: by then its neighbours are in, mostly)
    const at = jobs.findIndex((j) => j[1] !== "land" && j[1] !== "part"), [e, k] = jobs.splice(Math.max(0, at), 1)[0] || [];
    if (e?.part) { // (a part: painted when its turn comes, if it is still wanted)
      const p = e.part, o = T.get(p.key);
      if (fine.has(e.id)) { if (o?.cls) { fine.set(e.id, paintLand(o, near(o), p)); better = true; } else fine.delete(e.id); }
    } else if (k === "land") { for (const id of fine.keys()) if (id.startsWith(`${e.z}/${e.x}/${e.y}#`)) fine.delete(id); e.lone = SIDES.some(([dx, dy]) => !T.get(`${e.z}/${e.x + dx}/${e.y + dy}`)?.cls); Object.assign(e, paintLand(e, near(e))); siftPonds(e); better ||= e.shown; e.houses?.x.length ? 0 : (e.state = 1); } else if (e && e[k]?.width !== size) { dropArt(e, k); e[k] = (k === "lit" ? paintLit : paintHouses)(e, size); artPx += size * size; better ||= e.shown; e.state = 1; }
    if (jobs.length) pump = turn().then(work); else settle();
  }
  // OpenStreetMap's true shorelines and streams, a file a square of z6 (web/data/shores), read when in view close up
  // (over water no house, but the ones OpenStreetMap maps there (afloat: floating villages); the Microsoft footprints on it are
  // boats and rafts read as roofs)
  function sift(e) {
    const D = shores.get(`${e.x >> 3}/${e.y >> 3}`), all = e.all;
    if (!D?.water || e.sifted === D) return false;
    e.sifted = D;
    e.wetMap = null;
    const S = side(9), q = S / 65535, x0 = e.x * S, y0 = e.y * S, near = D.water.filter((w) => w.box[2] > x0 && w.box[0] < x0 + S && w.box[3] > y0 && w.box[1] < y0 + S), n = WET;
    if (!near.length) return false;
    const g = canvas(n).getContext("2d", { willReadFrequently: true });
    g.setTransform(n / S, 0, 0, n / S, (-x0 * n) / S, (-y0 * n) / S);
    for (const w of near) g.fill(w.P, "evenodd");
    g.globalCompositeOperation = "destination-out"; g.lineWidth = (2 * (STILTS_M - 3)) / M_PER_UNIT; // (over the bank's edge: houses on stilts, and the footprints lie some metres off; 3 m less, for a pixel is 6 m: so none is left 10 m out)
    // (a basin or a jetty's pool mapped inside a lake has no bank of its own: its box's corners all lie in the lake)
    const c0 = canvas(1).getContext("2d"), inside = (w) => near.some((o) => o !== w && o.box[0] < w.box[0] && o.box[1] < w.box[1] && o.box[2] > w.box[2] && o.box[3] > w.box[3] && [0, 2].every((a) => [1, 3].every((b) => c0.isPointInPath(o.P, w.box[a], w.box[b], "evenodd"))));
    for (const w of near) if (!inside(w)) g.stroke(w.P);
    const wet = g.getImageData(0, 0, n, n).data;
    e.wetMap = new Uint8Array((n * n) / 8); // (a bit a pixel: where nobody stands, wetAt())
    for (let k = 0; k < n * n; k++) e.wetMap[k >> 3] |= (wet[4 * k + 3] >> 7) << (k & 7);
    if (!all) return false;
    const keep = dryHouses(all, (i) => wet[4 * (Math.min(n - 1, (all.y[i] * n) >> 16) * n + Math.min(n - 1, (all.x[i] * n) >> 16)) + 3] < 128, D.afloat, x0, y0, q);
    if (keep.length === all.x.length) return false;
    e.houses = Object.fromEntries(["x", "y", "size", "angle"].map((k) => [k, Uint16Array.from(keep, (i) => all[k][i])]));
    dropArt(e, "art"); dropArt(e, "lit"); e.near = null;
    return true;
  }
  /** → does the picture show water of the land cover (e.pond) at (u, v) (0..1) of tile e? Not within SHORE_M of a mapped shore, as in ponds(). */
  function pondOf(e) {
    const N = 256, g = canvas(N).getContext("2d", { willReadFrequently: true }), S = side(9), x0 = e.x * S, y0 = e.y * S, r = SHORE_M / M_PER_UNIT;
    g.imageSmoothingEnabled = true; g.drawImage(e.pond, 0, 0, N, N);
    g.setTransform(N / S, 0, 0, N / S, (-x0 * N) / S, (-y0 * N) / S);
    g.globalCompositeOperation = "destination-out"; g.lineJoin = "round"; g.lineWidth = 2 * r;
    for (const w of e.sifted.water) if (w.box[2] > x0 - r && w.box[0] < x0 + S + r && w.box[3] > y0 - r && w.box[1] < y0 + S + r) { g.stroke(w.P); g.fill(w.P, "evenodd"); }
    const wet = Uint8Array.from({ length: N * N }, ((d) => (_, k) => d[4 * k + 3])(g.getImageData(0, 0, N, N).data));
    return (u, v) => wet[Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N))] > 127;
  }
  /** The same for the ponds that only the land cover knows: a lone house there (groundOf makes land of a cell with two) is a boat or a watch hut. */
  function siftPonds(e) {
    e.pondAt = e.pond && e.sifted ? pondOf(e) : null;
    if (!e.pondAt || !e.houses?.x.length) return;
    const h = e.houses, S = side(9), wet = e.pondAt, keep = dryHouses(h, (i) => !wet(h.x[i] / 65536, h.y[i] / 65536), e.sifted.afloat, e.x * S, e.y * S, S / 65535);
    if (keep.length === h.x.length) return;
    e.houses = Object.fromEntries(["x", "y", "size", "angle"].map((k) => [k, Uint16Array.from(keep, (i) => h[k][i])]));
    dropArt(e, "art"); dropArt(e, "lit"); e.near = null; queue(e, "art");
  }
  const seated = (e) => {
    if (e.seatsOf === e.houses && e.seats) return e.seats;
    e.seatsOf = e.houses;
    const S = side(9) / G, near = (e.near ??= houseCells(e.houses, G));
    return (e.seats = (e.points || []).map((p) => { const i = Math.floor(p[2] / S) - e.x * G, j = Math.floor(p[3] / S) - e.y * G, q = i >= 0 && j >= 0 && i < G && j < G && seatOf(e.cls, near, G, i, j); return q ? [p[0], p[1], (e.x * G + q[0] + 0.5) * S, (e.y * G + q[1] + 0.5) * S] : p; }));
  };
  /** Water at (u, v) (0..1) of a z9 tile, by its mask (sift). */
  const wetIn = (e, u, v) => { if (!e.wetMap) return false; const k = Math.floor(v * WET) * WET + Math.floor(u * WET); return !!((e.wetMap[k >> 3] >> (k & 7)) & 1); };
  const shores = new Map(); // "x/y" → {water, streams}, or null while asked for; {} where nothing is mapped
  let shoreSet = null, wetCv = null, probe = null, over = null, deck = null, deckOf = null, version = 0; // over: {key, cv: where water is in view}
  const inSquares = (v, f) => { const S = side(6); for (let y = Math.floor(v.y0 / S); y * S <= v.y1; y++) for (let x = Math.floor(v.x0 / S); x * S <= v.x1; x++) f(shores.get(`${x}/${y}`), x, y, S); };
  function wantShores(v) {
    shoreSet ??= getShores("index").then((m) => new Set(m.tiles)).catch(() => { shoreSet = null; return new Set(); });
    inSquares(v, (e, x, y, S) => {
      const k = `${x}/${y}`;
      if (e !== undefined) return;
      shores.set(k, null);
      shoreSet?.then((s) => (s.has(`${x}_${y}`) ? getShores(`${x}_${y}`).then((d) => decodeShores(d, x, y, S)) : { water: [], streams: null })).then(async (d) => {
        shores.set(k, d); // (a tile a task: 30 ms each)
        for (const t of [...T.values()]) if (t.z === 9 && t.x >> 3 === x && t.y >> 3 === y && t.cls) { await turn(); const was = sift(t); siftPonds(t); if (was && t.houses?.x.length) queue(t, "art"); }
        changed("shores");
      }, () => shores.delete(k));
    });
    let n = shores.size - KEEP_SHORES;
    for (const k of shores.keys()) { if (n-- <= 0) break; if (shores.get(k)) shores.delete(k); }
  }
  function settle() { // all or nothing: what a view asked for shows together, once the last of it is in
    if (want.some((k) => T.get(k)?.state === 0)) return;
    if (jobs.length) return;
    let any = false;
    for (const k of want) { const e = T.get(k); if (e && !e.shown) e.shown = any = true; }
    if (any) mosaics = {};
    if (any || better) { better = false; version++; changed(); }
  }
  return {
    /** Ask for the z tiles over view v (map units) at px device px per map unit. → all in */
    want(z, v, px) {
      want = [];
      size = side(9) * px > 700 ? 1024 : 512;
      each(z, v, (k, x, y) => {
        want.push(k);
        let e = T.get(k);
        if (e) { T.delete(k); T.set(k, e); if (e.shown) queue(e, "art"); return; }
        T.set(k, (e = { z, x, y, sea, state: 0, shown: false }));
        getTile(z, x, y).then((t) => {
          if (!t) { e.state = 1; return settle(); }
          e.cls = t.cls; e.h = t.h; e.points = t.meta.points || []; e.G = t.G; e.town = t.cls.some((c) => c === 7 || c === 8);
          if (t.cls.some((c) => c !== 0 && c !== 14)) queue(e, "land");
          // (painted before this neighbour was in: again, now that its land is known over the edge)
          for (const [dx, dy] of SIDES) { const o = T.get(`${z}/${x + dx}/${y + dy}`); if (o?.land && o.lone) queue(o, "land"); }
          e.real = !t.meta.virtual;
          if (z === 9 && e.real) { e.houses = e.all = t.houses?.x.length ? t.houses : null; e.sifted = null; sift(e); /* (null: the shores came first, over an empty tile) */ e.water = t.lines.filter((l) => l.kind === 3 || l.kind === 4); e.roads = t.lines.filter((l) => l.kind === 1 && !(l.flags & 2)); }
          if (e.houses?.x.length) queue(e, "art"); else if (!jobs.some((j) => j[0] === e)) { e.state = 1; settle(); }
        }, () => { T.delete(k); settle(); }); // (offline: asked again with the next view)
      });
      let n = T.size - (KEEP[7] + KEEP[9]);
      for (const [k, e] of T) { if (n-- <= 0) break; if (!want.includes(k)) { dropArt(e, "art"); dropArt(e, "lit"); T.delete(k); } }
      return want.every((k) => T.get(k)?.shown);
    },
    /** Are the real houses' tiles in at (x, y) (land: or the province view's built-up land)? */
    has(x, y, land = false) { return [9, land && 7].some((z) => { const S = z && side(z), e = z && T.get(`${z}/${Math.floor(x / S)}/${Math.floor(y / S)}`); return !!e?.shown && !!e.real; }); },
    /** May a figure stand at (x, y) of the true land: not in water or deep woods, but where a house stands within a cell. */
    lived(x, y) { // (z9 alone: by the 400 m cells that stand in for it a third of Hà Nội's people went and came back through a zoom)
      const S = side(9), e = T.get(`9/${Math.floor(x / S)}/${Math.floor(y / S)}`);
      if (!e?.shown || !e.cls) return true;
      if (wetIn(e, x / S - e.x, y / S - e.y)) return false;
      const i = Math.floor((x / S - e.x) * G), j = Math.floor((y / S - e.y) * G);
      return !WILD.has(e.cls[j * G + i]) || !!(e.near ??= houseCells(e.houses, G))[j * G + i];
    },
    /** Is (x, y) a mapped paddy (undefined: its tile is not in yet)? */
    paddy(x, y) {
      const S = side(9), e = T.get(`9/${Math.floor(x / S)}/${Math.floor(y / S)}`);
      return e?.shown && e.cls ? e.cls[Math.floor((y / S - e.y) * G) * G + Math.floor((x / S - e.x) * G)] === 2 : undefined;
    },
    /** The built-up land over view v at alpha a (night: the same shape, glowing). One canvas of cells, so no tile seams. */
    tint(ctx, z, v, a, night = false) {
      const S = side(z), x0 = Math.floor(v.x0 / S), y0 = Math.floor(v.y0 / S), nx = Math.floor(v.x1 / S) - x0 + 1, ny = Math.floor(v.y1 / S) - y0 + 1;
      const id = `${z}|${night}`, key = `${x0}|${y0}|${nx}|${ny}`;
      let m = mosaics[id];
      if (m?.key !== key) {
        m = mosaics[id] = { key, cv: canvas(nx * G, ny * G) };
        const g = m.cv.getContext("2d");
        each(z, v, (k, x, y) => {
          const e = T.get(k);
          if (!e?.shown || !e.town) return;
          const im = g.createImageData(G, G);
          for (let i = 0; i < G * G; i++) {
            const c = e.cls[i];
            if (c !== 7 && c !== 8) continue;
            im.data.set(night ? GLOW : c === 7 ? URBAN : INDUSTRY, 4 * i);
            im.data[4 * i + 3] = night && c === 8 ? 120 : 255;
          }
          g.putImageData(im, (x - x0) * G, (y - y0) * G);
        });
        // half as fine: its enlargement is a soft edge, not the cells' steps; the night's by eighths and laid on itself:
        // a glow as strong as the land around is built up, a village's faint, that runs out softly
        for (const f of night ? [2, 4, 8] : [2]) {
          const h = canvas((nx * G) / f, (ny * G) / f), c = h.getContext("2d");
          c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
          c.drawImage(m.cv, 0, 0, h.width, h.height);
          if (f === 8) { c.globalCompositeOperation = "destination-in"; c.drawImage(h, 0, 0); }
          m.cv = h;
        }
      }
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.imageSmoothingEnabled = true;
      if (z === 7 && !night) { // the province view: roofs too small to tell apart, a grain on the built-up land
        const T = ctx.getTransform(), cv = canvas(ctx.canvas.width, ctx.canvas.height), g = cv.getContext("2d");
        g.setTransform(T); g.imageSmoothingEnabled = true;
        g.drawImage(m.cv, x0 * S, y0 * S, nx * S, ny * S);
        g.globalCompositeOperation = "source-atop";
        const p = g.createPattern((grain ||= roofGrain()), "repeat"), k = 2 ** Math.round(Math.log2(1.4 / T.a));
        p.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
        g.fillStyle = p; g.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(cv, 0, 0); cv.width = 0; // (a view's size: given back now, a phone's browser counts them till it cleans up)
      } else ctx.drawImage(m.cv, x0 * S, y0 * S, nx * S, ny * S);
      ctx.restore();
    },
    /** The land of the z tiles over view v (land.js), its textures at alpha tex; real(g): takes the illustrative yards of a town
     *  out of g where street tiles show what is there. */
    land(ctx, z, v, a, tex = 0, real = null) {
      ctx.save();
      ctx.globalAlpha *= a; ctx.imageSmoothingEnabled = true;
      const o = 0.4 / v.s, P = [];
      parts(z, v, (e, x0, y0, S, src) => P.push([e, x0, y0, S, src]));
      const put = (g, im, x0, y0, S, r) => (r ? g.drawImage(im, r[0] * im.width, r[1] * im.width, r[2] * im.width, r[2] * im.width, x0 - o, y0 - o, S + 2 * o, S + 2 * o) : g.drawImage(im, x0 - o, y0 - o, S + 2 * o, S + 2 * o)); // (overlapped: no hairline between tiles)
      for (const [e, x0, y0, S, r] of P) put(ctx, e.land, x0, y0, S, r);
      if (tex > 0) {
        const M = ctx.getTransform(), cv = canvas(ctx.canvas.width, ctx.canvas.height), g = cv.getContext("2d"), k = textureScale(M.a);
        for (const kind of KINDS) {
          let any = false;
          for (const [e] of P) any ||= !!e.masks[kind];
          if (!any) continue;
          g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "copy"; g.fillStyle = "transparent"; g.fillRect(0, 0, 1, 1); g.globalCompositeOperation = "source-over";
          g.setTransform(M); g.imageSmoothingEnabled = true;
          for (const [e, x0, y0, S, r] of P) if (e.masks[kind]) put(g, e.masks[kind], x0, y0, S, r);
          const [name, turn] = kind.split("|"), p = g.createPattern(texture(name), "repeat");
          p.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]).rotate((90 / TURNS) * (turn || 0)));
          g.globalCompositeOperation = "source-in"; g.fillStyle = p; g.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
          if (name === "town" && real) { g.globalCompositeOperation = "destination-out"; real(g); }
          ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha *= tex; ctx.drawImage(cv, 0, 0); ctx.restore();
        }
        cv.width = 0;
      }
      for (const pic of snowSeason(clockNow()) ? ["shade", "snow"] : ["shade"]) for (const [e, x0, y0, S, r] of P) if (e[pic]) { const w = e[pic].width; if (r) ctx.drawImage(e[pic], r[0] * w, r[1] * w, r[2] * w, r[2] * w, x0, y0, S, S); else ctx.drawImage(e[pic], x0, y0, S, S); }
      ctx.restore();
    },
    /** The symbols' trees on the real woods (groveOf) over view v at alpha a, u css px an art unit; stamp(name, kind, variant) → sprite. */
    groves(ctx, v, a, u, stamp) {
      const snows = snowSeason(clockNow()), k = u / v.s, keep = Math.min(1, ((4 * side(9)) / G / (0.75 * k)) ** 2);
      ctx.save(); ctx.globalAlpha *= a;
      each(9, v, (key, X, Y, S) => {
        const e = T.get(key);
        if (!e?.shown || !e.cls) return;
        for (const [x, y, r, name, kind, n] of (e.grove ??= groveOf(e, G))) {
          const mx = (X + x) * S, my = (Y + y) * S;
          if (r > keep || mx < v.x0 - k || mx > v.x1 + k || my < v.y0 - k || my > v.y1 + k) continue;
          const sp = stamp(name, name !== "clump" ? "" : kind === "conifsnow" && !snows ? "conif" : kind, n);
          ctx.drawImage(sp.canvas, mx + sp.x0 * k, my + sp.y0 * k, sp.w * k, sp.h * k);
        }
      });
      ctx.restore();
    },
    /** The mapped places in the z9 tiles over view v: [[kind, name, x, y]…]. */
    places(v) { const out = []; each(9, v, (k) => { const e = T.get(k); if (e?.shown) out.push(...seated(e)); }); return out; },
    /** Ask for the true shorelines over view v; are they in? */
    wantShores,
    /** Drawn houses on the water of view v (mapped, or of the land cover) that no source maps there: 0 (tools/atlas2d.py counts them, by the areas themselves); of = "all": before sift. */
    adrift(v, of = "houses", off = STILTS_M + 2) {
      const g = canvas(1).getContext("2d"), W = [], out = [];
      g.lineWidth = (2 * off) / M_PER_UNIT;
      inSquares(v, (e) => { for (const w of e?.water || []) W.push([w, e.afloat]); });
      each(9, v, (k, X, Y, S) => { const e = T.get(k), h = e?.[of], pond = e?.pondAt; for (let i = 0; i < (h?.x.length || 0); i++) { const x = X * S + (h.x[i] * S) / 65535, y = Y * S + (h.y[i] * S) / 65535; if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
        if (pond?.(h.x[i] / 65536, h.y[i] / 65536) && !e.sifted.afloat.some((a, j, A) => !(j % 2) && Math.hypot(a - x, A[j + 1] - y) < 0.03)) { out.push([x, y]); continue; }
        for (const [w, af] of W) if (x > w.box[0] && x < w.box[2] && y > w.box[1] && y < w.box[3] && g.isPointInPath(w.P, x, y, "evenodd") && !g.isPointInStroke(w.P, x, y) && !af.some((a, j) => !(j % 2) && Math.hypot(a - x, af[j + 1] - y) < 0.03)) { out.push([x, y]); break; } } });
      return out;
    },
    /** Water at (x, y) by the tile's mask: true or false where the mapped shorelines are in, else undefined. */
    shoreWater(x, y) { const S = side(9), t = T.get(`9/${Math.floor(x / S)}/${Math.floor(y / S)}`); return t?.shown && t.sifted ? wetIn(t, x / S - t.x, y / S - t.y) : undefined; },
    /** Water at (x, y), more than STILTS_M off its shore? */
    wetAt(x, y) { const S = side(9), t = T.get(`9/${Math.floor(x / S)}/${Math.floor(y / S)}`); if (t?.pondAt?.(x / S - t.x, y / S - t.y)) return true; if (t?.wetMap) return wetIn(t, x / S - t.x, y / S - t.y); const e = shores.get(`${Math.floor(x / side(6))}/${Math.floor(y / side(6))}`); if (!e?.water?.length) return false; probe ||= canvas(1).getContext("2d"); probe.lineWidth = (2 * STILTS_M) / M_PER_UNIT; return e.water.some((w) => x > w.box[0] && x < w.box[2] && y > w.box[1] && y < w.box[3] && probe.isPointInPath(w.P, x, y, "evenodd") && !probe.isPointInStroke(w.P, x, y)); },
    /** Bridges over view v: under the roads stroke(g, add) draws (each at its own width + add map units) a deck with kerbs, where they are over
     *  water (the areas, and the tiles' rivers and canals); the caller draws the roads over it. */
    decks(ctx, v, stroke, roads = null) { // (roads: what stroke draws, a list; the same roads over the same view keep their sheet: painted anew for every name that landed, 25 ms each)
      if (v.s < 13) return;
      const W = ctx.canvas.width, H = ctx.canvas.height, M = ctx.getTransform(), key = [W, H, M.a, M.e, M.f, shores.size, T.size, version].join();
      const fit = (c) => { c ||= canvas(W, H); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, W, H); g.setTransform(M); return g; };
      if (over?.key !== key) {
        const g = fit(over?.cv); let any = false;
        g.lineCap = g.lineJoin = "round"; g.lineWidth = 12 / M_PER_UNIT; // (from bank to bank and a little on)
        inSquares(v, (e) => { for (const a of e?.water || []) if (a.box[2] > v.x0 && a.box[0] < v.x1 && a.box[3] > v.y0 && a.box[1] < v.y1) { g.fill(a.P, "evenodd"); g.stroke(a.P); any = true; } });
        each(9, v, (k) => { const e = T.get(k); if (e?.ways) for (const [m, P] of e.ways) { g.lineWidth = (m + 10) / M_PER_UNIT; g.stroke(P); any = true; } });
        over = { key, cv: g.canvas, any };
      }
      if (!over.any) return;
      const show = () => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(deck, 0, 0); ctx.restore(); };
      if (deckOf && roads && deckOf.key === key && deckOf.roads.length === roads.length && roads.every((e, i) => e === deckOf.roads[i])) return show();
      const g = fit(deck), px = 1 / v.s, r = Math.max(1.5 * px, 1.6 / M_PER_UNIT);
      deck = g.canvas;
      g.lineCap = "butt"; g.lineJoin = "round";
      g.save(); g.translate(2 * r, 2 * r); g.strokeStyle = "rgba(16,34,54,.45)"; stroke(g, 2 * r); g.restore(); // (its shadow on the water)
      g.strokeStyle = "#6f6a60"; stroke(g, 2 * r + px);
      g.strokeStyle = "#ddd6c4"; stroke(g, 2 * r - px);
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "destination-in"; g.drawImage(over.cv, 0, 0);
      deckOf = roads && { key, roads: [...roads] };
      show();
    },
    shoresIn(v) { let all = true; inSquares(v, (e) => { all &&= !!e; }); return all; },
    /** The water over view v: OpenStreetMap's areas by their true shoreline where they are in, the z9 tiles' 100 m cells
     *  (land.js pond) only farther than SHORE_M from one. */
    ponds(ctx, v, a) {
      if (a <= 0) return;
      const o = 0.4 / v.s, W = ctx.canvas.width, H = ctx.canvas.height, near = [];
      inSquares(v, (e) => { for (const w of e?.water || []) if (w.box[2] > v.x0 && w.box[0] < v.x1 && w.box[3] > v.y0 && w.box[1] < v.y1) near.push(w.P); });
      const cells = (g) => { g.imageSmoothingEnabled = true; parts(9, v, (e, x0, y0, S, r) => { const w = e.pond?.width; if (r && w) g.drawImage(e.pond, r[0] * w, r[1] * w, r[2] * w, r[2] * w, x0 - o, y0 - o, S + 2 * o, S + 2 * o); else if (w) g.drawImage(e.pond, x0 - o, y0 - o, S + 2 * o, S + 2 * o); }); };
      ctx.save();
      ctx.globalAlpha *= a;
      if (!near.length) cells(ctx);
      else {
        wetCv ||= canvas(W, H);
        if (wetCv.width !== W || wetCv.height !== H) { wetCv.width = W; wetCv.height = H; }
        const g = wetCv.getContext("2d");
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(ctx.getTransform());
        cells(g);
        g.globalCompositeOperation = "destination-out"; g.lineJoin = "round"; g.lineWidth = (2 * SHORE_M) / M_PER_UNIT;
        for (const P of near) { g.stroke(P); g.fill(P, "evenodd"); }
        g.globalCompositeOperation = "source-over"; g.fillStyle = "#4692c8";
        for (const P of near) g.fill(P, "evenodd");
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(wetCv, 0, 0);
      }
      ctx.restore();
    },
    /** The z9 tiles' main roads that the national road layer does not hold (OSM primary), over view v. */
    roads(ctx, v, a) {
      const P = new Path2D();
      each(9, v, (k, X, Y, S) => { const e = T.get(k); if (e?.shown) for (const l of e.roads || []) if (l.attr === 2) trace(P, l.xy, X, Y, S); });
      ctx.save();
      ctx.globalAlpha *= a; ctx.lineCap = ctx.lineJoin = "round";
      const w = Math.max(1.6 / v.s, 12 / M_PER_UNIT);
      this.decks(ctx, v, (g, add) => { g.lineWidth = w + 1.4 / v.s + add; g.stroke(P); });
      ctx.strokeStyle = "rgba(92,74,48,.6)"; ctx.lineWidth = w + 1.4 / v.s; ctx.stroke(P);
      ctx.strokeStyle = paving(v.s); ctx.lineWidth = w; ctx.stroke(P);
      ctx.restore();
    },
    /** The z9 tiles' rivers and canals over view v: true lines, as wide as mapped (10 m and 6 m where no width is). */
    waterways(ctx, v, a) {
      ctx.save();
      ctx.globalAlpha *= a; ctx.lineCap = ctx.lineJoin = "round"; ctx.strokeStyle = "#4692c8";
      each(9, v, (k, X, Y, S) => {
        const e = T.get(k);
        if (!e?.shown || !e.water?.length) return;
        if (!e.ways) { e.ways = new Map(); for (const l of e.water) { const w = l.attr || (l.kind === 3 ? 10 : 6); let P = e.ways.get(w); if (!P) e.ways.set(w, (P = new Path2D())); trace(P, l.xy, X, Y, S, l.kind === 4); } }
        if (v.s >= 10) for (const [w, P] of e.ways) if (w < 60) { ctx.strokeStyle = "rgba(146,146,92,.7)"; ctx.lineWidth = Math.max(2.6 / v.s, (w + 14) / M_PER_UNIT); ctx.stroke(P); } // (its banks: dikes)
        ctx.strokeStyle = "#4692c8";
        for (const [w, P] of e.ways) { ctx.lineWidth = Math.max((w < 10 ? 0.7 : 1.2) / v.s, w / M_PER_UNIT); ctx.stroke(P); }
      });
      if (v.s >= 13) inSquares(v, (e) => { // the streams, about 4 m wide (their widths are not mapped), in a dark fringe: the growth along them
        if (!e?.streams) return;
        ctx.strokeStyle = "rgba(44,72,40,.45)"; ctx.lineWidth = Math.max(1.6 / v.s, 12 / M_PER_UNIT); ctx.stroke(e.streams);
        ctx.strokeStyle = "#5fa3cc"; ctx.lineWidth = Math.max(0.7 / v.s, 4 / M_PER_UNIT); ctx.stroke(e.streams);
      });
      ctx.restore();
    },
    /** Is all of view v's land in at z? (some: and is there any) */
    landIn(z, v, some = false) { let all = true, any = false; each(z, v, (k) => { const e = T.get(k); if (!e?.shown) all = false; else if (e.land) any = true; }); return all && (any || !some); },
    /** The z9 tiles' houses (or, lit, their windows and lamps) over view v. */
    houses(ctx, v, a, lit = false) {
      const k = lit ? "lit" : "art";
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.imageSmoothingEnabled = true;
      each(9, v, (key, x, y, S) => {
        const e = T.get(key);
        if (!e?.shown) return;
        if (lit) queue(e, k);
        if (e[k]) ctx.drawImage(e[k], x * S, y * S, S, S);
      });
      ctx.restore();
      if (artPx > ART_PX) for (const [key, e] of T) { if (artPx <= ART_PX) break; if (!want.includes(key)) { dropArt(e, "art"); dropArt(e, "lit"); } }
    },
    /** Close up (from s 30), where no street tile holds them: the same houses as blocks with a yard, a wall and a ridge. */
    blocks(ctx, v, a) {
      const yard = new Path2D(), shade = new Path2D(), wall = new Path2D(), ridge = new Path2D(), roofs = ROOFS.map(() => new Path2D());
      const quad = (P, x, y, c, s) => { P.moveTo(x - c + s, y - s - c); P.lineTo(x + c + s, y + s - c); P.lineTo(x + c - s, y + s + c); P.lineTo(x - c - s, y - s + c); };
      each(9, v, (key, X, Y, S) => {
        const e = T.get(key), h = e?.shown && e.houses;
        if (!h) return;
        for (let i = 0; i < h.x.length; i++) {
          const x = X * S + (h.x[i] * S) / 65535, y = Y * S + (h.y[i] * S) / 65535;
          if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
          const u = hash01(i, h.x[i]), t = (h.angle[i] * Math.PI) / 256, r = h.size[i] / 2 / M_PER_UNIT, c = Math.cos(t) * r, s = Math.sin(t) * r, up = (3.4 + 3 * hash01(i, 9)) / M_PER_UNIT;
          quad(yard, x + s * 0.6, y + c * 0.6, c * 1.9, s * 1.9);
          quad(shade, x + up * 0.5, y + up * 0.35, c, s);
          quad(wall, x, y, c, s);
          quad(roofs[roofOf(u, h.size[i] ** 2)], x, y - up * 0.8, c, s);
          ridge.moveTo(x - c, y - s - up * 0.8); ridge.lineTo(x + c, y + s - up * 0.8);
        }
      });
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.fillStyle = "rgba(150,140,98,0.32)"; ctx.fill(yard);
      ctx.fillStyle = SHADOW; ctx.fill(shade);
      ctx.fillStyle = "#cfc4ae"; ctx.fill(wall);
      roofs.forEach((P, k) => { ctx.fillStyle = ROOFS[k]; ctx.fill(P); });
      ctx.strokeStyle = "rgba(255,244,224,0.45)"; ctx.lineWidth = 0.7 / M_PER_UNIT; ctx.stroke(ridge);
      ctx.restore();
    },
    clear() { T.clear(); jobs.length = 0; want = []; mosaics = {}; artPx = 0; shores.clear(); wetCv = over = deck = deckOf = null; },
  };
}

let grain = null;
/** Blocks of tiny roofs between pale streets, a repeating square (illustrative; seeded). */
function roofGrain(n = 256) {
  const cv = canvas(n), g = cv.getContext("2d");
  for (let i = 0; i < 1500; i++) {
    const x = Math.floor(hash01(i, 1) * n / 3) * 3, y = Math.floor(hash01(i, 2) * n / 3) * 3;
    if (x % 27 < 3 || y % 33 < 3) continue; // (streets)
    g.globalAlpha = 0.5 + 0.4 * hash01(i, 3);
    g.fillStyle = ROOFS[Math.floor(hash01(i, 4) * ROOFS.length)];
    g.fillRect(x, y, hash01(i, 5) < 0.3 ? 5 : 2.4, hash01(i, 6) < 0.3 ? 5 : 2.4);
  }
  return cv;
}
// (no closePath: a fill closes its shapes, and in a Path2D of thousands Chromium takes longer for each one)
function paintHouses(e, n) {
  const S = side(9), cv = canvas(n), g = cv.getContext("2d"), q = n / 65535, m = n / (S * M_PER_UNIT), h = e.houses;
  const paths = ROOFS.map(() => new Path2D()), all = new Path2D();
  for (let i = 0; i < h.x.length; i++) {
    const x = h.x[i] * q, y = h.y[i] * q, r = (h.size[i] * m) / 2, t = (h.angle[i] * Math.PI) / 256, c = Math.cos(t) * r, s = Math.sin(t) * r;
    for (const P of [paths[roofOf(hash01(i, h.x[i]), h.size[i] ** 2)], all]) { P.moveTo(x - c + s, y - s - c); P.lineTo(x + c + s, y + s - c); P.lineTo(x + c - s, y + s + c); P.lineTo(x - c - s, y - s + c); }
  }
  const d = Math.max(0.6, 5 * m);
  g.translate(d, d); g.fillStyle = SHADOW; g.fill(all); g.translate(-d, -d);
  paths.forEach((P, k) => { g.fillStyle = ROOFS[k]; g.fill(P); });
  return cv;
}
/** A street tile's lamps (footprints.js: map x, y, class …) as pools of light on the street, over box (map units). */
export function paintLamps(lamps, [x0, y0, x1, y1], n = 384) {
  const cv = canvas(n), g = cv.getContext("2d"), k = n / (x1 - x0), spot = canvas(64), c = spot.getContext("2d");
  const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [t, a] of [[0, 1], [0.1, 0.8], [0.22, 0.34], [0.55, 0.11], [1, 0]]) gr.addColorStop(t, `rgba(255,190,110,${a})`);
  c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < lamps.length; i += 3) {
    const r = ((lamps[i + 2] <= 2 ? 17 : 11) / M_PER_UNIT) * k; // m
    g.globalAlpha = lamps[i + 2] <= 2 ? 0.9 : 0.6;
    g.drawImage(spot, (lamps[i] - x0) * k - r, (lamps[i + 1] - y0) * k - r, 2 * r, 2 * r);
  }
  void y1;
  return cv;
}
// (every house's window; the hour's share is the layer's alpha and, by the seed, each window's own strength)
function paintLit(e, n) {
  const S = side(9), cv = canvas(n), g = cv.getContext("2d"), q = n / 65535, h = e.houses, w = n / 512;
  const B = [[0.25, "#ffc478"], [0.5, "#ffd89a"], [0.95, "#fff0cc"]].map(([a, c]) => ({ a, c, p: new Path2D() }));
  for (let i = 0; i < h.x.length; i++) {
    const r = hash01(i, h.y[i]);
    if (r < 0.45) continue;
    B[r < 0.75 ? 0 : r < 0.93 ? 1 : 2].p.rect(h.x[i] * q - w / 2, h.y[i] * q - w / 2, w, w);
  }
  for (const b of B) { g.globalAlpha = b.a; g.fillStyle = b.c; g.fill(b.p); }
  // (a road is lit where people live by it: houses within 200 m; a mountain road or one across the fields is dark)
  const near = new Uint8Array(32 * 32), cell = (x, y) => Math.min(31, y >> 11) * 32 + Math.min(31, x >> 11);
  for (let i = 0; i < h.x.length; i++) near[cell(h.x[i], h.y[i])]++;
  const lamps = new Path2D(), halo = new Path2D(), r = 0.9 * w;
  for (const l of e.roads) along(l.xy, (LAMP_M / (S * M_PER_UNIT)) * 65535, (x, y) => { if (near[cell(x, y)] < 3) return; lamps.rect(x * q - r / 2, y * q - r / 2, r, r); halo.rect(x * q - 2 * r, y * q - 2 * r, 4 * r, 4 * r); });
  g.fillStyle = "#ffb45c"; g.globalAlpha = 0.16; g.fill(halo);
  g.globalAlpha = 0.95; g.fillStyle = "#ffd591"; g.fill(lamps);
  return cv;
}

export { litShare };
