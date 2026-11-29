// node web/js/ext/game/chars.test.mjs — loads the G5a characters and drivable vehicles headless through chars.js
// (GLTFLoader + gunzip) and checks: files vs chars.json and the budget, every character × clip, feet planted (no
// floating, no sinking, no sliding at the clip's speed), seated poses on the vehicles' seats / pegs / grips / steering
// wheels, wheels on the ground and spinning, baked poses and the crowd tiers.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Group, Vector3 } from "../../vendor/three/three.module.js";
import * as C from "./chars.js";

const WEB = new URL("../../../", import.meta.url);
const file = (u) => readFileSync(fileURLToPath(u));
let flaky = true; // review fix: the first load fails (a dropped connection); the next call loads again
C.configure({
  base: WEB.href,
  fetch: async (u) => {
    if (flaky && /\.glb\.gz$/.test(String(u))) return { ok: false, status: 503 };
    try { const b = file(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    catch { return { ok: false, status: 404 }; }
  },
});
const man = JSON.parse(file(new URL("assets/game/chars/chars.json", WEB)));

// files and budget (≤ 1.5 MB for the whole set)
let total = 0;
for (const [k, f] of Object.entries(man.files)) {
  const gz = file(new URL(`assets/game/chars/${f.file}`, WEB));
  assert.equal(gz.length, f.bytes, `${k} bytes`);
  const glb = gunzipSync(gz);
  assert.equal(glb.length, f.glb_bytes);
  assert.equal(glb.readUInt32LE(0), 0x46546c67);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  assert.deepEqual(json.extensionsRequired, ["KHR_mesh_quantization"]);
  assert.ok(!json.images && !json.textures, "no textures");
  total += gz.length;
}
assert.equal(total, man.total_bytes);
assert.ok(total <= 1.5e6, `chars ${total} B > 1.5 MB`);

assert.equal(await C.loadChars(), null, "a failed load resolves to null");
flaky = false;
const L = await C.loadChars();
assert.ok(L, "loaded on the next call (not disabled until a reload)");
// painted geometries are shared per (template, paints): making figures and vehicles again adds none (no GPU leak)
{
  const vid = C.vehicleIds()[0], cid = C.charIds()[0];
  C.vehicle(vid, { paint: "#c0392b" }).dispose(); C.character(cid, { paints: ["#c0392b", "#2f3a4f"] }).dispose();
  const n = C.paintedCount();
  for (let i = 0; i < 20; i++) { C.vehicle(vid, { paint: "#c0392b" }).dispose(); C.character(cid, { paints: ["#c0392b", "#2f3a4f"] }).dispose(); }
  assert.equal(C.paintedCount(), n, "no new painted geometry per figure");
}
assert.deepEqual(C.charIds().sort(), Object.keys(man.characters).sort());
assert.deepEqual(C.vehicleIds().sort(), Object.keys(man.vehicles).sort());
assert.deepEqual(C.clipNames().sort(), Object.keys(man.clips).sort());

const _v = new Vector3();
/** world positions of the vertices following `bone` (applyBoneTransform answers in the mesh's own space) */
function boneVerts(c, bone) {
  const m = c.mesh, si = m.geometry.attributes.skinIndex, pos = m.geometry.attributes.position, j = m.skeleton.bones.findIndex((b) => b.name === bone);
  const out = [];
  for (let i = 0; i < si.count; i++) if (si.getX(i) === j) out.push(m.applyBoneTransform(i, _v.fromBufferAttribute(pos, i)).clone().applyMatrix4(m.matrixWorld));
  return out;
}
const minY = (vs) => Math.min(...vs.map((v) => v.y));
const boneW = (c, name) => c.object.getObjectByName(name).getWorldPosition(new Vector3());
function pose(c, name, t) { c.play(name, 0); c.mixer.setTime(t); c.object.updateMatrixWorld(true); }

// every character × clip; feet on the ground for the standing ones
const N = 48;
let checked = 0;
for (const id of C.charIds()) {
  const spec = man.characters[id], s = spec.scale, c = C.character(id);
  assert.ok(c.mesh.isSkinnedMesh, `${id} skinned`);
  assert.equal(c.mesh.skeleton.bones.length, man.bones.length);
  const g = c.mesh.geometry;
  assert.equal(g.attributes.position.count, spec.verts, `${id} verts`);
  assert.equal(g.index.count / 3, spec.tris, `${id} tris`);
  for (const [name, clip] of Object.entries(man.clips)) {
    if (clip.ground !== "feet" || C.clipFor(id, name) !== name) continue; // (an alias is checked under its own name)
    const eps = 0.015 * s, rows = [];
    for (let k = 0; k < N; k++) {
      const t = (k / N) * clip.duration;
      pose(c, name, t);
      rows.push({ t, L: minY(boneVerts(c, "foot_L")), R: minY(boneVerts(c, "foot_R")), zL: boneW(c, "foot_L").z, zR: boneW(c, "foot_R").z });
    }
    let air = 0;
    for (const r of rows) {
      assert.ok(Math.min(r.L, r.R) > -eps, `${id}/${name} t=${r.t.toFixed(2)}: a foot sinks (${Math.min(r.L, r.R).toFixed(3)})`);
      if (Math.min(r.L, r.R) > eps) air++;
    }
    if (clip.flight) assert.ok(air / N <= 0.3, `${id}/${name}: airborne ${air}/${N}`);
    else assert.equal(air, 0, `${id}/${name}: floating (${air}/${N} frames with no foot on the ground)`);
    if (clip.speed) { // stance: a grounded foot moves back at the clip's speed (× scale) — fixed in the world
      const v = clip.speed * s, dt = clip.duration / N;
      for (const f of ["L", "R"]) for (let k = 0; k < N; k++) {
        const a = rows[k], b = rows[(k + 1) % N];
        if (a[f] > 0.003 * s || b[f] > 0.003 * s) continue; // both frames flat on the ground (not lifting off)
        const slip = b[`z${f}`] - a[`z${f}`] + v * dt;
        assert.ok(Math.abs(slip) < 0.004 * s + v * dt * 0.08, `${id}/${name} foot ${f} slides ${slip.toFixed(4)} m at t=${a.t.toFixed(2)}`);
      }
    }
    checked++;
  }
  // the mapped clips exist and props follow them
  for (const n of ["idle", "walk", "run"]) assert.ok(man.clips[C.clipFor(id, n)], `${id} ${n}`);
  c.play("farm"); assert.ok(c.propObjs.get("prop_hoe")?.visible, "hoe in farm");
  c.play("talk"); assert.ok(!c.propObjs.get("prop_hoe").visible, "hoe hidden");
  c.dispose();
}
// gait choice and timeScale
{
  const g0 = C.gaitClip("man", 0), g1 = C.gaitClip("man", 1.0), g2 = C.gaitClip("man", 3.6), ge = C.gaitClip("elder", 0.43), gc = C.gaitClip("child", 0.72);
  assert.equal(g0.name, "idle"); assert.equal(g1.name, "walk"); assert.equal(g1.timeScale, 1);
  assert.equal(g2.name, "run"); assert.ok(Math.abs(g2.timeScale - 1.2) < 1e-9);
  assert.equal(ge.name, "walk_old"); assert.ok(Math.abs(ge.timeScale - 1) < 1e-9);
  assert.equal(gc.name, "walk"); assert.ok(Math.abs(gc.timeScale - 1) < 1e-9, "child: speed scaled by 0.72");
}

// seated: sit on the kit stool, ride the bikes, drive / ride along in the cars
{
  const c = C.character("woman");
  for (let k = 0; k < 10; k++) {
    pose(c, "sit", (k / 10) * man.clips.sit.duration);
    const hips = boneW(c, "hips");
    assert.ok(Math.abs(hips.y - (man.layouts.stool + 0.1)) < 1e-3, "hips over the stool");
    assert.ok(Math.abs(Math.min(minY(boneVerts(c, "foot_L")), minY(boneVerts(c, "foot_R")))) < 0.015, "sitting feet on the ground");
  }
  c.dispose();
}
for (const [vid, vs] of Object.entries(man.vehicles)) {
  const v = C.vehicle(vid), world = new Group();
  world.add(v.object);
  // wheels touch the ground and spin / steer
  world.updateMatrixWorld(true);
  for (const w of v.wheels) {
    const p = w.node.getWorldPosition(new Vector3());
    assert.ok(Math.abs(p.y - w.r) < 0.01, `${vid} wheel at ${p.y} vs r ${w.r}`);
  }
  v.update(0.1, 5, 0.3);
  for (const w of v.wheels) assert.ok(Math.abs(w.node.rotation.x - (0.5 / w.r) % (2 * Math.PI)) < 1e-9, `${vid} spin`);
  assert.ok(v.wheels.some((w) => w.steer || w.node.parent === v.steer), `${vid} steers`);
  if (vs.kind === "bike") { assert.ok(v.steer && Math.abs(v.steer.rotation.y - 0.3) < 1e-9); assert.ok(v.wheels.some((w) => w.node.parent === v.steer), "front wheel on the fork"); }
  else { assert.ok(v.steering, `${vid} steering wheel`); for (const w of v.wheels) if (w.steer) assert.ok(Math.abs(w.node.rotation.y - 0.3) < 1e-9); }
  v.update(0, 0, 0);
  // the rider / driver: feet on the floorboard, pegs or floor; hands on the grips or the steering wheel
  for (const seat of Object.keys(vs.anchors)) {
    const c = C.character("man");
    C.mount(c, v, seat);
    const clip = man.clips[vs.seats[seat]];
    for (let k = 0; k < 8; k++) {
      c.mixer.setTime((k / 8) * clip.duration); world.updateMatrixWorld(true);
      const sole = Math.min(minY(boneVerts(c, "foot_L")), minY(boneVerts(c, "foot_R")));
      const seatY = v.seats[seat].getWorldPosition(new Vector3()).y;
      const floor = vs.kind === "bike" ? man.layouts.bike.foot_y : seatY - man.layouts.car.seat_h + man.layouts.car.floor;
      assert.ok(Math.abs(sole - floor) < 0.02, `${vid}/${seat}: soles at ${sole.toFixed(3)}, floor ${floor.toFixed(3)}`);
      if (seat !== "seat") continue;
      for (const side of ["L", "R"]) {
        const h = boneW(c, `hand_${side}`);
        if (vs.kind === "bike") {
          const g = man.layouts.bike.grip, want = new Vector3(side === "L" ? g[0] : -g[0], g[1], g[2]);
          assert.ok(h.distanceTo(want) < 0.03, `${vid}: hand ${side} ${h.toArray().map((x) => x.toFixed(2))} vs grip`);
        } else {
          const d = h.distanceTo(v.steering.getWorldPosition(new Vector3()));
          assert.ok(Math.abs(d - (vid === "bus" ? 0.2 : 0.15)) < 0.07, `${vid}: hand ${side} ${d.toFixed(3)} m from the steering hub`);
        }
      }
    }
    C.dismount(c, world);
    assert.equal(c.object.parent, world);
    c.dispose();
  }
}

// baked poses and the crowd: near ones animated, the rest instanced, nobody beyond farR
{
  const g = C.bakePose("vendor", "vendor", 0.2), c = C.character("vendor");
  assert.ok(g.attributes.position.count > c.mesh.geometry.attributes.position.count, "baked pose carries the shoulder pole");
  assert.ok(Number.isFinite(g.boundingSphere.radius) && g.boundingSphere.radius < 2);
  assert.equal(C.bakePose("vendor", "vendor", 0.2), g, "cached");
  c.dispose();
  const scene = new Group(), crowd = new C.Crowd(scene, { near: 4, nearR: 20, farR: 100 });
  const ids = C.charIds();
  for (let i = 0; i < 40; i++) crowd.add({ char: ids[i % ids.length], x: i * 3, z: 0, speed: i % 3 ? 1.1 : 0, clip: i % 7 === 0 ? "talk" : null });
  const eye = new Vector3(0, 1.6, 0);
  for (let f = 0; f < 5; f++) crowd.update(1 / 30, eye);
  const inst = [...crowd.batches.values()].reduce((s, b) => s + b.n, 0);
  assert.equal(crowd.live, 4);
  assert.equal(crowd.live + inst, 34, "members within farR (x < 100)");
  eye.x = 60; crowd.update(1 / 30, eye);
  assert.equal(crowd.live, 4);
  crowd.dispose();
}
console.log(`chars ok: ${C.charIds().length} characters × ${C.clipNames().length} clips (${checked} feet checks), ${C.vehicleIds().length} vehicles, ${total} B`);
