// Daily/Weekly Quests, Passport Stamps & Achievements: ../play.js, loaded lazily and opened via J (.gm-dialog).
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey, keyName, keyOf } from "../keys.js";
import { current } from "../mode.js";

function load(S) {
  return (S.playP ||= import("../play.js").then((m) => {
    if (!current(S)) return null;
    if (!S._playCss && S.el) {
      const st = document.createElement("style");
      st.textContent = m.CSS;
      S.el.appendChild(st);
      S._playCss = st;
    }
    return (S.play = m.attach(S));
  }).catch((err) => { console.warn("game: play.js", err); S.playP = null; return null; }));
}

function openQuests(S) {
  if (!S.world) return;
  if (S.play) S.play.dialog("today");
  else load(S).then((p) => { if (p && current(S)) p.dialog("today"); });
}

addKey({ action: "questlog", default: "j", order: 66, group: () => t("World"), label: () => t("Quests & Passport"), run: openQuests });

// One more hint, once in this browser: what else there is to do, after four minutes in the street, when the player has
// stood still for three seconds with nothing open and nothing else being said.
const HINT = "vnciv-game-hint2", HINT_S = 240, STILL_S = 3;
let played = 0, still = 0, at = "", hinted = null;
function hint(S, dt) {
  hinted ??= (() => { try { return !!localStorage.getItem(HINT); } catch { return true; } })();
  if (hinted || !(dt > 0) || S.el.classList.contains("gm-aloft")) return;
  played += dt;
  const here = `${S.px},${S.py}`; still = here === at ? still + dt : 0; at = here;
  if (played < HINT_S || still < STILL_S || S.live?.car || S.air || S.swim || S.superhero || S.dialogOpen() || S.panelOpen() || S.photo?.isActive?.() || S.$(".gm-toast")?.childElementCount) return;
  hinted = true; try { localStorage.setItem(HINT, "1"); } catch { /* private mode */ }
  const k = (a) => keyName(keyOf(a));
  S.toast(t("More to do here: {h} for street jobs · {j} for quests and your passport · {p} to take photos", { h: k("minijob"), j: k("questlog"), p: k("photomode") }), { label: t("Close"), run() {} });
}

register("feature", {
  id: "play",
  order: 58,
  frame: hint,
  entered: (S, id) => { if (S.play) S.play.entered(id); else load(S); },
  signedIn: (S) => S.play?.sync?.(),
  exit: (S) => { S.play?.dispose(); S.play = null; S.playP = null; S._playCss?.remove(); S._playCss = null; },
});
