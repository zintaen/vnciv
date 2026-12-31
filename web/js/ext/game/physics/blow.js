// One entry for every blow that does not come from a vehicle: the hero's punch, kick and landing, a tank that blows up.
// What stands in its reach takes its share of the energy by its own rule (drive/blow.js, hurt.json, social/weight.js):
// half of it bends or breaks the thing, half sends it off. The way back is the world's own (returns.js).
import { fail } from "../../../core/rules/material.js";
import { ownOf } from "../drive/blow.js";
import { heightOf, kgOf } from "../social/weight.js";
import { CHILD_BODY, isChild } from "../social/traits.js";
import { strikeNpc } from "../social/bubble.js";
import { throwThing } from "../world/knock.js";

const CONE = 0.44, SHORT = 2, FIST = { kind: null, m: 100, k: 1e6 }; // rad either side of its way; m: within it one blow of the hand; what strikes a post or a trunk (it holds against a hand as against a bumper: by force)
const THING = ["pushed", "dented", "loose", "broken"], step = (u) => (u >= 5 ? 3 : u >= 3 ? 2 : u >= 1.5 ? 1 : 0);
const MET = 0.1; // m² a fist or a gust meets of a thing (estimated)
/** The mark a blow leaves on thing K of kg that it sends off at s m/s: a vehicle's by hurt.json's steps, else what its material keeps of it. */
export const markOf = (K, kg, s) => THING[/vehicle|motorbike/.test(K.kind) ? step(s) : Math.ceil(3 * fail(K, 0.5 * kg * s * s, MET).stays)];

/** → blow({p: [x, y, z above the sea], dir: unit [x, y, z] or null (outward on all sides, a little up), J, r: reach in m, by, but: the id of what bursts}) → what it did: [{kind, id, own: m/s, state}],
 *  [] when nothing stood there, null when only what is kept (W.kept) did. */
export function createBlow(S, W, E, { bikes, near, meetPost, touch, now }) {
  return function blow({ p, dir = null, J, r = 1, by = "hero", but = null }) {
    if (!(J > 0) || !p?.every(Number.isFinite)) return [];
    const [x, y, z] = p, flat = dir ? Math.hypot(dir[0], dir[1]) : 0, hand = !!dir && r <= SHORT, up = dir ? Math.max(0.12, dir[2]) : 0.45, got = [], out = [], ev = []; let kept = 0;
    /** The share 0..1 a thing gets whose foot stands at (u, v), h m tall, q m to its skin, and the way it goes; null: out of reach, or behind a wall. */
    const reach = (u, v, h = 1, q = 0.3, foot = W.surface(u, v)) => {
      const dx = u - x, dy = v - y, L = Math.hypot(dx, dy), d = Math.max(0, L - q), D = Math.hypot(d, Math.max(0, foot - z, z - foot - h)); if (D >= r) return null;
      const n = L > 0.05 ? [dx / L, dy / L] : flat > 0.1 ? [dir[0] / flat, dir[1] / flat] : [1, 0];
      if (dir && !hand && flat > 0.1 && L > 0.6 && Math.acos(Math.max(-1, Math.min(1, (n[0] * dir[0] + n[1] * dir[1]) / flat))) - Math.atan2(q, L) > CONE) return null;
      if (d > 0.5 && W.block?.ray && W.block.ray(x, y, Math.max(z, foot + 0.3), u - n[0] * q, v - n[1] * q, Math.max(foot + 0.5, Math.min(z, foot + h))) < 1) return null;
      if (flat > 0.1) { const k = hand ? 1 : 0.5; n[0] = n[0] * (1 - k) + (dir[0] / flat) * k; n[1] = n[1] * (1 - k) + (dir[1] / flat) * k; const m = Math.hypot(...n) || 1; n[0] /= m; n[1] /= m; }
      return { k: hand ? 1 : 1 - D / r, n };
    };
    const take = (R, kind, id, act, ku, kv) => { if (!R) return; if (ku != null && W.kept?.(ku, kv)) { kept++; return; } got.push({ R, kind, id, act }); };

    for (const b of bikes.values()) if (b.h?.p && !b.bend && !(b.K.tall && !b.moved)) { const [u, h, v] = b.h.p; take(reach(u, -v, 0.6, b.K.reach || 0.4, h), b.K.kind, b.id, (R, E1) => {
      const kg = b.h.kg, s = Math.min(22, ownOf(E1 / 2, kg)), j = kg * s, pot = !b.moved && S.live?.debris && b.src?.shatter?.(b.q, s); if (pot) { throwThing(S.live.debris, pot, R.n[0] * s, R.n[1] * s); return { own: s, state: "broken" }; } touch(b); b.hand = true; E.hit(b.h, [R.n[0] * j, up * j, -R.n[1] * j], [u, h + 0.25, v]); return { own: s, state: markOf(b.K, kg, s) };
    }, u, -v); }
    for (const [u, v, q] of near(x, y, r + 0.5)) take(reach(u, v, 4, 0.2), q.o.cls === "trunk" ? "tree" : "post", q.o.key, (R, E1) => { const m = meetPost(u, v, FIST, ownOf(E1, FIST.m), R.n); return m && { own: m.own, state: m.down ? "down" : m.bend ? "bent" : "stands" }; }, u, v);
    for (const t of S.live?.struckBy?.(x, y, r) || []) if (t.id !== but) take(reach(t.x, t.y, 1.5, Math.min(t.L, t.W) / 2 + 0.15 * t.L), "vehicle", t.id, (R, E1) => { const s = t.hit(E1, R.n, p, ev); return { own: s, state: THING[step(s)] }; }, t.x, t.y);
    for (const a of W.beasts?.(x, y, r) || []) take(reach(a.x, a.y, a.z1 - a.z0, a.W / 2), "animal", a.id, (R, E1) => { const s = Math.min(16, ownOf(E1 / 2, a.kg)), n = a.hit(R.n[0] * s, R.n[1] * s, by === "hero" ? Math.min(5.5, s * 0.35) /* (a buffalo flies by how strong the blow is) */ : Math.min(4, up * s * 0.4)); return { own: s, state: n < 1 ? "stands" : n < 3 ? "bolts" : "thrown" }; }, a.x, a.y);
    const world = S.livingData?.world, /* (a blast's people: social/bubble.js) */ person = (R, E1, kg) => { const s = Math.min(by === "hero" ? 7 : 16, ownOf(E1 / 2, kg)); /* (the hero throws people softly: owner) */ return { vx: R.n[0] * s, vy: R.n[1] * s, vz: Math.min(4.5, 1 + up * s * 0.4) }; };
    for (const n of by !== "blast" && world?.npcs.values() || []) if (n.id !== S.myId && !(by === "hero" && isChild(n)) /* (no blow lands on a child) */ && !n.inVehicleId && n.vitals.state !== "ko" && !world.ragdolls.has(n.id)) take(reach(n.x, n.y, 1.7, 0.25), "person", n.id, (R, E1) => { const t = person(R, E1, kgOf(heightOf(n))); return { own: Math.hypot(t.vx, t.vy), state: ["stands", "sways", "staggers", "falls", "thrown"][strikeNpc(world, n, t, by === "hero" ? { dmg: 0 } : {} /* (they get up unhurt: owner) */, by === "hero" ? S.myId || "me" : by, now())] }; });
    if (S.live?.life?.strike) for (const f of S.live.life.figures()) if (by !== "hero" || !CHILD_BODY.test(f.char || "")) take(reach(f.x, f.y, 1.7, 0.25), "person", f.id, (R, E1) => { const t = person(R, E1, kgOf()); for (const q of S.live.life.strike((a, b) => Math.hypot(a - f.x, b - f.y) < 0.05)) ev.push({ type: "knocked", id: `blown_${f.id}`, agentId: `blown_${f.id}`, kind: null, isBike: true, person: true, h: q.yaw - Math.PI / 2, speed: Math.hypot(t.vx, t.vy), hat: null, ...q, ...t }); return { own: Math.hypot(t.vx, t.vy), state: "thrown" }; });

    if (!got.length) return kept ? null : [];
    const each = hand ? J / got.length : J; for (const g of got) { const o = g.act(g.R, each * g.R.k); if (o) out.push({ kind: g.kind, id: g.id, ...o }); }
    if (ev.length) S.hooks?.("blown", ev);
    return out;
  };
}
