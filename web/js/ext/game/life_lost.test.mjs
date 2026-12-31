// node web/js/ext/game/life_lost.test.mjs — the country's life while the line is down: its models' packs and its own code are asked for again after a while,
// not as fast as they fail (its code was read hundreds of times a second), and they come once the line is back; a square is built once, whenever its packs come.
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
{ // a wood: every model's pack fails at first. The square stands with the layer's plain trees and is never built again; once the packs are in after all its own trees are drawn into it and the plain ones go
  const G = 64, s = K.side(9), x = Math.floor(4298.8 / s), y = Math.floor(1841.8 / s), t = { z: 9, x, y, G, side: s, h: new Int16Array((G + 1) ** 2).fill(30), cls: new Uint8Array(G * G).fill(4), lines: [], houses: { x: [], y: [], size: [], angle: [] }, meta: { points: [] } };
  const near = [(x + 0.5) * s, (y + 0.5) * s], L = createLifeDraw({ eye: () => null, low: () => 1, root: new Group(), env, nowMs: () => Date.parse("2026-12-15T02:00:00Z"), frame: () => ({ x: 0, y: 0 }), base: () => 0, M: K.M_PER_UNIT, stats: {}, waterAt: () => false, elevAt: () => 0 });
  const g = new Group(), run = (it) => { for (let r; !(r = it.next()).done;); }, life = (() => { const it = L.tile(g, t, near, x * s, y * s, () => true, () => true); for (let r; ;) if ((r = it.next()).done) return r.value; })(), mid = (s / 2) * K.M_PER_UNIT, models = () => { let n = 0; g.traverse((m) => { if (m.userData.model) n += m.userData.base ? m.userData.base.length / 16 : m.count; }); return n; };
  assert.ok(life.late.length > 0 && !models(), "all of it waits"); const plain = life.plain(false, [mid, -mid], 0); assert.equal(plain, life.trees, "a plain tree by the player stands apart, to go later"); assert.equal(life.plain(false, [0, 0], 0), undefined, "one far off stays the tile's");
  const come = new Set(), bare = []; for (const q of life.late) L.come(q).then(() => { if (A.levelsIn(q.items.map((it) => it.model))) bare.push(q.pack); run(L.lay(g, q.items, life, x * s, y * s, [])); come.add(q.pack); });
  await new Promise((r) => wait(r, 700)); assert.equal(come.size, 0, "nothing is drawn while its packs do not come");
  down = false; await new Promise((r) => wait(r, 2500)); // (their files are off git: without them nothing can come)
  if (life.late.every((q) => existsSync(new URL(`assets/game/${q.pack}.glb.gz`, WEB)))) { assert.equal(come.size, life.late.length, "each is drawn once it is in after all"); assert.equal(models() >= life.late.reduce((n, q) => n + q.items.length, 0), true, "all its models are there"); assert.ok([...life.cells.values()].every((c) => c.kit.length && c.lv === -1));
    if (life.late.every((q) => [1, 2, 3].every((l) => existsSync(new URL(`assets/game/lod/${q.pack}-l${l}.glb.gz`, WEB))))) assert.deepEqual(bare, [], "with its coarser levels there: a wood without them drew 16 million triangles, with them 0.2"); }
  L.dispose();
}
{ // its code: lost at first, then there
  const { createStream } = await import("./stream.js"); codeDown = true; codeAsked = 0;
  K.configure({ fetch: async () => ({ ok: true, json: async () => ({ archive: { url: "u", dev_url: "u" }, classes: [] }) }), base: "http://x/", host: "localhost", search: "", load: async () => null });
  const S = createStream({ scene: new Group() }, { frame: { x: 8000, y: 8000 }, detail: false, cover: false }); S.update(8000, 8000, "walk");
  await new Promise((r) => wait(r, 200)); const n = codeAsked; assert.ok(n >= 1 && n <= 2, `asked for once, not on and on (${n} times in 4 s)`);
  codeDown = false; await new Promise((r) => wait(r, 700)); assert.ok(codeAsked > n && codeAsked < n + 3, `asked for again after a while (${codeAsked})`); S.dispose();
}
console.log("life_lost ok"); process.exit(0);
