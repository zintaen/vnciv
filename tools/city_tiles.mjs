// node tools/city_tiles.mjs SIDE: the z12 street tiles (side SIDE map units) under the 2D map's built city hexes at
// street zoom (render/art/city.js cityHexes: every city's hex and the metro spills), as JSON [[x, y], …].
// pipeline/build/game_streets.py tileset() reads it, so the C14 archive covers every city tile the map draws.
import { readFileSync } from "node:fs";
import { prepareWorld } from "../web/js/world.js";

globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} rect() {} ellipse() {} arc() {} };
const { cityHexes } = await import("../web/js/render/art/city.js");
const read = (f) => JSON.parse(readFileSync(new URL(`../web/data/${f}`, import.meta.url)));
const w = prepareWorld(read("world.json"), read("cities.json")), g = w.grid, S = +process.argv[2], out = new Map();
for (const cell of cityHexes(w, 1000).built) {
  const cx = g.cx(cell), cy = g.cy(cell), R = g.R; // (the hex's bounding box: a point-top hex fits in it)
  for (let x = Math.floor((cx - R) / S); x <= Math.floor((cx + R) / S); x++)
    for (let y = Math.floor((cy - R) / S); y <= Math.floor((cy + R) / S); y++) out.set(`${x},${y}`, [x, y]);
}
process.stdout.write(JSON.stringify([...out.values()]));
