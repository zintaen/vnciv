// node web/js/ext/video/video.test.mjs: the clip timing (plan.js) and the MP4 muxer self-test (mp4.test.js).
import assert from "node:assert/strict";
import { planFrames, fitScale, fileName, CONTENT_FRAMES, FPS, END_S, TOTAL_S, seriesYears } from "./plan.js";
import { readFileSync } from "node:fs";
import { runMp4SelfTest } from "./mp4.test.js";

assert.equal(CONTENT_FRAMES + END_S * FPS, TOTAL_S * FPS); // 405 + 45 = 450 frames = 15 s
for (const ws of [[1], [1, 1, 1], [1, 1, 1, 1, 1, 1, 1], Array(14).fill(1), Array(17).fill(1), [3, 1, 0, -2, NaN]]) {
  const f = planFrames(ws);
  assert.equal(f.reduce((a, b) => a + b, 0), CONTENT_FRAMES, `sum for ${ws}`);
  assert.ok(f.every((n) => n >= 1), `every segment gets frames: ${f}`);
  assert.ok(Math.max(...f) - Math.min(...f) <= (ws.every((w) => w === ws[0]) ? 1 : Infinity), `equal weights, equal frames: ${f}`);
}
assert.ok(Math.abs(fitScale(10.5, 405) * (404 / FPS) - 10.5) < 1e-9); // the animation ends on the last frame
assert.equal(fitScale(0.01, 405), 0.25); // never slower than ×0.25
assert.equal(fileName("storm-Yagi-2024", "9x16"), "vietnam-storm-yagi-2024-9x16.mp4");
assert.equal(fileName("story-Đổi Mới", "16x9"), "vietnam-story-doi-moi-16x9.mp4");
// a theme's year-by-year video covers only the years it has figures for (exports: 2024 and 2025)
const T = JSON.parse(readFileSync(new URL("../../../data/timeline.json", import.meta.url)));
assert.deepEqual(seriesYears(T.series.exports_customs), [2024, 2025]);
assert.deepEqual(seriesYears({ levels: { 34: { HN: { 2019: 1, 2020: null } } } }), [2019]);
assert.deepEqual(seriesYears(null), []);
const r = runMp4SelfTest();
assert.ok(r.ok, r.fails.join("\n"));
console.log(`video: ok (${r.checks} mp4 checks)`);
