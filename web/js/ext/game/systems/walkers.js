// The walkers near the player (world/place.js): back and forth on one sidewalk, a quarter crossing at the zebras (on the
// pedestrian phase where a signal stands, setSignals) and the market crowds; kept apart, round the standing groups
// (setObstacles); within cutR of the player the rigged crowd's (chars.js Crowd, cutCrowd). Near the player the kit's
// walkers by kind, farther the procedural chibi figures (pools, systems/kit.js).
import { CapsuleGeometry, ConeGeometry, MeshLambertMaterial, SphereGeometry } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { zebraSpots, hex3 } from "../geom.js";
import { getAsset, needLevel } from "../assets.js";
import { LOOK } from "../logic.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3, M, merge, tinted } from "../world/materials.js";
import { box } from "../world/meshes.js";
import { HAIR } from "../world/avatar.js";
import { sidewalkWalkers, crossingWalkers, walkAt, separate, onZebra, stepWalker, crossing, stepRound } from "../world/place.js";
import { WALK_V } from "../../../core/util.js";

register("scene", { id: "walkers", order: 950, build(w) {
  const { C, phone, occ, sp, start, crowd, pl, pool, near, carNear, surface, zebraW } = w;
  const LOCAL_W = occ ? 0 : phone ? 80 : 220; // (G1.6: denser near the player)
  const NEAR_W = phone ? 40 : 55; // (the kit's walkers: ~1.3k triangles, a distance cut keeps phones in budget)
  // walkers near the player (world/place.js): back and forth on one sidewalk, and a quarter crossing at the zebras
  // (off the square, relife: the street tiles' streets, zebras and walking room, detail/draw.js foot; their zebras carry
  // their own signal, sig)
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
  // positions of every walker at t, then kept apart (world/place.js separate: a push only where they stay on foot)
  const WP = new Float64Array(crowd.length * 2), WH = new Float64Array(crowd.length), WV = new Float64Array(crowd.length); // (WV: speed, m/s; 0 waiting)
  const onFoot = (x, y) => (fsp.clear(x, y) >= 0.25 || onZebra(spots, x, y)) && !fsp.hit(x, y, 0.3) && !fsp.wet(x, y);
  // zebra crossers step (place.js stepWalker): they leave the kerb on the pedestrian phase where a signal stands
  // (setSignals, from the shared road graph: live.js) and only with no vehicle too close to stop (the shared sim's
  // within 15 m of the zebra; the f(t) ones, which do not yield, within 25 m); on the zebra they are obstacles the sim
  // brakes for (crossers())
  let pedSig = null, lastWT = null, obstacles = [];
  const canGo = (z) => {
    if ((z.sig ? z.sig(Date.now() / 1000) : pedSig?.(z, Date.now() / 1000)) === false) return false;
    if (w.ext?.agents.some((a) => Math.abs(a.x - z.x) < 15 && Math.abs(a.y - z.y) < 15)) return false;
    return !carNear(z.x, z.y, 25);
  };
  function walkPos(t) {
    const dt = Math.min(0.5, Math.max(0, t - (lastWT ?? t))); lastWT = t;
    crowd.forEach((o, i) => { if (o.legs) stepWalker(o, dt, canGo, out3); else walkAt(o, t, out3); WP[2 * i] = out3[0]; WP[2 * i + 1] = out3[1]; WH[i] = out3[2]; WV[i] = out3[3]; });
    w.clearOfCars?.(WP, 0.3, onFoot); // out of the traffic's way first (systems/traffic.js: none is ever inside a vehicle), then apart
    separate(WP, onFoot, 12, WV); // (a standing walker holds its place: the one walking by steps aside)
    if (obstacles.length) stepRound(WP, obstacles, onFoot); // divlife: walkers step round the standing and seated groups (life3d.js setObstacles)
    w.clearOfCars?.(WP, 0.3, onFoot); // (again: a push apart or round a group may put one back inside a vehicle or the player's bicycle)
  }
  const crossers = () => { const r = []; crowd.forEach((o, i) => { if (crossing(o)) r.push({ x: WP[2 * i], y: WP[2 * i + 1], v: 0, r: 0.5 }); }); return r; };
  // walkers: instanced chibi figures (shirt and trousers as paints), some with a nón lá; tapping near one = a local's line
  const walkerGeo = merge([
    [new CapsuleGeometry(0.17, 0.22, 2, 7), "#ffffff", M(0, 0.78, 0, 0, 0, 0, 1, 1, 0.82), 1],
    [box(0.13, 0.5, 0.14), "#ffffff", M(0.08, 0.3, 0), 2], [box(0.13, 0.5, 0.14), "#ffffff", M(-0.08, 0.3, 0), 2],
    [new SphereGeometry(0.25, 9, 7), "#e2b48c", M(0, 1.22, 0)], [new SphereGeometry(0.262, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), HAIR, M(0, 1.24, -0.02, -0.25)],
    [new SphereGeometry(0.035, 6, 5), "#241c18", M(0.09, 1.22, 0.23)], [new SphereGeometry(0.035, 6, 5), "#241c18", M(-0.09, 1.22, 0.23)],
  ]);
  // far: the procedural figures (every fourth with a nón lá); near: the kit's walkers by kind (nón lá, áo dài, áo bà ba…)
  const WALKER_FOOT = 0.05; // m: the procedural figure's soles above its origin (the legs' boxes)
  const body = pool(walkerGeo, tinted(), crowd.length), hats = pool(new ConeGeometry(0.46, 0.28, 14), new MeshLambertMaterial({ color: "#e9d8a6" }), crowd.length, false);
  let WK = ["walker_base", "walker_nonla", "walker_office", "walker_aodai", "walker_base", "walker_school", "walker_aobaba", "walker_nonla", "walker_elderly", "walker_hivis"];
  const wpool = new Map(); // (kitLife())
  let WS = null; // kit walker → its scale (a rigged figure's far LOD at the archetype's height: life3d.js kindsFor)
  const trou = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45"];
  const wpaint = crowd.map((_, i) => [hex3(LOOK.colour[i % LOOK.colour.length]), hex3(trou[(i * 3) % trou.length])]);
  let cutR = 0; // G5d: walkers within cutR of the player are the rigged crowd's (chars.js Crowd); these shrink away there
  /** Where walker i is now (for "talk to a local"). */
  /** A sidewalk walker (where it was last drawn) within r + its body of (x, y) that a step from (fx, fy) comes closer to
   *  (world.js solid: the player never walks through one; one that walks into the player does not trap it). */
  w.walkerAt = (x, y, r, fx = x, fy = y) => {
    const R = r + 0.3;
    for (let i = 0; i < crowd.length; i++) {
      const dx = WP[2 * i] - x, dy = WP[2 * i + 1] - y;
      if (Math.abs(dx) < R && Math.abs(dy) < R && Math.hypot(dx, dy) < R && Math.hypot(dx, dy) < Math.hypot(WP[2 * i] - fx, WP[2 * i + 1] - fy) - 1e-6) return true;
    }
    return false;
  };
  w.walkers = (t) => { walkPos(t); return crowd.map((o, i) => ({ kind: "local", i, x: WP[2 * i], y: WP[2 * i + 1], h: WH[i], v: WV[i] })); };
  Object.assign(w, { crossers, setObstacles: (list) => { obstacles = list || []; }, setSignals: (f) => { pedSig = f; }, cutCrowd: (r) => { cutR = r; } });
  return {
    update(t) {
      body.reset(); hats.reset(); for (const p of wpool.values()) p.reset();
      walkPos(t);
      crowd.forEach((o, i) => {
        out3[0] = WP[2 * i]; out3[1] = WP[2 * i + 1]; out3[2] = WH[i];
        let sc = 1;
        if (cutR) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < cutR * 0.9) return; sc = Math.min(1, (d - cutR * 0.9) / (cutR * 0.1)); }
        // (a step bob only while walking, two a stride: its cadence follows the walker's own speed, as a clip would)
        const g = surface(out3[0], out3[1]), bob = WV[i] > 0.1 ? Math.abs(Math.sin((t * WV[i] * Math.PI) / WALK_V + o.ph)) * 0.06 : 0;
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        const kn = WK[i % WK.length], kp = wpool.get(kn), kit = kp?.ok() && near(out3[0], out3[1], NEAR_W), ks = kit ? sc * (WS?.get(kn) || 1) : sc;
        tmpM.compose(tmpP.set(out3[0], g + bob - (kit ? 0 : WALKER_FOOT) * sc, -out3[1]), tmpQ, tmpS.set(ks, ks, ks)); // (the kit's soles are at 0, the procedural legs end WALKER_FOOT up)
        if (kit) { kp.put(tmpM, wpaint[i]); return; }
        body.put(tmpM, wpaint[i]);
        if (i % 4 === 1) { tmpM.compose(tmpP.set(out3[0], g + bob + (1.42 - WALKER_FOOT) * sc, -out3[1]), tmpQ, tmpS); hats.put(tmpM); }
      });
      body.done(); hats.done(); for (const p of wpool.values()) p.done();
    },
    relife(x, y) {
      const nw = localW(x, y, 29 + w.lifeN * 7);
      for (let k = 0; k < LOCAL_W; k++) crowd[sideAt + k] = nw.length ? { ...nw[k % nw.length], off: nw[k % nw.length].off + 13 * k } : { x: 1e5, y: 1e5, rad: 0, w: 0, a: 0, ph: 0 };
    },
    kitLife() {
      for (const n of WK) if (!wpool.has(n) && needLevel(n, 0)) { const a = getAsset(n); if (a) wpool.set(n, pool(a.geometry, a.material, phone ? 10 : 32)); }
    },
    lifeKinds(k) { const list = k.walkers?.(); if (list?.length) { WK = list; WS = list.scale || null; } }, // (divlife: the catalog's sidewalk kinds for this scene's region, month and hour; WK until then)
    levels: () => WK.some((n) => !wpool.has(n)),
  };
} });
