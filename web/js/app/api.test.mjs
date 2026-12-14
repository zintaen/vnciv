// node web/js/app/api.test.mjs: the Esc layer stack and the map toggles' settings rules (phase G3). Run by
// tests/test_g3_ux.py.
import assert from "node:assert/strict";

globalThis.location = { hash: "", pathname: "/", search: "" };
globalThis.addEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { createEscStack, createMapToggles } = await import("./api.js");

// Esc: the layer that opened last closes first, one per press; closed layers are skipped.
const E = createEscStack();
const open = { panel: false, card: false, cal: false };
for (const id of Object.keys(open)) E.register({ id, isOpen: () => open[id], close: () => { open[id] = false; } });
open.panel = true; E.scan();
open.card = true; E.scan();
open.cal = true; open.card = false; E.scan(); open.card = true; E.scan(); // the card reopened after the calendar
assert.deepEqual(E.list(), ["panel", "cal", "card"]);
assert.equal(E.escape(), true);
assert.deepEqual(open, { panel: true, card: false, cal: true });
E.escape(); E.escape();
assert.deepEqual(open, { panel: false, card: false, cal: false });
assert.equal(E.escape(), false, "nothing open: Esc goes on to the legacy handlers");
// a layer opened while no scan ran (a link) is still found
open.cal = true;
assert.equal(E.top().id, "cal");

// Settings: display toggles are not counted, presets leave them, a radio keeps its value.
const T = createMapToggles({ hash: { register() {}, update() {}, value: () => null }, onChange() {} });
const st = { roads: true, daynight: true, pal: "default", cal: false };
T.add({ id: "roads", group: "transport", get: () => st.roads, set: (v) => { st.roads = v; } });
T.add({ id: "daynight", group: "display", get: () => st.daynight, set: (v) => { st.daynight = v; } });
T.add({ id: "palette", group: "display", hash: false, options: [{ value: "default" }, { value: "cvd" }, { value: "hc" }], get: () => st.pal, set: (v) => { st.pal = v; } });
T.add({ id: "cal", group: "living", action: true, get: () => st.cal, set: (v) => { st.cal = v; } });
assert.deepEqual(T.count(), { on: 1, total: 1 });
T.applyPreset("clean");
assert.equal(st.daynight, true, "a preset never touches a Display setting");
T.set("palette", "hc"); assert.equal(st.pal, "hc");
T.set("palette", "bogus"); assert.equal(st.pal, "hc", "an unknown option is ignored");
T.flip("cal"); assert.equal(st.cal, true); T.flip("cal"); assert.equal(st.cal, false);
const secs = T.sections();
assert.equal(secs.at(-1).id, "display", "Display is the last section");
assert.equal(secs.at(-1).items.find((x) => x.id === "palette").value, "hc");

// Items (app/mapitems.js, owner 2026-11-30): one switch drives its members; the default is Lively; presets follow tiers;
// an old member id in a link turns its item on and only item ids are written.
{
  const { ITEMS, ANALYSIS, THEMES_ON_MAP, TIERS } = await import("./mapitems.js");
  const reg = {};
  const H = { register: (k, h) => { reg[k] = h; }, update() {}, value: () => null };
  const M = createMapToggles({ hash: H, onChange() {} });
  const s = {};
  const mk = (id, extra = {}) => { s[id] = !!extra.on; M.add({ id, get: () => s[id], set: (v) => { s[id] = v; }, ...extra }); };
  for (const it of ITEMS) for (const id of it.members) if (id !== "palette") mk(id, { group: it.tier === "display" ? "display" : "x", on: it.tier === "display" });
  for (const id of ANALYSIS) if (id !== "h3-theme") mk(id);
  assert.equal(M.preset(), "lively", "the default state is the Lively preset");
  assert.equal(reg.layers.get(), null, "the default writes no layers=");
  assert.equal(s.traffic, true); assert.equal(s["now-aq"], false, "the live feeds start off (the Lúc này chip)"); assert.equal(s.relics, false); assert.equal(s["communes-density"], false);
  M.applyPreset("everything");
  assert.ok(M.list().every((x) => x.on || ["analysis", "display", "live"].includes(x.tier) || x.id === "military"), "Everything turns on every layer");
  assert.ok(M.list().filter((x) => x.tier === "live").every((x) => !x.on), "no preset turns a live feed on");
  assert.equal(M.preset(), "everything");
  M.applyPreset("clean");
  assert.deepEqual(M.list().filter((x) => x.on && x.tier !== "display" && x.id !== "military").map((x) => x.item).filter((v, k, a) => a.indexOf(v) === k).sort(),
    ["places", "rail", "rivers", "roads", "wonders"]);
  M.flip("relics");
  assert.ok(s.relics && s.heritage && s.battles, "one switch drives its members");
  assert.equal(M.preset(), null);
  reg.layers.set("battles,peaks,nature-quakes");
  assert.ok(s.relics && s.heritage && s.peaks && s.reserves && !s.roads, "an old id turns its whole item on");
  assert.equal(reg.layers.get().split(",").sort().join(), "nature,relics", "only item ids are written");
  const its = M.items();
  assert.ok(M.sections().flatMap((g) => g.items).length <= 40, "at most 40 items in the panel");
  assert.ok(!M.sections().some((g) => g.items.some((x) => its.find((i) => i.id === x.id)?.tier === "live")), "live feeds are not panel rows");
  assert.ok(M.list().every((x) => TIERS.includes(x.tier)), "every switch has a tier");
  assert.ok(!M.sections().some((g) => g.items.some((x) => ANALYSIS.includes(x.id))), "data overlays are themes, not layer rows");
  assert.ok(THEMES_ON_MAP.every((x) => ANALYSIS.includes(x.toggle)));
  assert.equal(M.count().total, its.filter((x) => !["analysis", "display", "live"].includes(x.tier)).length);

  // layers=none stays "none" while def:false switches register before def:true switches finish loading
  {
    const regN = {};
    const HN = { register: (k, h) => { regN[k] = h; }, update() {}, value: () => null };
    const MN = createMapToggles({ hash: HN, onChange() {} });
    let tradeOn = false, roadsOn = true;
    regN.layers.set("none");
    MN.add({ id: "trade", default: false, get: () => tradeOn, set: (v) => { tradeOn = v; } });
    assert.equal(regN.layers.get(), "none", "layers=none kept before def:true toggles arrive");
    MN.add({ id: "roads", default: true, get: () => roadsOn, set: (v) => { roadsOn = v; } });
    assert.equal(roadsOn, false, "def:true toggle receives false from layers=none");
    assert.equal(regN.layers.get(), "none");
  }
}
console.log("api.test.mjs ok");
