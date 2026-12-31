// node web/js/ext/game/world/knock.test.mjs
import assert from "node:assert/strict";
import { BoxGeometry, BufferAttribute, Mesh, MeshBasicMaterial } from "../../../vendor/three/three.module.js";
import { mergeGeometries } from "../../../vendor/three/addons/utils/BufferGeometryUtils.js";
import { readFileSync } from "node:fs";
import { pieces, setClay, shatters, throwThing, THINGS } from "./knock.js";
import { FRONT_BODY } from "./place.js";

const box = (w, h, d, x, y, z, tint = 0) => { const g = new BoxGeometry(w, h, d).translate(x, y, z); g.clearGroups(); g.setAttribute("tint", new BufferAttribute(new Float32Array(24).fill(tint), 1)); return g; };
assert.equal(shatters("pot_plant", 20), false, "nothing known of clay: it falls over"); setClay(JSON.parse(readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))));
for (const k in THINGS) if (THINGS[k].clay) assert.ok(!shatters(k, 3) && shatters(k, 4.5), k); else assert.ok(!shatters(k, 50), k);
const tris = (g) => g.index.count / 3;
for (const k in THINGS) assert.ok(THINGS[k].post || FRONT_BODY[k], `${k} has a body on the ground`);
{ // a table and two stools apart from it: three pieces, every triangle in one of them
  const g = mergeGeometries([box(0.6, 0.05, 0.6, 0, 0.5, 0), box(0.1, 0.5, 0.1, 0, 0.23, 0), box(0.3, 0.4, 0.3, 0.8, 0.2, 0), box(0.3, 0.4, 0.3, -0.8, 0.2, 0)]), p = pieces("stools_set", g);
  assert.equal(p.length, 3); assert.equal(p.reduce((n, q) => n + tris(q.geometry), 0), tris(g));
}
{ // a pot struck hard is shards; the plant falls out; put back once its last piece is gone
  const g = mergeGeometries([box(0.4, 0.4, 0.4, 0, 0.2, 0, 1), box(0.3, 0.5, 0.3, 0, 0.65, 0)]), got = []; let bursts = 0, back = 0, later = 0;
  const deb = { add: (o) => got.push(o), burst: () => bursts++, later: () => later++ }, t = () => ({ name: "pot_plant", x: 1, y: 0, z: 2, yaw: 0, g, mesh: (q) => new Mesh(q, new MeshBasicMaterial()), back: () => back++ });
  throwThing(deb, t(), 8, 0); assert.ok(got.length === 1 && bursts === 2 && got[0].v.x > 2);
  got[0].back(); assert.equal(back, 1);
  got.length = 0; throwThing(deb, t(), 2.5, 0); assert.equal(got.length, 2, "gently: the pot stays whole");
}
console.log("knock ok");
