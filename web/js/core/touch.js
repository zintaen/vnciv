// Is this a phone or a tablet with nothing but a touch screen? The 3D (the role-play, the street under the 2.5D view) is
// for computers (owner 2026-12-08): 80 MB, a keyboard and a mouse. A laptop with a touch screen has a fine pointer too;
// a pen does not make a phone a computer. node web/js/core/touch.test.mjs
export const touchOnly = (win = globalThis) => !!win.navigator?.maxTouchPoints
  && (!win.matchMedia?.("(any-pointer: fine)").matches || Math.min(win.screen?.width ?? 1e4, win.screen?.height ?? 1e4) < 600);
