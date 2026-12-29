// Life at places in the role-play (core/life.js: the same activities, hours, layouts and seeds as the atlas's figures):
// groups near the player at the scene's parks (OSM polygons), lake shores, markets, pagodas / temples / churches
// (landmarks of kind place_of_worship) and shop fronts (the kit's houses: sidewalk breakfast, coffee, lunch, naps, chess,
// braziers in the northern cold, hammock cafés in the south, offerings on the 1st and 15th…). Each member is a chars.js
// Crowd figure playing the activity's clip (sit on a plastic stool, talk, sell, play, work) or walking its loop; tables,
// stools and stalls are the kit's models (catalog visualOf). Spots are tested against the world's space (no building,
// water or carriageway, and clear of the world's market and landmark walker rings), so nobody stands in a wall, in the
// traffic or in another group (core/life planPlace). The weather (GFS via mode.js applyClock) changes who is out and
// dresses people in ponchos; the hour follows the scene's clock (mode.setHour fixes it). Illustrative (labelled in the
// dialogue and the Map panel notes like the atlas's).
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, BoxGeometry, CylinderGeometry, MeshLambertMaterial } from "../../vendor/three/three.module.js";
import { loadCatalog, visualOf, archetype, pick, query, slotOf, seedOf } from "../../core/entities.js";
import { dayOf, moodOf, regionOf, lifePlace, placeId, densityIndex, landcoverOf, planPlace, sceneAt, memberAt, memberSeed, memberKind, propsOf, ACT } from "../../core/life.js";
import { charIds } from "./chars.js";
import { freshWeather, VN_MS } from "../../core/clock.js";
import { getAsset, needLevel, seedAt, varied } from "./assets.js";
import { byMember } from "./world/cascades.js";

const CHAR = { elder: ["elder"], child: ["child"], vendor: ["vendor", "farmer_f"], office: ["office", "office_f"], student: ["office", "office_f"],
  worker: ["worker"], fisher: ["farmer", "farmer_f"], adult: ["man", "woman", "farmer_f", "aodai"] };
const PONCHO = ["#2e86c1", "#e6b422", "#c0392b", "#1e8449", "#7d3c98"], COAT = ["#3a3f48", "#5b4636", "#2c3a5a"];
const SHIRT = ["#f2efe6", "#26282d", "#2a3650", "#77797c", "#d8cfc0", "#5d7391", "#f5f0e6", "#a3b7c9", "#a9aaa6", "#b9a688", "#6d8f6a", "#c49298", "#7d2b33", "#6b5140", "#2f6db5", "#c0392b", "#3f5746"], TROU = ["#2f3a4f", "#3b4f74", "#24242a", "#6b5a45"]; // (as live.js DEFAULT_PAIRS)
const FREE = { x: 0, y: 0, n: 1, act: "measured", g: 0 }; // (a figure with a place of its own, in no group)
const _c = new Color(), _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(1, 1, 1), UP = new Vector3(0, 1, 0);

const polyArea = (r) => { let a = 0; for (let i = 0; i + 1 < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };
const polyMid = (r) => { let x = 0, y = 0; for (let i = 0; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; } return [x / (r.length / 2), y / (r.length / 2)]; };
function inPoly(r, x, y) {
  let c = false;
  for (let i = 0, j = r.length - 2; i + 1 < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
}

/** The atlas's records of the places in the scene square (data/life_places.json: the atlas's own worship points, parks
 *  and weekly markets, and the communes' density) → {rows(kind), place(row), landAt(x, y)}, or null without them. A
 *  place matched to its record takes the atlas's identity (core/life lifePlace: id, kind, weekday, region, land
 *  cover), so the map and the role-play fill it with the same people. */
export function atlasOf(C, places, vehmix = null) {
  const M = C.map;
  if (!M || !places) return null;
  const mu = M.m_per_unit || 200, h = (C.half_m || 1500) + 50, density = densityIndex(places.density), elev = sceneElev(C), lat = C.origin?.lat ?? 16;
  const rows = (kind, st = 2) => {
    const out = [], f = places[kind] || [];
    for (let k = 0; k + st <= f.length; k += st) {
      const x = (f[k] - M.x) * mu, y = (M.y - f[k + 1]) * mu;
      if (Math.abs(x) < h && Math.abs(y) < h) out.push({ kind, mx: f[k], my: f[k + 1], x, y, wd: st > 2 ? f[k + 2] : undefined });
    }
    return out;
  };
  return { rows, place: (r) => lifePlace(r.kind, r.mx, r.my, { weekday: r.wd, vehmix, lat, elev, density }),
    landAt: (x, y) => landcoverOf(density(M.x + x / mu, M.y - y / mu)) };
}
const nearest = (list, x, y, maxM, used) => { let b = null, bd = maxM; for (const r of list) { const d = Math.hypot(r.x - x, r.y - y); if (d < bd && !used.has(r)) { bd = d; b = r; } } if (b) used.add(b); return b; };
export const WORSHIP_M = 40, MARKET_M = 200; // (a landmark and its atlas record: the same OSM place, ≤ 16 m apart in hn and hcm)

/** The scene's places with daily life: [{id, kind, x, y, r, poly?, region?, landcover?}] (scene metres). A: atlasOf. */
export function scenePlaces(C, A = null) {
  const out = [], used = new Set(), aParks = A?.rows("park") || [];
  (C.parks || []).forEach((r, i) => {
    const a = polyArea(r);
    if (a < 500) return;
    let [x, y] = polyMid(r);
    if (!inPoly(r, x, y)) { // an L-shaped park: the inside point of an 8 × 8 grid over its box nearest the vertex mean
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, best = null;
      for (let k = 0; k + 1 < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]); }
      for (let u = 0.5; u < 8; u++) for (let v = 0.5; v < 8; v++) {
        const gx = x0 + ((x1 - x0) * u) / 8, gy = y0 + ((y1 - y0) * v) / 8;
        if (inPoly(r, gx, gy) && (!best || Math.hypot(gx - x, gy - y) < best[2])) best = [gx, gy, Math.hypot(gx - x, gy - y)];
      }
      if (!best) return;
      [x, y] = best;
    }
    const rad = Math.min(40, Math.max(9, Math.sqrt(a / Math.PI) * 0.8)), at = aParks.find((p) => !used.has(p) && inPoly(r, p.x, p.y)); // (the atlas's park centre inside this polygon)
    if (at) { used.add(at); out.push({ ...A.place(at), x: at.x, y: at.y, r: rad, poly: r }); return; }
    out.push({ id: `${C.id}:park:${i}`, kind: "park", x, y, r: rad, poly: r });
  });
  (C.water || []).forEach((r, i) => { // lake shores: a few spots 7 m out from the water's edge
    if (polyArea(r) < 3000) return;
    const [cx, cy] = polyMid(r), n = r.length / 2, step = Math.max(1, Math.floor(n / 4));
    for (let k = 0; k < n; k += step) {
      const vx = r[2 * k], vy = r[2 * k + 1], L = Math.hypot(vx - cx, vy - cy) || 1;
      out.push({ id: `${C.id}:lake:${i}:${k}`, kind: "lake", x: vx + ((vx - cx) / L) * 9, y: vy + ((vy - cy) / L) * 9, r: 8 });
    }
  });
  const aMk = A?.rows("market", 3) || [], aWs = A ? [...A.rows("pagoda"), ...A.rows("church")] : [];
  (C.markets || []).forEach((m, i) => { const at = nearest(aMk, m.x, m.y, MARKET_M, used); out.push(at ? { ...A.place(at), x: m.x, y: m.y, r: 20 } : { id: `${C.id}:market:${i}`, kind: "market", x: m.x, y: m.y, r: 20 }); });
  for (const at of aMk) if (!used.has(at)) out.push({ ...A.place(at), x: at.x, y: at.y, r: 20 }); // (a weekly market the scene's OSM marketplaces miss: where the atlas has it)
  (C.landmarks || []).forEach((l, i) => {
    if (l.kind !== "place_of_worship") return;
    const at = nearest(aWs, l.x, l.y, WORSHIP_M, used); // (its kind too: the atlas's religion, not the name)
    out.push(at ? { ...A.place(at), x: l.x, y: l.y, r: 14 } : { id: `${C.id}:worship:${i}`, kind: /^Nhà thờ|church|cathedral/i.test(l.name) ? "church" : "pagoda", x: l.x, y: l.y, r: 14 });
  });
  return out;
}

/** The OpenStreetMap schools (schools.json rows, map units) inside the scene square, in scene metres (logic.js toLocal). */
export function schoolPlaces(C, doc, A = null) {
  const out = [], m = C.map?.m_per_unit || 200, h = (C.half_m || 1500) - 20;
  if (!C.map) return out;
  for (const r of doc?.rows || []) {
    const x = (r[0] - C.map.x) * m, y = (C.map.y - r[1]) * m;
    if (Math.abs(x) < h && Math.abs(y) < h) out.push({ ...(A ? A.place({ kind: "school", mx: r[0], my: r[1] }) : { id: placeId("school", r[0], r[1]), kind: "school" }), x, y, r: 14, name: r[2] });
  }
  return out;
}

/** The scene's region and land cover for the catalog (its province's vehmix row; the northern mountains by the scene's
 *  median ground height, ≥ 300 m; a city past 6000 buildings). */
const sceneElev = (C) => { const zs = [...(C.terrain?.z || [])].sort((a, b) => a - b); return zs.length ? zs[zs.length >> 1] : 0; };
function sceneCtx(C, vehmix) {
  return { region: regionOf({ vr: vehmix?.states?.[C.state_abbr] ?? null, lat: C.origin?.lat ?? 16, elev: sceneElev(C) }), landcover: (C.buildings?.length || 0) > 6000 ? "city" : "town" };
}
/** The world's own habitat slots (animals by houses, on water, at the water's edge, on open ground; river boats; near
 *  street trees; the sidewalk crowd) filled with the catalog's kinds for this scene's region, month and hour (spawn.json
 *  slots): world.setLifeKinds's argument. The catalog must be in (loadCatalog). */
export function kindsFor(C, vehmix, ms = Date.now()) { // (ms: the scene's clock, the player's fixed hour when set: mode.setHour)
  const { region, landcover } = sceneCtx(C, vehmix), day = dayOf(ms), ctx = { region, month: day.m, h: day.h, day, landcover };
  const model = (domain, slot, r) => { const sl = slotOf(domain, slot); if (!sl) return undefined; const id = pick(domain, { ...ctx, place: sl.place, prefixes: sl.prefixes, landcover: sl.landcover ?? landcover }, r); return id ? visualOf(id)?.model || null : null; };
  return {
    animal: (slot, r) => { const m = model("animal", slot, r); return m === undefined ? slot : m; },
    vessels: () => (slotOf("vessel", "river") ? [0, 1, 2, 3].map((k) => model("vessel", "river", seedOf(C.id, "boat", k)) || "boat_sampan") : null),
    tree: (k, x, y) => model("flora", "street_tree", seedOf(C.id, "tree", k, Math.round(x / 50), Math.round(y / 50))) || null,
    treeList: () => {
      const sl = slotOf("flora", "street_tree");
      if (!sl) return [];
      return [...new Set(query("flora", { ...ctx, place: sl.place, prefixes: sl.prefixes, landcover: sl.landcover ?? landcover }).map((r) => visualOf(r.id)?.model).filter(Boolean))];
    },
    walkers: () => { // (all 25+ catalog walker_* kinds for this scene's region, month & hour; .scale: lod_k height scale)
      const sl = slotOf("person", "walker");
      if (!sl) return null;
      const scale = new Map(), seen = new Set(), list = [];
      const addModel = (id) => {
        const m = id && visualOf(id)?.model;
        if (!m) return null;
        const lk = archetype(id)?.visual?.scale?.lod_k;
        if (lk) scale.set(m, lk);
        return m;
      };
      // Include every distinct matching walker_* model for this region/hour first, then weighted picks for proportional frequency
      const broad = [
        ...query("person", { ...ctx, place: sl.place, prefixes: sl.prefixes, landcover: sl.landcover ?? landcover }),
        ...query("person", { ...ctx, place: sl.place, prefixes: sl.prefixes, landcover: null }),
        ...query("person", { region, month: day.m, h: 6, place: sl.place, prefixes: sl.prefixes, landcover: null }),
      ];
      for (const r of broad) {
        const m = addModel(r.id);
        if (m && !seen.has(m)) { seen.add(m); list.push(m); }
      }
      for (let k = 0; k < 16; k++) {
        const id = pick("person", { ...ctx, place: sl.place, prefixes: sl.prefixes, landcover: sl.landcover ?? landcover }, seedOf(C.id, "walker", k));
        const m = addModel(id);
        if (m) list.push(m);
      }
      return list.length ? Object.assign(list, { scale }) : null;
    },
  };
}
/** The catalog and the provinces' mixes, fetched once (entry starts this with the scene's data: the build reads the street
 *  trees' kinds, so a crown never swaps its model after the first frame). → vehmix, or null. */
let pre = null;
export const prefetch = () => (pre ||= Promise.all([loadCatalog({ base: new URL("data/catalog/", document.baseURI).href }), fetch(new URL("data/vehmix.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null)]).then(([, v]) => v));

/** createLife({world, C, crowd, vehmix}) → {update(px, py, S), dispose(), stats()} — call update each frame. */
export function createLife({ world, C, crowd, vehmix = null, schools = null, places = null, ms = null }) {
  // the scene's region: its province's (vehmix), the northern mountains by the scene's median ground height (≥ 300 m)
  const { region, landcover } = sceneCtx(C, vehmix);
  const sp = world.space, R = 140, CAP = 150;
  const rings = (world.life?.().crowd || []).filter((o) => o.rad > 0 && !o.p && !o.legs); // the world's walkers circling a market or landmark
  const free = (x, y, r) => sp && sp.clear(x, y) >= 0.8 && !sp.hit(x, y, r + 0.25) && !sp.wet(x, y) && !world.block.hit(x, y, r) && !sp.occ?.hit(x, y, r) && // (world/place.js occupancy: trunks, posts, the shops' bikes, stalls, parked vehicles)
    rings.every((o) => Math.abs(Math.hypot(x - o.x, y - o.y) - o.rad) > 1.2 + r);
  const A = atlasOf(C, places, vehmix); // (places: data/life_places.json; the atlas's identity for the places it knows)
  const fixed = [...scenePlaces(C, A), ...schoolPlaces(C, schools, A)].map((p) => (p.region ? p : { ...p, region, landcover: A?.landAt(p.x, p.y) ?? landcover }));
  let shops = [], shopsAt = null, ready = false, lastAt = -1e9, lastP = [1e9, 1e9];
  const struck = new Set(), plans = new Map(), shown = new Map(); // place id → plan; member key → {m, g, j, p}
  let catP = null; // (a failed load is tried again 3 s later)
  const ensureCat = () => (catP ||= loadCatalog({ base: new URL("data/catalog/", document.baseURI).href }).then((ok) => { ready = ok; if (!ok) setTimeout(() => { catP = null; }, 3000); else worldKinds(); }));
  // the world's own habitat slots (animals by houses, on water, at the water's edge, on open ground; river boats; near
  // street trees) filled with the catalog's kinds for this region, month and hour (spawn.json slots)
  let kindsMs = ms; // (the fixed hour's time; null: now)
  function worldKinds() { world.setLifeKinds?.(kindsFor(C, vehmix, kindsMs ?? Date.now())); }
  ensureCat();
  function nearShops(px, py) { // shop fronts within R: one spot in ~6, 2.6 m out from the front (seeded by the house)
    const out = [];
    for (const o of world.kitHouses || []) {
      if (Math.abs(o.x - px) > R || Math.abs(o.y - py) > R || ((o.k * 2654435761) >>> 0) % 100 >= 16) continue;
      const mx = (o.ax + o.bx) / 2 + Math.sin(o.yaw) * 2.6, my = (o.ay + o.by) / 2 - Math.cos(o.yaw) * 2.6;
      out.push({ id: `${C.id}:shop:${o.k}`, kind: "street", x: mx, y: my, r: 3.5, region });
    }
    return out.slice(0, 14);
  }
  const planOf = (p) => {
    let pl = plans.get(p.id);
    if (!pl) {
      plans.set(p.id, (pl = planPlace(p, (lx, ly, r) => free(p.x + lx, p.y + ly, r) && (!p.poly || inPoly(p.poly, p.x + lx, p.y + ly)))));
      sp?.occ?.set(`life:${p.id}`, pl.groups.filter((q) => !q.loop).map((q) => [p.x + q.x, p.y + q.y, q.ext])); // (its groups' ground: a parked vehicle planned later keeps off it)
    }
    return pl;
  };
  // props: one instanced mesh per kit model (tables, stools, stalls…); a plain box where the model's pack is not in
  const props = new Map();
  const plainMat = new MeshLambertMaterial({ color: "#d8483a" });
  function propMesh(id) {
    let pm = props.get(id);
    if (pm) return pm;
    const name = visualOf(id)?.model, a = name && needLevel(name, 0) && (getAsset(`${name}@1`) || getAsset(name)); // (a pack not in yet starts loading: asked again next rebuild)
    const g = a?.geometry || (id === "prop.street.stool_plastic" ? new CylinderGeometry(0.15, 0.17, 0.27, 8).translate(0, 0.135, 0) : id === "prop.street.table_plastic" ? new BoxGeometry(0.7, 0.45, 0.7).translate(0, 0.225, 0) : null);
    if (!g) return null;
    const mesh = new InstancedMesh(g, a?.material || plainMat, 96);
    mesh.count = 0; byMember(mesh); mesh.castShadow = true;
    world.scene.add(mesh);
    props.set(id, (pm = { mesh, n: 0, kit: !!a }));
    return pm;
  }
  const putProp = (id, x, y, yaw) => {
    const pm = propMesh(id);
    if (!pm || pm.n >= pm.mesh.instanceMatrix.count) return;
    _q.setFromAxisAngle(UP, yaw);
    const c = varied(visualOf(id)?.model || "", seedAt(x, y));
    if (c) pm.mesh.setColorAt(pm.n, _c.setRGB(...c)); // (copies set to differ)
    pm.mesh.setMatrixAt(pm.n++, _m.compose(_p.set(x, world.surface(x, y), -y), _q, _s));
  };

  function rebuild(px, py, ms, mood) {
    if (!shopsAt || Math.hypot(px - shopsAt[0], py - shopsAt[1]) > 60) { shops = nearShops(px, py); shopsAt = [px, py]; }
    const obst = [];
    const day = dayOf(ms), want = new Map(), ctx = { day, mood, month: day.m, h: day.h, landcover }, rigged = new Set(charIds());
    for (const pm of props.values()) if (pm) pm.n = 0;
    const list = [...fixed, ...shops].filter((p) => Math.abs(p.x - px) < R + p.r && Math.abs(p.y - py) < R + p.r)
      .sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
    for (const p of list) {
      const pl = planOf(p);
      for (const g of sceneAt(pl, ms, { day, mood })) {
        if (want.size + g.n > CAP) break;
        const q = g.q, a = ACT[q.act], gx = p.x + q.x, gy = p.y + q.y;
        if (!q.loop) obst.push({ x: gx, y: gy, r: q.ext });
        for (let j = 0; j < g.n; j++) {
          // the member's catalog archetype (core/life memberKind): a rigged character joins the crowd; a kit-only figure
          // (an artisan at work, a lottery seller, an animal) stands as its model
          // (a person who walks — catalog motion.mover "walker" — is always a rigged figure that moves and talks: its own
          // character, else the activity's; only a still scene, an artisan at the wheel, stands as its model)
          const kid = memberKind(pl, q, j, ctx), A = kid && archetype(kid), v = A?.visual;
          if (v && !(v.chars && rigged.has(v.chars)) && v.model && !q.loop && A.motion?.mover !== "walker" && propMesh(kid)) { const o = q.slots[j]; putProp(kid, gx + o.x, gy + o.y, o.face + Math.PI / 2); continue; }
          if (a.who === "animal") continue; // (an animal only as its model: none until its pack is in)
          want.set(`${p.id}|${q.act}|${q.g}|${j}|${kid}`, { p, pl, g, q, a, j, v: v?.chars && rigged.has(v.chars) ? v : null });
        }
        // the group's things: a table and stools, a stall (or the activity's own prop, picked from the catalog) in front
        const pr = propsOf(pl, q, ctx);
        if (a.form === "table" && pr.includes("prop.street.table_plastic")) putProp("prop.street.table_plastic", gx, gy, q.phi);
        if (a.pose === "sit") for (let j = 0; j < g.n; j++) putProp("prop.street.stool_plastic", gx + q.slots[j].x, gy + q.slots[j].y, q.slots[j].face);
        const main = pr.find((id) => id !== "prop.street.table_plastic" && id !== "prop.street.stool_plastic" && !id.startsWith("vessel.") && id !== "prop.stall.ganh_hang_rong");
        if (main && (a.form === "stall" || a.form === "rows" || a.form === "table")) {
          const off = a.form === "table" ? 1.9 : 0;
          putProp(main, gx - Math.sin(q.phi) * off, gy + Math.cos(q.phi) * off, q.phi);
        }
      }
    }
    for (const q of C.measured?.people || []) if (Math.hypot(q.x - px, q.y - py) < 75) want.set(`measured|${q.id}`, { p: { id: "measured", x: q.x, y: q.y }, q: FREE, g: FREE, a: { who: "adult", pose: q.pose }, j: 0, at: q }); // (who sits and stands before the shops of a street measured from photos: measured/semi.js)
    for (const pm of props.values()) if (pm) { pm.mesh.count = pm.n; pm.mesh.instanceMatrix.needsUpdate = true; if (pm.mesh.instanceColor) pm.mesh.instanceColor.needsUpdate = true; }
    world.setObstacles?.(obst); // (the world's sidewalk walkers step round these groups)
    for (const k of struck) want.delete(k); // (knocked down by a vehicle: someone else now, features/living.js)
    for (const [k, s] of shown) if (!want.has(k)) { crowd.remove(s.m); shown.delete(k); }
    for (const [k, w] of want) {
      let s = shown.get(k);
      if (!s) {
        let look; for (let n = 0; n < 9; n++) { // (nobody at one table looks like the next one: another body, else another shirt)
          const sd = ((w.at?.sd ?? memberSeed(w.pl, w.q, w.j)) + n * 0.381) % 1, cs = CHAR[w.a.who] || CHAR.adult, ch = w.v?.chars || cs[Math.floor(sd * cs.length) % cs.length];
          const r2 = (sd * 7.31) % 1, cover = w.a.wx === "cover" || w.a.wx === "trade", own = w.v?.paints?.length ? w.v.paints[Math.floor(sd * w.v.paints.length) % w.v.paints.length] : null;
          const top = mood.rain > 0 && !cover && r2 < mood.raincoat ? PONCHO[Math.floor(r2 * 97) % PONCHO.length] : mood.cold && r2 < 0.7 ? COAT[Math.floor(r2 * 31) % COAT.length] : own?.[0] || SHIRT[Math.floor(sd * 53) % SHIRT.length];
          look = { sd, ch, top, own, r2 }; if (!w.at || ![...shown.values()].some((o) => o.at && Math.hypot(o.at.x - w.at.x, o.at.y - w.at.y) < 5 && (o.top === top || (n < 5 && o.ch === ch)))) break;
        }
        const { sd, ch, top, own, r2 } = look;
        s = { m: crowd.add({ char: ch, paints: [top, own?.[1] || TROU[Math.floor(r2 * 13) % TROU.length]], clip: w.a.pose === "walk" ? null : w.a.pose }), sd, ch, top, baseClip: w.a.pose === "walk" ? null : w.a.pose, ...w };
        shown.set(k, s);
      }
      Object.assign(s, w);
    }
  }
  const P = { x: 0, y: 0, face: 0, v: 0 };
  function place(s, ms) {
    if (s.at) { const { x, y, face } = s.at, m = s.m; m.x = x; m.z = -y; m.y = world.surface(x, y); m.yaw = face + Math.PI / 2; m.speed = 0; return; }
    const { p, q, g, j, m } = s;
    memberAt(q, j, g.n, ms, P); // (core/life: strollers on their loop, the rest milling round their spot)
    const x = p.x + P.x, y = p.y + P.y;
    let face = P.face;
    if (!q.loop && P.v === 0 && g.n >= 2 && s.a?.pose !== "sit") {
      const sd = s.sd ?? 0.5, t = ms / 1000;
      const phase = Math.floor(t / (5 + sd * 4) + sd * 7);
      const talk = (phase + j) % 2 === 0;
      if (s.a?.pose === "idle" || s.a?.pose === "talk") m.clip = talk ? "talk" : (s.baseClip || "idle");
      face += Math.sin(t * (0.45 + sd * 0.25) + j * 1.7) * 0.26;
    }
    m.x = x; m.z = -y; m.y = world.surface(x, y); m.yaw = face + Math.PI / 2; m.speed = P.v;
  }
  return {
    /** Each frame: (re)build the groups once a second or after 15 m, then move the strollers. S: the mode (hour, clock, rainFix). */
    update(px, py, S) {
      if (!ready) ensureCat();
      if (!ready || !sp) return;
      const now = Date.now(), ms = S.hour == null ? now : now - ((now + VN_MS) % 864e5) + S.hour * 3.6e6;
      if (now - lastAt > 1000 || Math.hypot(px - lastP[0], py - lastP[1]) > 15) {
        let w = freshWeather(S.clock?.weather);
        if (S.rainFix != null) w = { t: 27, ws: 0, ...w, mm: S.rainFix > 0 ? 0.2 + 7.8 * S.rainFix : 0 };
        lastAt = now; lastP = [px, py];
        rebuild(px, py, ms, moodOf(w));
      }
      for (const s of shown.values()) place(s, ms);
      const L = [...shown.values()].filter((s) => !s.at), F = L.flatMap((s) => [s.m.x, -s.m.z]); world.stage?.clearOfCars?.(F, 0.22, (x, y) => !world.solidStill(x, y, 0.22)); // (beside a vehicle that stands or comes, not in it)
      L.forEach(({ m }, i) => { if (F[2 * i] !== m.x || F[2 * i + 1] !== -m.z) { m.x = F[2 * i]; m.z = -F[2 * i + 1]; m.y = world.surface(m.x, -m.z); } });
    },
    dispose() {
      world.setObstacles?.(null);
      for (const s of shown.values()) crowd.remove(s.m);
      shown.clear();
      for (const pm of props.values()) if (pm) { pm.mesh.removeFromParent(); if (!pm.kit) pm.mesh.geometry.dispose(); pm.mesh.dispose(); }
      props.clear(); plainMat.dispose();
    },
    /** The biggest group shown now: {x, y, n, act} (scene metres), or null (a camera to frame, the regress shots). */
    focus() {
      const c = new Map();
      for (const s of shown.values()) { const k = `${s.p.id}|${s.q.act}|${s.q.g}`, e = c.get(k) || { x: s.p.x + s.q.x, y: s.p.y + s.q.y, n: 0, act: s.q.act }; e.n++; c.set(k, e); }
      let best = null;
      for (const e of c.values()) if (!best || e.n > best.n) best = e;
      return best;
    },
    /** The hour was fixed (mode.setHour; ms: that time, null: the clock again): the animals, boats and street trees of
     *  that hour (a heron at night, dogs and chickens by day). */
    rekind(ms) { kindsMs = ms; if (ready) worldKinds(); },
    /** A group's member who walks (a stroller on its loop: the static groups' ground is in the occupancy) within r + a
     *  body of (x, y) that a step from (fx, fy) comes closer to (world.js solid: the player never walks through one). */
    /** Where the strollers are now: [[x, y]] (scene metres; regress 210). */
    strollers: () => [...shown.values()].filter((s) => s.q.loop).map((s) => [s.m.x, -s.m.z]),
    /** Everybody shown: who strolls and who sits or stands (world.js bodies). */
    figures: () => [...shown].map(([k, s]) => ({ cls: "person", id: `life:${k}`, char: s.m.char, on: s.q.loop ? null : `${s.p.id}|${s.q.act}|${s.q.g}`, x: s.m.x, y: -s.m.z, r: 0.22, z0: 0, z1: 1.7, alt: s.m.y, still: !s.q.loop })),
    /** Those near(x, y, still: sits or stands) says a vehicle runs into: taken out of their group → [{x, y, yaw, char, paints}]. */
    strike(near) {
      const out = [];
      for (const [k, s] of shown) {
        if (!near(s.m.x, -s.m.z, !s.q.loop)) continue;
        out.push({ x: s.m.x, y: -s.m.z, yaw: s.m.yaw || 0, char: s.m.char, paints: s.m.paints });
        crowd.remove(s.m); shown.delete(k); struck.add(k);
      }
      return out;
    },
    strollerAt(x, y, r, fx = x, fy = y) {
      const R = r + 0.3;
      for (const s of shown.values()) {
        const mx = s.m.x, my = -s.m.z, d = Math.hypot(mx - x, my - y); // (who sits: as near as shoulder to shoulder)
        if (d < (s.q.loop ? R : r + 0.17) && d < Math.hypot(mx - fx, my - fy) - 1e-6) return true;
      }
      return false;
    },
    /** A catalog archetype's body [width, length] (m, its true_m), or null before the catalog is in. */
    trueSize: (id) => { const t = archetype(id)?.visual?.scale?.true_m; return t ? [t[0], t[2]] : null; },
    /** Plans made so far: [[kind, groups placed]] (why a spot stays empty). */
    plans: () => [...plans.values()].map((p) => [p.place.kind, p.groups.length, Math.round(p.place.x), Math.round(p.place.y), p.groups.filter((q) => q.loop).length]),
    stats: () => ({ places: fixed.length + shops.length, members: shown.size, acts: [...new Set([...shown.values()].map((s) => s.q.act))] }),
  };
}
