// Coming out of a side road (traffic.js reserve): nobody on the main road has to brake for one who crosses slowly. And which side a way right about is (turnSum).
import assert from "node:assert/strict";
import { buildGraph } from "./graph.js";
import { createTraffic, sideOf, turnSum } from "./traffic.js";
import { VEH } from "../ext/street/mix.js";
const kind = (id) => VEH.findIndex((v) => v.id === id), byLine = (g, cls, k) => g.edges.find((e) => e.cls === cls && Math.min(e.pts[k], e.pts.at(k - 2)) < -1), toMid = (g, e) => (Math.hypot(g.nodes[e.b].x, g.nodes[e.b].y) < 1 ? 1 : -1);
let crossed = 0;
for (let far = 60; far <= 300; far += 10) for (const back of [15, 25, 35]) { // a bicycle that far before the junction, a car on the main road from each distance
  const g = buildGraph([[0, -600, 0, 0, 0, 600, 0], [4, 0, -120, 0, 0, 0, 120]]), main = byLine(g, 0, 0), alley = byLine(g, 4, 1), sim = createTraffic(g, { seed: 1, max: 0, radius: 5000, maxDt: 0.5 });
  const car = sim.add({ e: main, dir: toMid(g, main), s: main.len - far, kind: kind("suv"), v: 18 }), bike = sim.add({ e: alley, dir: toMid(g, alley), s: alley.len - back, kind: kind("bicycle"), v: 4 });
  for (let k = 0; k < 80 && bike.e === alley; k++) {
    const v = car.v; sim.step(0.5, k * 0.5 + 0.5, { x: 0, y: 0 });
    if (car.e === main && car.why === "conf") assert.ok((v - car.v) / 0.5 < 1.5, `the car ${far} m off brakes with ${((v - car.v) / 0.5).toFixed(1)} m/s² for the bicycle ${back} m off`);
  }
  if (bike.e !== alley) crossed++;
}
assert.equal(crossed, 75); // (and it does get over)
// one that turns in sees whoever is on the painted crossing in its way out before it is round, and comes to a gentle stop (it braked at 5 to 16 m/s²)
let turned = 0;
for (const at of [9, 12]) for (let seed = 1; seed < 9; seed++) {
  const g = buildGraph([[1, -300, 0, 0, 0, 300, 0], [3, 0, -120, 0, 0]]), side = byLine(g, 3, 1), sim = createTraffic(g, { seed, max: 0, radius: 5000, maxDt: 0.5 }), car = sim.add({ e: side, dir: toMid(g, side), s: side.len - 50, kind: kind("sedan"), v: 8 });
  for (let k = 0, was = 8; k < 60; k++) {
    sim.step(0.5, k * 0.5 + 0.5, { x: 0, y: 0 }, [-at, at].map((x) => ({ x, y: x < 0 ? 1.7 : -1.7, v: 0, r: 0.5, zebra: true }))); if (!sim.agents.includes(car)) break;
    assert.ok((was - car.v) / 0.5 < 4 /* (drivers differ: one with a long reaction brakes a little harder) */, `it brakes with ${((was - car.v) / 0.5).toFixed(1)} m/s² for somebody ${at} m round the corner`); was = car.v;
    assert.ok(Math.hypot(Math.abs(car.x) - at, Math.abs(car.y) - 1.7) > car.len / 2 + 0.5, "never into them"); if (car.e !== side && car.v < 0.1) { turned++; break; }
  }
}
assert.ok(turned >= 12, `${turned} of 16 came round and waited`);
// right about by way of two right turns: from the kerb lane; one bend right back is a U-turn, from the inner lane
assert.equal(sideOf(turnSum(-2.9, -0.8)), -1); assert.equal(sideOf(turnSum(3.1, -1.6)), -1); assert.equal(sideOf(turnSum(3.1, 1.6)), 1); assert.equal(sideOf(turnSum(-2.9, -2.9)), 1); assert.equal(turnSum(0.1, -1), 0.1);
console.log("core/giveway ok");
