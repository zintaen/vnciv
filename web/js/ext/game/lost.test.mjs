// node web/js/ext/game/lost.test.mjs — the line drops for a while (a computer that has just woken): what failed is asked for again.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as A from "./assets.js";
import { configure } from "./detail/archive.js";
import { createDetail } from "./detail/draw.js";
import { Scene } from "../../vendor/three/three.module.js";

const WEB = new URL("../../../", import.meta.url), wait = globalThis.setTimeout; let down = true;
globalThis.setTimeout = (f, ms, ...a) => wait(f, ms / 200, ...a); console.warn = () => {}; // (its clock runs 200 times as fast)
const get = async (u) => { if (down) throw new Error("offline"); const p = new URL(u); return existsSync(p) ? new Response(readFileSync(p)) : new Response("", { status: 404 }); };
const until = async (f, ms = 3000) => { for (const t = Date.now(); !(await f());) { if (Date.now() - t > ms) return false; await new Promise((ok) => wait(ok, 10)); } return true; };

A.configure({ base: WEB.href, fetch: get });
const kit = JSON.parse(readFileSync(new URL("assets/game/kit.json", WEB))), [pack, late] = Object.entries(kit.packs).filter(([, p]) => existsSync(new URL(`assets/game/${p.file}`, WEB))).sort((a, b) => a[1].bytes - b[1].bytes).map(([n]) => n);
assert.equal(await A.manifest(), null); assert.equal((await A.loadPack(pack)).size, 0, "nothing comes while the line is down");
down = false;
assert.ok(await until(async () => (await A.loadPack(pack)).size > 0), `${pack}: asked for again once the line is back`);

// a model whose pack failed, asked for by one who asks again as soon as he hears of any (world.js flushLevels: the boats, the animals):
// told of the failure at once he asked without a pause between, and the page stood still for good
const model = Object.entries(kit.assets).find(([, v]) => v.pack === late)[0]; let heard = 0; down = true;
A.onLevels(() => queueMicrotask(() => { if (++heard > 100) { console.error("asks without end"); process.exit(1); } A.needLevel(model, 0); }));
A.needLevel(model, 0); await A.loadPack(late); await new Promise((ok) => wait(ok, 5)); down = false;
assert.ok(await until(() => A.getAsset(model)), `${model}: comes by itself once the line is back (heard ${heard})`);
// one that was asked for once, by nobody who asks again (mode.js: the animals, vehicles, trees, people, boats): it comes too, and is told
{ const third = Object.entries(kit.packs).filter(([n, p]) => n !== pack && n !== late && existsSync(new URL(`assets/game/${p.file}`, WEB))).sort((a, b) => a[1].bytes - b[1].bytes)[0][0]; let came = ""; down = true;
  const off = A.onLevels((what) => { came ||= what || ""; }); assert.equal((await A.loadPack(third)).size, 0); down = false;
  assert.ok(await until(() => came === third), `${third}: told once it is in after all`); assert.ok((await A.loadPack(third)).size > 0); off(); }

// a street tile: its data fails twice, then comes (none there: known, no hole left open)
const ctx = new Proxy({}, { get: (o, k) => o[k] ?? ((...a) => (/ImageData$/.test(k) ? { data: new Uint8ClampedArray(4 * 512 * 512) } : { addColorStop() {} })), set: (o, k, v) => ((o[k] = v), true) });
globalThis.document = { baseURI: WEB.href, createElement: () => ({ width: 64, height: 64, getContext: () => ctx, addEventListener() {} }) }; globalThis.location = { search: "", hostname: "localhost" };
let asked = 0; const doc = JSON.parse(readFileSync(new URL("data/game/streets.json", WEB)));
configure({ base: WEB.href, fetch: async (u) => (/streets\.json/.test(u) ? new Response(JSON.stringify(doc)) : new Response("", { status: 404 })), load: async () => { if (++asked <= 60) throw new Error("offline"); return null; } });
const det = createDetail({ root: new Scene(), ground: () => [10, 10], clsAt: async () => 4, frame: () => ({ x: 1, y: 2 }), frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }), half: () => 0, ends: () => [] });
det.update(1, 2, "walk"); await until(() => asked > 0); const first = asked;
assert.ok(first > 0 && (await until(() => asked > Math.max(60, first))), `the failed street tiles are asked for again (${first}, then ${asked})`);
det.dispose(); console.log("lost ok"); process.exit(0);
