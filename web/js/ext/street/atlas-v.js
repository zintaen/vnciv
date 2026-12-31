// Vehicles v2 (phase V): regional and cultural vehicles (công nông, ba gác, xe bò, loaded motorbikes, xe ôm, ride-hail,
// couriers, raincoat riders, BRT and school buses, ghe bầu, ferries, cable-car cabins, a pack horse) drawn by the 2.5D
// layer from their kit models (vehicles2 / vehicles3, twofive/models.js sheet "v"); the old sprite sheet (sprites-v)
// is gone. Night lamps: the 2.5D layer's glows (twofive/run.js). Pure helpers kept: pickV, lightFrame, lightClass.
import { viaModel } from "../twofive/hook.js";
import { rainLevel } from "../../core/clock.js";

/** Always true (the models come from the 2.5D layer). */
export const atlasVReady = () => true;

/** Draws kind id (variant v) heading along (dx, dy), ground point (x, y), unit = one model unit in context coordinates
 *  (road vehicles: a motorbike's 1.9 m; boats: their length; people, animals, cabins: 1 m). False = not drawn. */
export function drawSpriteV(ctx, id, v, dx, dy, t, x, y, unit) {
  return viaModel("v", ctx, id, v, dx, dy, x, y, unit, t);
}

/** Overlay frame: 0 lamps, 1 left indicator, 2 right indicator (each blinking at 1.5 Hz: off phases show frame 0),
 *  3 brake lamps. signal -1 left, 1 right, 0 none; braking wins over a blink's off phase. */
export function lightFrame(t, signal, braking) {
  if (signal && Math.floor(t * 3) % 2 === 0) return signal < 0 ? 1 : 2;
  return braking ? 3 : 0;
}

/** Light overlay class for a vehicle: street/mix.js VEH cls ("bike" | "car" | "big") or a v2 kind id. */
const V2_CLASS = { congnong: "car", bagac: "bike", brt: "big", schoolbus: "big" };
export const lightClass = (clsOrId) => V2_CLASS[clsOrId] || (clsOrId === "car" || clsOrId === "big" ? clsOrId : "bike");
/**
 * Pick a v2 sprite for one vehicle from vehmix.json (pipeline/build/ext_transit.py): region one of its region ids, setting
 * "urban" | "rural", r a stable 0..1 draw, opts {month (1–12), rain (mm/h)}. Returns {id, v} or null (= keep the base
 * street mix). The shares are illustrative unless the doc says otherwise (doc.rules).
 */
export function pickV(doc, region, setting, r, { month = 0, rain = 0 } = {}) {
  const row = doc?.regions?.[region]?.[setting];
  if (!row) return null;
  const wet = rainLevel(rain) > 0 ? doc.raincoat_share ?? 0 : 0;
  if (r < wet) return { id: "rain_bike", v: Math.floor(r * 997) % 3 };
  let c = wet; // the raincoat share comes off the front of the draw, the kinds follow it
  for (const [id, share] of Object.entries(row)) {
    if (id === "moto_tet" && !(doc.tet_months || []).includes(month)) continue;
    c += share;
    if (r < c) return { id, v: Math.floor(r * 7919) % 4 };
  }
  return null;
}
