// A decoder that does not come (its download fails): every load says so, and its caller takes the WebP twin. The first one answered null instead, and the asphalt lost its colour.
import test from "node:test";
import assert from "node:assert/strict";
import { loadKTX2, setKtxRenderer } from "./ktx2.js";

test("a compressed sheet whose decoder does not come is an error, never nothing", async () => {
  globalThis.document = { baseURI: "http://x.test/", querySelector: () => null };
  globalThis.ProgressEvent ??= class extends Event {};
  globalThis.fetch = async (q) => (String(q.url || q).endsWith(".wasm") ? new Response("", { status: 404 }) : new Promise((r) => setTimeout(r, 30, new Response("no sheet"))));
  setKtxRenderer({ isWebGLRenderer: true, extensions: { has: () => false }, getContext: () => ({}) });
  const got = await Promise.allSettled(["a", "b", "c"].map((n) => loadKTX2(`http://x.test/${n}.ktx2`)));
  assert.deepEqual(got.map((g) => g.status), ["rejected", "rejected", "rejected"], JSON.stringify(got.map((g) => g.value)));
});
