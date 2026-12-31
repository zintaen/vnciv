// node web/js/core/law.test.mjs — core/law.js: what the standing signs allow, bound to a small graph.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildGraph, limitOf, LIMITS } from "./graph.js";
import { bindLaw, easyGap, endLaw, hoursOf, lawRows, mayEnter, mayStand, mayTurn, safeGap, soundRows, vnHour } from "./law.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../../data/${p}`, import.meta.url), "utf8")), table = read("signs/qcvn41.json"), law = read("law/traffic.json");
// a street going east with a side street at x = 0; the driver going east sees a plate that looks west: yaw −90°
const g = () => buildGraph([[2, -400, 0, 0, 0, 400, 0], [3, 0, 0, 0, 200]]), W = -Math.PI / 2, KMH = 3.6;
const sign = (x, codes, yaw = W, y = -5) => ({ x, y, yaw, codes });
const at = (G, x, y = 0) => { const n = G.near(x, y, 20); return { e: n.e, east: n.e.pts[n.e.pts.length - 2] > n.e.pts[0] ? 1 : -1, s: (d) => (d > 0 ? n.s : n.e.len - n.s) }; };
const bind = (...signs) => { const G = g(), r = bindLaw(G, lawRows(signs, table)); assert.equal(r.off.length, 0, "every sign stands by its road"); return G; };

{ // P.127: from the sign to the next junction, in its direction only
  const G = bind(sign(-200, [["P.127", "30"]])), a = at(G, -300), b = at(G, -100), d = b.east;
  assert.equal(Math.round(limitOf(b.e, "car", d, b.s(d), "sedan", 9) * KMH), 30, "behind the sign");
  assert.equal(Math.round(limitOf(a.e, "car", d, a.s(d), "sedan", 9) * KMH), 50, "before the sign");
  assert.equal(Math.round(limitOf(b.e, "car", -d, b.s(-d), "sedan", 9) * KMH), 50, "the other way");
  { const Z = bind(sign(-200, [["R.E,9d", null]])), z = at(Z, -100); assert.equal(Math.round(limitOf(z.e, "car", z.east, z.s(z.east), "sedan", 9) * KMH), 50, "a number the photo did not give: the one drawn"); assert.equal(lawRows([sign(-200, [["R.E,9d", null]])], table)[0].rules[0].val, 50); }
  const c = at(G, 200); assert.equal(Math.round(limitOf(c.e, "car", c.east, c.s(c.east), "sedan", 9) * KMH), 50, "past the junction");
}
{ // a later speed sign takes the place of the one before; of two at one place the lower holds
  const v = (G, x) => { const a = at(G, x); return Math.round(limitOf(a.e, "car", a.east, a.s(a.east), "sedan", 9) * KMH); };
  const G = bind(sign(-300, [["P.127", "40"]]), sign(-200, [["P.127", "60"]])); assert.deepEqual([v(G, -250), v(G, -100)], [40, 60]);
  assert.equal(v(bind(sign(-205, [["P.127", "40"]]), sign(-200, [["P.127", "60"]])), -100), 40);
}
{ // a no-entry that would leave the street with no way out: misread where only a photo shows it, kept where it is mapped
  const shut = (photo) => { const G = g(); return soundRows(G, lawRows([sign(5, [["P.102", null]]), sign(-15, [["R.301a", null]])].map((s) => ({ ...s, mapillary: photo })), table)); };
  assert.equal(shut(true).doubt.length > 0, true); assert.equal(shut(false).doubt.length, 0); assert.equal(shut(false).rows.length, 2);
}
{ // P.104 at the mouth: motorbikes stay out, cars go in
  const G = bind(sign(-390, [["P.104", null]])), a = at(G, -200), d = a.east;
  assert.equal(mayEnter(a.e, d, "scooter", 9), false); assert.equal(mayEnter(a.e, d, "sedan", 9), true); assert.equal(mayEnter(a.e, -d, "scooter", 9), true);
}
{ // a low bridge ahead, P.117 with its height as the road heights give it: what is taller stays out both ways it is signed, a car and a motorbike go on
  const G = bind(sign(-390, [["P.117", "2,9"]])), a = at(G, -200), d = a.east; for (const [k, ok] of [["sedan", true], ["scooter", true], ["boxtruck", false], ["container", false], ["bus", false], ["coach", false]]) assert.equal(mayEnter(a.e, d, k, 9), ok, k);
}
{ // the hours on the plate below
  const G = bind(sign(-390, [["P.103a", null], ["S.508a", "6:00-9:00"]])), a = at(G, -200), d = a.east;
  assert.equal(mayEnter(a.e, d, "sedan", 8), false); assert.equal(mayEnter(a.e, d, "sedan", 12), true);
}
{ // P.123a before the junction: no left (north); right and on are free
  const G = bind(sign(-20, [["P.123a", null]])), a = at(G, -20), d = a.east;
  assert.equal(mayTurn(a.e, d, Math.PI / 2, "sedan", 9), false); assert.equal(mayTurn(a.e, d, 0, "sedan", 9), true); assert.equal(mayTurn(a.e, d, -Math.PI / 2, "sedan", 9), true);
}
{ // P.131a: standing from the sign on, stopping stays allowed; P.130: neither
  const G = bind(sign(-300, [["P.131a", null]]), sign(100, [["P.130", null]])), a = at(G, -100), b = at(G, 200), z = at(G, -350);
  assert.equal(mayStand(a.e, a.east, a.s(a.east), "park", "sedan", 9), false); assert.equal(mayStand(a.e, a.east, a.s(a.east), "stop", "sedan", 9), true);
  assert.equal(mayStand(b.e, b.east, b.s(b.east), "stop", "sedan", 9), false); assert.equal(mayStand(z.e, z.east, z.s(z.east), "park", "sedan", 9), true);
}
{ // R.122: a full stop, and the way is given
  const G = bind(sign(-15, [["R.122", null]])), a = at(G, -20);
  assert.deepEqual([endLaw(a.e, a.east).stop, endLaw(a.e, a.east).yield, endLaw(a.e, -a.east).stop], [true, true, false]);
}
assert.deepEqual(hoursOf("6h - 9h và 16h - 20h"), [[6, 9], [16, 20]]); assert.equal(hoursOf("cấm"), null);
assert.equal(vnHour(1798160400), 8);
// the table's numbers and the code's are the same
const N = law.numbers;
assert.deepEqual([LIMITS.urban, LIMITS.expressway], [N.speed.urban, N.speed.expressway.max]);
for (const k of ["car", "bus", "bike"]) assert.deepEqual([LIMITS.rural[k].dual, LIMITS.rural[k].single], N.speed.rural[k]);
for (const [k, m] of [[60, 35], [80, 55], [100, 70], [120, 100]]) assert.equal(safeGap(k / KMH), m);
for (let k = 65; k <= 120; k += 5) for (let ahead = 30; ahead < k; ahead += 10) for (const c of [100, 80, 60]) if (c < k && c > ahead) { // from the gap it asks for, a driver who eases off at 1.2 m/s² is down at each lesser speed before that one's distance
  let v = k / KMH, gap = easyGap(v, ahead / KMH) + 0.5; while (v > c / KMH) { gap -= (v - ahead / KMH) * 0.1; v -= 0.12; } assert.ok(gap >= safeGap(v) - 1, `${k} behind ${ahead}: ${gap.toFixed(1)} m at ${(v * KMH).toFixed(0)}`);
}
const ids = new Set(law.sources.map((s) => s.id)); for (const r of law.rules) for (const s of r.src || []) assert.ok(ids.has(s.split(":")[0]), `${r.id}: ${JSON.stringify(s)}`);
{ // the limits out of town are those of the law table, kind by kind
  const { LIMITS } = await import("./graph.js"), { readFileSync } = await import("node:fs"), T = JSON.parse(readFileSync(new URL("../../data/law/traffic.json", import.meta.url), "utf8")).numbers.speed.rural;
  for (const k of ["car", "heavy", "bus", "bike"]) assert.deepEqual([LIMITS.rural[k].dual, LIMITS.rural[k].single], T[k], k);
}
console.log("core/law ok");
