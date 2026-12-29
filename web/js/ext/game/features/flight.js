// The city view (owner 2026-12-24): /travel opens high over the city; a place chosen by a click or a search is flown down
// to in one shot and the player starts there (../flight.js). A link
// with game=<scene>, a phone, an embed and the WebGPU trial open where the player stood, as before.
import { register } from "../registry.js";
import { hashCity } from "../logic.js";
import { current } from "../mode.js";
import { createStep } from "../../twofive/step.js";
import { t } from "../../../i18n.js";
import "../../../i18n/vi-flight.js";
import { isSoftwareGpu, rendererName } from "../look/tier.js";

const wanted = (S) => S.opts.under || S.opts.standalone && !hashCity(location.hash) && !/[?&]gpu=/.test(location.search) && matchMedia("(hover: hover) and (pointer: fine)").matches;

// The way back up (ext/twofive/seam.js): Esc, the menu's exit, or the wheel past the street camera's farthest.
function rise(S) {
  if (S.rising) return true;
  if (!S.app.seam?.able() || S.opts.standalone || S.flight || !S.world || isSoftwareGpu(rendererName(S.world.renderer))) return undefined;
  S.rising = true; S.keepPos(); S.app.seam.back(S); S.toast(t("Back up to the map…"));
  import("../flight.js").then((F) => F.openRise(S)).catch((e) => { console.warn("game: no way up", e); if (current(S)) S.exit(); });
  return true;
}

register("feature", {
  id: "flight", order: 1, // (first: while it is on, the keys and Esc are its own)
  open(S) {
    if (!wanted(S)) return;
    S.flightHad = S.save.pos; // (before entering the scene writes the spot it opens on)
    S.flightP = import("../flight.js").catch((e) => { console.warn("game: no city view", e); return null; });
  },
  entered(S) { S.flightP?.then((F) => { if (F && current(S) && !S.flight && !isSoftwareGpu(rendererName(S.world.renderer))) F.beginCity(S); }); },
  /** The scene is built, the loading screen still up → a Promise: the city view stands ready behind it (or there is none). */
  arrive(S, id) {
    const p = S.flightP;
    S.flightP = null; // (the first scene of the visit only)
    if (isSoftwareGpu(rendererName(S.world.renderer))) return null; // (half a million houses: not without a GPU)
    return p?.then((F) => (F && current(S) ? F.openCityView(S, id) : null)).catch((e) => console.warn("game: no city view", e));
  },
  aloft: (S, dt) => S.flight?.before(dt),
  camera: (S, dt) => { S.flight?.after(dt); },
  key: (S, k) => S.flight?.key(k),
  back: (S) => S.flight?.back(),
  leave: rise,
  farther(S, f) {
    if (!S.app.seam?.able() || S.flight || Math.hypot(...(S.vel || [0, 0])) > 3) return;
    S.upStep ||= createStep({ rest: 300, within: 1200, gain: 1.8 });
    if (S.upStep.feed(performance.now(), f, true)) rise(S);
    else if (!S.upSaid) { S.upSaid = true; S.toast(t("Scroll on to go back up to the map")); }
  },
  /** The picture is lost (mode.js rebuild): on the way down he stands where he was going, high over the city the city view comes back. */
  lost(S) {
    S.farKept?.far.dispose(); S.farKept = null;
    const F = S.flight, go = F?.go; if (!F) return;
    F.dispose(); S.flight = null; S.rising = false;
    if (!go) this.open(S); else if (!go.placed) { S.px = go.x; S.py = go.y; }
  },
  exit: (S) => { S.flight?.dispose(); S.flight = null; S.farKept?.far.dispose(); S.farKept = null; },
});
