// The one seam between the map's sticker sheets and the 2.5D layer (startup-light: no three.js here). A sheet's draw
// call asks viaModel first; the layer (ext/twofive/index.js) answers true when it draws that figure as its role-play
// model (queued for this frame's 3D pass, at the sticker's own size), so the sticker is left out.
let f = null;
/** The 2.5D layer installs its handler (null: stickers only). */
export const setModelDraw = (fn) => { f = fn; };
/** sheet "main" | "v" | "r" | "n", then the sticker call's own arguments. */
export const viaModel = (sheet, ctx, id, v, dx, dy, x, y, unit) => f !== null && f(sheet, ctx, id, v, dx, dy, x, y, unit);
