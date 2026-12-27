// Does a scene square hold a measured street (web/data/game/measured/index.json)? Then the role-play keeps its side streets' widths (world/streets.js fitSlices).
// → what the tools give fitScene as `measured` in place of the measured plan itself, or null. (tools/lane_room.mjs, tools/validate_world.mjs)
import { readFileSync } from "node:fs";
import { mPerDeg } from "../web/js/core/util.js";
const AT = Object.values(JSON.parse(readFileSync(new URL("../web/data/game/measured/index.json", import.meta.url))).streets);
export function measuredIn(c) {
  const [kx, ky] = mPerDeg(c);
  return AT.some(([lon, lat]) => Math.max(Math.abs(lon - c.lon) * kx, Math.abs(lat - c.lat) * ky) < c.half_m) ? { inside: () => false } : null;
}
