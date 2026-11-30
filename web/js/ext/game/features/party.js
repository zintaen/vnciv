// G4b: co-op parties + mini map (../party.js, fetched as the mode opens); its guide mode's next stop.
import { register } from "../registry.js";
import { current } from "../mode.js";

register("feature", {
  id: "party", order: 20,
  // --- G4b hook: co-op parties + mini map (./party.js); "Hỏi thêm" in use() (features/ask.js) ---
  open: (S) => { (S.partyP = import("../party.js")).then((m) => { if (current(S)) S.party = m.attach(S); }).catch((err) => console.warn("game: party.js", err)); },
  used: (S, it) => { if (it.kind === "landmark") S.party?.pick?.(it); }, // (C13 guide mode: the leader's next stop)
  welcome: (S, m) => S.party?.welcome(m), // G4b hook
  query: (S, id) => S.party?.query(id), // G4b hook (the presence room's 4th argument: a party's shard)
  trip: (S, o) => S.party?.trip(o), // G4b hook: the leader's party is asked to join
  exited: (S) => S.party?.detach(), // G4b hook
});
