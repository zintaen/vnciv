// Run: node web/js/ext/game/world/typical.test.mjs   (houses nobody has measured: world/typical.js, geom.js walls())
// Every such house has a front that faces its street; its door stands on the ground; no window looks into a neighbour's wall;
// every house carries its mark "not measured yet" (a small plate beside the door) and none a hatched line at its foot (owner, HQ 259); what is heritage or the state's stays plain.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildings, roadIndex, BARE, MAT } from "../geom.js";
import { KIND, SIDE, bare, kindOf, neighbours, pack, typicalOf, unpack } from "./typical.js";
import { lookTags } from "../logic.js";

{ // the codes survive the float they travel in
  const t = { kind: 7, door: 6, win: 5, rail: 3, seed: 255 }, [a, b] = pack(t, SIDE.side, 4.3, 4.2, 3.3, 30, 15), q = unpack(Math.fround(a), Math.fround(b));
  assert.deepEqual([q.kind, q.door, q.win, q.rail, q.seed, q.doorBay, q.side, q.bw, q.min], [7, 6, 5, 3, 255, 30, 2, 4.3, 15]); assert.ok(Math.abs(q.hu - 3.3) < 1e-9 && Math.abs(q.h0 - 4.2) < 3.3 / 48 + 1e-9);
  assert.ok(!/vTfC\.[xy] \+|int\(v \+/.test(readFileSync(new URL("./typical.js", import.meta.url), "utf8")), `the shader takes the codes as they are: ${Math.fround(a + 0.5) - a} is what a half adds to a side wall's`);
  assert.equal(kindOf({ st: "house", type: "civic", h: 8, area: 200, W: 10, L: 20 }), KIND.none); assert.equal(kindOf({ st: "house", type: "religious", h: 8, area: 200, W: 10, L: 20 }), KIND.none);
  const o = { st: "tube", h: 12, area: 80, W: 4, L: 20 }; assert.deepEqual({ ...typicalOf(o, 10, 20), r: 0 }, { ...typicalOf(o, 10, 20), r: 0 }, "the same house at every visit");
}

const four = (b) => Float32Array.from({ length: b.front.length * 2 }, (_, i) => { const v = i >> 2, k = i & 3; return k > 1 ? b.front[v * 2 + k - 2] : b.front[v * 2] ? b.uv[v * 2 + k] : 0; }); // ([along, up, code, code] of every vertex)
/** Every wall of the houses rows as built → counts of what is wrong. */
export function audit(rows, roads, { ground = () => 0, look = null, sloped = false, own = () => true, roofs, region, bad = null } = {}) {
  const tags = lookTags(look), near = neighbours(rows), roadD = roadIndex(roads), out = { houses: 0, typical: 0, front: 0, boxedIn: 0, turned: 0, door: 0, window: 0, mark: 0, line: 0, twins: 0, past: 0, head: 0, hang: 0, pitched: 0, village: 0 }; let last = null;
  rows.forEach((row, k) => {
    if (row.length < 8 || !own(k)) return; out.houses++; const was = [out.turned, out.door, out.window, out.mark, out.past, out.hang];
    const b = buildings([row], (x, y) => ground(x, y), { around: rows, near, from: k, roofs, region, roadD, tags, slopedGround: sloped, detail: true, blocks: false });
    for (let i = 0; i + 3 < b.uv.length / 2; i++) if ([7.03, 7.03, 7.97, 7.97].every((v, q) => Math.abs(b.uv[(i + q) * 2 + 1] * 8 - v) < 1e-3)) { out.line++; break; } // (the old hatched line at the foot: a band of the plain picture's top row)
    const P = b.position, F = four(b), walls = new Map(); if (!F?.length) return;
    for (let i = 0; i < P.length / 3; i++) { const a = F[i * 4 + 2]; if (!a) continue; const c = unpack(a, F[i * 4 + 3]), key = `${F[i * 4 + 3]}|${i}`; (walls.get("all") || walls.set("all", []).get("all")).push([P[i * 3], -P[i * 3 + 2], P[i * 3 + 1], F[i * 4], F[i * 4 + 1], c, key]); }
    const V = walls.get("all"); if (!V) return; out.typical++;
    const main = V.filter((v) => v[5].side === SIDE.front && v[5].doorBay < 31); if (!main.length) { out.boxedIn++; return; }
    out.front++;
    // its street: no other free wall lies much nearer a road than the front does
    const mx = main.reduce((s, v) => s + v[0], 0) / main.length, my = main.reduce((s, v) => s + v[1], 0) / main.length, d = roadD(mx, my); let best = 99;
    for (let q = 0; q < V.length; q += 4) { const [A, B] = [V[q], V[q + 1]], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 1.6) continue; const nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; let free = true; for (let t = 0.2 / L; t < 1 - 0.2 / L; t += 0.2 / L) for (const e of [0.3, 1.4]) if (near(k, A[0] + (B[0] - A[0]) * t + nx * e, A[1] + (B[1] - A[1]) * t + ny * e)) free = false; if (free) best = Math.min(best, roadD((A[0] + B[0]) / 2, (A[1] + B[1]) / 2)); }
    if (d < 45 && d > best + 6) out.turned++;
    // its door: the floor (storey 0) at the door's bay within a step of the ground there
    for (let q = 0; q < main.length; q += 4) { const [A, B, , E] = main.slice(q, q + 4), db = A[5].doorBay + 0.5, t = (db - A[3]) / (B[3] - A[3] || 1), x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t, f = (E[4] - A[4]) || 1, z0 = A[2] + ((0 - A[4]) / f) * (E[2] - A[2]); if (A[4] <= 0.4 && !sloped && Math.abs(z0 - ground(x, y)) > 0.3) { out.door++; break; } }
    // no window before a neighbour's wall: storey `min` begins over its roof, at every place along the wall
    for (let q = 0; q < V.length; q += 4) { const [A, B] = [V[q], V[q + 1]], c = A[5]; if (c.side === SIDE.blank) continue; const L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 1.6) continue; const nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; let h = 0, last = 0; for (let t = 0.25 / L; t < 1 - 0.25 / L; t += 0.37 / L) { let g = 0; for (const e of c.doorBay < 31 ? [0.3] : [0.3, 1.4]) /* (a front in an alley under 1.4 m wide) */ g = Math.max(g, near(k, A[0] + (B[0] - A[0]) * t + nx * e, A[1] + (B[1] - A[1]) * t + ny * e)); h = Math.max(h, Math.min(g, last)); last = g; } /* (seen at two places 0.37 m apart: a neighbour's sharp corner alone hides no window) */ if (h && (c.min ? c.h0 + (c.min - 1) * c.hu : 0) + 0.8 < h / 10) { out.window++; break; } }
    // the mark: the plate in the door's bay
    const plate = main.some((v, q) => q % 4 === 0 && v[5].min === 0 && v[4] <= 0.01 && v[3] <= v[5].doorBay + 0.01 && main[q + 1][3] >= v[5].doorBay + 0.99);
    // what stands out of a front (balcony, awning, porch, step) stays before its own wall, a town house's before its own bay, and reaches into nobody
    const f0 = main[0], Q = main.filter((v) => v[5].side === SIDE.front), e0 = Q.reduce((a, v) => (v[3] < a[3] ? v : a)), e1 = Q.reduce((a, v) => (v[3] > a[3] ? v : a)), LL = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) || 1, ux = (e1[0] - e0[0]) / LL, uy = (e1[1] - e0[1]) / LL, wide = LL / (e1[3] - e0[3]), pitch = new Set();
    for (const g of b.groups) if (g.mat === MAT.PITCH) for (let i = g.start; i < g.start + g.count; i++) if (b.uv[b.index[i] * 2] < 2000) pitch.add(b.index[i]);
    let past = false, balcony = false, low = false; for (let q = 0; q < P.length / 3; q++) { if (F[q * 4 + 2] || F[q * 4 + 3] !== 1) continue; const x = P[q * 3], y = -P[q * 3 + 2], d = (x - e0[0]) * uy - (y - e0[1]) * ux, u = (x - e0[0]) * ux + (y - e0[1]) * uy; if (d > 0.05 && P[q * 3 + 1] - ground(x, y) > 0.7 && P[q * 3 + 1] - ground(x, y) < 2.15) low = true; if (d < -0.02 || d > 1.45 || u < -0.02 || u > LL + 0.02 || (d > 0.05 && near(k, x, y) && near(k, x, y) / 10 > P[q * 3 + 1] - ground(x, y))) past = true; if (f0[5].kind === KIND.town && q % 4 === 0 && P.length / 3 > q + 3 && F[(q + 3) * 4 + 3] === 1) { const at = [0, 1, 2, 3].map((n) => ((P[(q + n) * 3] - e0[0]) * ux + (-P[(q + n) * 3 + 2] - e0[1]) * uy) / wide), hi = P[q * 3 + 1] - ground(x, y) > 1; if (hi && Math.floor(Math.min(...at) + 1e-3) !== Math.floor(Math.max(...at) - 1e-3)) past = true; } if (P[q * 3 + 1] - ground(x, y) > 3.3) balcony = true; }
    if (past) out.past++; if (low) out.head++; // (an awning or an arm at a head's height)
    if (f0[5].kind === KIND.town && f0[5].win === 0 && row[0] > 66 && Math.max(...V.map((v) => v[4] - v[5].h0 / v[5].hu)) > 0.3 && !balcony) out.hang++;
    if (f0[5].kind === KIND.village) { out.village++; if (pitch.size) out.pitched++; }
    if (row[0] > 30 && !plate) out.mark++;
    const me = main[0][5], id = `${me.kind},${me.door},${me.win},${me.rail},${me.seed}`; if (id === last) out.twins++; last = id; [out.turned, out.door, out.window, out.mark, out.past, out.hang].forEach((n, i) => { if (n > was[i]) bad?.(["turned", "door", "window", "mark", "past", "hang"][i], k); });
  });
  return out;
}

{ // a row of four town houses on a street, one lower than its neighbours, and a slope
  const row = (x, h) => [h, 1, x, 0, x + 4, 0, x + 4, 16, x, 16], street = [[4, -40, -6, 60, -6]], R = [row(0, 120), row(4, 70), row(8, 150), row(12, 100)], a = audit(R, street);
  assert.deepEqual([a.typical, a.front, a.turned, a.door, a.window, a.mark, a.twins], [4, 4, 0, 0, 0, 0, 0]);
  const s = audit(R, street, { ground: (x) => 0.12 * x, sloped: true }); assert.deepEqual([s.front, s.window, s.mark], [4, 0, 0]);
  const b = buildings([R[2]], () => 0, { around: R, from: 2, roads: street }), f4 = four(b), lows = new Set(); for (let i = 0; i < f4.length / 4; i++) if (f4[i * 4 + 2]) lows.add(unpack(f4[i * 4 + 2], f4[i * 4 + 3]).min); assert.ok([...lows].some((v) => v > 0), "over a lower neighbour's roof the windows begin higher up");
}
assert.ok(readFileSync(new URL("./typical.js", import.meta.url), "utf8").includes("[(3 + 2.5 / 32) / 8, (3 + 4 / 32) / 8].map(") && BARE[0] === (3 + 2.5 / 32) / 8 && BARE[1] === (3 + 4 / 32) / 8, "a front takes the bare spot of the plain picture");
{ // in a street tile the yards lie 0.35 m over the ground: the floor begins there, the wall goes on down
  const b = buildings([[60, 1, 0, 0, 5, 0, 5, 12, 0, 12]], () => 0, { roads: [[4, -40, -6, 60, -6]], lift: 0.35 }), f4 = four(b); let floor = 9, foot = 9;
  for (let i = 0; i < b.uv.length / 2; i++) { const y = b.position[i * 3 + 1]; foot = Math.min(foot, y); if (i % 4 === 0 && f4[i * 4 + 2] && f4[i * 4 + 1] <= 0) { const up = f4[i * 4 + 13], top = b.position[i * 3 + 10]; floor = Math.min(floor, y - (f4[i * 4 + 1] * (top - y)) / (up - f4[i * 4 + 1])); } }
  assert.ok(Math.abs(floor - 0.35) < 1e-3 && foot < 0.01, `floor ${floor}, foot ${foot}`);
}
{ // a street of tall tube houses: brick sides here and there, never two within 15 m; low ones as their seeds fall
  const row = (h) => Array.from({ length: 200 }, (_, i) => [h, 1, i * 4.5, 0, i * 4.5 + 4.4, 0, i * 4.5 + 4.4, 14, i * 4.5, 14]), brick = (h) => { const b = buildings(row(h), () => 0, { roads: [[4, -40, -6, 1000, -6]] }), f4 = four(b), at = new Set(); for (let i = 0; i < f4.length; i += 4) if (f4[i + 2]) { const q = unpack(f4[i + 2], f4[i + 3]); if (q.kind === KIND.town && bare(q) === 1) at.add(Math.floor(b.position[(i / 4) * 3] / 4.5 + 0.01)); } return [...at].sort((p, q) => p - q); };
  const near = (L) => L.filter((v, i) => i && (v - L[i - 1]) * 4.5 < 14.9).length, T = brick(160), l = brick(110); assert.ok(T.length > 12 && !near(T), `tall: ${T.length} brick, ${near(T)} close`); assert.ok(near(l) > 0, "low houses keep their share");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const city of ["hcm", "hn", "dn"]) { // whole towns, as they stand
  const f = new URL(`../../../../data/game/${city}.json`, import.meta.url); if (!existsSync(f)) continue;
  const C = JSON.parse(readFileSync(f, "utf8")), a = audit(C.buildings.slice(0, 6000), C.roads);
  console.log(city, JSON.stringify(a)); assert.equal(a.window, 0, "a window before a neighbour's wall"); assert.equal(a.mark, 0, "a house without its mark"); assert.equal(a.line, 0, "the hatched line at the foot"); assert.equal(a.door, 0); assert.equal(a.past, 0, "something of a front reaches past its own wall"); assert.equal(a.hang, 0, "a door upstairs without a balcony"); assert.ok(a.turned <= a.front * 0.01, "fronts turned from their street");
}
console.log("ok typical fronts");
