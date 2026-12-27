// Multiplayer Co-op (pillion attachment, checkpoint races, quick emotes & group photo): ../coop.js, toggled by O.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { current } from "../mode.js";

function load(S) {
  return (S.coopP ||= import("../coop.js").then((m) => {
    if (!current(S)) return null;
    return (S.coop = m.createCoopManager(S));
  }).catch((err) => { console.warn("game: coop.js", err); S.coopP = null; return null; }));
}

function openCoop(S) {
  if (!S.world) return;
  if (S.coop) S.coop.openDialog();
  else load(S).then((c) => { if (c && current(S)) c.openDialog(); });
}

addKey({ online: true, action: "emote", default: "o", order: 67, group: () => t("Online"), label: () => t("Co-op & Emotes"), run: openCoop });

register("feature", {
  id: "coop",
  order: 77,
  online: true,
  open: (S) => { load(S); },
  frame: (S, dt) => S.coop?.frame(dt),
  key: (S, k) => S.coop?.onKey(k),
  emote: (S, m) => { if (S.coop) S.coop.onEmote(m); else load(S).then((c) => c?.onEmote(m)); },
  race: (S, m) => { if (S.coop) S.coop.onRace(m); else load(S).then((c) => c?.onRace(m)); },
  snap: (S, m) => { if (S.coop) S.coop.onSnap(m); else load(S).then((c) => c?.onSnap(m)); },
  ride: (S, m) => { if (S.coop) S.coop.onRide(m); else load(S).then((c) => c?.onRide(m)); },
  peerDrop: (S, id) => S.coop?.onPeerDrop(id),
  exit: (S) => { S.coop?.dispose(); S.coop = null; S.coopP = null; },
});
