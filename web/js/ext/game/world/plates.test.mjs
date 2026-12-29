// node web/js/ext/game/world/plates.test.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Box3, Group, Mesh, BoxGeometry, MeshStandardMaterial, Object3D, Vector3 } from "../../../vendor/three/three.module.js";
import { GLTFLoader } from "../../../vendor/three/addons/loaders/GLTFLoader.js";
import {
  PROVINCE_PLATES,
  PLATE_CACHE_CAP,
  attachVehiclePlates,
  clearPlateTextureCache,
  dropVehiclePlates,
  getPlateAssets,
  makePlateSpec,
  plateTextureCacheSize,
  provincePlateCodes,
  stateAbbrFromCityId,
} from "./plates.js";

const WEB = new URL("../../../../", import.meta.url);
const readJson = (rel) => JSON.parse(readFileSync(fileURLToPath(new URL(rel, WEB)), "utf8"));

// 1. All 34 states.json provinces & all 65 manifest cities mapped accurately
const states = readJson("data/states.json");
assert.equal(states.length, 34);
for (const s of states) {
  assert.ok(PROVINCE_PLATES[s.abbr], `missing PROVINCE_PLATES entry for ${s.abbr}`);
  const codes = provincePlateCodes(s.abbr);
  assert.ok(codes.length >= 1, `empty codes for ${s.abbr}`);
  for (const c of codes) assert.match(c, /^\d{2}$/, `invalid numeric code ${c} for ${s.abbr}`);
}
assert.deepEqual(provincePlateCodes("HN"), ["29", "30", "31", "32", "33", "40"]);
for (const c of ["41", "50", "51", "52", "53", "54", "55", "56", "57", "58", "59", "61", "72"]) {
  assert.ok(provincePlateCodes("HCM").includes(c), `HCM includes ${c}`);
}
assert.deepEqual(provincePlateCodes("DNA"), ["43", "92"]);
assert.deepEqual(provincePlateCodes("HUE"), ["75"]);
assert.deepEqual(provincePlateCodes("CTH"), ["65", "83", "95"]);
assert.deepEqual(provincePlateCodes("LDO"), ["49", "48", "86"]);

const manifest = readJson("data/game/manifest.json");
for (const city of manifest.cities) {
  const abbr = stateAbbrFromCityId(city.id);
  assert.equal(abbr, city.state_abbr, `cityId ${city.id} resolves to ${city.state_abbr}`);
}

// 2. Plate spec schemes, formats, determinism, 85/15 mix, non-plated classes
for (const k of ["bicycle", "xuong", "boat_motor"]) {
  assert.equal(makePlateSpec({ stateAbbr: "HN", kind: k, seed: 1 }), null, `${k} has no plate`);
}

const pCar = makePlateSpec({ stateAbbr: "HN", kind: "sedan", seed: 11, id: "veh_11", localOnly: true });
assert.equal(pCar.scheme, "white");
assert.equal(pCar.format, "car");
assert.match(pCar.text, /^(29|30|31|32|33|40)[A-Z]-\d{3}\.\d{2}$/);
assert.equal(pCar.lines.length, 1);
assert.equal(pCar.linesShort.length, 2);
assert.deepEqual(
  pCar,
  makePlateSpec({ stateAbbr: "HN", kind: "sedan", seed: 11, id: "veh_11", localOnly: true }),
  "deterministic makePlateSpec"
);

const pMoto = makePlateSpec({ stateAbbr: "HCM", kind: "scooter", seed: 42, id: "m_42", localOnly: true });
assert.equal(pMoto.scheme, "white");
assert.equal(pMoto.format, "moto");
assert.equal(pMoto.lines.length, 2);
assert.match(pMoto.text, /^\d{2}[A-Z][A-Z0-9]-\d{3}\.\d{2}$/);

for (const v of ["taxi", "bus", "delivery", "ridehail"]) {
  const ps = makePlateSpec({ stateAbbr: "DNA", kind: v === "delivery" || v === "ridehail" ? "underbone" : "sedan", variant: v, seed: 5, localOnly: true });
  assert.equal(ps.scheme, v === "taxi" || v === "bus" ? "yellow" : "white", `${v}: yellow is for cars alone (79/2024, 37.5d)`);
}
for (const v of ["police", "police_moto", "ambulance"]) {
  const ps = makePlateSpec({ stateAbbr: "HN", kind: v === "police_moto" ? "underbone" : "sedan", variant: v, seed: 5 });
  assert.equal(ps.scheme, "blue", `${v} should be blue official scheme`);
  assert.ok(provincePlateCodes("HN").includes(ps.provinceCode) || ps.provinceCode === "80");
}
assert.equal(makePlateSpec({ stateAbbr: "HUE", kind: "xichlo", seed: 7, localOnly: true }).scheme, "white");
assert.equal(makePlateSpec({ stateAbbr: "HUE", kind: "bagac", seed: 7, localOnly: true }).scheme, "white");

// ~85% local / ~15% visitor mix over 400 sampled vehicles
let visitors = 0;
const hcmCodes = new Set(provincePlateCodes("HCM"));
for (let i = 0; i < 400; i++) {
  const s = makePlateSpec({ stateAbbr: "HCM", kind: i % 2 ? "sedan" : "scooter", seed: i, id: `sample_${i}` });
  if (s.special || s.scheme === "blue") continue; // (the army, embassies: not a town's own code)
  if (s.isVisitor) {
    visitors++;
    assert.notEqual(s.stateAbbr, "HCM");
  } else {
    assert.ok(hcmCodes.has(s.provinceCode));
  }
}
assert.ok(visitors >= 35 && visitors <= 95, `expected ~15% visitors out of 400, got ${visitors}`);

// 3. LRU CanvasTexture cache cap <= 96 (tested with mock 2D canvas document + headless fallback)
clearPlateTextureCache();
assert.equal(plateTextureCacheSize(), 0);
const draws = [];
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, "canvas");
    const c = {
      width: 0,
      height: 0,
      getContext() {
        return {
          clearRect() {},
          createLinearGradient() { return { addColorStop() {} }; },
          fillRect() {},
          beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {},
          arc() {}, stroke() {}, fill() {}, save() {}, restore() {},
          fillText(txt) { draws.push(txt); },
        };
      },
    };
    return c;
  },
};
try {
  for (let i = 0; i < 150; i++) {
    const s = makePlateSpec({ stateAbbr: "HN", kind: i % 3 === 0 ? "sedan" : "scooter", seed: 1000 + i, id: `lru_${i}` });
    getPlateAssets(s, s.format === "moto" ? "moto" : "long");
  }
  assert.ok(plateTextureCacheSize() <= PLATE_CACHE_CAP && plateTextureCacheSize() === 96, `cache capped at 96 (got ${plateTextureCacheSize()})`);
  // a plate on a vehicle that still stands is never let go: the oldest unworn one goes, the worn ones once their vehicle is gone
  const { Object3D } = await import("../../../vendor/three/three.module.js"), gone = new Set(), fit = { plate_R: { size: [0.19, 0.14], pos: [0, 0.6, -0.9], rot: [0, 3.14] } }, num = (i) => makePlateSpec({ stateAbbr: "HN", kind: "scooter", seed: 5000 + i, id: `worn_${i}` });
  const stands = Array.from({ length: 30 }, (_, i) => { const m = attachVehiclePlates(new Object3D(), "scooter", num(i), { fit }), t = m.mounts[0].entry.texture; t.addEventListener("dispose", () => gone.add(i)); return m; });
  for (let i = 100; i < 300; i++) getPlateAssets(num(i), "moto");
  assert.equal(gone.size, 0, `none of 30 standing vehicles' plates let go (${gone.size} were)`); assert.equal(plateTextureCacheSize(), PLATE_CACHE_CAP);
  for (const m of stands) dropVehiclePlates(m.group); for (let i = 300; i < 420; i++) getPlateAssets(num(i), "moto");
  assert.equal(gone.size, 30, `all let go after their vehicles went (${gone.size})`); assert.equal(plateTextureCacheSize(), PLATE_CACHE_CAP);
  assert.equal(draws.length > 150, true, "2D canvas rendered plate text");
} finally {
  delete globalThis.document;
  clearPlateTextureCache();
}
// Headless fallback works cleanly too
const hl = getPlateAssets(pCar, "long");
assert.ok(hl.texture && hl.material);
clearPlateTextureCache();

// 4. Mount 3D plates onto real vehicles.glb.gz (fallback path) AND simulated GLB anchors
const glbGz = readFileSync(fileURLToPath(new URL("assets/game/chars/vehicles.glb.gz", WEB)));
const glbBuf = gunzipSync(glbGz);
const loader = new GLTFLoader();
const gltf = await loader.parseAsync(glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength), "");
const byName = new Map();
for (const child of gltf.scene.children) byName.set(child.name, child);

for (const kind of ["sedan", "suv", "bus", "scooter", "underbone", "bagac", "xichlo"]) {
  const root = byName.get(kind)?.clone(true);
  assert.ok(root, `vehicles.glb contains ${kind}`);
  const spec = makePlateSpec({ stateAbbr: "HCM", kind, seed: 77, id: `veh_${kind}`, localOnly: true });
  const attached = attachVehiclePlates(root, kind, spec);
  assert.ok(attached && attached.mounts.length >= 1, `${kind} mounted plate(s)`);
  const rear = root.getObjectByName("_veh_plate_R");
  assert.ok(rear, `${kind} has rear plate _veh_plate_R`);
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root);
  const rearPos = new Vector3().setFromMatrixPosition(rear.matrixWorld);
  assert.ok(Number.isFinite(rearPos.x) && Number.isFinite(rearPos.y) && Number.isFinite(rearPos.z), `${kind} rear finite`);
  assert.ok(rearPos.y >= box.min.y - 0.05 && rearPos.y <= box.max.y + 0.05, `${kind} rear Y within bounds`);
  if (kind === "sedan" || kind === "suv" || kind === "bus") {
    assert.ok(root.getObjectByName("_veh_plate_F"), `${kind} has front plate _veh_plate_F`);
  } else {
    assert.equal(root.getObjectByName("_veh_plate_F"), undefined, `${kind} rear plate only (VN traffic law)`);
  }
  // Re-attach cleanly replaces prior group
  attachVehiclePlates(root, kind, spec);
  let plateGroups = 0;
  root.traverse((n) => { if (n.name === "_veh_plates") plateGroups++; });
  assert.equal(plateGroups, 1, `${kind} single _veh_plates group on re-attach`);
}
// Bicycle never mounts plates
const bikeRoot = byName.get("bicycle")?.clone(true);
if (bikeRoot) {
  assert.equal(attachVehiclePlates(bikeRoot, "bicycle", makePlateSpec({ kind: "sedan" })), null);
}

// Simulated GLB anchors (<id>_plate_F, <id>_plate_R) with userData.size and outward-normal safety
{
  const root = new Group();
  const body = new Mesh(new BoxGeometry(1.8, 1.4, 4.4), new MeshStandardMaterial());
  body.position.y = 0.8;
  root.add(body);
  const aF = new Object3D();
  aF.name = "sedan_plate_F";
  aF.position.set(0, 0.36, 2.21);
  aF.userData = { anchor: "plate_F", size: [0.52, 0.11] };
  root.add(aF);
  // Intentional identity quaternion on rear anchor to test rear outward-normal correction
  const aR = new Object3D();
  aR.name = "sedan_plate_R";
  aR.position.set(0, 0.44, -2.21);
  aR.userData = { anchor: "plate_R", size: [0.33, 0.165] };
  root.add(aR);

  const attached = attachVehiclePlates(root, "sedan", pCar);
  assert.ok(attached);
  assert.equal(attached.mounts.every((m) => m.fromAnchor), true, "used GLB anchors");
  assert.equal(attached.mounts.find((m) => m.side === "F").layout, "long");
  assert.equal(attached.mounts.find((m) => m.side === "R").layout, "short");

  root.updateMatrixWorld(true);
  const fwdF = new Vector3(0, 0, 1).applyQuaternion(root.getObjectByName("_veh_plate_F").getWorldQuaternion(new Group().quaternion));
  const fwdR = new Vector3(0, 0, 1).applyQuaternion(root.getObjectByName("_veh_plate_R").getWorldQuaternion(new Group().quaternion));
  assert.ok(fwdF.z > 0.9, "front anchor faces +Z");
  assert.ok(fwdR.z < -0.9, "rear anchor flipped to face -Z");
}

// The places fitted on the shipped body (manifest `plates`) go before the file's own nodes, with the strut and the bracket
{
  const root = new Group();
  const a = new Object3D();
  a.name = "bike_plate_R";
  a.position.set(0, 0.4, -1.3);
  a.userData = { anchor: "plate_R", size: [0.16, 0.118] };
  root.add(a);
  const fitted = { plate_R: { pos: [0, 0.62, -0.9], rot: [-0.24, Math.PI, 0], size: [0.19, 0.14], arm: [[0.66, 0.9], [0.7, 0.8]] } };
  attachVehiclePlates(root, "bike", makePlateSpec({ vclass: "moto", stateAbbr: "HCM", seed: 7 }), { fit: fitted });
  root.updateMatrixWorld(true);
  const p = root.getObjectByName("_veh_plate_R").getWorldPosition(new Vector3());
  assert.ok(Math.abs(p.y - 0.62) < 0.01 && Math.abs(p.z + 0.9) < 0.012, `fitted place, not the file's: ${p.toArray()}`);
  const n = new Vector3(0, 0, 1).applyQuaternion(root.getObjectByName("_veh_plate_R").getWorldQuaternion(new Group().quaternion));
  assert.ok(n.z < -0.9 && n.y > 0.1, "faces back and a little up");
}

// 5. Every kind the circulars list can be made, for a car and a motorbike, with a number nobody has
{
  const law = readJson("data/law/plates.json"), text = (plate, kind = "sedan", seed = 3) => makePlateSpec({ stateAbbr: "HN", kind, seed, plate });
  const want = { army: /^AB-\d\d-\d\d$/, kt: /^\d\dKT-\d{3}\.\d\d$/, ng: /^80-9[567]\d-NG-\d\d$/, qt: /^80-9[567]\d-QT-\d\d$/, cv: /^80-9[567]\d-CV-\d\d$/, nn: /^(29|3\d|40)-9[567]\d-NN-\d\d$/,
    rm: /^\d\dRM-/, cd: /^\d\dCD-/, hc: /^\d\dHC-/, temp: /^T\d\d-\d{3}\.\d\d$/, event: /^\d\d-\d{3}\.\d\d$/ };
  for (const q of Object.keys(law.kinds)) {
    if (["private", "business", "gov"].includes(q)) continue;
    assert.ok(want[q], `a check for ${q}`); assert.match(text(q).text, want[q]); assert.equal(text(q).special, q);
    assert.equal(text(q, "scooter").lines.length, 2);
  }
  assert.equal(text("army").scheme, "red"); assert.match(text("army", "scooter").text, /^AB-\d{3}$/);
  for (const k of Object.values(law.kinds)) assert.ok(k.name && k.colour && law.sizes[k.size] && k.src);
  // the few in ten thousand: seen in a big town, never most; embassies in the capital
  const n = { HN: {}, CMA: {} };
  for (const st of ["HN", "CMA"]) for (let i = 0; i < 20000; i++) { const s = makePlateSpec({ stateAbbr: st, kind: "sedan", seed: i }), q = s.special || s.scheme; n[st][q] = (n[st][q] || 0) + 1; }
  assert.ok(n.HN.white > 18000 && n.HN.army > 30 && n.HN.ng > 20 && n.HN.blue > 100, JSON.stringify(n.HN)); assert.ok(!n.CMA.ng && n.CMA.army > 30, JSON.stringify(n.CMA));
  assert.equal(makePlateSpec({ kind: "sedan", seed: 1, catalogId: "car_vinfast_vf5" }).sticker, "green"); assert.notEqual(makePlateSpec({ kind: "sedan", seed: 1, catalogId: "car_vinfast_fadil" }).sticker, "green");
  assert.equal(makePlateSpec({ kind: "sedan", variant: "truck", seed: 1, catalogId: "truck_howo_container40" }).rear.special, "rm");
}

clearPlateTextureCache();
console.log("plates.test.mjs PASS");
