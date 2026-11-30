// G3: quests, achievements, province teams, shared events, share cards (../play.js, fetched as the mode opens).
import { register } from "../registry.js";
import { current } from "../mode.js";

register("feature", {
  id: "play", order: 10,
  // --- G3 hook: quests, achievements, province teams, shared events, share cards (./play.js) ---
  open: (S) => { import("../play.js").then((m) => { if (current(S)) S.play = m.attach(S); }).catch((err) => console.warn("game: play.js", err)); },
  entered: (S, id) => S.play?.entered(id, S.via), // G3 hook (via: the travel leg of a trip, else a switch)
  events: (S, m) => S.play?.events(m), // G3 hook: the room's shared events
  exited: (S) => S.play?.detach(), // G3 hook
});
