// node --experimental-strip-types web/js/app/fresh.test.mjs
import assert from "node:assert/strict";
import { letOldGo } from "./fresh.js";
const go = async (page, worker, had = null) => {
  const did = [], kept = new Map(had ? [["vnciv-fresh", had]] : []);
  const controller = worker === null ? null : { postMessage: (m, [port]) => { if (worker) port.postMessage(worker); } }; // ("": a worker from before it could answer)
  const nav = { serviceWorker: { controller, getRegistration: async () => ({ unregister: async () => did.push("unregister") }) } };
  const again = await letOldGo(page, nav, { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) }, () => did.push("reload"));
  return [again, did.join(" "), ...(had && kept.size === 0 ? ["free"] : [])];
};
assert.deepEqual(await go("new", null), [false, ""], "no worker");
assert.deepEqual(await go("new", "new"), [false, ""], "the page's own build");
assert.deepEqual(await go("new", "old"), [true, "unregister reload"]);
assert.deepEqual(await go("new", ""), [true, "unregister reload"], "an old worker that does not answer");
assert.deepEqual(await go("new", "old", "new"), [false, ""], "loaded again and still there: no round");
assert.deepEqual(await go("new", null, "new"), [false, "", "free"], "let go: when the map took it up again it is let go again");
assert.deepEqual(await go("newer", "old", "new"), [true, "unregister reload"], "the next release again");
console.log("fresh: ok");
process.exit(0);
