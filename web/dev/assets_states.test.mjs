import assert from "node:assert/strict";
import test from "node:test";
import { tries } from "./assets_states.js";

const s = (id, how, ok = true) => ({ id, how, ok, vi: id });

test("only what the model has and the viewer can show gets a button", () => {
  const said = [], people = { play: (c) => said.push(c) };
  const L = tries("char=a", [s("idle", "clip"), s("struck", "clip"), s("squat", "clip", false), s("limp", "clip"), s("wet", "material", null)], { people, clips: ["idle", "fall"] });
  assert.deepEqual(L.map((t) => t.id), ["idle", "struck"]);
  assert.equal(L[1].show(), true);
  L[1].hide();
  assert.deepEqual(said, ["fall", "idle"]);
});

test("a vehicle that still loads says so, and moves only the pivots of that state", () => {
  let list = [];
  const at = {}, t = (id) => ({ id, set: (v) => { at[id] = v; } });
  const [door] = tries("veh=x", [s("door", "joint"), s("boot", "joint", false)], { vehicles: { tryouts: () => list } });
  assert.equal(door.show(), false);
  list = [t("door"), t("trunk")];
  assert.equal(door.show(), true);
  assert.deepEqual(at, { door: true });
});
