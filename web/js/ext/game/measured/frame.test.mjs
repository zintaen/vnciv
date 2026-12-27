// The measured streets: the frame and its inverse, heights without steps, the cut (node frame.test.mjs).

import { setClasses } from "./matter.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { things } from "./things.js";
import { treeMesh, shapeOf, reachOf } from "./trees.js";
import { KINDS, twice } from "./parts.js";
import { frame, street, cutScene, trimRoads, isFront, lin, sideLots, yardAt } from "./frame.js";
import { decodeRoads } from "../../../core/roads.js";
import { fitScene } from "../world/streets.js";
import { inRing, PAVE } from "../../../core/space.js";
import { unpackRows } from "../cities.js";

// a bent axis: at and inv undo each other on both sides, through the bends
const f = frame([[0, 0], [40, 0], [80, 25], [90, 60]]);
for (let a = 1; a < f.length - 1; a += 2.3) for (let o = -14; o <= 14; o += 3.5) { const [b, p] = f.inv(...f.at(a, o)); assert.ok(Math.abs(a - b) < 0.02 && Math.abs(o - p) < 0.02, `frame ${a},${o} → ${b},${p}`); }

// a survey moved as one: everything at (a, o) moves by as much, and at and inv still undo each other
const g = frame([[0, 0], [40, 0], [80, 25], [90, 60]], [0.7, -2.5]); assert.deepEqual(g.at(10, 3), f.at(10.7, 0.5)); { const [a, o] = g.inv(...g.at(60, 4)); assert.ok(Math.abs(a - 60) < 0.02 && Math.abs(o - 4) < 0.02); }

// every street of every city: the ground without holes or steps, the cut of its scene
const D = new URL("../../../../data/", import.meta.url), json = (p) => JSON.parse(readFileSync(new URL(p, D), "utf8"));
const names = Object.keys(json("game/measured/index.json").streets), files = (n) => ({ ...json(`game/measured/${n}.json`), ...json(`game/measured/${n}.fronts.json`), file: n });
const cities = Object.entries(Object.groupBy(names, (n) => { const [lon, lat] = json("game/measured/index.json").streets[n]; return json("game/manifest.json").cities.find((c) => Math.abs(lon - c.lon) * 109000 < c.half_m && Math.abs(lat - c.lat) * 110600 < c.half_m)?.id || ""; })).filter(([k]) => k); // (the others stand in the street tiles: detail/streets.test.mjs)
setClasses(json("game/measured/classes.json"));
for (const [city, ids] of cities) {
  const C0 = { ...json(`game/${city}.json`), id: city }; C0.buildings_ms = unpackRows(C0.buildings_ms); C0.coreRoads = decodeRoads(json(`core/roads/${city}.json`));
  const C = cutScene(C0, ids.map(files)), M = C.measured;
  if (city === "hcm") { // a tower measured over a street's end is not its wide base: Saigon Centre stays 27 m under the 106 m behind it
    const took = (h) => C.buildings.filter((r) => r.of && r[0] === h).length;
    assert.deepEqual([took(270), took(1060)], [1, 1], "Saigon Centre: one base of 27 m, one tower of 106 m");
  }
  assert.equal(C.coreRoads, C0.coreRoads, "the shared road graph is the file's own: nothing moves it at run time");
  for (const st of M.streets) { // the file has the street already (pipeline/build/core_roads.py): its edges lie on the middle between the kerbs
    assert.ok(C0.coreRoads.doc.measured?.[st.doc.id], `${st.doc.id}: run pipeline.build.core_roads ${city}`);
    let on = 0;
    for (const e of C0.coreRoads.edges) if (e.width && Math.abs(e.width - 8.1) < 6) for (let i = 0; i < e.pts.length; i += 2) { const [a, o] = st.f.inv(e.pts[i], e.pts[i + 1]); if (a > st.a0 + 14 && a < st.a1 - 14 && Math.abs(o - st.mid(a)) < 0.1) on++; }
    assert.ok(on > (st.a1 - st.a0) / 12, `${st.doc.id}: ${on} points of the graph on it`);
  }
  const flat = M.level((x, y) => 3 + 4 * Math.sin(x / 90) * Math.cos(y / 70)); // (a grid's false hill goes; far off it stays; no step between)
  assert.equal(flat(5000, 5000, 777), flat(5000, 5000)); // (a house's row number is no height: Huế hung in the air at it)
  for (const st of M.streets) for (let a = 0; a < st.f.length; a += 2) {
    let was = null; for (let o = -260; o <= 260; o += 2) { const h = flat(...st.f.at(a, o)); if (Math.abs(o) < 30) assert.ok(Math.abs(h - st.level) < 0.01, `ground ${h} for ${st.level} at ${a},${o}`); if (was != null) assert.ok(Math.abs(h - was) < 0.45, `a step at ${a},${o}`); was = h; }
  }
  for (const st of M.streets) {
    for (let a = st.a0 + 0.3; a < st.a1 - 0.3; a += 0.5) {
      const l = lin(st.edge.left, a), r = lin(st.edge.right, a);
      let h0 = null;
      for (let o = r + 0.05; o < l; o += 0.1) {
        const h = st.height(a, o); assert.ok(h > 0.1 - 0.3 * !!st.doc.profile && h < 0.7, `height ${h} at ${a},${o}`);
        if (h0 != null) assert.ok(Math.abs(h - h0) < st.sec.kerb_h + 0.03, `a step of ${(h - h0).toFixed(2)} at ${a},${o.toFixed(1)}`);
        h0 = h;
      }
    }
    for (const a of [st.a0 + 0.1, st.a1 - 0.1]) for (let o = lin(st.edge.right, a) + 0.1; o < lin(st.edge.left, a); o += 0.5) assert.ok(Math.min(...[PAVE.walk, PAVE.road(4)].map((z) => Math.abs(st.height(a, o) - z))) < 0.05, `the end meets the street across: ${st.height(a, o)} at ${a},${o}`);
    // the middle of the graph's edges runs between the kerbs, as wide as they are
    const e = C.coreRoads.edges.filter((e) => e.name === st.doc.name && e.pts.length > 4);
    assert.ok(e.length && e.every((e) => e.width > 5));
    for (const x of e) for (let i = 0; i < x.pts.length; i += 2) { const [a, o] = st.f.inv(x.pts[i], x.pts[i + 1]); if (a > 15 && a < st.f.length - 15) assert.ok(Math.abs(o - st.mid(a)) < 0.6, `the graph at ${a}: ${o}`); }
  }
  // trees: those of the file, one each, and none of the scene's own beside them
  for (const st of M.streets) { const T = things(st, () => 0, []).trees.filter((t) => t.sp !== "bush"); assert.equal(T.length, st.doc.trees.length, "built trees = trees of the file"); for (const t of st.doc.trees) { const [x, y] = st.f.at(t.a, t.o); assert.equal(M.wild([[x, y, 0], [x + 500, y, 0]]).length, 1, `a tree of the scene's own at ${t.a}, ${t.o}`); } }
  for (const st of M.streets) for (const q of [...st.doc.fronts.flatMap((f) => f.parts || []), ...(st.doc.side_fronts || []).flatMap((f) => f.parts.flatMap((p) => p.items || []))]) assert.ok(KINDS.has(q.t), `parts.js knows no "${q.t}"`);
  // …and stand there at eye height too: the wood at 1.3 m is within 35 cm of the measured foot
  for (const st of M.streets) things(st, () => 0, []).trees.forEach((q, i) => {
    if (q.sp !== "tamarind") return; const m = treeMesh(q.sp, shapeOf(q.sp, q.base, i)), k = (q.r || q.h * reachOf(q.sp)) / reachOf(q.sp); let x = 0, z = 0, n = 0;
    for (let j = 0; j < m.leaf; j++) if (Math.abs(m.p[j * 3 + 1] * q.h - 1.3) < 0.45) { x += m.p[j * 3] * k; z += m.p[j * 3 + 2] * k; n++; }
    const c = Math.cos(i * 2.4), s = Math.sin(i * 2.4), [lx, ly] = q.lean || [0, 0]; if (n) assert.ok(Math.hypot((x * c + z * s) / n + lx * 1.3, (x * s - z * c) / n + ly * 1.3) < 0.35, `the trunk of tree ${i} leans off its place`);
  });
  const fit = fitScene(C);
  for (const r of fit.buildings.concat(fit.buildings_ms)) if (!isFront(r)) for (let i = 2; i < r.length; i += 2) assert.ok(!M.inside(r[i], r[i + 1], -1), "a building in the street");
  for (const st of M.streets) for (let a = st.a0; a < st.a1; a += 3) { const [x, y] = st.f.at(a, st.mid(a)); assert.ok(!fit.buildings.concat(fit.buildings_ms).some((r) => inRing(r, x, y, 2)), "a building over the road"); }
  const T = trimRoads(fit.roads, M);
  // a side street leaves its measured mouth on its middle and as wide, and nowhere on the way its kerbs step
  for (const st of M.streets) for (const m of [...st.mouth.left, ...st.mouth.right]) {
    if (!m.road) continue; const C1 = st.f.at((m.road[0] + m.road[1]) / 2, m.o1), W = m.road[1] - m.road[0], near = (r) => { let d = Infinity; for (let i = 1; i + 3 < r.length; i += 2) d = Math.min(d, Math.hypot((r[i] + r[i + 2]) / 2 - C1[0], (r[i + 1] + r[i + 3]) / 2 - C1[1])); return d; };
    const i = T.reduce((b, r, n) => (r[0] <= 4 && near(r) < near(T[b]) ? n : b), 0); assert.ok(near(T[i]) < 0.5 && Math.abs(T[i].w - W) < 0.1, `${m.name}: ${near(T[i]).toFixed(2)} m off its middle, ${T[i].w} wide for ${W}`);
    for (const s of [-1, 1]) for (let n = i; T[n + s]?.length === 5 && T[n].length === 5 && T[n + s].src === T[n].src; n += s) assert.ok(Math.abs(T[n + s].w - T[n].w) < 0.16, `a step of the kerb: ${T[n].w} → ${T[n + s].w}`);
  }
  for (const r of T) for (let i = 1; i < r.length; i += 2) assert.ok(!M.inside(r[i], r[i + 1], 0.2), "a generic road in the street");
  assert.equal(fit.buildings.filter(isFront).length, M.streets.reduce((n, st) => n + (st.doc.fronts || []).filter((q) => !yardAt(st.doc, q)).length + sideLots(st).filter((l) => !l.corner && !l.p.podium).length, 0));
  console.log(city, "buildings", C0.buildings.length + (C0.buildings_ms || []).length, "→", C.buildings.length + (C.buildings_ms || []).length, "pieces", fit.roads.length, "→", T.length, "depths", M.streets[0].doc.fronts.map((q) => +(q.depth || 0).toFixed(1)).join(" "));
}
const own = { a0: 0, a1: 9, shops: [{ a0: 0, a1: 9, sign: { text: "Belgó", y0: 3, y1: 4 } }] }; assert.ok(twice(own, { text: "Belgo", a0: 4, a1: 5, y0: 3.2, y1: 3.8 }) && !twice(own, { text: "Belgo", a0: 4, a1: 5, y0: 5, y1: 6 }) && !twice(own, { text: "Beer", a0: 4, a1: 5, y0: 3.2, y1: 3.8 }));
console.log("ok measured frame");

// the meshes: no broken number, no quad facing its own back, a bounded number of triangles
const { groundMeshes } = await import("./ground.js"), { frontMeshes } = await import("./fronts.js"), { runsOf } = await import("./mesh.js");
for (const [city, ids] of cities) {
  const C = cutScene({ ...json(`game/${city}.json`), buildings_ms: [], id: city, coreRoads: decodeRoads(json(`core/roads/${city}.json`)) }, ids.map(files));
  for (const st of C.measured.streets) {
    const T = things(st, () => 0), parts = { ...groundMeshes(st, () => 0), things: T.mesh, plants: T.plants }, boards = [];
    frontMeshes(st, () => 0, boards).forEach((c, i) => { for (const k in c) parts[k + i] = c[k]; });
    { const q = st.doc.fronts.find((v) => v.shops?.some((p) => p.sign)), id = `${q.side}@${q.a0}`, len = (k) => Object.values(parts).filter((m) => m.count).reduce((n, m) => n + runsOf(m.build(), k).reduce((t, [i, j]) => t + j - i, 0), 0), own = len(id); assert.ok(own > 300 && own > len(`${id}/sign@${q.shops.find((p) => p.sign).a0 ?? q.a0}`), "one house can be taken out of the merged street"); }
    const off = st.faces.flatMap(([q, f, W, lift]) => (q.set || q.kind === "wall" ? [] : Array.from({ length: Math.ceil(W / 2) }, (_, i) => { const P = f.p(0.3 + ((W - 0.6) * i) / Math.max(1, Math.ceil(W / 2) - 1), 0, 0.05), [a, o] = st.f.inv(P[0], P[1]); return [Math.abs(P[2] - lift - st.height(a, o, true)), q.side, a]; }))).sort((p, q) => q[0] - p[0]);
    assert.ok(off[Math.floor(off.length / 20)][0] < 0.05, `a front's foot off its footpath: ${off.slice(0, 6)}`); // (the others stand at a dropped kerb or a corner)
    console.log("feet off the footpath, worst:", off.slice(0, 5).map(([d, s, a]) => `${d.toFixed(3)} ${s} ${a.toFixed(0)}`).join(", "));
    let tris = 0;
    for (const [k, m] of Object.entries(parts)) { assert.ok(m.p.every(Number.isFinite) && m.n.every(Number.isFinite) && m.c.every(Number.isFinite), `${k}: a broken number`); tris += m.i.length / 3; }
    const up = parts.road; for (let i = 1; i < up.n.length; i += 3) assert.ok(up.n[i] > 0.9, "the road faces up");
    for (let t = 0; t < up.i.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => up.i[t + k] * 3), P = up.p, y = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]); assert.ok(y > -1e-6, "the road's triangles face up"); }
    assert.ok(tris < 600000, `${tris} triangles`);
    console.log("triangles", tris, Object.entries(parts).map(([k, m]) => `${k} ${m.i.length / 3}`).join(", "), "boards", boards.length);
  }
}
{ // a stretch changed since its photos: nothing generic stands there, a new house nobody has photographed is a plain block of its true place and size, and both say so
  const { waitsAt } = await import("./frame.js"), { changedAhead } = await import("../features/build_level.js").catch(() => ({})), house = (x) => [90, 3, x, 8, x + 8, 8, x + 8, 20, x, 20];
  const axis = [[106.7, 10.8], [106.7 + 100 / 109300, 10.8]], q = (a0, a1) => ({ side: "left", a0, a1, o: 7, top: 9, storeys: 2 });
  const cut = (o) => cutScene({ id: "x", origin: { lat: 10.8, lon: 106.7 }, roads: [], buildings: [house(32), house(42), house(80)] }, [{ file: "x", id: "x", axis, kerbs: [{ a0: 0, a1: 100, left: 4, right: -4 }], fronts: [q(10, 30), { ...q(50, 56), top: 13.2, storeys: 4, waiting: { since: "2026-05-01", osm: "way/1" } }], ...o }]);
  const wait = { a0: 30, a1: 60, side: "left", day: "2026-05-01", waiting: true }, own = (C) => C.buildings.filter((r) => !isFront(r)).map((r) => Math.round(r[2])), C = cut({ changes: [wait] }), [st] = C.measured.streets;
  assert.deepEqual(own(cut({})), [32, 42, 80]); assert.deepEqual(own(cut({ changes: [{ ...wait, waiting: undefined }] })), [32, 42, 80]); assert.deepEqual(own(C), [80], "the generic houses of the stretch are gone, no other");
  const r = C.buildings.filter(isFront)[1]; assert.deepEqual([r[0], ...[r[2], r[3], r[4], r[5]].map(Math.round)], [132, 50, 7, 56, 7]);
  const M = frontMeshes(st, () => 0, []).map((c) => c.mass), P = M.flatMap((m) => m.p), top = Math.max(...P.filter((_, i) => i % 3 === 1)); assert.ok(Math.abs(top - 13.2) < 0.5, `its top at ${top}`);
  assert.deepEqual([[20, 8], [40, 8], [53, 8], [53, 2], [40, -8], [70, 8]].map(([a, o]) => waitsAt(st, a, o)), [false, true, true, false, false, false]);
  if (changedAhead) { const at = (px, yaw) => changedAhead({ C, px, py: 0, yaw }); assert.deepEqual([at(40, 0), at(40, Math.PI), at(80, 0)], [true, false, false]); } else console.log("label not tried");
  console.log("ok a changed stretch waits");
}
