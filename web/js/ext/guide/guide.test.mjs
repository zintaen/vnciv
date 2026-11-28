// node web/js/ext/guide/guide.test.mjs — the palette's matching (tone-insensitive, word prefixes) and its ranking rule.
import assert from "node:assert/strict";
import { score } from "./palette.js";
import { norm } from "../../app/search.js";

const it = (label, kw = "", cat = "Theme") => ({ label, kw, cat });
// diacritics, đ and case do not matter
assert.equal(score(it("Dân số"), norm("dan so")), 0);
assert.equal(score(it("Đường sắt"), norm("DUONG")), 0);
assert.equal(score(it("Bão Yagi 2024"), norm("yagi")), 1); // a later word's prefix
assert.equal(score(it("Toàn cảnh", "preset bo lop"), norm("bo lop")), 2); // every word found in the keywords
assert.equal(score(it("Ranh giới 1991-08"), norm("991")), 3); // a plain substring last
assert.equal(score(it("Dân số"), norm("xyz")), -1);
assert.equal(score(it("Dân số"), ""), 0); // empty query: everything
// a label prefix beats a keyword hit
assert.ok(score(it("Measure a distance"), norm("meas")) < score(it("Radius", "measure circle"), norm("meas")));
console.log("guide palette ok");
