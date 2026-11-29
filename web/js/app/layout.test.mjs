// node web/js/app/layout.test.mjs: the layout manager's placement (app/layout.js solve). Run by tests/test_layout.py.
import assert from "node:assert/strict";
import { solve } from "./layout.js";

const A = { x0: 0, y0: 40, x1: 1000, y1: 800 };
const pin = (id, kind, x, y, r, b, extra = {}) => ({ id, kind, slot: null, rect: { x, y, r, b }, ...extra });
const card = (id, slot, w0, h0, extra = {}) => ({ id, slot, order: 0, kind: "user", at: 1, w0, h0, ...extra });
const ov = (a, b) => Math.min(a.r, b.r) - Math.max(a.x, b.x) > 2 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 2;
const none = (rects) => rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => assert.ok(!ov(a, b), `${a.e.id} x ${b.e.id}`)));

// a slot stacks from its corner: the chips, then the card under them, shortened above the minimap
const bottom = [pin("turn", "fixed", 400, 750, 700, 798), pin("minimap", "fixed", 12, 600, 254, 798)];
let r = solve([...bottom, card("chips", "tl", 350, 32, { kind: "ambient" }), card("hist", "tl", 300, 900, { order: 1, minH: 120 })], A);
const at = (id) => r.rects.find((q) => q.e.id === id);
assert.equal(at("chips").y, 50);
assert.equal(at("hist").y, 90);
assert.ok(at("hist").b <= 592 && at("hist").short, "the card ends above the minimap");
none(r.rects);

// the bottom centre stacks above the bottom row, between the corners' overlays
r = solve([...bottom, pin("legend", "ambient", 700, 500, 990, 742), card("bar", "bc", 540, 90, { minW: 240 })], A);
const bar = r.rects.find((q) => q.e.id === "bar");
assert.ok(bar.b <= 742 && bar.x >= 262 && bar.r <= 692, JSON.stringify(bar));
none(r.rects);

// the rule: a user card beats an ambient overlay; of two user cards the one opened last stays
r = solve([pin("legend", "ambient", 700, 60, 990, 700, { priority: 5 }), card("cal", "tr", 340, 400, { minW: 240, minH: 160 })], A);
assert.equal(r.loser.id, "legend");
const narrow = { x0: 0, y0: 40, x1: 560, y1: 800 };
r = solve([card("hist", "tl", 300, 400, { minW: 240, at: 2 }), card("cal", "tr", 340, 400, { minW: 240, at: 1 })], narrow);
assert.equal(r.loser.id, "cal");
r = solve([card("hist", "tl", 300, 400, { minW: 240, at: 1 }), card("cal", "tr", 340, 400, { minW: 240, at: 3 })], narrow);
assert.equal(r.loser.id, "hist");
// fixed never gives way; a lone reader's card on a narrow map opens anyway, narrower
r = solve([pin("turn", "fixed", 0, 40, 1000, 800), card("x", "tl", 300, 100, { kind: "ambient" })], A);
assert.equal(r.loser.id, "x");
r = solve([card("hist", "tl", 300, 400, { minW: 240 })], { x0: 0, y0: 40, x1: 200, y1: 800 });
assert.equal(r.rects[0].w, 180);
// overlays outside the map area (behind a sheet) are no obstacles; an ambient one steps out of sight
const sheet = { x0: 0, y0: 40, x1: 1000, y1: 500 };
r = solve([pin("turn", "fixed", 0, 600, 1000, 790), card("hist", "tl", 300, 400)], sheet);
assert.ok(!r.loser && r.rects.length === 1);
assert.equal(solve([pin("legend", "ambient", 0, 600, 1000, 790)], sheet).loser.id, "legend");
console.log("layout ok");
