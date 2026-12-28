// divworld: the regional life of a near z9 tile (stream.js build; registry "tile"; countrydraw.js: its kit models; the
// plain trees and houses after it step aside for them: tile.life's skipHouse and zone).
import { register } from "../registry.js";

register("tile", {
  id: "life", order: 30,
  *build(tile, st) {
    const { t, key, opts, g, x0, y0, open, mats } = tile, LD = st.LD;
    const life = opts.near && t.z === 9 && LD ? yield* LD.tile(g, t, key, opts.near, x0, y0, open, tile.dry) : null;
    if (life) mats.push(...life.mats);
    tile.life = life;
  },
});
