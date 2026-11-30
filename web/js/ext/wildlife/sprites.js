// The wildlife figures (cranes walking and flying, a shorebird flock, waders, a hornbill, sea turtles, a crocodile, a
// dugong, a shoal of cá linh, an otter, an elephant, a gaur and the primates) are drawn by the 2.5D layer from their kit
// models (pack "wild", one per wildlife.json species; twofive/models.js sheet "w"); the old sprite sheet is gone.
import { viaModel } from "../twofive/hook.js";

/** Always true (the models come from the 2.5D layer). */
export const wildReady = () => true;

/** Draws kind (variant v) heading along (dx, dy), its anchor at (x, y), the whole framing about `size` context units
 *  (the animal is size / 2.3). False = not drawn. */
export function drawWild(ctx, id, v, dx, dy, t, x, y, size) {
  return viaModel("w", ctx, id, v, dx, dy, x, y, size / 2.3, t);
}
