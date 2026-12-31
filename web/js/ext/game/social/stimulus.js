// Social stimulus event bus: propagates world actions (punches, car crashes, horns, fire, explosions,
// sirens, street greetings) cleanly to nearby NPCs without tight coupling. Pure JS.

export const STIMULI = Object.freeze({
  PUNCH: "PUNCH",
  VEHICLE_IMPACT: "VEHICLE_IMPACT",
  HORN: "HORN",
  FIRE_WARNING: "FIRE_WARNING",
  EXPLOSION: "EXPLOSION",
  SIREN: "SIREN",
  GREET: "GREET",
  FOOD_INVITE: "FOOD_INVITE",
  TRAFFIC_JAM: "TRAFFIC_JAM",
});

export const DEFAULT_RADIUS = Object.freeze({
  PUNCH: 18,
  VEHICLE_IMPACT: 28,
  HORN: 16,
  FIRE_WARNING: 22, // (who may notice the smoke; the other two distances, on purpose their own: social/bubble.js RIDER_FEAR_M)
  EXPLOSION: 55,
  SIREN: 40,
  GREET: 7,
  FOOD_INVITE: 9,
  TRAFFIC_JAM: 18,
});

export const DEFAULT_TTL_MS = Object.freeze({
  PUNCH: 4500,
  VEHICLE_IMPACT: 6500,
  HORN: 2200,
  FIRE_WARNING: 4200,
  EXPLOSION: 9000,
  SIREN: 3000,
  GREET: 2500,
  FOOD_INVITE: 3500,
  TRAFFIC_JAM: 5000,
});

/** Create an isolated StimulusBus instance. */
export function createStimulusBus(maxEvents = 96) {
  let seq = 0;
  const events = [];

  function prune(now = Date.now()) {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if (now - e.createdAt > e.ttlMs) events.splice(i, 1);
    }
  }

  function emit(ev, now = Date.now()) {
    prune(now);
    const type = ev?.type;
    if (!STIMULI[type]) throw new Error(`unknown stimulus ${type}`);
    const item = {
      id: ++seq,
      type,
      x: ev.x ?? 0,
      y: ev.y ?? 0,
      radius: ev.radius ?? DEFAULT_RADIUS[type] ?? 18,
      actorId: ev.actorId ?? null,
      targetId: ev.targetId ?? null,
      severity: Math.max(0, Math.min(1, ev.severity ?? 0.7)),
      createdAt: now,
      ttlMs: ev.ttlMs ?? DEFAULT_TTL_MS[type] ?? 4000,
      meta: ev.meta || null,
    };
    events.push(item);
    if (events.length > maxEvents) events.shift();
    return item;
  }

  function queryNear(x, y, maxR = 60, now = Date.now()) {
    prune(now);
    const hits = [];
    for (const e of events) {
      const dist = Math.hypot(e.x - x, e.y - y);
      if (dist <= Math.min(maxR, e.radius)) {
        hits.push({ ...e, dist, strength: e.severity * Math.max(0.05, 1 - dist / Math.max(1, e.radius)) });
      }
    }
    hits.sort((a, b) => b.strength - a.strength);
    return hits;
  }

  function all(now = Date.now()) {
    prune(now);
    return [...events];
  }

  return { emit, queryNear, prune, all };
}
