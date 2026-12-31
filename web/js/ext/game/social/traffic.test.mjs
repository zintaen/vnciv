// node web/js/ext/game/social/traffic.test.mjs: a person in the way of the traffic is struck by the vehicle that comes, as long, wide and heavy as it is. (Until 29 Dec 2026 every
// one of them was a scooter to the people on foot: the side of a car went through a man, and a container lorry was 6 m past him before it struck.)
import test from "node:test";
import assert from "node:assert/strict";
import { VEH, VI } from "../../street/mix.js";
import { createSocialWorld, stepSocialWorld, syncBubble } from "./bubble.js";
import { createVitals } from "./combat.js";
import { vehiclesBy } from "./traffic.js";

/** A vehicle of the traffic drives over who stands `off` m beside its middle line. → {past: m its nose is past them as it strikes, v: m/s they leave with, hp} or null */
function struck(id, kmh, off) {
  const V = VEH[VI[id]], v = kmh / 3.6, w = createSocialWorld({ region: "south" }), me = { id: "me", x: 0, y: -15, yaw: 0, speed: 0, vitals: createVitals() };
  for (let k = 0, x = -14; x < V.lenM / 2 + 2; k++, x += v / 20) {
    const S = { px: 0, py: -15, live: { parked: [], nearAgents: [{ id: 7, kind: VI[id], x, y: 0, h: 0, v }], mapTrafficVehicle: () => ({ kind: V.cls === "bike" ? "scooter" : V.cls === "car" ? "sedan" : "suv" }) } };
    syncBubble(w, me, [{ id: "n", seed: 11, x: 0, y: off, yaw: 0, role: "bystander" }], vehiclesBy(S), 1000 + k * 50);
    const n = w.npcs.get("n"); n.x = 0; n.y = off; const e = stepSocialWorld(w, me, 0.05, 1000 + k * 50).find((q) => q.type === "ped_struck");
    if (e) return { past: x + V.lenM / 2, v: Math.hypot(e.vx, e.vy), hp: n.vitals.hp };
  }
  return null;
}

test("who stands in the way is struck by the nose of what comes, at its whole width, and by its weight", () => {
  for (const kmh of [20, 40, 60]) {
    for (const id of ["scooter", "sedan", "boxtruck", "container"]) for (const off of [0, VEH[VI[id]].wM / 2 - 0.1]) { const r = struck(id, kmh, off); assert.ok(r && r.past < 0.05, `${id} at ${kmh} km/h, ${off.toFixed(2)} m off its middle: ${r ? `its nose is ${r.past.toFixed(2)} m past them` : "it drives through them"}`); }
    const [s, c, t] = ["scooter", "sedan", "boxtruck"].map((id) => struck(id, kmh, 0)); assert.ok(s.v < c.v && c.v < t.v && s.hp >= c.hp && c.hp >= t.hp && s.hp > t.hp, `the heavier the harder: ${JSON.stringify([s, c, t])}`);
  }
  assert.equal(struck("scooter", 40, 0.9), null, "a scooter passes beside them"); assert.equal(struck("sedan", 40, 1.4), null, "so does a car");
});
