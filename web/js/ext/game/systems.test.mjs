// node web/js/ext/game/systems.test.mjs — the world's systems seam (world.js, systems/<id>.js, registry.js): a new
// system is a file in systems/ (plus `python3 tools/registry.py`), never an edit to world.js. Checks that world.js walks
// the registry and names no system, that every hook a system can return is one world.js walks, that the systems keep
// the scene's build sequence, and that a fixture registered like a system is walked with the others.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { register, registered } from "./registry.js";

const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const world = src("./world.js");
const files = readdirSync(new URL("./systems/", import.meta.url)).filter((f) => f.endsWith(".js") && f !== "index.js");
// world.js loads the generated list and walks the registry; it imports no system by name
assert.match(world, /import "\.\/systems\/index\.js";/);
assert.match(world, /registered\("scene"\)/);
for (const f of files) assert.ok(!world.includes(`systems/${f}"`) || f === "country.js", `world.js names ${f}`); // (country.js: the terrainGeo re-export only)
// the hooks world.js walks (on("…")) cover every hook name a system returns or the docs list
const walked = new Set([...world.matchAll(/on\("(\w+)"\)/g)].map((m) => m[1]));
for (const h of ["update", "view", "relife", "draw", "setDay", "kitLife", "levels", "levelsOn", "lifeKinds", "lifeKindsAfter", "lodTier", "uploadAll", "dispose"]) assert.ok(walked.has(h), `world.js walks ${h}`);
const hooksOf = (t) => { // the names in a build's returned hooks object ("  return {" … "  };", or one line)
  const one = t.match(/^ {2}return \{ (\w+)[(:]/m), i = t.indexOf("\n  return {\n");
  return one ? [one[1]] : i < 0 ? [] : [...t.slice(i, t.indexOf("\n  };\n", i)).matchAll(/^ {4}(\w+)(?:\(|: )/gm)].map((m) => m[1]);
};
let nHooks = 0;
for (const f of files) for (const h of hooksOf(src(`./systems/${f}`))) { nHooks++; assert.ok(walked.has(h), `${f}: hook ${h} is not walked by world.js`); }
assert.ok(nHooks > 30, `${nHooks} hooks found`);

// the systems in the scene's build sequence (their order numbers reproduce the one-closure build's: RNG draws,
// scene.add and material creation order), every id once
await import("./world.js");
const ids = registered("scene").map((s) => s.id);
const SEQ = ["sky", "ground", "houses", "landmarks", "placement", "flora", "lamps", "kit", "clutter", "start", "traffic", "vessels", "interactables", "walkers", "animals", "signs", "gate", "country", "post"];
assert.deepEqual(ids.filter((i) => SEQ.includes(i)), SEQ); // (a new system goes anywhere among them)
assert.equal(new Set(ids).size, ids.length);
assert.equal(files.filter((f) => !f.startsWith("tile-")).length + 1, ids.length, "one system per file (+ world.js's gate; tile-*.js: the stream's tile systems)");
// a fixture registered as a file in systems/ would be: walked in its order among them, no shared file touched
register("scene", { id: "zz_fixture", order: 975, build: () => ({ update() {} }) });
const after = registered("scene").map((s) => s.id);
assert.ok(after.indexOf("signs") < after.indexOf("zz_fixture") && after.indexOf("zz_fixture") < after.indexOf("gate"));
console.log(`world systems ok: ${files.length} systems, ${walked.size} hooks walked`);
