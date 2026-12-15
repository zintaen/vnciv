// Unit tests for Photo Mode (lens conversion, landmark detection, journal persistence MAX_PHOTOS=24, stamp dispatch).
// Run: node web/js/ext/game/photo.test.mjs
import assert from "node:assert/strict";
import * as GS from "../../core/gamestate.js";
import * as J from "./journal.js";
import * as P from "./photo.js";

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

const VALID_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP///w==";

// 1. Lens mm <-> FOV conversion
{
  const fov24 = P.mmToFov(24);
  const fov35 = P.mmToFov(35);
  const fov85 = P.mmToFov(85);
  assert.ok(fov24 > fov35 && fov35 > fov85);
  assert.equal(P.fovToMm(fov35), 35);
  assert.equal(P.fovToMm(fov85), 85);
  assert.equal(P.fovToMm(fov24), 24);
}

// 2. Capture near landmark saves to journal (up to 24) and dispatches lm:<city>:<name> stamp + VNĐ bonus
{
  const st = mem();
  const gs = GS.store(st);
  const world = {
    items: [
      { kind: "landmark", x: 100, y: -50, r: 45, data: { name: "Tháp Rùa" } },
      { kind: "landmark", x: 400, y: 400, r: 45, data: { name: "Lăng Bác" } },
    ],
  };
  const C = { map: { x: 1000, y: 500, scale: 1 }, half_m: 300 };

  const res1 = P.recordLandmarkCapture({
    storage: st,
    gs,
    cityId: "hn",
    cityName: "Hà Nội",
    C,
    world,
    px: 112,
    py: -48,
    fov: P.mmToFov(50),
    hour: 17.5,
    dataUrl: VALID_JPEG,
    now: 1_764_558_000_000,
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.landmark.name, "Tháp Rùa");
  assert.equal(res1.stampKey, "lm:hn:Tháp Rùa");
  assert.equal(res1.isNewStamp, true);
  assert.equal(res1.bonusVnd, P.STAMP_BONUS_VND);
  assert.equal(gs.get().stamps["lm:hn:Tháp Rùa"], 1_764_558_000_000);
  assert.equal(gs.get().vnd, GS.DEFAULT_VND + P.STAMP_BONUS_VND);
  assert.equal(gs.get().questProgress.photo_stamps, 1);

  // Second photo at same landmark does NOT double-award stamp bonus
  const res2 = P.recordLandmarkCapture({
    storage: st,
    gs,
    cityId: "hn",
    cityName: "Hà Nội",
    C,
    world,
    px: 112,
    py: -48,
    fov: P.mmToFov(24),
    hour: 8.0,
    dataUrl: VALID_JPEG,
    now: 1_764_558_001_000,
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.isNewStamp, false);
  assert.equal(res2.bonusVnd, 0);
  assert.equal(gs.get().vnd, GS.DEFAULT_VND + P.STAMP_BONUS_VND);

  // Verify MAX_PHOTOS = 24 cap
  assert.equal(J.MAX_PHOTOS, 24);
  for (let i = 0; i < 25; i++) {
    P.recordLandmarkCapture({
      storage: st,
      gs,
      cityId: "hn",
      cityName: "Hà Nội",
      C,
      world,
      px: 0,
      py: 0,
      dataUrl: VALID_JPEG,
      now: 1_764_558_010_000 + i * 1000,
    });
  }
  const j = J.loadJ(st);
  assert.equal(j.photos.length, 24);
  assert.equal(J.landmarkStamps(gs.get().stamps).length, 1);
}

// 3. Canvas frame capture scales down to max 480px
{
  const drawn = [];
  const fakeSrc = { width: 1920, height: 1080 };
  const url = P.captureCanvasFrame(fakeSrc, {
    makeCanvas(w, h) {
      return {
        width: w,
        height: h,
        getContext: () => ({ drawImage: (...args) => drawn.push([w, h, args]) }),
        toDataURL: () => VALID_JPEG,
      };
    },
  });
  assert.equal(url, VALID_JPEG);
  assert.equal(drawn[0][0], 480);
  assert.equal(drawn[0][1], 270);
}

// 4. Photo Mode CSS hides HUD chrome but preserves .gm-toast visibility
{
  const rule = P.CSS.split("\n").find((l) => l.includes(".gm-photomode")) || "";
  assert.ok(rule.includes(".gm-top") && rule.includes(".gm-hud"), "photomode hides HUD chrome");
  assert.ok(!rule.includes(".gm-toast"), "photomode keeps .gm-toast visible");
}

console.log("photo ok");
