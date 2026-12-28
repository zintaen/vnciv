// Things that answer a push (physics/street.js), in every place, for everybody. ?phys=0 in the address leaves the engine out,
// ?phys=light takes fewer bodies (a laptop with shared graphics). It is fetched once the scene stands.
import { register } from "../registry.js";
import { netPush } from "../net.js";
import { t } from "../../../i18n.js";

const LATE = 20000; // ms: longer than this and the player is told (the street is open all the while: nothing waits for the engine)

const want = () => { const v = new URLSearchParams(location.search).get("phys"); return v === "0" ? null : v === "light" ? "light" : "full"; };
/** What the game asks of it from outside: one place where a fault of the engine is caught. */
const ASKED = ["step", "drive", "people", "waits", "give", "meetPost", "struck", "blow"];
const stop = (S) => { const p = S.phys; S.phys = null; try { p?.dispose?.(); } catch (e) { console.warn("physics: not let go", e); p.E?.kill?.(); } }; // (never in the way of leaving or of the next scene)
/** It broke while the street is open (out of memory, a trap in the engine): uncaught, the picture stood still and nobody could leave. The street goes on
 *  without it, everything lent to it stands in its place again, and it is started anew once; after that the player is asked. */
function broke(S, p, level, world, e) {
  console.error("physics: stopped", e); if (S.phys !== p) return; p.E.kill(); stop(S); const again = !world.physBroke; world.physBroke = true; fetchEngine(S, level, world, again);
}
/** The engine for this street. The street stands without it; if it fails or is late, one line says so and offers another try (it may still come in late). */
function fetchEngine(S, level, world, now = true) {
  let told = null; const here = () => S.world === world && !S.phys;
  const tell = () => { if (here() && !told) told = S.toast(t("Things in the street cannot be moved: that part did not load."), { label: t("Try again"), run: () => here() && fetchEngine(S, level, world) }); };
  if (!now) return tell(); const late = setTimeout(tell, LATE);
  return import("../physics/street.js").then((m) => (here() ? m.createStreetPhysics(S, level) : null)).then((p) => {
    clearTimeout(late); if (!here()) return p?.dispose(); told?.remove(); if (p) for (const k of ASKED) { const f = p[k]; p[k] = (...a) => { try { return f(...a); } catch (e) { broke(S, p, level, world, e); } }; } S.phys = p;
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
  lost: stop, exit: stop, // (lost: the graphics context; the scene goes, and it must not outlive it)
});
