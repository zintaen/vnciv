// node web/js/ext/street/fleet.test.mjs: the one list of models the streets are made of (fleet.js), against the vehicle catalogue.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VEH, VI, agentLivery, mixFor } from "./mix.js";
import { FLEET, REACH, SERVICE_FLEET, addsOf, bodyHex, lookOf, modelFor, modelOf, parkedAs, sizeOf } from "./fleet.js";

const cars = JSON.parse(readFileSync(new URL("../../../assets/game/vehicles/manifest.json", import.meta.url))).vehicles;
for (const { id } of VEH) assert.ok(FLEET[id] && Object.keys(FLEET[id]).length, `the street kind ${id} has a model`);
for (const [kind, rows] of Object.entries(FLEET)) for (const [id, [often, L, W]] of Object.entries(rows)) {
  const v = cars[id]; assert.ok(v, `${kind}: ${id} is in the catalogue`);
  assert.ok(often > 0, id);
  assert.deepEqual([L, W], v.category === "trike" ? [L, W] : v.dims_m.slice(0, 2), `${id}: as big as the catalogue says`);
}
// not met on today's roads as the kind they stood for (a Cub 81 as every other step-through, a courier's bike too; the Peugeot of the rationing years; the three-wheeled Lambretta)
for (const id of ["moto_cub_81", "bike_peugeot_ca_vang", "trike_xe_lam_lambretta"]) assert.ok(!Object.values(FLEET).some((r) => id in r), id);
for (const id of Object.keys(FLEET.escooter)) assert.match(id, /vinfast/, "an electric scooter is one");
for (const [kind, rows] of Object.entries(FLEET)) if (!kind.startsWith("taxi")) {
  const n = 40000, seen = {}, sum = Object.values(rows).reduce((s, r) => s + r[0], 0);
  for (let i = 1; i <= n; i++) { const [id] = modelOf(kind, i); seen[id] = (seen[id] || 0) + 1; }
  for (const id in rows) assert.ok(Math.abs((seen[id] || 0) / n - rows[id][0] / sum) < 0.01, `${kind} ${id}: as often as the list says`);
}
for (let i = 1; i < 60; i++) {
  assert.equal(modelOf("scooter", i)[0], modelOf("scooter", i)[0]);
  assert.equal(modelOf("taxi", i)[0] in FLEET.taxi_ev, agentLivery(VI.taxi, i).key === "ev_cyan", "the electric fleets' colours only on their cars");
  assert.deepEqual(sizeOf("cargo", i), [cars[modelFor("cargo", i)].dims_m[0], VEH[VI.cargo].wM], "with a load on, as wide as the load");
}
// every one of them has its far copy in the kit (tools/compose/street.mjs, fleet.py), of its own size; a two-wheeler also on its stand; the services' too
const kit = JSON.parse(readFileSync(new URL("../../../assets/game/kit.json", import.meta.url))).assets, svc = Object.entries(SERVICE_FLEET).flatMap(([s, r]) => (Array.isArray(r) ? r : Object.values(r).flat()).map((id) => [s, id]));
for (const id of new Set([...Object.values(FLEET).flatMap((r) => Object.keys(r)), ...svc.map((x) => x[1])])) {
  const r = kit[`st_${id}`], v = cars[id], two = v.category === "moto" || v.category === "bicycle"; assert.ok(r, `st_${id}: a far copy`);
  assert.ok(Math.abs(r.size[2] - v.dims_m[0]) < (v.category === "trike" ? 0.4 : Math.max(0.12, 0.03 * v.dims_m[0])), `${id}: its far copy ${r.size[2]} m long, itself ${v.dims_m[0]}`);
  if (two) assert.ok(kit[`pk_${id}`], `${id}: on its stand`);
  if (id in FLEET.delivery) assert.ok(r.seat2, `${id}: where a load goes`);
  assert.ok(REACH >= (v.dims_m[0] + v.dims_m[1]) / 2 - 0.01, id);
}
const lod = JSON.parse(readFileSync(new URL("../../../assets/game/lod.json", import.meta.url))).assets;
for (const n in lod) if (/^(st|pk)_/.test(n)) { const t = lod[n].lods.at(-1).tris; assert.ok(t > 150 && t < 450, `${n}: ${t} triangles on the maps (of 63 only the wheels were left once)`); }
for (const [s, id] of svc) { const k = VEH.find((k) => k.id === (s === "police_moto" ? "underbone" : "suv")).id, [L, W] = sizeOf(k, 0, s), v = cars[modelFor(k, 0, s)]; assert.ok(Math.abs(L - v.dims_m[0]) < 0.011 && Math.abs(W - v.dims_m[1]) < 0.011, `${s}: ${id} as big as the catalogue says`); }
// its colours: one of those it comes in; a taxi, a bus and what drives for a service keep their own; no mask: as it was photographed
const C = ["#ffffff", "#1d2026", "#8e1f24"], info = (n) => kit[n];
assert.equal(bodyHex(C, { variant: "sedan", paint: "#9a2e22" }), C[2]); assert.equal(bodyHex(C, { variant: "taxi", paint: "#9a2e22" }), C[0]); assert.equal(bodyHex(C, { variant: "taxi", livery: "ev_cyan", paint: agentLivery(VI.taxi, 0).paint }), agentLivery(VI.taxi, 0).paint); assert.equal(bodyHex(null, { paint: C[1] }), null);
for (const { id } of VEH) for (let i = 0; i < 40; i++) {
  const l = lookOf(id, i, info), r = kit[`st_${l.model}`]; assert.equal(l.model, modelFor(id, i)); assert.ok(l.hex === null ? !r.colours : r.colours.includes(l.hex) || (id === "taxi" && l.hex === l.paints[0]), `${id} ${i}: ${l.hex}`);
  assert.equal(l.adds.length, id === "taxi" || id === "delivery" || id === "cargo" ? 1 : 0, id); for (const a of l.adds) assert.ok(kit[a[0]] && a.length === 8, a[0]);
}
assert.equal(addsOf("police", 1, kit.st_car_toyota_fortuner).length, 2, "a police car's two lamps");
const cum = mixFor(2026), p = {}; for (let i = 0; i < 9000; i++) { const k = parkedAs("suv", i, cum); p[k] = (p[k] || 0) + 1; }
assert.deepEqual(Object.keys(p).sort(), ["mpv", "pickup", "suv"]); assert.equal(parkedAs("bicycle", 3, cum), "bicycle");
console.log("fleet ok");
