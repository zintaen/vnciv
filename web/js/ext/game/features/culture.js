// G5e: culture topics in the locals' dialogue (../npc/culture-topics.js, fetched as the mode opens).
import { register } from "../registry.js";
import { current } from "../mode.js";

register("feature", {
  id: "culture", order: 30,
  live: (S) => { import("../npc/culture-topics.js").then((m) => { if (current(S)) S.uninstallCulture = m.installCultureTopics(m.loadCulture()); }).catch((err) => console.warn("game: culture", err)); },
  exit: (S) => S.uninstallCulture?.(),
});
