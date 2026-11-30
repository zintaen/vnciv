// The 2.5D entity layer's startup part (the rest, ./run.js, and three.js load on first need; see run.js): the sticker
// seam answers "no model" until the layer is in, and asks for it the first time a sticker is drawn, or the first frame
// over a role-play square at street zoom (the shared traffic and landmarks there have no sticker call).
import { setModelDraw } from "./hook.js";

export function install(app) {
  let p = null;
  const go = () => (p ??= import("./run.js").then((m) => { m.start(app); app.requestDraw?.(); }).catch((e) => { p = null; console.warn("twofive: did not load", e); }));
  setModelDraw(() => { go(); return false; });
  const S = app.streets;
  app.motion?.register?.({
    id: "twofive-wake", z: -1001, active: () => false,
    draw(_ctx, cam) { if (!p && S?.on && (app.w?.grid?.R ?? 25) * cam.scale >= S.SIM_RPX && S.inView(cam.view())) go(); },
  });
}
