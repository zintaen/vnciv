// A kit file whose model has several named parts loads as one model (docs/MODEL_STANDARD.md); a one-mesh node as ever.
// Run: node web/js/ext/game/parts.test.mjs
import assert from "node:assert/strict";
import * as A from "./assets.js";

/** A GLB of triangles: nodes [{name, extras, children, t: translation, tri: material index or null}]. */
function glb(nodes, materials) {
  const bin = Buffer.alloc(3 * (12 + 12) + 3 * 4 + 8), acc = (byteOffset, componentType, type, more = {}) => ({ bufferView: 0, byteOffset, componentType, count: 3, type, ...more });
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((x, i) => bin.writeFloatLE(x, i * 4)); [0, 0, 1, 0, 0, 1, 0, 0, 1].forEach((x, i) => bin.writeFloatLE(x, 36 + i * 4)); bin.fill(255, 72, 84); [0, 1, 2].forEach((x, i) => bin.writeUInt16LE(x, 84 + i * 2));
  const meshes = [], N = nodes.map(({ name, extras, children, t, tri }) => {
    const n = { name, ...(extras && { extras }), ...(children && { children }), ...(t && { translation: t }) };
    if (tri !== undefined) { n.mesh = meshes.length; meshes.push({ primitives: [].concat(tri).map((m) => ({ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, ...(m === null ? {} : { material: m }) })) }); }
    return n;
  });
  const kids = new Set(nodes.flatMap((n) => n.children || []));
  const json = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: N.map((_, i) => i).filter((i) => !kids.has(i)) }], nodes: N, meshes, ...(materials && { materials }), buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteLength: bin.length }],
    accessors: [acc(0, 5126, "VEC3", { min: [0, 0, 0], max: [1, 1, 0] }), acc(36, 5126, "VEC3"), acc(72, 5121, "VEC4", { normalized: true }), acc(84, 5123, "SCALAR")] }).replace(/[^\0-\x7f]/g, "?"));
  const j = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]), h = Buffer.alloc(20), b = Buffer.alloc(8);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + bin.length, 8); h.writeUInt32LE(j.length, 12); h.write("JSON", 16); b.writeUInt32LE(bin.length, 0); b.write("BIN\0", 4);
  const all = Buffer.concat([h, j, b, bin]); return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
const xs = (g) => { const p = g.attributes.position; return Array.from({ length: p.count }, (_, i) => p.getX(i)); };

{ // parts, one hung on another, beside a one-mesh model in the same file
  const P = await A.parsePack(glb([{ name: "gate", extras: { kg: 40 }, children: [1, 2] }, { name: "g_frame", extras: { part: "frame" }, tri: null }, { name: "g_leaf", extras: { part: "leaf", joint: "hinge" }, t: [2, 0, 0], tri: null, children: [3] }, { name: "g_knob", extras: { part: "knob" }, t: [5, 0, 0], tri: null }, { name: "stool", tri: null }]));
  assert.deepEqual([...P.keys()].sort(), ["gate", "stool"]);
  const g = P.get("gate");
  assert.deepEqual(xs(g), [0, 1, 0, 2, 3, 2, 7, 8, 7]);
  assert.deepEqual([...g.index.array], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(g.userData.parts, { frame: [[0, 3]], leaf: [[3, 6]], knob: [[6, 9]] });
  assert.equal(g.userData.kg, 40); assert.equal(g.userData._mats, undefined); assert.equal(g.groups.length, 0);
  assert.equal(P.get("stool").userData.parts, undefined); assert.deepEqual(xs(P.get("stool")), [0, 1, 0]);
}
{ // materials: each drawn once, however many parts wear it; a part of two materials keeps both and what hangs on it
  const g = (await A.parsePack(glb([{ name: "tree", children: [1, 2] }, { name: "t1", extras: { part: "trunk" }, tri: [0, 1], children: [3] }, { name: "t2", extras: { part: "crown" }, t: [2, 0, 0], tri: 1 }, { name: "t3", extras: { part: "bough" }, t: [4, 0, 0], tri: 0 }], [{ name: "bark" }, { name: "leaf" }]))).get("tree");
  assert.equal(g.userData._mats.length, 2); assert.deepEqual(g.groups.map((q) => q.count), [6, 6]); assert.equal(g.attributes.position.count, 12 - (g.userData.parts.trunk[0][1] === 3 ? 3 : 0));
  assert.deepEqual(Object.keys(g.userData.parts).sort(), ["bough", "crown", "trunk"]);
}
await assert.rejects(A.parsePack(glb([{ name: "x", children: [1, 2] }, { name: "a", extras: { part: "a" }, tri: 0 }, { name: "b", extras: { part: "b" }, tri: null }], [{ name: "m" }])), /some parts have a material/);
{ // without a named part every mesh node is a model of its own, as before
  assert.deepEqual([...(await A.parsePack(glb([{ name: "set", children: [1, 2] }, { name: "a", tri: null }, { name: "b", tri: null }]))).keys()], ["a", "b"]);
}
console.log("parts: ok");
