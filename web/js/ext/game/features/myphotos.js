// P5: the reader's own photos taken here (../myphotos.js, this device only), hung once a scene is shown.
import { register } from "../registry.js";

register("feature", {
  id: "myphotos", order: 60,
  shown: (S, C) => { import("../myphotos.js").then((m) => m.hang(S, C)).catch((err) => console.warn("game: myphotos.js", err)); }, // P5: the reader's own photos taken here (this device only)
});
