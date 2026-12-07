// Where the street furniture stands (world/place.js furniture: trees, power poles, lamps, off every carriageway,
// building and water) and the space every placement asks (core/space.js); wet(x, y): over water.
import { register } from "../registry.js";
import { inside } from "../geom.js";
import { rng } from "../logic.js";
import { treeGeos } from "../world/meshes.js";
import { furniture, occupancy } from "../world/place.js";
import { createSpace } from "../../../core/space.js";

register("scene", { id: "placement", order: 400, pause: true, build(w) {
  const { C, phone, occ, sched, sp0, sea } = w;
  // trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings
  const r = rng(7), tgs = treeGeos(phone), treeAt = [[], [], []];
  const sp = sched.tracks.length ? createSpace(C, { roads: C.roads, reuse: sp0 }) : sp0;
  const st = w.statueDiscs || [];
  if (st.length) { sp.occ ||= occupancy(); sp.occ.add("statue", st); sp.occ.set("statue-crowns", st.map(([x, y]) => [x, y, 8])); } // (systems/landmarks.js: a plinth holds its ground; while the furniture is laid, no crown over it either)
  const F = furniture(C, C.roads, sp, r, phone);
  if (st.length) sp.occ.set("statue-crowns", []); // (world/place.js: off every carriageway, building and water)
  if (occ) F.poles.length = F.lamps.length = 0; // (occupier_built: no street furniture among the structures built under the occupation, like the shop fronts)
  for (const [x, y, k] of F.trees) treeAt[k].push([x, y]);
  // over water (a bridge): no trees or power poles there
  const wbox = (C.water || []).map((w) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < w.length; i += 2) { a = Math.min(a, w[i]); c = Math.max(c, w[i]); b = Math.min(b, w[i + 1]); d = Math.max(d, w[i + 1]); } return [a, b, c, d, w]; });
  const wet = (x, y) => wbox.some(([a, b, c, d, w]) => x >= a && x <= c && y >= b && y <= d && inside(w, x, y)) !== (sea && !(C.land || []).some((l) => inside(l, x, y)));
  Object.assign(w, { treeR: r, tgs, treeAt, sp, F, wet, sp0: null }); // (F: until the lamps take theirs; sp0: sp's own)
} });
