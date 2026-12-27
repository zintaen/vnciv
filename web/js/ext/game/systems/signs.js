// Street-name plates at the corners and QCVN 41 sign posts (world/signs.js, a lazy chunk; the world core's road file),
// near the player, the street tiles' around the square too: in once the module is (the kit relay, systems/kit.js, then puts them in the kit).
import { register } from "../registry.js";
import { loadSigns } from "../../../core/signs.js";
import { POST_R } from "../world/place.js";

register("scene", { id: "signs", order: 970, at: { dispose: 0 }, build(w) {
  const { C, occ, sp, surface, scene } = w;
  let asked = 0, r = 0;
  const onMapillary = w.opts?.onMapillary;
  const reSign = () => { w.onSigns?.(); sp.occ?.set("signs", (w.signs?.spots || []).filter((s) => s.hasPost !== false).map((s) => [s.x, s.y, POST_R])); w.settleLights?.(); w.kitAt = null; if (w.lastView && !w.disposed) w.view(...w.lastView, true); };
  // (the street tiles' own around the square: w.far.signs, detail/draw.js)
  if (!occ) Promise.all([import("../world/signs.js"), import("../world/mapillary.js"), loadSigns()]).then(([m, mly]) => {
    if (w.disposed) return;
    r = m.SIGN_R; w.signs = m.createSigns(C.coreRoads || null, sp, surface, scene, reSign, { half: C.half_m, more: (x, y, R) => w.far?.signs?.(x, y, R) || [], scale: () => (w.lodTier === "clean" ? 0.5 : 1) });
    let hid = [];
    const measured = () => { // (a measured street has its own; the others there come back when it goes)
      const M = C.measured, L = w.signs.spots; if (!M) return;
      const all = L.filter((s) => !s.measured).concat(hid), on = (s) => M.inside(s.x, s.y, 1);
      hid = all.filter(on); L.splice(0, L.length, ...all.filter((s) => !on(s)), ...(w.measured?.signs || []));
    };
    w.resign = () => { measured(); reSign(); }; // (systems/street_measured.js: a street came or went)
    measured();
    reSign();
    mly.loadMapillarySigns().then(async (layer) => {
      if (w.disposed || !layer) return;
      await mly.ensureMapillaryForScene(layer, C);
      if (w.disposed || !layer.features.length) return;
      const added = w.signs?.addMapillary?.(layer, C, sp) || 0;
      if (added > 0) { measured(); reSign(); onMapillary?.(layer); }
    }).catch((e) => console.warn("game: mapillary signs", e));
  }).catch((e) => console.warn("game: no street signs", e));
  // the street tiles come in after the player got there: laid again when what they hold round the last place has changed
  const update = (t) => { if (!w.signs || !w.kitAt || Math.abs(t - asked) < 1) return; asked = t; if ((w.far?.signs?.(...w.kitAt, r) || []).length !== w.signs.stats.tiles) reSign(); };
  return { update, dispose: () => { w.resign = null; w.signs?.dispose(); } };
} });
