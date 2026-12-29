// node riders.test.mjs — no two riders alike among the nearest, helmets' colours not the shirts', every figure and prop there is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentPaint, SHIRTS, VI } from "../../street/mix.js";
import { STREET } from "../people/faces.js";
import { boardAt, RIDERS, riderFor, twoUp, wearFor } from "./riders.js";

const m = JSON.parse(readFileSync(new URL("../../../../assets/game/chars/chars.json", import.meta.url))), who = (c) => STREET.find((s) => s.as.includes(c))?.id;
assert.equal(new Set(RIDERS.map(([c]) => who(c))).size, RIDERS.length, "each another person"); assert(RIDERS.every(([c]) => m.characters[c] && who(c))); assert(SHIRTS.length % 3);
let same = 0; const n = {};
for (let s = 0; s < 300; s++) { // fourteen near at a time, as live.js draws them
  const near = []; for (let i = 0; i < 14; i++) near.push(riderFor(s * 41 + i * 7, i % 5 === 0, new Set(near))); assert.equal(new Set(near).size, 14, near.join());
  const id = s * 13, w = wearFor(id); assert(m.props[w.hat]); if (w.hatCol === agentPaint(VI.scooter, id)[1]) same++; const c = riderFor(id); n[c] = (n[c] || 0) + 1; assert.equal(riderFor(id), c);
}
{ const to = { x: 0, y: 0.75, h: 0, on: { x: 0.1, y: 0, z: 0.78, clip: "ride" } }, from = { x: -0.5, y: 1.2 }; let was = { ...from, z: 0 }; // getting on: no jump from one frame to the next, and they end on the seat
  for (let t = 0; t < 3; t += 1 / 60) { const b = boardAt(from, to, t); assert(Math.hypot(b.x - was.x, b.y - was.y) < 0.05 && Math.abs(b.z - was.z) < 0.06, `${t}`); was = b; } assert(was.done && was.clip === "ride" && was.x === 0.1 && was.y === 0 && was.z === 0.78); }
let pairs = 0; for (let i = 0; i < 3000; i++) pairs += twoUp(i); assert(Math.abs(pairs / 3000 - 1 / 3) < 0.04);
assert(same < 30 && Object.keys(n).length > 14, `${same} helmets as the shirt, ${Object.keys(n).length} kinds of rider`); console.log("riders ok", n);
