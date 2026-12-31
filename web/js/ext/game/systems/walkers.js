// The walkers near the player (world/place.js): stateful sidewalk patrol, shopfront browsing, pair chatting, zebra
// crossings (on the pedestrian phase where a signal stands, setSignals), rain sheltering, and market crowds; kept
// apart, round the standing groups (setObstacles); within cutR of the player the rigged crowd's (chars.js Crowd,
// cutCrowd). Beyond cutR, drawn with the MakeHuman low-LOD kit walkers from the entity catalog (W2: setLifeKinds).
import { register } from "../registry.js";
import { zebraSpots, hex3 } from "../geom.js";
import { getAsset, needLevel } from "../assets.js";
import { along, KEEP, LOOK } from "../logic.js";
import { effectiveDensity, buildingShareDensity, crowdTargets, roadLengthM } from "../density.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3 } from "../world/materials.js";
import { sidewalkWalkers, crossingWalkers, separate, onZebra, crossing, blocksZebra, stepRound, stepNpcCrowd, syncWalkerPools, hasWalkerLevels } from "../world/place.js";
import { WALK_V } from "../../../core/util.js";

register("scene", { id: "walkers", order: 950, build(w) {
  const { C, occ, sp, start, crowd, pl, pool, carNear, plannedNear, surface, surfaceOn = surface, zebraW } = w;
  const sidewalkM = 2 * roadLengthM(C.roads || [], 5);
  const popD = w.popRec
    ? effectiveDensity(w.popRec.busiest, w.popRec.around)
    : (w.popDensity ?? buildingShareDensity(w.allB || C.buildings, C.half_m || 1500));
  const targetW = crowdTargets(popD, { sidewalkM }).walkers;
  const LOCAL_W = occ ? 0 : targetW; // (G1.6: denser near the player)
  const sideAt = crowd.length, own = w.zebras?.concat(w.free || []) ?? zebraSpots(C.lines, zebraW);
  let spots = own, fsp = sp;
  const localW = (x, y, seed) => {
    const off = C.half_m && Math.max(Math.abs(x), Math.abs(y)) > C.half_m + 100 && w.far?.foot ? w.far.foot(x, y, 260) : null;
    spots = off ? off.zebras : own; fsp = off ? off.sp : sp;
    const nc = Math.round(LOCAL_W / 4), c = crossingWalkers(spots, fsp, x, y, seed + 1, nc);
    const busy = off ? [] : sidewalkWalkers((C.roads || []).filter((q) => q.measured), fsp, x, y, seed + 2, Math.round(LOCAL_W / 3), 120); // (a street measured from photos has its own crowd)
    return [...c, ...busy, ...sidewalkWalkers(off ? off.rows : C.roads, fsp, x, y, seed, LOCAL_W - c.length - busy.length)];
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
  const asked = new Map(), canGo = (z) => { let g = asked.get(z); if (g === undefined) asked.set(z, (g = lets(z))); return g; }; // (a crossing is asked once a picture, however many wait at it)
  const lets = (z) => {
    if ((z.sig ? z.sig(Date.now() / 1000) : pedSig?.(z, Date.now() / 1000)) === false) return false;
    if (!z.free && w.ext?.agents.some((a) => blocksZebra(z, a))) return false; // (those that stand at their red, or can still stop, give way: live.js obstacles)
    if (z.free) { const T = z.w / 1.2 + 2; if (w.ext?.agents.some((a) => { const dx = z.x - a.x, dy = z.y - a.y, f = dx * Math.cos(a.h) + dy * Math.sin(a.h); return f > -3 && f < 15 + a.v * T && Math.abs(dy * Math.cos(a.h) - dx * Math.sin(a.h)) < z.w; })) return false; } // (nothing painted: those on foot let by whatever would be there before they are across)
    return !(z.free ? carNear : plannedNear)(z.x, z.y, 25);
  };
  const stepCtx = { t: 0, canGo, onFoot, rain: 0, shopAt, clear: (x, y) => fsp.clear(x, y), hold: (x, y) => !!w.railSoon?.(x, y) };

  function walkPos(t) {
    if (simT !== null && Math.abs(t - simT) < 0.008) return false; // (once a frame: features/living.js, live.js and update() ask one after another, a few ms apart by the clock)
    const dt = Math.min(0.5, Math.max(0, t - (lastWT ?? t))); lastWT = t; simT = t;
    stepCtx.t = t;
    stepCtx.rain = w.rainLevel ?? 0;
    asked.clear(); stepNpcCrowd(crowd, dt, stepCtx, WP, WH, WV);
    w.clearOfCars?.(WP, 0.3, onFoot);
    separate(WP, onFoot, 12, WV);
    stepRound(WP, [...obstacles, { x: pl[0], y: pl[1], r: 0.3 }], onFoot); // (and round the player: one walked through him where he had just landed)
    w.clearOfCars?.(WP, 0.3, onFoot);
    roundThings(dt);
    return true;
  }

  /** Beside what stands on the way (trunks, posts, parked vehicles, tables, animals), not through it: the nearest free
   *  spot on foot, one side kept while passing. */
  const things = (k) => !k.startsWith("life:") && !k.startsWith("front:");
  const LP = new Float64Array(crowd.length * 2).fill(1e9), cellsP = new Map();
  const TWO = 0.5; // m between two people: twice their body (r 0.25 below); at 0.40 they stood 10 cm in each other
  const roundThings = (dt) => around(WP, WH, LP, TWO, null, dt);
  function around(WP, WH, LP, gap, skip = null, dt = 0) {
    cellsP.clear(); const ck = (x, y) => Math.floor(x / 2) * 65599 + Math.floor(y / 2);
    const near = (X, Y, i) => { for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const m of cellsP.get(ck(X + u * 2, Y + v * 2)) || []) if (m !== i && Math.hypot(WP[m] - X, WP[m + 1] - Y) < gap) return true; return false; };
    const set = (i) => { LP[i] = WP[i]; LP[i + 1] = WP[i + 1]; const k = ck(WP[i], WP[i + 1]); (cellsP.get(k) || cellsP.set(k, []).get(k)).push(i); }, held = new Set();
    for (let i = 0; i < WP.length; i += 2) if (!skip?.[i >> 1] && WP[i] < 9e4 && Math.hypot(WP[i] - pl[0], WP[i + 1] - pl[1]) <= 150 && w.railSoon?.(WP[i], WP[i + 1]) && Math.hypot(LP[i] - WP[i], LP[i + 1] - WP[i + 1]) < 9 && !w.railSoon(LP[i], LP[i + 1]) && !near(LP[i], LP[i + 1], i)) { WP[i] = LP[i]; WP[i + 1] = LP[i + 1]; set(i); held.add(i); } // (never onto a track a train is announced on: they stand where they are, not round it; first, so that nobody else takes their place)
    const free = (X, Y, i) => { if (near(X, Y, i) || w.lying?.some(([x, y, r]) => Math.hypot(x - X, y - Y) < r + 0.25)) return false; /* (nor over somebody who lies there) */ if ((!w.ride && Math.hypot(X - pl[0], Y - pl[1]) < 0.55) || w.railSoon?.(X, Y)) return false; if (w.ride) { const b = w.ride, c = Math.cos(b.h), s = Math.sin(b.h), dx = X - b.x, dy = Y - b.y; if (Math.abs(dx * c + dy * s) < b.len / 2 + 0.25 && Math.abs(-dx * s + dy * c) < b.w / 2 + 0.25) return false; } return !w.sp?.occ?.hit(X, Y, 0.28, things, 0, true) && !((Math.abs(X) > w.half || Math.abs(Y) > w.half) && w.far?.solid?.(X, Y, 0.28)) && !w.moverAt?.(X, Y, 0.25) && !w.animalAt?.(X, Y, 0.25) && !w.carAt?.(X, Y, 0.25, 1e6, 1e6) && !w.peopleAt?.(X, Y, 0.25, 1e6, 1e6); };
    for (let i = 0; i < WP.length; i += 2) {
      const x = WP[i], y = WP[i + 1]; if (held.has(i) || skip?.[i >> 1] || !(x < 9e4)) continue; if (Math.hypot(x - pl[0], y - pl[1]) > 150) continue;
      if (dt && w.railSoon?.(LP[i], LP[i + 1]) && Math.hypot(LP[i] - x, LP[i + 1] - y) < 9) { // on the track when a train is announced: off it at once, the shortest way, at a brisk walk
        let to = null; const a = LP[i], b = LP[i + 1];
        for (const road of [false, true]) for (let r = 0.5; r < 9 && !to; r += 0.5) for (let k = 0; k < 16 && !to; k++) { const X = a + Math.cos(k * 0.393) * r, Y = b + Math.sin(k * 0.393) * r; if ((road || onFoot(X, Y)) && !w.railSoon(X, Y) && !near(X, Y, i) && !w.sp?.hit?.(X, Y, 0.25)) to = [X, Y, r]; }
        const s = to ? Math.min(1, (1.8 * dt) / to[2]) : 0; if (to && !near(a + (to[0] - a) * s, b + (to[1] - b) * s, i)) { WP[i] = a + (to[0] - a) * s; WP[i + 1] = b + (to[1] - b) * s; WH[i >> 1] = Math.atan2(to[1] - b, to[0] - a); }
        else { WP[i] = a; WP[i + 1] = b; }
      } else if (!free(x, y, i)) {
        const h = WH[i >> 1] + Math.PI / 2; let done = false; const put = (X, Y) => { WP[i] = X; WP[i + 1] = Y; done = true; };
        const was = (LP[i] - x) * Math.cos(h) + (LP[i + 1] - y) * Math.sin(h), side = was < 0 ? -1 : 1, keep = Math.abs(was) > 0.1 && Math.abs(was) < 4 ? 1 : 0; // (the side they are on already: the other one only where it is a metre shorter, or they went to and fro through what they go round)
        for (let q = 0.2; q < 2.3 + keep && !done; q += 0.2) for (const s of [side, -side]) { const r = s === side ? q : q - keep; if (r < 0.1 || r > 2.3) continue; const X = x + Math.cos(h) * r * s, Y = y + Math.sin(h) * r * s; if (onFoot(X, Y) && free(X, Y, i)) { put(X, Y); break; } }
        if (!done && Math.hypot(LP[i] - x, LP[i + 1] - y) < 4 && free(LP[i], LP[i + 1], i)) put(LP[i], LP[i + 1]); // (no way round: they wait where they stood)
        for (const road of [false, true]) for (let r = 0.4; r < 7 && !done; r += 0.4) for (let k = 0; k < 8 && !done; k++) { // (the carriageway last: people walk on the footway)
          const X = x + Math.cos(k * 0.785) * r, Y = y + Math.sin(k * 0.785) * r; if ((road ? !w.sp?.hit?.(X, Y, 0.25) && !fsp.wet(X, Y) : onFoot(X, Y)) && free(X, Y, i)) put(X, Y); }
      }
      set(i);
    }
  }

  /** The same for the people as drawn, after all that moves them (live.js: their own errands, stepping aside): figures m {x, z, yaw}
   *  by walker, down(m): lies or flies, left alone. Remembered as w.drawn: where they really are (world.js bodies). */
  const DP = new Float64Array(crowd.length * 2), DH = new Float64Array(crowd.length), DL = new Float64Array(crowd.length * 2).fill(1e9), off = new Uint8Array(crowd.length);
  w.settle = (L, down) => {
    const D = (w.drawn ||= new Map()); D.clear(); DP.fill(1e5); off.fill(0); for (const [i, m] of L) if (i < crowd.length) { DP[2 * i] = m.x; DP[2 * i + 1] = -m.z; DH[i] = m.yaw - Math.PI / 2; off[i] = down(m) ? 1 : 0; }
    around(DP, DH, DL, TWO, off); for (const [i, m] of L) if (i < crowd.length) { const x = DP[2 * i], y = DP[2 * i + 1]; if (!off[i] && (x !== m.x || y !== -m.z)) { m.x = x; m.z = -y; m.y = surfaceOn(x, y, crowd[i].way || "low"); } D.set(i, [x, y, !!off[i]]); }
  };

  /** The ground under walker i at (x, y), for live.js and update() alike: asked again once they have moved (15 cm where the player is over 60 m away), or after a second (a street tile may have come in). */
  const under = crowd.map(() => ({ x: 1e9, y: 0, way: null, t: 0, z: 0 }));
  w.footOf = (i, x, y) => {
    const f = under[i], way = crowd[i].way || "low", m = Math.abs(x - pl[0]) > 60 || Math.abs(y - pl[1]) > 60 ? 0.15 : 1e-6;
    if (Math.abs(x - f.x) > m || Math.abs(y - f.y) > m || f.way !== way || !(Math.abs(w.nowT - f.t) < 1)) { f.x = x; f.y = y; f.way = way; f.t = w.nowT; f.z = surfaceOn(x, y, way); }
    return f.z;
  };
  /** Who is on a crossing, for the drivers (live.js obstacles): where they are and the 3 m they are about to walk (a driver sees who comes into his way: seen only once in it, he braked at 8 m/s² or went past within a metre). */
  const crossers = () => { const r = []; crowd.forEach((o, i) => { if (!crossing(o)) return; const p = (o.held && w.drawn?.get(i)) || [WP[2 * i], WP[2 * i + 1]]; /* (one knocked down there or on the way back to it: where they really are) */ for (let d = 0; d <= (o.held ? 0 : 3); d += 1.5) r.push({ x: p[0] + Math.cos(WH[i]) * d, y: p[1] + Math.sin(WH[i]) * d, v: 0, r: 0.5, zebra: true /* (waited for, never gone round: core/priority.js) */ }); }); return r; };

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
      const d = w.drawn?.get(i), X = d ? d[0] : WP[2 * i], Y = d ? d[1] : WP[2 * i + 1], dx = X - x, dy = Y - y;
      if (Math.abs(dx) < R && Math.abs(dy) < R && Math.hypot(dx, dy) < R && Math.hypot(dx, dy) < Math.hypot(X - fx, Y - fy) - 1e-6 && (w.here?.(X, Y, crowd[i].way || "low") ?? true)) return true;
    }
    return false;
  };

  w.crowdBodies = ((put, x = 0, y = 0, R = Infinity) => { for (let i = 0; i < crowd.length; i++) if (WP[2 * i] < 9e4) { const d = w.drawn?.get(i), X = d ? d[0] : WP[2 * i], Y = d ? d[1] : WP[2 * i + 1]; if (Math.abs(X - x) >= R || Math.abs(Y - y) >= R) continue; /* (as carBodies: only those round who asks are written out) */ put({ cls: "person", id: `walker${i}`, way: crowd[i].way, get alt() { return surfaceOn(this.x, this.y, crowd[i].way || "low"); }, x: X, y: Y, r: 0.25, z0: 0, z1: d?.[2] ? 0.5 : 1.7, down: !!d?.[2] }); } }); // (as drawn: live.js; down: thrown, a jointed body of the physics)
  w.pace = (i, v, turn) => { const o = crowd[i]; if (o?.p) { o.baseV = v; o.turn = turn; } }; // (live.js: by the figure who walks there; until it is drawn the plan's own)
  const walkerOut = crowd.map((_, i) => ({ kind: "local", i, x: 0, y: 0, h: 0, v: 0, state: "WALK", clip: null }));
  w.walkers = (t) => {
    for (let i = 0; i < crowd.length; i++) if (crowd[i]) crowd[i].held = walkerOut[i].held; // (live.js: whose person is busy elsewhere)
    if (!walkPos(t)) w.clearOfCars?.(WP, 0.3, onFoot);
    for (let i = 0; i < crowd.length; i++) {
      const slot = walkerOut[i], o = crowd[i];
      slot.x = WP[2 * i]; slot.y = WP[2 * i + 1]; slot.h = WH[i]; slot.v = WV[i];
      slot.way = o?.way || "low"; slot.state = o?.state || "WALK"; slot.clip = o?.clip || null;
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
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        const kn = WK[i % WK.length], ownPool = wpool.get(kn), kp = ownPool || fallbackPool;
        if (!kp?.ok()) continue;
        const g = w.footOf(i, out3[0], out3[1]), bob = WV[i] > 0.1 ? Math.abs(Math.sin((t * WV[i] * Math.PI) / WALK_V + o.ph)) * 0.06 : 0;
        const ks = WS?.get(ownPool ? kn : fallbackName) || 1;
        tmpM.compose(tmpP.set(out3[0], g + bob, -out3[1]), tmpQ, tmpS.set(ks, ks, ks));
        kp.put(tmpM, wpaint[i]);
      }
      for (const p of wpool.values()) p.done();
    },
    relife(x, y) {
      const nw = localW(x, y, 29 + w.lifeN * 7); w.lifeDry = !nw.length && LOCAL_W > 0 && Math.max(Math.abs(x), Math.abs(y)) > C.half_m;
      const far = (px, py) => !(Math.hypot(px - x, py - y) < KEEP), q = [0, 0, 0], at = (o) => (o.zebra ? [o.zebra.x, o.zebra.y] : along(o.p, o.off, q)), free = [], here = (k) => !w.lifeNew && !far(WP[(sideAt + k) * 2], WP[(sideAt + k) * 2 + 1]);
      for (let k = 0; k < LOCAL_W; k++) if (!here(k)) free.push(k); const news = free.length < LOCAL_W ? nw.filter((o) => far(...at(o))) : nw; // (nobody near him, or set down here: all are new)
      if (free.length < LOCAL_W) free.forEach((k, i) => { if (i < news.length) crowd[sideAt + k] = news[i]; }); // (more places than newcomers: the others stay where they walk)
      else for (let k = 0; k < LOCAL_W; k++) crowd[sideAt + k] = nw.length ? { ...nw[k % nw.length], off: nw[k % nw.length].off + 13 * k } : { x: 1e5, y: 1e5, rad: 0, w: 0, a: 0, ph: 0 };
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
