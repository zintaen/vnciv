// The HUD (owner 2026-12-06: ../hud.js, fetched as the mode opens): the minimap, the street and ward, the clock and the
// weather, a landmark's name on arrival; M the scene's map, Y the minimap north-up.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { current } from "../mode.js";

addKey({ action: "map", default: "m", order: 46, group: () => t("World"), label: () => t("Open the map"), run: (S) => S.hud?.bigMap() });
addKey({ action: "northup", default: "y", order: 47, group: () => t("World"), label: () => t("Minimap north-up"), run: (S) => S.hud && S.toast(S.hud.northUp() ? t("Minimap: north up") : t("Minimap: turns with you")) });

register("feature", {
  id: "hud", order: 5,
  live: (S) => { S.hudP = import("../hud.js").then((m) => { if (!current(S)) return; const st = document.createElement("style"); st.textContent = m.CSS; S.el.appendChild(st); S.hud = m.attach(S); if (S.C) S.hud.entered(); }).catch((err) => console.warn("game: hud", err)); },
  entered: (S) => S.hud?.entered(),
  frame: (S, dt) => S.hud?.frame(dt),
  near: (S, best) => { S.hud?.near(best); return best; },
  exit: (S) => { S.hud?.dispose(); S.hud = null; },
});
