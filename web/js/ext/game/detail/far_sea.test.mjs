// node web/js/ext/game/detail/far_sea.test.mjs — the sea is water also where no street tile lies (draw.js wet): he stood on it at Mũi Né; land without a tile stays land.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group } from "../../../vendor/three/three.module.js";
import * as D from "./tiles.js";
import { createDetail } from "./draw.js";

const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : /^create.*Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : /ImageData$/.test(String(k)) ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { baseURI: "http://127.0.0.1/", createElement: () => ({ width: 64, height: 64, getContext: () => ctx, addEventListener() {} }) }; globalThis.location ??= { search: "", hostname: "127.0.0.1" };
const web = new URL("../../../../", import.meta.url);
D.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", load: () => null, fetch: async (u) => { try { return new Response(readFileSync(new URL(new URL(u).pathname.slice(1), web))); } catch { return new Response("no", { status: 404 }); } } });
const at = { x: 6402, y: 6902 }; // (the middle of a square of 4 map units = 800 m)
const make = (cls) => createDetail({ root: new Group(), ground: () => [0, 9], clsAt: async () => cls, frame: () => at, frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }), half: () => 0, ends: () => [] });
const sea = make(0), land = make(6);
for (let i = 0; i < 200 && sea.wet(10, 10) == null; i++) { for (const d of [sea, land]) d.update(at.x, at.y, "walk"); await new Promise((r) => setTimeout(r, 25)); }
assert.ok(Math.abs(sea.wet(10, 10) - 0.02) < 1e-9, `sea: ${sea.wet(10, 10)}`); assert.equal(land.wet(10, 10) ?? null, null);
console.log("ok far sea"); process.exit(0);
