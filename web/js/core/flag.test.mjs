// Every national flag is 3 : 2 in the common red and yellow, its star of the right size and upright: node web/js/core/flag.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { RATIO, RED, YELLOW, star } from "./flag.js";
import { limp } from "../ext/game/measured/parts.js";
import { flagCloth } from "../ext/game/systems/vfx.js";
import { WIDE, LONG } from "../ext/game/hero/cape.js";

const web = new URL("../../", import.meta.url), read = (f) => readFileSync(new URL(f, web), "utf8"), near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m}: ${a}, not ${b}`);
assert.deepEqual([RATIO, RED, YELLOW], [1.5, "#DA251D", "#FFFF00"]);
near(WIDE / LONG, 1.5, 1e-9, "the hero's cape");
{ const { width, height } = flagCloth([{ x: 0, y: 0, kind: 0, h: 6, yaw: 0 }], () => 0).im.geometry.parameters; near(width / height, 1.5, 1e-9, "flags on poles"); assert.ok(width <= 1.05 && height <= 0.66, "it reaches no further than before 2026-12-29"); }
for (const [w, h] of [[0.15, 0.8], [0.33, 1.39]]) { // (the measured ones hang in folds: measured along the cloth)
  const f = limp(w, h); let L = 0; for (let i = 1; i <= 500; i++) { const a = f.at((i - 1) / 500, 0.5), b = f.at(i / 500, 0.5); L += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  near(L / f.H, 1.5, 0.01, "a limp flag"); assert.ok(f.at(1, 1)[1] <= h && f.at(1, 1)[0] <= Math.max(w, h * 0.5), "it stays where the photo shows it");
}
// the marks written out in the pages
const want = star(30).map(([x, y]) => [15 + x, 10 + y]);
for (const f of ["index.html", "travel.html", "js/app/welcome.js"]) {
  const s = decodeURIComponent(read(f).replace(/%(?![0-9a-f]{2})/gi, "%25")), all = [...s.matchAll(/<rect width=["']30["'] height=["']20["'] fill=["'](#\w+)["']\/>\s*<polygon ([^>]*)/g)]; assert.ok(all.length, f);
  for (const [, red, poly] of all) { assert.equal(red, RED, f); assert.ok(poly.includes(YELLOW), f); const n = poly.match(/points=["']([^"']+)/)[1].split(/[ ,]+/).map(Number); want.forEach(([x, y], i) => { near(n[2 * i], x, 0.03, `${f} corner ${i}`); near(n[2 * i + 1], y, 0.03, `${f} corner ${i}`); }); }
}
// nobody else writes a flag's colours: they come from flag.js
const bad = readdirSync(new URL("js/", web), { recursive: true }).filter((f) => /\.js$/.test(f) && !/^(vendor|core\/flag\.js|app\/welcome\.js)/.test(f) && /#(da251d|ffcd00|ffff00)["']/i.test(read(`js/${f}`)));
assert.deepEqual(bad, [], "a flag's colours written outside core/flag.js");
console.log("flag: every definition 3 : 2, the common colours, the star upright");
