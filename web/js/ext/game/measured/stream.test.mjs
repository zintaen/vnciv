// Which tiles hold a measured street: a tile gone while its answer was on the way does not take the street from the tile laid anew in its place.
import assert from "node:assert"; import fs from "node:fs";
import { lonLatToMap } from "../../../core/util.js";
const web = new URL("../../../../", import.meta.url); globalThis.document = { baseURI: web.href }; globalThis.fetch = async (u) => { const b = fs.readFileSync(new URL(u)); return { ok: true, json: async () => JSON.parse(b), text: async () => String(b) }; };
const { createStreets } = await import("./stream.js"), M = 9.26, [name, [lon, lat]] = Object.entries(JSON.parse(fs.readFileSync(new URL("data/game/measured/index.json", web))).streets)[0], [x, y] = lonLatToMap(lon, lat);
let gone = 0; const S = createStreets({ W: () => ({ dropStreet: () => gone++ }), M, frame: () => ({ x, y }), F: () => ({ toL: (X, Y) => [X, Y + 5000] }), half: () => 100, lift: 0 }); class G {}
const a = { key: "1/2" }, b = { key: "1/2" }, L = await S.near(0, 0, 128, a, G), st = L.find((s) => s.doc.file === name); assert.ok(st, "the street by the tile"); st.done = true;
const K = await S.near(0, 0, 128, b, G); assert.equal(K.find((s) => s.doc.file === name), st, "one street for both"); S.left(L, a); assert.equal(gone, 0, "the new tile keeps it"); S.left(K, b); assert.equal(gone, 1, "gone with its last tile");
{ let last = false; const T = createStreets({ W: () => ({ *addStreet(q) { q.done = true; yield; last = true; } }), M, frame: () => ({ x, y }), F: () => ({}), half: () => 0, lift: 0 }), q = { level: 0, deep: 0, doc: { fronts: [] } };
  while (!T.step(q)); assert.ok(last, "a street is built to its last step, also once it is seen (its night and its parked cars come with that one)"); }
console.log("measured streets by tile: ok");
