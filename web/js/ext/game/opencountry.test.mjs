// The empty scene of a landing far from every town (cities.js openRow, openId): run with node.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as K from "./cities.js";
import { startCity, toMap } from "./logic.js";
import { cityId } from "../../core/gamestate.js";

const R = new URL("../../../", import.meta.url);
K.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u) => new Response(readFileSync(new URL(`.${new URL(u).pathname}`, R))) });
const m = await K.listCities(), id = K.openId(5406, 5934, (x) => x < 5400);
assert.equal(cityId(id), id); // a save keeps it
const at = K.openRow(m, id), C = await K.loadCity(id);
assert.ok(Math.abs(Math.hypot(at.map.x - 5406, at.map.y - 5934) - 100) < 1 && at.map.x < 5400); // 20 km off, where nobody lives
assert.equal(C.state_abbr, "DLA"); assert.equal(startCity({ save: { char: {}, city: id }, cities: m.cities }), id);
const p = toMap(C, 0, 0); assert.ok(Math.hypot(p[0] - at.map.x, p[1] - at.map.y) < 0.01);
assert.equal(K.openRow(m, "da-lat"), null); await assert.rejects(K.loadCity("open-x"));
console.log("ok open country", id);
