// What nobody needs for the first view waits for it: hold() when the first scene starts to load, show() when it stands on
// the screen (or did not come). Without a hold() nothing waits.
let open = null;
export let shown = Promise.resolve();
export function hold() { if (!open) shown = new Promise((r) => { open = r; }); }
export function show() { open?.(); }
/** The layer of what only casts a shadow: the sun's and the lamps' shadow cameras see it, the picture leaves it out (it was drawn there all the same: 23 draws of nothing a picture). */
export const SHADOW_ONLY = 4;
export const seesShadows = (light) => { light.shadow.camera.layers.set(0); light.shadow.camera.layers.enable(SHADOW_ONLY); };
