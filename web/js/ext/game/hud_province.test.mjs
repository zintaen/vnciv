// The name plate's province is the 2D map's: Côn Đảo is TP. Hồ Chí Minh, whichever scene lends the world; Hoàng Sa is Đà Nẵng and Trường Sa Khánh Hòa from everywhere. Run: node web/js/ext/game/hud_province.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { landsOf, placeOf, provinceIn } from "./hud.js";
const J = (f) => JSON.parse(readFileSync(new URL(`../../../data/${f}.json`, import.meta.url))), w = landsOf(J("admin_geo"), J("states").states || J("states")), at = (x, y) => provinceIn(w, x, y);
assert.equal(at(4543.3, 8376.6), "HCM"); // Côn Đảo
assert.equal(at(2822.6, 8032.7), "AGI"); // Thổ Chu
assert.equal(at(4771.7, 1653.7), "HPH"); // an islet 20 m off the outline (Cát Bà)
assert.equal(at(10406, 8439), ""); // Trường Sa: no outline there
assert.equal(provinceIn(null, 1, 1), ""); // the outlines are not in yet
// from each of these scenes, with the map's outlines in or not yet: five islands of each archipelago, then every mapped island there is
const hud = (id) => J(`game/hud/${id}`), from = ["hn", "hcm", "da-lat", "can-tho", "hoang-sa", "truong-sa"].map(hud), P = J("places").islands.filter((i) => /_sa$/.test(i.group));
const say = { hoang_sa: ["Đặc khu Hoàng Sa", "DNA"], truong_sa: ["Đặc khu Trường Sa", "KHO"] };
for (const g in say) assert.ok(P.filter((i) => i.group === g).length >= 5);
for (const h of from) for (const world of [w, null]) for (const i of P) assert.deepEqual(placeOf(world, h, i.x, i.y), say[i.group], i.name);
const I = J("islands2d"), n = { "": 0 }; // (every one is named: by an outline, or by its archipelago)
for (const { p } of I.islands) { const [z, a] = placeOf(w, null, p[0] / I.q, p[1] / I.q); assert.ok(a, `${p[0] / I.q} ${p[1] / I.q}`); n[z] = (n[z] || 0) + 1; }
assert.ok(n["Đặc khu Hoàng Sa"] > 20 && n["Đặc khu Trường Sa"] > 100, JSON.stringify(n));
assert.deepEqual(placeOf(w, hud("truong-sa"), 4543.3, 8376.6), ["", "HCM"]); // Côn Đảo, come to from Trường Sa
assert.deepEqual(placeOf(null, hud("hn"), 4543.3, 8376.6), ["", ""]); // the outlines not in yet: nothing, not Hà Nội
console.log("hud_province ok", JSON.stringify(n));
