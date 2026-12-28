import assert from "node:assert/strict";
import { createProgress, readAll } from "./progress.js";
import { createCount } from "../loadsign.js";

const P = createProgress({ a: 1, b: 3 });
P.set("a", 0.5); assert.equal(P.share, 0.125); P.set("a", 0.2); assert.equal(P.share, 0.125, "never back");
P.set("a", 1); P.set("b", 2); assert.equal(P.share, 1);
let n = 0; const b = await readAll(new Response(new Uint8Array(70000).fill(7)), (k) => { n += k; });
assert.equal(n, 70000); assert.equal(new Uint8Array(b)[69999], 7);

const f = createCount();
assert.equal(f(0, 3).show, false); assert.equal(f(900, 1).show, false); assert.equal(f(950, 0).show, false, "a short load shows nothing");
f(2000, 4); const s = f(3100, 2); assert.equal(s.show, true); assert.equal(s.share, 0.5);
assert.equal(f(3200, 6).share, 0.5, "never back when more comes up"); assert.equal(f(3300, 0).show, true, "no flicker"); assert.equal(f(4700, 0).show, false);
f(10000, 2); assert.equal(f(30000, 2).stalled, true); assert.equal(f(30100, 1).stalled, false); assert.equal(f(30200, 1, null, false).stalled, true, "no connection");
