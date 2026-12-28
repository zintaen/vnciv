// node web/js/ext/game/chars.test.mjs — loads the characters (MakeHuman bodies, smooth skinning, LOD0/LOD1, hair, hats)
// and drivable vehicles headless through chars.js (GLTFLoader + gunzip) and checks: files vs chars.json,
// every character × clip, feet planted (no floating, no sinking, the sole's contact points do not slide at the clip's
// speed), seated poses on the vehicles' seats / pegs / grips / steering wheels, wheels on the ground and spinning,
// hair / hat / skin options, quality switch, baked poses (LOD1) and the crowd tiers.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Group, Matrix4, Vector3 } from "../../vendor/three/three.module.js";
import * as C from "./chars.js";

const WEB = new URL("../../../", import.meta.url);
const file = (u) => readFileSync(fileURLToPath(u));
let flaky = true; // review fix: the first load fails (a dropped connection); the next call loads again
const got = []; // URLs fetched (the streaming checks below)
C.configure({
  base: WEB.href,
  fetch: async (u) => {
    got.push(String(u).split("/assets/game/")[1]);
    if (flaky && /\.glb\.gz$/.test(String(u))) return { ok: false, status: 503 };
    try { const b = file(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    catch { return { ok: false, status: 404 }; }
  },
});
const man = JSON.parse(file(new URL("assets/game/chars/chars.json", WEB)));

// the people stream in parts (tools/chars_split.py); manifest byte counts and GLB headers match
let total = 0;
for (const [k, f] of Object.entries(man.files)) {
  const gz = file(new URL(`assets/game/chars/${f.file}`, WEB));
  assert.equal(gz.length, f.bytes, `${k} bytes`);
  const glb = gunzipSync(gz);
  assert.equal(glb.length, f.glb_bytes);
  assert.equal(glb.readUInt32LE(0), 0x46546c67);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  assert.deepEqual(json.extensionsRequired, ["KHR_mesh_quantization"]);
  const allowTex = k.startsWith("people-") && k !== "people-base" && !k.startsWith("people-lod");
  assert.ok(allowTex || (!json.images && !json.textures), `unexpected textures in ${k}`);
  if (k !== "faces") total += gz.length;
}
assert.equal(total, man.total_bytes);
// textures (procedural, tiered): files as listed (desktop "m" + "f" face tier)
const lod = JSON.parse(file(new URL("assets/game/chars/tex/lod.json", WEB)));
for (const [t, set] of Object.entries(lod.tiers)) {
  let n = 0;
  for (const f of Object.values(set)) { const b = file(new URL(`assets/game/chars/tex/${f.file}`, WEB)); assert.equal(b.length, f.bytes, f.file); assert.equal(b.subarray(8, 12).toString(), "WEBP"); n += b.length; }
  assert.equal(n, lod.bytes[t]);
}
assert.ok(!("s" in lod.tiers), "phone 's' tier removed");
assert.deepEqual(lod.fabrics.slice(0, 2), ["cotton", "silk"]);
assert.equal(lod.fabrics.length, 16, "4x4 fabric atlas");
for (const fb of ["raw_silk", "brocade", "linen", "raincoat"]) assert.ok(lod.fabrics.includes(fb), `fabric ${fb}`);

assert.equal(await C.loadChars(), null, "a failed load resolves to null");
flaky = false;
const L = await C.loadChars();
assert.ok(L, "loaded on the next call (not disabled until a reload)");
// streaming: loadChars fetches only the base files; a character's LOD0 (and its body's hair) comes with loadChar
{
  const glbs = got.filter((u) => u.endsWith(".glb.gz")), base = C.BASE_FILES.filter((k) => man.files[k]).map((k) => `chars/${man.files[k].file}`);
  assert.deepEqual([...new Set(glbs)].sort(), base.sort(), "loadChars: the base files only");
  got.length = 0;
  assert.equal(C.character("man"), null, "no LOD0 yet: null (and it starts loading)");
  assert.equal(await C.loadChar("man"), true);
  assert.deepEqual(got.sort(), C.charFiles(man, "man").map((k) => `chars/${man.files[k].file}`).sort(), "loadChar: its LOD0 + its body's hair");
  assert.ok(C.character("man", { lod: 1 }), "LOD1 needs no LOD0");
  assert.deepEqual(await C.texFiles("m"), Object.values(lod.tiers.m).map((f) => `chars/tex/${f.file}`));
  const fTex = await C.texFiles("f");
  const lodFKeys = Object.keys(lod.tiers.f);
  assert.ok(fTex.length >= 8 && fTex.length === lodFKeys.length, `${fTex.length} face tier texture files match lod.tiers.f (${lodFKeys.length})`);
  if (lodFKeys.length >= 20) {
    for (const s of C.FACE_SETS) assert.ok(lod.tiers.f[`face_${s}`] && lod.tiers.f[`facen_${s}`], `face texture set ${s} present in lod.tiers.f`);
  }
  for (const id of C.charIds()) assert.equal(await C.loadChar(id), true, id);
  assert.equal(await C.loadChar("nobody"), false);
}
// painted geometries are shared per (template, paints): making figures and vehicles again adds none (no GPU leak)
{
  const vid = C.vehicleIds()[0], cid = C.charIds()[0];
  C.vehicle(vid, { paint: "#c0392b" }).dispose(); C.character(cid, { paints: ["#c0392b", "#2f3a4f"] }).dispose();
  const n = C.paintedCount();
  for (let i = 0; i < 20; i++) { C.vehicle(vid, { paint: "#c0392b" }).dispose(); C.character(cid, { paints: ["#c0392b", "#2f3a4f"] }).dispose(); }
  assert.equal(C.paintedCount(), n, "no new painted geometry per figure");
  { const v = C.vehicle(vid, { paint: "#c0392c" }); let m = null; v.object.traverse((n) => { if (!m && n.isMesh && n.geometry?.attributes.position) m = n; }); // (a dented vehicle draws a copy: the whole one it comes back to stays)
    const g = m.geometry, copy = g.clone(); copy.userData = { of: g }; m.geometry = copy; C.prunePaintedCache(); assert.ok(g.attributes.position, "the whole geometry of a damaged vehicle is kept"); m.geometry = g; v.dispose(); }
}
assert.deepEqual(C.charIds().sort(), Object.keys(man.characters).sort());
assert.deepEqual(C.vehicleIds().sort(), Object.keys(man.vehicles).sort());
// people-air (a lazy part: jump, fall, swim) is not in the base files; loadPart brings its clips in
assert.deepEqual(C.clipNames().sort(), Object.keys(man.clips).filter((n) => !man.clips[n].file).sort());
assert.equal(C.hasClip("swim"), false);
got.length = 0;
assert.equal(await C.loadPart("people-air"), true);
assert.deepEqual(got, [`chars/${man.files["people-air"].file}`], "loadPart: that part alone");
assert.deepEqual(C.clipNames().sort(), Object.keys(man.clips).sort());
assert.ok(C.hasClip("swim"), "the air clips loaded");
// every clip, key to key: no bone turns more than 30° (the sprint's shins flipped 180° in one key, twice a
// stride, a sitter's elbow as the cup came up: chars.py limb now keeps the limb plane's normal as both bones' x axis)
for (const [name, clip] of L.clips) for (const tr of clip.tracks) {
  if (!tr.name.endsWith(".quaternion")) continue;
  const v = tr.values;
  for (let i = 4; i < v.length; i += 4) {
    const a = (2 * Math.acos(Math.min(1, Math.abs(v[i] * v[i - 4] + v[i + 1] * v[i - 3] + v[i + 2] * v[i - 2] + v[i + 3] * v[i - 1]))) * 180) / Math.PI;
    assert.ok(a <= 30, `${name} ${tr.name} key ${i / 4}: ${a.toFixed(0)}° from the key before`);
  }
}

const _v = new Vector3();
/** world positions of the vertices mostly following `bone` (applyBoneTransform answers in the mesh's own space) */
function boneVerts(c, bone) {
  const m = c.mesh, si = m.geometry.attributes.skinIndex, pos = m.geometry.attributes.position, j = m.skeleton.bones.findIndex((b) => b.name === bone);
  const out = [];
  for (let i = 0; i < si.count; i++) if (si.getX(i) === j) out.push(m.applyBoneTransform(i, _v.fromBufferAttribute(pos, i)).clone().applyMatrix4(m.matrixWorld));
  return out;
}
/** the centre of the closed hand: GRIP along the hand bone from the wrist */
const palm = (c, side) => c.object.getObjectByName(`hand_${side}`).localToWorld(new Vector3(0, -man.rig.grip, 0));
const minY = (vs) => Math.min(...vs.map((v) => v.y));
const boneW = (c, name) => c.object.getObjectByName(name).getWorldPosition(new Vector3());
function pose(c, name, t) { c.play(name, 0); c.mixer.setTime(t); c.object.updateMatrixWorld(true); }

// every character × clip; feet on the ground for the standing ones
const N = 48;
let checked = 0;
for (const id of C.charIds()) {
  const spec = man.characters[id], s = spec.scale, c = C.character(id);
  assert.ok(c.mesh.isSkinnedMesh, `${id} skinned`);
  assert.equal(c.mesh.skeleton.bones.length, man.bones.length + 4); // (+4: the panels' right halves, chars.js sided())
  const g = c.mesh.geometry;
  assert.equal(g.attributes.position.count, spec.verts, `${id} verts`);
  assert.equal((g.userData.levels?.[0] ?? g.index.count) / 3, spec.tris, `${id} tris`);
  for (const [name, clip] of Object.entries(man.clips)) {
    if (clip.ground !== "feet" || C.clipFor(id, name) !== name) continue; // (an alias is checked under its own name)
    const eps = 0.015 * s, rows = [];
    for (let k = 0; k < N; k++) {
      const t = (k / N) * clip.duration;
      pose(c, name, t);
      const fL = boneVerts(c, "foot_L"), fR = boneVerts(c, "foot_R");
      rows.push({ t, L: minY(fL), R: minY(fR), vL: fL, vR: fR });
    }
    let air = 0;
    for (const r of rows) {
      assert.ok(Math.min(r.L, r.R) > -eps, `${id}/${name} t=${r.t.toFixed(2)}: a foot sinks (${Math.min(r.L, r.R).toFixed(3)})`);
      if (Math.min(r.L, r.R) > eps) air++;
    }
    // (runs ≤ 30 % in the air; the sprint's long flight ≤ 80 %: a fast run's feet touch down ~0.06–0.08 s of every ~0.3 s step)
    if (clip.flight) assert.ok(air / N <= (name === "sprint" ? 0.8 : 0.3), `${id}/${name}: airborne ${air}/${N}`);
    else assert.equal(air, 0, `${id}/${name}: floating (${air}/${N} frames with no foot on the ground)`);
    if (clip.speed) { // stance: the sole's points touching the ground move back at the clip's speed (× scale) — fixed in the world
      const v = clip.speed * s, dt = clip.duration / N;
      for (const f of ["L", "R"]) for (let k = 0; k < N; k++) {
        const a = rows[k][`v${f}`], b = rows[(k + 1) % N][`v${f}`];
        let sum = 0, n = 0;
        for (let i = 0; i < a.length; i++) if (a[i].y < 0.004 * s && b[i].y < 0.004 * s) { sum += b[i].z - a[i].z + v * dt; n++; }
        if (!n) continue;
        const slip = sum / n;
        assert.ok(Math.abs(slip) < 0.004 * s + v * dt * 0.1, `${id}/${name} foot ${f} slides ${slip.toFixed(4)} m at t=${rows[k].t.toFixed(2)}`);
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
// LOD0: UVs, fabric tiles, expression morphs (blink, smile, talk); hair cards; áo dài spring bones
{
  for (const id of C.charIds()) {
    const c = C.character(id), g = c.mesh.geometry;
    assert.ok(g.attributes.uv && g.attributes._fab && g.attributes.mat, `${id} uv/_fab/mat`);
    assert.deepEqual(Object.keys(c.mesh.morphTargetDictionary).sort(), ["blink", "smile", "talk"], `${id} morphs`);
    const blink = g.morphAttributes.position[c.mesh.morphTargetDictionary.blink];
    let moved = 0;
    for (let i = 0; i < blink.count; i++) if (Math.abs(blink.getY(i)) > 1e-4) moved++;
    assert.ok(moved > 20 && moved < g.attributes.position.count / 4, `${id} blink moves the lids only (${moved})`);
    c.dispose();
  }
  for (const k of Object.keys(man.hair).filter((k) => k.startsWith("cards_"))) assert.ok(man.hair[k].tris > 100 && man.hair[k].file, k);
  assert.ok(man.hairs.length >= 15, `expanded hairstyles (${man.hairs.length})`);
  for (const st of man.hairs) if (st !== "shaved") assert.ok(man.hair[`cards_${st}_m1`] && man.hair[`cards_${st}_f1`], `cards ${st}`);
  const a = C.character("aodai");
  a.play("walk", 0);
  const f2 = a.object.getObjectByName("flap_F2");
  let moved = 0;
  for (let k = 0; k < 20; k++) { a.object.position.z += 0.05; a.update(1 / 30); moved = Math.max(moved, Math.abs(f2.rotation.x)); }
  assert.ok(moved > 0.01, `áo dài lower panel swings (${moved.toFixed(3)})`);
  a.expression("smile", 1); a.update(1 / 30);
  assert.equal(a.mesh.morphTargetInfluences[a.mesh.morphTargetDictionary.smile], 1);
  a.dispose();
  const sa = C.character("student_aodai");
  sa.play("walk", 0);
  const sf2 = sa.object.getObjectByName("flap_F2");
  let smoved = 0;
  for (let k = 0; k < 20; k++) { sa.object.position.z += 0.05; sa.update(1 / 30); smoved = Math.max(smoved, Math.abs(sf2.rotation.x)); }
  assert.ok(smoved > 0.01, `student_aodai lower panel swings (${smoved.toFixed(3)})`);
  sa.dispose();
  const vg = C.character("vendor_ganh");
  vg.play("idle", 0);
  assert.ok(vg.propObjs.get("prop_ganh")?.visible, "vendor_ganh carries prop_ganh");
  vg.dispose();
}

// the face tier: real quality only, a denser head bound to the character's skeleton, LOD0's head skin hidden
{
  const q = C.charQuality();
  C.setCharQuality("real");
  const c = C.character("man"), cw = C.character("woman");
  c.face(true); cw.face(true);
  for (let k = 0; k < 50 && (!c.faceMesh || !cw.faceMesh); k++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(c.faceMesh?.isSkinnedMesh && c.faceMesh.skeleton === c.mesh.skeleton, "face mesh bound");
  assert.notEqual(c.faceMesh.material, cw.faceMesh.material, "4-set face materials differ by body (m1 vs f1)");
  assert.equal(c.faceMesh.material.customProgramCacheKey(), cw.faceMesh.material.customProgramCacheKey(), "face materials share shader program");
  cw.dispose();
  assert.ok(c.faceMesh.geometry.index.count / 3 > 2000 && man.faces.face_m1.tris > 2000, "denser head");
  assert.ok(c.faceMesh.morphTargetDictionary.blink !== undefined, "face morphs");
  c.expression("smile", 1); c.update(1 / 30);
  assert.equal(c.faceMesh.morphTargetInfluences[c.faceMesh.morphTargetDictionary.smile], 1, "face follows the expression");
  C.setCharQuality("clean"); assert.ok(!c.faceMesh, "no face tier in clean");
  c.dispose();
  if (q) C.setCharQuality(q);
}

// gait choice and timeScale (walk 1.4 m/s, run 3.8 m/s at the reference size; each character's scale applied; walk below WALK_MAX)
{
  const S = (id) => man.characters[id].scale, W = man.clips.walk.speed, R = man.clips.run.speed;
  assert.equal(W, 1.4); assert.equal(R, 3.8);
  const g0 = C.gaitClip("man", 0), g1 = C.gaitClip("man", W * S("man")), g2 = C.gaitClip("man", R * 1.2 * S("man"));
  const ge = C.gaitClip("elder", man.clips.walk_old.speed * S("elder")), gc = C.gaitClip("child", man.clips.walk_child.speed * S("child"));
  assert.equal(g0.name, "idle"); assert.equal(g1.name, "walk"); assert.ok(Math.abs(g1.timeScale - 1) < 1e-9);
  assert.equal(g2.name, "run"); assert.ok(Math.abs(g2.timeScale - 1.2) < 1e-9);
  assert.equal(ge.name, "walk_old"); assert.ok(Math.abs(ge.timeScale - 1) < 1e-9);
  assert.equal(gc.name, "walk_child"); assert.ok(Math.abs(gc.timeScale - 1) < 1e-9, "child: its own walk, speed scaled");
  assert.equal(C.gaitClip("child", 3.0).name, "run_child");
  // 3D-4 foot contact: the clip's own speed × timeScale is the ground speed (feet planted, no clamp) for a brisk walk
  // 1.4–3.2 m/s and a run 3.2–5 m/s, every walking figure (the elder keeps its slow walk); the player's 2.5 m/s walks
  for (const id of C.charIds().filter((x) => x !== "elder" && x !== "elder_f")) {
    for (let v = 1.4; v <= 5.0001; v += 0.1) {
      const g = C.gaitClip(id, v), vr = v / S(id), want = vr < C.WALK_MAX ? "walk" : "run";
      assert.equal(g.name, C.clipFor(id, want), `${id} at ${v.toFixed(1)} m/s`);
      if (Math.abs(vr - C.WALK_MAX) > C.GAIT_BLEND && vr < C.RUN_LO) assert.ok(Math.abs(g.timeScale * man.clips[g.name].speed - vr) < 1e-9, `${id} feet slide at ${v.toFixed(1)} m/s (${g.name} ×${g.timeScale})`);
      // the blend (chars.js gaitMix): weights sum to 1 and the blended stride × cycles/s is the ground speed
      const x = C.gaitMix(man, id, v), mv = x.w.filter(([n]) => man.clips[n].speed), sw = mv.reduce((a, b) => a + b[1], 0);
      const st = mv.reduce((a, [n, w]) => a + w * man.clips[n].stride, 0) / sw;
      assert.ok(Math.abs(x.w.reduce((a, b) => a + b[1], 0) - 1) < 1e-9 && Math.abs(x.hz * st - vr) < 1e-9, `${id} blend at ${v.toFixed(1)} m/s`);
    }
  }
  assert.equal(C.gaitClip("man", 2.5).name, "walk", "the player's default pace is a brisk walk, not a slow jog");
  const sizes = Object.fromEntries(C.charIds().map((id) => [id, S(id)]));
  assert.ok(sizes.child < 0.9 && sizes.man > sizes.woman, `heights ${JSON.stringify(sizes)}`);
}

// options: hair styles (player bodies), hats, skin tone, build; quality switch
{
  C.setCharQuality("real");
  const c = C.character("woman", { hair: "bun", hat: "hat_nonla", skin: man.skins[3], build: 2 });
  assert.ok(c.hairMesh?.isSkinnedMesh && c.hairMesh.skeleton === c.mesh.skeleton, "hair bound to the body's skeleton");
  assert.ok(c.propObjs.get("hat_nonla")?.visible, "hat shown");
  assert.ok(c.object.scale.x > c.object.scale.y, "broad build");
  const col = c.mesh.geometry.attributes.color.array, tint = c.mesh.geometry.attributes.tint.array, sk = man.skins[3];
  const i = tint.indexOf(3);
  assert.ok(i >= 0 && col[i * 3] <= parseInt(sk.slice(1, 3), 16) / 255 + 1e-6, "skin tone applied");
  for (const st of man.hairs) { c.setHair(st); assert.ok(c.hairMesh, `hair ${st}`); }
  c.setHair("bob");
  const bobPart = man.hair.cards_bob_f1.file;
  assert.ok(L.parts.has(bobPart), "setHair initiated lazy hair cards load");
  await L.parts.get(bobPart);
  for (let k = 0; k < 50 && !c.cards; k++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(c.cards?.isSkinnedMesh && L.cards.has("cards_bob_f1"), "lazy hair cards load on demand");
  c.setHat(null); assert.ok(!c.propObjs.get("hat_nonla").visible, "hat off");
  C.setCharQuality("clean"); assert.equal(C.charQuality(), "clean"); assert.ok(c.mesh.material.isMeshLambertMaterial && c.hairMesh.material === c.mesh.material);
  C.setCharQuality("real"); assert.ok(c.mesh.material.isMeshStandardMaterial);
  c.dispose();
  for (const id of C.charIds()) { const k = man.characters[id]; if (k.hat) assert.ok(man.props[k.hat]?.bone === "head", `${id} hat`); }
}

// seated: sit on the kit stool, ride the bikes, drive / ride along in the cars
{
  const c = C.character("woman");
  for (let k = 0; k < 10; k++) {
    pose(c, "sit", (k / 10) * man.clips.sit.duration);
    const hips = boneW(c, "hips");
    assert.ok(Math.abs(hips.y - (man.layouts.stool + man.rig.seat_hip)) < 1e-3, `hips over the stool (${hips.y.toFixed(3)})`);
    assert.ok(Math.abs(Math.min(minY(boneVerts(c, "foot_L")), minY(boneVerts(c, "foot_R")))) < 0.015, "sitting feet on the ground");
  }
  c.dispose();
}
for (const [vid, vs] of Object.entries(man.vehicles)) {
  const v = C.vehicle(vid), world = new Group();
  world.add(v.object);
  world.updateMatrixWorld(true);
  if (vs.kind === "boat") {
    assert.equal(v.wheels.length, 0, `${vid} watercraft has 0 wheels`);
    assert.equal(vs.watercraft, true, `${vid} watercraft flag`);
    assert.equal(v.watercraft, true, `${vid} instance watercraft flag`);
  } else {
    const wantWheels = vs.kind === "bike" ? 2 : vs.kind === "trike" ? 3 : 4;
    assert.equal(v.wheels.length, wantWheels, `${vid} wheel count`);
    // wheels touch the ground and spin / steer
    for (const w of v.wheels) {
      const p = w.node.getWorldPosition(new Vector3());
      assert.ok(Math.abs(p.y - w.r) < 0.01, `${vid} wheel at ${p.y} vs r ${w.r}`);
    }
    v.update(0.1, 5, 0.3);
    for (const w of v.wheels) assert.ok(Math.abs(w.node.rotation.x - (0.5 / w.r) % (2 * Math.PI)) < 1e-9, `${vid} spin`);
    assert.ok(v.wheels.some((w) => w.steer || w.node.parent === v.steer), `${vid} steers`);
    if (vs.kind === "bike") {
      assert.ok(v.steer && Math.abs(v.steer.rotation.y - 0.3) < 1e-9);
      assert.ok(v.wheels.some((w) => w.node.parent === v.steer), "front wheel on the fork");
    } else if (vs.kind === "trike") {
      assert.ok(v.steer && Math.abs(v.steer.rotation.y - 0.3) < 1e-9, `${vid} trike steer pivot`);
      if (vid === "xichlo") {
        const steered = v.wheels.filter((w) => w.steer);
        assert.equal(steered.length, 2, "xichlo steers 2 front wheels");
        for (const w of steered) assert.ok(Math.abs(w.node.rotation.y - 0.3) < 1e-9);
      } else {
        assert.ok(v.wheels.some((w) => w.node.parent === v.steer), `${vid} front wheel on fork`);
      }
    } else {
      assert.ok(v.steering, `${vid} steering wheel`);
      for (const w of v.wheels) if (w.steer) assert.ok(Math.abs(w.node.rotation.y - 0.3) < 1e-9);
    }
    v.update(0, 0, 0);
  }
  // the rider / driver / paddler: feet on the floorboard, pegs or deck; hands on grips, steering wheel, or oar
  for (const seat of Object.keys(vs.anchors)) {
    const c = C.character("man");
    C.mount(c, v, seat);
    const clip = man.clips[vs.seats[seat]];
    const seatPos = v.seats[seat].getWorldPosition(new Vector3());
    for (let k = 0; k < 8; k++) {
      c.mixer.setTime((k / 8) * clip.duration); world.updateMatrixWorld(true);
      const sole = Math.min(minY(boneVerts(c, "foot_L")), minY(boneVerts(c, "foot_R")));
      const seatY = seatPos.y;
      const isBikeRider = (vs.kind === "bike") || (vs.kind === "trike" && seat === "seat");
      const floor = isBikeRider ? man.layouts.bike.foot_y : seatY - man.layouts.car.seat_h + man.layouts.car.floor;
      assert.ok(Math.abs(sole - floor) < 0.02, `${vid}/${seat}: soles at ${sole.toFixed(3)}, floor ${floor.toFixed(3)}`);
      if (seat !== "seat") continue;
      for (const side of ["L", "R"]) {
        const h = palm(c, side);
        if (isBikeRider) {
          const g = man.layouts.bike.grip, bs = man.layouts.bike.seat;
          const want = new Vector3((side === "L" ? g[0] : -g[0]) + seatPos.x - bs[0], g[1] + seatPos.y - bs[1], g[2] + seatPos.z - bs[2]);
          assert.ok(h.distanceTo(want) < 0.03, `${vid}: hand ${side} ${h.toArray().map((x) => x.toFixed(2))} vs grip ${want.toArray().map((x) => x.toFixed(2))}`);
        } else if (v.steering) {
          const d = h.distanceTo(v.steering.getWorldPosition(new Vector3()));
          assert.ok(Math.abs(d - (vid === "bus" ? 0.2 : 0.15)) < 0.07, `${vid}: hand ${side} ${d.toFixed(3)} m from the steering hub`);
        } else {
          // xuong paddle clip: hands stay comfortably within seated paddling reach in front of seat
          const rel = h.clone().sub(seatPos);
          assert.ok(rel.z > 0.05 && rel.z < 0.55 && rel.y > 0.20 && rel.y < 0.65, `${vid}: hand ${side} at ${rel.toArray().map((x) => x.toFixed(2))}`);
        }
      }
    }
    C.dismount(c, world);
    assert.equal(c.object.parent, world);
    assert.equal(c.name, "idle");
    const rootY = c.object.position.y;
    const minFootAfter = Math.min(minY(boneVerts(c, "foot_L")), minY(boneVerts(c, "foot_R")));
    assert.ok(minFootAfter >= rootY - 0.08, `${vid}/${seat}: dismount stands upright with feet above ground (${(minFootAfter - rootY).toFixed(3)})`);
    c.dispose();
  }
}

// baked poses and the crowd: near ones animated, the rest instanced, nobody beyond farR
{
  const g = C.bakePose("vendor", "vendor", 0.2), c = C.character("vendor"), g0 = C.bakePose("vendor", "talk", 0);
  assert.ok(g.attributes.position.count > g0.attributes.position.count, "baked pose carries the shoulder pole");
  assert.ok(g0.attributes.position.count < c.mesh.geometry.attributes.position.count / 2, "far crowds bake the LOD1 mesh");
  const g2 = C.bakePose("vendor", "talk", 0, 2);
  assert.ok(g2.index.count / 3 < 600 && g2.index.count < g0.index.count / 2, `LOD2 ${g2.index.count / 3} tris`);
  for (const id of C.charIds()) assert.ok(man.characters[id].lod2_tris < man.characters[id].tris, `${id} LOD2 coarser than LOD0`);
  assert.ok(Number.isFinite(g.boundingSphere.radius) && g.boundingSphere.radius < 2);
  assert.equal(C.bakePose("vendor", "vendor", 0.2), g, "cached");
  c.dispose();
  const scene = new Group(), crowd = new C.Crowd(scene, { near: 4, nearR: 20, farR: 100, lod2R: 50, shadows: false });
  const ids = C.charIds();
  for (let i = 0; i < 40; i++) crowd.add({ char: ids[i % ids.length], x: i * 3, z: 0, speed: i % 3 ? 1.1 : 0, clip: i % 7 === 0 ? "talk" : null });
  const eye = new Vector3(0, 1.6, 0);
  for (let f = 0; f < 5; f++) crowd.update(1 / 30, eye);
  const inst = [...crowd.batches.values()].reduce((s, b) => s + b.n, 0);
  assert.equal(crowd.live, 4);
  assert.equal(crowd.live + inst, 34, "members within farR (x < 100)");
  assert.ok([...crowd.batches.keys()].some((k) => k.endsWith("|2")) && [...crowd.batches.values()].every((b) => !b.mesh || !b.mesh.castShadow), "LOD2 beyond lod2R, no far shadows");
  eye.x = 60; crowd.update(1 / 30, eye);
  assert.equal(crowd.live, 4);
  // Regression 1: WebGL2 guarantees >= 16 vertex attribute slots; GPU-skinned Crowd InstancedMesh must not exceed 16 slots
  // (Three's standard/lambert shader binds position, normal, uv, color + instanceMatrix[4] = 8 built-in slots, plus custom attributes).
  for (const [key, b] of crowd.batches) {
    if (!b.skinned || !b.mesh) continue;
    const sh = { uniforms: {}, vertexShader: "#include <common>\n#include <color_vertex>\n#include <beginnormal_vertex>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>" };
    b.mesh.material.onBeforeCompile(sh);
    const customAttrs = [...sh.vertexShader.matchAll(/^\s*attribute\s+(?:float|vec[234])\s+(\w+)\s*;/gm)].map((m) => m[1]);
    const builtInSlots = ["position", "normal", "uv", "color"].filter((k) => b.geo.attributes[k]).length + 4; // +4 for instanceMatrix
    const customSlots = new Set(customAttrs.filter((k) => b.geo.attributes[k])).size;
    assert.ok(builtInSlots + customSlots <= 16, `${key}: ${builtInSlots + customSlots} vertex attributes exceeds WebGL2 16-slot limit (${customAttrs.join(", ")})`);
  }
  crowd.dispose();
}
// Regression 2: poseOf() & bakePose() must keep props at unscaled local space so spec.scale is not applied twice
{
  const cf = C.character("farmer");
  cf.play("idle", 0); cf.mixer.setTime(0); cf.object.updateMatrixWorld(true);
  const refY = new Vector3().setFromMatrixPosition(cf.propObjs.get("hat_nonla").matrixWorld).y;
  cf.dispose();
  const crowdProp = new C.Crowd(new Group(), { near: 0, nearR: 0, farR: 100, lod2R: 60, renderer: { capabilities: { maxVertexTextures: 16 } } });
  crowdProp.add({ char: "farmer", x: 0, y: 0, z: 0, yaw: 0, speed: 0, clip: "idle" });
  crowdProp.update(0.016, new Vector3(0, 1.6, 50));
  const m = new Matrix4();
  crowdProp.propBatches.get("hat_nonla").mesh.getMatrixAt(0, m);
  const gpuY = new Vector3().setFromMatrixPosition(m).y;
  crowdProp.dispose();
  assert.ok(Math.abs(gpuY - refY) < 0.02, `Crowd propBatch hat_nonla Y (${gpuY.toFixed(3)}) matches Character (${refY.toFixed(3)})`);
  const bp = C.bakePose("farmer", "idle", 0, 1);
  bp.computeBoundingBox();
  assert.ok(bp.boundingBox.max.y < man.rig.head_top + 0.12, `bakePose unscaled maxY (${bp.boundingBox.max.y.toFixed(3)}) should not include spec.scale`);
}
// Regression 3: maxVertexTextures = 0 CPU fallback path + quality switch
{
  const crowdCpu = new C.Crowd(new Group(), { near: 1, nearR: 10, farR: 100, lod2R: 50, shadows: true, renderer: { capabilities: { maxVertexTextures: 0 } } });
  assert.equal(crowdCpu.gpuSkin, false);
  crowdCpu.add({ char: "farmer", x: 0, y: 0, z: 0, yaw: 0, speed: 1.2 });
  crowdCpu.add({ char: "farmer", x: 30, y: 0, z: 0, yaw: 0, speed: 0, clip: "farm" });
  crowdCpu.add({ char: "man", x: 70, y: 0, z: 0, yaw: 0, speed: 1.0 });
  crowdCpu.update(0.016, new Vector3(0, 1.6, 0));
  assert.ok(crowdCpu.batches.size > 0);
  C.setCharQuality("clean");
  crowdCpu.update(0.016, new Vector3(0, 1.6, 0));
  C.setCharQuality("real");
  crowdCpu.update(0.016, new Vector3(0, 1.6, 0));
  crowdCpu.dispose();
}

// Round 3: setHatVisible(false) hides worn hat node (and attached /^hat_|helmet/i node on head) while keeping head/hair visible and preserving state across re-looks/LOD/seat
{
  const hatId = man.hats.find((h) => h && h !== "hat_nonla") || "hat_nonla";
  const c = C.character("woman", { hair: "bun", hat: hatId });
  assert.ok(c.hatNode, "character exposes active hatNode");
  assert.equal(c.hatNode.visible, true, "hat visible by default");
  assert.equal(c.hatVisible, true);

  assert.equal(c.setHatVisible(false), false);
  assert.equal(c.hatVisible, false);
  assert.equal(c.hatNode.visible, false, "setHatVisible(false) hides worn hat mesh cleanly");
  assert.equal(c.mesh.visible, true, "body/head mesh stays visible when hat is hidden");
  assert.equal(c.hairMesh.visible, true, "hair mesh stays visible when hat is hidden");

  // Preserved across clip / look / quality / seat transitions
  c.play("ride");
  assert.equal(c.hatNode.visible, false, "hat stays hidden across seat/ride clip transition");
  c.setHair("bob");
  assert.equal(c.hatNode.visible, false, "hat stays hidden across hair re-look");
  C.setCharQuality("clean");
  assert.equal(c.hatNode.visible, false, "hat stays hidden across clean quality switch");
  C.setCharQuality("real");
  c.play("idle");
  assert.equal(c.hatNode.visible, false, "hat stays hidden returning to idle/stand");

  assert.equal(c.setHatVisible(true), true);
  assert.equal(c.hatNode.visible, true, "setHatVisible(true) restores worn hat visibility cleanly");
  c.dispose();
}

// Round 3-v2: 10 face texture sets, 18 faceIds (with fallback on older manifests), eyewear glasses persistence across setHatVisible(false), and enclosing vs open-crown hair-card rules
{
  assert.equal(C.FACE_SETS.length, 10, "all 10 face texture sets configured");
  const qPrev = C.charQuality();
  C.setCharQuality("real");

  // 1. o.faceId & o.faceSet produce distinct materials and fall back cleanly to face_<body> when faces.glb.gz has fewer faces
  const c1 = C.character("man", { faceId: "face_m3", faceSet: "young_m_sharp" });
  const c2 = C.character("man", { faceId: "face_m6" }); // infers mid_m_mustache from faceId
  const c3 = C.character("woman", { faceId: "face_f4", faceSet: "young_f_makeup" });
  const c4 = C.character("child", { faceId: "face_ch", faceSet: "child" });
  assert.equal(c1.faceId, "face_m3");
  assert.equal(c1.faceSet, "young_m_sharp");
  assert.equal(c2.faceId, "face_m6");
  assert.equal(c2.faceSet, "mid_m_mustache");
  assert.equal(c3.faceId, "face_f4");
  assert.equal(c3.faceSet, "young_f_makeup");
  assert.equal(c4.faceId, "face_ch");
  assert.equal(c4.faceSet, "child");
  c1.face(true); c2.face(true); c3.face(true); c4.face(true);
  for (let k = 0; k < 50 && (!c1.faceMesh || !c2.faceMesh || !c3.faceMesh || !c4.faceMesh); k++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(c1.faceMesh && c2.faceMesh && c3.faceMesh && c4.faceMesh, "all 4 characters resolve faceMesh even if faces.glb.gz falls back to base body faces");
  assert.notEqual(c1.faceMesh.material, c2.faceMesh.material, "different faceSets receive distinct face materials");
  assert.notEqual(c2.faceMesh.material, c3.faceMesh.material, "male vs female faceSets receive distinct materials");
  if (Object.keys(man.faces).length >= 18) {
    for (const fid of ["face_m1", "face_m2", "face_m3", "face_m4", "face_m5", "face_m6", "face_m7", "face_m8", "face_f1", "face_f2", "face_f3", "face_f4", "face_f5", "face_f6", "face_f7", "face_el", "face_el_m", "face_ch"]) {
      assert.ok(man.faces[fid], `18-face manifest includes ${fid}`);
    }
  }
  c1.dispose(); c2.dispose(); c3.dispose(); c4.dispose();

  // 2. Eyewear (prop_glasses_rect) attaches on head using hat_fit, is NOT hidden by setHatVisible(false), and does NOT strip hair-cards
  const hadRealGlasses = L.props.has("prop_glasses_rect");
  const { Mesh: ThreeMesh, BoxGeometry: ThreeBox, MeshLambertMaterial: ThreeLambert } = await import("../../vendor/three/three.module.js");
  if (!hadRealGlasses) {
    const gm = new ThreeMesh(new ThreeBox(0.12, 0.03, 0.04), new ThreeLambert());
    gm.name = "prop_glasses_rect";
    L.props.set("prop_glasses_rect", gm);
    L.m.props.prop_glasses_rect = { bone: "head" };
  }
  try {
    const cg = C.character("woman", { hair: "bob", hat: "hat_cap", glasses: "prop_glasses_rect" });
    await L.parts.get(man.hair.cards_bob_f1.file);
    for (let k = 0; k < 40 && !cg.cards; k++) {
      if (cg.hatVisible) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    const glassNode = cg.propObjs.get("prop_glasses_rect");
    assert.ok(glassNode, "glasses attached to character");
    assert.equal(glassNode.parent, cg.object.getObjectByName("head"), "glasses attached to head bone");
    assert.equal(glassNode.visible, true, "glasses visible initially");
    assert.ok(cg.hatNode && cg.hatNode !== glassNode, "hatNode tracks hat, not glasses");
    assert.equal(cg.cards, null, "enclosing hat_cap strips hair-cards while hat is visible");

    // Knocking hat off hides hatNode, restores hair-cards, and keeps glasses visible!
    cg.setHatVisible(false);
    assert.equal(cg.hatNode.visible, false, "hat hidden on setHatVisible(false)");
    assert.equal(glassNode.visible, true, "glasses stay visible when hat is hidden");
    for (let k = 0; k < 40 && !cg.cards; k++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(cg.cards?.isSkinnedMesh, "hair-cards stay/restore visible with glasses once enclosing hat is off");

    // Non-enclosing hat (hat_nonla) + glasses keeps hair-cards visible!
    cg.setHatVisible(true);
    cg.setHat("hat_nonla");
    for (let k = 0; k < 40 && !cg.cards; k++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(cg.cards?.isSkinnedMesh, "hat_nonla + glasses keeps hair-cards visible");
    cg.play("talk");
    assert.equal(glassNode.visible, true, "glasses stay visible across talk clip");
    cg.play("ride");
    assert.equal(glassNode.visible, true, "glasses stay visible across ride clip");

    // Verify enclosing hat_surgical and hat_csgt strip hair-cards while open-crown hat_nonla keeps cards
    const hadSurg = L.props.has("hat_surgical"), hadCsgt = L.props.has("hat_csgt");
    if (!hadSurg) { const s = new ThreeMesh(new ThreeBox(0.1, 0.04, 0.1), new ThreeLambert()); s.name = "hat_surgical"; L.props.set("hat_surgical", s); L.m.props.hat_surgical = { bone: "head" }; }
    if (!hadCsgt) { const s = new ThreeMesh(new ThreeBox(0.1, 0.04, 0.1), new ThreeLambert()); s.name = "hat_csgt"; L.props.set("hat_csgt", s); L.m.props.hat_csgt = { bone: "head" }; }
    try {
      cg.setHat("hat_surgical");
      assert.equal(cg.cards, null, "enclosing hat_surgical hides hair-cards");
      cg.setHat("hat_nonla");
      for (let k = 0; k < 40 && !cg.cards; k++) await new Promise((r) => setTimeout(r, 10));
      assert.ok(cg.cards?.isSkinnedMesh, "open-crown hat_nonla restores hair-cards after hat_surgical");
      cg.setHat("hat_csgt");
      assert.equal(cg.cards, null, "enclosing hat_csgt hides hair-cards");
    } finally {
      if (!hadSurg) { L.props.delete("hat_surgical"); delete L.m.props.hat_surgical; }
      if (!hadCsgt) { L.props.delete("hat_csgt"); delete L.m.props.hat_csgt; }
    }
    cg.dispose();
  } finally {
    if (!hadRealGlasses) {
      L.props.delete("prop_glasses_rect");
      delete L.m.props.prop_glasses_rect;
    }
  }

  // 3. Defensive fallback when L is loaded: charFor/lookOptsFor never fail even on missing new chars
  {
    const { charFor, lookOptsFor } = await import("./live.js");
    for (const job of ["csgt", "nurse", "shipper", "teacher_f", "barista_waiter", "firefighter", "engineer"]) {
      const ch = charFor({ job, group: "working", age: 28, look: 42 });
      assert.ok(man.characters[ch], `resolved char ${ch} for ${job} exists in loaded manifest`);
      const lo = lookOptsFor({ job, group: "working", age: 28, look: 42 }, ch);
      const inst = C.character(ch, lo);
      assert.ok(inst, `C.character(${ch}) instantiated cleanly with lookOptsFor`);
      inst.dispose();
    }
  }

  // 3. Test Crowd reuse with faceId / faceSet / glasses / build / hairColor
  const crScene = new Group();
  const cr = new C.Crowd(crScene, { near: 4, nearR: 30, farR: 80 });
  const m1 = cr.add({ char: "man", x: 0, z: 0, faceId: "face_m7", faceSet: "young_m_sharp", build: 2, hairColor: "#3b2a1e" });
  cr.update(1 / 30, new Vector3(0, 1.6, 1));
  assert.ok(m1.c && m1.c.faceId === "face_m7" && m1.c.faceSet === "young_m_sharp" && m1.c.build === 2, "Crowd applies look diversity options on spawn");
  cr.release(m1);
  assert.equal(m1.c, null);
  const m2 = cr.add({ char: "man", x: 0, z: 1 });
  cr.update(1 / 30, new Vector3(0, 1.6, 1));
  assert.equal(m2.c.faceSet, "young_m_clean", "Crowd pool resets faceSet cleanly on reuse");
  assert.equal(m2.c.build, null, "Crowd pool resets build cleanly on reuse");
  cr.dispose();

  if (qPrev) C.setCharQuality(qPrev);
}

// Dynamic clothing panels (áo dài + aprons + wrapped skirts): 300-frame multi-clip bounded spring/drape, +50m teleport & Crowd.release reset
{
  const panelClips = [
    ["idle", 0.0], ["walk", 1.4], ["run", 3.5], ["sprint", 5.8],
    ["ride", 10.0], ["pillion", 8.0], ["drive", 10.0], ["passenger", 10.0],
  ];
  for (const id of ["aodai", "student_aodai", "teacher_f", "chef", "hmong_f", "ede_f", "monk"]) {
    const c = C.character(id);
    const fF = c.object.getObjectByName("flap_F");
    const fF2 = c.object.getObjectByName("flap_F2");
    const fB = c.object.getObjectByName("flap_B");
    const fB2 = c.object.getObjectByName("flap_B2");
    assert.ok(fF && fF2 && fB && fB2, `${id} has flap_F/F2/B/B2 panel bones`);
    for (const [clip, speed] of panelClips) {
      c.play(clip, { fade: 0 });
      c.object.position.set(0, 0, 0);
      c.object.rotation.y = 0;
      for (let i = 0; i < 300; i++) {
        if (i === 150) c.object.position.z += 50.0; // teleport spike guard
        else c.object.position.z += speed * 0.016;
        c.update(0.016);
        assert.ok(Number.isFinite(fF.rotation.x) && fF.rotation.x <= 0.1 && fF.rotation.x >= -2.30, `${id}/${clip}@${i} flap_F bounded (${fF.rotation.x})`);
        assert.ok(Number.isFinite(fF2.rotation.x) && fF2.rotation.x >= -0.25 && fF2.rotation.x <= 2.15, `${id}/${clip}@${i} flap_F2 bounded (${fF2.rotation.x})`);
        assert.ok(Number.isFinite(fB.rotation.x) && fB.rotation.x >= (/aodai|teacher_f/.test(id) && !/sit|ride|pillion|drive|passenger/.test(clip) ? -0.05 : -1.75) /* (it is sat on: with the thighs) */ && fB.rotation.x <= (clip === "ride" || clip === "pillion" ? 1.5 : 1.05), `${id}/${clip}@${i} flap_B bounded (${fB.rotation.x})`);
        assert.ok(Number.isFinite(fB2.rotation.x) && (fB2.rotation.x >= -0.60 || /sit|ride|pillion|drive|passenger/.test(clip)) /* (doubled back under her) */ && fB2.rotation.x <= (/sit|ride|pillion|drive|passenger/.test(clip) ? 3.1 : /aodai|teacher_f/.test(id) ? 0.70 : 1.75) /* (a skirt goes with the trailing shin: panels.test.mjs) */, `${id}/${clip}@${i} flap_B2 bounded (${fB2.rotation.x})`);
        assert.ok(Math.abs(fF2.rotation.z) <= 0.12 && Math.abs(fB2.rotation.z) <= 0.12, `${id}/${clip}@${i} roll bounded`);
      }
      if (id === "chef" || id === "hmong_f" || id === "ede_f" || id === "monk") {
        for (const p of c.panels) assert.equal(p.x, 0, `${id} non-aodai panel stays deterministic (${clip})`);
      }
    }
    c.dispose();
  }

  // Crowd pool reuse: release() clears panelUndo/panels/lastPos/flow cleanly before respawn
  const crowdP = new C.Crowd(new Group(), { near: 4, nearR: 30, farR: 80 });
  const h = crowdP.add({ char: "aodai", x: 0, z: 0, yaw: 0, speed: 3.5 });
  for (let i = 0; i < 60; i++) { h.z += 3.5 * 0.016; crowdP.update(0.016, new Vector3(0, 1.6, h.z + 1)); }
  assert.ok(h.c && h.c.panels.length === 2, "Crowd active aodai initializes 2 panels");
  const prevChar = h.c;
  crowdP.release(h);
  assert.equal(h.c, null);
  assert.equal(prevChar.lastPos, null, "Crowd.release clears lastPos");
  assert.ok(prevChar.flow.f.every((v) => v === 0) && !prevChar.flow.at, "Crowd.release clears the air flow");
  assert.equal(prevChar.panelUndo, null, "Crowd.release clears panelUndo");
  for (const p of prevChar.panels) assert.ok(p.x === 0 && p.v === 0 && p.rz === 0 && p.prev === null, "Crowd.release resets panel spring state");
  crowdP.dispose();
}
console.log(`chars ok: ${C.charIds().length} characters × ${C.clipNames().length} clips (${checked} feet checks), ${C.vehicleIds().length} vehicles, ${total} B`);
