// GameState v2 (core/gamestate.js) in node: v1 fixtures migrate up and export back down, the reducer, the store.
// Run: node web/js/core/gamestate.test.mjs
import assert from "node:assert/strict";
import * as GS from "./gamestate.js";

const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const now = Date.parse("2026-12-01T03:00:00Z");

// --- v1 fixtures: what the three keys held before (logic.js, quests.js, npc/memory.js at v1) --------------------------
const V1 = {
  "vnciv-game": { v: 1, char: { name: "Lan", home: "HN", former: "Huế", look: "021050", gen: 2 }, stamps: { "city:hn": 1, "ps:relic:x": 2, "lm:hn:Tháp Rùa": 3 }, city: "hn", pos: { city: "hn", x: 2300, y: -1799.9, yaw: 0.5 } },
  "vnciv-game-play": { v: 1, done: { "d:2026-11-30:market:hn": 5 }, trips: [{ at: 4, mode: "rail", to: "hn", state: "HN" }] },
  "vnciv-game-npc": { v: 1, npcs: { a: { met: 3, days: 2, day: "2026-11-30", last: 9, topics: ["me"] } } },
};
const seeded = () => mem({ ...Object.fromEntries(Object.entries(V1).map(([k, v]) => [k, JSON.stringify(v)])), "vnciv-game-journey": "{}" });

// up: v1 keys → one v2 key; the v1 keys (and the removed journey's) go; the generation field is dropped
{
  const st = seeded(), s = GS.load(st);
  assert.deepEqual(s, {
    v: 2, at: 0, char: { name: "Lan", home: "HN", former: "Huế", look: "021050" }, city: "hn", pos: V1["vnciv-game"].pos,
    stamps: V1["vnciv-game"].stamps, done: V1["vnciv-game-play"].done, trips: V1["vnciv-game-play"].trips, npcs: V1["vnciv-game-npc"].npcs,
    vnd: GS.DEFAULT_VND, wardrobe: [], questProgress: {},
  });
  assert.deepEqual([...st.m.keys()], [GS.KEY], "only the v2 key is left");
  assert.deepEqual(GS.load(st), s, "and it reads back the same");
}
// unknown fields are dropped by design (clean() shapes field by field): a v2 save carries only what this page knows
{
  const s = GS.clean({ ...GS.empty(), at: 1, extra: "x", char: { name: "Lan", home: "HN", former: "", look: "021050", age: 30, gender: "f" }, npcs: { a: { met: 1, mood: 2 } } });
  assert.ok(!("extra" in s)); assert.deepEqual(Object.keys(s.char).sort(), ["former", "home", "look", "name"]); assert.ok(!("mood" in s.npcs.a));
  assert.equal(GS.migrate({ ...GS.empty(), v: 1 }), null, "a v1 object is not a v2 one (v1 comes in by its three keys)");
}
// down: v2 → the v1 keys, which migrate up to the same state (both ways on the fixture)
{
  const s = GS.load(seeded()), down = GS.toV1(s);
  assert.deepEqual(Object.keys(down).sort(), Object.values(GS.V1).sort());
  const back = GS.load(mem(Object.fromEntries(Object.entries(down).map(([k, v]) => [k, JSON.stringify(v)]))));
  assert.deepEqual(back, s);
  const { gen, ...char } = V1["vnciv-game"].char;
  assert.deepEqual(down["vnciv-game"], { ...V1["vnciv-game"], char }, "the v1 save as it was, less the dropped generation");
}
// a v1 key seeded over an existing v2 save takes its part over (an older tab, a test's seed); the other parts stay
{
  const st = seeded(); GS.load(st);
  st.setItem("vnciv-game", JSON.stringify({ v: 1, char: null, stamps: {}, city: null }));
  const s = GS.load(st);
  assert.equal(s.char, null); assert.deepEqual(s.stamps, {});
  assert.deepEqual(s.npcs, V1["vnciv-game-npc"].npcs);
}
// broken, wrong-version or blocked storage starts fresh, never throws
assert.deepEqual(GS.load(mem({ "vnciv-game": "{bad" })), GS.empty());
assert.deepEqual(GS.load(mem({ "vnciv-game": JSON.stringify({ v: 7, char: { name: "x" } }) })).char, null);
assert.deepEqual(GS.load(mem({ [GS.KEY]: "{bad" })), GS.empty());
assert.deepEqual(GS.load({ getItem() { throw new Error("blocked"); } }), GS.empty());
assert.deepEqual(GS.load(null), GS.empty());
// a position in another scene is dropped; caps on trips and npcs
assert.equal(GS.fromV1({ game: { v: 1, city: "dn", pos: { city: "hn", x: 1, y: 2, yaw: 0 } } }).pos, null);
assert.equal(GS.fromV1({ play: { v: 1, trips: Array.from({ length: 400 }, (_, i) => ({ at: i, mode: "rail", to: "hn" })) } }).trips.length, GS.TRIPS);
// migrate: the current version is shaped; a newer one (another page wrote it) is refused
assert.equal(GS.migrate({ v: 3 }), null);
assert.equal(GS.migrate(null), null);
assert.deepEqual(GS.migrate(JSON.parse(JSON.stringify(GS.load(seeded())))), GS.load(seeded()));

// --- the reducer -------------------------------------------------------------------------------------------------------
{
  let s = GS.empty();
  const r = (e, t = now) => (s = GS.reduce(s, e, t));
  const same = (e) => assert.equal(GS.reduce(s, e, now + 1), s, JSON.stringify(e));
  r({ t: "char", char: { name: "Lan", home: "HN", former: "", look: "021050", age: 30 } });
  assert.deepEqual(s.char, { name: "Lan", home: "HN", former: "", look: "021050" }, "only the four fields");
  r({ t: "city", id: "hn" }); assert.equal(s.city, "hn"); assert.equal(s.pos, null);
  r({ t: "pos", x: 12.5, y: -3, yaw: 1 }); assert.deepEqual(s.pos, { city: "hn", x: 12.5, y: -3, yaw: 1 });
  same({ t: "pos", x: NaN, y: 0, yaw: 0 }); same({ t: "city", id: "../x" });
  r({ t: "stamp", k: "city:hn" }); same({ t: "stamp", k: "city:hn" }); assert.equal(s.stamps["city:hn"], now);
  r({ t: "quest", id: "q1" }); same({ t: "quest", id: "q1" });
  r({ t: "trip", mode: "air", to: "dn", state: "DNA" }); assert.deepEqual(s.trips, [{ at: now, mode: "air", to: "dn", state: "DNA" }]);
  same({ t: "heard", id: "a", topic: "me" }); // not met yet
  r({ t: "meet", id: "a" }); r({ t: "meet", id: "a" }, now + 1000); r({ t: "meet", id: "a" }, now + 864e5);
  assert.deepEqual({ ...s.npcs.a, topics: undefined }, { met: 3, days: 2, day: "2026-12-02", last: now + 864e5, topics: undefined });
  r({ t: "heard", id: "a", topic: "me" }); r({ t: "heard", id: "a", topic: "me" }); assert.deepEqual(s.npcs.a.topics, ["me"]);
  same({ t: "nope" });
  // VNĐ economy, wardrobe, questProgress
  assert.equal(s.vnd, GS.DEFAULT_VND);
  r({ t: "vnd", delta: 25000, reason: "xe_om" }); assert.equal(s.vnd, 75000);
  same({ t: "vnd", delta: -80000, reason: "too_expensive" }); // rejected atomically
  same({ t: "vnd", delta: 0, reason: "noop" });
  r({ t: "vnd", delta: -30000, reason: "repair" }); assert.equal(s.vnd, 45000);
  r({ t: "vnd", delta: 9999999999, reason: "cap" }); assert.equal(s.vnd, GS.MAX_VND);
  same({ t: "vnd", delta: 100, reason: "at_cap" });
  r({ t: "wardrobe", item: "aodai" }); assert.deepEqual(s.wardrobe, ["aodai"]);
  same({ t: "wardrobe", item: "aodai" }); same({ t: "wardrobe", item: "" });
  r({ t: "questProgress", id: "xe_om_daily", delta: 1 }); assert.equal(s.questProgress.xe_om_daily, 1);
  r({ t: "questProgress", id: "xe_om_daily", delta: 2 }); assert.equal(s.questProgress.xe_om_daily, 3);
  same({ t: "questProgress", id: "xe_om_daily", delta: 0 });
  r({ t: "questProgress", id: "xe_om_daily", set: 5 }); assert.equal(s.questProgress.xe_om_daily, 5);
  same({ t: "questProgress", id: "xe_om_daily", set: 5 });
  assert.equal(s.at, now);
  for (let i = 0; i < 320; i++) r({ t: "meet", id: `n${i}` }, now + 1e6 + i);
  assert.equal(Object.keys(s.npcs).length, GS.NPCS); assert.ok(!s.npcs.a && s.npcs.n319, "the least recent go");
  // round trip through JSON (serialisable) and clean()
  assert.deepEqual(GS.clean(JSON.parse(JSON.stringify(s))), s);
  const clamped = GS.clean({ ...GS.empty(), vnd: -50, wardrobe: ["aodai", "aodai", 123], questProgress: { q1: 2.9, bad: NaN } });
  assert.equal(clamped.vnd, 0);
  assert.deepEqual(clamped.wardrobe, ["aodai"]);
  assert.deepEqual(clamped.questProgress, { q1: 2 });
}

// --- the store: every change is written; a refused write never throws ------------------------------------------------
{
  const st = mem(), gs = GS.store(st);
  assert.ok(gs.dispatch({ t: "stamp", k: "city:hn" }, now)); assert.ok(!gs.dispatch({ t: "stamp", k: "city:hn" }, now));
  assert.equal(JSON.parse(st.getItem(GS.KEY)).stamps["city:hn"], now);
  assert.ok(!gs.replace({ v: 9 })); assert.ok(gs.replace({ ...GS.empty(), city: "dn" })); assert.equal(GS.store(st).get().city, "dn");
  const full = GS.store({ getItem: () => null, setItem() { throw new Error("full"); } });
  assert.ok(full.dispatch({ t: "quest", id: "x" }, now)); assert.ok(full.get().done.x, "kept in memory");
}
// two tabs: a change goes onto what the other wrote, never over it; a spot is only kept in the scene it was measured in
{
  const st = mem(), a = GS.store(st), b = GS.store(st);
  a.dispatch({ t: "city", id: "hcm" }, now); a.dispatch({ t: "stamp", k: "ps:x" }, now); a.dispatch({ t: "vnd", delta: 7000 }, now);
  b.dispatch({ t: "quest", id: "q" }, now + 1);
  const s = GS.store(st).get(); assert.ok(s.stamps["ps:x"] && s.done.q); assert.equal(s.vnd, GS.DEFAULT_VND + 7000);
  b.dispatch({ t: "city", id: "hn" }, now); assert.ok(!a.dispatch({ t: "pos", city: "hcm", x: 1, y: 2, yaw: 0 }, now), "another scene's metres");
  assert.ok(b.dispatch({ t: "pos", city: "hn", x: 4e5, y: -1.1e6, yaw: 0 }, now)); assert.equal(GS.store(st).get().pos.x, 4e5, "a place far across the country");
  const old = { ...GS.empty(), vnd: 1 }; st.setItem(GS.KEY, JSON.stringify(old)); // (an older page writes the state it read long ago)
  a.dispatch({ t: "stamp", k: "ps:y" }, now); assert.deepEqual(Object.keys(GS.store(st).get().stamps).sort(), ["ps:x", "ps:y"]);
}
// the storage fills up while playing: what comes after is kept in memory, and written once there is room again
{
  const st = mem(), set = st.setItem, gs = GS.store(st); gs.dispatch({ t: "stamp", k: "a" }, now);
  st.setItem = () => { throw new Error("full"); }; gs.dispatch({ t: "stamp", k: "b" }, now); gs.dispatch({ t: "vnd", delta: 5 }, now);
  st.setItem = set; gs.dispatch({ t: "stamp", k: "c" }, now);
  const s = GS.store(st).get(); assert.deepEqual(Object.keys(s.stamps), ["a", "b", "c"]); assert.equal(s.vnd, GS.DEFAULT_VND + 5);
}
console.log("gamestate ok");
