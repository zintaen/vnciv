// G3: quests, achievements, province teams, shared events, share cards (../play.js, fetched as the mode opens).
import { register } from "../registry.js";
import { current } from "../mode.js";

register("feature", {
  id: "play", order: 10,
  // --- G3 hook: quests, achievements, province teams, shared events, share cards (./play.js) ---
  // (attached after party.js's attach, as the larger play.js always landed on the baseline: both prepend a button to
  // .gm-actions, so the 🎯 button stays first; features/party.js leaves its load on S.partyP; the fetch starts first)
  open: (S) => { const p = import("../play.js"); Promise.resolve().then(() => Promise.all([p, S.partyP?.catch(() => null)])).then(([m]) => { if (current(S)) S.play = m.attach(S); }).catch((err) => console.warn("game: play.js", err)); },
  entered: (S, id) => S.play?.entered(id, S.via), // G3 hook (via: the travel leg of a trip, else a switch)
  events: (S, m) => S.play?.events(m), // G3 hook: the room's shared events
  exited: (S) => S.play?.detach(), // G3 hook
});
