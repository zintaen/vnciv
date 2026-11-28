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
console.log("api.test.mjs ok");
