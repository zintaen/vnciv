// node web/js/ext/game/play_away.test.mjs — a quest of the city whose scene only lends the world is not done where one stands (play.js, mode.js away)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.document ??= { baseURI: "http://x/", documentElement: { lang: "vi", dataset: {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }; globalThis.location ??= new URL("http://x/"); globalThis.fetch = async () => { throw new Error("no net"); };
const { attach } = await import("./play.js"), QS = await import("./quests.js");
const Q = JSON.parse(readFileSync(new URL("../../../data/game/quests.json", import.meta.url), "utf8")), done = {}, city = Object.keys(Q.scenes).find((id) => QS.questsFor(Q, Date.now(), id).daily.some((q) => q.kind === "harvest" || q.kind === "landmark")) || "hn";
const s = { cityId: city, world: { items: [] }, C: {}, save: { stamps: {}, trips: [], provinces: {}, done, char: { home: "HN" } }, gs: { dispatch: (e) => { if (e.t === "quest") done[e.id] = 1; return e.t === "quest"; }, get: () => ({}) }, toast() {} };
const p = attach(s); await p.ready.catch(() => {}); clearInterval(p.timer); p.Q = Q; p.achDone = () => new Set(); p.complete = (q) => { done[q.id] = 1; };
p.here = { city, at: Date.now() - 6e5 }; s.away = true; p.tick(); assert.deepEqual(done, {}, "away: nothing is done");
s.away = false; p.tick(); assert.deepEqual(done, {}, "just back in the city: the time there starts anew");
const was = p.quests(Date.now()).filter((q) => QS.questMet(Q, q, { ...p.currentCtx(Date.now()), arrived: Date.now() - 6e5 })).length;
p.here.at = Date.now() - 6e5; p.tick(); assert.equal(Object.keys(done).length, was, "in the city: as before");
// a player who has not landed: an hour of looking from above does nothing, nor does asking for it; the time counts from the street on
for (const k in done) delete done[k]; s.looking = true; p.here.at = Date.now() - 36e5;
for (const q of p.quests(Date.now())) p.claim(q); p.tick(); assert.deepEqual(done, {}, "from above: nothing is done"); s.looking = false; p.tick(); assert.deepEqual(done, {}, "just landed");
console.log(`play away ok (${was} quests met in ${city})`); process.exit(0);
