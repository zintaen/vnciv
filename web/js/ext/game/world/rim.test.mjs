// node web/js/ext/game/world/rim.test.mjs — round every town square the ground goes on into the country's without a step (logic.js groundWithRim,
// country.js rimHeights; on the locally built archives, else on a made-up hill). It went on level for 580 m and the hills began in a wall, 165 m high at Cao Bang.
import { fitStreets } from "./heights.js";
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as K from "../country.js";
import * as CT from "../cities.js";
import { groundWithRim, heightAt, terrainOf, toMap } from "../logic.js";
const done = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };

{ // pure: inside the square its own height, 100 m out the country's, between them no step; no country height: level
  const hill = (x) => 50 + 0.2 * Math.abs(x), g = groundWithRim(() => 40, 1000, hill, 40);
  assert.equal(g(999, 0), 0); assert.equal(g(1100, 0), hill(1100) - 40); assert.equal(groundWithRim(() => 40, 1000, () => null, 40)(1500, 0), 0);
  for (let x = 990; x < 1600; x++) assert.ok(Math.abs(g(x + 1, 0) - g(x, 0)) < 4.5, `step at ${x}`);
}
const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), cm = JSON.parse(readFileSync(`${WEB}data/game/country.json`)), gm = JSON.parse(readFileSync(`${WEB}data/game/manifest.json`));
if (![cm.archive, cm.fine, gm.archive].every((a) => existsSync(WEB + a.dev_url))) console.log("skipped on real data: the archives are not built here");
else {
  const fetch = async (u, o = {}) => {
    const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || "");
    if (!existsSync(p)) return new Response("no", { status: 404 });
    if (!m) return new Response(readFileSync(p));
    const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
  }, env = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch };
  K.configure(env); CT.configure(env);
  const only = process.argv.slice(2), bad = [], rows = [];
  for (const { id } of gm.cities) {
    if (only.length && !only.includes(id)) continue;
    const C = await CT.loadCity(id, { prefer: "archive" }); if (C.base === "sea") continue; // (islands: open sea round them)
    const T = terrainOf(C, done(fitStreets(await CT.loadRelief(id), C.roads))), H = C.half_m, own = (x, y) => heightAt(T.ter, H, x, y), rim = await K.rimHeights((x, y) => toMap(C, x, y), H);
    if (!T.hasRelief) { let n = 0; for (let s = -1; s <= 1; s += 0.02) for (const [x, y] of [[-1, s], [1, s], [s, -1], [s, 1]]) n = Math.max(n, Math.abs((rim(x * (H + 560), y * (H + 560)) ?? T.base) - T.base)); rows.push([id, "level", +n.toFixed(1)]); continue; } // (drawn level on purpose: the delta towns)
    const now = groundWithRim(own, H, rim), was = groundWithRim(own, H, null), ends = (g) => { let n = 0; for (let s = -1; s <= 1; s += 0.02) for (const [x, y] of [[-1, s], [1, s], [s, -1], [s, 1]]) { const r = rim(x * (H + 560), y * (H + 560)); if (r != null) n = Math.max(n, Math.abs(g(x * (H + 560), y * (H + 560)) - r)); } return n; };
    // ten rays over the edge: a step is what 1 m of the way climbs beyond the metre before and after (of 5 m the corner of one of the drawn ground's flat triangles was one, 2 m in Bắc Kạn: a hill's slope, no step)
    let step = 0; for (let a = 0; a < 10; a++) { const c = Math.cos(a * 0.628), s = Math.sin(a * 0.628), q = Math.max(Math.abs(c), Math.abs(s)), h = []; for (let r = H - 60; r < H + 640; r += 1) h.push(now((c / q) * r, (s / q) * r)); for (let i = 1; i + 2 < h.length; i++) step = Math.max(step, Math.abs(h[i + 1] - h[i]) - Math.max(Math.abs(h[i] - h[i - 1]), Math.abs(h[i + 2] - h[i + 1]))); }
    rows.push([id, +ends(was).toFixed(1), +ends(now).toFixed(1), +step.toFixed(2)]); if (ends(now) >= 1 || step >= 1) bad.push(rows.at(-1));
  }
  rows.sort((a, b) => (b[1] > a[1] ? 1 : -1)); if (only.length || process.env.RIM) for (const r of rows) console.log(r.join(" "));
  assert.deepEqual(bad, [], "a step round these squares: [scene, at the outer end before, now, along ten rays]");
}
{ // the camera's arm behind one who goes down a hill of 1 in 2 stops short of it; on level ground and up the hill it is whole
  const { hillRay } = await import("../logic.js"), hill = (x) => 0.5 * x;
  assert.equal(hillRay(() => 3, 0, 0, 1.6, 6, 0, -1.4), 1); assert.equal(hillRay(hill, 0, 0, 1.6, -6, 0, 1), 1);
  const bank = (h) => (x) => (x > 0.8 ? h : (x / 0.8) * h), lets = (h, m) => hillRay(bank(h), 0, 0, 1.4, 6.4, 0, 1.45, m); assert.equal(lets(0.95, 0.1), 1, "a bank he looks over does not call the camera to his head at once"); let far = 0; for (let h = 1; h < 1.6; h += 0.02) { const soon = lets(h, 0.6), now = lets(h, 0.1); assert(soon > 0.1 && now > 0.1, `${h}: never to the head`); if (soon < 1 && now === 1) far += 0.02; } assert(far > 0.05, `${far} m of its rise in which the arm comes in slowly`);
  const quay = (x) => (x > 0 ? 3.3 : 2.6), off = (x) => hillRay(quay, x, 0, 1.4 + 3.3 - quay(x), 5, 0, -0.6, 0.1); assert.equal(off(0.05), off(-0.05), "a step off the quay, his feet still as high: the arm over it stays as long as it was");
  const wall = (x) => (x > 4.45 ? 2.3 : 0), end = (n) => hillRay(wall, 0, 0, 1.4, 5, 0, 0.8, 0.1, n) * 5; assert.ok(end(20) < 4.5, `${end(20)}: a step in the ground just before the arm's end`); const slab = (x) => (x > 2.6 && x < 3.2 ? 2.3 : 0); assert.equal(hillRay(slab, 0, 0, 1.4, 5, 0, 0.8, 0.1), 1); assert.ok(hillRay(slab, 0, 0, 1.4, 5, 0, 0.8, 0.1, 20) * 5 < 2.7, "a narrow one is seen by the arm as it is taken");
  const t = hillRay(hill, 0, 0, 1.6, 6, 0, 1); assert.ok(t > 0.3 && t < 0.6, `${t}`); assert.ok(1.6 + t - hill(6 * t) > 0.5);
}
console.log("ok rim");
