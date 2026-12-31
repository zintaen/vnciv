// The vehicles of the streets (all that web/js/ext/street/fleet.js names) as they are seen from a few steps off: the very model, node for node, its
// surfaces with fewer triangles as long as none of them moves by more than a few millimetres, for vehicles_catalog.js.
//   npm i --prefix X meshoptimizer; MESHOPT=X/node_modules/meshoptimizer node tools/compose/street.mjs [id …]
// Writes web/assets/game/vehicles/st/<id>.glb.gz, a speck in place of each picture; then its pictures at half size: tools/ktx2_twins.py vehicles/st/.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../.."), DIR = join(ROOT, "web/assets/game/vehicles");
const { MeshoptSimplifier: S } = await import(`file://${process.env.MESHOPT || join(ROOT, "node_modules/meshoptimizer")}/meshopt_simplifier.js`);
await S.ready;
const TYPE = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const SPECK = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNoaGj4DwAFhAKAjM1mJgAAAABJRU5ErkJggg==", "base64"); // (one grey texel)
const OFF = { bike: 0.0025, car: 0.004 }; // m a surface may move: under a pixel from 3 m on (two wheels), from 6 m on

/** One mesh, its scale (m a step), at most `off` metres from itself: → {index, keep: the vertices left in their new order}. */
function reduce(P, N, UV, C, index, off) {
  const n = P.length / 3, A = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) { A.set(N.subarray(i * 3, i * 3 + 3), i * 8); if (UV) A.set(UV.subarray(i * 2, i * 2 + 2), i * 8 + 3); A.set(C.subarray(i * 3, i * 3 + 3), i * 8 + 5); }
  const w = off * 2.5; // (a normal turned right round, or a colour gone from black to white, weighs as much as moving 2.5 times the limit)
  const [R] = S.simplifyWithAttributes(index, P, 3, A, 8, [w, w, w, UV ? 1.5 : 0, UV ? 1.5 : 0, w, w, w], null, 0, off, ["ErrorAbsolute", "Prune"]);
  const at = new Map(), out = new Uint32Array(R.length);
  R.forEach((v, i) => { if (!at.has(v)) at.set(v, at.size); out[i] = at.get(v); });
  return { index: out, keep: [...at.keys()] };
}

export function light(raw, off) {
  const b = gunzipSync(raw), len = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + len)), bin = b.subarray(28 + len), stat = { from: 0, to: 0 };
  const read = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = TYPE[a.componentType], k = SIZE[a.type], step = v.byteStride || k * T.BYTES_PER_ELEMENT, at = (v.byteOffset || 0) + (a.byteOffset || 0), top = { 5120: 127, 5121: 255, 5123: 65535 }[a.componentType];
    const out = new Float32Array(a.count * k), D = new DataView(bin.buffer, bin.byteOffset), get = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[a.componentType];
    for (let i = 0; i < a.count; i++) for (let j = 0; j < k; j++) out[i * k + j] = D[get](at + i * step + j * T.BYTES_PER_ELEMENT, true) / (a.normalized ? top : 1);
    return { out, k, step, at, a }; };
  const parts = []; let size = 0;
  const views = [], accessors = [], put = (buf, extra) => { const o = size; parts.push(buf, Buffer.alloc(-buf.length & 7)); size += buf.length + (-buf.length & 7); views.push({ buffer: 0, byteOffset: o, byteLength: buf.length, ...extra }); return views.length - 1; };
  for (const node of g.nodes) {
    if (node.mesh == null) continue;
    for (const p of g.meshes[node.mesh].primitives) {
      const q = read(p.attributes.POSITION), s = node.scale || [1, 1, 1], P = q.out.map((x, i) => x * s[i % 3]), N = read(p.attributes.NORMAL).out, C4 = read(p.attributes.COLOR_0), C = new Float32Array(q.a.count * 3).map((_, i) => C4.out[Math.floor(i / 3) * C4.k + (i % 3)]);
      const index = Uint32Array.from(read(p.indices).out), r = reduce(P, N, p.attributes.TEXCOORD_0 != null ? read(p.attributes.TEXCOORD_0).out : null, C, index, off);
      stat.from += index.length / 3; stat.to += r.index.length / 3;
      for (const [name, i] of Object.entries(p.attributes)) { // (the bytes as they are, only of the vertices left)
        const { step, at, a, k } = read(i), T = TYPE[a.componentType], w = k * T.BYTES_PER_ELEMENT, out = Buffer.alloc(r.keep.length * step);
        r.keep.forEach((v, j) => bin.copy(out, j * step, at + v * step, at + v * step + w));
        const acc = { ...a, bufferView: put(out, { byteStride: step, target: 34962 }), count: r.keep.length }; delete acc.byteOffset;
        if (name === "POSITION") { acc.min = [1e9, 1e9, 1e9]; acc.max = [-1e9, -1e9, -1e9]; for (const v of r.keep) for (let j = 0; j < 3; j++) { acc.min[j] = Math.min(acc.min[j], q.out[v * 3 + j]); acc.max[j] = Math.max(acc.max[j], q.out[v * 3 + j]); } }
        p.attributes[name] = accessors.push(acc) - 1;
      }
      const wide = r.keep.length > 65535, I = wide ? r.index : Uint16Array.from(r.index);
      p.indices = accessors.push({ bufferView: put(Buffer.from(I.buffer), { target: 34963 }), componentType: wide ? 5125 : 5123, count: I.length, type: "SCALAR" }) - 1;
    }
  }
  for (const im of g.images || []) { im.bufferView = put(SPECK); im.mimeType = "image/png"; }
  Object.assign(g, { bufferViews: views, accessors, buffers: [{ byteLength: size }] });
  let j = Buffer.from(JSON.stringify(g)); j = Buffer.concat([j, Buffer.alloc(-j.length & 3, " ")]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8); head.write("glTF"); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + j.length + size, 8); head.writeUInt32LE(j.length, 12); head.write("JSON", 16); mid.writeUInt32LE(size); mid.write("BIN\0", 4);
  return [gzipSync(Buffer.concat([head, j, mid, ...parts]), { level: 9 }), stat];
}

const man = JSON.parse(readFileSync(join(DIR, "manifest.json"))).vehicles, only = process.argv.slice(2);
mkdirSync(join(DIR, "st"), { recursive: true });
const streets = new Set(readFileSync(join(ROOT, "web/js/ext/street/fleet.js"), "utf8").match(/\w+/g));
for (const id of only.length ? only : Object.keys(man).filter((k) => streets.has(k)).sort()) {
  const [out, n] = light(readFileSync(join(DIR, man[id].file)), OFF[/moto|bicycle/.test(man[id].category) ? "bike" : "car"]);
  writeFileSync(join(DIR, `st/${id}.glb.gz`), out);
  console.log(id, n.from, "→", n.to, "triangles,", Math.round(out.length / 1000), "kB");
}
