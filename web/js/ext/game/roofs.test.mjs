// Polygon-clipped roofs (Item 1), slope-safe foundations (Item 4b), and detail/worker rowGround index fix tests.
// Run: node web/js/ext/game/roofs.test.mjs
import assert from "node:assert/strict";
import { ShapeUtils, Vector2 } from "../../vendor/three/three.core.js";
import { convexHull, orientedBox, clipHalf, makeRoof, polygonArea } from "./roofs.js";
import { buildings as buildings0, MAT, kitq, NO_KIT, inside, heightGrid, createBuildScratch, freeBuildScratch, createFarAccum, finishFarAccum, roofLevel } from "./geom.js";
const buildings = (rows, ground, o = {}) => buildings0(rows, ground, { massing: false, ...o }); // (the guessed fronts and roofs)
import { overHim, blocker } from "./logic/collide.js";
import { shapedRoofs, piece } from "./world/shaped.js";
import { buildBuildings } from "./detail/worker.js";

const near = (a, b, e = 1e-5) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

const triAreaFaces = (faces) => {
  let total = 0;
  for (const f of faces) {
    const contour = f.poly.map(([x, y]) => new Vector2(x, y));
    for (const [a, b, c] of ShapeUtils.triangulateShape(contour, [])) {
      const cr = (contour[b].x - contour[a].x) * (contour[c].y - contour[a].y) - (contour[c].x - contour[a].x) * (contour[b].y - contour[a].y);
      assert.ok(cr >= -1e-9, `roof face triangle must be CCW (got cross ${cr})`);
      total += 0.5 * Math.abs(cr);
    }
  }
  return total;
};

const assertPitchUp = (mesh, label) => {
  const gr = mesh.groups.find((g) => g.mat === MAT.PITCH);
  assert.ok(gr && gr.count > 0, `${label}: MAT.PITCH present`);
  const P = mesh.position, I = mesh.index;
  for (let i = gr.start; i < gr.start + gr.count; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    const ux = P[b] - P[a], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vz = P[c + 2] - P[a + 2];
    const ny = uz * vx - ux * vz;
    assert.ok(ny > 0, `${label}: pitch triangle normal faces upward (ny=${ny})`);
  }
};

const vertsOfMat = (mesh, matId) => {
  const gr = mesh.groups.find((g) => g.mat === matId);
  if (!gr) return [];
  const out = [];
  for (let i = gr.start; i < gr.start + gr.count; i++) {
    const vi = mesh.index[i];
    out.push({
      vi,
      x: mesh.position[vi * 3],
      y: mesh.position[vi * 3 + 1],
      z: mesh.position[vi * 3 + 2],
      u: mesh.uv[vi * 2],
      v: mesh.uv[vi * 2 + 1],
    });
  }
  return out;
};

// --- 1. roofs.js primitives: convexHull, orientedBox, clipHalf ------------------------------------------------------
{
  const pts = [[0, 0], [10, 0], [5, 0], [10, 4], [4, 4], [4, 10], [0, 10], [0, 0]];
  const hull = convexHull(pts);
  assert.equal(hull.length, 5, "convexHull strips concave notch, duplicates, and collinear points");
  assert.ok(polygonArea(hull) > 0, "convexHull is CCW");

  // Rotated rectangle (3-4-5 rotated)
  const ang = Math.atan2(3, 4), c = Math.cos(ang), s = Math.sin(ang);
  const rotRect = [[0, 0], [12, 0], [12, 5], [0, 5]].map(([x, y]) => [x * c - y * s, x * s + y * c]);
  const ob = orientedBox(rotRect);
  near(ob.L, 12);
  near(ob.W, 5);
  near(ob.u[0] * ob.v[0] + ob.u[1] * ob.v[1], 0);
  near(ob.u[0] * ob.v[1] - ob.u[1] * ob.v[0], 1);

  const clipped = clipHalf([[0, 0], [10, 0], [10, 10], [0, 10]], { a: 1, b: 0, c: -4 });
  assert.equal(clipped.length, 4);
  near(Math.abs(polygonArea(clipped)), 40);
  assert.equal(clipHalf([[0, 0], [10, 0], [10, 10], [0, 10]], { a: 1, b: 0, c: 1 }).length, 0);
}

// --- 2. makeRoof shapes: trapezoid, pentagon, L-shape, across, skillion, pyramidal, auto, wallTop ------------------
{
  // Trapezoid (angled convex)
  const trap = [[0, 0], [12, 0], [9, 6], [2, 6]];
  const trapArea = Math.abs(polygonArea(trap));
  const rHip = makeRoof(trap, [], "hipped", 2.4);
  assert.equal(rHip.kind, "hipped");
  near(rHip.rise, 2.4);
  assert.equal(rHip.faces.length, 4, "convex trapezoid hipped has 1 face per edge");
  near(triAreaFaces(rHip.faces), trapArea, 1e-4);
  for (const p of trap) near(rHip.heightAt(p), 0, 1e-6);

  // Pentagon (convex 5-gon)
  const pent = [[0, 0], [8, 0], [10, 5], [4, 9], [-2, 5]];
  const pentArea = Math.abs(polygonArea(pent));
  const rPentHip = makeRoof(pent, [], "hipped", 3.0);
  assert.equal(rPentHip.faces.length, 5, "convex pentagon hipped has 5 faces");
  near(triAreaFaces(rPentHip.faces), pentArea, 1e-4);
  for (const p of pent) near(rPentHip.heightAt(p), 0, 1e-6);

  const rPentPyr = makeRoof(pent, [], "pyramidal", 3.0);
  assert.equal(rPentPyr.kind, "hipped", "pyramidal maps to hipped");
  assert.equal(rPentPyr.faces.length, 5);

  const rPentGab = makeRoof(pent, [], "gabled", 2.5);
  assert.equal(rPentGab.kind, "gabled");
  assert.equal(rPentGab.faces.length, 2);
  near(triAreaFaces(rPentGab.faces), pentArea, 1e-4);

  // L-shape (non-convex, minFill = 0.55)
  const lShape = [[0, 0], [12, 0], [12, 4], [4, 4], [4, 10], [0, 10]]; // area 72 / box 120 = 0.60
  const lArea = Math.abs(polygonArea(lShape));
  assert.equal(makeRoof(lShape, [], "gabled", 2.4, 0.75).rise, 0, "L-shape rejected when minFill > fill");
  for (const shape of ["gabled", "hipped", "skillion"]) {
    const rL = makeRoof(lShape, [], shape, 2.4, 0.55);
    assert.equal(rL.kind, shape);
    assert.ok(rL.rise > 0);
    near(triAreaFaces(rL.faces), lArea, 1e-4);
  }
  // Rotated U-shape (multi-component face clipping without bridge triangles)
  const uShape = [[0, 0], [14, 0], [14, 10], [10, 10], [10, 4], [4, 4], [4, 10], [0, 10]];
  const uArea = Math.abs(polygonArea(uShape));
  const rUGab = makeRoof(uShape, [], "gabled", 2.5, 0.55);
  near(triAreaFaces(rUGab.faces), uArea, 1e-4);

  // Gabled across (ridge across the long axis)
  const rect = [[0, 0], [16, 0], [16, 6], [0, 6]];
  const rAutoLong = makeRoof(rect, [], "auto", -1);
  assert.equal(rAutoLong.kind, "gabled", "auto selects gabled when L/W >= 1.8");
  const rAutoWide = makeRoof([[0, 0], [10, 0], [10, 8], [0, 8]], [], "auto", -1);
  assert.equal(rAutoWide.kind, "hipped", "auto selects hipped when L/W < 1.8");

  const rAcross = makeRoof(rect, [], "gabled", 2.4, 0.55, true);
  assert.equal(rAcross.kind, "gabled");
  const wtLong = rAcross.wallTop([0, 0], [16, 0]);
  assert.equal(wtLong.length, 3, "across ridge puts gable peak on long edge");
  near(wtLong[0][1], 0);
  near(wtLong[1][0], 0.5);
  near(wtLong[1][1], 2.4);
  near(wtLong[2][1], 0);
  const wtShort = rAcross.wallTop([16, 0], [16, 6]);
  assert.equal(wtShort.length, 2, "across puts flat eave on short edge");
  near(wtShort[0][1], 0);
  near(wtShort[1][1], 0);

  // Skillion
  const rSkil = makeRoof(rect, [], "skillion", 1.5);
  assert.equal(rSkil.kind, "skillion");
  assert.equal(rSkil.faces.length, 1);
  near(rSkil.heightAt([8, 0]), 0);
  near(rSkil.heightAt([8, 6]), 1.5);
  assert.deepEqual(rSkil.wallTop([16, 0], [16, 6]).map(([t, h]) => [t, +h.toFixed(6)]), [[0, 0], [1, 1.5]]);

  // Flat / holes / narrow
  assert.equal(makeRoof(rect, [], "flat", 2).rise, 0);
  assert.equal(makeRoof(rect, [[[2, 2], [4, 2], [4, 4], [2, 4]]], "gabled", 2).rise, 0);
  assert.equal(makeRoof([[0, 0], [10, 0], [10, 2], [0, 2]], [], "gabled", 2).rise, 0);
}

// --- 3. geom.js buildings(): polygon-clipped roofs, across, skillion, wallTop, tonU UV, detail, far, kit tag -----
{
  const tagMap = new Map();
  // Trapezoid house (area 117 >= 70, W=9 > 8.5 -> st="house") with hip roof
  const trapRow = [70, 1, 0, 0, 16, 0, 13, 9, 3, 9];
  const mTrap = buildings([trapRow], () => 0, { roofs: { house: { hip: 1 } }, detail: true });
  const trapPitch = vertsOfMat(mTrap, MAT.PITCH);
  assert.ok(trapPitch.length > 0, "trapezoid house emits pitched roof");
  assertPitchUp(mTrap, "trapezoid hip");
  for (const v of trapPitch) {
    assert.ok(v.y >= 7 - 1e-5, `trapezoid roof vertex y=${v.y} >= top0`);
    assert.ok(v.u < 500, `hip roof UV u=${v.u} < 500`);
  }
  assert.ok(vertsOfMat(mTrap, MAT.DETAIL).length > 0, "detail=true emits eaveTrim");

  // Pentagon house with gabled roof
  const pentRow = [70, 1, 0, 0, 8, 0, 10, 5, 4, 9, -2, 5];
  const mPent = buildings([pentRow], () => 0, { roofs: { house: { ngoi: 1 } }, detail: true });
  const pentPitch = vertsOfMat(mPent, MAT.PITCH);
  const pentRoofWall = vertsOfMat(mPent, MAT.ROOF);
  assert.ok(pentPitch.length > 0 && pentRoofWall.length > 0, "pentagon ngoi emits MAT.PITCH roof and MAT.ROOF gable walls");
  assertPitchUp(mPent, "pentagon ngoi");
  const pentMaxY = Math.max(...pentPitch.map((v) => v.y));
  const wallMaxY = Math.max(...pentRoofWall.map((v) => v.y));
  near(wallMaxY, pentMaxY, 1e-4, "gable wallTop peak flushes cleanly with roof plane ridge");

  // L-shape house (area 72 / box 120 = 0.60): accepted for house (minFill 0.55), rejected for non-house (minFill 0.65)
  const lRow = [70, 1, 0, 0, 12, 0, 12, 4, 4, 4, 4, 10, 0, 10]; // st="house" (area 72, box.W=10 -> not tube)
  const mLHouse = buildings([lRow], () => 0, { roofs: { house: { ngoi: 1 } }, detail: false });
  assert.ok(vertsOfMat(mLHouse, MAT.PITCH).length > 0, "L-shape house gets pitched roof with minFill=0.55");
  assertPitchUp(mLHouse, "L-shape ngoi");
  assert.equal(vertsOfMat(mLHouse, MAT.DETAIL).length, 0, "detail=false omits eaveTrim");

  const lHallRow = [70, 1, 0, 0, 60, 0, 60, 20, 20, 20, 20, 50, 0, 50]; // area 1800 > 1200 -> st="hall" (minFill 0.65)
  const mLHall = buildings([lHallRow], () => 0, { roofs: { hall: { tonlow: 1 } }, detail: false });
  assert.equal(vertsOfMat(mLHall, MAT.PITCH).length, 0, "L-shape hall (fill 0.60 < 0.65) stays flat");

  // roofOrientation === "across" on narrow rectangle
  const longRow = [70, 1, 0, 0, 16, 0, 16, 6, 0, 6]; // cx=8, cy=3 -> key "8,3"
  tagMap.set("8,3", { type: "house", roof: "gabled", roofOrientation: "across" });
  const mAcross = buildings([longRow], () => 0, { tags: tagMap, detail: false });
  const acrossWalls = vertsOfMat(mAcross, MAT.ROOF);
  const acrossPeaksOnSouth = acrossWalls.filter((v) => Math.abs(v.z - 0) < 1e-4 && v.y > 7.1);
  assert.ok(acrossPeaksOnSouth.length > 0, "across puts gable peak along the long south wall (z=0)");

  // tonU UV offset (>= 1000) for ton & tonlow even at far negative coordinates (-1500, 1200)
  for (const rType of ["ton", "tonlow"]) {
    const key = rType === "ton" ? "tube" : "hall";
    const row = rType === "ton" ? [70, 1, -1500, 1200, -1485, 1200, -1485, 1204, -1500, 1204] : [70, 1, -1500, 1200, -1460, 1200, -1460, 1235, -1500, 1235];
    const mTon = buildings([row], () => 0, { roofs: { [key]: { [rType]: 1 } }, detail: false });
    const pv = vertsOfMat(mTon, MAT.PITCH);
    const rw = vertsOfMat(mTon, MAT.ROOF);
    assert.ok(pv.length > 0, `${rType} emits MAT.PITCH vertices`);
    assertPitchUp(mTon, rType);
    near(Math.max(...rw.map((v) => v.y)), Math.max(...pv.map((v) => v.y)), 1e-4, `${rType} sloped wall flushes with roof peak`);
    assert.ok(pv.every((v) => v.u >= 999.9 && v.u > 500), `${rType} keeps u >= 1000 (> 500.0 shader dispatch) at negative coords`);
  }

  // Kit house with pitched ngoi roof keeps b.tag = kh ? TAG : null on roof + gable wall, side walls untagged
  const kitTube = [100, 1, 0, 0, 4, 0, 4, 15, 0, 15];
  const mKit = buildings([kitTube], () => 0, { roads: [[4, -20, -3, 20, -3]], roofs: { tube: { ngoi: 1 } }, detail: true });
  assert.equal(mKit.kit.length, 1);
  assert.equal(mKit.kit[0].roof, "ngoi");
  const tagged = (vi) => mKit.kitc[vi * 2] !== kitq(NO_KIT);
  for (const v of [...vertsOfMat(mKit, MAT.PITCH), ...vertsOfMat(mKit, MAT.ROOF)]) {
    assert.ok(tagged(v.vi), "kit house pitched roof & gable walls are tagged");
  }
  for (const v of vertsOfMat(mKit, MAT.PLAIN)) {
    assert.ok(!tagged(v.vi), "kit house side walls below top0 remain untagged");
  }

  // opts.far stays fast & flat
  const mFar = buildings([trapRow], () => 0, { roofs: { house: { hip: 1 } }, far: true, detail: false });
  assert.equal(vertsOfMat(mFar, MAT.PITCH).length, 0);
  assert.equal(vertsOfMat(mFar, MAT.DETAIL).length, 0);
}

// --- 4. Item 4b: opts.slopedGround wallBot / eavesH / top0 / kh.g / blocks.g -------------------------------------
{
  const row = [40, 1, 0, 0, 10, 0, 10, 4, 0, 4]; // h = 4 m, tube with road at y=-3 -> spawns kh
  const slope = (x) => 0.5 * x; // gMin = 0, gMax = 5, gCenter = 2.5, diff = 5 > 0.15
  const mSlope = buildings([row], slope, { roads: [[4, -20, -3, 20, -3]], slopedGround: true, detail: false });
  const ys = [];
  for (let i = 1; i < mSlope.position.length; i += 3) ys.push(mSlope.position[i]);
  near(Math.min(...ys), -0.35, 1e-6); // the lowest corner: DIP under its ground
  near(Math.max(...ys), 7.5, 1e-6);  // eavesH = max(4, 5 + 2.5) = 7.5 -> top0 = 0 + 7.5 = 7.5 > gMax (5)
  assert.equal(mSlope.kit.length, 1);
  near(mSlope.kit[0].g, 0, 1e-6);     // kh.g anchored at gMin

  // blocks.g anchored at gMin on slope
  const midTall = [160, 1, 0, 0, 20, 0, 20, 20, 0, 20]; // h = 16 m -> st="mid", g(x)=0.3*x -> gMin=0, gMax=6
  const mBlock = buildings([midTall], (x) => 0.3 * x, { roads: [[4, -20, -3, 40, -3]], slopedGround: true, detail: false });
  assert.equal(mBlock.blocks.length, 1);
  near(mBlock.blocks[0].g, 0, 1e-6);

  // base > 0 (building:part over min_height) keeps wallBot = gTopRef = gMin + base and eavesH = h
  const partTags = new Map([["5,2", { min: 6 }]]);
  const partRow = [120, 1, 0, 0, 10, 0, 10, 4, 0, 4]; // total 12 m, base = 6 m, h = 6 m
  const mPart = buildings([partRow], slope, { tags: partTags, slopedGround: true, detail: false });
  const pys = [];
  for (let i = 1; i < mPart.position.length; i += 3) pys.push(mPart.position[i]);
  near(Math.min(...pys), 6.0, 1e-6);  // wallBot = gMin + base = 6
  near(Math.max(...pys), 12.0, 1e-6); // top0 = 6 + 6 = 12

  // Gentle slope (<= 0.15 m) keeps exact flat behavior
  const gentle = (x) => 0.01 * x; // diff = 0.10 <= 0.15
  const mGentle = buildings([row], gentle, { slopedGround: true, detail: false });
  const mFlat = buildings([row], gentle, { slopedGround: false, detail: false });
  assert.deepEqual(mGentle.position, mFlat.position, "slope <= 0.15 keeps exact flat behavior");

  // opts.far ignores slopedGround
  const mFarSlope = buildings([row], slope, { slopedGround: true, far: true, detail: false });
  const mFarFlat = buildings([row], slope, { slopedGround: false, far: true, detail: false });
  assert.deepEqual(mFarSlope.position, mFarFlat.position, "opts.far skips slopedGround corner sampling");
}

// --- 5. detail/worker.js rowGround indexed lookup (never drifts with multiple ground() calls per row) -------------
{
  const r0 = [70, 1, 0, 0, 8, 0, 8, 4, 0, 4];
  const r1 = [70, 1, 20, 0, 28, 0, 28, 4, 20, 4];
  const r2 = [70, 1, 40, 0, 48, 0, 48, 4, 40, 4];
  const bad = [70, 1, 0, 0, 1, 1]; // < 3 vertices

  // Case A: rowGround.length === rows.length (all valid)
  const gA = buildBuildings({ rows: [r0, r1, r2], rowGround: [10, 20, 30], roads: [] });
  const minYInX = (geom, x0, x1) => {
    let mn = Infinity;
    for (let i = 0; i < geom.position.length; i += 3) {
      const x = geom.position[i], y = geom.position[i + 1];
      if (x >= x0 - 0.1 && x <= x1 + 0.1 && y < mn) mn = y;
    }
    return mn + 0.35; // (the foot under the open land: geom.js massing)
  };
  near(minYInX(gA, 0, 8), 10);
  near(minYInX(gA, 20, 28), 20);
  near(minYInX(gA, 40, 48), 30);

  { // each corner's own ground: the walls reach below the lowest, the roof stays level
    const g = buildBuildings({ rows: [r0, r1], rowGround: [10, 20], cornerGround: Float32Array.from([8, 8, 12, 12, 20, 20, 20, 20]), roads: [] }), ys = []; for (let i = 1; i < g.position.length; i += 3) ys.push(g.position[i]);
    assert.ok(Math.min(...ys) < 8 && Math.min(...ys) > 6, `lowest wall ${Math.min(...ys)}`);
  }
  // Case B: rowGround.length === rows.length with invalid row filtered out
  const gB = buildBuildings({ rows: [r0, bad, r1, r2], rowGround: [12, 999, 22, 32], roads: [] });
  near(minYInX(gB, 0, 8), 12);
  near(minYInX(gB, 20, 28), 22);
  near(minYInX(gB, 40, 48), 32);

  // Case C: rowGround pre-filtered (rowGround.length !== rows.length)
  const gC = buildBuildings({ rows: [r0, bad, r1, r2], rowGround: [14, 24, 34], roads: [] });
  near(minYInX(gC, 0, 8), 14);
  near(minYInX(gC, 20, 28), 24);
  near(minYInX(gC, 40, 48), 34);

  // Also verify buildings() passes row index k cleanly to ground(x, y, k)
  const seenK = new Set();
  buildings([r0, r1], (_x, _y, idx) => { seenK.add(idx); return (idx + 1) * 5; }, { slopedGround: true, detail: false });
  assert.deepEqual([...seenK].sort((a, b) => a - b), [0, 1]);
}

// --- 6. Phase 4 optimizations: 1-tri gable fast path, direct 3/4-gon face triangulation, vertex sharing, inside(..., 2) ---
{
  // Standard rectangular gabled building emits 1 triangle per gable end (6 MAT.ROOF indices total) and 2-tri convex quads per roof face
  const rect = [70, 1, 0, 0, 10, 0, 10, 4, 0, 4];
  const mGab = buildings([rect], () => 0, { roofs: { tube: { ngoi: 1 } }, detail: false });
  const roofGr = mGab.groups.find((g) => g.mat === MAT.ROOF);
  assert.equal(roofGr.count, 6, "standard gabled ends emit 1 triangle each (6 MAT.ROOF indices)");
  const pitchGr = mGab.groups.find((g) => g.mat === MAT.PITCH);
  assert.equal(pitchGr.count, 12, "two convex 4-gon roof slopes emit 2 triangles each (12 MAT.PITCH indices)");

  // Hipped rectangle emits two 4-gon faces + two 3-gon faces (12 MAT.PITCH indices, 14 shared face verts)
  const mHip = buildings([rect], () => 0, { roofs: { tube: { hip: 1 } }, detail: false });
  assert.equal(mHip.groups.find((g) => g.mat === MAT.PITCH).count, 18, "hipped rectangle emits two 4-gons (12) + two 3-gons (6)");

  // 98%-fill slightly dented rectangle falls into non-convex (0.99 threshold) and still preserves total face area
  const dented = [[0, 0], [10, 0], [10, 10], [5, 9.8], [0, 10]]; // area 99 / hullArea 100 = 0.99 (not > 0.99)
  const rDent = makeRoof(dented, [], "hipped", 2.5, 0.55);
  assert.ok(rDent.rise > 0);
  near(triAreaFaces(rDent.faces), Math.abs(polygonArea(dented)), 1e-4);

  // inside(row, x, y, from=2) avoids row.slice(2) and matches heightGrid()
  const row = [120, 1, 10, 10, 20, 10, 20, 20, 10, 20];
  assert.ok(inside(row, 15, 15, 2) && !inside(row, 5, 15, 2));
  const hg = heightGrid([row], 50, 2);
  near(hg.at(15, 15), 12);
  near(hg.at(5, 15), 0);
}

// --- 7. Phase 6: buildings({ metaOnly: true }) parity, createBuildScratch(false), heightGrid Uint16 decimetres ---
{
  // heightGrid stores heights in Uint16Array decimetres and clamps at 65535 (6553.5 m)
  const hgDec = heightGrid([
    [123, 1, 0, 0, 8, 0, 8, 8, 0, 8],
    [4612, 1, 12, 0, 20, 0, 20, 8, 12, 8],
    [700000, 1, 24, 0, 32, 0, 32, 8, 24, 8],
  ], 50, 2);
  assert.ok(hgDec.h instanceof Uint16Array, "heightGrid.h uses Uint16Array");
  near(hgDec.at(4, 4), 12.3, 1e-6);
  near(hgDec.at(16, 4), 461.2, 1e-6);
  near(hgDec.at(28, 4), 6553.5, 1e-6);
  assert.equal(hgDec.at(-40, 0), 0);

  // createBuildScratch(false) omits .far and freeBuildScratch accepts null .far
  const scNearOnly = createBuildScratch(false);
  assert.ok(scNearOnly.near && scNearOnly.far === null, "createBuildScratch(false) skips far scratch");
  freeBuildScratch(scNearOnly);

  // metaOnly: true parity across tube+kit, mid+block, pitched roof, flat roof+tanks, invalid rows, farInto, and withFar
  const rows = [
    [100, 1, 0, 0, 4, 0, 4, 15, 0, 15],        // tube -> kit front + potential tank
    [160, 1, 20, 0, 40, 0, 40, 20, 20, 20],   // mid -> block + potential tank
    [70, 1, -20, 10, -4, 10, -7, 19, -17, 19], // trapezoid house -> pitched hip
    [80, 1, 5, -18, 13, -18, 13, -10, 5, -10], // flat tube/house -> tank candidate
    [50, 1, 0, 0, 1, 1],                       // invalid (< 3 pts)
  ];
  const roads = [[4, -40, -3, 60, -3]];
  const ground = (x, y) => 0.05 * x - 0.02 * y;
  const grid = heightGrid(rows, 100, 3);
  const fullOpts = { roads, grid, slopedGround: true, roofs: { house: { hip: 1 } } };

  const full = buildings(rows, ground, { ...fullOpts, withFar: true });
  const meta = buildings(rows, ground, { ...fullOpts, metaOnly: true, withFar: true });
  assert.equal(meta.n, full.n, "metaOnly n matches");
  assert.deepEqual(meta.styles, full.styles, "metaOnly styles match");
  assert.deepEqual(meta.tanks, full.tanks, "metaOnly tanks match");
  assert.deepEqual(meta.kit, full.kit, "metaOnly kit matches");
  assert.deepEqual(meta.blocks, full.blocks, "metaOnly blocks match");
  assert.equal(meta.position, undefined, "metaOnly omits near vertex position buffer");
  assert.equal(meta.index, undefined, "metaOnly omits near index buffer");
  for (const k of ["position", "color", "uv", "kitc", "index", "groups", "n"]) {
    assert.deepEqual(meta.far[k], full.far[k], `metaOnly withFar.${k} matches`);
  }
  assert.deepEqual(meta.bounds, { minX: -20, maxX: 40, minZ: -20, maxZ: 18 }, "metaOnly Three-space bounds match");

  // farInto accumulation parity with metaOnly: true
  const accFull = createFarAccum(rows.length), accMeta = createFarAccum(rows.length);
  buildings(rows, ground, { ...fullOpts, farInto: accFull });
  buildings(rows, ground, { ...fullOpts, farInto: accMeta, metaOnly: true });
  const farFull = finishFarAccum(accFull), farMeta = finishFarAccum(accMeta);
  for (const k of ["position", "color", "uv", "kitc", "index", "groups"]) {
    assert.deepEqual(farMeta[k], farFull[k], `metaOnly farInto.${k} matches`);
  }

  // Empty/invalid-only input returns bounds: null
  const emptyMeta = buildings([[50, 1, 0, 0, 1, 1]], () => 0, { metaOnly: true });
  assert.equal(emptyMeta.n, 0);
  assert.equal(emptyMeta.bounds, null);
}

// A roof is asked where it is drawn: a house stands level on a slope, and a tiled roof carries at every point (what stands, lands and flies there asks blocker())
{
  const box = (x, y, h) => [h * 10, 1, x, y, x + 12, y, x + 12, y + 8, x, y + 8], slope = (x) => 0.1 * x;
  const flat = box(0, 0, 9), tiled = box(40, 0, 6);
  const drawnTop = (row, slopedGround) => { const P = buildings0([row], slope, { slopedGround }).position; let t = -Infinity; for (let i = 1; i < P.length; i += 3) t = Math.max(t, P[i]); return t; };
  for (const s of [false, true]) for (const r of [flat, box(200, 0, 4), box(90, 5, 30)]) near(roofLevel(r, slope, null, s), drawnTop(r, s), 1e-4);
  // the tiled one: a ridge 3 m over the eaves, standing at (46, 4) on 4.6 m
  const shapes = shapedRoofs(), Z = -4, g = { attributes: { position: { array: Float32Array.of(-6, 6, 4, 6, 6, 4, 0, 9, 0, 6, 6, -4, -6, 6, -4, 0, 9, 0, 6, 6, 4, 6, 6, -4, 0, 9, 0, -6, 6, -4, -6, 6, 4, 0, 9, 0) } }, index: null, boundingBox: { min: { x: -6, y: 6, z: -4 }, max: { x: 6, y: 9, z: 4 } } };
  const key = shapes.add(piece(g, { x: 46, y: -Z, g: 4.6 })), block = blocker([flat, tiled], 100, 10, null, { level: (r) => roofLevel(r, slope, null, true), base: slope, shape: shapes.at, shaped: (r) => r === tiled });
  for (const x of [1, 6, 11]) { near(block.roof(x, 4, 0), drawnTop(flat, true)); near(slope(x) + block.top(x, 4, 0), drawnTop(flat, true)); }
  near(block.roof(46, 4, 0), 13.6); near(block.roof(43, 4, 0), 12.1); assert.equal(block.roof(70, 4, 0), -Infinity); assert.equal(block.top(70, 4, 0), 0);
  assert.equal(block.rayAt(46, -20, 13.4, 46, 4, 13.4, 0.2) < 1, true, "a throw at the ridge meets the tiles"); assert.equal(block.rayAt(43, -20, 13.4, 43, 4, 13.4, 0.2), 1, "over the slope it is free");
  const court = shapes.add({ box: [40, 0, 52, 8], tris: () => [] }); shapes.drop(key); assert.equal(block.top(46, 4, 0), 0, "a court: nothing drawn over it, so its ground");
  shapes.drop(court); near(block.roof(46, 4, 0), roofLevel(tiled, slope, null, true)); // (its model is not there yet)
}

{ // a tower (x > 0, 30 m) on its podium (10 m): who stands up there keeps his own width from it, and set down too near he gets away
  const at = (x) => (x > 0 ? 30 : 10), on = (x, fx = x) => overHim(at, x, 0, 0.4, 10.5, fx, 0);
  assert.equal(on(-0.45), false); assert.equal(on(-0.35, -0.5), true, "not nearer than his width"); assert.equal(on(-0.2), true);
  assert.equal(on(-0.25, -0.2), false, "away from it he may go"); assert.equal(on(-0.1, -0.35), true, "and not on into it");
  assert.equal(overHim((x) => 10 + x, 0, 0, 0.4, 10.5), false, "a roof of 45 degrees is walked on");
}

console.log("roofs tests passed");
