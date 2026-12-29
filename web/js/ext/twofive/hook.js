// The one seam between the map's sticker sheets and the 2.5D layer (startup-light: no three.js here). A sheet's draw
// call asks viaModel first; the layer (ext/twofive/index.js) answers true when it draws that figure as its role-play
// model (queued for this frame's 3D pass, at the sticker's own size), so the sticker is left out.
// t: the figure's clock (a walker's gait clock, core/util.js gaitT: it advances with the ground covered; NaN = standing).
import { touchOnly } from "../../core/touch.js";
/** Does the map's zoom go on down to the street (seam.js)? On a computer yes; phones and embeds stay on the map; ?seamless=0 turns it off (tests). */
export const goesDown = (search = globalThis.location?.search, win = globalThis) => { const q = new URLSearchParams(search); return q.get("seamless") !== "0" && q.get("embed") !== "1" && !touchOnly(win); };
let f = null, probe = null, aside = null, out = null, fit = null;
/** The drawn width (css px) of the next figure's carrier (lane, river; 0: free): core/scale.js carrierFit. */
export const CARRIER = { px: 0 };
/** The 2.5D layer installs its handler (null: stickers only). */
export const setModelDraw = (fn) => { f = fn; };
/** A test probe sees every figure drawn (tools/regress.py motion2d: heading vs velocity, gait vs ground). */
export const setProbe = (fn) => { probe = fn; };
/** sheet "main" | "v" | "r" | "n" | "w" (wild: divassets' pack "wild"), then the sticker call's own arguments, and its clock t. */
/** The 2.5D atlas's world draws this figure's kind itself (its houses, plants, boats): fn(sheet, id, v) → skip it. */
export const setAside = (fn) => { aside = fn; };
/** fn(ctx, x, y) → true: the figure stands where the map draws no Vietnamese ground (beyond the land border's line, up
 *  close: ext/islands2d/border.js), so nothing is drawn, neither the model nor the sticker. */
export const setOut = (fn) => { out = fn; };
/** fn(sheet, ctx, id, v, unit) → the unit to draw the figure at, or 0: not drawn, its layer draws its map symbol (a
 *  building or structure is never drawn over its true size: twofive/run.js). Applied before the probe sees the figure. */
export const setFit = (fn) => { fit = fn; };
export const viaModel = (sheet, ctx, id, v, dx, dy, x, y, unit, t = NaN) => {
  if (aside !== null && aside(sheet, id, v)) return true;
  if (out !== null && out(ctx, x, y)) return true;
  if (fit !== null && !(unit = fit(sheet, ctx, id, v, unit))) return false;
  if (probe !== null) probe(sheet, ctx, id, v, dx, dy, x, y, unit, t);
  return f !== null && f(sheet, ctx, id, v, dx, dy, x, y, unit, t);
};
