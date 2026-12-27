// node web/js/ext/game/normals.test.mjs — the GLBs keep true normals under a node with an uneven (dequantizing) scale:
// what each loader hands the renderer must shade with those same normals, not with ones the scale has bent.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { Matrix3, Vector3 } from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { parsePack } from "./assets.js";
import { trueNormals } from "./vehicles_catalog.js";
import { ribbons } from "./geom.js";
import { geo } from "./world/materials.js";

const raw = gunzipSync(readFileSync(new URL("../../../assets/game/animals.glb.gz", import.meta.url)));
const buf = () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const parse = async () => {
  const loader = new GLTFLoader();
  loader.register(() => ({ name: "SkipTex", loadTexture: () => Promise.resolve(null) }));
  return loader.parseAsync(buf(), "");
};
const meshes = (scene) => { const out = []; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
const a = new Vector3(), b = new Vector3();
const src = meshes((await parse()).scene), fixed = await parse();
const worst = (list) => list.reduce((w, o, k) => { // the smallest cosine between the shown normal and the stored one
  const nm = new Matrix3().getNormalMatrix(o.matrixWorld), n = o.geometry.attributes.normal, t = src[k].geometry.attributes.normal;
  for (let i = 0; i < n.count; i += 7) w = Math.min(w, a.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().dot(b.fromBufferAttribute(t, i).normalize()));
  return w;
}, 1);
assert.ok(worst(meshes(fixed.scene)) < 0.9, "the pack has nodes that would bend the normals");
trueNormals(fixed.scene);
trueNormals(fixed.scene.clone(false)); // (nothing below: no error)
assert.ok(worst(meshes(fixed.scene)) > 0.999, "vehicles and characters: shown = stored");

const kit = await parsePack(buf());
let n = 0;
for (const o of src) {
  const g = kit.get(o.name) || kit.get(o.parent?.name);
  if (!g || g.attributes.normal.count !== o.geometry.attributes.normal.count) continue;
  const got = g.attributes.normal, t = o.geometry.attributes.normal;
  for (let i = 0; i < got.count; i += 7) assert.ok(a.fromBufferAttribute(got, i).normalize().dot(b.fromBufferAttribute(t, i).normalize()) > 0.999, `${o.name}: kit normal ${i}`);
  n++;
}
assert.ok(n > 0, "kit assets compared");
// a kerb: its top looks up, its upright faces away from the road (all looked up: a kerb turned from the sun was lit like the road)
const road = geo(ribbons([[2, 0, 0, 50, 0]], () => ({ w: 8.7, c: "#888888", lift: 0.1, sides: { w: 14, lift: 0.2, d: 0.5, c: "#999999" } }))), rn = road.attributes.normal, rp = road.attributes.position;
for (let i = 0; i < rn.count; i++) assert.deepEqual([rn.getX(i), rn.getY(i), rn.getZ(i)].map((v) => Math.round(v) + 0), i < 4 ? [0, 1, 0] : [0, 0, Math.sign(rp.getZ(i))], `kerb corner ${i}`);
console.log(`normals ok: ${src.length} meshes, ${n} kit assets`);
