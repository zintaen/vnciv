// node web/js/ext/game/world/level_roads.test.mjs — no hill lies over a carriageway: in every hill town's square, along its streets, the ground against the street as
// drawn (core/space.js levelRoads, surfaceOf). ALL=1 prints the count before and after for each. At Cao Bang white edge lines ran over a green slope, their street under it.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import { heightAt, terrainOf } from "../logic.js";
import { cutOf, levelRoads, PAVE, ROAD_W, SIDEWALK, surfaceOf } from "../../../core/space.js";

const run = (g) => { for (;;) { const t = performance.now(), q = g.next(); slice = Math.max(slice, performance.now() - t); if (q.done) return q.value; } }; let slice = 0;
const width = (r) => r.w ?? ROAD_W[r[0]] ?? 4, half = (r) => (width(r) + SIDEWALK(r[0])) / 2;
/** Places every 5 m along the streets, five across: [asked, with ground over the street, the most of it (m), steps over 0.6 m along a street's middle in 1 m]. */
function buried(rows, ground, streets) {
  const top = surfaceOf(rows, () => -1e9, { width, groundFor: () => streets, walkOf: SIDEWALK }); let n = 0, bad = 0, most = 0, steps = 0;
  for (const r of rows) if (r[0] <= 4) for (let i = 1; i + 3 < r.length; i += 2) {
    const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], L = Math.hypot(dx, dy); if (L < 1) continue;
    for (let d = Math.min(2.5, L / 2); d < L; d += 5) for (const v of [-0.45, -0.25, 0, 0.25, 0.45]) {
      const x = r[i] + (dx * d - dy * v * width(r)) / L, y = r[i + 1] + (dy * d + dx * v * width(r)) / L, h = ground(x, y) - top(x, y); n++; if (h > 0) { bad++; most = Math.max(most, h); }
      if (!v && d + 1 < L && Math.abs(top(x + dx / L, y + dy / L) - top(x, y)) > 0.6) steps++;
    }
  }
  return [n, bad, +most.toFixed(2), steps];
}
/** Where streets meet: places on a carriageway, [asked, with a kerb, footway or verge drawn over it]. */
function strips(rows, streets) {
  const o = { width, groundFor: () => streets, walkOf: SIDEWALK }, all = surfaceOf(rows, () => -1e9, o), road = surfaceOf(rows, () => -1e9, { ...o, layers: 1 }), at = new Map(), id = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`; let n = 0, bad = 0;
  for (const r of rows) if (r[0] <= 4) for (let i = 1; i + 1 < r.length; i += 2) { const k = id(r[i], r[i + 1]), m = at.get(k); if (m) { m.n++; m.h = Math.max(m.h, half(r)); } else at.set(k, { n: 1, h: half(r), x: r[i], y: r[i + 1] }); }
  for (const m of at.values()) if (m.n > 1) for (let u = -1.2; u <= 1.2; u += 0.2) for (let v = -1.2; v <= 1.2; v += 0.2) { const x = m.x + u * m.h, y = m.y + v * m.h, h = road(x, y); if (h < -1e8) continue; n++; bad += all(x, y) > h + PAVE.walk - PAVE.road(6) + 0.065; } // (a pavement stands over the carriageway anyway, whole bands drawn; asked is by how much more: 6.5 cm, as when it lay 6 under it)
  return [n, bad];
}
{ // a slope of 1 in 2 with a street along it, one straight up it that meets the first, and a hollow under a long one
  const hill = (x, y) => 0.5 * y + 3 * Math.sin(x / 30), rows = [[3, 0, 0, 120, 0], [4, 60, 0, 60, 60], [3, 0, 80, 120, 80]], V = run(levelRoads(rows, hill, half));
  assert.ok(buried(rows, hill, hill)[1] > 20); const q = buried(V.rows, hill, V.ground); assert.ok(q[1] / q[0] < 0.01, `${q}`);
  assert.deepEqual(run(levelRoads(rows, () => 4, half)).rows, rows, "level ground: nothing is cut");
}
// a side street at every so many metres of a 30 % slope: each junction joins at one height taken from the ground, once. Its height fed the raise of the next pass, five times: 11 m up.
for (const gap of [100, 40, 12]) {
  const g = (x) => 100 - 0.3 * x, main = [3], side = []; for (let x = 0; x <= 300; x += gap) { main.push(x, 0); if (x > 0 && x < 300) side.push([4, x, 0, x, 40]); }
  const V = run(levelRoads([main, ...side], g, () => 5)); let m = 0; for (let x = 0; x <= 300; x++) m = Math.max(m, V.ground(x, 0) - g(x)); assert.ok(m < 3.6, `side streets every ${gap} m: the street ${m.toFixed(1)} m over its slope`);
}
const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), gm = JSON.parse(readFileSync(`${WEB}data/game/manifest.json`));
if (!existsSync(WEB + gm.archive.dev_url)) console.log("skipped on real data: the archive is not built here");
else {
  CT.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
    const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
    const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
  } });
  const bad = [], sum = [0, 0, 0], cross = [0, 0, 0], own = { n: 0, over: 0, most: 0, steps: 0, strips: 0, off: 0, asked: 0, ms: 0, slice: 0 }; let slow = 0;
  for (const { id } of gm.cities) {
    const C = await CT.loadCity(id, { prefer: "archive" }), T = terrainOf(C, await CT.loadRelief(id)); if (C.base === "sea" || !T.hasRelief || !C.roads) continue;
    const g = (x, y) => heightAt(T.ter, C.half_m, x, y) - T.base, t = performance.now(), V = run(levelRoads(C.roads, g, half)), ms = performance.now() - t, b = buried(C.roads, g, g), a = buried(V.rows, g, V.ground); slow = Math.max(slow, ms); const c0 = strips(C.roads, g), c1 = strips(V.rows, V.ground); cross[0] += c1[0]; cross[1] += c0[1]; cross[2] += c1[1];
    sum[0] += b[0]; sum[1] += b[1]; sum[2] += a[1]; if (process.env.ALL) console.log(id, "places", b[0], "under the hill before", b[1], "most", b[2], "steps", b[3], "| after", a[1], "of", a[0], "most", a[2], "steps", a[3], "strips", ...c0, ...c1, "ms", Math.round(ms), "points", C.roads.reduce((s, r) => s + r.length / 2, 0) | 0, V.rows.reduce((s, r) => s + r.length / 2, 0) | 0);
    { // at its own height, the hill cut away (here the ground's under its middle, 5 dm lower: a file's heights are not the ground's)
      slice = 0; const t1 = performance.now(), want = (x, y) => g(x, y) - 0.5, W = run(levelRoads(C.roads, g, half, () => false, want)), K = run(cutOf(W.segs, g, C.half_m)), ms1 = performance.now() - t1, cut = (x, y) => Math.min(g(x, y), K.at(x, y));
      const inside = W.rows.filter((r) => r.every((v, i) => !i || Math.abs(v) < C.half_m - 12)), q = buried(inside, cut, W.ground), st = strips(W.rows, W.ground); let off = 0, asked = 0;
      for (const r of W.rows) if (r[0] <= 4) for (let i = 1; i + 1 < r.length; i += 2) { asked++; if (Math.abs(W.ground(r[i], r[i + 1]) - want(r[i], r[i + 1])) > 0.5) off++; }
      own.n += q[0]; own.over += q[1]; own.most = Math.max(own.most, q[2]); own.steps += q[3]; own.strips += st[1]; own.off += off; own.asked += asked; own.ms = Math.max(own.ms, ms1); own.slice = Math.max(own.slice, slice);
      if (process.env.ALL) console.log("  own height:", ...q, "strips", st[1], "points", asked, "over 0.5 m off", off, "ms", Math.round(ms1), "banks", K.banks.filter((b) => b?.[5]).length, "walls", K.banks.filter((b) => b?.[5] && b[6] === 8).length);
    }
    if (a[1] / a[0] > 0.002) bad.push([id, ...a]);
  }
  console.log("at their own height", JSON.stringify(own)); console.log("crossings asked at", cross[0], "places, a kerb or footway over the carriageway: streets as the ground lies", cross[1], "levelled", cross[2]); console.log("streets asked at", sum[0], "places, under the ground before", sum[1], "now", sum[2], "; the slowest town ms", Math.round(slow), "longest slice", +slice.toFixed(1)); assert.ok(cross[2] < 0.015 * cross[0], "crossings on slopes are level"); assert.deepEqual(bad, [], "ground over the streets: [town, asked, under it, the most m, steps]");
}
console.log("ok level roads");
