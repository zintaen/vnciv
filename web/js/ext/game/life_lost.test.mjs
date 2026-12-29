// node web/js/ext/game/life_lost.test.mjs — the country's life while the line is down: its models' packs and its own code are asked for again after a while,
// not as fast as they fail (a square was built anew without end, and its code read hundreds of times a second), and they come once the line is back.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { useCatalog, registerArchetypes } from "../../core/entities.js";

const WEB = new URL("../../../", import.meta.url), J = (p) => JSON.parse(readFileSync(new URL(p, WEB))), wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => wait(f, ms / 20, ...a); console.warn = () => {}; // (its clock runs 20 times as fast: 5 s are 250 ms)
let codeDown = false, codeAsked = 0; // (the code of the life does not come: an import that fails is not kept)
registerHooks({ resolve(s, c, next) { if (/countrydraw\.js/.test(s) && /stream\.js/.test(c.parentURL)) { if (++codeAsked > 500) { console.error("AssertionError: asks for its code without end"); process.exit(1); } if (codeDown) throw new TypeError("Failed to fetch dynamically imported module"); } return next(s, c); } });
const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === "data" ? new Uint8ClampedArray(4 * 2048 * 2048) : any), set: () => true, apply: () => any });
globalThis.document = { baseURI: WEB.href, createElement: () => any }; globalThis.location = { search: "", hostname: "localhost" };
let down = true; const file = async (u) => { const p = new URL(u, WEB); if (down && /\.glb\.gz/.test(p.href)) throw new TypeError("down"); return existsSync(p) ? new Response(readFileSync(p)) : new Response("", { status: 404 }); };
globalThis.fetch = file;

const A = await import("./assets.js"), CL = await import("./countrylife.js"), K = await import("./country.js"), { createLifeDraw } = await import("./countrydraw.js"), { Group } = await import("../../vendor/three/three.module.js");
A.configure({ base: WEB.href, fetch: file }); await A.manifest();
const spawn = J("data/catalog/spawn.json"); useCatalog({ activities: J("data/catalog/activities.json"), spawn });
for (const d of ["building", "structure", "vehicle", "animal", "flora", "person", "prop", "vessel"]) registerArchetypes(J(`data/catalog/${d}.json`).archetypes);
const env = CL.makeEnv({ rules: spawn.country, vehmix: J("data/vehmix.json"), flows: J("data/flows.json"), living: J("data/living.json"), kit: J("assets/game/kit.json") });
{ // a wood: every model's pack fails; whoever hears of a pack builds the square again, as stream.js does
  const G = 64, s = K.side(9), x = Math.floor(4298.8 / s), y = Math.floor(1841.8 / s), t = { z: 9, x, y, G, side: s, h: new Int16Array((G + 1) ** 2).fill(30), cls: new Uint8Array(G * G).fill(4), lines: [], houses: { x: [], y: [], size: [], angle: [] }, meta: { points: [] } };
  let built = 0; const near = [(x + 0.5) * s, (y + 0.5) * s], build = () => { if (++built > 60) return; for (const _ of L.tile(new Group(), t, "k", near, 0, 0, () => true, () => true)); };
  const L = createLifeDraw({ eye: () => null, low: () => 1, root: new Group(), env, nowMs: () => Date.parse("2026-12-15T02:00:00Z"), frame: () => ({ x: 0, y: 0 }), base: () => 0, M: K.M_PER_UNIT, stats: {}, waterAt: () => false, elevAt: () => 0, onPack: () => queueMicrotask(build) });
  build(); await new Promise((r) => wait(r, 700)); assert.equal(built, 1, "not built again while its packs do not come");
  down = false; await new Promise((r) => wait(r, 2500)); // (their files are off git: without them nothing can come)
  if (existsSync(new URL("assets/game/trees2.glb.gz", WEB))) assert.ok(built > 1 && built < 20, `built again once they are in after all (${built})`);
  L.dispose(); const n = built; await new Promise((r) => wait(r, 700)); assert.equal(built, n, "not after it is gone");
}
{ // its code: lost at first, then there
  const { createStream } = await import("./stream.js"); codeDown = true; codeAsked = 0;
  K.configure({ fetch: async () => ({ ok: true, json: async () => ({ archive: { url: "u", dev_url: "u" }, classes: [] }) }), base: "http://x/", host: "localhost", search: "", load: async () => null });
  const S = createStream({ scene: new Group() }, { frame: { x: 8000, y: 8000 }, detail: false, cover: false }); S.update(8000, 8000, "walk");
  await new Promise((r) => wait(r, 200)); const n = codeAsked; assert.ok(n >= 1 && n <= 2, `asked for once, not on and on (${n} times in 4 s)`);
  codeDown = false; await new Promise((r) => wait(r, 700)); assert.ok(codeAsked > n && codeAsked < n + 3, `asked for again after a while (${codeAsked})`); S.dispose();
}
console.log("life_lost ok"); process.exit(0);
