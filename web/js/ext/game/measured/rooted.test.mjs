// node web/js/ext/game/measured/rooted.test.mjs: a measured street's posts and trees leave its meshes when felled and are drawn again as they stood
import assert from "node:assert/strict";
import { InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Box3 } from "../../../vendor/three/three.module.js";
import { occupancy } from "../world/place.js";
import { looseThings } from "./loose.js";
import { Mesh3 } from "./mesh.js";
import { instancedPosts, rootedThings } from "./rooted.js";
const m = new Mesh3(), bar = (x, y, h, id) => { m.tag(id); for (const [a, b] of [[-0.05, 0], [0, -0.05]]) m.quad([x + a, y + b, 1], [x - a, y - b, 1], [x - a, y - b, 1 + h], [x + a, y + b, 1 + h], [1, 1, 1]); };
bar(3, 4, 5, "lamp@7"); bar(3, 18, 5, "lamp@7/1"); bar(9, 9, 1.7, "tree@2"); // (two lamps at the same mark, either side; a stake)
const occ = occupancy(); occ.set("street-solids@x", [[3, 4, 0.2], [9, 9, 0.3]]);
{ const o = occupancy(); o.add("street", [[1, 1, 0.7, null, "cabinet"], [1.7, 1, 0.7, null, "cabinet"]]); for (const d of o.take(1, 1, 0.1, () => true)) o.add(d[3], [d]); assert.deepEqual(o.near(1, 1, 2).map((d) => d[4]), ["cabinet", "cabinet"], "the discs of one cabinet say so, also when felled and put back"); }
const mesh = new Mesh(m.build(), new MeshBasicMaterial()), st = { doc: { file: "x" } }, w = { sp: { occ } }, crown = new Mesh3(); crown.quad([-0.3, 0, 0], [0.3, 0, 0], [0.3, 0, 1], [-0.3, 0, 1], [1, 1, 1]);
const stood = new Matrix4().makeScale(9, 9, 9).setPosition(9, 1, -9); stood.elements[4] = 0.7; const both = [0, 1].map(() => new InstancedMesh(crown.build(), new MeshBasicMaterial(), 1)), row = [9, -9, stood.toArray(), "tree@2", 9], crowns = [[[row], both, null, st]]; let sorted = 0;
const R = rootedThings(w, crowns, looseThings(), () => sorted++); R.add(st, [{ id: "lamp@7", x: 3, y: 4, r: 0.1, name: "lamp" }], [{ id: "tree@2", x: 9, y: 9, z: 1 }], [mesh]);
const L = R.near(5, 5, 20); assert.deepEqual(L.map((o) => o.cls).sort(), ["post", "trunk"]); const [post, tree] = ["post", "trunk"].map((c) => { const o = L.find((q) => q.cls === c); return o.make(o); }), ix = mesh.geometry.index.array, was = ix.slice();
assert(Math.abs(post.size().max.y - 5) < 0.01 && Math.abs(post.stands()[0].y - 1) < 0.01, "its height, its foot");
post.fell(); const g = post.lift(); assert.equal(occ.near(3, 4, 0.5).length, 0, "its ground is free"); assert(Math.abs(new Box3().setFromObject(g).max.y - 5) < 0.02); assert.equal(ix.filter((v, i) => v !== was[i]).length > 0 && ix.slice(12, 24).join() === was.slice(12, 24).join(), true, "it alone is out of the street, not the one across");
post.back(); post.rise(); assert.deepEqual([...ix], [...was]); assert.equal(occ.near(3, 4, 0.5).length, 1);
tree.fell(); const t = tree.lift(); assert.equal(crowns[0][0].length, 0); assert.equal(t.children.length, 3, "its stake goes with it"); const [p, q] = tree.stands(); t.position.copy(p); t.quaternion.copy(q); t.updateMatrixWorld(true);
const M = new Matrix4(); t.children[0].getMatrixAt(0, M); M.premultiply(t.children[0].matrixWorld); assert(M.elements.every((v, i) => Math.abs(v - stood.elements[i]) < 1e-4), "drawn exactly where it stood, its lean too"); const b = new Box3().setFromObject(t.children[2]); assert(Math.abs(b.min.y - 1) < 0.01 && Math.abs(b.min.x - 8.95) < 0.02 && Math.abs(b.max.z + 8.95) < 0.02, JSON.stringify(b));
tree.back(); tree.rise(); assert.equal(crowns[0][0].length, 1); assert.equal(sorted, 2); assert.equal(occ.near(9, 9, 0.5).length, 1); R.drop(st); assert(!post.alive());
{ const a = new InstancedMesh(crown.build(), new MeshBasicMaterial(), 2), T = new Matrix4().makeRotationY(1).setPosition(2, 0, -3); a.setMatrixAt(0, T); a.setMatrixAt(1, T); const n = instancedPosts(w, [[2, 3], [50, 50]], [a], "lamp"), [o] = n(0, 0, 10); assert.equal(n(0, 0, 10).length, 1); o.make(o); o.lift(); a.getMatrixAt(0, M); assert.equal(M.elements[0], 0); assert(a.userData.gone.has(0)); o.back(); a.getMatrixAt(0, M); assert(M.elements.every((v, i) => Math.abs(v - T.elements[i]) < 1e-6)); }
console.log("rooted (measured): ok");
