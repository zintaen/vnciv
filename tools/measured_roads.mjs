// node tools/measured_roads.mjs STREET … < road file > road file: the measured streets (web/data/game/measured/) moved
// into its road graph. pipeline/build/core_roads.py runs it on every scene that has some; the geometry is the client's own.
import { readFileSync } from "node:fs";
import { measureRoads } from "../web/js/ext/game/measured/frame.js";

const D = new URL("../web/data/game/measured/", import.meta.url), json = (n) => JSON.parse(readFileSync(new URL(`${n}.json`, D), "utf8"));
process.stdout.write(JSON.stringify(measureRoads(JSON.parse(readFileSync(0, "utf8")), process.argv.slice(2).map((n) => ({ ...json(n), ...json(`${n}.fronts`) })))));
