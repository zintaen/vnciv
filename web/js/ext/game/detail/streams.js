// The small waterways of a street tile (pipeline/build/game_streams.py): streams, ditches, drains, and the rivers and canals nobody gave a width. A bed dug into the tile's own ground (core/space.js cutOf, as the
// streets' cuttings are), water in it where the map says water, nothing in it where it says dry or says nothing; where a street goes over without a bridge the bed ends at its bank's foot on both sides and a
// concrete culvert goes through. Pure JS (no three.js).

const STEP = 4, REACH = 24, SHORT = 6, AHEAD = 40; // m: from point to point; the bed's height is the mean of the ground so far up and down it; a shorter piece between two streets stays shut; a line that ends so near before a water runs on into it
export const DUG = -1e6; // a segment's r from here down: a bed, no street (no bank is filled up beside it, and the strip between it and a street stays)
/** m deep under its lower bank, m of water in it: a tenth of the width and half a metre (the depth of small channels grows about with their width). */
export const depthOf = (w) => Math.min(2.2, 0.5 + 0.1 * w);
const waterOf = (w) => 0.35 * depthOf(w);

/** The archive's rows [class, dm wide, 0 unknown | 1 water | 2 dry, source, x, y, dx, dy, …] (dm) → [{w, state, p: [[x, y], …]}] in metres. */
export const unpackStreams = (rows) => (rows || []).map(([, w, state, , ...d]) => { const p = []; let x = 0, y = 0; for (let i = 0; i + 1 < d.length; i += 2) { x += d[i]; y += d[i + 1]; p.push([x / 10, y / 10]); } return { w: w / 10, state, p }; });

/** The same as rivers [width, x, y, …], bed and banks: what is planted, stood up or walked on keeps out of them. */
export const asRivers = (rows) => unpackStreams(rows).map(({ w, p }) => [w + (2 * depthOf(w)) / 1.5 + 1, ...p.flat()]);
const ROOF = 1.1, DOWN = [0.25, 0.05]; // m the bed lies under a street that crosses it, at least; m a metre it falls to there, and rises again behind it

/** rows: the archive's; ground(x, y); H: the tile's half side; shut(x, y, r): null, or what lies within r m of there: "street" (a culvert goes through under it), or anything else (a house, a mapped water: the bed only ends).
 *  road(x, y): the height of the street there: the bed goes down a little to pass under it, and ends behind the edge of a cutting.
 *  river(x, y): the height of the mapped waters' surface, below -1e8 where none is: a bed that meets one comes to it with its own water level with it.
 *  bridged(x, y): a bridge of the map is at hand: the bed narrows to pass between its ends (the roads that lead onto it shut it, bank and all).
 *  way(x, y): {h: the heading of the street there} or null: a bed that runs along it rather than across (over 44 degrees askew) ends in a bank, no culvert's head fits there.
 *  → {segs: for cutOf; runs: [{w, state, row: [0, x, y, …], z: [the bed's height, …]}]; mouths: [{x, y, ux, uy, w, z}]: where a culvert opens into a bed, (ux, uy) the way out of it: its head is world/culvert_parts.js'}. */
export function layStreams(rows, ground, H, shut, road = ground, river = null, bridged = () => false, way = null) {
  const segs = [], runs = [], mouths = [];
  for (const { w, state, p } of unpackStreams(rows)) {
    // (the map's line of a stream often ends on the beach: a bank stood across its mouth)
    if (p.length > 1) for (const g of [1, -1]) { const [[x, y], [ox, oy]] = g > 0 ? [p.at(-1), p.at(-2)] : p, L = Math.hypot(x - ox, y - oy) || 1, on = (d) => [x + ((x - ox) / L) * d, y + ((y - oy) / L) * d]; if (Math.max(Math.abs(x), Math.abs(y)) > H || shut(x, y, 0) === "water") continue; for (let d = STEP; d <= AHEAD; d += STEP) if (shut(...on(d), 0) === "water") { p[g > 0 ? "push" : "unshift"](on(d + STEP)); break; } }
    const hw = w / 2, P = []; for (let i = 0; i + 1 < p.length; i++) { const [ax, ay] = p[i], [bx, by] = p[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / STEP)); for (let k = i ? 1 : 0; k <= n; k++) P.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, (bx - ax) / (L || 1), (by - ay) / (L || 1)]); }
    // (a water only where its middle meets it: the bed opens into it)
    // (shut where its square end, 0.6 of its half width further on, would come nearer than its bank is wide; then the open point beside a shut one goes up to there)
    const gap = depthOf(w) / 1.5 + 0.3, m = Math.ceil(hw / 1.5), near = ([x, y, ux, uy], hw = w / 2) => { let was = null; for (let k = -m; k <= m; k++) for (const d of [-0.6, 0.6]) { const s = shut(x + (ux * d - (uy * k) / m) * hw, y + (uy * d + (ux * k) / m) * hw, gap); if (s === "street") return s; if (s !== "water" || !k) was ||= s; } return was; }, at = P.map((q) => near(q)), wide = P.map(() => hw);
    P.forEach((q, i) => { if (at[i] === "street" && bridged(q[0], q[1])) for (const k of [0.75, 0.5, 0.3]) if (near(q, hw * k) !== "street") { at[i] = near(q, hw * k); wide[i] = hw * k; break; } });
    for (let i = 1; i < P.length; i++) wide[i] = Math.min(wide[i], wide[i - 1] + 0.6); for (let i = P.length - 1; i > 0; i--) wide[i - 1] = Math.min(wide[i - 1], wide[i] + 0.6); // (little by little: at a sudden change a corner of bank stood in the water)
    for (const g of [1, -1]) P.forEach((q, i) => { const o = P[i - g]; if (at[i] || wide[i] < 0.99 * hw || !o || !at[i - g] || at[i + g] !== null) return; let a = 0, b = 1; const to = (t) => [o[0] + (q[0] - o[0]) * t, o[1] + (q[1] - o[1]) * t, q[2], q[3]]; for (let n = 0; n < 4; n++) { const t = (a + b) / 2; if (near(to(t))) a = t; else b = t; } P[i] = to(b); });
    const low = P.map(([x, y, ux, uy]) => Math.min(...[-1, 0, 1].map((k) => ground(x - uy * k * (hw + 1), y + ux * k * (hw + 1))))), D = [0]; for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    // (towards the tile's side the mean is taken over less and less, to nothing at it: both tiles come to the same height there)
    const z = P.map(([x, y], i) => { const R = Math.max(0, Math.min(REACH, Math.abs(H - Math.abs(x)), Math.abs(H - Math.abs(y)))); let s = low[i], n = 1; for (const g of [-1, 1]) for (let j = i + g; j >= 0 && j < P.length && Math.abs(D[j] - D[i]) < R; j += g) { const k = 1 - Math.abs(D[j] - D[i]) / R; s += low[j] * k; n += k; } return Math.min(s / n, low[i]) - depthOf(w); });
    // a street lies in a cutting there: the bed ends behind the cutting's edge, at a shaft down to the culvert (it went down to the road's own depth, and its banks stood as shards in the carriageway)
    for (let i = 0; i < P.length; i++) if (at[i] === "street") { let j = i, deep = 0; for (; at[j] === "street"; j++) deep = Math.max(deep, low[j] - road(P[j][0], P[j][1])); if (deep > 0.6) for (const [k, g] of [[i, -1], [j - 1, 1]]) for (let q = k + g; P[q] && Math.abs(D[q] - D[k]) < deep + 1; q += g) at[q] ||= "street"; while (at[j] === "street") j++; i = j - 1; }
    const level = (k) => { const c = river && at[k] === "water" ? river(P[k][0], P[k][1]) : -1e9; return c > -1e8 ? c : river && at[k] === "water" ? Math.max(...[-0.6, 0, 0.6].map((d) => river(P[k][0] + P[k][2] * d * hw, P[k][1] + P[k][3] * d * hw))) : -1e9; };
    if (river) at.forEach((a, k) => { const c = level(k) - waterOf(w); if (c > -1e8 && c < z[k] && (!at[k - 1] || !at[k + 1])) for (let i = 0; i < P.length; i++) z[i] = Math.min(z[i], c + Math.abs(D[i] - D[k]) * DOWN[0]); }); // (down the river's bank: it hung 2 m over the water)
    const own = z.slice(); at.forEach((a, k) => { if (a !== "street") return; const c = road(P[k][0], P[k][1]) - ROOF; if (c < own[k] && own[k] - c < 1) for (let i = 0; i < P.length; i++) { const to = c + Math.abs(D[i] - D[k]) * DOWN[i < k ? 0 : 1], side = Math.min(1, Math.max(0, H - Math.max(Math.abs(P[i][0]), Math.abs(P[i][1]))) / 20); if (to < own[i]) z[i] = Math.min(z[i], own[i] + (to - own[i]) * side); } }); // (room for the culvert under a level street; at the tile's side not: the next tile knows nothing of this street)
    for (let i = 0; i < P.length; i++) {
      if (at[i]) continue; let j = i; while (j + 1 < P.length && !at[j + 1]) j++;
      if (D[j] - D[i] >= SHORT) {
        for (let k = i; k < j; k++) { const a = { x: P[k][0], y: P[k][1], c: z[k], up: 0 }, b = { x: P[k + 1][0], y: P[k + 1][1], c: z[k + 1], up: 0 }; segs.push(Object.assign([0, a.x, a.y, b.x, b.y], { a, b, hw: Math.min(wide[k], wide[k + 1]), wk: 0, r: DUG })); }
        runs.push({ w, state, row: [0, ...P.slice(i, j + 1).flatMap(([x, y]) => [x, y])], z: z.slice(i, j + 1), flood: [level(i - 1), level(j + 1)], out: [[i, -1], [j, 1]].map(([k, g]) => { const d = 0.3 * w + 3, x = P[k][0] + P[k][2] * g * d, y = P[k][1] + P[k][3] * g * d; return river ? river(x, y) : -1e9; }) });
        const mouth = (k, g, q) => { const [x, y, ux, uy] = P[k], r = way?.(x - ux * g * (hw * 0.6 + 0.6), y - uy * g * (hw * 0.6 + 0.6)), a = r ? r.h + Math.PI / 2 - Math.atan2(uy, ux) : 0; if (Math.abs(a - Math.PI * Math.round(a / Math.PI)) > 0.77) return; q.wall = true; if (Math.abs(x) <= H && Math.abs(y) <= H) mouths.push({ x: x - ux * g * hw * 0.6, y: y - uy * g * hw * 0.6, ux: ux * g, uy: uy * g, w, z: z[k] }); };
        if (at[i - 1] === "street") mouth(i, 1, segs.at(i - j).a); if (at[j + 1] === "street") mouth(j, -1, segs.at(-1).b);
      }
      i = j;
    }
  }
  return { segs, runs, mouths };
}

/** What the ground's picture shows of them (groundpaint.js): bed and banks in their own earth, up to the culverts' walls. In a town the yards' pale grey lay over them. */
export const bedsOf = (runs) => runs.map((r) => [r.w + (2 * depthOf(r.w)) / 1.5, ...longer(r.row.slice(1), 0.3 * r.w)]);
const longer = (r, d) => { const n = r.length, on = (i, j) => { const x = r[i] - r[j], y = r[i + 1] - r[j + 1], L = Math.hypot(x, y) || 1; return [r[i] + (x / L) * d, r[i + 1] + (y / L) * d]; }; return [...on(0, 2), ...r.slice(2, n - 2), ...on(n - 2, n - 4)]; }; // (a bed is dug square, 0.6 of its half width past its last point: cutOf)
/** The water in them: rows for geom.js ribbons with their own surface, [{row, w, z}]. Where the sea or the river it runs into stands higher than its own water that comes up the bed, wider and out over the end of the cut
 *  (at the beach the sea's ground was cut away with the bed's square end and nothing lay over it but the earth of the cut, in green steps). */
export const brooks = (runs) => runs.filter((r) => r.state === 1).flatMap((r) => [{ row: r.row, w: r.w + (2 * waterOf(r.w)) / 1.5, z: r.z.map((z) => z + waterOf(r.w)) }, ...[0, 1].flatMap((e) => {
  const F = r.flood?.[e] ?? -1e9, n = r.z.length, id = (k) => (e ? n - 1 - k : k), P = [], Z = []; for (let k = 0; k < n; k++) { const z = r.z[id(k)]; P.push([r.row[1 + 2 * id(k)], r.row[2 + 2 * id(k)]]); Z.push(F - 0.02); if (z + waterOf(r.w) >= F || F > z + depthOf(r.w) + 0.3) break; }
  if (r.out?.[e] > -1e8) Z[0] = r.out[e] - 0.02; // (the sea's floor and its face fall away from the land: held level the water stood over it with a dark edge)
  if (F < -1e8 || P.length < 2) return []; const L = longer(P.flat(), 0.3 * r.w + 3); const row = (p, z, w) => { if (e) { p = [...p].reverse(); z = [...z].reverse(); } return { row: [0, ...p.flat()], w, z, out: L.slice(0, 2) }; };
  return [...(F - r.z[id(0)] - waterOf(r.w) > 0.3 ? [row(P, Z.map(() => F - 0.02), r.w + (2 * (F - r.z[id(0)])) / 1.5 + 0.2)] : []), row([L.slice(0, 2), P[0], P[1]], [Z[0], F - 0.02, F - 0.02], r.w + 4)]; // (in the bed as wide as the bed is at that height: wider it came through the ground behind the banks; past its end and just before it over the whole cut. A mapped river's level the bed has come down to already: only that last piece)
})]);
