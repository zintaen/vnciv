// The intermediate 2.5D atlas's startup part (a late extension: nothing at first paint or startup). Past the 2D map's
// old closest zoom the map tilts into a plan-oblique view of the role-play's own world (./run.js, lazy: the country
// stream, the street tiles and the 2.5D layer's renderer). It loads as the zoom nears the band; the band and the
// view's rules are in run.js.
export const WAKE = 30; // css px per map unit: start loading here (the band starts at the old max, 40)

export function install(app) {
  let p = null;
  app.motion?.register?.({
    id: "atlas25d-wake", z: -1002, active: () => false,
    draw(_ctx, cam) { if (!p && cam.scale >= WAKE) p = import("./run.js").then((m) => m.start(app)).catch((e) => { console.warn("atlas25d: did not load", e); }); },
  });
}
