// The vehicles about the player as the people of the street meet them: what each one is, how long, how wide, how heavy.
import { VEH } from "../../street/mix.js";
import { TRAFFIC_KG } from "../drive/crash.js";
import { VEHICLE_SPECS } from "../drive/specs.js";

const KIND = new Map(); // (traffic kind + service → the drivable kind it is drawn as: live.js mapTrafficVehicle, asked once)
const kindOf = (S, a) => { const k = `${a.kind}|${a.svc || ""}`; if (!KIND.has(k)) KIND.set(k, S.live.mapTrafficVehicle(a).kind); return KIND.get(k); };

/** S.live's parked and driving vehicles within 60 m, for social/bubble.js syncBubble. */
export function vehiclesBy(S) {
  const L = S.live, near = (l) => (l || []).filter((q) => Math.abs(q.x - S.px) < 60 && Math.abs(q.y - S.py) < 60); // (all of them: the first 40 of the list missed most of the traffic round the player)
  return [
    ...near(L?.parked).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, h: p.h, controller: "empty", v: p.loose ? p.v : 0, mh: p.loose ? p.mh : null, moved: true, health: p.health })),
    ...near(L?.nearAgents).filter((a) => L.onLevel?.(a) ?? true).map((a) => { const V = VEH[a.kind || 0], kind = kindOf(S, a); return {
      id: `ai_${a.id}`, kind, L: a.len || V.lenM, W: a.w || V.wM, kg: TRAFFIC_KG[V.id] || VEHICLE_SPECS[kind].mass,
      x: a.x, y: a.y, h: a.h, v: a.v, controller: "ai",
    }; }),
  ];
}
