// Out of a struck vehicle: one unbroken movement that ends on both feet clear of it.
import assert from "node:assert/strict";
import test from "node:test";
import { Aisle, Crawl } from "./crawl.js";

const run = (m) => { let far = 0, high = 0, was = m.P, n = 0; const J = ["hips", "fl", "fr", "hl", "hr"]; while (!m.done && n++ < 1200) { const P = m.step(1 / 30); for (const j of J) { assert.ok(P[j].slice(0, 3).every(Number.isFinite), `${j} at ${m.el}`); far = Math.max(far, Math.hypot(...P[j].slice(0, 3).map((v, i) => v - was[j][i]))); } high = Math.max(high, P.hips[1]); was = P; } return { far, high, P: m.P, t: m.el }; };

test("out through a window on the belly, then hands and knees, then up", () => {
  for (const k of [0.92, 1, 1.08]) for (const out of [0.5, 1.2, 3]) {
    const m = new Crawl({ p: { x: 5, y: 3, h: 0.7 }, out, from: null, k }), r = run(m), h = m.at(r.P.hips);
    assert.ok(m.done && r.t < 20 && r.far < 0.13, JSON.stringify([k, out, r.t, r.far])); assert.ok(Math.abs(r.P.hips[1] - 0.8 * k) < 0.02);
    const on = (h.x - 5) * Math.cos(0.7) + (-h.z - 3) * Math.sin(0.7), off = (h.x - 5) * -Math.sin(0.7) + (-h.z - 3) * Math.cos(0.7); assert.ok(on > out + 0.3 * k && Math.abs(off) < 0.05, `${on} ${off}`); // (clear of its edge, straight out)
  }
});
test("out of a bus: over the floor, down the step, clear of its side", () => {
  for (const D of [{ key: "door_f", x: -1.2, z: 4.9, len: 1, slide: [0, -1], way: 0.75 }]) for (const y of [0.83, 1.29]) {
    const m = new Aisle({ p: { x: 0, y: 0, h: 0 }, D, S: [0.65, y, 4.2], from: null, k: 1 }), r = run(m), h = m.at(r.P.hips);
    assert.ok(m.done && r.far < 0.17, JSON.stringify([y, r.t, r.far])); assert.ok(-h.z < -1.2 - 0.6, `${h.x} ${-h.z}`); assert.ok(Math.abs(r.P.hips[1] - 0.785) < 0.03, r.P.hips[1]);
  }
});

test("each model's row through its door has all of the constants", async () => {
  const { WAYS } = await import("./ways.js"), { WAY } = await import("./board.js");
  for (const [k, r] of Object.entries(WAYS)) { const n = r.split(" ").map(Number); assert.equal(n.length, WAY.length, k); assert.ok(n.every(Number.isFinite), k); }
});
test("by a car's own door, the motion named after the door as live.js does: into the seat, and out of it onto both feet beside the car", async () => {
  const { Board } = await import("./board.js"), D = { key: "door_fl", x: 0.8, z: 0.85, len: 0.95, y0: 0.23, y1: 1.22, thick: 0.2, low: 0.14, a: -1.15 }, S = [0.4, 0.5, 0.3];
  for (const out of [false, true]) for (const k of [1, 1.08]) {
    const m = new Board({ D, S, p: { x: 0, y: 0, h: 0 }, k, out, car: "car_toyota_vios" }); m.key = D.key; const r = run(m), [x, y, z] = r.P.hips;
    assert.ok(m.done && r.t < 6 && r.far < 0.3 && m.s < 0.01, JSON.stringify([out, k, r.t, r.far, m.s])); assert.ok(out ? x > D.x + 0.3 && Math.abs(y - 0.8 * k) < 0.05 : Math.hypot(x - S[0], y - S[1], z - S[2]) < 0.05, `${out} ${r.P.hips}`);
  }
});
