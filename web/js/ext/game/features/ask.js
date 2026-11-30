// G4b: "Hỏi thêm" after talking to a local (../ask.js; off until enabled).
import { register } from "../registry.js";

register("feature", {
  id: "ask", order: 70,
  used: (S, it) => { if (it.kind === "local") import("../ask.js").then((m) => m.offer(S)).catch(() => {}); }, // G4b hook: "Hỏi thêm" (off until enabled)
});
