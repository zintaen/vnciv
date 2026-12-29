// The 115 ambulance for people knocked out: a vehicle of the traffic itself (core/calls.js: it drives by the streets and the law, the others make way), and its crew of two on foot.
// "called" (it is on its way) → "out" (they walk to the patient) → "treating" (4.5 s) → "back" (they walk to its door) → it drives on, without siren, to its hospital. Pure: no DOM, no three.js.
export const EMS_SPEC = Object.freeze({ role: "ambulance", kind: "ambulance", variant: "ambulance", paint: "#f7f8fa", treatMs: 4500, sirenRange: 85 });
const WALK_MS = 45000, ALONE_MS = 20000, LATE_MS = 180000; // the longest they walk one way; the longest one waits for it (a jam); where no ambulance can come the patient comes round by themselves after so long
const silent = () => ({ active: false, audible: false, closestDist: Infinity, closestUnitId: null, closestPos: null, gain: 0, emitters: [] });

/** One call at a time. */
export const createEmsState = () => ({ unit: null, nextSeq: 1, cooldownUntil: 0, siren: silent() });

function wake(v, now) {
  v.hp = Math.max(v.hp, 60, /* (nobody is worse for being treated) */ Math.round((v.maxHp || 100) * 0.65));
  v.state = "ok"; v.stateMs = 0; v.dizzyMs = 0; v.safeUntil = now + 4000;
}

/** One step. service: the traffic's {call(c), calls() → [{id, at, a, x, y, h, v}], home(id, to)} (core/simclient.js), or null where there is none; npcs: everybody near, the crew too (n.crewOf: the unit's id, n.crewTo: where
 *  each walks). → events: ems_dispatched; ems_arrived {id, x, y, h}: its crew gets off (bubble.js); ems_treating, ems_revived, ems_aboard {npcId}, ems_departed. */
export function stepEms(state, { service = null, hospitalPos = null, npcs = [], playerPos = null, dt = 0.016, now = 0 } = {}) {
  const ev = []; let u = state.unit;
  if (!u) {
    const n = now < state.cooldownUntil ? null : npcs.find((q) => q.vitals?.state === "ko" && !q.profile?.isOfficer);
    if (!n) { state.siren = silent(); return ev; }
    u = state.unit = { id: `ems_${state.nextSeq++}`, targetId: n.id, x: n.x, y: n.y, phase: "called", since: now, met: now, treatMsLeft: EMS_SPEC.treatMs };
    if (service) { service.call({ id: u.id, svc: EMS_SPEC.role, x: n.x, y: n.y, from: hospitalPos && { x: hospitalPos.x, y: hospitalPos.y } }); ev.push({ type: "ems_dispatched", id: u.id, targetId: n.id }); } else u.phase = "alone";
  }
  const k = service?.calls().find((c) => c.id === u.id), n = npcs.find((q) => q.id === u.targetId), crew = npcs.filter((q) => q.crewOf === u.id), go = (phase) => { u.phase = phase; u.since = now; };
  if (k) { u.met = now; u.agent = k.a; if (k.a != null) Object.assign(u, { x: k.x, y: k.y, h: k.h, v: k.v }); }
  const gone = k ? k.at === "lost" : now - u.met > 10000; // (taken by the player, knocked off the road; or the traffic started anew)
  const end = () => { for (const c of crew) c.crewOf = c.crewTo = null; service?.home(u.id, hospitalPos && { x: hospitalPos.x, y: hospitalPos.y }); state.unit = null; state.cooldownUntil = now + 4000; state.siren = silent(); ev.push({ type: "ems_departed", id: u.id, targetId: u.targetId }); return ev; };
  const revive = () => { if (n?.vitals) wake(n.vitals, now); ev.push({ type: "ems_revived", id: u.id, targetId: u.targetId, x: n?.x ?? u.x, y: n?.y ?? u.y }); };
  if (u.phase === "called") {
    if (!n || n.vitals.state !== "ko" || gone) return end();
    if (k?.at === "none" || (now - u.since > LATE_MS && k?.at !== "there")) go("alone");
    else if (k?.at === "there") { go("out"); ev.push({ type: "ems_arrived", id: u.id, x: k.x, y: k.y, h: k.h }); }
  } else if (u.phase === "alone") {
    if (!n || n.vitals.state !== "ko") return end();
    if (k?.at === "there") { go("out"); ev.push({ type: "ems_arrived", id: u.id, x: k.x, y: k.y, h: k.h }); } // (late, but there)
    else if (now - u.since > ALONE_MS) { revive(); return end(); }
  } else if (u.phase === "out") {
    if (!n || n.vitals.state !== "ko") go("back");
    else {
      crew.forEach((c, i) => { const h = (n.yaw || 0) + (i ? Math.PI : 0); c.crewTo = { x: n.x + Math.cos(h) * 0.95, y: n.y + Math.sin(h) * 0.95, at: n }; }); // (one on each side)
      if (crew.some((c) => Math.hypot(c.x - n.x, c.y - n.y) < 1.5) || now - u.since > WALK_MS) { go("treating"); ev.push({ type: "ems_treating", id: u.id, targetId: u.targetId, x: u.x, y: u.y }); }
    }
  } else if (u.phase === "treating") {
    u.treatMsLeft -= dt * 1000;
    if (u.treatMsLeft <= 0) { if (n?.vitals.state === "ko") revive(); go("back"); }
  } else {
    if (gone) return end(); // (they stay as anybody)
    for (const c of crew) { c.crewTo = { x: c.door.x, y: c.door.y }; if (Math.hypot(c.x - c.door.x, c.y - c.door.y) < 0.6) ev.push({ type: "ems_aboard", npcId: c.id }); }
    if (!crew.length || now - u.since > WALK_MS) return end();
  }
  const on = u.phase === "called" && u.agent != null, d = playerPos && on ? Math.hypot(u.x - playerPos.x, u.y - playerPos.y) : Infinity, gain = d < EMS_SPEC.sirenRange ? (1 - d / EMS_SPEC.sirenRange) ** 1.5 : 0;
  state.siren = { ...silent(), active: on, audible: gain > 0.02, closestDist: d, closestUnitId: u.id, closestPos: { x: u.x, y: u.y }, gain, emitters: on ? [{ id: u.id, x: u.x, y: u.y, v: u.v, h: u.h, gain }] : [] };
  return ev;
}

/** The siren now, for the sound. */
export const getEmsSirenState = (world) => world?.ems?.siren || silent();
