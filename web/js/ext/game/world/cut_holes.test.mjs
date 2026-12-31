// node web/js/ext/game/world/cut_holes.test.mjs — beside a street at its own height no hole in the ground: up to 4 m from its edge, where the drawn ground is left out
// (core/space.js cutOf, materials.js cutAway) a bank stands (geom.js cutBanks), or one sees the sea's sheet under the town. ONLY=ids: other squares.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import * as G from "../geom.js";
import * as LG from "../logic.js";
import { besideStreets, buildCarvedGround } from "./carved.js";
import * as HT from "./heights.js";
import * as ST from "./streets.js";
import * as SP from "../../../core/space.js";
import * as PL from "../../../core/streetplan.js";

const R = fileURLToPath(new URL("../../../../", import.meta.url)), ids = process.env.ONLY || "hcm,ha-long,lai-chau";
if (!existsSync(R + JSON.parse(readFileSync(`${R}data/game/manifest.json`)).archive.dev_url)) { console.log("SKIP cut holes: the scene archive is not here"); process.exit(0); }
CT.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => { const p = R + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p)); const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 }); } });
const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };
for (const id of ids.split(",")) {
  const C0 = await CT.loadCity(id, { prefer: "archive" }), C = { ...C0, ...ST.fitScene(C0) };
  const raw = JSON.parse(readFileSync(`${R}data/game/heights/${id}.json`)), rel = run(HT.fitStreets(HT.reliefOf(raw), C0.roads)), T = LG.terrainOf(C, rel), g = (x, y) => LG.heightAt(T.ter, C.half_m, x, y) - T.base, o0 = HT.streetHeights(C0.roads, raw), own = (x, y) => { const h = o0(x, y); return h == null ? null : h - T.base; };
  const lies = (V) => { const s = SP.surfaceOf(V.rows, () => 0, { walkOf: SP.SIDEWALK, only: true }); return (x, y) => s(x, y) === 1; }; /* (as world.js asks it) */ const half = (r) => (SP.widthOf(r) + SP.SIDEWALK(r[0])) / 2, V = run(SP.levelRoads(C.roads, g, half, () => false, own)), foot = SP.surfaceOf(V.rows, () => -1e9, { width: SP.widthOf, groundFor: () => V.ground, walkOf: SP.SIDEWALK }), sp = SP.createSpace(C, { roads: C.roads }), P = buildCarvedGround({ ...C, water: [] }, C.half_m, 2 * C.half_m + 1200, rel, g, false, true, null, undefined).heightAt, K = run(SP.cutOf(V.segs, (x, y) => Math.max(g(x, y), P(x, y)), C.half_m, (x, y) => sp.room?.(x, y) / 2 || 9, () => false, lies(V))), B = K.banks, nb = B.filter((b) => b?.[5]).length, low = B.filter((b) => b?.[5] && b[5] * b[6] < 0.5).length,
    plan = run(PL.streetPlan(V.rows, { walk: (r) => SP.SIDEWALK(r[0]), bend: 30, ground: V.ground })), ins = (x, y) => { const q = plan.shared(x, y); return !!q && PL.planLift(plan, q, x, y) != null; }; besideStreets(B, ins); const { N, rest } = run(K.lay(ins)), under = run(rest()), mesh = [G.cutBanks(B, P)]; mesh.push(run(G.cutHoles(B, P, mesh[0]))); const
    top = G.topOf(mesh), bt = (x, y, r = 0.004) => Math.max(top(x, y), top(x + r, y + r), top(x - r, y - r), top(x + r, y - r), top(x - r, y + r)); // (a point on the seam of two triangles lies in neither)
  // (as materials.js cutAway leaves pixels out: over the cut, and what lay() has found wholly under banks. Let pass: a slit under 10 cm deep, or one under 20 cm wide between a bank and a pavement: one is known, Cao Bang (426.3, 62.5), 1 m long)
  const open = (x, y, c) => { const p = P(x, y), k = Math.floor((y + K.half) * 2) * N + Math.floor((x + K.half) * 2); return p > c + 0.1 ? bt(x, y) === -Infinity : p > c - 0.95 && (under[k >> 3] >> (k & 7)) & 1 && bt(x, y, 0.02) === -Infinity && ![0.1, 0.2].some((r) => bt(x, y, r) > -Infinity || [[r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => foot(x + a, y + b) > -1e8 || ins(x + a, y + b))); };
   let n = 0, hole = 0, deep = 0; const ex = [];
  for (const s of V.segs) { const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy); if (L < 1) continue; for (let u = 1.5; u < L; u += 4) for (const w of [1, -1]) for (let d = 0.1; d < 4; d += 0.3) { const x = s.a.x + (dx * u) / L - (dy / L) * w * (s.hw + d), y = s.a.y + (dy * u) / L + (dx / L) * w * (s.hw + d); if (Math.max(Math.abs(x), Math.abs(y)) > C.half_m - 3 || foot(x, y) > -1e8 || ins(x, y)) continue; n++; const c = K.at(x, y); if (open(x, y, c)) { hole++; if (process.env.WHY) console.log("  hole", x, y, d, "m to the next cover", [0.03, 0.05, 0.1, 0.2, 0.5].find((r) => bt(x, y, r) > -Infinity || [[r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => foot(x + a, y + b) > -1e8 || ins(x + a, y + b)))); const h = P(x, y) - c; if (h > deep) { deep = h; ex[0] = [x, y].map((v) => +v.toFixed(1)); } } } }
  console.log(id, "asked", n, "holes", hole, "deepest", deep.toFixed(2), ...ex, "bank posts", nb, "under half a metre", low);
  // and none of the ground comes up through a street: over its whole width what the cut leaves lies under the paving (the bare ground, and the painted one over it, which goes by the same heights 20 m apart: detail/draw.js floor)
  const FG = 20, known = new Map(), node = (i, j) => { const k = i * 4096 + j; let z = known.get(k); if (z === undefined) known.set(k, (z = Math.max(g(i * FG, j * FG) - 0.3, P(i * FG, j * FG) + 0.06))); return z; }, floor = (x, y) => { const i = Math.floor(x / FG), j = Math.floor(y / FG), p = x / FG - i, q = y / FG - j, b = node(i + 1, j + 1), c = node(i, j); return p + q > 1 ? b + (node(i, j + 1) - b) * (1 - p) + (node(i + 1, j) - b) * (1 - q) : c + (node(i + 1, j) - c) * p + (node(i, j + 1) - c) * q; };
  let on = 0, up = 0, most = 0; for (const s of V.segs) { const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy); if (L < 1) continue; for (let u = 0.5; u < L; u += 1) for (let d = -s.hw + 0.1; d < s.hw; d += 0.4) {
    const x = s.a.x + (dx * u) / L - (dy / L) * d, y = s.a.y + (dy * u) / L + (dx / L) * d; if (Math.max(Math.abs(x), Math.abs(y)) > C.half_m - 3) continue; const q = plan.shared(x, y), l = q && PL.planLift(plan, q, x, y), h = l != null ? V.ground(x, y) + l : foot(x, y); if (h < -1e8) continue;
    const z = Math.max(P(x, y), floor(x, y)), k = Math.floor((y + K.half) * 2) * N + Math.floor((x + K.half) * 2), c = K.at(x, y); on++; if (z > h && z < c + 0.02 && !(z > c - 0.95 && (under[k >> 3] >> (k & 7)) & 1)) { up++; if (z - h > most) most = z - h; if (process.env.WHY) console.log("  through", x.toFixed(2), y.toFixed(2), (z - h).toFixed(3), "at", (s.hw - Math.abs(d)).toFixed(1), "of", s.wk, l != null); }
  } }
  console.log("  the ground through a street at", up, "of", on, "places, by", most.toFixed(2), "m at most"); assert.ok(up <= on * 0.0004, `${id}: the ground comes up through a street at ${up} of ${on} places`); // (970 in Cao Bang on 27 Dec 2026, 2035 before the half metres under a street were left out; what stays lies in the last metre at an edge)
  // and none in its side: where the hill's drawn edge begins, going out from the street, a bank comes up to it or a side hangs under it
  const alone = G.topOf([mesh[0]]), b = mesh[1], p = b.position, sides = new Set(), at = (x, y) => `${Math.round(x * 5)},${Math.round(y * 5)}`; let edges = 0, open2 = 0, feet = 0, stump = 0;
  for (let t = 0; t < b.index.length; t += 6) { const [a, q, r] = b.index.subarray(t, t + 3); if (Math.abs(p[3 * q] - p[3 * r]) + Math.abs(p[3 * q + 2] - p[3 * r + 2]) < 1e-6) for (let w = 0; w <= 1; w += 0.1) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) sides.add(at(p[3 * a] + (p[3 * q] - p[3 * a]) * w + i / 5, -p[3 * a + 2] - (p[3 * q + 2] - p[3 * a + 2]) * w + j / 5)); }
  for (const s of V.segs) { const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy); if (L < 1) continue; for (let u = 0.5; u < L; u += 1) for (const w of [1, -1]) { let was = false; for (let d = 0.05; d < 8; d += 0.1) {
    const X = (q) => [s.a.x + (dx * u) / L - (dy / L) * w * (s.hw + q), s.a.y + (dy * u) / L + (dx / L) * w * (s.hw + q)], [x, y] = X(d); if (Math.max(Math.abs(x), Math.abs(y)) > C.half_m - 3) break; if (foot(x, y) > -1e8 || ins(x, y)) { was = false; continue; }
    const c = K.at(x, y), z = P(x, y), k = Math.floor((y + K.half) * 2) * N + Math.floor((x + K.half) * 2); if (z > c + 0.02 || (z > c - 0.95 && (under[k >> 3] >> (k & 7)) & 1)) { was = true; continue; }
    if (d < 1) { const t = alone(x, y); if (t > -Infinity) { feet++; if (z > t + 0.1) { stump++; if (process.env.WHY && stump % 11 === 1) console.log("  stands", x.toFixed(2), y.toFixed(2), d.toFixed(2), (z - t).toFixed(2), (z - c).toFixed(2)); } } } // (the hill's own ground, not left out, stands out of the bank's foot)
    // (no bank near and the ground lower than the street: it meets the pavement's own side)
    if (was) { edges++; const t = Math.max(...[-0.12, -0.06, 0, 0.06, 0.12, 0.3].map((q) => bt(...X(d + q)))); if (z - t > 0.5 && !(t === -Infinity && z < c - 0.3) && !sides.has(at(x, y))) { open2++; if (process.env.WHY) console.log("  open", x.toFixed(2), y.toFixed(2), d.toFixed(2), (z - bt(x, y)).toFixed(2), (z - c).toFixed(2)); } } break;
  } } }
  console.log("  the hill's edge asked at", edges, "places, open by more than half a metre", open2);
  console.log("  at the banks' feet the ground drawn beside or under them at", feet, "places, standing out by over 10 cm", stump); assert.ok(stump <= edges * 0.02, `${id}: ground stands out of a bank at ${stump} of ${edges} places`);
  assert.ok(open2 <= 8, `${id}: ${open2} open sides of ${edges}`);
  assert.ok(n > 1000 && hole === 0, `${id}: ${hole} holes of ${n}`);
}
console.log("ok cut holes");
