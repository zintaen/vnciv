// The N1–N4 figures (crops and blossoms, worship and landscape icons, craftspeople, fire, smoke, coral, seagrass, road
// signs), shared by ext/flora, ext/sacred, ext/livelihood and ext/nature, are drawn by the 2.5D layer from their kit
// models (twofive/models.js sheet "n"); the old sprite sheet (sprites-n) is gone.
import { viaModel } from "../twofive/hook.js";
import { MODELS } from "../twofive/models.js";

/** Always true (the models come from the 2.5D layer). */
export const sheetReady = () => true;

/** Draws kind `id` (variant v), its anchor at (x, y), about `size` context units across (= the model's size on the
 *  map). False = not drawn (draw a vector shape then). */
export function drawN(ctx, id, v, x, y, size, t = NaN, dx = 0, dy = 0) {
  return viaModel("n", ctx, id, v, dx, dy, x, y, size, t);
}
/** The kind's entry ({variants}) when a model stands for it, else null. */
export const kindN = (id) => (MODELS.n[id] ? { v: [MODELS.n[id].asset].flat().length, f: 1 } : null);
