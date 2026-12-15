// G3 local progress and achievements (quests.js), in node. Run: node web/js/ext/game/quests.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as QS from "./quests.js";

const Q = JSON.parse(readFileSync(new URL("../../../data/game/quests.json", import.meta.url), "utf8"));
const P = JSON.parse(readFileSync(new URL("../../../data/game/passport.json", import.meta.url), "utf8"));
const now = Date.parse("2026-11-29T03:00:00Z");

// this week's counts: only trips since Monday 00:00 Vietnam time
const p2 = { done: {}, trips: [{ at: now, mode: "rail", to: "hn", state: "HN" }, { at: now - 1, mode: "air", to: "dn", state: "DNA" }, { at: QS.weekStart(now) - 1, mode: "road", to: "hue", state: "HUE" }] };
assert.deepEqual(QS.weekCounts(p2, now), { trips: 2, provinces: 2 });

// achievements: stamps, trips, quests, streaks
const save = { stamps: { "city:hn": now, "city:hoang-sa": now, "city:truong-sa": now, "ps:relic:dinh-doc-lap": now } };
const days = ["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26"];
const p3 = { done: Object.fromEntries(days.map((d) => [`d:${d}:market:hn`, now])), trips: p2.trips };
p3.done["d:2026-11-27:fish:dn"] = now; p3.done["w:2026-W48:festival:hue"] = now;
const A = Object.fromEntries(QS.achievements(Q, save, p3, P).map((a) => [a.id, a]));
assert.ok(A.first_city.done && A.islands.done && A.streak_7.done && A.dusk.done && A.festival.done);
assert.equal(A.provinces_5.n, 3); // HN + the two islands' provinces (Đà Nẵng, Khánh Hòa)
assert.equal(A.provinces_all.of, 34);
assert.equal(A.modes_4.n, 3); assert.ok(!A.quests_10.done && A.quests_10.n === 9);
const gap = { done: { "d:2026-11-20:market:hn": 1, "d:2026-11-22:market:hn": 1 }, trips: [] };
assert.equal(QS.achievements(Q, { stamps: {} }, gap, P).find((a) => a.id === "streak_7").n, 1, "a gap breaks the streak");

// the page's check: a market quest needs the player at a market, a landmark quest at that landmark
const mq = [...Array(14)].map((_, i) => QS.daily(Q, now + i * 864e5).find((q) => q.kind === "market")).find(Boolean);
const ctx = { now: mq.from + 120e3, city: mq.scene, arrived: mq.from, home: "HN", trips: 0, provinces: 0 };
assert.ok(QS.questMet(Q, mq, ctx), "the Worker's view (no near)");
assert.ok(!QS.questMet(Q, mq, { ...ctx, near: null }), "the page: not at a market");
assert.ok(QS.questMet(Q, mq, { ...ctx, near: "market" }));
assert.ok(!QS.questMet(Q, mq, { ...ctx, near: "market", arrived: ctx.now - 1000 }), "a minute there first");
const home = QS.weekly(Q, now).find((q) => q.kind === "home");
assert.ok(QS.questMet(Q, home, { ...ctx, now, city: "hn", arrived: now - 61e3 }));
assert.ok(!QS.questMet(Q, home, { ...ctx, now, city: "hcm", arrived: now - 61e3 }));

// Overlapping nearMarket + nearLandmark in the same ctx + lm: photo stamps counting toward landmarks_3
const lq = [...Array(30)].map((_, i) => QS.daily(Q, now + i * 864e5).find((q) => q.kind === "landmark")).find(Boolean);
assert.ok(lq);
const bothCtx = {
  now: Math.max(mq.from, lq.from) + 120e3,
  city: mq.scene,
  arrived: mq.from,
  home: "HN",
  trips: 0,
  provinces: 0,
  near: "market",
  nearMarket: true,
  nearLandmark: lq.stamp,
};
assert.ok(QS.questMet(Q, mq, bothCtx));
assert.ok(QS.questMet(Q, lq, { ...bothCtx, city: lq.scene, arrived: lq.from, now: lq.from + 120e3 }));
assert.ok(!QS.questMet(Q, lq, { ...bothCtx, city: lq.scene, arrived: lq.from, now: lq.from + 120e3, nearLandmark: null }));

const lmSave = {
  stamps: {
    "ps:relic:dinh-doc-lap": now,
    "lm:hn:Tháp Rùa": now,
    "lm:hue:Cầu Trường Tiền": now,
  },
};
const lmAch = Object.fromEntries(QS.achievements(Q, lmSave, p3, P).map((a) => [a.id, a]));
assert.equal(lmAch.landmarks_3.n, 3);
assert.equal(lmAch.landmarks_3.done, true);
assert.equal(lmAch.landmarks_all.n, 3);
console.log("quests tests ok");
