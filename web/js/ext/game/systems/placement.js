// Where the street furniture stands (world/place.js furniture: trees, power poles, lamps, off every carriageway,
// building and water) and the space every placement asks (core/space.js); wet(x, y): over water.
import { register } from "../registry.js";
import { hubGround } from "../social/hub_sites.js";
import { insideOf } from "../geom.js";
import { rng } from "../logic.js";
import { treeGeos } from "../world/meshes.js";
import { BANK, TRUNK_R, furniture, hangersOf, landTrees, occupancy, onDeck, onWire, poleSpans, underWires } from "../world/place.js";
import { createSpace } from "../../../core/space.js";
import { drawnClear, postClear } from "../../../core/streetplan.js";

register("scene", { id: "placement", order: 400, pause: true, *build(w) {
  const { C, occ, sched, sp0, sea } = w;
  // trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings
  const r = rng(7), tgs = treeGeos(), treeAt = [[], [], [], []] /* (3: under the power lines) */;
  const sp = sched.tracks.length ? createSpace(C, { roads: C.roads, reuse: sp0 }) : sp0;
  if (w.plan) sp.clear = drawnClear(sp.road, w.plan, w.plan.rows); // (off the carriageway as it is drawn, not only off its streets' own lines: a post stood 0.9 m inside a measured mouth)
  sp.posts = postClear(sp.clear, C.coreRoads?.edges);
  const st = w.statueDiscs || [], crowns = st.concat((C.memorials || []).filter((r) => r.form !== "none").map((r) => [r.x, r.y])).map(([x, y]) => [x, y, 8]);
  if (crowns.length) { sp.occ ||= occupancy(); sp.occ.add("statue", st); sp.occ.set("statue-crowns", crowns); } // (systems/landmarks.js: a plinth holds its ground; while the furniture is laid, no crown over it either)
  sp.occ ||= occupancy(); sp.occ.set("hub-plot", hubGround(w.hubs || {})); // (no tree, post or lamp on their ground or before their doors; social/hubs3d.js sets their walls)
  sp.raised = w.osmBridges?.hasBridges ? (x, y) => w.osmBridges.lift(x, y) > 0.6 : null;
  if (w.osmBridges?.hasBridges) sp.deck = (x, y) => onDeck(w.osmBridges.lift, x, y);
  const F = furniture(C, C.roads, sp, r);
  if (crowns.length) sp.occ.set("statue-crowns", []); // (world/place.js: off every carriageway, building and water)
  const M = w.measured; // (systems/street_measured.js: what stands in the streets measured from photos)
  if (M) { F.lamps.push(...M.lamps); sp.occ.add("street", M.solids); sp.occ.add("street-loose", M.loose.rows().filter((q) => q.r).map((q) => [q.x, q.y, q.r])); }
  if (occ) F.poles.length = F.lamps.length = 0; // (occupier_built: no street furniture among the structures built under the occupation, like the shop fronts)
  sp.hang = hangersOf(F); // (world/mapillary.js: a sign with no room of its own)
  const under = underWires(F.poles); tgs.push(tgs[0]);
  if (M) F.trees = yield* M.adopt(F.trees, under);
  w.spans = poleSpans(F.poles, w.baseGround || w.ground);
  if (M) { const cut = new Set(); for (const s of w.spans) for (let k = 0; k <= 40 && !cut.has(s.b); k++) { const q = onWire(s, k / 40); if (M.inCrown(q[0], -q[2], q[1])) cut.add(s.b); } w.spans = w.spans.filter((s) => !cut.has(s.b)); } // (a measured tree keeps its size: no line is strung through it)
  for (const [x, y, k] of F.trees) treeAt[under(x, y) ? 3 : k].push([x, y]);
  // over water (a bridge): no trees or power poles there
  const wbox = (C.water || []).map((w) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < w.length; i += 2) { a = Math.min(a, w[i]); c = Math.max(c, w[i]); b = Math.min(b, w[i + 1]); d = Math.max(d, w[i + 1]); } return [a, b, c, d, insideOf(w)]; }), lands = (C.land || []).map(insideOf);
  const wet = C.holes ? sp0.wet : (x, y) => wbox.some(([a, b, c, d, w]) => x >= a && x <= c && y >= b && y <= d && w(x, y)) !== (sea && !lands.some((l) => l(x, y)));
  if (w.landCls && !occ) for (const [x, y, k] of landTrees(w.landCls, C.half_m, (x, y, c) => (sp.posts || sp.clear)(x, y) >= 1.5 && !sp.hit(x, y, 1.5) && !sp.deck?.(x, y) && !wet(x, y) && sp.dry(x, y, 3) && sp.dry(x, y, BANK(c)) && !(sp.rail?.(x, y) < 1.5) && !C.measured?.inside(x, y, 12) && !sp.occ.hit(x, y, TRUNK_R), 1, w.hasRelief && ((x, y) => { const g = w.uncut || w.ground0; return Math.min(2, Math.hypot(1, (g(x + 6, y) - g(x - 6, y)) / 12, (g(x, y + 6) - g(x, y - 6)) / 12)); }))) { if (sp.occ.hit(x, y, TRUNK_R, null, -0.4)) continue; /* (they were asked for all at once, before any of them stood: two grew into one another in Hà Nội; 1.1 m apart, a trunk may be 0.5 thick) */ sp.occ.add("street", [[x, y, TRUNK_R]]); treeAt[under(x, y) ? 3 : k].push([x, y, true]); }
  Object.assign(w, { treeR: r, tgs, treeAt, sp, F, wet, sp0: null }); // (F: until the lamps take theirs; sp0: sp's own)
} });
