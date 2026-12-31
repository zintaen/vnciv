// A board without a height or a width (a counter of 0.2 m in a street sent in from outside) draws nothing and ends: its poster, its ad and
// its bricks drew for ever and the page stood still. The drawing runs in a process of its own with 20 s (node flat_board.test.mjs).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (process.argv[2]) {
  const nothing = () => {}, slope = { addColorStop: nothing }; let drawn = 0;
  const g = new Proxy({}, { get: (_, k) => (k === "createLinearGradient" ? () => slope : k === "measureText" ? () => ({ width: 10 }) : k === "fillRect" ? () => { drawn++; } : nothing), set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => g }) };
  const { signAtlas } = await import("./art.js"), [picture, w, h] = JSON.parse(process.argv[2]).map((v) => v ?? NaN);
  const all = []; for (let seed = 0; seed < 12; seed++) all.push({ picture, seed, w, h, mesh: { t: [] }, at: 0 }); // (12 seeds: every kind of menu)
  signAtlas(all, 1); assert.ok(all.every((b) => b.uv?.length === 4)); console.log(drawn); process.exit(0);
}
const run = (...b) => { const p = spawnSync(process.execPath, [fileURLToPath(import.meta.url), JSON.stringify(b)], { timeout: 20000, encoding: "utf8" }); assert.equal(p.status, 0, `${b}: ${p.error?.code || p.stderr}`); return +p.stdout; };
for (const kind of ["poster", "ad", "brick"]) {
  assert.ok(run(kind, 0.8, 0.6) > 0, `${kind}: drawn as ever`); assert.ok(run(kind, 0.8, 0.001) > 0, `${kind}: however low`);
  for (const [w, h] of [[0.8, 0], [0.8, -0.06], [0.8, NaN], [0, 0.6], [-0.06, 0.6]]) assert.equal(run(kind, w, h), 0, `${kind} ${w} × ${h}`);
}
console.log("ok");
