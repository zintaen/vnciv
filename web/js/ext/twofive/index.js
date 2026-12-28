// The 2.5D entity layer's startup part (the rest, ./run.js, and three.js load on first need; see run.js): the sticker
// seam answers "no model" until the layer is in, and asks for it the first time a sticker is drawn, or the first frame
// over a role-play square at street zoom (the shared traffic and landmarks there have no sticker call).
import { goesDown, setModelDraw } from "./hook.js";
import { t } from "../../i18n.js";

export function install(app) {
  let p = null;
  const go = () => (p ??= import("./run.js").then((m) => { m.start(app); app.requestDraw?.(); }).catch((e) => { p = null; console.warn("twofive: did not load", e); if (app.seamWish) app.seamWish = null, app.ui?.toast?.(t("The street view could not load. Check the connection and try again.")); }));
  setModelDraw(() => { go(); return false; });
  // the seamless zoom's step asked for before any of it has loaded: kept, and taken up by run.js (a scroll is never lost)
  // (seamLater is there from the start where the zoom goes down: the + key asks through it too, main.js zoomStep; a wish loads the layer, model or not)
  if (goesDown()) app.seamLater = (...at) => { app.seamWish = at; go(); return true; }, addEventListener("wheel", function early(e) {
    if (app.seam) return removeEventListener("wheel", early, true);
    const c = app.cam, r = document.getElementById("map")?.getBoundingClientRect();
    if (e.deltaY < 0 && r && c?.scale >= c.maxScale * 0.98) app.seamLater(e.clientX - r.left, e.clientY - r.top, c.link || app.seamWish?.[2]); else app.seamWish = null;
  }, { capture: true, passive: true });
  const S = app.streets;
  app.motion?.register?.({
    id: "twofive-wake", z: -1001, active: () => false,
    draw(_ctx, cam) { if (!p && S?.on && (app.w?.grid?.R ?? 25) * cam.scale >= S.SIM_RPX && S.inView(cam.view())) go(); },
  });
}
