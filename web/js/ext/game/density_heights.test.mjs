import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { debiasGhslRows, touchingBuildings } from "./heights.js";
import { effectiveDensity, buildingShareDensity, localDensityAt, crowdTargets, parkCrowdCount, roadLengthM } from "./density.js";
import { lookTags } from "./logic.js";
import { crowds } from "./world/place.js";

const rect = (hDm, src, x0, y0, w, h) => [hDm, src, x0, y0, x0 + w, y0, x0 + w, y0 + h, x0, y0 + h];

// 1. debiasGhslRows: non-mutating copy & mapped source preservation
{
  const input = [
    rect(480, 1, 5, 5, 40, 40),   // 1600 m^2 @ 48 m mapped tower
    rect(160, 3, 60, 10, 20, 20), // 400 m^2 GHSL large detached (attached=false, area=400 >= 220)
    rect(160, 3, 10, 60, 4, 5),   // 20 m^2 GHSL detached tiny (< 25 m^2 -> always 1 floor = 32 dm)
    rect(192, 3, 60, 60, 10, 15), // 150 m^2 GHSL detached mid (< 220 m^2 -> max 2 floors <= 64 dm)
    rect(70, 4, 200, 10, 10, 10), // MS mapped height preserved
    rect(0, 0, 220, 10, 10, 10),  // zero height preserved
  ];
  const snap = JSON.stringify(input);
  const out = debiasGhslRows(input);
  assert.equal(JSON.stringify(input), snap, "debiasGhslRows must not mutate input");
  assert.equal(out[0][0], 480, "src=1 unchanged");
  assert.equal(out[4][0], 70, "src=4 unchanged");
  assert.equal(out[5][0], 0, "src=0 unchanged");
  assert.equal(out[2][0], 32, "detached < 25 m^2 forced to 1 floor (32 dm)");
  assert.ok(out[3][0] >= 32 && out[3][0] <= 64, `detached < 220 m^2 capped at 2 floors (got ${out[3][0]})`);
  // Because cell (0,0) has a huge 48 m mapped tower in a cell_h~16 m cell, unmappedShare hits 0.35 -> 400m2 GHSL shrinks!
  assert.ok(out[1][0] < 160, `tall mapped tower shrinks src=3 cell siblings (got ${out[1][0]} < 160)`);
  assert.equal(out[1][0] % 32, 0, "de-biased height snaps to integer 3.2 m floors (multiples of 32 dm)");
}

// 2. Attached vs detached + tag rules
{
  const attachedRows = [
    rect(160, 3, 10, 10, 10, 15),     // 150 m^2
    rect(160, 3, 20.4, 10, 10, 15),   // within 0.4 m < 0.8 m pad -> attached!
    rect(160, 3, 60, 60, 10, 15),     // 40 m away -> detached (< 220 m^2 -> capped <= 64)
  ];
  const att = touchingBuildings(attachedRows);
  assert.deepEqual(att, [true, true, false]);
  const deb = debiasGhslRows(attachedRows);
  assert.ok(deb[2][0] <= 64, `detached <220 capped <= 64 (got ${deb[2][0]})`);
  // Attached row can exceed 2 floors when GHSL cell height is high (16 m = 5 floors)
  assert.ok(deb[0][0] >= 96 && deb[1][0] >= 96, `attached row keeps proportional height (got ${deb[0][0]}, ${deb[1][0]})`);

  // Different minHeight keeps vertically separated parts detached
  const stackedTags = [{ min: 0 }, { min: 12 }, {}];
  assert.deepEqual(touchingBuildings(attachedRows, stackedTags), [false, false, false]);

  // Religious tag -> 64 dm, shed -> 32 dm
  const tagRows = [rect(192, 3, 5, 5, 25, 25), rect(192, 3, 50, 50, 8, 8)];
  const tagMeta = [{ type: "religious" }, { building: "shed" }];
  const tOut = debiasGhslRows(tagRows, tagMeta);
  assert.equal(tOut[0][0], 64);
  assert.equal(tOut[1][0], 32);
}

// 3. Fast pre-scan, non-mutation copy-on-write, canonical multi-cell dedup, & large-N parity on hcm.json / hn.json
{
  const noGhsl = [rect(120, 1, 0, 0, 10, 10), rect(70, 4, 20, 0, 10, 10), rect(0, 3, 40, 0, 10, 10)];
  const noOut = debiasGhslRows(noGhsl);
  assert.notEqual(noOut, noGhsl, "fast pre-scan still returns a fresh outer array");
  noOut.push(rect(32, 1, 60, 0, 5, 5));
  assert.equal(noGhsl.length, 3, "pushing to fast pre-scan result does not mutate input array");

  // Large multi-cell spanning footprints (cross multiple 40 m grid cells) test canonical cell deduplication
  const spanA = rect(160, 3, 35, 35, 60, 60);  // spans gx 0..2, gy 0..2
  const spanB = rect(160, 3, 95.4, 35, 50, 60); // overlaps gx 2 across gy 0..2, within 0.4 m
  assert.deepEqual(touchingBuildings([spanA, spanB]), [true, true]);

  const hcm = JSON.parse(readFileSync(new URL("../../../data/game/hcm.json", import.meta.url)));
  const t0 = performance.now();
  const out = debiasGhslRows(hcm.buildings.slice(0, 6000));
  const dt = performance.now() - t0;
  assert.equal(out.length, Math.min(6000, hcm.buildings.length));
  assert.ok(dt < 500, `debiasGhslRows fast enough on 6k buildings (${dt.toFixed(1)} ms)`);
  const src3 = out.filter((r) => r[1] === 3 && r[0] > 0);
  assert.ok(src3.every((r) => r[0] >= 32), "every positive src=3 row >= 1 floor (32 dm)");

  // Full 15.8k-row hn.json parity + non-mutation + idempotence check
  const hn = JSON.parse(readFileSync(new URL("../../../data/game/hn.json", import.meta.url)));
  const hnTags = lookTags(hn.look);
  const sampleBefore = hn.buildings.slice(0, 50).map((r) => r.slice());
  const t1 = performance.now();
  const hnOut = debiasGhslRows(hn.buildings, hnTags);
  const dtHn = performance.now() - t1;
  assert.equal(hnOut.length, hn.buildings.length);
  assert.ok(dtHn < 350, `hn.json full 15.8k de-bias runs quickly (${dtHn.toFixed(1)} ms)`);
  for (let i = 0; i < 50; i++) assert.deepEqual(hn.buildings[i], sampleBefore[i], "input rows stay unmutated");
  let changed = 0, unchangedShared = 0;
  for (let i = 0; i < hnOut.length; i++) {
    if (hnOut[i][0] !== hn.buildings[i][0]) {
      changed++;
      assert.notEqual(hnOut[i], hn.buildings[i], "changed row must be cloned");
    } else {
      unchangedShared++;
      assert.equal(hnOut[i], hn.buildings[i], "unchanged row shares reference cleanly");
    }
  }
  // (only GHSL cell heights, src 3, are de-biased: since hn has Google's measured heights (src 5, 16,047 of 17,145 rows)
  // some 560 rows still carry GHSL's, where it was 15,356)
  const ghsl = hn.buildings.filter((r) => r[1] === 3).length;
  assert.ok(ghsl > 100 && changed > 0.8 * ghsl && changed <= ghsl && unchangedShared >= hnOut.length - ghsl, `copy-on-write split (changed=${changed} of ${ghsl} GHSL rows, shared=${unchangedShared})`);
  // Repeated deterministic run produces exact same heights across all 15,833 rows
  const hnOut2 = debiasGhslRows(hn.buildings, hnTags);
  for (let i = 0; i < hnOut.length; i++) assert.equal(hnOut2[i][0], hnOut[i][0], `deterministic height at row ${i}`);

  // In-place mode produces identical heights without cloning outer array or rows
  const hnClone = hn.buildings.map((r) => r.slice());
  const rowRefs = hnClone.slice();
  const hnInPlace = debiasGhslRows(hnClone, hnTags, 100, 3.2, true);
  assert.equal(hnInPlace, hnClone, "inPlace=true returns original outer array");
  for (let i = 0; i < hnOut.length; i++) {
    assert.equal(hnInPlace[i], rowRefs[i], `inPlace=true mutates row ${i} without cloning`);
    assert.equal(hnInPlace[i][0], hnOut[i][0], `inPlace=true height matches non-mutating mode at row ${i}`);
  }
  const emptyInPlace = [];
  assert.equal(debiasGhslRows(emptyInPlace, null, 100, 3.2, true), emptyInPlace);
  assert.equal(debiasGhslRows(noGhsl, null, 100, 3.2, true), noGhsl);
}

// 4. density.js checks
{
  assert.equal(effectiveDensity(0, 0), 0);
  assert.equal(Math.round(effectiveDensity(8000, 2000)), 4000);
  assert.equal(Math.round(effectiveDensity(500, 4000)), Math.round(Math.sqrt(2000 * 4000)));

  assert.equal(buildingShareDensity([], 1500), 0);
  const sparse = [rect(32, 1, 0, 0, 10, 10)];
  const dense = [rect(320, 1, 0, 0, 400, 400)];
  assert.ok(buildingShareDensity(dense, 1500) > buildingShareDensity(sparse, 1500));

  const pop = JSON.parse(readFileSync(new URL("../../../data/game/pop.json", import.meta.url)));
  const hcmPop = pop.cities.hcm;
  const laiPop = pop.cities["lai-chau"];
  assert.ok(localDensityAt(hcmPop, 1500, 0, 0) > localDensityAt(laiPop, 1500, 0, 0));

  const busy = crowdTargets(effectiveDensity(hcmPop.busiest, hcmPop.around), { sidewalkM: 50000, laneM: 80000 });
  assert.equal(busy.walkers, 220);
  assert.equal(busy.vehicles, 420);

  const quiet = crowdTargets(0, { sidewalkM: 50000, laneM: 80000 });
  assert.equal(quiet.walkers, 12);
  assert.equal(quiet.vehicles, 16);

  const capped = crowdTargets(20000, { sidewalkM: 30, laneM: 75 });
  assert.equal(capped.walkers, 5);
  assert.equal(capped.vehicles, 3);

  const empty = crowdTargets(20000, { sidewalkM: 0, laneM: 0 });
  assert.equal(empty.walkers, 0);
  assert.equal(empty.vehicles, 0);

  assert.equal(roadLengthM([[1, 0, 0, 100, 0], [5, 0, 0, 50, 0]], 4), 100);
  assert.equal(roadLengthM([[1, 0, 0, 100, 0], [5, 0, 0, 50, 0]], 5), 150);
}

// 5. parkCrowdCount & crowds(C, sp, popRec)
{
  const pop = JSON.parse(readFileSync(new URL("../../../data/game/pop.json", import.meta.url)));
  const hcmPop = pop.cities.hcm;
  const bigPark = [0, 0, 200, 0, 200, 200, 0, 200];
  const tinyPatch = [0, 0, 3, 0, 3, 3, 0, 3];
  assert.equal(parkCrowdCount(null, 1500, bigPark), 0);
  assert.equal(parkCrowdCount(hcmPop, 1500, tinyPatch), 0);
  const cnt = parkCrowdCount(hcmPop, 1500, bigPark);
  assert.ok(cnt > 0 && cnt <= 48, `parkCrowdCount in [1..48] (got ${cnt})`);

  const sp = { wet: () => false, hit: () => false, clear: () => 5 };
  const manyParks = Array.from({ length: 10 }, (_, i) => {
    const ox = -1200 + i * 240;
    return [ox, 0, ox + 200, 0, ox + 200, 200, ox, 200];
  });
  const baseOnly = crowds({ half_m: 1500, parks: manyParks }, sp, null);
  assert.equal(baseOnly.length, 0);
  const filled = crowds({ half_m: 1500, parks: manyParks }, sp, hcmPop);
  assert.ok(filled.length > 0 && filled.length <= 96, `scene park crowd capped <= 96 (got ${filled.length})`);
}

console.log("density_heights ok");
