// node --experimental-strip-types web/js/app/refetch.test.mjs
import assert from "node:assert/strict";
import { askAgain, refetch, refused } from "./refetch.js";
let files = 0;
const run = async (answers, init) => {
  let n = 0;
  globalThis.fetch = async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a instanceof Error) throw a; return new Response("x", { status: a }); };
  const r = await refetch(`https://x.test/${files++}`, init, [1, 1]).catch((e) => e);
  return [r.status ?? r.message, n];
};
const range = { headers: { Range: "bytes=0-9" } };
assert.deepEqual(await run([200]), [200, 1]);
assert.deepEqual(await run([404]), [404, 1]);
assert.deepEqual(await run([new TypeError("down"), 200]), [200, 2]);
assert.deepEqual(await run([503, 503, 200]), [200, 3]);
assert.deepEqual(await run([502]), [502, 3]);
assert.deepEqual(await run([200, 206], range), [206, 2]);
assert.deepEqual(await run([200], range), [200, 3]);
assert.deepEqual(await run([new TypeError("down")]), ["down", 3]);
const stop = new AbortController(); stop.abort();
assert.deepEqual(await run([new Error("aborted")], { signal: stop.signal }), ["aborted", 1]);
{ // a view of 40 tiles of one archive while the line is down: a try each, then one of them asks; then nothing for a while; and all of them once it is back
  let n = 0, up = false; globalThis.fetch = async () => { n++; if (!up) throw new TypeError("down"); return new Response("x", { status: 206 }); };
  const now = Date.now, view = () => Promise.allSettled(Array.from({ length: 40 }, () => refetch("https://x.test/tiles", range, [1, 1]))), bad = (l) => l.filter((r) => r.status === "rejected").length;
  assert.equal(bad(await view()), 40); assert.equal(n, 42); assert.equal(bad(await view()), 40); assert.equal(n, 42, "nothing is asked for right after");
  Date.now = () => now() + 5000; up = true; assert.equal(bad(await view()), 0); assert.equal(n, 82); Date.now = now;
  n = 0; let k = 0; globalThis.fetch = async () => { if (++n <= 40) throw new TypeError("a blip"); return new Response("x", { status: 206 }); };
  const l = await Promise.allSettled(Array.from({ length: 40 }, () => refetch("https://x.test/blip", range, [1, 1]))); assert.equal(bad(l), 0, "after a blip they all come");
}
assert.ok(refused(new Error("a.glb: HTTP 404")) && refused("Error: range request: HTTP 403") && !refused(new Error("HTTP 503")) && !refused("HTTP 429") && !refused(new TypeError("down")));
{ // later and later, then a word, and no more
  const st = globalThis.setTimeout, ms = [], said = []; globalThis.setTimeout = (f, t) => ms.push(t); globalThis.dispatchEvent = (e) => said.push(e.type);
  for (let n = 1; n < 8; n++) askAgain(() => {}, n); globalThis.setTimeout = st; assert.deepEqual(ms, [5000, 10000, 20000, 40000, 80000]); assert.equal(said[0], "map-lost");
}
console.log("refetch: ok");
