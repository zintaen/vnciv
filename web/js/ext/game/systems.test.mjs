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

// M4-B: vfx system builds incense smoke, flags/bunting, and Hội An night lanterns cleanly & disposes all resources
{
  const { Scene } = await import("../../vendor/three/three.module.js");
  const vfxDef = registered("scene").find((s) => s.id === "vfx");
  assert.ok(vfxDef, "vfx system registered");
  const sc = new Scene();
  const hooks = vfxDef.build({
    C: {
      lmRows: [
        { asset: "pagoda_small", name: "Chùa Một Cột", x: 10, y: 12 },
        { asset: "dinh_hall", name: "Đình làng", x: 50, y: -20 },
        { asset: "lma_chuacau", name: "Chùa Cầu Hội An", wd: "Q5965459", x: -30, y: 40 },
      ],
      places: [],
    },
    bgeo: { kit: [{ ax: -34, ay: 38, bx: -26, by: 38, g: 0, h: 4.5, asset: "house_phoco" }] },
    ground: () => 0,
    scene: sc,
  });
  assert.ok(sc.children.length >= 4, `vfx should add smoke, flags, poles, and lanterns (got ${sc.children.length})`);
  hooks.setDay({ lit: 1 });
  hooks.dispose();
  assert.equal(sc.children.length, 0, "vfx.dispose() removes all added meshes");
}
console.log(`world systems ok: ${files.length} systems, ${walked.size} hooks walked`);
{ // three hens of one house never walk into one another, at any second of the day (a hen is 0.6 m across)
  const { flock } = await import("./systems/animals.js"), { STROLL, animalAt } = await import("./logic.js"), S = STROLL.chicken;
  for (const rad of [0.5, 1.49]) for (const w of [0.2, -0.2]) { const F = flock(0, 0, rad, w, 1, 5); let d = Infinity; for (let t = 0; t < 86400; t += 0.73) { const p = F.map((o) => [...animalAt(o, t, ...S)]); for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) d = Math.min(d, Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1])); } assert.ok(d > 1.1, `${rad} ${w}: ${d.toFixed(2)} m`); }
}
{ // the spot before a house, whichever way round its outline is written: on the street's side, off its carriageway
  const { before } = await import("./systems/animals.js"), road = (x, y) => Math.abs(y + 10), sq = [40, 0, 0, 0, 8, 0, 8, 6, 0, 6], back = [40, 0, 0, 6, 8, 6, 8, 0, 0, 0];
  for (const r of [sq, back]) assert.deepEqual(before(r, road), [4, -1.6]);
  assert.equal(before(sq, () => 60), null, "no street near: none");
{ // a boat tied up stops at the house that stands over the water, not in it (Rạch Giá)
  const { planMoored } = await import("./systems/vessels.js"), { pathOf } = await import("./logic.js"), wet = (x) => Math.abs(x) < 20, hit = (x, y, r) => x + r > 10, out = planMoored([{ p: pathOf([0, 0, 0, 0, 300], 1) }], wet, hit);
  assert.ok(out.length && out.every((b) => !hit(b.x, b.y, 0.8) && wet(b.x)), JSON.stringify(out)); assert.ok(planMoored([{ p: pathOf([0, 0, 0, 0, 300], 1) }], wet).some((b) => hit(b.x, b.y, 0.8)), "without the houses it lay in one");
}
}
