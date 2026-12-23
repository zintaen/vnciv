// G1.6 animals where the land fits (illustrative, near the player); divlife: which model fills each slot is the entity
// catalog's pick for the scene's region, month and hour (setLifeKinds, ext/game/life3d.js). w.animals: the current plan.
import { register } from "../registry.js";
import { rng, pathOf, vehicleAt, animalAt, STROLL } from "../logic.js";
import { getAsset, needLevel } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, aE, out3 } from "../world/materials.js";
import { buffaloCrossings, stepCrosser } from "../world/place.js";
import { turnTo } from "../../../core/util.js";
import { hk, kitDy } from "./houses.js";
import { react, SHY, wingGeo } from "../world/startle.js";
import { walker, stepGait } from "../world/gait.js";
import { Color, Matrix4, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { VEH } from "../../street/mix.js";

register("scene", { id: "animals", order: 960, build(w) {
  const { C, occ, half, allB, kitHouses, roadD, wet, block, sp, pl, pool, ground0, surface } = w;
  // --- G1.6 animals where the land fits (illustrative, near the player): a dog in front of a shop now and then, chickens
  // by low houses (≤ 2 storeys), ducks on rivers and lakes, egrets at the water's edge, a buffalo with an egret on open
  // unbuilt ground of a town (< 6,000 buildings; no building within 40 m, no street within 30 m)
  const ANIM = { dog: 8, chicken: 18, duck: 18, egret: 10, buffalo: 4 };
  const apool = new Map(); // kit model → pool
  w.animals = [];
  // divlife: which model fills a slot (dog, chicken, duck, egret, buffalo: the habitat the planner found) is the entity
  // catalog's pick for the scene's region, month and hour (setLifeKinds, ext/game/life3d.js); the slot name otherwise
  function planAnimals(x, y, seed) {
    const rr = rng(seed), out = [], cnt = {};
    const add = (slot, o) => { if ((cnt[slot] = (cnt[slot] || 0) + 1) <= ANIM[slot]) { const kind = w.lifeKinds?.animal ? w.lifeKinds.animal(slot, rr()) : slot; if (kind) out.push({ ...o, kind, slot }); } };
    const circle = (cx, cy, rad, w) => ({ x: cx, y: cy, a: rr() * 6.283, rad, w, ph: rr() * 6.283 });
    for (const o of kitHouses) {
      if (Math.abs(o.x - x) > 140 || Math.abs(o.y - y) > 140) continue;
      const mx = (o.ax + o.bx) / 2 + Math.sin(o.yaw) * 1.6, my = (o.ay + o.by) / 2 - Math.cos(o.yaw) * 1.6;
      if (roadD(mx, my) < 3.4 || wet(mx, my)) continue;
      if (hk(o.k, 130) % 100 < 6) add("dog", circle(mx, my, 0.8 + rr(), (rr() < 0.5 ? -1 : 1) * 0.25));
      if (o.h <= 7.5 && hk(o.k, 131) % 100 < 18) for (let i = 0; i < 3; i++) add("chicken", circle(mx, my, 0.5 + rr(), (rr() < 0.5 ? -1 : 1) * (0.1 + rr() * 0.2)));
    }
    for (const row of C.rivers || []) { // ducks paddle along a river near its bank
      if (row[0] <= 6) continue;
      let close = false;
      for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < 220 && Math.abs(row[i + 1] - y) < 220) { close = true; break; }
      if (!close) continue;
      const p = pathOf(row, 1), lane = Math.min(row[0], 400) / 2 - 4;
      for (let i = 0; i < 4; i++) add("duck", { p, off: rr() * p.len, v: (i % 2 ? 1 : -1) * 0.35, lane, w: 0 });
    }
    for (const w of C.water || []) { // lakes: ducks a few metres in, egrets on the dry edge
      for (let i = 0; i + 1 < w.length; i += 2) {
        const vx = w[i], vy = w[i + 1];
        if (Math.abs(vx - x) > 200 || Math.abs(vy - y) > 200 || rr() > 0.12) continue;
        let cx = 0, cy = 0; for (let j = 0; j + 1 < w.length; j += 2) { cx += w[j]; cy += w[j + 1]; } cx /= w.length / 2; cy /= w.length / 2;
        const L = Math.hypot(cx - vx, cy - vy) || 1, ix = vx + ((cx - vx) / L) * 6, iy = vy + ((cy - vy) / L) * 6, ox = vx - ((cx - vx) / L) * 1.5, oy = vy - ((cy - vy) / L) * 1.5;
        if (wet(ix, iy)) for (let k = 0; k < 3; k++) add("duck", circle(ix, iy, 1.5 + rr() * 2, 0.12));
        if (!wet(ox, oy) && roadD(ox, oy) > 5 && !block.hit(ox, oy, 0.5)) add("egret", circle(ox, oy, 0.1, 0));
      }
    }
    for (let i = 0; i < 60 && allB.length < 6000 && (cnt.buffalo || 0) < ANIM.buffalo; i++) { // open ground, in towns (not the big cities' parks)
      const bx = x + (rr() - 0.5) * 500, by = y + (rr() - 0.5) * 500;
      if (Math.abs(bx) > half - 20 || Math.abs(by) > half - 20 || wet(bx, by) || roadD(bx, by) < 30 || block.hit(bx, by, 40)) continue;
      add("buffalo", circle(bx, by, 2.5, 0.03)); add("egret", circle(bx + 2, by + 1, 0.4, 0.05));
    }
    // and in a town, a buffalo now and then walks across a village street, waiting at the kerb for the traffic (place.js)
    if (allB.length < 6000 && !occ) for (const o of buffaloCrossings(C.roads, sp, x, y, seed + 5, 2)) add("buffalo", o);
    return out;
  }
  let lastAT = null;
  const legged = (a, n) => { const q = walker(a, n); return Object.assign(pool(q.geometry, q.material, n), { G: q.G, gait: q.gait }); }; // (its legs: world/gait.js)
  // what comes at them: the player on foot or its vehicle (w.ride) and the traffic round it, with their speeds [{x, y, vx, vy, L, W}]
  const T = [], was = new Map(), mW = new Matrix4(), mI = new Matrix4(), col = new Color();
  const see = (id, x, y, L, W, dt) => { const p = was.get(id), far = !p || Math.hypot(x - p[0], y - p[1]) > 60 * dt + 2; T.push({ x, y, vx: far ? 0 : (x - p[0]) / dt, vy: far ? 0 : (y - p[1]) / dt, L, W }); now.set(id, [x, y]); };
  let now = new Map();
  const look = (dt) => {
    if (!(dt > 0)) return; T.length = 0; now = new Map(); const me = w.lastView || pl;
    if (w.ride) see("me", w.ride.x, w.ride.y, (w.ride.len || 2) / 2, (w.ride.w || 0.8) / 2, dt); else see("foot", me[0], me[1], 0, 0, dt);
    for (const a of w.ext?.agents || []) if (a.alpha > 0.5 && Math.abs(a.x - me[0]) < 90 && Math.abs(a.y - me[1]) < 90) { const K = VEH[a.kind]; see(a.id, a.x, a.y, (a.len || K.lenM) / 2, (a.w || K.wM) / 2, dt); }
    was.clear(); for (const [k, v] of now) was.set(k, v);
  };
  const free = (x, y) => !w.solidStill(x, y, 0.25) && roadD(x, y) > 0.5;
  // wings, for any bird's model: two a bird, at its shoulders, in its own colour (startle.js wingGeo)
  let wings = null; const size = new Map();
  const sizeOf = (kind) => {
    let q = size.get(kind); if (q) return q;
    const g = getAsset(kind)?.geometry; if (!g) return null; if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, c = g.attributes.color, n = [0, 0, 0]; if (c) for (let i = 0; i < c.count; i++) { n[0] += c.getX(i) / c.count; n[1] += c.getY(i) / c.count; n[2] += c.getZ(i) / c.count; }
    size.set(kind, (q = { h: b.max.y - b.min.y, l: b.max.z - b.min.z, c: c ? n : [0.8, 0.8, 0.78] })); return q;
  };
  const flap = (o, t, k, fly) => { // (tmpM: the bird)
    const q = sizeOf(o.kind); if (!q) return;
    wings ||= pool(wingGeo(), new MeshLambertMaterial({ side: 2 }), 80, false);
    const beat = Math.sin(t * (fly ? 15 : 34) + o.ph * 9) * (k > 0.6 ? 0.8 : 0.3) + (fly ? 0.12 : 0.3), span = fly ? q.l * 0.95 : q.l * 0.4;
    for (const s of [1, -1]) {
      mW.makeRotationZ(s * beat); mW.elements[12] = s * 0.03; mW.elements[13] = q.h * (fly ? 0.62 : 0.6); mW.elements[14] = 0;
      mI.makeScale(s * span, span, q.l * (fly ? 0.42 : 0.35)); mW.multiply(mI).premultiply(tmpM);
      if (wings.ok()) wings.put(mW), wings.m.setColorAt(Math.max(0, wings.at() - 1), col.setRGB(...q.c));
    }
  };
  return {
    update(t) {
      const animals = w.animals;
      if (animals.length) {
        for (const p of apool.values()) p.reset();
        wings?.reset();
        const dtA = Math.min(0.5, Math.max(0, t - (lastAT ?? t))); lastAT = t; look(dtA);
        for (const o of animals) {
          const ap = apool.get(o.kind);
          if (!ap?.ok()) continue;
          if (o.cross) { stepCrosser(o, dtA, w.carNear); out3[0] = o.x; out3[1] = o.y; out3[2] = o.h; out3[3] = o.v; }
          else if (o.p) { vehicleAt(o, t, out3); out3[3] = Math.abs(o.v); } else { const S = STROLL[o.slot] || STROLL.dog; animalAt(o, t, S[0], S[1], S[2], out3); }
          let up = 0, beat = 0;
          if (!o.cross && SHY[o.slot] && dtA > 0) { // (out of the way of who comes: world/startle.js)
            const r = react(o, o.slot, out3, T, dtA, free, wet); if (r !== out3) { out3[0] = r[0]; out3[1] = r[1]; out3[2] = r[2]; out3[3] = r[3]; up = r[4]; beat = r[5]; o.hs = r[2]; }
          }
          // turns are smooth (a buffalo turning round at the end of its walk turns standing); standing: a chicken pecks,
          // a buffalo grazes head down; o.pose = what was drawn (tools/regress.py motion3d)
          o.hs = o.hs === undefined ? out3[2] : turnTo(o.hs, out3[2], 2.5 * dtA);
          const still = out3[3] < 0.05;
          const peck = !still ? 0 : o.slot === "chicken" ? Math.max(0, Math.sin(t * 3 + o.ph)) * 0.35 : o.slot === "buffalo" && !ap.G ? 0.12 + 0.05 * Math.sin(t * 0.5 + o.ph) : 0;
          const ps = (o.pose ||= [0, 0, 0, 0]); ps[0] = out3[0]; ps[1] = out3[1]; ps[2] = o.hs; ps[3] = out3[3];
          tmpQ.setFromEuler(aE.set(o.slot === "egret" && up > 0.05 ? Math.min(0.9, up * 0.6) : peck, o.hs + Math.PI / 2, 0));
          tmpM.compose(tmpP.set(out3[0], o.slot === "duck" ? ground0(out3[0], out3[1]) + 0.08 : surface(out3[0], out3[1]) + kitDy(o.kind) + up, -out3[1]), tmpQ, tmpS.set(1, 1, 1)); // (a duck floats on the water)
          const at = ap.at(); ap.put(tmpM);
          if (ap.G) { // its legs; standing on open ground it grazes, its head up again now and then
            const q = stepGait((o.gait ||= [o.ph, 0, 0]), o.slot === "duck" ? 0 : out3[3], ap.G.leg, o.slot === "buffalo" && !o.cross && Math.sin(t * 0.35 + o.ph) > -0.5 ? ap.G.dip : 0, dtA);
            if (ap.at() > at) ap.gait.setXYZ(at, q[0], q[1], q[2]);
          }
          if (beat > 0) flap(o, t, beat, o.slot === "egret");
        }
        for (const p of apool.values()) { p.done(); if (p.gait) p.gait.needsUpdate = true; }
        if (wings) { wings.done(); if (wings.m.instanceColor) wings.m.instanceColor.needsUpdate = true; }
      }
    },
    relife(x, y) { if (apool.size) w.animals = planAnimals(x, y, 41 + w.lifeN); },
    kitLife() {
      for (const kind of Object.keys(ANIM)) if (!apool.has(kind)) { const a = getAsset(kind); if (a) apool.set(kind, legged(a, ANIM[kind])); }
      if (apool.size && !w.animals.length) w.animals = planAnimals(pl[0], pl[1], 41);
      for (const o of w.animals) if (!apool.has(o.kind) && needLevel(o.kind, 0)) { const a = getAsset(o.kind); if (a) apool.set(o.kind, legged(a, 18)); } // (catalog kinds: their packs load on need)
    },
    lifeKinds() { w.animals = []; },
    lifeKindsAfter() { if (!w.animals.length && apool.size) w.animals = planAnimals(pl[0], pl[1], 41); },
    levels: () => w.lifeKinds && w.animals.some((o) => !apool.has(o.kind)),
  };
} });
