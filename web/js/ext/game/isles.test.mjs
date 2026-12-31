// node web/js/ext/game/isles.test.mjs: the islands in a town's lakes and rivers (data/game/isles.json) are dry land, the water round them water, a pond on one water again.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSpace, polyGrid } from "../../core/space.js";
import * as CT from "./cities.js";
import { inside, islesIn, polygons } from "./geom.js";
const WEB = fileURLToPath(new URL("../../../", import.meta.url)), J = (f) => JSON.parse(readFileSync(`${WEB}data/game/${f}.json`)), I = J("isles").scenes;
if (!existsSync(WEB + J("manifest").archive.dev_url)) console.log("skipped: the archive is not built here");
else {
  CT.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
    const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
    const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
  } });
  const rowsOf = [1, 1, 5, 2, 9, 9], sum = { isles: 0, houses: 0, inWater: 0, dry: 0, ponds: 0, river: 0 }, bad = [];
  for (const [id, rows] of Object.entries(I)) {
    const C = await CT.loadCity(id, { prefer: "archive" }), S = createSpace(C), W = polyGrid(C.water), L = polyGrid(C.isles);
    assert.equal(C.isles.length, rows.length - (id === "quy-nhon" ? 1 : 0)); /* (the basin of Quy Nhơn is a hole of the river and water itself) */ assert.ok(C.holes && C.isles.every((r) => C.land.includes(r)), id); sum.isles += C.isles.length;
    for (const b of [...C.buildings, ...C.buildings_ms]) { const x = (b[2] + b[6]) / 2, y = (b[3] + b[7]) / 2; if (L.inside(x, y) >= 0) { sum.houses++; if (S.wet(x, y)) sum.inWater++; } }
    for (let x = -C.half_m + 5; x < C.half_m; x += 10) for (let y = -C.half_m + 5; y < C.half_m; y += 10) if (L.inside(x, y) >= 0) {
      if (!S.wet(x, y)) sum.dry++; else if (S.rivers.clear(x, y, 1) < 0) sum.river++; else if (W.inside(x, y) >= 0 && W.least(x, y) <= L.least(x, y)) sum.ponds++; else bad.push([id, x, y]);
    }
  }
  // the islands past a square's edge (`past`) are left open in the water drawn there (Hue's island in the north lay under the town's river)
  let open = 0; const shut = [];
  for (const [id, rows] of Object.entries(J("isles").past)) {
    const C = await CT.loadCity(id, { prefer: "archive" }); if (!C.water_out) continue; const G = polygons(C.water_out, "#000000", 0, () => 0, null, islesIn(C.isles_out)), p = G.position, hit = (x, y) => { for (let i = 0; i < G.index.length; i += 3) { const t = [0, 1, 2].flatMap((k) => [p[3 * G.index[i + k]], -p[3 * G.index[i + k] + 2]]); if (inside(t, x, y)) return true; } return false; };
    for (const r of C.isles_out || []) { const xs = r.filter((_, i) => !(i % 2)), ys = r.filter((_, i) => i % 2); let n = 0, wet = 0; for (let k = 1; k < 8; k++) for (let j = 1; j < 8; j++) { const x = Math.min(...xs) + (k / 8) * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + (j / 8) * (Math.max(...ys) - Math.min(...ys)); if (inside(r, x, y)) { n++; if (hit(x, y)) wet++; } } if (wet > n * 0.1) shut.push([id, xs[0], ys[0], wet, n]); else open++; }
  }
  console.log("past the edge", open, "open", JSON.stringify(shut)); assert.ok(open > 60 && shut.length <= 0.1 * open);
  // … and those in the square, also where two waters meet round one (Quy Nhơn's stood under see-through water: its first corner lay on the outline)
  const under = []; for (const id of Object.keys(I)) { const C = await CT.loadCity(id, { prefer: "archive" }); if (C.base === "sea") continue; const f = islesIn(C.isles); for (const w of C.water) { const open = f(w); for (const r of C.isles || []) if (!open.includes(r) ) { let n = 0, wet = 0; const xs = r.filter((_, i) => !(i % 2)), ys = r.filter((_, i) => i % 2), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); for (let k = 1; k < 20; k++) for (let j = 1; j < 20; j++) { const x = x0 + ((x1 - x0) * k) / 20, y = y0 + ((y1 - y0) * j) / 20; if (inside(r, x, y)) { n++; if (inside(w, x, y)) wet++; } } if (wet > n * 0.6) under.push([id, Math.round(x0), Math.round(y0), wet, n]); } } }
  console.log("isles under a sheet of water", JSON.stringify(under));
  assert.ok(under.length === 0, "an island of a town lies under its water");
  const st = [0, 0, 0, 2, 2, 2, 2, 4, 4, 4, 4, 6, 6, 6, 6, 8, 8, 8, 8, 10, 30, 10, 30, 0], q = CT.unstep(st), off = []; for (let i = 0; i < 14; i += 2) off.push(q[i + 1] - q[i]); // (a stair up to the right → one straight line)
  assert.ok(off.every((v) => Math.abs(v - 1) < 1e-9), `${off}`); assert.equal(CT.unstep(rowsOf), rowsOf);
  console.log("islands", JSON.stringify(sum)); assert.deepEqual(bad.slice(0, 5), []); assert.ok(sum.dry > 5 * (sum.ponds + sum.river));
}
