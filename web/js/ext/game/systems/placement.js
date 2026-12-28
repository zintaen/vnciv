// Where the street furniture stands (world/place.js furniture: trees, power poles, lamps, off every carriageway,
// building and water) and the space every placement asks (core/space.js); wet(x, y): over water.
import { register } from "../registry.js";
import { inside } from "../geom.js";
import { rng } from "../logic.js";
import { treeGeos } from "../world/meshes.js";
import { furniture, hangersOf, occupancy } from "../world/place.js";
import { createSpace } from "../../../core/space.js";
import { drawnClear, postClear } from "../../../core/streetplan.js";

register("scene", { id: "placement", order: 400, pause: true, *build(w) {
  const { C, occ, sched, sp0, sea } = w;
  // trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings
  const r = rng(7), tgs = treeGeos(), treeAt = [[], [], []];
  const sp = sched.tracks.length ? createSpace(C, { roads: C.roads, reuse: sp0 }) : sp0;
  if (w.plan) sp.clear = drawnClear(sp.road, w.plan, w.plan.rows); // (off the carriageway as it is drawn, not only off its streets' own lines: a post stood 0.9 m inside a measured mouth)
  sp.posts = postClear(sp.clear, C.coreRoads?.edges);
  const st = w.statueDiscs || [];
  if (st.length) { sp.occ ||= occupancy(); sp.occ.add("statue", st); sp.occ.set("statue-crowns", st.map(([x, y]) => [x, y, 8])); } // (systems/landmarks.js: a plinth holds its ground; while the furniture is laid, no crown over it either)
  const F = furniture(C, C.roads, sp, r);
  if (st.length) sp.occ.set("statue-crowns", []); // (world/place.js: off every carriageway, building and water)
  const M = w.measured; // (systems/street_measured.js: what stands in the streets measured from photos)
  if (M) { F.lamps.push(...M.lamps); sp.occ.add("street", M.solids); sp.occ.add("street-loose", M.loose.rows().filter((q) => q.r).map((q) => [q.x, q.y, q.r])); }
  if (M) F.trees = yield* M.adopt(F.trees);
  if (occ) F.poles.length = F.lamps.length = 0; // (occupier_built: no street furniture among the structures built under the occupation, like the shop fronts)
  sp.hang = hangersOf(F); // (world/mapillary.js: a sign with no room of its own)
  for (const [x, y, k] of F.trees) treeAt[k].push([x, y]);
  // over water (a bridge): no trees or power poles there
  const wbox = (C.water || []).map((w) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < w.length; i += 2) { a = Math.min(a, w[i]); c = Math.max(c, w[i]); b = Math.min(b, w[i + 1]); d = Math.max(d, w[i + 1]); } return [a, b, c, d, w]; });
  const wet = (x, y) => wbox.some(([a, b, c, d, w]) => x >= a && x <= c && y >= b && y <= d && inside(w, x, y)) !== (sea && !(C.land || []).some((l) => inside(l, x, y)));
  Object.assign(w, { treeR: r, tgs, treeAt, sp, F, wet, sp0: null }); // (F: until the lamps take theirs; sp0: sp's own)
} });
