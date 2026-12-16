// The walkers near the player (world/place.js): stateful sidewalk patrol, shopfront browsing, pair chatting, zebra
// crossings (on the pedestrian phase where a signal stands, setSignals), rain sheltering, and market crowds; kept
// apart, round the standing groups (setObstacles); within cutR of the player the rigged crowd's (chars.js Crowd,
// cutCrowd). Beyond cutR, drawn with the MakeHuman low-LOD kit walkers from the entity catalog (W2: setLifeKinds).
import { register } from "../registry.js";
import { zebraSpots, hex3 } from "../geom.js";
import { getAsset, needLevel } from "../assets.js";
import { LOOK } from "../logic.js";
import { effectiveDensity, buildingShareDensity, crowdTargets, roadLengthM } from "../density.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3 } from "../world/materials.js";
import { sidewalkWalkers, crossingWalkers, separate, onZebra, crossing, stepRound, stepNpcCrowd, syncWalkerPools, hasWalkerLevels } from "../world/place.js";
import { WALK_V } from "../../../core/util.js";

register("scene", { id: "walkers", order: 950, build(w) {
  const { C, occ, sp, start, crowd, pl, pool, carNear, surface, zebraW } = w;
  const sidewalkM = 2 * roadLengthM(C.roads || [], 5);
  const popD = w.popRec
    ? effectiveDensity(w.popRec.busiest, w.popRec.around)
    : (w.popDensity ?? buildingShareDensity(w.allB || C.buildings, C.half_m || 1500));
  const targetW = crowdTargets(popD, { sidewalkM }).walkers;
  const LOCAL_W = occ ? 0 : targetW; // (G1.6: denser near the player)
  const sideAt = crowd.length, own = zebraSpots(C.lines, zebraW);
  let spots = own, fsp = sp;
  const localW = (x, y, seed) => {
    const off = C.half_m && Math.max(Math.abs(x), Math.abs(y)) > C.half_m + 100 && w.far?.foot ? w.far.foot(x, y, 260) : null;
    spots = off ? off.zebras : own; fsp = off ? off.sp : sp;
    const nc = Math.round(LOCAL_W / 4), c = crossingWalkers(spots, fsp, x, y, seed + 1, nc);
    return [...c, ...sidewalkWalkers(off ? off.rows : C.roads, fsp, x, y, seed, LOCAL_W - c.length)];
  };
  const sw = localW(start.x, start.y, 29);
  for (let i = 0; i < LOCAL_W; i++) crowd.push(sw.length ? { ...sw[i % sw.length], off: sw[i % sw.length].off + (i >= sw.length ? 11 * i : 0) } : { x: 1e5, y: 1e5, a: 0, rad: 0, w: 0, ph: 0 });

  const WP = new Float64Array(crowd.length * 2), WH = new Float64Array(crowd.length), WV = new Float64Array(crowd.length);
  const onFoot = (x, y) => (fsp.clear(x, y) >= 0.25 || onZebra(spots, x, y)) && !fsp.hit(x, y, 0.3) && !fsp.wet(x, y);

  // Lazy spatial index over w.kitHouses for shopfront browsing / rain awning shelter (zero per-frame alloc)
  let shopGrid = null, shopSource = null;
  const shopKey = (cx, cy) => cx * 65599 + cy;
  const shopAt = (x, y) => {
    const houses = w.kitHouses;
    if (!houses?.length) return null;
    if (shopSource !== houses) {
      shopSource = houses;
      shopGrid = new Map();
      for (let i = 0; i < houses.length; i++) {
        const h = houses[i];
        const fx = (h.ax + h.bx) * 0.5, fy = (h.ay + h.by) * 0.5;
        const k = shopKey(Math.floor(fx / 16), Math.floor(fy / 16));
        let b = shopGrid.get(k);
        if (!b) shopGrid.set(k, (b = []));
        b.push({ x: fx, y: fy, yaw: h.yaw });
      }
    }
    const ci = Math.floor(x / 16), cj = Math.floor(y / 16);
    let best = null, bd = 36.0; // <= 6.0 m
    for (let gx = ci - 1; gx <= ci + 1; gx++) for (let gy = cj - 1; gy <= cj + 1; gy++) {
      const b = shopGrid.get(shopKey(gx, gy));
      if (!b) continue;
      for (let i = 0; i < b.length; i++) {
        const s = b[i], d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
        if (d2 < bd) { bd = d2; best = s; }
      }
    }
    return best;
  };

  let pedSig = null, lastWT = null, simT = null, obstacles = [];
  const canGo = (z) => {
    if ((z.sig ? z.sig(Date.now() / 1000) : pedSig?.(z, Date.now() / 1000)) === false) return false;
    if (w.ext?.agents.some((a) => Math.abs(a.x - z.x) < 15 && Math.abs(a.y - z.y) < 15)) return false;
    return !carNear(z.x, z.y, 25);
  };
  const stepCtx = { t: 0, canGo, onFoot, rain: 0, shopAt, clear: (x, y) => fsp.clear(x, y) };

  function walkPos(t) {
    if (simT !== null && Math.abs(t - simT) < 1e-6) return false;
    const dt = Math.min(0.5, Math.max(0, t - (lastWT ?? t))); lastWT = t; simT = t;
    stepCtx.t = t;
    stepCtx.rain = w.rainLevel ?? 0;
    stepNpcCrowd(crowd, dt, stepCtx, WP, WH, WV);
    w.clearOfCars?.(WP, 0.3, onFoot);
    separate(WP, onFoot, 12, WV);
    if (obstacles.length) stepRound(WP, obstacles, onFoot);
    w.clearOfCars?.(WP, 0.3, onFoot);
    return true;
  }

  const crossers = () => { const r = []; crowd.forEach((o, i) => { if (crossing(o)) r.push({ x: WP[2 * i], y: WP[2 * i + 1], v: 0, r: 0.5 }); }); return r; };

  // W2 catalog-backed walker archetypes (minimal 1-entry fallback only before setLifeKinds arrives)
  let WK = ["walker_base"];
  let WS = null;
  const wpool = new Map(), req0 = new Set();
  let fallbackPool = null, fallbackName = null;
  const applyKinds = (k) => {
    const list = k?.walkers?.();
    if (list?.length) { WK = list; WS = list.scale || null; }
  };
  if (w.lifeKinds) applyKinds(w.lifeKinds);

  const trou = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45"];
  const wpaint = crowd.map((_, i) => [hex3(LOOK.colour[i % LOOK.colour.length]), hex3(trou[(i * 3) % trou.length])]);
  let cutR = 0;

  w.walkerAt = (x, y, r, fx = x, fy = y) => {
    const R = r + 0.3;
    for (let i = 0; i < crowd.length; i++) {
      const dx = WP[2 * i] - x, dy = WP[2 * i + 1] - y;
      if (Math.abs(dx) < R && Math.abs(dy) < R && Math.hypot(dx, dy) < R && Math.hypot(dx, dy) < Math.hypot(WP[2 * i] - fx, WP[2 * i + 1] - fy) - 1e-6) return true;
    }
    return false;
  };

  const walkerOut = crowd.map((_, i) => ({ kind: "local", i, x: 0, y: 0, h: 0, v: 0, state: "WALK", clip: null }));
  w.walkers = (t) => {
    if (!walkPos(t)) w.clearOfCars?.(WP, 0.3, onFoot);
    for (let i = 0; i < crowd.length; i++) {
      const slot = walkerOut[i], o = crowd[i];
      slot.x = WP[2 * i]; slot.y = WP[2 * i + 1]; slot.h = WH[i]; slot.v = WV[i];
      slot.state = o?.state || "WALK"; slot.clip = o?.clip || null;
    }
    return walkerOut;
  };
  Object.assign(w, { crossers, setObstacles: (list) => { obstacles = list || []; simT = null; }, setSignals: (f) => { pedSig = f; }, cutCrowd: (r) => { cutR = r; } });

  return {
    update(t) {
      for (const p of wpool.values()) p.reset();
      walkPos(t);
      for (let i = 0; i < crowd.length; i++) {
        const o = crowd[i];
        out3[0] = WP[2 * i]; out3[1] = WP[2 * i + 1]; out3[2] = WH[i];
        if (cutR) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < cutR) continue; }
        const g = surface(out3[0], out3[1]), bob = WV[i] > 0.1 ? Math.abs(Math.sin((t * WV[i] * Math.PI) / WALK_V + o.ph)) * 0.06 : 0;
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        const kn = WK[i % WK.length], ownPool = wpool.get(kn), kp = ownPool || fallbackPool;
        if (!kp?.ok()) continue;
        const ks = WS?.get(ownPool ? kn : fallbackName) || 1;
        tmpM.compose(tmpP.set(out3[0], g + bob, -out3[1]), tmpQ, tmpS.set(ks, ks, ks));
        kp.put(tmpM, wpaint[i]);
      }
      for (const p of wpool.values()) p.done();
    },
    relife(x, y) {
      const nw = localW(x, y, 29 + w.lifeN * 7);
      for (let k = 0; k < LOCAL_W; k++) crowd[sideAt + k] = nw.length ? { ...nw[k % nw.length], off: nw[k % nw.length].off + 13 * k } : { x: 1e5, y: 1e5, rad: 0, w: 0, a: 0, ph: 0 };
      simT = null;
    },
    kitLife() {
      syncWalkerPools(WK, wpool, req0, {
        getAsset,
        needLevel,
        pool,
        cap: WK.length > 12 ? 32 : 64,
        onPool: (n, p) => { if (!fallbackPool || n === "walker_base") { fallbackPool = p; fallbackName = n; } },
      });
    },
    lifeKinds(k) { applyKinds(k); },
    levels: () => hasWalkerLevels(WK, wpool, req0, getAsset),
  };
} });
