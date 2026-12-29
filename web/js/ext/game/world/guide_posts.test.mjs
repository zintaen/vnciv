import assert from "node:assert/strict";
import { guidePosts } from "./guide_posts.js";
const flat = { top: () => 0, wet: () => false, free: () => true }, row = (pts, more) => Object.assign([2, ...pts.flat()], { w: 8, soft: true }, more), line = row([[0, 0], [400, 0]]);
const bend = (R, a = Math.PI / 2) => [[-100, 0], ...Array.from({ length: 31 }, (_, i) => [R * Math.sin((a * i) / 30), R - R * Math.cos((a * i) / 30)]), [R * Math.sin(a) + 100 * Math.cos(a), R - R * Math.cos(a) + 100 * Math.sin(a)]]; // (it turns left round (0, R))
const gaps = (L) => L.slice(1).map((q, i) => Math.hypot(q.x - L[i].x, q.y - L[i].y));
assert.equal(guidePosts([line], flat).length, 0, "none on a straight road on level ground");
for (const [R, S] of [[25, 3], [60, 5], [180, 10]]) { const L = guidePosts([row(bend(R))], flat); assert.ok(L.length >= 6, `${R}: ${L.length}`); const out = L.filter((q) => q.x > 0 && q.y < R); assert.ok(out.length > 3 && out.every((q) => Math.abs(Math.hypot(q.x, q.y - R) - R - 4.5) < 0.3), "on the outer side, half a metre off the asphalt"); const g = gaps(out).slice(1, -1); assert.ok(Math.max(...g) < (S * (R + 4.5)) / R + 0.4, `${R}: ${g}`); }
assert.equal(guidePosts([row(bend(400))], flat).length, 0); assert.equal(guidePosts([row(bend(60), { soft: false })], flat).length, 0, "a kerb is enough");
const bank = guidePosts([line], { ...flat, top: (x, y) => (y < -5 && x > 100 && x < 200 ? -3 : 0) }); assert.ok(bank.length >= 9 && bank.length <= 13 && bank.every((q) => q.y === -4.5 && q.x > 90 && q.x < 210), `${bank.length}`); assert.ok(gaps(bank).every((d) => Math.abs(d - 10) < 0.01));
assert.equal(guidePosts([line], { ...flat, top: (x, y) => (y < -5 ? -1.5 : 0) }).length, 0, "a low bank asks for none"); assert.equal(guidePosts([line], { ...flat, wet: (x, y) => y > 6, bridge: () => 1 }).length, 0, "none on a bridge");
const steep = guidePosts([line], { ...flat, top: (x, y) => x * 0.05 - (y < -5 ? 4 : 0) }); assert.ok(gaps(steep).every((d) => Math.abs(d - 5) < 0.01));
{ const two = guidePosts([row(bend(60)), row(bend(60))], flat); assert.equal(two.length, guidePosts([row(bend(60))], flat).length, "two streets on one another: one row of posts"); }
const short = guidePosts([line], { ...flat, wet: (x, y) => y > 6 && x > 198 && x < 202 }); assert.equal(short.length, 6, "never fewer than six"); assert.ok(short.every((q) => q.code === "CT"));
assert.ok(guidePosts([Object.assign([2, ...bend(60).flat()], { soft: true })], flat).length >= 6, "a road of its class's width too");
{ const L = row(bend(60)), e = [{ flags: 512, pts: L.slice(1) }]; L[0] = 0; assert.ok(guidePosts([L], flat).length > 6, "a national road"); assert.equal(guidePosts([L], { ...flat, edges: e }).length, 0, "not an expressway"); }
console.log("ok guide_posts");
