// node web/js/ext/game/world/cloth.test.mjs
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.module.js";
import { AMP_MAX, blow, lift, newFlow, setWind, stepFlow, swayAttr } from "./cloth.js";
import { WIND } from "../assets.js";

{ // the weather's wind: from the north-east, 32 km/h → blows to the south-west (scene x east, z south), about a fresh breeze
  setWind({ ws: 32.4, wd: 45 }); blow(0); const d = WIND.uWindDir.value;
  assert.ok(d.x < -0.7 && d.y > 0.7, `${d.x} ${d.y}`); assert.ok(WIND.uWindStrength.value > 0.7 && WIND.uWindStrength.value < 1.5);
  setWind(null); blow(0); assert.ok(WIND.uWindStrength.value > 0.1 && WIND.uWindStrength.value < 0.45, "no weather: a light breeze");
}
{ // a garment never goes into the body, whatever the wind; it leaves it on the lee side
  let most = 0;
  for (let i = 0; i < 4000; i++) {
    const a = i * 0.7, e = Math.sin(i * 1.3) * 0.6, o = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], w = 0.08, f = [Math.sin(i) * 14, Math.sin(i * 2.7) * 4, Math.cos(i * 1.9) * 14];
    const m = lift(o.map((c) => c * w), f, i * 0.37, [Math.sin(i), Math.cos(i), 0.1]), away = m[0] * o[0] + m[1] * o[1] + m[2] * o[2];
    assert.ok(away > -1e-9, `${away}`); most = Math.max(most, Math.hypot(...m) / w);
  }
  assert.ok(most > 0.6 && most < AMP_MAX, `${most}`);
}
{ // speed: the flow comes from ahead; it lags, swings past zero after a stop, and settles
  const q = newFlow(); stepFlow(q, [0, 0, -6], 1 / 60); assert.ok(q.f[2] > -1, "it lags");
  for (let i = 0; i < 180; i++) stepFlow(q, [0, 0, -6], 1 / 60); assert.ok(Math.abs(q.f[2] + 6) < 0.05);
  let over = -9; for (let i = 0; i < 180; i++) { stepFlow(q, [0, 0, 0], 1 / 60); over = Math.max(over, q.f[2]); } assert.ok(over > 0.5 && Math.abs(q.f[2]) < 0.05, `${over}`);
  for (const dt of [0.001, 0.1, 5]) { for (let i = 0; i < 50; i++) stepFlow(q, [9, 0, 9], dt); assert.ok(q.f.every(Number.isFinite) && Math.abs(q.f[0]) < 20, "any frame rate"); }
}
{ // what hangs moves: the shirt's hem more than its chest, the trousers' waist and the skin not
  const J = { hips: [0, 0, 0], head: [0, 0.64, 0], upperarm_L: [0.2, 0.45, 0], hand_L: [0.2, 0, 0], thigh_L: [0.1, 0, 0], foot_L: [0.1, -0.9, 0], upperarm_R: [-0.2, 0.45, 0], hand_R: [-0.2, 0, 0], thigh_R: [-0.1, 0, 0], foot_R: [-0.1, -0.9, 0] }, names = ["hips", "shin_L", "head"];
  const V = [[0, -0.12, 0.12, 0, 2, 1], [0, 0.35, 0.12, 0, 2, 1], [0, 0, 0.1, 0, 2, 2], [0.1, -0.85, 0.06, 1, 2, 2], [0.1, -0.5, 0.06, 1, 2, 2], [0, 0.3, 0.1, 0, 1, 3], [0, 0.3, -0.15, 2, 3, 0], [0, 0.75, -0.1, 2, 3, 0]], g = new BufferGeometry(), col = (k, n) => new Float32Array(V.flatMap((v) => (n === 3 ? v.slice(0, 3) : [v[k]])));
  g.setAttribute("position", new BufferAttribute(col(0, 3), 3)); g.setAttribute("skinIndex", new BufferAttribute(new Float32Array(V.flatMap((v) => [v[3], 0, 0, 0])), 4)); g.setAttribute("skinWeight", new BufferAttribute(new Float32Array(V.flatMap(() => [1, 0, 0, 0])), 4));
  g.setAttribute("mat", new BufferAttribute(col(4, 1), 1)); g.setAttribute("tint", new BufferAttribute(col(5, 1), 1)); swayAttr(g, J, names);
  const s = (i) => Math.hypot(...[0, 1, 2].map((k) => g.attributes.sway.getComponent(i, k)));
  assert.ok(s(0) > 0.06 && s(1) < 0.02 && s(2) === 0, `${s(0)} ${s(1)} ${s(2)}`); assert.ok(s(3) > 0.02 && s(4) < 0.02 && s(5) === 0); assert.ok(s(6) > 0.1 && s(7) === 0);
}
console.log("cloth ok");
