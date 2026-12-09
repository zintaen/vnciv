// Street-name plates at the corners and QCVN 41 sign posts (world/signs.js, a lazy chunk; the world core's road file),
// near the player, the street tiles' around the square too: in once the module is (the kit relay, systems/kit.js, then puts them in the kit).
import { register } from "../registry.js";

register("scene", { id: "signs", order: 970, at: { dispose: 0 }, build(w) {
  const { C, occ, sp, surface, scene, phone } = w;
  const reSign = () => { w.kitAt = null; if (w.lastView && !w.disposed) w.view(...w.lastView, true); };
  // (the street tiles' own around the square: w.far.signs, detail/draw.js)
  if (!occ) import("../world/signs.js").then((m) => { if (w.disposed) return; w.signs = m.createSigns(C.coreRoads || null, sp, surface, scene, phone, reSign, { half: C.half_m, more: (x, y, R) => w.far?.signs?.(x, y, R) || [] }); reSign(); }).catch((e) => console.warn("game: no street signs", e));
  return { dispose: () => w.signs?.dispose() };
} });
