// G1.6 animals where the land fits (illustrative, near the player); divlife: which model fills each slot is the entity
// catalog's pick for the scene's region, month and hour (setLifeKinds, ext/game/life3d.js). w.animals: the current plan.
import { register } from "../registry.js";
import { rng, pathOf, vehicleAt, animalAt, STROLL } from "../logic.js";
import { getAsset, needLevel } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, aE, out3 } from "../world/materials.js";
import { buffaloCrossings, stepCrosser } from "../world/place.js";
import { turnTo } from "../../../core/util.js";
import { hk, kitDy } from "./houses.js";

register("scene", { id: "animals", order: 960, build(w) {
  const { C, phone, occ, half, allB, kitHouses, roadD, wet, block, sp, pl, pool, ground0, surface } = w;
  // --- G1.6 animals where the land fits (illustrative, near the player): a dog in front of a shop now and then, chickens
  // by low houses (≤ 2 storeys), ducks on rivers and lakes, egrets at the water's edge, a buffalo with an egret on open
  // unbuilt ground of a town (< 6,000 buildings; no building within 40 m, no street within 30 m)
  const ANIM = { dog: phone ? 4 : 8, chicken: phone ? 8 : 18, duck: phone ? 8 : 18, egret: phone ? 4 : 10, buffalo: phone ? 2 : 4 };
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
    if (allB.length < 6000 && !occ) for (const o of buffaloCrossings(C.roads, sp, x, y, seed + 5, phone ? 1 : 2)) add("buffalo", o);
    return out;
  }
  let lastAT = null;
  return {
    update(t) {
      const animals = w.animals;
      if (animals.length) {
        for (const p of apool.values()) p.reset();
        const dtA = Math.min(0.5, Math.max(0, t - (lastAT ?? t))); lastAT = t;
        for (const o of animals) {
          const ap = apool.get(o.kind);
          if (!ap?.ok()) continue;
          if (o.cross) { stepCrosser(o, dtA, w.carNear); out3[0] = o.x; out3[1] = o.y; out3[2] = o.h; out3[3] = o.v; }
          else if (o.p) { vehicleAt(o, t, out3); out3[3] = Math.abs(o.v); } else { const S = STROLL[o.slot] || STROLL.dog; animalAt(o, t, S[0], S[1], S[2], out3); }
          // turns are smooth (a buffalo turning round at the end of its walk turns standing); standing: a chicken pecks,
          // a buffalo grazes head down; o.pose = what was drawn (tools/regress.py motion3d)
          o.hs = o.hs === undefined ? out3[2] : turnTo(o.hs, out3[2], 2.5 * dtA);
          const still = out3[3] < 0.05;
          const peck = !still ? 0 : o.slot === "chicken" ? Math.max(0, Math.sin(t * 3 + o.ph)) * 0.35 : o.slot === "buffalo" ? 0.12 + 0.05 * Math.sin(t * 0.5 + o.ph) : 0;
          const ps = (o.pose ||= [0, 0, 0, 0]); ps[0] = out3[0]; ps[1] = out3[1]; ps[2] = o.hs; ps[3] = out3[3];
          tmpQ.setFromEuler(aE.set(peck, o.hs + Math.PI / 2, 0));
          tmpM.compose(tmpP.set(out3[0], o.slot === "duck" ? ground0(out3[0], out3[1]) + 0.08 : surface(out3[0], out3[1]) + kitDy(o.kind), -out3[1]), tmpQ, tmpS.set(1, 1, 1)); // (a duck floats on the water)
          ap.put(tmpM);
        }
        for (const p of apool.values()) p.done();
      }
    },
    relife(x, y) { if (apool.size) w.animals = planAnimals(x, y, 41 + w.lifeN); },
    kitLife() {
      for (const kind of Object.keys(ANIM)) if (!apool.has(kind)) { const a = getAsset(kind); if (a) apool.set(kind, pool(a.geometry, a.material, ANIM[kind])); }
      if (apool.size && !w.animals.length) w.animals = planAnimals(pl[0], pl[1], 41);
      for (const o of w.animals) if (!apool.has(o.kind) && needLevel(o.kind, 0)) { const a = getAsset(o.kind); if (a) apool.set(o.kind, pool(a.geometry, a.material, phone ? 8 : 18)); } // (catalog kinds: their packs load on need)
    },
    lifeKinds() { w.animals = []; },
    lifeKindsAfter() { if (!w.animals.length && apool.size) w.animals = planAnimals(pl[0], pl[1], 41); },
    levels: () => w.lifeKinds && w.animals.some((o) => !apool.has(o.kind)),
  };
} });
