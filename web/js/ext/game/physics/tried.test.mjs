import assert from "node:assert/strict";
import { test } from "node:test";
import { tried } from "./tried.js";

const spec = () => ({ rewind: { after: { v: 6, min: 2, max: 20 } }, plain: 3 });
const store = (o) => () => JSON.stringify(o);

test("a number tried in HQ counts on this computer only, and only within its range", () => {
  assert.equal(tried(spec(), "127.0.0.1", store({ "rewind.after": 4 }))[0].rewind.after.v, 4);
  assert.deepEqual(tried(spec(), "vnciv.example", store({ "rewind.after": 4 })), [spec(), 0]);
  for (const o of [{ "rewind.after": 90 }, { "rewind.after": "4" }, { "no.such": 1 }, { plain: 2 }, { "__proto__.x": 1 }]) assert.deepEqual(tried(spec(), "localhost", store(o)), [spec(), 0]);
  assert.deepEqual(tried(spec(), "localhost", () => "{broken"), [spec(), 0]);
  assert.deepEqual(tried(spec(), "localhost", () => null), [spec(), 0]);
});
