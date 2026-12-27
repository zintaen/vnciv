// node web/js/ext/game/systems/landmark_floor.test.mjs — the ground a tier-A model brings with it is stood on (systems/landmarks.js lowTops): at places round each of
// them the foot is where the model's own geometry is, seen from above.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../assets.js";
import { topOf } from "../geom.js";
import { deckLift } from "../landmarks.js";
import { largest, lowTops } from "./landmarks.js";

const WEB = new URL("../../../../", import.meta.url), file = (u) => readFileSync(fileURLToPath(u));
A.configure({ base: WEB.href, fetch: async (u) => { try { const b = file(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } catch { return { ok: false, status: 404 }; } } });
const kit = JSON.parse(file(new URL("assets/game/kit.json", WEB))); let models = 0, on = 0, off = 0; await A.initKit?.();
for (const [name, a] of Object.entries(kit.assets)) {
  if (!a.landmark || a.lod) continue; await A.loadPack(a.pack); const g = A.getAsset(name)?.geometry; if (!g) continue; models++;
  const p = g.attributes.position, position = Array.from({ length: p.count * 3 }, (_, i) => [p.getX(i / 3 | 0), p.getY(i / 3 | 0), p.getZ(i / 3 | 0)][i % 3]), all = topOf([{ position, index: g.index.array }], 4), lift = deckLift([{ asset: name, x: 0, y: 0 }], () => a), low = topOf([lowTops(g, { x: 0, y: 0, g: 0 }, lift)], 4); let mine = 0, bad = 0;
  for (let x = -a.size[0] / 2; x < a.size[0] / 2; x += 1.7) for (let y = -a.size[2] / 2; y < a.size[2] / 2; y += 1.7) { const h = all(x, y), d = lift?.(x, y) || 0; if (h > d + 0.6 || h < d + 0.02 || (lift && !d)) continue; mine++; if (!(Math.abs(low(x, y) - h) < 0.02)) bad++; }
  on += mine; off += bad; if (process.env.ALL) console.log(name, mine, bad, low(36, 0));
}
// what comes before the first picture: in view, the largest first, three at most, nothing tiny
assert.deepEqual(largest([["far", 5, 0, 400], ["near", 5, 10, 60], ["behind", 50, 0, -90], ["big", 60, 0, 300], ["under", 40, 0, -5]], 0, 1).map((o) => o[0]), ["under", "big", "near"]); assert.equal(largest(Array.from({ length: 9 }, (_, i) => [i, 9, 0, 50 + i]), 0, 1).length, 3); assert.equal(largest(Array.from({ length: 9 }, (_, i) => [i, 9, 0, 50 + i]), 0, 1, (i) => i < 2).length, 5);
assert.ok(models > 5 && on > 500, `${models} models, ${on} places`); assert.ok(off < 0.02 * on, `${off} of ${on} places over 2 cm off`);
console.log(`landmark floors ok: ${models} models, ${on} places on their own paving, ${off} over 2 cm off`);
