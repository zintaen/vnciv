// Daily/Weekly Quests, Passport Stamps & Achievements: ../play.js, loaded lazily and opened via J (.gm-dialog).
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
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

register("feature", {
  id: "play",
  order: 58,
  entered: (S, id) => { if (S.play) S.play.entered(id); else load(S); },
  signedIn: (S) => S.play?.sync?.(),
  exit: (S) => { S.play?.dispose(); S.play = null; S.playP = null; S._playCss?.remove(); S._playCss = null; },
});
