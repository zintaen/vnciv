// node --experimental-strip-types web/js/ext/game/stream_lost.test.mjs: a read of the country's tiles lost on the way is asked for again; nobody has to walk 800 m for it.
import assert from "node:assert/strict";

{
  const K = await import("./country.js"), { createStream } = await import("./stream.js"), { Group } = await import("../../vendor/three/three.module.js");
  const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === "data" ? new Uint8ClampedArray(4 * 2048 * 2048) : any), set: () => true, apply: () => any });
  globalThis.document = { baseURI: "http://x/", createElement: () => any }; globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => null });
  const later = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => later(f, ms / 100, ...a); // (its waits: seconds)
  const warn = console.warn; console.warn = () => {};
  let lose = 1; const asked = []; // (an archive without tiles: null, but the first read is lost)
  K.configure({ fetch: async () => ({ ok: true, json: async () => ({ archive: { url: "u", dev_url: "u" }, classes: [] }) }), base: "http://x/", host: "localhost", search: "", load: async (z, x, y) => { asked.push(`${z}/${x}/${y}`); if (lose-- > 0) throw new TypeError("network"); return null; } });
  const S = createStream({ scene: new Group() }, { frame: { x: 8000, y: 8000 }, life: false, detail: false, cover: false }); S.update(8000, 8000);
  await new Promise((r) => later(r, 400)); const first = asked[0], n = asked.filter((k) => k === first).length;
  assert.ok(n >= 2, `the lost tile ${first} is asked for again (${n})`); S.dispose(); console.warn = warn; globalThis.setTimeout = later;
}
console.log("stream_lost ok");
process.exit(0);
