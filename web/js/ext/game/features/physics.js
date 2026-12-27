// Things that answer a push (physics/street.js), in every place, for everybody. ?phys=0 in the address leaves the engine out,
// ?phys=light takes fewer bodies (a laptop with shared graphics). It is fetched once the scene stands.
import { register } from "../registry.js";
import { netPush } from "../net.js";
import { t } from "../../../i18n.js";

const LATE = 20000; // ms: longer than this and the player is told (the street is open all the while: nothing waits for the engine)

const want = () => { const v = new URLSearchParams(location.search).get("phys"); return v === "0" ? null : v === "light" ? "light" : "full"; };
const stop = (S) => { S.phys?.dispose?.(); S.phys = null; };
/** The engine for this street. The street stands without it; if it fails or is late, one line says so and offers another try (it may still come in late). */
function fetchEngine(S, level, world) {
  let told = null; const here = () => S.world === world && !S.phys;
  const tell = () => { if (here() && !told) told = S.toast(t("Things in the street cannot be moved: that part did not load."), { label: t("Try again"), run: () => here() && fetchEngine(S, level, world) }); };
  const late = setTimeout(tell, LATE);
  return import("../physics/street.js").then((m) => (here() ? m.createStreetPhysics(S, level) : null)).then((p) => {
    clearTimeout(late); if (!here()) return p?.dispose(); told?.remove(); S.phys = p;
    // whoever pushes decides: only what this player's hands, body or vehicle set moving is told, what falls against the next one follows by itself on every screen
    p?.heard.add((e) => { if (e.by !== "contact") S.room?.send(netPush(e, ...(S.cellOff || [0, 0]))); });
  }).catch((e) => { clearTimeout(late); console.warn("physics:", e); tell(); });
}
register("feature", {
  id: "physics", order: 45,
  entered(S) {
    const level = want(), world = S.world; stop(S); if (!level || !world) return;
    fetchEngine(S, level, world);
  },
  drive(S, ev, dt) { if (S.phys?.ready) S.phys.drive(ev, dt); }, // (before living, which acts on it)
  frame(S, dt) { S.phys?.step?.(dt); },
  push(S, m) { const [ox, oy] = S.cellOff || [0, 0]; S.phys?.struck?.({ kind: m.kind, id: m.thing, p: [m.p[0] - ox, m.p[1] - oy, m.p[2]], j: m.j, far: true }); },
  exit: stop,
});
