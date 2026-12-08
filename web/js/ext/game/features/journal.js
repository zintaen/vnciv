// G5e: the travel journal (../journal.js, fetched as the mode opens): the 📸 photo mode (button, its key, Esc), the locals met
// and the dialogue's notes.
import { t } from "../../../i18n.js";
import { esc } from "../../../format.js";
import { register } from "../registry.js";
import { addKey, keyOf, keyName } from "../keys.js";
import { current } from "../mode.js";

addKey({ action: "photo", default: "k", order: 45, group: () => t("World"), label: () => t("Take a photo"), run: (S) => S.journal?.photoMode() });
register("feature", {
  id: "journal", order: 40, // (order 40: the 📸 button between 📔 Notebook, 30, and 🧑 Character, 50)
  live: (S) => { import("../journal.js").then((m) => { if (!current(S)) return; S.journal = m.attach(S); const st = document.createElement("style"); st.textContent = m.CSS; S.el.appendChild(st); }).catch((err) => console.warn("game: journal.js", err)); },
  button: () => `<button type="button" class="gm-btn" data-act="photo" title="${esc(t("Take a photo ({k})", { k: keyName(keyOf("photo")) }))}" aria-label="${esc(t("Take a photo"))}">📸</button>`,
  act: (S, a) => { if (a === "photo") { S.journal?.photoMode(); return true; } },
  back: (S) => { if (S.journal?.photoOn) { S.journal.photoMode(false); return true; } },
  met: (S, p) => S.journal?.met(p),
  npcAction: (S, a) => { if (a?.type === "journal") S.journal?.add(a.entry); }, // A dialogue follow-up: note it in the travel journal (G5e).
});
