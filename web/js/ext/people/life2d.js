// Life at places on the atlas (ext/people's "Life at places" switch), loaded on first need (not at startup): the groups
// of core/life.js drawn with ext/people's own figure, rect and glow helpers (H). See index.js for the drawing rules.
import { freshDoc, weatherAt as wxAt, freshWeather, rainLevel } from "../../core/clock.js";
import { dayOf, moodOf, lifePlace, densityIndex, planPlace, sceneAt, memberAt, memberSeed, memberKind, propsOf, ACT, ACTS } from "../../core/life.js";
import { loadCatalog, loadDomain, archetype, visualOf } from "../../core/entities.js";
import { noStacked, habitatOk } from "../../core/rules.js";
import { cityArtAt, CITY_COVER } from "../../render/art/city.js";
import { waterDrawnAt } from "../../render/art/water.js";
import { mapToLonLat } from "../daynight/sun.js";
import { hash, workFrame, smooth, fadeCount, pingPong } from "./plan.js";
import { gaitT } from "../../core/util.js";
import { turn } from "../../app/motion.js";
import { exaggeration, figureRep } from "../../core/scale.js";
import { WILD, houseCells } from "../world/built.js";
import { LOOK_IDS, lookFor } from "../street/mix.js";
export { dayOf };

/** H: {app, w, grid, R, cities, core, parks(), ensureParks, env, person, rect, glow, qp, ground(x, y): a land figure may stand there, now, T, LIFE_K, SOUTH_LAT, M_U, C: colour ids,
 *  v: {ps, px, spr, sprU} (this frame)} → {ensureLife, life(inV, tm), get LP, stats}. */
/** The catalog domains of the street tiles' things the map draws (lamps, poles, signs, …: street()); twofive/bake.js
 *  bakes their models as figures on the size law, mips included. */
export const STREET_DOMAINS = ["prop", "structure"];

export function createLife2D(H) {
  const { app, w, grid, R, cities, core, env, person, rect, glow, qp, now, T, LIFE_K, SOUTH_LAT, M_U } = H;
  const { WARM, HULL, LRED, ORANGE, GOLD, GREY, YEL, BLUE, WHITE } = H.C, AODAI = LOOK_IDS.indexOf("aodai"), V = H.v;
  const ensureParks = H.ensureParks, PK = H.parks;
  // --- life at places (core/life.js: the same activities, hours and placement as the role-play's crowds) ------------------
  // Parks (diversity.json), pagodas, temples and churches (poi worship), beaches, campuses (poi), fishing harbours
  // (flows.json), the sourced weekly markets (livelihood.json) and the city-core sidewalks: dawn exercise, badminton, đá
  // cầu, line dancing, tea in the shade, chess, incense on rằm and mùng 1, Sunday services, unloading the catch, mending
  // nets, fish-sauce yards, swims, Monday flag ceremonies, sidewalk breakfast / coffee / lunch / naps, braziers in the
  // northern cold, hammock cafés in the south, Trung thu lanterns and lion dances, Tết flower stalls, weddings, harvest
  // drying, kites… each by its hours, the day (weekend, lunar calendar, festivals), the place's region and the live
  // weather. A drawn figure stands for figureRep of the people (core/scale.js: its exaggeration over true size to 0.75),
  // so a group of n shows every S-th member (S: rep rounded to a power of two, so zooming in only adds) and a group
  // smaller than S shows by a fixed draw of n / S: a school gate at TP.HCM's zoom 14 is a few figures, not a ring of
  // thirty a block wide (owner 2026-12-03: "people like a dense swarm of ants among the houses"). The place's layout is
  // drawn at kp = k1 / sqrt(rep) map units a metre, between true size and the figures' scale: the kept members of a
  // ring stay apart, and the place stays a few figures wide round its own point instead of spreading over blocks and
  // rivers (a 20 m schoolyard drawn at the figures' 134× stood on the Sài Gòn river). No figure stands on drawn water
  // (index.js ground: the sea and the river ribbons, but a bridge) or on another drawn figure of the place; the
  // shared declutter hides a figure under an icon or label. Evening strollers and street food stay nightLife's.
  let LP = null, lpLoading = null, VM = null;
  const SKIP2D = new Set(["stroll", "streetfood"]); // (drawn by nightLife: one owner each)
  const MARKET2D = new Set(["weekly", "flowers", "lanternstall", "liondance"]); // (a marketplace's daily crowd is markets()'s)
  // Life at a place by the people who live round it (owner: Côn Đảo, ~10k residents on a ~76 km² island, showed
  // hundreds of figures at its beaches, school and harbour): the nearest commune's density (communes.json, the 2025
  // official population and area, as copied to life_places.json) over POP_REF, square-rooted, is both the share of the place's groups drawn and how
  // much of each; a city commune (POP_REF a km² or more) keeps every group whole. No commune data: everything.
  const POP_REF = 2000; // people a km²
  let densAt = null; // (core/life densityIndex over data/life_places.json: the same density, and land cover, as the role-play's)
  const popK = (x, y) => { const d = densAt?.(x, y); return d == null ? 1 : Math.min(1, Math.sqrt(d / POP_REF)); };
  let had = null; // (covered: what was in, below; nothing loads again until the map is back)
  const ensureLife = () => had ? Promise.resolve() : (lpLoading ||= Promise.all([...["poi", "flows", "livelihood", "vehmix", "schools", "life_places"].map((n) => app.loadData(n).catch(() => null)), ensureParks(), loadCatalog()]).then(([P, Fl, Lv, vm, Sc, LP0, , cat]) => {
    if (had) { lpLoading = null; return; } // (covered meanwhile)
    if ((!P || !cat) && !navigator.onLine) { addEventListener("online", () => { lpLoading = null; }, { once: true }); return; }
    VM = vm;
    densAt = LP0 ? densityIndex(LP0.density) : null;
    const L0 = [], add = (x, y, kind, name, o = {}) => { if (x != null) L0.push({ x, y, kind, name: name || "", ...o }); };
    const chr = (P?.religions || []).indexOf("christian");
    for (const r of P?.points?.worship || []) add(r[0], r[1], r[4] === chr ? "church" : "pagoda", r[2]);
    for (const r of P?.points?.beach || []) add(r[0], r[1], "beach", r[2], { coast: true });
    for (const r of P?.points?.university || []) add(r[0], r[1], "campus", r[2]);
    for (const r of Sc?.rows || []) add(r[0], r[1], "school", r[2]); // (schools.json: OpenStreetMap amenity=school)
    for (const h of Fl?.fishing || []) add(h.x, h.y, "harbour", h.name, { coast: true });
    for (const m of Lv?.markets || []) if (m.days?.length && m.at) add(m.at.x, m.at.y, "market", (document.documentElement.lang === "en" ? m.en : m.vi), { weekday: m.days[0] % 7 });
    for (let k = 0; k < (PK()?.n || 0); k++) add(PK().x[k], PK().y[k], "park", PK().name[k]);
    for (let k = 0; k < (core?.n || 0); k++) add(core.x[k] + 0.3 * R, core.y[k] - 0.25 * R, "street", cities[core.city[k]]?.name);
    LP = L0.map((o, i) => {
      const [lon, lat] = mapToLonLat(o.x, o.y), c = grid.cellAt(o.x, o.y);
      return { ...o, i, lon, lat, rank: hash(i, 501), plan: null, key: -1, sc: null,
        place: lifePlace(o.kind, o.x, o.y, { weekday: o.weekday, vehmix: vm, lat, elev: c >= 0 ? w.raw.elev?.[c] ?? 0 : 0, coast: !!o.coast, density: densAt }) }; // (core/life: the role-play gives this place the same id, region and land cover)
    }).sort((a, b) => a.rank - b.rank); // (a stable order: a wide view keeps the same places under the cap)
    LP.forEach((o, i) => { o.i = i; });
    app.requestDraw();
  }));
 // hit kind of a life figure (ref = place × 64 + activity)
  const LIFE_CAP = 60;
  let lifeN = 0; const lifeActs = new Set(); // (app.people.state.life: what the last frame drew)
  const SP = { x: 0, y: 0, face: 0 };
  function lookOf(who, r1, r2, x, y, o) {
    const e = env(x, y, o.lat < SOUTH_LAT, o.place.region === "highlands", o.kind === "street");
    if (who === "child") return lookFor("commute", r1 * 0.3, r2, e); // (a school look, or a raincoat)
    if (who === "elder") return lookFor("exercise", r1, r2, e);
    if (who === "office" || who === "student") return rainLevel(e.rain) > 0 && r2 < 0.85 ? LOOK_IDS.indexOf("rain") : LOOK_IDS.indexOf(r1 < 0.2 && T.day?.tet ? "aodai" : "office");
    if (who === "worker") return LOOK_IDS.indexOf("worker");
    if (T.day?.tet && r1 < 0.35 && !(rainLevel(e.rain) > 0)) return AODAI; // (áo dài on the first days of Tết, illustrative)
    return lookFor(who === "adult" && o.kind !== "market" ? "commute" : "market", who === "adult" ? 0.4 + r1 * 0.6 : r1, r2, e);
  }
  function life(inV, tm) {
    const ms = now(), mk = Math.floor(ms / 6e4), doc = freshDoc(app.atmos?.doc);
    const k1 = V.ps * M_U; // one metre at the figures' scale (map units)
    const rp = figureRep(exaggeration(R / V.px)), S = 2 ** Math.max(0, Math.round(Math.log2(rp))), kp = k1 / Math.sqrt(rp);
    const dry = H.ground, gap2 = (0.6 * k1) ** 2, put = [];
    const free = (x, y) => { for (let i = 0; i < put.length; i += 2) if ((put[i] - x) ** 2 + (put[i + 1] - y) ** 2 < gap2) return false; put.push(x, y); return true; };
    let shownP = 0;
    lifeN = 0; lifeActs.clear();
    for (const o of LP) {
      if (shownP >= LIFE_CAP) break;
      if (!inV(o.x, o.y)) continue;
      shownP++;
      put.length = 0;
      if (o.key !== mk) { // once a simulated minute: the scene (and this place's weather)
        o.key = mk;
        o.plan ||= planPlace(o.place);
        const mood = moodOf(freshWeather(wxAt(doc, o.lon, o.lat, ms)));
        o.sc = sceneAt(o.plan, ms, { day: T.day, mood });
        o.ctx = { day: T.day, mood, month: T.day?.m, h: T.day?.h }; // (the catalog picks of this minute: core/life memberKind / propsOf)
        o.kc = new Map(); // (those picks, made once a minute: a catalog query per figure per frame cost ~3 ms)
      }
      for (const g of o.sc) {
        if (SKIP2D.has(g.act) || (o.kind === "market" && !MARKET2D.has(g.act))) continue;
        const q = g.q, a = ACT[q.act], ai = ACTS.indexOf(a), ref = o.i * 64 + ai, al = g.alpha;
        // (by the people living there: a fixed share of the groups, each that much smaller, popK)
        const pk = (o.pk ??= popK(o.x, o.y));
        if (pk < 1 && hash(ref, q.g + 907) >= pk) continue;
        const gn = pk < 1 ? Math.max(1, Math.round(g.n * pk)) : g.n;
        if (gn < S && hash(ref, q.g + 911) >= gn / S) continue; // (a group smaller than one figure's share: by a fixed draw)
        const gx = o.x + q.x * kp, gy = o.y - q.y * kp;
        if (!dry(gx, gy)) continue; // (its spot on drawn water: the group is left out, its things too)
        lifeN += Math.ceil(gn / S); lifeActs.add(g.act);
        const ps0 = (j) => memberAt(q, j, gn, ms, SP); // (strollers on their loop, the rest milling round their spot)
        // the group's things under the people: a table, a stall, a mat, a brazier, incense, a boat at the quay
        const f = a.form;
        if (f === "table") { rect(gx - 0.45 * k1, gy - 0.35 * k1, 0.9 * k1, 0.7 * k1, WARM, al); }
        let pm = null;
        if (V.spr && (f === "stall" || f === "table")) {
          const ck = `p${q.act}|${q.g}`;
          pm = o.kc.get(ck);
          if (pm === undefined) o.kc.set(ck, (pm = propsOf(o.plan, q, o.ctx).map((id) => visualOf(id)?.model).find((m) => m && !/table_plastic|stool_plastic/.test(m)) || null));
        }
        if (pm) qp(`kit:${pm}`, 0, Math.cos(q.phi), -Math.sin(q.phi), NaN, gx - Math.sin(q.phi) * (f === "table" ? 1.9 : 0) * k1, gy - Math.cos(q.phi) * (f === "table" ? 1.9 : 0) * k1, k1, al * V.sprU);
        else if (f === "stall") { if (V.spr) qp("stall", 0, 0, 1, NaN, gx, gy + 0.3 * k1, k1, al * V.sprU); else rect(gx - 0.9 * k1, gy - 0.4 * k1, 1.8 * k1, 0.8 * k1, q.act === "flowers" ? LRED : q.act === "lanternstall" ? ORANGE : HULL, al); }
        if (q.act === "drying") rect(gx - 2.4 * k1, gy - 1.2 * k1, 4.8 * k1, 2.4 * k1, o.place.region === "highlands" ? HULL : GOLD, 0.85 * al);
        if (q.act === "brazier" || q.act === "votive") { glow(gx, gy, 2.2 * k1, 0.6 * al); rect(gx - 0.2 * k1, gy - 0.2 * k1, 0.4 * k1, 0.4 * k1, ORANGE, al); }
        if (q.act === "incense" || q.act === "offering") { const sx = gx + Math.cos(q.phi) * 1.2 * k1, sy = gy - Math.sin(q.phi) * 1.2 * k1; for (let s2 = 0; s2 < 3; s2++) { const u = (tm * 0.25 + s2 / 3) % 1; rect(sx + Math.sin(tm + s2) * 0.15 * k1, sy - u * 2 * k1, V.px * 1.2, V.px * 1.2, GREY, al * (1 - u) * 0.8); } glow(sx, sy, k1, 0.3 * al); }
        for (let j = 0; j < gn; j += S) {
          const m = ps0(j), x = o.x + m.x * kp, y = o.y - m.y * kp, fx = Math.cos(m.face), fy = -Math.sin(m.face);
          if (!dry(x, y + V.ps * 0.9) || !free(x, y)) continue;
          const sd = memberSeed(o.plan, q, j), ck = `${q.act}|${q.g}|${j}`;
          let ka = null;
          if (V.spr) { ka = o.kc.get(ck); if (ka === undefined) o.kc.set(ck, (ka = archetype(memberKind(o.plan, q, j, o.ctx)) || null)); }
          const kv = ka?.visual;
          if (kv?.lod_far ?? kv?.model) { // the catalog archetype's own model (the 2.5D layer draws it at the figures' scale; a rigged figure's far LOD)
            if (ka.domain === "vessel" && !waterDrawnAt(w, x, y, 1 / V.px, 2 * V.px)) continue; // (a boat only on water the map draws)
            qp(`kit:${kv.lod_far ?? kv.model}`, 0, fx, fy, m.v ? gaitT((m.v * ms) / 1000) : NaN, x, y + V.ps * 0.9, k1 * (kv.scale?.lod_k || 1), al * V.sprU); // (walking: its gait clock by the ground covered; a far LOD at the figure's height)
            H.hit(x, y, LIFE_K, ref);
            continue;
          }
          if (kv?.chars) { // a rigged figure without a kit far LOD: its baked sprite
            qp(`char:${kv.chars}`, 0, fx, fy, m.v ? gaitT((m.v * ms) / 1000) : NaN, x, y + V.ps * 0.9, k1, al * V.sprU);
            H.hit(x, y, LIFE_K, ref);
            continue;
          }
          if (a.who === "animal") continue; // (an animal only as its model)
          const lk = lookOf(a.who, sd, (sd * 7.31) % 1, x, y, o);
          const pose = a.pose === "farm" ? "plant" : null;
          person(x, y, lk, sd, al, LIFE_K, ref, true, fx, fy, m.v ? (m.v * ms / 1000) * k1 : NaN, pose, pose ? workFrame(tm, sd) : 0); // (gd: ground walked round the loop, the gait clock: core/util.js gaitT)
          if (q.act === "lanterns" || (q.act === "liondance" && j === 0)) { glow(x, y - 0.9 * k1, 0.9 * k1, 0.5 * al); rect(x + 0.25 * k1, y - 0.95 * k1, 0.3 * k1, 0.35 * k1, j % 3 ? LRED : YEL, al); }
        }
        // the play: a shuttlecock over the net or round the ring, a kite on its string
        if ((q.act === "badminton" || q.act === "volley") && gn >= 2 && S === 1) { // (the play between two drawn players)
          const u = (tm * 0.6 + q.rank * 3) % 2, p = u < 1 ? u : 2 - u, A0 = q.slots[0], B0 = q.slots[1];
          const sx = A0.x + (B0.x - A0.x) * p, sy = A0.y + (B0.y - A0.y) * p;
          rect(o.x + (q.x + sx) * kp, o.y - (q.y + sy) * kp - (1.6 + 2.2 * Math.sin(p * Math.PI)) * k1, V.px * 1.6, V.px * 1.6, WHITE, al);
        } else if (q.act === "dacau" && gn && S === 1) {
          const u = tm * 0.9 + q.rank * 9, j0 = Math.floor(u) % gn, j1 = (j0 + 2) % gn, p = u % 1, A0 = q.slots[j0], B0 = q.slots[j1];
          rect(o.x + (q.x + A0.x + (B0.x - A0.x) * p) * kp, o.y - (q.y + A0.y + (B0.y - A0.y) * p) * kp - (0.6 + 1.6 * Math.sin(p * Math.PI)) * k1, V.px * 1.6, V.px * 1.6, WHITE, al);
        } else if (q.act === "kites") {
          const kx = gx + (3 + Math.sin(tm * 0.7 + q.rank * 5)) * k1, ky = gy - (7 + Math.cos(tm * 0.5) ) * k1;
          rect(kx - 0.4 * k1, ky - 0.4 * k1, 0.8 * k1, 0.8 * k1, [LRED, YEL, BLUE][Math.floor(q.rank * 3)], al);
        }
      }
    }
  }

  // --- the country's regional life (divworld): the role-play's own plan (game/countrylife.js planTile / planSea, the same
  // catalog kinds, places and times) drawn as the 2.5D layer's kit models at street zoom: regional houses, herds and
  // herders, farmers, yard animals, birds, wildlife at its places, ponds, stalls, boats on the rivers and the sea. The
  // crops are the fields layer's (the rice stage's colours); the trees are the nature layer's. A plan per z9 country
  // tile (the whole tile, keyed by the tile and a 10-minute bucket only, never by the view: the same set through a
  // gesture), its items in a fixed priority (a hash of their spot); the first C_CAP visible by that priority are drawn,
  // one thing a spot (core/rules.js noStacked), about one a drawn footprint (C_FOOT). Lazy (its chunk, the catalog).
  let CC = null, ccP = null;
  const plans = new Map(); // "x/y/bucket" → [[model, x, y, dx, dy, s, pr]…] by priority, or null while it plans
  // C_HOME residents a mapped house (Vietnam's census 2019: 3.5 a household; ponytail: one figure for every house type, a
  // per-region household size when the census table is in the plan's env), C_OUT of them outdoors at once
  const C_HOME = 3.5, C_OUT = 0.15, LIVING = /^(person|animal)$/;
  const C_CAP = 700, C_TILES = 6, PLANS_KEPT = 12, C_FOOT = 4, F_PX = 14, TRUE_SIZE = new Set(["building", "structure"]), C_DRAW = /^(building|animal|person|vessel|structure|prop)\./;
  let planning = false; // (one tile's plan at a time: a pan over the region view ran several in one go and dropped frames)
  function planOf(tx, ty, bucket) {
    const key = `${tx}/${ty}/${bucket}`;
    if (plans.has(key)) return plans.get(key);
    if (planning) return null;
    planning = true;
    plans.set(key, null);
    while (plans.size > PLANS_KEPT) plans.delete(plans.keys().next().value);
    CC.K.getTile(9, tx, ty).then(async (t) => {
      if (had) { plans.delete(key); return; } // (covered meanwhile)
      if (!t) { plans.set(key, []); return; }
      const s9 = CC.K.side(9), x0 = tx * s9, y0 = ty * s9, M = CC.K.M_PER_UNIT, ms = bucket * 6e5, items = [];
      const plan = CC.CL.planSteps(t, CC.env, { ms, near: [x0 + s9 / 2, y0 + s9 / 2], radius: s9 * M });
      let P = plan.next(); // (some 6 ms a task, then its sorting)
      for (let t0 = performance.now(); !P.done; P = plan.next()) if (performance.now() - t0 > 6) { await turn(); if (had) { plans.delete(key); return; } t0 = performance.now(); }
      P = P.value; await turn();
      if (had) { plans.delete(key); return; }
      for (const it of P.items) {
        const mx = x0 + it.x / M, my = y0 + it.y / M; // (on a hex the map draws as a city: only kinds that live in a city, core/rules.js habitatOk)
        if (!C_DRAW.test(it.id) || (cityArtAt(w, mx, my) && habitatOk({ id: it.id, cover: CITY_COVER }))) continue;
        const dom = it.id.split(".")[0], tm = TRUE_SIZE.has(dom) ? archetype(it.id)?.visual?.scale?.true_m : null;
        // (a building or a structure keeps its true height on the map, hu map units: never on the figures' size law)
        items.push(Object.assign([it.model, mx, my, Math.sin(it.yaw), Math.cos(it.yaw), it.s?.[0] ?? 1, dom], tm ? { hu: (tm[1] * (it.s?.[1] ?? it.s?.[0] ?? 1)) / M } : {}));
      }
      const cell = s9 / t.G, waterAt = (mx, my) => { const i = Math.floor((mx - x0) / cell), j = Math.floor((my - y0) / cell); return i >= 0 && j >= 0 && i < t.G && j < t.G && (t.cls[j * t.G + i] === 0 || t.cls[j * t.G + i] === 1); };
      for (const b of CC.CL.planSea(CC.env, x0 + s9 / 2, y0 + s9 / 2, ms, { waterAt, range: s9 / 2 })) if (waterAt(b.mx, b.my)) items.push([b.model, b.mx, b.my, Math.sin(b.yaw), Math.cos(b.yaw), 1, "vessel"]);
      // nobody in the woods or on the water but by a house (as w.lived), before the shares below are counted: the plan has
      // most of a hill town's farmers in the forest (nine in ten at Quy Nhơn), so they go to its tile's fields and house
      // cells; the herds there are left out
      const G = t.G, near = houseCells(t.houses, G), at = (v) => Math.min(G - 1, Math.max(0, Math.floor(v / cell))), open = [], living = items.filter((q) => LIVING.test(q[6])).length;
      t.cls.forEach((c, k) => { if (c === 2 || c === 3 || near[k]) open.push(k); });
      for (let k = items.length; k--;) {
        const q = items[k], c = at(q[2] - y0) * G + at(q[1] - x0);
        if (!LIVING.test(q[6]) || !WILD.has(t.cls[c]) || near[c]) continue;
        if (q[6] !== "person" || !open.length) { items.splice(k, 1); continue; }
        const o = open.splice(Math.floor(hash(k, tx * 31 + ty) * open.length), 1)[0]; // (one a cell: a scene, not a swarm)
        q[1] = x0 + ((o % G) + hash(k, 501)) * cell; q[2] = y0 + (Math.floor(o / G) + hash(k, 502)) * cell;
      }
      // one thing a spot (2 m): the later of two in one group goes
      const drop = new Set(noStacked(items.map((q) => ({ x: q[1] * M, y: q[2] * M, g: q[6] })), 2).map((v) => v.b));
      const kept = items.filter((_, k) => !drop.has(k)).map((q) => (q.push(CC.CL.hash(Math.round(q[1] * M), Math.round(q[2] * M), 13, 0)), q));
      kept.sort((a, b) => a[7] - b[7]);
      kept.dens = kept.length / Math.min(s9 * s9, Math.PI * ((CC.CL.LIFE_R?.desk ?? CC.CL.LIFE_R) / M) ** 2); // (figures per map unit² over the life disc)
      // the tile's people and animals outdoors by its residents: its mapped houses × C_HOME, C_OUT of them out (no
      // house mapped: a hamlet's 100, not a crowd: Hải Hậu had 200 in the fields)
      const nh = t.houses?.x?.length || 0;
      kept.out = (nh || 100) * C_HOME * C_OUT;
      kept.living = living; // (the plan's, with those left out: fewer places to stand, fewer people, not the same crowd closer)
      plans.set(key, kept);
    }).catch(() => plans.set(key, [])).finally(() => { planning = false; app.requestDraw?.(); }); // (asked again at the next bucket, not every frame)
    return null;
  }
  const loadCC = () => (ccP ||= Promise.all([import("../game/countrylife.js"), import("../game/country.js"), fetch(new URL("assets/game/kit.json", document.baseURI)).then((r) => r.json())])
    .then(async ([CL, K, kit]) => { if (had) { ccP = null; return; } const env = await CL.loadEnv({ base: new URL("data/", document.baseURI).href, kit }); if (had) { ccP = null; return; } CC = { CL, K, env }; }).catch(() => { ccP = null; })); // (covered meanwhile: nothing kept, nothing planned)
  function country(v, inV) {
    if (had) return;
    loadCC();
    if (!CC) return;
    const s9 = CC.K.side(9), bucket = Math.floor(now() / 6e5), k1 = V.ps * M_U, vis = [];
    // the C_TILES tiles nearest the view's centre (fewer than the plans kept: a pending one is never evicted and asked again),
    // drawn as the C_TILES nearest whose plan is in: while a tile that came nearer through a pan plans, the one it
    // displaced stays drawn (none planned ahead: 9 plans at once on a phone's first map frames raised the from-map
    // memory peak by ~30-70 MB on CI, batch J) (loop 2D r7: a mouse drag at s 10 over Hà Nội hid a third of the country's figures until the
    // new tiles' plans arrived, then they came back)
    const cx = (v.x0 + v.x1) / 2 / s9 - 0.5, cy = (v.y0 + v.y1) / 2 / s9 - 0.5, tiles = [];
    for (let ty = Math.floor(v.y0 / s9); ty <= Math.floor(v.y1 / s9); ty++) for (let tx = Math.floor(v.x0 / s9); tx <= Math.floor(v.x1 / s9); tx++) tiles.push([tx, ty, (tx - cx) ** 2 + (ty - cy) ** 2]);
    tiles.sort((a, b) => a[2] - b[2]).forEach(([tx, ty], k) => { if (vis.length >= C_TILES) return; const p = k < C_TILES ? planOf(tx, ty, bucket) : plans.get(`${tx}/${ty}/${bucket}`); if (p) vis.push(p); });
    // the first C_CAP visible by their fixed priority, over every tile in view (a k-way walk of the sorted plans)
    // thinned to about one figure a drawn footprint (C_FOOT m at the figures' scale, at least F_PX css px: the law keeps a
  // figure about a storey of the city art tall, a few px far out, and a footprint of that size let a tile pile ~70
  // specks into one 32 px cell at Vinh, s 3.2): each tile keeps the items whose fixed
    // priority is under its share, so zooming in only adds figures (no swaps, no sizes jumping) and from the region zoom
    // on a tile's whole 3 km life disc of herds and ponds no longer piles into one grey blob
    const foot = Math.max(C_FOOT * k1, F_PX * V.px), at = vis.map(() => 0), keep = vis.map((p) => Math.min(1, 1 / ((p.dens || 0) * foot ** 2)));
    // people and animals by the tile's residents outdoors, a drawn figure standing for rep of them: how much bigger than
    // true the size law draws a figure, to the 0.75 power (core/scale.js figureRep: 1 at true size), so a sparse island's
    // few thousand people read as a few dozen figures, not a crowd on every footprint (loop 2D: Côn Đảo, ~10k residents,
    // 300+ figures in view), while a city stays at one a footprint; a closer zoom only adds (rep falls)
    const rep = figureRep(k1 * CC.K.M_PER_UNIT), keepL = vis.map((p) => Math.min(1, p.out / rep / Math.max(1, p.living)));
    for (let n = 0; n < C_CAP;) {
      let best = -1;
      for (let i = 0; i < vis.length; i++) { while (at[i] < vis[i].length && !inV(vis[i][at[i]][1], vis[i][at[i]][2])) at[i]++; if (at[i] < vis[i].length && vis[i][at[i]][7] < keep[i] && (best < 0 || vis[i][at[i]][7] < vis[best][at[best]][7])) best = i; }
      if (best < 0) break;
      const it = vis[best][at[best]++], [model, x, y, dx, dy, s, dom] = it;
      if (it[7] >= keepL[best] && LIVING.test(dom)) continue;
      if (dom === "vessel" && !waterDrawnAt(w, x, y, 1 / V.px, 2 * V.px)) continue; // (a boat only on water the map draws: the 3D tile's canals are not all drawn in 2D)
      if (it.hu !== undefined) { if (it.hu / V.px >= S_PX) { qp(`kith:${model}`, 0, dx, dy, NaN, x, y, it.hu, V.sprU); n++; } continue; } // (true size; under S_PX tall: not drawn)
      qp(`kit:${model}`, 0, dx, dy, NaN, x, y, k1 * s, V.sprU); n++;
    }
  }

  // --- the street tiles' mapped things (osmfull): lamps, poles, signals, stops, shelters, benches, hydrants, shop signs …
  // of the role-play's street tiles (game/detail/tiles.js getTile: the full-tag store's things, measured), each its
  // catalog archetype's model through the 2.5D layer's kit seam, once the model is S_PX tall on screen; trees stay the
  // nature layer's. Lazy (the tiles' chunk).
  // Street zoom only (S_RPX: where the streets layer shows): from the region zoom on, the things of a few tiles piled into
  // the map's middle as figures hundreds of px wide (loop 2D, owner 2026-12-01). The tiles in view (the S_TILES nearest
  // the centre that meet it, in a fixed order), each read once and kept while near (tilePts); a tile out of view is not
  // drawn. A structure (a kiosk, a shelter, a tower) is drawn at its true size (sheet kith: unit "h", its height on the map),
  // never on the figures' size law (a building is never bigger than it is); props (lamps, signs, benches) are figures
  // on the law, thinned to about one a drawn footprint by a fixed priority (monotone in zoom).
  let SD = null, sdP = null;
  const S_RPX = 110, S_CAP = 600, S_PX = 4, S_TILES = 36, S_DRAW = new RegExp(`^(${STREET_DOMAINS.join("|")})\\.`), tilePts = new Map();
  function ptsOf(q) {
    const k = `${q.x}/${q.y}`;
    if (tilePts.has(k)) { const p = tilePts.get(k); tilePts.delete(k); tilePts.set(k, p); return p; } // (most recent last)
    tilePts.set(k, null);
    while (tilePts.size > 2 * S_TILES) tilePts.delete(tilePts.keys().next().value);
    SD.getTile(q.x, q.y).then((T) => {
      if (had) { tilePts.delete(k); return; } // (covered meanwhile)
      const out = [], s = SD.TILE_UNITS, M = SD.M_PER_UNIT;
      for (const [a, x, y, hd] of T?.things?.pts || []) {
        const id = a >= 0 ? T.things.arch[a] : null, vis = id && S_DRAW.test(id) ? visualOf(id) : null;
        if (!vis?.model) continue;
        const tm = archetype(id)?.visual?.scale?.true_m, big = id.startsWith("structure.");
        out.push([vis.model, (q.x + 0.5) * s + x / M, (q.y + 0.5) * s - y / M, Math.cos(hd || 0), -Math.sin(hd || 0), Array.isArray(tm) ? Math.max(...tm) : 2, hash(Math.round(x * 10), Math.round(y * 10)), big, Array.isArray(tm) ? tm[1] / M : 0]);
      }
      out.sort((p, q2) => p[6] - q2[6]); // (a fixed priority: the thinning below only ever adds as one zooms in)
      out.dens = out.filter((p) => !p[7]).length / (s * s);
      // the streets people walk along (classes 1–5: no motorway, no service lane), map units, and their metres
      const ways = [];
      for (const r of T?.roads || []) {
        if (r[0] < 1 || r[0] > 5) continue;
        const xs = [], ys = [];
        for (let i = 1; i + 1 < r.length; i += 2) { xs.push((q.x + 0.5) * s + r[i] / M); ys.push((q.y + 0.5) * s - r[i + 1] / M); }
        let L = 0;
        for (let i = 1; i < xs.length; i++) L += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) * M;
        if (L > 20) ways.push({ xs, ys, L, hw: SD.widthOf(r) / 2 });
      }
      out.ways = ways; out.wayM = ways.reduce((a, w0) => a + w0.L, 0); out.walkD = WALK_D[T?.T?.settlement ?? T?.settlement] ?? WALK_D.town;
      if (tilePts.has(k)) tilePts.set(k, out);
      app.requestDraw?.();
    }, () => tilePts.set(k, []));
    return null;
  }
  function street(v, inV) {
    if (had) return;
    if (R / V.px < S_RPX) return;
    sdP ||= Promise.all([import("../game/detail/tiles.js"), loadCatalog(), loadDomain("structure"), import("../../core/roads.js"), import("../../core/space.js")]).then(([D, , , Rd, Sp]) => { SD = { ...D, decodeRoads: Rd.decodeRoads, ROAD_W: Sp.ROAD_W }; }).catch(() => { sdP = null; });
    if (!SD) return;
    const sel = SD.select((v.x0 + v.x1) / 2, (v.y0 + v.y1) / 2, Math.hypot(v.x1 - v.x0, v.y1 - v.y0) / 2).slice(0, S_TILES).sort((a, b) => a.x - b.x || a.y - b.y);
    const k1 = V.ps * M_U;
    let n = 0;
    for (const q of sel) {
      const P = ptsOf(q) || [], keep = Math.min(1, 1 / ((P.dens || 0) * Math.max(C_FOOT * k1, F_PX * V.px) ** 2));
      for (const [model, x, y, dx, dy, m, pr, big, hu] of P) {
        if (n >= S_CAP || !inV(x, y)) continue;
        if (big) { if (hu / V.px >= S_PX) { n++; qp(`kith:${model}`, 0, dx, dy, NaN, x, y, hu, V.sprU, false, 0, true); } continue; }
        if (pr >= keep || (m * k1) / V.px < S_PX) continue;
        n++; qp(`kit:${model}`, 0, dx, dy, NaN, x, y, k1, V.sprU, false, 0, true);
      }
    }
    walkers(sel, v, inV, k1, smooth(750, 1500, R / V.px));
  }
  // People on foot along the street tiles' streets by day (zoom brief: a city centre at s 160 had ~20 people among 400
  // vehicles): WALK_D a 100 m of street by the tile's settlement, by the hour, a drawn figure for figureRep of them (as
  // every crowd: zooming in only adds), on the sidewalk beside the drawn carriageway (wider in the 2.5D world), walking
  // back and forth at a stroll, on the sidewalk the oblique view shows; at most W_CAP a frame. Only in the Phố tier: they
  // fade in from s 30 (a hex 750 px) to s 60, so the city tier keeps its scene-not-swarm density (regress 211). Illustrative, as the other crowds.
  const WALK_D = { city: 1.5, town: 0.8, rural: 0.2 }, W_CAP = 400, PW = {};
  let walkN = 0;
  // a scene square's streets (ext/world: the role-play's road graph; no street tile is drawn inside a square), once a scene
  const sceneWays = new WeakMap();
  function waysOfScene(sc) {
    if (!sc?.doc || !sc.art?.aff || !SD.decodeRoads) return null;
    let P = sceneWays.get(sc.doc);
    if (P) return P;
    const A = sc.art.aff, ways = [];
    for (const e of SD.decodeRoads(sc.doc, (cls) => cls >= 1 && cls <= 5).edges) {
      if (e.len < 20) continue;
      const xs = [], ys = [];
      for (let i = 0; i < e.pts.length; i += 2) { xs.push(A[0] * e.pts[i] + A[1] * e.pts[i + 1] + A[4]); ys.push(A[2] * e.pts[i] + A[3] * e.pts[i + 1] + A[5]); }
      ways.push({ xs, ys, L: e.len, hw: (SD.ROAD_W[e.cls] ?? 4) / 2 });
    }
    P = { ways, wayM: ways.reduce((a, w0) => a + w0.L, 0), walkD: WALK_D.city, seed: [sc.id.length * 131, 7] };
    sceneWays.set(sc.doc, P);
    return P;
  }
  function walkers(sel, v, inV, k1, zf) {
    if (zf <= 0) { walkN = 0; return; }
    const h = T.h, day = zf * (Math.min(smooth(5.5, 7.5, h), 1 - smooth(21, 23, h)) * 0.85 + 0.15), rep = figureRep(k1 * SD.M_PER_UNIT), tm = now() / 1000;
    const K = app.atlas25d?.stats.alpha > 0.5 ? app.atlas25d.roadK || 1 : 1, M = SD.M_PER_UNIT;
    const sets = sel.map((q) => { const P = tilePts.get(`${q.x}/${q.y}`); return P?.ways ? { ...P, seed: [q.x, q.y] } : null; });
    sets.push(waysOfScene(app.streets?.inView?.(v)));
    let n = 0;
    for (const P of sets) {
      if (!P?.ways?.length) continue;
      const [sx, sy] = P.seed, nw = (P.wayM / 100) * P.walkD * day / rep;
      for (let j = 0; j < Math.ceil(nw) && n < W_CAP; j++) {
        let u = hash(sx * 977 + j, sy + 401) * P.wayM, wi = 0;
        while (wi < P.ways.length - 1 && u > P.ways[wi].L) u -= P.ways[wi++].L;
        const W = P.ways[wi], sp = 1.1 + 0.5 * hash(j, sx + 402), s0 = u + (j & 1 ? 1 : -1) * tm * sp, PPw = pingPong(s0, W.L, PW);
        let d = PPw.p * W.L, i = 1, l = 1;
        for (; i < W.xs.length - 1; i++) { l = Math.hypot(W.xs[i] - W.xs[i - 1], W.ys[i] - W.ys[i - 1]) * M; if (d <= l) break; d -= l; }
        const ax = W.xs[i - 1], ay = W.ys[i - 1], bx = W.xs[i], by = W.ys[i], lu = Math.hypot(bx - ax, by - ay) || 1e-9, f = Math.min(1, d / (lu * M));
        const ux = (bx - ax) / lu, uy = (by - ay) / lu, side = (Math.abs(ux) > 0.3 ? -Math.sign(ux) : hash(j, sy + 403) < 0.5 ? 1 : -1) * (K * W.hw + 1.2 + hash(sx, j + 404)) / M; // (an east–west street: its north sidewalk, in front of the houses there, not behind the south side's)
        const x = ax + (bx - ax) * f - uy * side, y = ay + (by - ay) * f + ux * side;
        if (!inV(x, y)) continue;
        n++;
        person(x, y, lookFor("festival", hash(sx + j, 405), hash(406, sy + j), env(x, y, mapToLonLat(x, y)[1] < SOUTH_LAT, false, true)), hash(j, sx + 407), fadeCount(j, nw), 12, -1, false, ux * PPw.d, uy * PPw.d, s0 / M);
      }
    }
    walkN = n;
  }


  // covered by the role-play or A1 (app.motion releasable): the places, the country plans and the street things go
  // (~25 MB on a phone at village zoom: the plans of 12 tiles); back, the places and the plans of the tiles that were in
  // view are made again before the map draws (its last frame held meanwhile)
  app.motion?.releasable?.({
    id: "people-life", early: true,
    release() {
      had = { lp: !!LP, keys: [...plans.keys()].filter((k) => plans.get(k)).slice(-C_TILES).map((k) => k.split("/").map(Number)) }; // (the last view's tiles only)
      const freed = !!(LP || plans.size || CC || tilePts.size);
      LP = null; lpLoading = null; plans.clear(); CC = null; ccP = null; SD = null; sdP = null; tilePts.clear();
      return freed;
    },
    restore() {
      const h = had; had = null;
      if (!h) return null;
      const waits = [];
      if (h.lp) waits.push(ensureLife());
      if (h.keys.length) waits.push(loadCC().then(async () => { for (const [x, y] of h.keys) { const b = Math.floor(now() / 6e5); planOf(x, y, b); await waitPlan(`${x}/${y}/${b}`); } })); // (one tile at a time: no spike of six plans at once)
      return Promise.all(waits);
    },
  });
  const waitPlan = (key) => new Promise((r) => { const t0 = performance.now(), f = () => (plans.get(key) != null || performance.now() - t0 > 2000 ? r() : setTimeout(f, 30)); f(); });

  return { ensureLife, life, country, street, get LP() { return LP; }, act: (i) => ACTS[i], stats: () => ({ places: LP?.length || 0, people: lifeN, acts: [...lifeActs], walkers: walkN, planning }) };
}
