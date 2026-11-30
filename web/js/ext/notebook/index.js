// "📔 Sổ tay của tôi / My notebook": the one personal entry (docs/ARCHITECTURE.md "UI budget"). This file is all the
// atlas loads at start: the ⋯ menu item (its one opener in the atlas; the role-play's 📔 opens the same feature inside
// the game, mode.js notebook()), app.notebook.open() and the postcard link key pc=. The panel (./panel.js) loads on
// first open, on a postcard link, or at idle when the reader left "Show my places on the map" ticked.
import { t } from "../../i18n.js";
const KEY = "vnciv-notebook"; // (store.js KEY; not imported here: it pulls the game journal in)

export function install(app) {
  let P = null;
  const panel = () => (P ||= import("./panel.js").catch((e) => { P = null; throw e; }));
  const open = (o = {}) => panel().then((m) => m.open(app, o)).catch((e) => console.error("notebook: the panel did not load", e));
  const b = app.ui?.addTopButton?.({ id: "btn-notebook", icon: "📔", label: t("My notebook"), section: "app", opens: "notebook",
    title: t("My notebook: places you lived, your trips, postcards, your photos, plans and dishes; kept on this device only"), onClick: () => open() });
  if (b) { b.setAttribute("aria-haspopup", "dialog"); const help = document.getElementById("btn-help"); if (help?.parentNode === b.parentNode) b.parentNode.insertBefore(b, help); }
  app.notebook = { open, pc: null };
  // a postcard link (#pc=…): the read-only card at that spot; nothing of the reader's own changes
  app.hash.register("pc", { get: () => app.notebook.pc, set: (v) => { if (v && v !== app.notebook.pc) panel().then((m) => m.postcardLink(app, v)); else if (!v && app.notebook.pc && app.mode === "notebook") app.setMode(null); } });
  let show = false;
  try { show = JSON.parse(localStorage.getItem(KEY) || "null")?.show === true; } catch { /* storage blocked */ }
  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 1500));
  if (show) idle(() => panel().then((m) => m.pinsOnly(app)).catch(() => {}));
}
