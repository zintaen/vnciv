// node web/js/ext/game/world/carved.test.mjs: an island in a scene's river goes on past the square's edge as land (Tuyên Quang's ended there in a quay wall 4 m high), the river beside it as river.
import assert from "node:assert/strict";
import { carvedOf } from "./carved.js";
import { all } from "./terrain_mesh.js";
const half = 300, box = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1], sp = { road: { clear: () => 99 }, walkway: { clear: () => 99 }, rail: () => 99, buildings: { touch: () => null } };
const C = { water: [box(-150, -300, 150, 300)], water_out: [box(-150, -900, 150, -300)], isles: [box(-60, -300, 60, -100)], isles_out: [box(-60, -800, 60, -300)], land: [box(-60, -300, 60, -100)], holes: true };
const g = all(carvedOf({ C, half, relief: null, ground0: () => 6, lakes: { at: () => 4 }, sp }));
const low = [], dry = []; for (let y = -500; y <= -150; y += 0.7) { if (g.heightAt(0, y) < 5.5) low.push(y); if (g.heightAt(110, y) > 4) dry.push(y); }
for (let x = 70; x < 140; x += 0.7) if (g.heightAt(x, -300) > 4) dry.push(x);
assert.deepEqual([low.slice(0, 3), dry.slice(0, 3)], [[], []]);
console.log("an island goes on past the square's edge");
