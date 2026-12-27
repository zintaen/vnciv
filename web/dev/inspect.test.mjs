// The game's picker (inspect.js): which names, vehicle and measured row a hit belongs to, and what the page says of it.
import assert from "node:assert/strict";
import { buildingAt, measuredInfo, measuredRow, namesOf, rayPost, vehicleOf } from "./inspect.js";
import { archetypeOfModel } from "./assets_from_game.js";

const top = { name: "lmBatch", userData: { spec: { id: "car_x" } }, parent: null };
assert.deepEqual(namesOf({ object: { name: "", parent: top, userData: { geoIds: new Map([["street_lamp@1#0", 4], ["bin@2", 5]]) }, getGeometryIdAt: () => 4, geometry: { name: "" } }, batchId: 9 }), ["street_lamp", "lmBatch"]);
assert.equal(vehicleOf({ userData: {}, parent: top }), "car_x");
assert.equal(archetypeOfModel(["mảnh", "street_lamp"], [{ id: "a", visual: { model: ["x"] } }, { id: "b", visual: { model: "street_lamp" } }]), "b");

const O = { x: 0, y: 1.6, z: 0 }, D = { x: 1, y: 0, z: 0 };
assert.equal(rayPost(O, D, 5, 0, 0.1, 1.75, 0.3), 5);
assert.equal(rayPost(O, D, 5, 0, 0.5, 1.75, 0.3), Infinity, "beside it");
assert.equal(rayPost(O, D, 5, 2, 0, 1.75, 0.3), Infinity, "over it");
assert.equal(rayPost(O, D, -5, 0, 0, 1.75, 0.3), Infinity, "behind the eye");

const C = { buildings: [[120, 1, 0, 0, 10, 0, 10, 10, 0, 10]], buildings_ms: [[60, 4, 20, 0, 30, 0, 30, 5]] };
assert.equal(buildingAt(C, 5, 5)[0], 120); assert.equal(buildingAt(C, 28, 2)[0], 60); assert.equal(buildingAt(C, 15, 5), null);

const doc = { id: "pho", name: "Phố", source: "ảnh mở", measured: "2024 / 2026", photos: [["11", "2024-09-16"], ["22", "2025-04-12"]],
  trees: [{ a: 17.57, o: -8.82, err: 0.2, seen: 2, guess: ["d"], fresh: 2025 }], furniture: [{ t: "bin", a: 40, o: 5, src: "read" }], yards: [{ id: "y" }],
  fronts: [{ side: "left", a0: 60.47, err: 0.15, photo: 0, seen: "inferred", guess: ["roof"], no: "60", shops: [{ a0: 62.75, sign: { a0: 61.03, text: "Cairô", conf: 0.93, photo: 1 } }, { a0: 64, sign: { text: "B" } }] }] };
const sign = measuredRow(doc, "left@60.47/sign@62.75", 63, 7), info = Object.fromEntries(measuredInfo(doc, sign));
assert.equal(info["Vật đo ngoài thực tế"], "biển hiệu: Cairô");
assert.doesNotMatch(info["Độ chắc"], /đoán|suy ra/, "the house's guesses are not the sign's");
assert.match(info["Mã"], /pho · left@60\.47/); assert.match(info["Ngày ảnh"], /2025-04-12.*22/); assert.match(info["Độ chắc"], /0\.15 m.*93%/); assert.equal(info["Nguồn"], "ảnh mở");
assert.equal(measuredRow(doc, "left@60.47", 0, 0).what, "mặt tiền nhà");
const tree = Object.fromEntries(measuredInfo(doc, measuredRow(doc, null, 17.6, -8.8)));
assert.equal(tree["Ngày ảnh"], "năm 2025"); assert.match(tree["Độ chắc"], /2 ảnh; phần đoán \(tên trường\): d/);
assert.equal(measuredRow(doc, "bin@40", 0, 0).rows[0].src, "read"); assert.equal(measuredRow(doc, null, 0, 0), null); assert.equal(measuredRow(doc, "left@1", 0, 0), null);
console.log("inspect ok");
