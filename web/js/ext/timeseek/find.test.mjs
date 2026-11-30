import assert from "node:assert/strict";
import { parseIntent, provinceFinder, festivalsIn, monthOf, norm } from "./find.js";
assert.equal(norm("Ăn gì ở Huế"), "an gi o hue");
assert.deepEqual(parseIntent("Ăn gì ở Huế"), { kind: "food", where: "hue" });
assert.deepEqual(parseIntent("an gi o hue"), { kind: "food", where: "hue" });
assert.deepEqual(parseIntent("đặc sản Đà Nẵng"), { kind: "food", where: "da nang" });
assert.deepEqual(parseIntent("what to eat in Hue"), { kind: "food", where: "hue" });
assert.deepEqual(parseIntent("Lễ hội tháng này"), { kind: "festival", month: "this" });
assert.deepEqual(parseIntent("le hoi thang 3"), { kind: "festival", month: 3 });
assert.deepEqual(parseIntent("festivals this month"), { kind: "festival", month: "this" });
assert.deepEqual(parseIntent("lễ hội ở Hà Nội"), { kind: "festival", where: "ha noi" });
assert.deepEqual(parseIntent("làng nghề Bắc Ninh"), { kind: "craft", where: "bac ninh" });
assert.equal(parseIntent("hội an"), null); // a place, not an intent
assert.equal(parseIntent("Huế"), null);
assert.equal(parseIntent("le hoi thang 13")?.month, undefined);
const find = provinceFinder([{ abbr: "HUE", name: "Huế", former: ["Thừa Thiên Huế"] }, { abbr: "HCM", name: "TP. Hồ Chí Minh", former: ["Bình Dương"] }, { abbr: "HN", name: "Hà Nội" }]);
assert.equal(find("hue")?.abbr, "HUE"); assert.equal(find("Thừa Thiên Huế")?.abbr, "HUE");
assert.equal(find("ho chi minh")?.abbr, "HCM"); assert.equal(find("binh duong")?.abbr, "HCM"); assert.equal(find("tp hcm"), null);
assert.equal(find("xyz"), null);
// a lunar festival: Lễ hội Đống Đa (5 tháng Giêng) fell on 2026-02-21; computed for a year past the table too
const F = [{ vi: "Đống Đa", cal: "lunar", month: 1, day: 5, solar: { 2026: "2026-02-21" } }, { vi: "Late", cal: "lunar", month: 12, day: 23 }, { vi: "Cham", cal: "cham", solar: { 2026: "2026-10-10" } }];
assert.deepEqual(festivalsIn(F, 2026, 2).map((x) => x.date), ["2026-02-10", "2026-02-21"]); // (23 tháng Chạp of lunar 2025 too)
assert.equal(festivalsIn(F, 2030, 2).length, 1); // computed (no table)
assert.equal(festivalsIn(F, 2026, 10).length, 1); // the published table of a non-lunar calendar
assert.ok(festivalsIn(F, 2027, 1).some((x) => x.f.vi === "Late")); // lunar 12/23 of lunar year 2026 = Jan 2027
import { nextDate } from "./find.js";
assert.equal(nextDate(F[0], Date.parse("2026-03-01T00:00:00Z")), "2027-02-10");
assert.deepEqual(monthOf({ month: "this" }, Date.parse("2026-03-31T20:00:00Z")), { y: 2026, m: 4 }); // (VN time)
assert.deepEqual(parseIntent("ăn gì ngon ở Huế"), { kind: "food", where: "hue" });
assert.deepEqual(parseIntent("lễ hội"), { kind: "festival", month: "this" });
console.log("timeseek/find ok");
