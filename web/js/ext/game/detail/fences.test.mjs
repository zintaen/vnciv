// node web/js/ext/game/detail/fences.test.mjs: walls, fences and hedges stop who walks, rides and drives, and lock nobody in: made-up yards, then, where the
// street archive is on this machine, twenty yards and more of real tiles (ALL=1 prints them), asked with the collision itself and a walker's width.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSpace } from "../../../core/space.js";
import { slide } from "../logic.js";
import { bodyDiscs } from "../world/place.js";
import { BODY } from "../drive/crash.js";
import { createVehicle, stepLivingVehicle } from "../drive/vehicle.js";
import { fenceGrid, fences } from "./fences.js";
import * as D from "./tiles.js";

/** Can a walker 0.35 m wide at (x, y) get out of there: over the tile's side, or 60 m² × 1000 of open ground? no(x, y): shut. → true, or the ground's m². */
function wayOut(x, y, no, half) {
  const N = 4 * half, ix = (v) => Math.floor((v + half) * 2), c = (i) => (i + 0.5) / 2 - half, s = ix(y) * N + ix(x), seen = new Set([s]), Q = [s]; if (ix(x) < 0 || ix(y) < 0 || ix(x) >= N || ix(y) >= N || no(c(ix(x)), c(ix(y)))) return true;
  for (let h = 0; h < Q.length; h++) { const k = Q[h], a = k % N, b = (k - a) / N; if (!a || !b || a === N - 1 || b === N - 1 || h > 24e4) return true; for (const m of [k - 1, k + 1, k - N, k + N]) if (!seen.has(m)) { seen.add(m); if (!no(c(m % N), c(Math.floor(m / N)))) Q.push(m); } }
  return Q.length / 4;
}
const house = (a, b, c, d) => [60, 1, a, b, c, b, c, d, a, d], ring = (a, b, c, d) => [a, b, c, b, c, d, a, d, a, b];
const scene = (lines, { rows = [], roads = [[4, -100, 0, 100, 0]], ...o } = {}) => { const space = createSpace({ buildings: rows, buildings_ms: [], roads, holes: true }), F = fences(lines, { space, half: 100, rows, ...o }), g = fenceGrid(F); return { F, g, space, no: (x, y) => space.hit(x, y, 0.35) || g.hit(x, y, 0.35) }; };

// a yard with a house in it and no gate on the map: one opening, on the street's side, and everybody gets out
{ const { F, g, no } = scene([["wall", 2.2, ring(-15, 8, 15, 30)]], { rows: [house(-5, 14, 5, 24)] }); assert.equal(F.open.length, 1); assert(Math.abs(F.open[0][1] - 8) < 0.01, "towards the street"); assert.equal(wayOut(0, 27, no, 100), true); assert(g.hit(15, 20, 0.3) && g.hit(-10, 30, 0.3) && !g.hit(20, 20, 0.3)); }
// the map's gate is the opening, no other is made; the same for a path through it
for (const o of [{ gates: [[15, 20]] }, { paths: [[2, 10, 20, 25, 20]] }]) { const { F, g, no } = scene([["fence", 1.6, ring(-15, 8, 15, 30)]], { ...o, roads: [[4, -100, 0, 100, 0], [4, 30, -100, 30, 100]] }); assert.equal(F.open.length, 0); assert(!g.hit(15, 20, 0.4) && g.hit(0, 8, 0.4)); assert.equal(wayOut(0, 20, no, 100), true); }
// three yards in a row behind one another, and a street that lies wholly inside a walled ground: every one opens
{ const { F, no } = scene([10, 30, 50].map((y) => ["hedge", 1.3, ring(-15, y, 15, y + 20)]), { roads: [[4, -100, 0, 100, 0], [4, -5, 60, 5, 60]] }); assert(F.open.length >= 3); for (const y of [20, 40, 55]) assert.equal(wayOut(0, y, no, 100), true, `${y}`); }
// none in the carriageway, none across a street or its footway, none along a house's own front; along the footway it stays
{ const { g } = scene([["fence", 0.8, [-50, 0.5, 50, 0.5]], ["wall", 2.2, [40, -30, 40, 30]], ["wall", 2.2, [-30, 20, 30, 20]], ["hedge", 1.3, [-90, 5, -60, 5]]], { rows: [house(-6, 20.4, 6, 30)] });
  assert(!g.hit(0, 0, 1.5) && !g.hit(40, 0, 3) && !g.hit(40, 4.5, 0.4) && g.hit(40, 20, 0.4)); assert(!g.hit(0, 20, 0.35) && g.hit(-20, 20, 0.35)); assert(g.hit(-75, 5, 0.35)); }

// who runs, jumps and drives against each of the three
for (const [shape, h] of [["wall", 2.2], ["fence", 1.6], ["hedge", 1.3]]) {
  const g = fenceGrid([[shape, h, [-50, 10, 50, 10]]]); let p = [0, 5]; for (let i = 0; i < 200; i++) p = slide(...p, p[0] + 0.01, p[1] + 0.35, (x, y, r) => g.hit(x, y, r)); assert(p[1] < 9.7 && p[0] > 1, `${shape}: a runner stops and goes along it (${p})`);
  assert(g.hit(0, 10, 0.3, h - 0.5) && !g.hit(0, 10, 0.3, h), `${shape}: over it from its own height on`);
  for (const kind of ["sedan", "scooter"]) for (const dt of [1 / 60, 0.05]) { const st = createVehicle(kind, 0, -60, Math.PI / 2), [L, W] = BODY[kind], E = Math.max(0, (L - W) / 2); let top = 0, far = -1e9;
    for (let i = 0; i < 12 / dt; i++) { stepLivingVehicle(st, { throttle: 1 }, dt, { hit: (x, y) => bodyDiscs(x, y, st.h, W, L, true).some(([u, v, r]) => g.hit(u, v, r)) }); top = Math.max(top, st.v); far = Math.max(far, st.y + E); } assert(top > 8 && far < 10.05, `${shape}: ${kind} at ${top.toFixed(1)} m/s got to ${far.toFixed(2)}`); }
}

const W = fileURLToPath(new URL("../../../../", import.meta.url)), A = JSON.parse(readFileSync(W + "data/game/streets.json")).archive;
if (!existsSync(W + A.dev_url)) console.log("real yards: skipped (the archive is not here)");
else {
  const fetch = async (u, o = {}) => { const p = W + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p)); const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 }); };
  D.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch }); const rules = await D.loadRules(), bad = []; let sides = 0, tiles = 0, inside = 0;
  for (const [x, y] of [[1148, 1806], [1150, 1803], [1031, 376], [1260, 1012], [1485, 1601]]) { // (TP.HCM, Hà Nội, Huế, Nha Trang)
    const T = await D.getTile(x, y); if (!T) continue; const p = D.plan(T, { rules }), B = p.things.lines.filter((l) => l[0] !== "wire"), g = fenceGrid(B), no = (u, v) => p.space.hit(u, v, 0.35) || g.hit(u, v, 0.35); tiles++;
    for (const s of g.near(0, 0, 900).filter((_, i, L) => i % Math.ceil(L.length / 40) === 0)) { const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; for (const e of [1, -1]) { const u = (s[0] + s[2]) / 2 - ((s[3] - s[1]) / L) * e, v = (s[1] + s[3]) / 2 + ((s[2] - s[0]) / L) * e, m = wayOut(u, v, no, p.half); sides++; if (m !== true && m > 2) bad.push([x, y, +u.toFixed(1), +v.toFixed(1), m]); } }
    for (const t of p.things.pts) if (t[4] === "illustrative" && g.hit(t[1], t[2], 0.2)) inside++; // (what the game itself plants)
    for (const s of B) for (let i = 0; i < s[2].length; i += 2) if (p.space.clear(s[2][i], s[2][i + 1]) < 0) inside++;
  }
  if (process.env.ALL) console.log({ tiles, sides, bad }); assert(sides > 20 * tiles); assert.equal(inside, 0); assert.deepEqual(bad, [], "ground shut in on all sides: [tile, tile, x, y, m²]"); console.log(`real yards: ${sides} sides of fences on ${tiles} tiles, all open somewhere`);
}
console.log("ok fences");
