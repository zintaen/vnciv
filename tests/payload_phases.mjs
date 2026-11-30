// node tests/payload_phases.mjs → JSON: what the role-play mode fetches in each phase of a scene visit, per device,
// asked of the loaders themselves (assets.js, chars.js, world/materials.js) with a recording fetch, so
// tests/test_payload_budget.py counts exactly what the game downloads:
//   first      before the scene's first frame: assets.js scenePlan(...).first (as mode.js enter), the people's base
//              files and the largest player LOD0 + hair, the people's texture tier ("m" real / "s" clean);
//   late       right after it: the LATE packs, the world's detail textures (world/materials.js detailFiles), the
//              landmark detail atlas when a tier-A model is drawn;
//   landmarks  the tier-A models at the levels world.js lmLod fetches for a camera standing at the worst spot of the
//              scene (a 100 m grid; moving, it also prefetches the next finer level, landmarks.js LM_PREFETCH, and keeps
//              what it fetched: that is the lazy, cumulative part), not every model at LOD0;
//   levels     the coarser kit levels (L1–L3) of the packs above, every one (any can come into view);
//   people     every character's LOD0 + hair (the crowd streams them on approach) and, desktop real, the face tier.
// Paths are relative to web/. Devices: desktop (real tier, 1080 px view, not lite) and phone (clean tier, lite, 740 px).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WEB = new URL("../web/", import.meta.url);
const A = await import(new URL("js/ext/game/assets.js", WEB));
const C = await import(new URL("js/ext/game/chars.js", WEB));
const LM = await import(new URL("js/ext/game/landmarks.js", WEB));
const { lodLevel } = await import(new URL("js/ext/game/look/lod.js", WEB));
const { detailFiles } = await import(new URL("js/ext/game/world/materials.js", WEB));

let got = new Set();
const env = {
  base: WEB.href,
  fetch: async (u) => {
    got.add(u.slice(WEB.href.length));
    try { const b = readFileSync(fileURLToPath(u)); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    catch { return { ok: false, status: 404 }; }
  },
};
const take = () => { const s = [...got].sort(); got = new Set(); return s; };
const warn = console.warn; console.warn = () => {};
const reg = JSON.parse(readFileSync(fileURLToPath(new URL("data/game/landmarks.json", WEB))));
const kit = JSON.parse(readFileSync(fileURLToPath(new URL("assets/game/kit.json", WEB))));
const html = readFileSync(fileURLToPath(new URL("index.html", WEB)), "utf8");
const csp = html.match(/Content-Security-Policy" content="([^"]*)/)?.[1] || "";
const ktx = !csp || (/wasm-unsafe-eval/.test(csp) && /worker-src[^;]*blob:/.test(csp)); // (world/materials.js loadTextures' test)
const DEV = { desktop: { lite: false, tier: "real", viewH: 1080, tex: "m" }, phone: { lite: true, tier: "clean", viewH: 740, tex: "s" } };
const fovY = (50 * Math.PI) / 180; // world.js camera

async function people(dev) { // the base files + the largest player (any look) — and, apart, every character
  let first = [], all = [];
  const ids = Object.keys(JSON.parse(readFileSync(fileURLToPath(new URL("assets/game/chars/chars.json", WEB)))).characters);
  const size = (l) => l.reduce((s, p) => s + readFileSync(fileURLToPath(new URL(p, WEB))).length, 0);
  for (const id of ids) {
    C.configure(env); got = new Set();
    await C.loadChars(); await C.loadChar(id);
    const tf = await C.texFiles(DEV[dev].tex), f = [...take(), ...tf.map((p) => `assets/game/${p}`)];
    if (size(f) > size(first)) first = f;
  }
  C.configure(env); got = new Set();
  await C.loadChars(); for (const id of ids) await C.loadChar(id);
  all = take();
  if (dev === "desktop") all.push(`assets/game/chars/${JSON.parse(readFileSync(fileURLToPath(new URL("assets/game/chars/chars.json", WEB)))).files.faces.file}`, ...(await C.texFiles("f")).map((p) => `assets/game/${p}`));
  return { first, all };
}

const out = {};
for (const dev of Object.keys(DEV)) {
  const D = DEV[dev], P = await people(dev);
  for (const scene of Object.keys(kit.scenes)) {
    A.configure(env); A.setLite(D.lite); got = new Set();
    const rows = reg.landmarks.filter((r) => r.scene === scene && r.tier !== "C");
    const plan = await A.scenePlan(scene, LM.buildModels(rows));
    await A.loadKit(plan.first);
    const anyLm = plan.first.some((p) => p.startsWith("lma-"));
    const first = [...take(), ...P.first, ...(anyLm ? ["assets/game/tex/lm_detail_albedo.webp", "assets/game/tex/lm_detail_normal.webp"] : [])];
    await A.loadKit(plan.late);
    const late = [...take(), ...detailFiles(dev === "phone", ktx).map(([, , f]) => `assets/game/tex/${f}`), ...(ktx ? ["assets/game/basis/basis_transcoder.js", "assets/game/basis/basis_transcoder.wasm"] : [])];
    // tier-A models: the levels lmLod asks for from the worst spot (most bytes) of a 100 m grid over the scene
    await A.lodTable();
    const places = [...rows.filter((r) => r.asset && kit.assets[r.asset]).map((r) => [r.asset, r.x, r.y]), ...A.kitPlaces(scene).map(([n, a]) => [n, a.place.x, a.place.y])];
    const fileOf = (n, l) => { const e = A.lodFull(n)?.lods.find((x) => x.level === l); return e ? e.file : kit.packs[kit.assets[n].pack].file; };
    const bytes = (f) => readFileSync(fileURLToPath(new URL(`assets/game/${f}`, WEB))).length;
    let worst = [], wb = -1;
    for (let x = -1500; x <= 1500; x += 100) for (let y = -1500; y <= 1500; y += 100) {
      const want = new Set();
      for (const [n, px, py] of places) {
        const F = A.lodFull(n) || { radius: 1, lods: [{ level: 0 }] }, d = Math.hypot(px - x, py - y);
        want.add(`${n}|${lodLevel(F, { dist: d, fovY, viewH: D.viewH, tier: D.tier }).level}`);
      }
      const b = [...want].reduce((s, k) => { const [n, l] = k.split("|"); return s + bytes(fileOf(n, +l)); }, 0);
      if (b > wb) { wb = b; worst = [...want]; }
    }
    for (const k of worst) { const [n, l] = k.split("|"); if (+l) A.needLevel(n, +l); else await A.loadPack(A.packOf(n)); }
    await A.levelsIdle();
    const landmarks = [...take(), ...(anyLm ? [] : ["assets/game/tex/lm_detail_albedo.webp", "assets/game/tex/lm_detail_normal.webp"])];
    for (const p of [...plan.first, ...plan.late]) for (const n of kit.packs[p].assets) for (const l of A.levelsOf(n)) A.needLevel(n, l);
    await A.levelsIdle();
    const levels = take();
    (out[scene] ||= {})[dev] = { first, late, landmarks, levels, people: P.all };
  }
}
console.warn = warn;
console.log(JSON.stringify(out));
