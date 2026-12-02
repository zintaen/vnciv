// node web/js/ext/now/place.test.mjs — the quake alert's USGS place in Vietnamese
import assert from "node:assert/strict";
import { quakePlace } from "./place.js";
assert.equal(quakePlace("73 km NNW of Phôngsali, Laos", true), "73 km phía bắc tây bắc Phôngsali, Laos");
assert.equal(quakePlace("12 km E of Kon Tum, Vietnam", true), "12 km phía đông Kon Tum, Vietnam");
assert.equal(quakePlace("5.5 km SW of Mường Tè", true), "5,5 km phía tây nam Mường Tè");
assert.equal(quakePlace("140 km ESE of Hainan", true), "140 km phía đông đông nam Hainan");
assert.equal(quakePlace("73 km NNW of Phôngsali, Laos", false), "73 km NNW of Phôngsali, Laos");
assert.equal(quakePlace("South China Sea", true), "South China Sea");
assert.equal(quakePlace(null, true), "");
console.log("quake place ok");
