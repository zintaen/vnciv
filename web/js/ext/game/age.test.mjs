import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGE_CLASS, WARN_EVERY_MS, warnDue } from "./age.js";

const minutes = (n, step = 1000) => { let k = 0; for (let ms = 0; ms < n * 60e3; ms += step) k += warnDue(step); return k; };
assert.equal(WARN_EVERY_MS, 1800e3);
assert.equal(minutes(29), 0, "nothing before 30 minutes");
assert.equal(warnDue(3600e3), false, "an hour on a hidden page is not play");
assert.equal(minutes(1), 1, "at 30 minutes, once");
assert.equal(minutes(90), 3, "then every 30 minutes");
assert.ok(["18+", "16+", "12+", "00+"].includes(AGE_CLASS), "a class of the decree");
const vi = readFileSync(new URL("../../i18n/vi-gameatlas.js", import.meta.url), "utf8");
assert.ok(vi.includes('"Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe"'), "the decree's own words");
console.log("age ok");
