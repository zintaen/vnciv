// Lettered shop signs, wall AC units and balcony laundry with the kit's fronts (world/clutter.js; not on WebGPU: its
// atlas cells are a shader patch). The kit relay (systems/kit.js) fills them with the kit houses and blocks.
import { register } from "../registry.js";
import { streetClutter } from "../world/clutter.js";

register("scene", { id: "clutter", order: 650, build(w) {
  const clutter = w.gpu ? null : streetClutter();
  if (clutter) w.scene.add(...clutter.meshes);
  w.clutter = clutter;
  return {
    setDay: (d) => clutter?.night(d.lit ?? d.night),
    dispose: () => clutter?.dispose(),
  };
} });
