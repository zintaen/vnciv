// What the game itself knocks loose goes back by the same rule as the bodies (returns.js, rewind.js): the pieces and
// splinters of world/debris.js (street things, a pot's shards, what broke off a vehicle), live.js's
// vehicles that were pushed or fell, and the dents in them, each at the moment the blow took it.
// People first, time after (owner 2026-12-28): a vehicle whose own people are there and can still use it is no business
// of time's. It lies where it fell with its damage until they lift it (features/living.js ridesOn, live.js handsOn);
// only one that lies too long (R.latest s in a lane, R.kerb s beside it) is stood up where it is. What time does take
// back comes home as it was before the blow, never better; a dent in a vehicle that stands stays.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { BODY, hullOf } from "../drive/crash.js";
import { bodyDiscs } from "../world/place.js";
import { playable, track } from "./rewind.js";

const Y = new Vector3(0, 1, 0), OFF = 2 /* m beyond the carriageway's edge */, HEAL = 1.5; // s: a parked vehicle's dents come out one after the other
/** @param R data/game/physics.json rewind; returns: createReturns(); unseen(p [x, y, z]): nobody looks there. → {loose: Map (piece | splinter | vehicle → its record), owned(v), unable(v), step(now, dt)}: before returns.step(). */
export function createOthers(S, W, R, returns, unseen) {
  const loose = new Map(), logs = new Map(), rides = new Map(), stood = new WeakMap(), tow = [], rise = [], lies = new Map(), going = new Set(), to = new Vector3(), q1 = new Quaternion(), Q4 = [0, 0, 0, 1]; let cur = null, now = 0;
  const pose = (v) => { Q4[1] = Math.sin(v.h / 2); Q4[3] = Math.cos(v.h / 2); return [[v.x, v.fall || 0, v.y], Q4]; };
  const hurt = (h) => !!h && (!!h.dents?.rev || h.hp < h.maxHp || !!h.exploded), burning = (h) => !!h && !h.exploded && h.burnTimer > 0, dead = (h) => !!h && (!!h.exploded || h.stage >= 3 || h.burnTimer > 0); // (dead: nobody drives it on, drive/damage.js FIRE and WRECK)
  /** The states of a vehicle's damage, each from its moment on; the first one: whole. */
  function watch(h) {
    if (!h) return; const uid = S.live.uidOf(h), n = `${h.dents?.rev || 0}|${Math.round(h.hp)}|${!!h.exploded}`; let L = logs.get(uid);
    if (!hurt(h)) { if (L) logs.delete(uid); return; }
    if (!L) logs.set(uid, (L = { states: [[-Infinity, null]], n: "" }));
    if (L.n !== n) { L.n = n; L.states.push([now, structuredClone(h)]); if (L.states.length > 24) L.states.splice(1, 1); }
  }
  /** Shows vehicle v's damage as its state i was. */
  function damage(c, i) {
    if (c.shown === i || !c.log) return; c.shown = i; const s = c.log.states[i][1], h = s && structuredClone(s); if (h?.dents) h.dents.off = { ...h.dents.lost }; // (what is still off lies in the street already)
    c.o.health = h; if (i) { c.log.states.length = i + 1; c.log.n = `${h.dents?.rev || 0}|${Math.round(h.hp)}|${!!h.exploded}`; }
  }

  /** Does somebody come back to v and lift it (features/living.js ridesOn)? */
  const lifted = (v) => { for (const n of S.livingData?.world?.npcs?.values?.() || []) if (n.rides === v.id) return true; return false; };
  /** They cannot lift v now: one of them lies there or gets up, or has it by the wheel and pulls it clear (each way once), or the bike beside it is in somebody's hands. The time they have (R.latest, R.kerb) runs from the moment they can. */
  const unable = (v) => !!S.live.beside?.(v) || [...S.livingData?.world?.npcs?.values?.() || []].some((n) => n.rides === v.id && (n.within || n.vitals?.state !== "ok" || !!n.drag?.m && !n.drag.spent));
  /** Is v somebody's who is there for it: the player rode it (theirs whatever its state), or its own people come back to one that still runs? */
  const owned = (v) => !!(v.asRidden || v.mine) || !dead(v.health) && !off(v) && lifted(v);
  const inLane = (v) => (W.space?.clear?.(v.x, v.y) ?? 1) < -0.1, off = (v) => (W.space?.clear?.(v.x, v.y) ?? 0) > OFF; // (features/living.js road; off: thrown so far from the road that nobody rides it on from there, core/traffic.js rejoin: time's)
  /** A vehicle goes home: its damage as it was before the blow (and whatever else struck it in the R.hero s before it was set moving: one trouble) → its health. */
  const mend = (c) => { if (c.shown < 0) c.start(); if (c.log && c.base) { damage(c, c.base); return c.o.health; } logs.delete(c.of); return null; };
  const add = (c) => { c.ready = () => free(c); c.aside = () => typeof c.of === "number" && !c.v && !going.has(c.of); /* (what came off a vehicle that time does not take back: it lies there, and the event does not wait for it) */ loose.set(c.o, c); returns.join(c); }, drop = (c) => { if (c.heap) returns.stop(c.heap); returns.leave(c); loose.delete(c.o); };
  function piece(L, o) {
    const c = { o, of: o.of, flew: o.of != null ? null : "piece", way: track(now, o.p.toArray(), o.q.toArray(), R.rate, R.samples), discs: (p) => [[p[0], -p[2], Math.min(0.5, Math.max(...o.h))]], still: () => o.still, at: () => [o.p.toArray(), o.q.toArray()] }, from = o.p.clone();
    c.carry = (p, q, d, left) => {
      o.still = true; o.age = 0; o.p.fromArray(p); o.q.fromArray(q); const k = Math.min(1, (1 - left) / 0.8) /* (there a little before the clock is: it fits, then it is whole) */, e = k * k * (3 - 2 * k), v = c.on;
      if (v && o.mount) { q1.setFromAxisAngle(Y, v.h + Math.PI / 2); to.fromArray(o.mount[0]).applyQuaternion(q1).add(from.clone().set(v.x, W.surface(v.x, v.y), -v.y)); o.q.slerp(q1.multiply(new Quaternion().fromArray(o.mount[1])), e); o.p.addScaledVector(to.sub(from), e); } // (its vehicle stands elsewhere by now: it comes to it there)
    };
    c.back = () => { loose.delete(o); L.debris.gone(o); }; c.free = () => { o.still = false; }; add(c);
  }
  function splinter(L, q) {
    const at = () => L.debris.lies(q), id = q.id, c = { o: q, of: q.of, flew: q.of != null ? null : "splinter", way: track(now, ...at(), R.rate, R.samples), discs: () => [], still: () => q.y <= q.g + 0.004, at, there: () => q.id === id && q.t > 0 };
    q.wait = true; c.carry = (p, r) => { q.held = { p: [...p], q: [...r] }; };
    c.back = () => { loose.delete(q); L.debris.whole(q); }; c.free = () => { if (q.held) { [q.x, q.y, q.z] = q.held.p; q.vx = q.vy = q.vz = 0; q.held = null; } }; add(c);
  }
  /** v: nobody's vehicle (or one its people cannot use any more), knocked away; still: a wreck that stands where it is, only its damage goes. */
  function vehicle(L, v, still) {
    const h = v.health, was = stood.get(v) || { x: v.x, y: v.y, h: v.h }, uid = h ? L.uidOf(h) : null;
    const c = { o: v, v: true, size: "vehicle", of: uid, still_: still, log: null, shown: -1, base: 0, born: now, way: still ? playable(now - HEAL, now, ...pose(v)) : track(now - 1 / 30, ...pose({ ...was, fall: 0 }), R.rate, R.samples), discs: (p, q) => (still ? [] : bodyDiscs(p[0], p[2], 2 * Math.atan2(q[1], q[3]), hullOf(v)[1], hullOf(v)[0])), still: () => !v.loose, at: () => pose(v) };
    c.home = still ? null : was;
    c.start = () => { c.log = logs.get(uid) || null; c.shown = c.log ? c.log.states.length - 1 : 0; c.base = c.log ? Math.max(0, c.log.states.findLastIndex(([t]) => t < c.born - R.hero)) : 0; };
    c.carry = (p, q, d, left) => {
      const t = c.heap?.at ?? now; if (!still) { v.x = p[0]; v.y = p[2]; v.fall = p[1] * Math.min(1, left * 6); v.h = 2 * Math.atan2(q[1], q[3]); }
      if (!c.log) return; const n = c.log.states.length, b = c.base; if (still) damage(c, Math.min(c.shown, b + Math.ceil(left * (n - 1 - b)))); else { let i = c.shown; while (i > b && c.log.states[i][0] > t) i--; damage(c, i); }
    };
    c.back = () => { loose.delete(v); Object.assign(v, c.home, { fall: 0, fallTo: 0, fallV: 0, vx: undefined, vy: undefined, health: mend(c) }); L.holdParked?.(); };
    if (v.agent && !still) { // (the traffic round it does not let it by: it stays where it is; one of the traffic drives on from there: live.js rideOn)
      c.settle = () => { loose.delete(v); Object.assign(v, { fallTo: 0, fallV: 0, vx: undefined, vy: undefined, health: mend(c) }); L.holdParked?.(); }; // (what still lies: step() below stands it up, or its people do)
    }
    c.free = () => {}; add(c);
  }
  /** Did a parked vehicle leave behind what came off it? true: and nobody looks there; false: someone does. */
  const left = (v, own) => (own.some((e) => Math.hypot(e.at()[0][0] - v.o.x, -e.at()[0][2] - v.o.y) > R.far) ? own.every((e) => unseen(e.at()[0])) : null);
  /** May this start back now? What is the player's own waits until he has stepped away from it. */
  function free(c) {
    const L = S.live;
    if (c.aside()) return false; // (he rides on in it: what it lost waits)
    if (c.still_ && left(c, [...loose.values()].filter((e) => e !== c && e.of === c.of)) === false) return false;
    return !c.v || !S.live.inside?.has(c.o.id) && !burning(c.o.health) && (!c.still_ || Math.hypot(c.o.x - S.px, c.o.y - S.py) > R.leave);
  }

  /** An event starts back: what the damage of its vehicles was from moment to moment, and what else belongs to those that only stand there with their dents. */
  returns.prepare = (list) => {
    for (const v of list) if (v.v) {
      v.start(); if (!v.still_) continue; const own = list.filter((e) => e !== v && e.of != null && e.of === v.of);
      if (left(v, own)) for (const e of own.splice(0)) { returns.leave(e); e.back(); } // (left far behind: they are simply gone once nobody looks)
      for (const e of own) e.on = v.o; const T = Math.min(now, ...own.map((e) => e.way.from)); v.way = playable(T - HEAL, T, ...pose(v.o));
    }
  };
  return {
    loose, owned, unable,
    step(t, dt) {
      for (let i = rise.length; i--;) { const r = rise[i], k = Math.min(1, (r[2] += dt / HEAL)); r[0].fall = r[0].loose ? r[0].fall : r[1] * (1 - k * k * (3 - 2 * k)); if (k === 1 || r[0].loose) rise.splice(i, 1); }
      now = t; const L = S.live, list = L?.debris?.list || [], parked = L?.parked || [];
      // the ride: from where the vehicle was taken
      const car = L?.car || null; if (car !== cur) { cur = car; if (car && BODY[car.st.kind]) { const h = car.st.health, old = h && rides.get(L.uidOf(h)); cur.ride = { home: old?.home || { x: car.st.x, y: car.st.y, h: car.st.h } }; } }
      if (car?.ride && car.st.health) { rides.set(L.uidOf(car.st.health), car.ride); watch(car.st.health); }
      for (const o of list) if (!loose.has(o) && !o.whose /* (its owner picks it up: social/hats.js) */ && (o.back || o.mount || o.kind)) piece(L, o);
      for (const q of L?.debris?.splinters || []) if (q.t > 0 && loose.get(q)?.there() !== true) { const c = loose.get(q); if (c) { q.held = null; returns.leave(c); loose.delete(q); } splinter(L, q); }
      for (const v of parked) if (BODY[v.kind]) {
        if (!v.loose && !v.pose) { const s = stood.get(v); if (!s || s.x !== v.x || s.y !== v.y || s.h !== v.h) if (!loose.has(v)) stood.set(v, { x: v.x, y: v.y, h: v.h }); }
        if (v.health) watch(v.health); if (loose.has(v) || v.hand) continue;
        const down = !v.loose && Math.abs(v.fall || 0) > 0.02 && !rise.some((r) => r[0] === v), own = owned(v); if (!down || !own) lies.delete(v);
        if (own) { // (theirs: time leaves it alone; the net: one that lies too long is stood up where it is, as it is, and a borrowed one is back at its place once nobody looks)
          if (down) { if (!lies.has(v) || unable(v)) lies.set(v, now); if (now - lies.get(v) > (inLane(v) ? R.latest : R.kerb)) { lies.delete(v); rise.push([v, v.fall, 0]); const r = !v.mine && v.health?.uid && rides.get(v.health.uid); if (r && !tow.some((e) => e[0] === v)) tow.push([v, r.home]); } }
          else if (!v.loose && v.health?.uid && rides.has(v.health.uid) && !tow.some((e) => e[0] === v)) rides.delete(v.health.uid); // (parked by its rider: here it belongs now)
        } else if (v.loose) vehicle(L, v, false); else if (dead(v.health) && (!burning(v.health) || returns.his())) vehicle(L, v, true); else if (down) rise.push([v, v.fall, 0]); // (nobody comes for it any more)
      }
      for (let i = tow.length; i--;) { const [v, h] = tow[i]; if (!parked.includes(v)) tow.splice(i, 1); else if (unseen([v.x, 0, -v.y]) && unseen([h.x, 0, -h.y]) && !bodyDiscs(h.x, h.y, h.h, hullOf(v)[1], hullOf(v)[0]).some(([x, y, r]) => returns.someone(x, y, r, 1e9, 1e9, [v]))) { Object.assign(v, h); L.holdParked?.(); tow.splice(i, 1); } } // (ridden far: it stood up again where it fell, and is back at its place once nobody looks, nor stands there)
      going.clear(); for (const c of loose.values()) if (c.v) going.add(c.of);
      for (const [o, c] of loose) {
        if (c.there ? !c.there() : o.mesh ? !list.includes(o) : o.hand || !parked.includes(o)) { drop(c); continue; } // (gone, or someone rides it: it is theirs)
        if (c.still_ && o.loose) { drop(c); continue; } // (it stood, and now it is pushed)
        if (c.v && !c.heap && owned(o)) { drop(c); continue; } // (its people come for it: it is theirs)
        if (c.aside() && Math.hypot(c.at()[0][0] - S.px, c.at()[0][2] + S.py) > R.leave && unseen(c.at()[0])) { drop(c); c.back(); continue; } // (what came off a vehicle that keeps its damage: it lies there until nobody looks)
        if (c.heap) { if (!c.still() && !o.held) returns.touch(c); continue; } // (kicked on its way)
        const s = c.still(); if (!s || !c.was) c.way.add(now, ...c.at(), s); if (!s && c.was) returns.touch(c); c.was = s;
      }
    },
  };
}
