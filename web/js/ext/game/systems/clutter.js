// Lettered shop signs, wall AC units, balcony laundry and Vietnamese shopfront clutter (world/clutter.js; WebGPU uses
// gpu.js clutterSignMat TSL nodes for atlas lightboxes). The kit relay (systems/kit.js) fills them with the kit houses and blocks.
import { register } from "../registry.js";
import { streetClutter } from "../world/clutter.js";

register("scene", { id: "clutter", order: 650, build(w) {
  const clutter = streetClutter();
  if (w.gpu) {
    for (const m of clutter.meshes) {
      w.gpu.fixGeo?.(m.geometry, m);
      m.material = w.gpu.nodeOf?.(m.material, m) || m.material;
    }
  }
  w.scene.add(...clutter.meshes);
  w.clutter = clutter;
  return {
    setDay: (d) => clutter.night(d.lit ?? d.night),
    dispose: () => clutter.dispose(),
  };
} });
