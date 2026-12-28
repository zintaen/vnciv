// node web/js/ext/game/world/street_edges.test.mjs — the edges a passer-by sees: the ground between two pavements (closer than BETWEEN m) meets both without a step over 5 cm and
// has none on its way (asked at every metre of the edge; steep: more than 0.65 m a metre, or a hill between them: there it is cut and a bank stands, cut_holes.test.mjs); and no kerb turns there and back within a metre (teeth). One square; ONLY=hcm,dn: those; ALL=1: every one (an hour). WHY=1: where.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import { planMesh, ribbons, topOf } from "../geom.js";
import { apron, bareEdges, edgesOf, goesOn, underfoot } from "./apron.js";
import { heightAt, terrainOf } from "../logic.js";
import { BRIDGE_SIDEWALK, detectOsmBridges } from "./bridges.js";
import { fitStreets, streetHeights } from "./heights.js";
import { fitScene } from "./streets.js";
import { createSpace, KERB_M, levelRoads, PAVE, SIDEWALK, segGrid, sunkSides, surfaceOf, widthOf } from "../../../core/space.js";
import { decodeRoads } from "../../../core/roads.js";
import { addRamps } from "../../../core/kerbs.js";
import * as SP from "../../../core/streetplan.js";
import { byMetre, planLift, readPlan, ringsOf, streetAt, streetPlan } from "../../../core/streetplan.js";
{ // (a walkers' lane has its whole outline as an edge, but for what lies in a junction's square; and a drop over 0.6 m is a slope, not a wall)
  const len = (skip) => bareEdges([[5, 0, 5, 100, 5]], () => 1, () => 0.14, () => () => 0, skip).reduce((s, e) => s + Math.hypot(e[3] - e[0], e[4] - e[1]), 0), all = len(() => false);
  assert.ok(all > 200, `a lane's outline: ${all}`); assert.ok(Math.abs(all - len((x) => x > 48 && x < 64) - 32) < 0.01); assert.equal(len(() => true), 0);
  const slope = (drop, shore = 99) => { const it = apron([[100, 0, drop, 0, 0, drop]], () => 0, () => null, (x, y) => Math.abs(y) > shore); let r = it.next(); while (!r.done) r = it.next(); return r.value.index.length; };
  assert.ok(slope(1, 5) > 0, "a slope down to the water's edge"); assert.equal(slope(1, 0.4), 0, "a quay right at the water stands");
  assert.ok(slope(0.3, 3) > 0, "a small drop beside water too");
  { const it = apron([[100, 0, 0.3, 0, 0, 0.3]], () => 0, () => null); let r = it.next(); while (!r.done) r = it.next(); const at = topOf(underfoot(r.value), 4); assert.ok(Math.abs(at(50.3, -0.05) - 0.3) < 1e-6 && Math.abs(at(50.3, 2) - 0.135) < 1e-3 && at(50.3, -0.2) < 0, "a foot finds the slope a little under the street"); }
  { // (water beside half of the edge: slope there, wall here, and between them the slope's side closed from its top to the ground)
    const it = apron([[24, 0, 1, 0, 0, 1]], () => 0, () => null, (x, y) => x < 11 && Math.abs(y) > 0.4); let r = it.next(); while (!r.done) r = it.next(); const { position: p, index: I } = r.value; let up = 0;
    for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => I[t + k] * 3), area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2]); if (Math.abs(area) < 1e-6 && Math.max(p[a + 1], p[b + 1], p[c + 1]) > 0.99 && Math.min(p[a + 1], p[b + 1], p[c + 1]) < 0 && new Set([p[a + 2], p[b + 2], p[c + 2]]).size > 1) up++; }
    assert.equal(up, 2, "the slope's side is closed");
  }
  { const rows = [[5, 0, 5, 100, 5]], all = bareEdges(rows, () => 1, () => 0.14, () => () => 0, () => false), on = goesOn(rows, () => 1, (x) => x > 99.9), gone = all.filter(on), l = (e) => Math.hypot(e[3] - e[0], e[4] - e[1]);
    assert.ok(gone.length && gone.every((e) => e[0] > 99.9 && e[3] > 99.9) && Math.abs(gone.reduce((s, e) => s + l(e), 0) - 2) < 0.01, "only the front at the square's edge, where the street goes on, is no edge"); }
  for (const drop of [0.3, 1, 1.9]) assert.ok(slope(drop) > 0, `a drop of ${drop} m has no slope`);
}

let slice = 0; const run = (g) => { for (;;) { const t = performance.now(), q = g.next(); slice = Math.max(slice, performance.now() - t); if (q.done) return q.value; } };
const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), gm = JSON.parse(readFileSync(`${WEB}data/game/manifest.json`)), built = existsSync(WEB + gm.archive.dev_url), ONLY = process.env.ONLY?.split(",") || (process.env.ALL ? null : ["kon-tum"]);
CT.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
} });
// Each square's own ceiling, [m with a step, teeth]: what was found there last, no judgement that it is good; it may only go down.
const CEIL = { "kon-tum": [31.8, 0], hcm: [130.8, 34], hn: [76.9, 19], "cao-bang": [150.5, 10] }, over = [];
const T0 = 16, all = { met: 0, bad: 0, steep: 0, kerb: 0, teeth: 0 }, TURN = 40 / 57.3, o = [0, 0, 0, 0, 0, 0];
/** The places on a ring [x, y, …] where the line turns by more than TURN and, within a metre, back again. */
const teeth = (r, side) => {
  const n = r.length / 2, P = (i) => [r[2 * (i % n)], r[2 * (i % n) + 1]], a = []; let len = 0;
  for (let i = 0; i < n; i++) { const p = P(i), q = P(i + 1), z = P(i + 2), t = Math.atan2(z[1] - q[1], z[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]); a.push({ q, t: Math.atan2(Math.sin(t), Math.cos(t)), l: Math.hypot(q[0] - p[0], q[1] - p[1]) }); if (!side(p) || !side(q)) len += a.at(-1).l; }
  const out = []; for (let i = 0; i < n; i++) { if (Math.abs(a[i].t) < TURN || side(a[i].q)) continue; for (let d = 0, j = i + 1; j < i + n; j++) { d += a[j % n].l; if (d > 1 || side(a[j % n].q)) break; if (Math.abs(a[j % n].t) > TURN && a[j % n].t * a[i].t < 0) { out.push(a[i].q); break; } } }
  return [out, len];
};
{ const no = () => false; assert.equal(teeth([0, 0, 9, 0, 9, 9, 0, 9], no)[0].length, 0, "a square has none"); assert.ok(teeth([0, 0, 4, 0, 4, 0.5, 5, 0.5, 5, 0, 9, 0, 9, 9, 0, 9], no)[0].length >= 2, "a tooth"); }
for (const c of gm.cities) {
  if ((ONLY && !ONLY.includes(c.id)) || (!built && !c.fallback)) continue;
  const C0 = { ...(await CT.loadCity(c.id, { prefer: built ? "archive" : "json" })), coreRoads: existsSync(`${WEB}data/core/roads/${c.id}.json`) ? decodeRoads(JSON.parse(readFileSync(`${WEB}data/core/roads/${c.id}.json`))) : null }, /* (the road file: its lanes and widths, as in the game) */ C = { ...C0, ...fitScene(C0) }, doc = run(fitStreets(await CT.loadRelief(c.id), C0.roads)), T = terrainOf(C, doc), g = T.hasRelief ? (x, y) => heightAt(T.ter, C.half_m, x, y) - T.base : () => 0; if (!C.roads?.length) continue;
  const own0 = T.hasRelief ? streetHeights(C0.roads, doc?.doc) : null, own = own0 && Object.assign((x, y) => { const h = own0(x, y); return h == null ? null : h - T.base; }, { bridges: own0.bridges }), br = detectOsmBridges(C, g, null, createSpace(C, { roads: C.roads }), own), onBr = (row, ...p) => { const l = br.hasBridges && br.liftFor(row); return !!l && (l(p[0], p[1]) > 0.05 || l(p[2], p[3]) > 0.05 || l((p[0] + p[2]) / 2, (p[1] + p[3]) / 2) > 0.05); };
  const half = (r) => (widthOf(r) + SIDEWALK(r[0])) / 2, V = T.hasRelief ? run(levelRoads(C.roads, g, half, (r, x, y) => br.hasBridges && br.liftFor(r)?.(x, y) > 0.05, own)) : { rows: C.roads, ground: g }, rows = V.rows, H = V.ground; slice = 0;
  const t0 = performance.now(), plan = run(streetPlan(rows, { walk: (r) => SIDEWALK(r[0]), skip: onBr, bend: T.hasRelief ? 30 : 60, ground: H })), ramps = (T.hasRelief && (plan.ground = byMetre(H)), addRamps)(plan, plan.junctions.filter((_, i) => i % 8 === 0).flatMap((j) => j.legs.map((q) => ({ x: q.x + q.dir[0] * 3, y: q.y + q.dir[1] * 3, ux: q.dir[0], uy: q.dir[1], w: 2 * q.hw })))), sides = { lift: PAVE.walk, d: 0.5, c: "#808080", ground: g }, M = run(planMesh(plan, { road: () => "#606060", walk: "#a0a0a0", kerb: "#b0b0b0", sides })), ms = performance.now() - t0;
  const flatRows = rows.flatMap((r) => { if (!br.hasBridges || !br.liftFor(r)) return [r]; const o = []; for (let i = 1; i + 3 < r.length; i += 2) if (!onBr(r, r[i], r[i + 1], r[i + 2], r[i + 3])) o.push(Object.assign([r[0], r[i], r[i + 1], r[i + 2], r[i + 3]], { w: r.w })); return o; }); // (without the pieces on bridges: those are ribbons of their own, over or beside the junction)
  const drawn = topOf([ribbons(flatRows, (k, r) => ({ w: widthOf(r) + (k < 5 ? SIDEWALK(k) : 0), c: "#a0a0a0", lift: k < 5 ? PAVE.walk : PAVE.road(k), ground: H }), g, plan), M.road, M.walk, M.kerb], 4), side = { w: 0.02, c: "#808080", lift: PAVE.walk - 1, ground: H };
  const S = ribbons(rows, (k, r) => (k >= 5 ? null : { ...side, bridgeLift: br.hasBridges ? br.liftFor(r) : null, sides: { w: widthOf(r) + SIDEWALK(k), lift: PAVE.walk, d: 0.5, c: "#808080", ground: g } }), g, plan), wet = C.water?.length || C.rivers?.length ? createSpace(C, { roads: C.roads }).wet : () => false, band = segGrid(flatRows, half);
  const L = [...edgesOf(S), ...edgesOf(M.side)], up = topOf([run(apron([...L, ...bareEdges(flatRows, (r) => widthOf(r) / 2, PAVE.road, () => H, (x, y) => !!plan.shared(x, y))], (x, y) => g(x, y) - 0.05, streetAt(plan, band), wet, SP.streetTop?.(plan, band, () => H)))], 4), q = { met: 0, bad: 0, steep: 0, kerb: 0, teeth: 0 };
  // (in the shared squares the pavement's outline itself is asked, not the edges the drawing hands on: one left out there is a hole)
  const E = edgesOf(S), rings = (t, k) => { const s = t.fine ? 2 : 1, n = T0 * s, X = t.i * T0, Y = t.j * T0, f = new Float64Array((n + 1) ** 2); if (Math.max(Math.abs(X), Math.abs(Y), Math.abs(X + T0), Math.abs(Y + T0)) > C.half_m) return []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) f[j * (n + 1) + i] = readPlan(t, X + i / s, Y + j / s, o)[k]; return ringsOf(f, n, X, Y, 1 / s); };
  for (const t of plan.tiles.values()) if (t.shared) for (const r of rings(t, 1)) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, [a, b, c, d] = [r[i], r[i + 1], r[j], r[j + 1]]; if ((a === c && a % T0 === 0) || (b === d && b % T0 === 0)) continue; E.push([a, b, null, c, d, null]); }
  // (metre by metre, a little beside the middle of each: on the seam between two pieces of ground nothing is found; an edge's one middle said nothing of its other metres)
  for (const [X0, Y0, H0, X1, Y1, H1] of E) { const D = Math.hypot(X1 - X0, Y1 - Y0), n = Math.ceil(D), l = D / n; if (l < 0.3) continue; for (let i = 0; i < n; i++) {
    const F = (i + 0.47) / n, u = (Y1 - Y0) / D, v = (X0 - X1) / D, x = X0 + (X1 - X0) * F, y = Y0 + (Y1 - Y0) * F, h = H0 == null ? drawn(x - u * 0.05, y - v * 0.05) : H0 + (H1 - H0) * F; if (h === -Infinity || Math.abs(x) > C.half_m - 9 || Math.abs(y) > C.half_m - 9) continue;
    let r = 0.05; while (r < 8 && drawn(x + u * r, y + v * r) === -Infinity) r += 0.1; if (r >= 7.9 || r < 0.3) continue; while (drawn(x + u * (r - 0.01), y + v * (r - 0.01)) > -Infinity) r -= 0.01;
    const t = drawn(x + u * (r + 0.03), y + v * (r + 0.03)); if (wet(x + (u * r) / 2, y + (v * r) / 2)) continue; if (Math.abs(h - t) > 0.65 * r || [0.05, 0.25, 0.5, 0.75, 0.95].some((k) => g(x + u * r * k, y + v * r * k) > h + (t - h) * k + 0.03)) { q.steep += l; continue; } q.met += l;
    let z = h, at = 0, bad = null; for (let d = 0.02; ; d = Math.min(d + 0.1, r - 0.02)) { const s = d > r - 0.02 ? t : Math.max(up(x + u * d, y + v * d), g(x + u * d, y + v * d), drawn(x + u * d, y + v * d)); /* (the paving is drawn a few cm past its outline here and there: that is no step) */ if (Math.abs(s - z) > 0.05 + 0.7 * (d - at)) bad ??= [d, s - z]; z = s; at = d; if (d >= r - 0.021) { if (Math.abs(t - z) > 0.05 + 0.7 * (r + 0.03 - d)) bad ??= [r, t - z]; break; } }
    if (bad) { q.bad += l; if (process.env.WHY) console.log("  step", x.toFixed(1), y.toFixed(1), `${l.toFixed(1)} m long, ${bad[1].toFixed(2)} at ${bad[0].toFixed(1)} of ${r.toFixed(1)}`, (h - t).toFixed(2)); }
  } }
  for (const t of plan.tiles.values()) {
    if (t.shared) for (const r of rings(t, 0)) { const [at, l] = teeth(r, ([x, y]) => x % T0 === 0 || y % T0 === 0 || readPlan(t, x, y, o)[1] > -0.3); q.kerb += l; q.teeth += at.length; if (process.env.WHY) for (const [x, y] of at) console.log("  tooth", x.toFixed(1), y.toFixed(1)); }
  }
  for (const k in q) all[k] += q[k]; console.log(c.id.padEnd(16), `between ${q.met.toFixed(0)} m, a step ${q.bad.toFixed(1)}; steep ${q.steep.toFixed(0)}; kerb ${q.kerb.toFixed(0)} m, teeth ${q.teeth}`); const top = CEIL[c.id]; if (!top) console.log("  (no ceiling yet)"); else if (q.bad > top[0] + 0.5 || q.teeth > top[1]) over.push(`${c.id}: ${q.bad.toFixed(1)} m with a step, ${q.teeth} teeth; its ceiling ${top}`);
}
if (!built && !all.met && !all.kerb) { console.log(`street_edges: no ${gm.archive.dev_url} here (python tools/store.py pull --dev): skipped`); process.exit(0); }
console.log("all", JSON.stringify(all)); assert.ok(all.met > 0 && all.kerb > 0); assert.deepEqual(over, []);
console.log("ok street_edges");
