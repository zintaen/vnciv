// node web/js/ext/game/world/veh_badges.test.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Raycaster, SphereGeometry, TorusKnotGeometry, Vector3 } from "../../../vendor/three/three.module.js";
import { GLTFLoader } from "../../../vendor/three/addons/loaders/GLTFLoader.js";
import {
  BADGE_CACHE_CAP,
  DECAL_CACHE_CAP,
  attachVehicleBadges,
  badgeCacheSize,
  clearBadgeCache,
  decalCacheSize,
  getBrandBadgeAssets,
  getLiveryDecalMaterial,
  fitBoard,
  frontAt,
  probeVehicleBodyLayout,
  resolveBrandKey,
} from "./veh_badges.js";
import { VN_VEHICLE_MODELS, resolveVehicleModel } from "../drive/specs.js";
import * as Chars from "../chars.js";
import { makePlateSpec } from "./plates.js";

const WEB = new URL("../../../../", import.meta.url);

// 1. All 7 brand emblems resolve across VN_VEHICLE_MODELS
clearBadgeCache();
const seenBrands = new Set();
for (const [kind, models] of Object.entries(VN_VEHICLE_MODELS)) {
  for (const m of models) {
    const b = resolveBrandKey({ id: kind, modelSpec: { brand: m.brand, modelId: m.id } });
    if (b) seenBrands.add(b);
  }
}
for (const expected of ["honda", "yamaha", "vinfast", "toyota", "thaco", "samco", "thong_nhat"]) {
  assert.ok(seenBrands.has(expected), `resolved brand ${expected}`);
}

// 2. Canvas rendering & bounded cache <= 24 across all 7 brands and all livery decals
const textsDrawn = [];
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, "canvas");
    return {
      width: 0,
      height: 0,
      getContext() {
        return {
          clearRect() {},
          createLinearGradient() { return { addColorStop() {} }; },
          fillRect() {}, strokeRect() {},
          beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {},
          arc() {}, ellipse() {}, stroke() {}, fill() {}, save() {}, restore() {}, translate() {}, rotate() {},
          fillText(txt) { textsDrawn.push(txt); },
        };
      },
    };
  },
};
try {
  for (const b of ["honda", "yamaha", "vinfast", "toyota", "thaco", "samco", "thong_nhat"]) {
    const aCar = getBrandBadgeAssets(b, b === "thaco" || b === "samco" ? "bus" : b === "thong_nhat" ? "bike" : "car");
    const aMoto = getBrandBadgeAssets(b, "moto");
    assert.ok(aCar.texture && aCar.material, `${b} assets created`);
    assert.ok(aMoto.texture && aMoto.material);
  }
  // Spam extra synthetic keys to prove hard LRU cap <= BADGE_CACHE_CAP (24)
  for (let i = 0; i < 40; i++) getBrandBadgeAssets(`extra_${i}`, "car");
  assert.ok(badgeCacheSize() <= BADGE_CACHE_CAP, `badge cache capped <= ${BADGE_CACHE_CAP}, got ${badgeCacheSize()}`);

  const decalKeys = [
    "taxi_ev_door", "taxi_ev_roof", "taxi_classic_door", "taxi_classic_roof",
    "taxi_emerald_door", "taxi_emerald_roof", "bus_door_teal", "bus_door_red",
    "bus_door_blue", "bus_route_board", "police_door", "ambulance_door",
    "delivery_green_box", "delivery_orange_box",
  ];
  for (const dk of decalKeys) {
    const mat = getLiveryDecalMaterial(dk);
    assert.ok(mat.map && mat.name === `_var_decal_${dk}`);
  }
  assert.ok(decalCacheSize() <= DECAL_CACHE_CAP, `decal cache capped <= ${DECAL_CACHE_CAP}, got ${decalCacheSize()}`);
  for (const label of ["XANH SM", "VINASUN", "MAI LINH", "THACO", "SAMCO", "XE BUÝT ĐÔ THỊ", "CẢNH SÁT · CSGT", "+ 115 CẤP CỨU", "GIAO HÀNG"]) {
    assert.ok(textsDrawn.some((s) => s.includes(label)), `drawn text includes ${label}`);
  }
} finally {
  delete globalThis.document;
  clearBadgeCache();
}

// 3. Dynamic Box3 + Raycaster surface alignment on arbitrary geometry (including outer mirrors)
{
  const customCar = new Group();
  const body = new Mesh(new BoxGeometry(2.4, 1.5, 5.2), new MeshStandardMaterial());
  body.name = "sedan_body";
  body.position.set(0, 0.85, 0);
  customCar.add(body);
  // Protrusive wing mirrors out at x = +/-1.42 that must be ignored by doorHalfW probe!
  const mirL = new Mesh(new BoxGeometry(0.18, 0.12, 0.2), new MeshStandardMaterial());
  mirL.name = "sedan_mirror_L";
  mirL.position.set(1.38, 1.05, 0.55);
  const mirR = new Mesh(new BoxGeometry(0.18, 0.12, 0.2), new MeshStandardMaterial());
  mirR.name = "sedan_mirror_R";
  mirR.position.set(-1.38, 1.05, 0.55);
  customCar.add(mirL, mirR);

  // Place rotated in world space to prove world->local transform works seamlessly
  customCar.position.set(42, 3, -19);
  customCar.rotation.y = 0.75;

  const lay = probeVehicleBodyLayout(customCar, "sedan");
  assert.ok(Math.abs(lay.doorHalfW - 1.20) < 0.03, `doorHalfW ignores mirrors (~1.20): ${lay.doorHalfW.toFixed(3)}`);
  assert.ok(Math.abs(lay.roofY - 1.60) < 0.03, `roofY probes exact top (~1.60): ${lay.roofY.toFixed(3)}`);
  assert.ok(Math.abs(lay.frontZ - 2.60) < 0.03, `frontZ probes exact nose (~2.60): ${lay.frontZ.toFixed(3)}`);
  assert.ok(Math.abs(lay.rearZ + 2.60) < 0.03, `rearZ probes exact tail (~-2.60): ${lay.rearZ.toFixed(3)}`);

  const vf = resolveVehicleModel({ kind: "sedan", variant: "taxi", paint: "#00a89c" });
  const mounted = attachVehicleBadges(customCar, "sedan", { modelSpec: vf, variant: "taxi" });
  assert.ok(mounted && mounted.brand === "vinfast" && mounted.mounts.length === 2);
  const f = customCar.getObjectByName("_veh_badge_F");
  const r = customCar.getObjectByName("_veh_badge_R");
  assert.ok(f && r, "front and rear badges mounted");
  // Local holder sits proud of body surface (+0.004 outward + 0.003 face = +0.007)
  assert.ok(f.parent.position.z > 2.60 && f.parent.position.z < 2.62, `front badge proud of surface: ${f.parent.position.z}`);
  assert.ok(r.parent.position.z < -2.60 && r.parent.position.z > -2.62, `rear badge proud of surface: ${r.parent.position.z}`);

  // Re-entrant replacement swaps Toyota -> VinFast cleanly without duplicate _veh_badges
  attachVehicleBadges(customCar, "sedan", { modelSpec: { brand: "Toyota", modelId: "toyota_vios" } });
  let count = 0;
  customCar.traverse((n) => { if (n.name === "_veh_badges") count++; });
  assert.equal(count, 1, "single _veh_badges group after swap");
  assert.equal(customCar.getObjectByName("_veh_badges").userData.brand, "toyota");
}

// 4. Mount badges cleanly onto real vehicles.glb.gz classes & skip non-branded classes
const glbGz = readFileSync(fileURLToPath(new URL("assets/game/chars/vehicles.glb.gz", WEB)));
const glbBuf = gunzipSync(glbGz);
const gltf = await new GLTFLoader().parseAsync(glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength), "");
for (const [kind, modelId, brand, wantCount] of [
  ["sedan", "toyota_vios", "Toyota", 2],
  ["suv", "vinfast_vf8", "VinFast", 2],
  ["bus", "thaco_city_bus", "Thaco", 2],
  ["scooter", "honda_sh160i", "Honda", 2],
  ["underbone", "yamaha_sirius", "Yamaha", 2],
  ["bicycle", "thong_nhat", "Thống Nhất", 1],
]) {
  const root = gltf.scene.getObjectByName(kind)?.clone(true);
  assert.ok(root, `vehicles.glb contains ${kind}`);
  const res = attachVehicleBadges(root, kind, { modelSpec: { modelId, brand } });
  assert.ok(res && res.mounts.length === wantCount, `${kind} mounted ${wantCount} badge(s)`);
  for (const m of res.mounts) {
    root.updateMatrixWorld(true);
    const wp = new Vector3().setFromMatrixPosition(m.mesh.matrixWorld);
    assert.ok(Number.isFinite(wp.x) && Number.isFinite(wp.y) && Number.isFinite(wp.z), `${kind} ${m.side} finite`);
  }
}
for (const skip of ["bagac", "xichlo", "xuong", "boat_motor"]) {
  const root = gltf.scene.getObjectByName(skip)?.clone(true);
  if (root) assert.equal(attachVehicleBadges(root, skip, {}), null, `${skip} has no automotive brand badge`);
}

clearBadgeCache();

// 5. End-to-end chars.js vehicle() mounts badges + livery decals + plates and survives setCharQuality switches
{
  Chars.configure({
    base: WEB.href,
    fetch: async (u) => {
      try {
        const b = readFileSync(fileURLToPath(u));
        return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
      } catch {
        return { ok: false, status: 404 };
      }
    },
  });
  await Chars.loadChars();
  const vfSpec = resolveVehicleModel({ kind: "sedan", variant: "taxi", livery: "ev_cyan" });
  const plateSpec = makePlateSpec({ stateAbbr: "HCM", kind: "sedan", variant: "taxi", seed: 5, localOnly: true });
  const taxi = Chars.vehicle("sedan", { paint: "#00a89c", variant: "taxi", livery: "ev_cyan", modelSpec: vfSpec, plateSpec });
  assert.ok(taxi && taxi.badge === "vinfast");
  const bF = taxi.object.getObjectByName("_veh_badge_F");
  const bR = taxi.object.getObjectByName("_veh_badge_R");
  assert.ok(bF && bR);
  assert.equal(bF.material.transparent, true);
  assert.ok(bF.material.alphaTest >= 0.2);
  // Front & rear sedan emblems mount on grille/trunk fascia cleanly clear of hood/decklid and plates
  const pR = taxi.object.getObjectByName("_veh_plate_R");
  assert.ok(bF.parent.position.y < 0.60, `sedan grille emblem on nose fascia: y=${bF.parent.position.y.toFixed(3)}`);
  assert.ok(bR.parent.position.y > pR.parent.position.y + 0.12 && bR.parent.position.y < 0.81,
    `sedan trunk emblem clear above rear plate and below decklid: bR=${bR.parent.position.y.toFixed(3)}, pR=${pR.parent.position.y.toFixed(3)}`);
  assert.ok(taxi.object.getObjectByName("_veh_plate_F") && taxi.object.getObjectByName("_veh_plate_R"));
  assert.ok(taxi.object.getObjectByName("_var_taxi") && taxi.object.getObjectByName("_var_livery"));
  const doorDecal = taxi.object.getObjectByName("_var_livery").children[0];
  assert.ok(doorDecal && doorDecal.scale.x <= 1.35, `narrow door decal avoids wheel arch (${doorDecal?.scale.x})`);

  const decalMatsBefore = [];
  taxi.object.traverse((n) => {
    if (n.isMesh && /^_var_decal_|^_veh_badge|^_veh_plate/.test(n.material?.name || "")) decalMatsBefore.push([n, n.material]);
  });
  assert.ok(decalMatsBefore.length >= 6, `expected >= 6 plate/badge/decal meshes, got ${decalMatsBefore.length}`);
  Chars.setCharQuality("clean");
  Chars.setCharQuality("real");
  for (const [mesh, mat] of decalMatsBefore) {
    assert.equal(mesh.material, mat, `setCharQuality preserved ${mat.name}`);
  }

  // Test bus header + ambulance + police + delivery + pooled setLivery swap
  const bus = Chars.vehicle("bus", { paint: "#1b4f8a", livery: "city_bus_blue", modelSpec: resolveVehicleModel({ kind: "bus", paint: "#1b4f8a" }) });
  assert.ok(bus.badge === "samco" && bus.object.getObjectByName("_var_bus_header"));
  bus.setLivery(null, "city_bus_red", "#b92b27", resolveVehicleModel({ kind: "bus", paint: "#b92b27" }));
  assert.equal(bus.badge, "thaco");

  const amb = Chars.vehicle("suv", { variant: "ambulance" });
  assert.ok(amb.object.getObjectByName("_var_ambulance"));
  const cop = Chars.vehicle("sedan", { variant: "police" });
  assert.ok(cop.object.getObjectByName("_var_police"));
  const del = Chars.vehicle("underbone", { variant: "delivery" });
  assert.ok(del.object.getObjectByName("_var_delivery"));

  taxi.dispose(); bus.dispose(); amb.dispose(); cop.dispose(); del.dispose();
  clearBadgeCache();
}

{ // a board follows the panel it is laid on, reads from outside, and is not put over a window
  const body = (skin) => { const o = new Group(); for (const [z, x, h] of skin) { const m = new Mesh(new BoxGeometry(2 * x, h, 0.5), new MeshStandardMaterial()); m.name = "body"; m.position.set(0, h / 2, z); o.add(m); } return o; };
  const at = { w: 1.2, h: 0.2, y: 0.7, z: 0 }, lay = (o) => probeVehicleBodyLayout(o, "sedan");
  const a = body([[-0.5, 0.8, 1.4], [0, 0.83, 1.4], [0.5, 0.81, 1.4]]), g = fitBoard(a, "t_a", lay(a), 1, at), r = fitBoard(a, "t_a", lay(a), -1, at), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) assert.ok(Math.abs(p.getX(i) - (Math.abs(p.getZ(i)) < 0.25 ? 0.83 : p.getZ(i) < 0 ? 0.8 : 0.81) - 0.009) < 1e-3 || Math.abs(Math.abs(p.getZ(i)) - 0.25) < 0.02, "9 mm off the panel");
  assert.ok(p.getZ(0) > p.getZ(10) && r.attributes.position.getZ(0) < r.attributes.position.getZ(10) && g.attributes.normal.getX(5) > 0.9 && r.attributes.normal.getX(5) < -0.9, "text left to right from outside, facing out");
  const b = body([[-0.5, 0.8, 1.4], [0, 0.8, 0.5], [0.5, 0.8, 1.4]]); assert.equal(fitBoard(b, "t_b", lay(b), 1, at), null, "no board over an opening");
  assert.ok(Math.abs(frontAt(a, lay(a), 0, 0.7) - 0.75) < 1e-6 && frontAt(a, lay(a), 0, 3) === null);
}
// its own ray along an axis finds what three's Raycaster finds, on turned, scaled and mirrored parts
{
  const g = new Group(), m1 = new Mesh(new SphereGeometry(0.8, 60, 40), new MeshStandardMaterial()), m2 = new Mesh(new TorusKnotGeometry(0.6, 0.2, 200, 20), new MeshStandardMaterial()), meshes = [m1, m2];
  m1.position.set(0.2, 1, 0.4); m1.scale.set(-1, 1, 1.4); m2.position.set(0, 1, -0.3); m2.rotation.set(0.3, 1, 0); g.add(m1, m2); g.position.set(40, 3, -90); g.rotation.set(0.05, 2, 0.02); g.updateMatrixWorld(true);
  const lay = { meshes, max: new Vector3(0, 0, 3) }, inv = new Matrix4().copy(g.matrixWorld).invert(), rc = new Raycaster(); let hits = 0;
  for (let i = 0; i < 200; i++) {
    const x = ((i * 0.618) % 1) * 2.4 - 1.2, y = ((i * 0.377) % 1) * 2.4, a = frontAt(g, lay, x, y); rc.set(new Vector3(x, y, 3.5).applyMatrix4(g.matrixWorld), new Vector3(0, 0, -1).transformDirection(g.matrixWorld));
    const h = rc.intersectObjects(meshes, false)[0], b = h ? h.point.applyMatrix4(inv).z : null; if (b != null) hits++; assert.ok(a === b || Math.abs(a - b) < 1e-3, `ray ${i}: ${a} ${b}`);
  }
  assert.ok(hits > 60);
}
console.log("veh_badges.test.mjs PASS");
