// node web/js/ext/game/logic/frame.test.mjs: a scene in true metres (origin.m_deg) and one on the sphere meet the map alike
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frameOf, savedSpot } from "./frame.js";
import { toMap as flat, SIMPLIFY_M } from "../../world/index.js";
import { lonLatToMap, mPerDeg } from "../../../core/util.js";

const lon = 106.697975, lat = 10.772537, [x, y] = lonLatToMap(lon, lat), map = { x, y, m_per_unit: 200 };
const ball = { origin: { lon, lat }, map, half_m: 1500 }, real = { origin: { lon, lat, m_deg: [109370.4923, 110613.0774] }, map, half_m: 1500 };
for (const C of [ball, real]) { // a place at the square's corner: the frame's fit against the projection itself
  const [kx, ky] = mPerDeg(C.origin);
  for (const [u, v] of [[1500, 1500], [-1500, 1500], [1500, 0], [0, -1500]]) {
    const [mx, my] = lonLatToMap(lon + u / kx, lat + v / ky), [X, Y] = frameOf(C).toM(u, v);
    assert.ok(Math.hypot(X - (mx - x) * 200, Y - (y - my) * 200) < 0.15, `${u},${v}`);
  }
}
// an old saved spot is the same place on earth; a new one stays
const p = savedSpot(real, { city: "hcm", x: 1000, y: 1000, yaw: 1 }), s = mPerDeg(ball.origin), [kx, ky] = real.origin.m_deg;
assert.ok(Math.abs(p.x / kx - 1000 / s[0]) < 1e-9 && Math.abs(p.y / ky - 1000 / s[1]) < 1e-9 && p.yaw === 1);
assert.equal(savedSpot(real, p), p); assert.equal(savedSpot(ball, { x: 5 }).x, 5);
// one place, three views: every road node of the real TP.HCM file on the 2D map (ext/world: projected), in 2.5D and 3D
// (the scene drawn through frameOf's fit), and through lon/lat: and the 2D stroke's thinning together under 0.6 m
{
  const D = "../../../../data/", at = (f) => JSON.parse(readFileSync(new URL(D + f, import.meta.url)));
  const C = at("game/hcm.json"), doc = at("core/roads/hcm.json"), P = flat(doc.origin), h = C.half_m;
  let worst = 0, n = 0;
  for (let i = 0; i < doc.nodes.length; i += 2) {
    const u = doc.nodes[i], v = doc.nodes[i + 1];
    if (Math.max(Math.abs(u), Math.abs(v)) > h) continue;
    const [mx, my] = P(u, v), [X, Y] = frameOf(C).toM(u, v);
    worst = Math.max(worst, Math.hypot(X - (mx - C.map.x) * 200, Y - (C.map.y - my) * 200)); n++;
  }
  assert.ok(n > 5000 && worst + SIMPLIFY_M < 0.6, `${n} nodes, ${worst} m`);
  console.log(`three views: ${n} nodes, at most ${worst.toFixed(2)} m apart`);
}
console.log("ok frame");
