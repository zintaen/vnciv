// node web/js/ext/game/world/gait.test.mjs
import assert from "node:assert/strict";
import { BoxGeometry, ShaderLib } from "../../../vendor/three/three.module.js";
import { mergeGeometries } from "../../../vendor/three/addons/utils/BufferGeometryUtils.js";
import { kitPatch } from "../assets.js";
import { gaitPatch, legsOf, stepGait } from "./gait.js";

const box = (w, h, d, x, y, z) => new BoxGeometry(w, h, d, 2, 6, 2).translate(x, y, z);
const leg = (x, z) => box(0.08, 0.6, 0.08, x, 0.3, z), body = box(0.4, 0.5, 1.2, 0, 0.8, 0), head = box(0.2, 0.25, 0.4, 0, 1.1, 0.8);
{ // four legs: each its own phase; the back stays put; the head has the neck's pivot
  const g = mergeGeometries([leg(0.15, -0.5), leg(-0.15, -0.5), leg(0.15, 0.5), leg(-0.15, 0.5), body, head]), G = legsOf(g), a = g.attributes.aLeg, p = g.attributes.position, ph = new Set();
  assert.ok(G.dip > 0.2 && G.dip <= 1.01 && G.four && G.leg > 0.5 && G.leg < 0.8);
  for (let i = 0; i < p.count; i++) { if (p.getY(i) < 0.01) { ph.add(a.getZ(i)); assert.ok(a.getW(i) > 0.99); } if (p.getY(i) > 1.04 && p.getZ(i) < 0.4) assert.equal(a.getW(i), 0); if (p.getZ(i) > 0.95) assert.equal(a.getZ(i), -1); }
  assert.equal(ph.size, 4);
}
assert.equal(legsOf(mergeGeometries([leg(0.15, -0.5), leg(-0.15, -0.5), leg(0.15, 0.5), body])), null, "three feet: rigid");
assert.equal(legsOf(box(0.4, 0.3, 1, 0, 0.15, 0)), null, "lying: rigid");
assert.ok(legsOf(mergeGeometries([leg(0.15, -0.5), leg(-0.15, -0.5), leg(0.15, 0.5), leg(-0.15, 0.5), body, box(0.05, 0.05, 0.2, 0, 0.03, -1)]))?.four, "a tail's tip on the ground is no foot");
{ // the planted foot does not slide: at mid stance leg × swing × rate = the body's speed
  const q = [0, 0, 0]; for (let i = 0; i < 200; i++) stepGait(q, 0.5, 0.7, 0.5, 1 / 60);
  const was = q[0]; stepGait(q, 0.5, 0.7, 0.5, 1 / 600); assert.ok(Math.abs((q[0] - was) * 600 * q[1] * 0.7 - 0.5) < 0.02);
  for (let i = 0; i < 300; i++) stepGait(q, 0, 0.7, 0.5, 1 / 60); assert.ok(q[1] < 0.01 && q[2] > 0.45, "standing: legs still, head down");
}
{ // a walking kit model's corners take no more attributes than a chip gives (16; with 17 the program does not link and nothing is drawn)
  const s = { uniforms: {}, defines: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }; kitPatch(s); gaitPatch(s);
  const own = [...s.vertexShader.matchAll(/^\s*attribute \w+ ([^;]+);/gm)].flatMap((m) => m[1].split(",").map((x) => x.trim()));
  assert.ok(own.includes("aGait") && own.includes("paintB")); // (three's: position, normal, color, uv, instanceColor, and instanceMatrix, which counts four)
  assert.ok(own.length + 5 + 4 <= 16, `${own.length + 9} attributes: ${own.join(" ")}`);
}
console.log("gait ok");
