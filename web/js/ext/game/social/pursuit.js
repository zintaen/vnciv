// 3-4 Star Vietnamese Police Vehicle Pursuit: pure road-graph routing & unit lifecycle over core/roads + core/graph.
// Zero DOM / Three.js dependencies; consumed by social/bubble.js and rendered by live.js / chars.js.
import { pointAt, laneOff, lanesOf, canGo, forbidden, limitOf, outHeading } from "../../../core/graph.js";
import { desiredResponderPlan, pursuitVehicleCounts, VEHICLE_PURSUIT_MIN_STARS } from "./wanted.js";

export const INTERCEPT_MIN_M = 8;
export const INTERCEPT_MAX_M = 12;
export const SIREN_RANGE_M = 85;
export const BEACON_HALF_PERIOD_MS = 220;

export const PURSUIT_SPECS = Object.freeze({
  police_moto: Object.freeze({
    role: "police_moto",
    kind: "underbone",
    variant: "police_moto",
    group: "bike",
    paint: "#eef2f5",
    maxSpeed: 19.0,
    accel: 6.8,
    brake: 9.5,
    r: 0.9,
    interceptRadius: 9.0,
    stopRadius: 3.0,
    crewCount: 1,
    kerbOffset: 0.55,
  }),
  police_truck: Object.freeze({
    role: "police_truck",
    kind: "suv",
    variant: "police",
    group: "car",
    paint: "#eef2f5",
    maxSpeed: 17.0,
    accel: 5.2,
    brake: 8.5,
    r: 2.3,
    interceptRadius: 11.0,
    stopRadius: 4.0,
    crewCount: 2,
    kerbOffset: 0.65,
  }),
});

const MAX_GRAPH_SPEED = 34; // m/s upper bound for admissible A* heuristic
const RECYCLE_DIST_M = 115;
const REENGAGE_DIST_M = 30;
const tmpPt = [0, 0, 0];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const endNode = (e, dir) => (dir > 0 ? e.b : e.a);
const startNode = (e, dir) => (dir > 0 ? e.a : e.b);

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
export function computeSirenState(units, playerPos = { x: 0, y: 0 }, stars = 0) {
  const px = playerPos?.x || 0;
  const py = playerPos?.y || 0;
  const list = units instanceof Map ? [...units.values()] : Array.isArray(units) ? units : [];
  const active = (stars | 0) >= VEHICLE_PURSUIT_MIN_STARS && list.length > 0;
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

/**
 * Shortest road-graph route by travel time from `fromNode` to `toNode`.
 * Respects `oneway` (`canGo`) and OSM turn restrictions (`forbidden`), with an emergency
 * lights-and-siren fallback ignoring one-way restrictions only when strictly disconnected otherwise.
 */
export function findPursuitRoute(graph, fromNode, toNode, {
  group = "car",
  respectOneway = true,
  fromEdgeId = null,
} = {}) {
  if (!graph?.nodes?.length || !graph?.edges?.length) return null;
  if (fromNode < 0 || fromNode >= graph.nodes.length || toNode < 0 || toNode >= graph.nodes.length) return null;
  if (fromNode === toNode) return [];

  const runSearch = (strictLegal) => {
    const N = graph.nodes;
    const goal = N[toNode];
    const h = (idx) => Math.hypot(N[idx].x - goal.x, N[idx].y - goal.y) / MAX_GRAPH_SPEED;
    const best = new Float64Array(N.length).fill(Infinity);
    const prevNode = new Int32Array(N.length).fill(-1);
    const prevEdge = new Int32Array(N.length).fill(-1);
    const done = new Uint8Array(N.length);

    best[fromNode] = 0;
    const open = [[h(fromNode), fromNode]];

    while (open.length) {
      const [, i] = open.shift();
      if (done[i]) continue;
      done[i] = 1;
      if (i === toNode) break;

      const inEdgeId = i === fromNode ? fromEdgeId : prevEdge[i];
      for (const edgeId of N[i].e) {
        const e = graph.edges[edgeId];
        if (!e) continue;
        const dir = e.a === i ? 1 : e.b === i ? -1 : 0;
        if (!dir) continue;
        if (strictLegal) {
          if (!canGo(e, dir)) continue;
          if (inEdgeId != null && inEdgeId >= 0 && forbidden(graph.restr, inEdgeId, i, edgeId, group)) continue;
        }
        const j = dir > 0 ? e.b : e.a;
        const spd = Math.max(4, limitOf(e, group) * 1.2);
        const cost = best[i] + Math.max(0.5, e.len) / spd;
        if (cost < best[j]) {
          best[j] = cost;
          prevNode[j] = i;
          prevEdge[j] = edgeId;
          const f = cost + h(j);
          let lo = 0, hi = open.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (open[mid][0] < f) lo = mid + 1;
            else hi = mid;
          }
          open.splice(lo, 0, [f, j]);
        }
      }
    }

    if (prevEdge[toNode] < 0) return null;
    const out = [];
    for (let cur = toNode; cur !== fromNode;) {
      const edgeId = prevEdge[cur];
      const pNode = prevNode[cur];
      const e = graph.edges[edgeId];
      const dir = e.a === pNode && e.b === cur ? 1 : -1;
      out.push({ e, dir, fromNode: pNode, toNode: cur });
      cur = pNode;
    }
    return out.reverse();
  };

  const strict = runSearch(respectOneway);
  if (strict || !respectOneway) return strict;
  return runSearch(false);
}

function chooseBestEdgeTowardGoal(graph, nodeIdx, inEdgeId, group, goalPos) {
  const node = graph.nodes[nodeIdx];
  if (!node?.e?.length) return null;
  let best = null;
  let bestScore = Infinity;
  for (const edgeId of node.e) {
    const e = graph.edges[edgeId];
    if (!e) continue;
    const dir = e.a === nodeIdx ? 1 : -1;
    if (edgeId === inEdgeId && node.e.length > 1) continue;
    if (!canGo(e, dir)) continue;
    const nextNode = endNode(e, dir);
    const nPos = graph.nodes[nextNode];
    const d = Math.hypot(nPos.x - goalPos.x, nPos.y - goalPos.y);
    const pen = forbidden(graph.restr, inEdgeId, nodeIdx, edgeId, group) ? 200 : 0;
    if (d + pen < bestScore) {
      bestScore = d + pen;
      best = { e, dir, fromNode: nodeIdx, toNode: nextNode };
    }
  }
  if (!best && inEdgeId != null) {
    const e = graph.edges[inEdgeId];
    if (e) {
      const dir = e.a === nodeIdx ? 1 : -1;
      best = { e, dir, fromNode: nodeIdx, toNode: endNode(e, dir) };
    }
  }
  return best;
}

function pickSpawnOnGraph(graph, playerPos, existingUnits, spec, seedIdx) {
  if (!graph?.edges?.length) return null;
  const goalNear = nearestRoadPoint(graph, playerPos.x, playerPos.y, 180);
  const goalNode = goalNear
    ? (Math.hypot(graph.nodes[goalNear.nodeA].x - playerPos.x, graph.nodes[goalNear.nodeA].y - playerPos.y)
      <= Math.hypot(graph.nodes[goalNear.nodeB].x - playerPos.x, graph.nodes[goalNear.nodeB].y - playerPos.y)
      ? goalNear.nodeA : goalNear.nodeB)
    : null;

  const candidates = [];
  for (const e of graph.edges) {
    if (!e || e.len < 4) continue;
    const dirs = e.oneway ? [e.oneway] : [1, -1];
    const fracs = e.len >= 40 ? [0.5, 0.25, 0.75, 0.14, 0.86] : e.len >= 16 ? [0.5, 0.25, 0.75] : [0.5];
    for (const dir of dirs) {
      if (!canGo(e, dir)) continue;
      for (const frac of fracs) {
        const s = e.len * frac;
        const lane = lanesOf(e, dir) - 1;
        const off = laneOff(e, dir, lane);
        pointAt(e, s, dir, off, tmpPt);
        const x = tmpPt[0], y = tmpPt[1], h = tmpPt[2];
        const d = Math.hypot(x - playerPos.x, y - playerPos.y);
        if (d < 20 || d > 190) continue;

        let tooClose = false;
        for (const u of existingUnits) {
          if (Math.hypot((u.x || 0) - x, (u.y || 0) - y) < 7.0) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Prefer ring 45..105 m
        const ringScore = d >= 45 && d <= 105 ? Math.abs(d - 70) : Math.abs(d - 70) + 120;
        candidates.push({ e, dir, s, lane, off, x, y, h, d, ringScore });
      }
    }
  }

  candidates.sort((a, b) => a.ringScore - b.ringScore);
  if (!candidates.length) return null;

  const pickOffset = seedIdx % Math.min(4, candidates.length);
  for (let pass = 0; pass < candidates.length; pass++) {
    const c = candidates[(pass + pickOffset) % candidates.length];
    if (goalNode == null) return c;
    const route = findPursuitRoute(graph, endNode(c.e, c.dir), goalNode, { group: spec.group, fromEdgeId: c.e.id });
    if (route !== null) return { ...c, initialRoute: route };
  }
  return candidates[0];
}

function planUnitRoute(unit, graph, targetPos) {
  const goalNear = nearestRoadPoint(graph, targetPos.x, targetPos.y, 160);
  if (!goalNear) return null;

  if (goalNear.e.id === unit.e.id) {
    const targetS = unit.dir > 0 ? goalNear.s : unit.e.len - goalNear.s;
    if (targetS >= unit.s - 3.5) {
      unit.route = [];
      unit.routeGoalPos = { x: targetPos.x, y: targetPos.y };
      return goalNear;
    }
    // Player is behind us on a two-way street: flip cleanly if far enough to turn around
    if (unit.e.oneway === 0 && Math.hypot(targetPos.x - unit.x, targetPos.y - unit.y) > unit.interceptRadius + 4) {
      unit.dir = -unit.dir;
      unit.s = clamp(unit.e.len - unit.s, 0.5, unit.e.len - 0.5);
      unit.v = Math.min(unit.v, 2.5);
      unit.route = [];
      unit.routeGoalPos = { x: targetPos.x, y: targetPos.y };
      return goalNear;
    }
  }

  const fromNode = endNode(unit.e, unit.dir);
  const nA = graph.nodes[goalNear.nodeA];
  const nB = graph.nodes[goalNear.nodeB];
  const dA = Math.hypot(nA.x - unit.x, nA.y - unit.y);
  const dB = Math.hypot(nB.x - unit.x, nB.y - unit.y);
  const primaryGoal = dA <= dB ? goalNear.nodeA : goalNear.nodeB;
  const secondaryGoal = primaryGoal === goalNear.nodeA ? goalNear.nodeB : goalNear.nodeA;

  let route = findPursuitRoute(graph, fromNode, primaryGoal, { group: unit.group, fromEdgeId: unit.e.id });
  if (!route) {
    route = findPursuitRoute(graph, fromNode, secondaryGoal, { group: unit.group, fromEdgeId: unit.e.id });
  }
  if (route) {
    // Append final goal edge if we routed to its entry node
    const lastNode = route.length ? route[route.length - 1].toNode : fromNode;
    if ((lastNode === goalNear.e.a || lastNode === goalNear.e.b) && (!route.length || route[route.length - 1].e.id !== goalNear.e.id)) {
      const fDir = goalNear.e.a === lastNode ? 1 : -1;
      if (canGo(goalNear.e, fDir)) {
        route.push({ e: goalNear.e, dir: fDir, fromNode: lastNode, toNode: endNode(goalNear.e, fDir) });
      }
    }
    unit.route = route;
    unit.routeGoalPos = { x: targetPos.x, y: targetPos.y };
  }
  return goalNear;
}

function buildDismountPositions(unit, crewCount, hit) {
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

function createUnit(id, role, spawn, now, unitIndex) {
  const spec = PURSUIT_SPECS[role];
  return {
    id,
    unitIndex,
    role,
    kind: spec.kind,
    variant: spec.variant,
    group: spec.group,
    paint: spec.paint,
    maxSpeed: spec.maxSpeed,
    accel: spec.accel,
    brake: spec.brake,
    r: spec.r,
    interceptRadius: spec.interceptRadius,
    stopRadius: spec.stopRadius,
    crewCount: spec.crewCount,
    kerbOffset: spec.kerbOffset,
    e: spawn.e,
    dir: spawn.dir,
    s: spawn.s,
    lane: spawn.lane,
    off: spawn.off,
    x: spawn.x,
    y: spawn.y,
    h: spawn.h,
    v: 5.5,
    steer: 0,
    lean: 0,
    state: "pursuing",
    dismounted: false,
    officersDismounted: [],
    route: spawn.initialRoute || [],
    routeGoalPos: null,
    lastPlanAt: now,
    spawnedAt: now,
  };
}

/**
 * Step 3-4 star police vehicle pursuit along the real DRIVEN road graph.
 * Consumes `wanted.js` `desiredResponderPlan(stars)` via `pursuitVehicleCounts(stars)`.
 */
export function stepPursuit(pursuitState, {
  graph = null,
  stars = 0,
  playerPos = { x: 0, y: 0 },
  lastSeenPos = null,
  vehicles = [],
  obstacles = [],
  hit = null,
  dt = 0.016,
  now = 0,
} = {}) {
  const ps = pursuitState;
  const events = [];
  const starLevel = Math.min(4, Math.max(0, stars | 0));
  const counts = pursuitVehicleCounts(starLevel);
  const targetPos = lastSeenPos || playerPos;
  const safeDt = clamp(dt || 0.016, 0.001, 0.1);

  // Clear all pursuit vehicles when stars < 3
  if (counts.total === 0 || !graph?.edges?.length) {
    if (ps.units.size > 0) {
      for (const u of ps.units.values()) {
        events.push({ type: "pursuit_despawn", unitId: u.id, role: u.role });
      }
      ps.units.clear();
    }
    ps.siren = computeSirenState(ps.units, playerPos, starLevel);
    ps.beacon = computeBeaconState(now, false);
    return events;
  }

  // Reconcile desired unit counts per role (`police_moto`, `police_truck`) using desiredResponderPlan(stars)
  const plan = desiredResponderPlan(starLevel);
  const wantByRole = { police_moto: plan.moto, police_truck: plan.patrol_car };

  for (const role of ["police_moto", "police_truck"]) {
    const activeRoleUnits = [...ps.units.values()].filter((u) => u.role === role);
    const need = wantByRole[role] || 0;

    // Remove excess if wanted level fell from 4 -> 3
    while (activeRoleUnits.length > need) {
      const drop = activeRoleUnits.pop();
      ps.units.delete(drop.id);
      events.push({ type: "pursuit_despawn", unitId: drop.id, role: drop.role });
    }

    // Spawn missing units on reachable DRIVEN road edges
    for (let k = activeRoleUnits.length; k < need; k++) {
      const spec = PURSUIT_SPECS[role];
      const sp = pickSpawnOnGraph(graph, playerPos, [...ps.units.values()], spec, ps.nextSeq);
      if (!sp) break;
      const unitIndex = ps.nextSeq++;
      const id = `pveh_${role}_${unitIndex}`;
      const unit = createUnit(id, role, sp, now, unitIndex);
      ps.units.set(id, unit);
      events.push({
        type: "pursuit_spawn",
        unitId: id,
        role,
        kind: spec.kind,
        variant: spec.variant,
        x: unit.x,
        y: unit.y,
        h: unit.h,
      });
    }
  }

  // Advance every active pursuit unit along the road graph
  for (const unit of ps.units.values()) {
    const distToPlayer = Math.hypot((playerPos.x || 0) - unit.x, (playerPos.y || 0) - unit.y);

    // Recycle units left > 115m behind an escaping player onto a fresh road ahead
    if (distToPlayer > RECYCLE_DIST_M) {
      const sp = pickSpawnOnGraph(graph, playerPos, [...ps.units.values()].filter((o) => o.id !== unit.id), PURSUIT_SPECS[unit.role], unit.unitIndex);
      if (sp) {
        unit.e = sp.e;
        unit.dir = sp.dir;
        unit.s = sp.s;
        unit.lane = sp.lane;
        unit.off = sp.off;
        unit.x = sp.x;
        unit.y = sp.y;
        unit.h = sp.h;
        unit.v = 6.5;
        unit.state = "pursuing";
        unit.dismounted = false;
        unit.route = sp.initialRoute || [];
        unit.lastPlanAt = now;
      }
    }

    // Re-engage if player fled far from an already-intercepted vehicle
    if (unit.state === "intercepted") {
      if (distToPlayer > REENGAGE_DIST_M) {
        unit.state = "pursuing";
        unit.lastPlanAt = -Infinity;
      } else {
        unit.v = 0;
        unit.steer *= Math.max(0, 1 - safeDt * 6);
        unit.lean *= Math.max(0, 1 - safeDt * 6);
        continue;
      }
    }

    // Refresh road-graph A* route periodically or if target shifted > 16m
    const goalMoved = !unit.routeGoalPos
      || Math.hypot(targetPos.x - unit.routeGoalPos.x, targetPos.y - unit.routeGoalPos.y) > 16;
    if (now - unit.lastPlanAt >= 1800 || goalMoved || !unit.route.length) {
      unit.lastPlanAt = now;
      planUnitRoute(unit, graph, targetPos);
    }

    // Check intercept / obstacle stop distances
    const inInterceptZone = distToPlayer <= unit.interceptRadius;
    const tooCloseToPlayer = distToPlayer <= unit.stopRadius;
    let blockedAhead = false;

    const fx = Math.cos(unit.h);
    const fy = Math.sin(unit.h);
    const checkObstacleList = (list) => {
      for (const ob of list) {
        if (!ob || ob.id === unit.id) continue;
        const dx = (ob.x || 0) - unit.x;
        const dy = (ob.y || 0) - unit.y;
        const d = Math.hypot(dx, dy);
        const minGap = unit.r + (ob.r || 1.2) + 2.2;
        if (d > 0.05 && d < minGap + 3.5) {
          const forwardDot = (dx / d) * fx + (dy / d) * fy;
          if (forwardDot > 0.65 && d < minGap) {
            blockedAhead = true;
            return;
          }
        }
      }
    };
    checkObstacleList([...ps.units.values()]);
    if (!blockedAhead && obstacles?.length) checkObstacleList(obstacles);
    if (!blockedAhead && vehicles?.length) checkObstacleList(vehicles);

    // Desired speed along current road edge
    const roadCap = Math.min(unit.maxSpeed, limitOf(unit.e, unit.group) * 1.35);
    const remOnEdge = Math.max(0, unit.e.len - unit.s);
    let cornerCap = roadCap;
    if (remOnEdge < 18 && unit.route.length) {
      const nextStep = unit.route[0];
      const nIdx = endNode(unit.e, unit.dir);
      const nextH = outHeading(nextStep.e, nIdx);
      const turn = Math.abs(wrapAngle(nextH - unit.h));
      if (turn > 0.55) cornerCap = Math.min(cornerCap, clamp(12 - turn * 3.5, 5.5, roadCap));
    }

    if (inInterceptZone || tooCloseToPlayer) {
      unit.state = "braking";
    } else {
      unit.state = "pursuing";
    }

    const desiredV = (inInterceptZone || tooCloseToPlayer || blockedAhead) ? 0 : cornerCap;
    if (tooCloseToPlayer) {
      unit.v = 0;
    } else if (unit.v < desiredV) {
      unit.v = Math.min(desiredV, unit.v + unit.accel * safeDt);
    } else if (unit.v > desiredV) {
      const decel = (inInterceptZone || blockedAhead) ? unit.brake * 1.45 : unit.brake;
      unit.v = Math.max(desiredV, unit.v - decel * safeDt);
    }

    // Smoothly slide toward kerb when braking/intercepting, otherwise right-most lane
    const laneIdx = lanesOf(unit.e, unit.dir) - 1;
    const baseOff = laneOff(unit.e, unit.dir, laneIdx);
    const targetOff = unit.state === "braking" ? baseOff + unit.kerbOffset : baseOff;
    unit.off += (targetOff - unit.off) * Math.min(1, safeDt * 4.5);

    // Advance along road graph edges (crossing intersections cleanly)
    let advance = unit.v * safeDt;
    const prevH = unit.h;
    let hops = 0;
    while (advance > 1e-4 && hops < 8) {
      hops++;
      const rem = unit.e.len - unit.s;
      if (unit.s + advance <= unit.e.len) {
        unit.s += advance;
        advance = 0;
      } else {
        advance -= Math.max(0, rem);
        const nodeIdx = endNode(unit.e, unit.dir);
        let next = unit.route.length ? unit.route.shift() : null;
        if (next && next.e.a !== nodeIdx && next.e.b !== nodeIdx) {
          next = null;
        }
        if (!next) {
          next = chooseBestEdgeTowardGoal(graph, nodeIdx, unit.e.id, unit.group, targetPos);
        }
        if (!next) {
          unit.s = unit.e.len;
          unit.v = 0;
          break;
        }
        unit.e = next.e;
        unit.dir = next.dir;
        unit.s = 0;
        unit.lane = lanesOf(unit.e, unit.dir) - 1;
      }
    }

    pointAt(unit.e, unit.s, unit.dir, unit.off, tmpPt);
    unit.x = tmpPt[0];
    unit.y = tmpPt[1];
    unit.h = tmpPt[2];

    const dh = wrapAngle(unit.h - prevH);
    const targetSteer = clamp((dh / safeDt) * 0.35, -0.5, 0.5);
    unit.steer += (targetSteer - unit.steer) * Math.min(1, safeDt * 10);
    if (unit.role === "police_moto") {
      const targetLean = clamp((-unit.v * (dh / safeDt)) / 9.81, -0.45, 0.45);
      unit.lean += (targetLean - unit.lean) * Math.min(1, safeDt * 6);
    } else {
      unit.lean = 0;
    }

    // Check intercept completion -> stop at kerb/lane and dismount uniformed officers onto foot pursuit
    const updatedDist = Math.hypot((playerPos.x || 0) - unit.x, (playerPos.y || 0) - unit.y);
    if (updatedDist <= unit.interceptRadius + 1.5 && (unit.v <= 0.65 || updatedDist <= unit.stopRadius + 0.5)) {
      unit.v = 0;
      unit.state = "intercepted";
      events.push({
        type: "pursuit_intercept",
        unitId: unit.id,
        role: unit.role,
        x: unit.x,
        y: unit.y,
        dist: updatedDist,
      });
      if (!unit.dismounted) {
        unit.dismounted = true;
        const spawnPositions = buildDismountPositions(unit, unit.crewCount, hit);
        const officers = spawnPositions.map((pos, idx) => ({
          id: `${unit.id}_off_${idx}`,
          unitId: unit.id,
          char: "police",
          paints: ["#6b7c4f", "#4f5e3a"],
          hat: "hat_police",
          x: pos.x,
          y: pos.y,
          yaw: pos.yaw,
        }));
        unit.officersDismounted = officers.map((o) => o.id);
        events.push({
          type: "pursuit_dismount",
          unitId: unit.id,
          role: unit.role,
          x: unit.x,
          y: unit.y,
          officers,
        });
      }
    }
  }

  ps.siren = computeSirenState(ps.units, playerPos, starLevel);
  ps.beacon = computeBeaconState(now, ps.units.size > 0 && starLevel >= VEHICLE_PURSUIT_MIN_STARS);
  return events;
}

/**
 * Return serializable render descriptors for live.js / chars.js (`underbone` + `"police_moto"`, `suv` + `"police"`).
 */
export function getPursuitRenderList(pursuitState, nowMs = 0) {
  if (!pursuitState?.units?.size) return [];
  const out = [];
  for (const u of pursuitState.units.values()) {
    out.push({
      id: u.id,
      role: u.role,
      kind: u.kind,
      variant: u.variant,
      paint: u.paint,
      x: u.x,
      y: u.y,
      h: u.h,
      v: u.v,
      steer: u.steer,
      lean: u.lean,
      state: u.state,
      dismounted: u.dismounted,
      beacon: computeBeaconState(nowMs, true, u.unitIndex),
    });
  }
  return out;
}
