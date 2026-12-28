// node web/js/ext/game/world/posts_clear.test.mjs — nothing with a foot in the carriageway: every sign, name plate, traffic light, lamp, pole and street tree of a
// square, placed as the game places them, against the carriageway as it is drawn (the streets' rows led into the measured mouths, the junctions' rounded corners, the
// narrow strips between two carriageways) and against the lanes its vehicles keep (the road file's width, where a house pinches the drawn one). Three squares; ALL=1: every one; ONLY=hcm,hn; WAS=1: placed by the streets' own lines alone, as before.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import { heightAt, rng, terrainOf } from "../logic.js";
import { cutScene, loadMeasured, trimRoads } from "../measured/frame.js";
import { detectOsmBridges } from "./bridges.js";
import { settleHeads, signalHeads } from "./heads.js";
import { fitStreets, streetHeights } from "./heights.js";
import * as MLY from "./mapillary.js";
import { bars, medians } from "./medians.js";
import { furniture, hangersOf, occupancy, POST_R, rootedKey, TRUNK_R } from "./place.js";
import { signSpots } from "./spots.js";
import { fitScene } from "./streets.js";
import { decodeRoads, DRIVEN, loadRoads } from "../../../core/roads.js";
import * as SG from "../../../core/signs.js";
import { createSpace, edgeWidth, levelRoads, segGrid, SIDEWALK, widthOf } from "../../../core/space.js";
import { drawnClear, postClear, readPlan, streetPlan } from "../../../core/streetplan.js";
import { buildGraph } from "../../../core/graph.js";

const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };
const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), J = (p) => JSON.parse(readFileSync(WEB + p)), gm = J("data/game/manifest.json"), built = existsSync(WEB + gm.archive.dev_url), ONLY = process.env.ONLY?.split(",") || (process.env.ALL ? null : ["hcm", "hn", "da-lat"]);
const fetch = async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
}, web = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch };
CT.configure(web); MLY.configure(web); globalThis.fetch = fetch; SG.configure(web); await SG.loadSigns();
const layer = await MLY.loadMapillarySigns(), N = {}, BAD = {}, worst = [], WHY = {}, dist = [], past = [], twice = [], UNK = {}, FAR = {}, IN = {}, near = [], MED = { runs: 0, km: 0, on: 0 }; let seen = 0, tri = 0;
for (const c of gm.cities) {
  if ((ONLY && !ONLY.includes(c.id)) || (!built && !c.fallback)) continue;
  const C00 = await CT.loadCity(c.id, { prefer: built ? "archive" : "json" }), [coreRoads, doc] = [await loadRoads(c.id, { base: `${web.base}data/core/roads/`, fetch }), await CT.loadRelief(c.id).then((d) => run(fitStreets(d, C00.roads)))]; if (!C00.roads?.length) continue;
  const C0 = cutScene({ ...C00, coreRoads }, await loadMeasured(c, `${web.base}data/game/measured/`)), C = { ...C0, ...fitScene(C0) }, T = terrainOf(C, doc), raw = T.hasRelief ? (x, y) => heightAt(T.ter, C.half_m, x, y) - T.base : () => 0, g = T.hasRelief && C.measured ? C.measured.level(raw) : raw;
  const own0 = T.hasRelief ? streetHeights(C0.roads, doc?.doc) : null, own = own0 && Object.assign((x, y) => { const h = own0(x, y); return h == null ? null : h - T.base; }, { bridges: own0.bridges }), sp = createSpace(C, { roads: C.roads }), br = detectOsmBridges(C, g, null, sp, own), lift = (r) => (br.hasBridges ? br.liftFor(r) : null), onBr = (row, ...p) => { const l = lift(row); return !!l && (l(p[0], p[1]) > 0.05 || l(p[2], p[3]) > 0.05 || l((p[0] + p[2]) / 2, (p[1] + p[3]) / 2) > 0.05); };
  if (T.hasRelief) C.roads = run(levelRoads(C.roads, g, (r) => (widthOf(r) + SIDEWALK(r[0])) / 2, (r, x, y) => lift(r)?.(x, y) > 0.05, own)).rows;
  const drawn = trimRoads(C.roads, C.measured), plan = run(streetPlan(drawn, { walk: (r) => SIDEWALK(r[0]), skip: onBr, bend: T.hasRelief ? 30 : 60 }));
  if (!process.env.WAS) { sp.clear = drawnClear(sp.road, plan, drawn); sp.posts = postClear(sp.clear, coreRoads?.edges); }
  const F = furniture(C, C.roads, sp, rng(7)); sp.hang = hangersOf(F); const picks = [], h = C.half_m, S = (coreRoads ? signSpots(coreRoads, sp) : []).filter((s) => Math.abs(s.x) <= h && Math.abs(s.y) <= h); await MLY.ensureMapillaryForScene(layer, C);
  const M = MLY.mapillarySceneSpots(layer, C, sp, S, { report: (...q) => picks.push(q), ...(coreRoads && { oneWays: coreRoads.edges.filter((e) => e.oneway && e.cls <= 4), junctions: MLY.junctionsOf(coreRoads) }) }), G = coreRoads?.doc?.ways?.length ? buildGraph([], { core: decodeRoads(coreRoads.doc, DRIVEN) }) : null;
  const grid = segGrid(drawn, (r) => (r[0] <= 4 || r[0] === 6 ? widthOf(r) / 2 : 0)), O = [0, 0, 0, 0, 0, 0], lanes = segGrid((coreRoads?.edges || []).filter((e) => e.cls <= 4 && !(e.flags & 16)).map((e) => Object.assign([e.cls, ...e.pts], { hw: edgeWidth(e) / 2 })), (r) => r.hw), edge = (x, y) => { const t = plan.shared(x, y); return Math.min(grid.clear(x, y, 1), lanes.clear(x, y, 1), t ? readPlan(t, x, y, O)[0] : 9); };
  // every photographed sign has a place or a reason; a moved one still stands before the junction it stood before (asked of the road file's nodes)
  const cross = MLY.junctionsOf(coreRoads);
  const at0 = (c) => (sp.hit(c.x, c.y, 0.1) ? "in a house" : (sp.posts || sp.clear)(c.x, c.y, 30) < 0.3 ? "over the carriageway" : "on the pavement or farther off"), inc = (o, k) => (o[k] = (o[k] || 0) + 1);
  for (const [k, c, s, f] of picks) { WHY[k] = (WHY[k] || 0) + 1; if (k === "no known code") inc(UNK, c.v || c.arch); if (s && Math.hypot(s.x - c.x, s.y - c.y) > 15) inc(FAR, `${at0(c)} ${c.qcvn}`); if (!s) continue; const [x, y, dx, dy] = f, a = (c.x - x) * dx + (c.y - y) * dy, b = (s.x - x) * dx + (s.y - y) * dy, d = Math.hypot(s.x - c.x, s.y - c.y); dist.push([d, c.id, c.qcvn, k, s.x, s.y, c.x, c.y].map((v) => (v === c.id ? C00.id || seen : v)));
    if (cross(x, y, dx, dy, a, b, (b - a) * (dx * Math.sin(s.yaw) - dy * Math.cos(s.yaw)) > 0)) past.push([d.toFixed(1), k, c.qcvn, s.x.toFixed(1), s.y.toFixed(1), "photo", c.x.toFixed(1), c.y.toFixed(1)]); }
  { const g = new Map(), K = (x, y) => Math.floor(x / 15) * 100003 + Math.floor(y / 15); // the same face twice within 15 m
    for (const s of M.spots) { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const p of g.get(K(s.x + i * 15, s.y + j * 15)) || []) if (Math.hypot(p.x - s.x, p.y - s.y) <= 15 && Math.cos(p.yaw - s.yaw) > 0.7 && s.codes.some(([q, v]) => !/^(H|IE\.469)/.test(q) /* (the arrows round a bend: a row of them) */ && p.codes.some(([Q, V]) => Q === q && (V ?? null) === (v ?? null)))) twice.push([c.id, s.code, s.x.toFixed(1), s.y.toFixed(1), p.x.toFixed(1), p.y.toFixed(1)]); const k = K(s.x, s.y); (g.get(k) || g.set(k, []).get(k)).push(s); } }
  const all = { "photo sign": M.spots, sign: S.filter((s, i) => s.kind === "sign" && !M.dropIndices.has(i)), plate: S.filter((s) => s.kind === "plate" && s.hasPost), light: G ? signalHeads(G, { keep: (n) => Math.abs(G.nodes[n].x) <= h && Math.abs(G.nodes[n].y) <= h, clear: sp.posts || sp.clear }) : [], lamp: F.lamps, pole: F.poles, tree: F.trees }, line = {};
  for (const [k, L] of Object.entries(all)) { line[k] = [L.length, 0]; for (const s of L) { const x = s.x ?? s[0], y = s.y ?? s[1]; if (C.measured?.inside(x, y, 1)) continue; const e = edge(x, y); if (e < 0) { line[k][1]++; worst.push([+e.toFixed(2), c.id, k, s.code || "", +x.toFixed(1), +y.toFixed(1), "by its line", +sp.road.clear(x, y).toFixed(2)]); } } N[k] = (N[k] || 0) + L.length; BAD[k] = (BAD[k] || 0) + line[k][1]; }
  if (!process.env.WAS) { const sg = occupancy(); sg.set("signs", [...all["photo sign"], ...all.sign, ...all.plate].filter((s) => s.hasPost !== false).map((s) => [s.x, s.y, POST_R])); settleHeads(all.light, sp.posts, (x, y) => !!sp.occ.hit(x, y, POST_R, rootedKey, 0.05, true) || !!sg.hit(x, y, POST_R)); } // (as systems/signals.js)
  { const g = occupancy(), P = Object.entries(all).flatMap(([k, L]) => L.filter((q) => q.hasPost !== false).map((q) => [q.x ?? q[0], q.y ?? q[1], k === "tree" ? TRUNK_R : POST_R, k])).filter(([x, y]) => !C.measured?.inside(x, y, 1)); // (no post, lamp or trunk inside another)
    for (const [x, y, r, k] of P) { for (const q of g.near(x, y, 0.65)) if (Math.hypot(q[0] - x, q[1] - y) < q[2] + r - 0.05) { const n = [k, q[3]].sort().join(" in "); IN[n] = (IN[n] || 0) + 1; line.inside = (line.inside || 0) + 1; near.push([Math.hypot(q[0] - x, q[1] - y).toFixed(2), c.id, n, x.toFixed(1), y.toFixed(1)]); } g.add(k, [[x, y, r]]); } }
  const D = run(medians(drawn, { one: (r) => C.edges?.get(r.src || r)?.oneway || 0, road: sp.road, ground: () => () => 0, bar: bars(drawn, { touch: sp.hit, green: C.parks, wet: sp.wet, rail: sp.rail, skip: (x, y) => br.lift?.(x, y) > 0.05 }) })), P = D.position; let on = 0; // (the medians: world/medians.js; none over a carriageway)
  for (let i = 0; i + 20 < P.length; i += 21) if (sp.road.clear((P[i + 6] + P[i + 12]) / 2, -(P[i + 8] + P[i + 14]) / 2) < 0) on++; line.median = [D.runs, Math.round(D.metres), on]; MED.runs += D.runs; MED.km += D.metres / 1000; MED.on += on; tri += D.index.length / 3;
  seen++; if (process.env.ALL || process.env.ONLY) console.log(c.id, JSON.stringify(line));
}
worst.sort((a, b) => a[0] - b[0]); for (const w of worst.slice(0, 15)) console.log(" ", w.join(" "));
console.log(seen, "squares:", Object.keys(N).map((k) => `${k} ${N[k]}, in the road ${BAD[k]}`).join("; "));
for (const w of near.sort((a, b) => a[0] - b[0]).slice(0, 12)) console.log("  inside", w.join(" ")); console.log("one inside another:", near.length, JSON.stringify(IN));
dist.sort((a, b) => a[0] - b[0]); console.log("photo signs:", JSON.stringify(WHY), "; from the photo's place, m: middle", dist[dist.length >> 1]?.[0].toFixed(2), "90 %", dist[(dist.length * 0.9) | 0]?.[0].toFixed(2), "most", dist.at(-1)?.[0].toFixed(1), "; over 15 m", dist.filter((q) => q[0] > 15).length, "; past a junction", past.length, "; the same face twice within 15 m", twice.length);
for (const w of twice.slice(0, 12)) console.log("  twice", w.join(" "));
for (const w of past.slice(0, 12)) console.log("  past", w.join(" ")); if (process.env.FAR) for (const q of dist.filter((q) => q[0] > 15)) console.log("  far", q.map((v) => v?.toFixed?.(1) ?? v).join(" "));
const top = (o) => JSON.stringify(Object.entries(o).sort((a, b) => b[1] - a[1])); if (process.env.FAR) console.log("over 15 m, photographed:", top(FAR), "\nwithout a code of ours:", top(UNK));
console.log("medians:", MED.runs, "runs,", MED.km.toFixed(1), "km, over a carriageway", MED.on, "; triangles", tri); assert.equal(MED.on, 0);
if (!process.env.WAS) assert.equal(worst.length, 0, "a post stands in the carriageway");
if (!process.env.WAS) assert.equal(near.length, 0, "a post stands in another");
if (!process.env.WAS) assert.equal(past.length + twice.length, 0, "a sign past its junction, or the same face twice");
console.log("ok posts clear");
