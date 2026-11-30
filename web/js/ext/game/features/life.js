// playlife: interiors, seasonal activities, locals remember you (../life/index.js, fetched as the mode opens; prompts only, no menu).
import { register } from "../registry.js";
import { current } from "../mode.js";

register("feature", {
  id: "life", order: 50,
  // --- playlife hook: interiors, seasonal activities, locals remember you (./life/index.js; prompts only, no menu) ---
  live: (S) => { import("../life/index.js").then((m) => { if (current(S)) S.life = m.attach(S); }).catch((err) => console.warn("game: life", err)); },
  entering: (S) => S.life?.leave(), // (playlife: out of a building first)
  near: (S, best) => (S.life ? S.life.near(best, S.px, S.py) : best), // (playlife: a door, else a seasonal activity)
  exit: (S) => S.life?.dispose(),
});
