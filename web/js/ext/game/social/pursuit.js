// The traffic police motorbike called by repeated breaches (reminders.js): a vehicle of the traffic itself (core/calls.js: it drives by the streets and the law, the others make way), and its officer on foot.
// "called" (it comes to where the player is) → "off" (it stands at the kerb, the officer walks to the player) → "back" (they walk to the motorbike again) → it drives on as anybody. Zero DOM / Three.js.
export const SIREN_RANGE_M = 85;
export const BEACON_HALF_PERIOD_MS = 220;
export const PURSUIT_SPECS = Object.freeze({
  police_moto: Object.freeze({ role: "police_moto", kind: "underbone", variant: "police_moto", paint: "#eef2f5" }),
  police_truck: Object.freeze({ role: "police_truck", kind: "suv", variant: "police", paint: "#eef2f5" }),
});

const MOVED_M = 16, ASK_MS = 1500, NEAR_M = 45, FLED_M = 60, WALK_MS = 45000; // m the player has gone since it was told where; how often it is told; it stands as near as that: the officer walks; farther than that from it: they ride on after them; the longest walk back
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Create mutable pursuit manager state. */
export function createPursuitState() {
  return {
    units: new Map(),
    nextSeq: 1,
    siren: {
      active: false,
      audible: false,
      closestDist: Infinity,
      closestUnitId: null,
      closestPos: null,
      gain: 0,
      emitters: [],
    },
    beacon: {
      active: false,
      phase: 0,
      redOn: false,
      blueOn: false,
      side: "off",
      value: 0,
    },
  };
}

/**
 * Compute alternating red/blue police lightbar/beacon phase state for shader uniform `uPoliceBeacon` & FX.
 */
export function computeBeaconState(nowMs = 0, active = true, unitOffset = 0) {
  if (!active) {
    return { active: false, phase: 0, redOn: false, blueOn: false, side: "off", value: 0 };
  }
  const t = Math.max(0, Number.isFinite(nowMs) ? nowMs : 0) + unitOffset * 70;
  const full = BEACON_HALF_PERIOD_MS * 2;
  const phase = (t % full) / full;
  const slot = Math.floor(t / BEACON_HALF_PERIOD_MS) % 2;
  const redOn = slot === 0;
  const blueOn = slot === 1;
  return {
    active: true,
    phase,
    redOn,
    blueOn,
    side: redOn ? "red" : "blue",
    value: redOn ? 1 : -1,
  };
}

/**
 * Compute spatial siren state for audio system (`audible` when `active && closestDist < 85`).
 */
export function computeSirenState(units, playerPos = { x: 0, y: 0 }) {
  const px = playerPos?.x || 0;
  const py = playerPos?.y || 0;
  const list = units instanceof Map ? [...units.values()] : Array.isArray(units) ? units : [];
  const active = list.length > 0;
  if (!active) {
    return {
      active: false,
      audible: false,
      closestDist: Infinity,
      closestUnitId: null,
      closestPos: null,
      gain: 0,
      emitters: [],
    };
  }

  let closestDist = Infinity;
  let closestUnitId = null;
  let closestPos = null;
  const emitters = [];

  for (const u of list) {
    if (!u) continue;
    const dx = (u.x || 0) - px;
    const dy = (u.y || 0) - py;
    const dist = Math.hypot(dx, dy);
    if (dist < closestDist) {
      closestDist = dist;
      closestUnitId = u.id;
      closestPos = { x: u.x, y: u.y };
    }
    if (dist < SIREN_RANGE_M) {
      emitters.push({
        id: u.id,
        role: u.role,
        kind: u.kind,
        dx,
        dz: -dy,
        dist,
        speed: Math.abs(u.v || 0),
        siren: true,
      });
    }
  }

  emitters.sort((a, b) => a.dist - b.dist);
  if (emitters.length > 6) emitters.length = 6;

  const audible = active && closestDist < SIREN_RANGE_M;
  const gain = audible ? clamp((1 - closestDist / SIREN_RANGE_M) ** 2, 0, 1) : 0;

  return {
    active,
    audible,
    closestDist,
    closestUnitId,
    closestPos,
    gain,
    emitters,
  };
}

/**
 * Project (x, y) onto the nearest DRIVEN edge of `graph` within `maxD` metres.
 * Uses `graph.near()` when available, with segment-scan fallback for minimal graphs.
 */
export function nearestRoadPoint(graph, x, y, maxD = 80) {
  if (!graph?.edges?.length) return null;
  if (typeof graph.near === "function") {
    const hit = graph.near(x, y, maxD);
    if (hit) {
      return {
        ...hit,
        nodeA: hit.e.a,
        nodeB: hit.e.b,
      };
    }
  }
  let best = null;
  let bd = maxD;
  for (const e of graph.edges) {
    const p = e.pts;
    if (!p || p.length < 4) continue;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay;
      const lenSq = dx * dx + dy * dy || 1;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / lenSq, 0, 1);
      const px = ax + dx * t, py = ay + dy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < bd) {
        bd = d;
        best = {
          e,
          s: (e.cum ? e.cum[i >> 1] : 0) + t * Math.sqrt(lenSq),
          d,
          side: dx * (y - ay) - dy * (x - ax) < 0 ? 1 : -1,
          x: px,
          y: py,
          nodeA: e.a,
          nodeB: e.b,
        };
      }
    }
  }
  return best;
}

/** Where crewCount people get off a standing vehicle {role, x, y, h}: at its kerb side, else at the other, else behind. */
export function buildDismountPositions(unit, crewCount, hit) {
  const out = [];
  const sideSign = 1; // right/kerb side of vehicle
  const latBase = unit.role === "police_moto" ? 1.05 : 1.55;
  const fwdOffsets = crewCount === 1 ? [0] : [0.45, -0.65];
  for (let i = 0; i < crewCount; i++) {
    const fwd = fwdOffsets[i] || 0;
    const candidates = [
      [fwd, sideSign * latBase],
      [fwd, -sideSign * latBase],
      [fwd - 1.2, sideSign * (latBase + 0.5)],
      [0, 0],
    ];
    let sx = unit.x + Math.cos(unit.h) * fwd + Math.sin(unit.h) * latBase;
    let sy = unit.y + Math.sin(unit.h) * fwd - Math.cos(unit.h) * latBase;
    for (const [fx, ry] of candidates) {
      const cx = unit.x + Math.cos(unit.h) * fx + Math.sin(unit.h) * ry;
      const cy = unit.y + Math.sin(unit.h) * fx - Math.cos(unit.h) * ry;
      if (!hit || !hit(cx, cy, 0.4)) {
        sx = cx;
        sy = cy;
        break;
      }
    }
    out.push({ x: sx, y: sy, yaw: unit.h + Math.PI / 2 });
  }
  return out;
}

/** One step of the call. service: the traffic's {call, calls, home} (core/simclient.js) or null; npcs: everybody near (the officer: n.pursuitUnitId).
 *  → events: pursuit_spawn; pursuit_dismount {unitId, x, y, h}: its officer gets off (bubble.js); pursuit_aboard {npcId}; pursuit_despawn. */
export function stepPursuit(ps, { service = null, calling = false, playerPos = { x: 0, y: 0 }, npcs = [], now = 0 } = {}) {
  const ev = [], calls = service?.calls() || [], off = (u) => npcs.find((n) => n.pursuitUnitId === u.id && n.vitals?.state !== "ko");
  const end = (u) => { service?.home(u.id); ps.units.delete(u.id); ev.push({ type: "pursuit_despawn", unitId: u.id, role: u.role }); };
  const ask = (u) => { u.aim = { x: playerPos.x, y: playerPos.y }; u.asked = now; service.call({ id: u.id, svc: u.role, ...u.aim }); };
  if (calling && service && !ps.units.size) {
    const u = { ...PURSUIT_SPECS.police_moto, unitIndex: ps.nextSeq, id: `pveh_police_moto_${ps.nextSeq++}`, x: Infinity, y: Infinity, h: 0, v: 0, phase: "called", dismounted: false, since: now, met: now };
    ps.units.set(u.id, u); ask(u); ev.push({ type: "pursuit_spawn", unitId: u.id, role: u.role });
  }
  for (const u of [...ps.units.values()]) {
    const k = calls.find((c) => c.id === u.id); if (k) { u.met = now; if (k.a != null) Object.assign(u, { agent: k.a, x: k.x, y: k.y, h: k.h, v: k.v }); }
    if (k ? k.at === "lost" : now - u.met > 10000) { for (const n of npcs) if (n.pursuitUnitId === u.id) n.crewOf = n.crewTo = null; end(u); continue; } // (taken by the player, or the traffic started anew)
    const d = Math.hypot(u.x - playerPos.x, u.y - playerPos.y), o = off(u);
    if (u.phase === "called") {
      if (!calling) end(u);
      else if (k?.at === "there" && d < NEAR_M) { u.phase = "off"; u.dismounted = true; ev.push({ type: "pursuit_dismount", unitId: u.id, role: u.role, x: u.x, y: u.y, h: u.h }); }
      else if (k?.at === "there" && now - u.asked > ASK_MS && Math.hypot(u.aim.x - playerPos.x, u.aim.y - playerPos.y) <= MOVED_M) end(u); // (the player is where this one cannot come to: another one, from there)
      else if (now - u.asked > ASK_MS && Math.hypot(u.aim.x - playerPos.x, u.aim.y - playerPos.y) > MOVED_M) ask(u);
    } else if (u.phase === "off") {
      if (!calling || d > FLED_M || !o) { u.phase = "back"; u.since = now; if (o) { o.dispatchedOfficer = false; o.crewOf = u.id; } }
    } else {
      if (o?.door) { o.crewTo = o.door; if (Math.hypot(o.x - o.door.x, o.y - o.door.y) < 0.6) ev.push({ type: "pursuit_aboard", npcId: o.id }); }
      if (!o || now - u.since > WALK_MS) { if (o) { o.crewOf = o.crewTo = null; o.profile.isOfficer = false; } end(u); }
    }
  }
  const out = [...ps.units.values()].filter((u) => u.phase === "called" && u.agent != null);
  ps.siren = computeSirenState(out, playerPos);
  ps.beacon = computeBeaconState(now, ps.units.size > 0);
  return ev;
}
