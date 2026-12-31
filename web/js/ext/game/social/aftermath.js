// What two drivers of the traffic do once they are up after they ran into each other: say sorry, argue for a while, or simply go on. Pure JS; features/living.js keeps them at it.
// - By chance alone (a hash of who they are and when), never by job, age, looks or region. Words only: nobody strikes anybody over it, and children are in no such crash (core/traffic.js mayHit).
// - At most SCENES of these at a time; the others get on and go.
// The shares are the owner's plan of 28 Dec 2026 (data for Việt Nam: none found): about one in four argues.
import { rngStr } from "../../../core/util.js";
import { pickChatter } from "./chatter.js";

export const AFTER = { argue: 0.25, sorry: 0.6, scenes: 2, near: 1.5, words: 3500, argueMs: [12000, 35000], sorryMs: [3000, 6000], giveUp: 25000 };
/** The one at fault and the other: "argue" (either of them), "sorry" (the one at fault), null: they go on. */
export function outcome(fault, other, t) { const u = rngStr(`after:${fault}:${other}:${Math.round(t)}`)(); return u < AFTER.argue ? "argue" : u < AFTER.argue + (1 - AFTER.argue) * AFTER.sorry ? "sorry" : null; }

/** a (whose fault it was) and b, of the street now (world.npcs), have something to say to each other. */
export function meet(world, a, b, now) {
  if (!a || !b || [...world.npcs.values()].filter((n) => n.met?.lead).length >= AFTER.scenes) return null;
  const what = outcome(a.id, b.id, now / 1000); if (!what) return null;
  const [lo, hi] = AFTER[`${what}Ms`], ms = lo + (hi - lo) * rngStr(`${a.id}${b.id}`)();
  a.met = { what, with: b.id, lead: true, ms, giveUp: now + AFTER.giveUp }; b.met = { what, with: a.id, ms, giveUp: now + AFTER.giveUp }; return what;
}
/** Each frame, before they are sent back to their vehicles (features/living.js ridesOn, which waits for n.met): they walk up to each other, talk, and are done. */
export function talkItOver(world, now) {
  for (const n of world.npcs.values()) {
    const m = n.met; if (!m) continue; const o = world.npcs.get(m.with);
    if (!o?.met || (!m.till && now > m.giveUp) || now > m.till || [n, o].some((q) => q.vitals.state === "ko")) { n.met = null; n.npcAction = null; if (!n.rides) n.homing = null; continue; }
    if (n.vitals.state !== "ok" || n.vitals.dustMs > 0) continue;
    if (!m.till && (n.rights || o.rights)) { m.giveUp = Math.max(m.giveUp, now + 10000); if (!n.rights) n.homing = { x: n.x, y: n.y, wait: true }; continue; } // (first each sets their own motorbike up again: ridesOn)
    const d = Math.hypot(o.x - n.x, o.y - n.y) || 1, close = d < AFTER.near + 0.4, k = (d - AFTER.near) / d;
    n.homing = m.lead && !close ? { x: n.x + (o.x - n.x) * k, y: n.y + (o.y - n.y) * k, wait: true } : { x: n.x, y: n.y, wait: true }; // (the one at fault comes to the other)
    if (!close && !m.till) continue; m.till ??= now + m.ms; n.yaw = Math.atan2(o.y - n.y, o.x - n.x) + Math.PI / 2;
    const turn = Math.floor((now - (m.till - m.ms)) / AFTER.words) % 2 === (m.lead ? 0 : 1); n.npcAction = m.what === "argue" || turn ? "npc_chat" : null; // (by turns; who argues has no patience for that)
    if (turn && now > (m.next || 0)) { m.next = now + AFTER.words * 2; n.pendingChatter = pickChatter(m.what === "argue" ? "argue_crash" : m.lead ? "sorry_crash" : "never_mind", n.profile, Math.floor(now / 100) + (n.seed || 0)); }
  }
}
