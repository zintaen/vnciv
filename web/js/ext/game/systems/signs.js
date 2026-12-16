// Street-name plates at the corners and QCVN 41 sign posts (world/signs.js, a lazy chunk; the world core's road file),
// near the player, the street tiles' around the square too: in once the module is (the kit relay, systems/kit.js, then puts them in the kit).
import { register } from "../registry.js";

register("scene", { id: "signs", order: 970, at: { dispose: 0 }, build(w) {
  const { C, occ, sp, surface, scene } = w;
  const onMapillary = w.opts?.onMapillary;
  const reSign = () => { w.kitAt = null; if (w.lastView && !w.disposed) w.view(...w.lastView, true); };
  // (the street tiles' own around the square: w.far.signs, detail/draw.js)
  if (!occ) Promise.all([import("../world/signs.js"), import("../world/mapillary.js")]).then(([m, mly]) => {
    if (w.disposed) return;
    w.signs = m.createSigns(C.coreRoads || null, sp, surface, scene, reSign, { half: C.half_m, more: (x, y, R) => w.far?.signs?.(x, y, R) || [], scale: () => (w.lodTier === "clean" ? 0.5 : 1) });
    reSign();
    mly.loadMapillarySigns().then(async (layer) => {
      if (w.disposed || !layer) return;
      await mly.ensureMapillaryForScene(layer, C);
      if (w.disposed || !layer.features.length) return;
      const added = w.signs?.addMapillary?.(layer, C, sp) || 0;
      if (added > 0) { reSign(); onMapillary?.(layer); }
    }).catch((e) => console.warn("game: mapillary signs", e));
  }).catch((e) => console.warn("game: no street signs", e));
  return { dispose: () => w.signs?.dispose() };
} });
