// core/life: who is doing what at a place at a time, the same for both views (2D atlas figures at symbol scale, 3D
// role-play crowds). Pure (no DOM, no three.js, seeded); tested by life.test.mjs. Same place + same time ⇒ same scene.
//
//   dayOf(ms, seasons)          the day as life reads it: hour, weekend, lunar day (rằm, mùng 1), Tết, Trung thu, festivals
//   moodOf(weather)             the live weather (core/clock freshWeather value or null) → rain gear, heat, wind
//   regionOf(place)             north | central | south | highlands | mekong | coast | islands
//   vehRegionAt(vehmix, x, y)   vehmix.json's region of a map point (nearest former provincial seat: its stated rule)
//   ACTS / levelOf              the activities, their hours and how the day and the weather change them
//   planPlace(place, ok)        every group an activity can hold at a place, placed once with no overlap
//   sceneAt(plan, ms, ctx)      the groups active at ms with their members (and a stroller's position: strollAt)
// The activities themselves are data: web/data/catalog/activities.json, loaded by core/entities.js (loadCatalog /
// useCatalog), which also answers which kinds (people looks, vehicles, vessels, animals, props) suit a place and time.
//
// Every hour window, group size and share here is ILLUSTRATIVE (a typical day, not a survey): both views label the
// figures so. The days come from data (lunar calendar computed by core/moon, seasons.json festivals), the weather from
// GFS (stale = neutral), the places from OpenStreetMap.
import { vnParts, solarToLunar, festivalsOn, rainLevel, WINDY_KMH } from "./clock.js";
import { hashStr, rng } from "./util.js";
import { ACTS, ACT, pick, seedOf } from "./entities.js";
export { ACTS, ACT };

/** 0 … 1 trapezoid over hour h: rises a→b, full b→c, falls c→d. */
export function trap(h, a, b, c, d) {
  if (h <= a || h >= d) return 0;
  return h < b ? (h - a) / (b - a) : h <= c ? 1 : (d - h) / (d - c);
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// --- the day -------------------------------------------------------------------------------------------------------------
/** {ms, h, wd, m, weekend, off (no school or office), lunar {day, month}, ram, mung1, tet (mùng 1–3), tetRun (lunar
 *  12/20 to the eve: flower markets), trungThu (lunar 8/10–15), festivals (seasons.json, held today)}. */
export function dayOf(ms, seasons = null) {
  const p = vnParts(ms), L = solarToLunar(p.d, p.m, p.y), reg = !L.leap;
  const tet = reg && L.month === 1 && L.day <= 3, weekend = p.wd === 0 || p.wd === 6;
  return { ms, h: p.h, wd: p.wd, m: p.m, weekend, off: weekend || tet, lunar: { day: L.day, month: L.month },
    ram: L.day === 15, mung1: L.day === 1, tet, tetRun: reg && L.month === 12 && L.day >= 20,
    trungThu: reg && L.month === 8 && L.day >= 10 && L.day <= 15, festivals: seasons ? festivalsOn(ms, seasons) : [] };
}

// --- the weather -----------------------------------------------------------------------------------------------------------
export const HOT_C = 33, COLD_C = 18;
export { WINDY_KMH };
/** w: {t °C, mm, ws km/h} (core/clock freshWeather) or null (stale: the neutral state) →
 *  {rain 0..1, raincoat (share in rain gear), umbrella (share), hot, cold, windy, wet (sheen)}. */
export function moodOf(w) {
  const rain = w ? rainLevel(w.mm) : 0, t = w?.t ?? 27;
  return { rain, raincoat: rain > 0 ? 0.6 + 0.25 * rain : 0, umbrella: rain > 0 ? 0.3 : t >= HOT_C ? 0.12 : 0,
    hot: t >= HOT_C, cold: t < COLD_C, windy: (w?.ws ?? 0) >= WINDY_KMH, wet: rain > 0 };
}

// --- regions ----------------------------------------------------------------------------------------------------------------
export const REGIONS = ["north", "mountains", "central", "south", "highlands", "mekong", "coast", "islands"]; // (mountains: the northern uplands; highlands: Tây Nguyên)
const OF_VEH = { red_river: "north", north_mountains: "north", central_coast: "central", highlands: "highlands", south_east: "south", mekong: "mekong" };
/** place {vr (vehmix region id), lat, elev (m), coast, island} → one of REGIONS. Islands and coasts first (a fishing
 *  harbour's life is the sea's), then the northern mountains above 300 m are "mountains" (Tây Nguyên is "highlands"). */
export function regionOf({ vr = null, lat = 16, elev = 0, coast = false, island = false } = {}) {
  if (island) return "islands";
  if (coast) return "coast";
  if (vr === "north_mountains" && elev >= 300) return "mountains";
  return OF_VEH[vr] || (lat > 16.2 ? "north" : lat > 11.6 ? "central" : lat < 10.7 ? "mekong" : "south");
}
/** vehmix.json's region of map point (x, y): the nearest former provincial seat's (its rule), or null. */
export function vehRegionAt(doc, x, y) {
  let best = null, bd = Infinity;
  for (const f of doc?.former_provinces || []) { const d = (f.x - x) ** 2 + (f.y - y) ** 2; if (d < bd) { bd = d; best = f.region; } }
  return best;
}

// --- one place, one identity (F1 parity: the same place at the same time is the same scene in both views) ---------------
/** A place's id: its kind and its position in map units on its file's 0.1 grid. Both views compute it from the same
 *  record (the atlas's files; the role-play's copy of them, data/life_places.json), so the seeds (planPlace,
 *  memberSeed, propsOf) are the same. */
export const placeId = (kind, x, y) => `${kind}:${Math.round(x * 10)}:${Math.round(y * 10)}`;
/** The catalog land cover of a place by its commune's people per km² (ILLUSTRATIVE thresholds, not a survey): city
 *  ≥ 4000, town ≥ 1000, else village; null (unknown) leaves the catalog's land-cover filter off. */
export const landcoverOf = (density) => (density == null ? null : density >= 4000 ? "city" : density >= 1000 ? "town" : "village");
/** flat [x, y, density, …] (map units; data/life_places.json density, from communes.json) → (x, y) → the nearest
 *  commune's density, or null when none lies within 2 cells (cell: map units). */
export function densityIndex(flat, cell = 20) {
  const grid = new Map(), key = (i, j) => i * 4096 + j;
  for (let k = 0; k + 2 < (flat?.length || 0); k += 3) { const g = key(Math.floor(flat[k] / cell), Math.floor(flat[k + 1] / cell)); (grid.get(g) || grid.set(g, []).get(g)).push(k); }
  return (x, y) => {
    let best = null, bd = Infinity;
    const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const k of grid.get(key(ci + i, cj + j)) || []) {
      const d = (flat[k] - x) ** 2 + (flat[k + 1] - y) ** 2;
      if (d < bd) { bd = d; best = flat[k + 2]; }
    }
    return best;
  };
}
/** The place both views hand to planPlace, from the atlas's record of it (x, y in map units): {id, kind, weekday,
 *  region, landcover}. o: {weekday, vehmix, lat, elev, coast, density (densityIndex)}. elev only matters in the northern
 *  mountains (regionOf); each view passes its own ground height there (the atlas its hex, the role-play its scene).
 * @param {string} kind @param {number} x @param {number} y
 * @param {{weekday?: number, vehmix?: any, lat?: number, elev?: number, coast?: boolean, density?: ((x: number, y: number) => number | null) | null}} [o] */
export function lifePlace(kind, x, y, { weekday, vehmix = null, lat = 16, elev = 0, coast = false, density = null } = {}) {
  return { id: placeId(kind, x, y), kind, weekday, region: regionOf({ vr: vehRegionAt(vehmix, x, y), lat, elev, coast }), landcover: landcoverOf(density ? density(x, y) : null) };
}

// --- activities (data/catalog/activities.json, flattened by core/entities.js) ----------------------------------------------
// at: place kinds; hours: [[a, b, c, d, peak]] (trap windows, peak 0..1, default 1), wkHours replacing them at weekends;
// form: how the group stands (FORMS); n: [min, max] people; g: groups at most per place; who: the people (elder adult child
// vendor office student worker fisher); pose: the 3D clip (chars.js: idle talk sit play sell vendor farm; walk for
// strollers); wx: how the weather changes it (out | cover | trade | shade | sea); props: kit models (3D) at the group.
// Day modifiers: wk (weekend), off0 (none on days off: offices, campuses), ram (lunar 1st and 15th), tet, tetRun,
// trungThu (multipliers; 0 = not then; a value on tetRun / trungThu without hours outside = only then).
/** How busy activity a is (0..1) on day d (dayOf) with mood m (moodOf) at place p ({night: OSM night market}). */
export function levelOf(a, d, m, p = {}) {
  const h = d.h;
  if (a.night && !p.night) return 0;
  if (a.sunday && d.wd !== 0) return 0;
  if (a.off0 && d.off) return 0;
  if ((a.trungThu && !d.trungThu) || (a.id === "flowers" && !d.tetRun)) return 0;
  if (a.onlyDays && !(d.ram || d.mung1 || d.tet)) return 0;
  if ((a.regions && !a.regions.includes(p.region)) || (a.months && !a.months.includes(d.m)) || (a.wd && !a.wd.includes(d.wd))) return 0;
  if ((a.lunar && !a.lunar.some(([lm, d0, d1]) => d.lunar.month === lm && d.lunar.day >= d0 && d.lunar.day <= d1)) || (a.cold && !m.cold) || (a.onlyWindy && !m.windy)) return 0;
  if ((a.weekly && p.weekday !== d.wd) || (a.dry && !dryingNow(p.region, d.m))) return 0;
  let lv = 0;
  for (const [x0, x1, x2, x3, k] of (d.weekend && a.wkHours) || a.hours) lv = Math.max(lv, trap(h, x0, x1, x2, x3) * k);
  if (a.wx === "shade" && m.hot) lv = Math.max(lv * 1.6, trap(h, 10.5, 11.5, 15, 16) * 0.8); // the heat sends people to the shade
  if (d.weekend) lv *= a.wk ?? 1;
  if (d.ram || d.mung1) lv *= a.ram ?? 1;
  if (d.tet) lv *= a.tet ?? 1;
  if (d.tetRun) lv *= a.tetRun ?? 1;
  if (a.wx === "out") lv *= (1 - 0.9 * m.rain) * (m.hot && h >= 11 && h < 15.5 ? 0.3 : 1);
  else if (a.wx === "cover") lv *= 1 - 0.3 * m.rain;
  else if (a.wx === "trade") lv *= 1 - 0.4 * m.rain;
  else if (a.wx === "shade") lv *= 1 - 0.5 * m.rain;
  if (m.windy) lv *= a.wx === "sea" ? 0 : a.windy ?? 1;
  return clamp01(lv);
}

// Harvest drying on the roadside (illustrative months by region: rice in the north / centre's two harvests and the
// Mekong's three, coffee in the highlands' dry season)
const DRY = { north: [6, 10], mountains: [9, 10], central: [4, 8], mekong: [3, 7, 11], south: [3, 11], highlands: [11, 12, 1] };
export const dryingNow = (region, m) => !!DRY[region]?.includes(m);

// --- forms: where each member of a group stands (metres, x east / y north; face = the heading in radians) -------------------
export const BODY = 0.35; // a person's footprint radius (m); members stand at least 2 × BODY apart
/** The n member slots of a group of form f, facing direction phi: [{x, y, face, seat}] and its extent (m). */
export function formOf(f, n, phi) {
  const out = [], c = Math.cos(phi), s = Math.sin(phi);
  const put = (u, v, face, seat = false) => out.push({ x: u * c - v * s, y: u * s + v * c, face, seat });
  if (f === "ring") {
    const r = Math.max(0.95, (n * 1.15) / (2 * Math.PI)); // (room to mill: memberAt)
    for (let j = 0; j < n; j++) { const a = phi + (j / n) * 2 * Math.PI; out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, face: a + Math.PI, seat: false }); }
    return { slots: out, ext: r + BODY };
  }
  if (f === "table") { // stools round a low table, everyone seated facing it
    const r = 0.85;
    for (let j = 0; j < n; j++) { const a = phi + (j / n) * 2 * Math.PI; out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, face: a + Math.PI, seat: true }); }
    return { slots: out, ext: r + BODY + 0.1 };
  }
  if (f === "rows") { // rows facing the front (a leader's speaker)
    const cols = Math.ceil(Math.sqrt(n * 1.5)), rows = Math.ceil(n / cols);
    for (let j = 0; j < n; j++) put(((rows - 1) / 2 - Math.floor(j / cols)) * 1.5, ((j % cols) - (cols - 1) / 2) * 1.5, phi);
    return { slots: out, ext: Math.hypot(cols, rows) * 0.75 + BODY };
  }
  if (f === "pair") { // two (or four) players across a net
    for (let j = 0; j < n; j++) { const side = j % 2 ? -1 : 1; put(side * 3, n > 2 ? (j < 2 ? 0.9 : -0.9) : 0, side > 0 ? phi + Math.PI : phi); }
    return { slots: out, ext: 3 + 0.9 + BODY };
  }
  if (f === "stall") { // a vendor behind the stall, buyers in front
    put(0, -0.95, phi + Math.PI / 2);
    for (let j = 1; j < n; j++) put((j - n / 2) * 0.9, 1.05, phi - Math.PI / 2);
    return { slots: out, ext: Math.max(1.4, (n / 2) * 0.9) + BODY + 0.5 };
  }
  if (f === "line") { // a queue towards the front
    for (let j = 0; j < n; j++) put(-j * 1.0, 0, phi);
    return { slots: out.map((o) => ({ ...o, x: o.x + c * (n - 1) * 0.5, y: o.y + s * (n - 1) * 0.5 })), ext: (n - 1) * 0.5 + BODY };
  }
  return { slots: out, ext: 0 }; // stroll: positions in time (strollAt)
}

// --- a place's plan and its scene ---------------------------------------------------------------------------------------------
/** Kinds of places and their radius (m) when the data has none. */
export const PLACE_R = { park: 28, lake: 34, market: 30, street: 3.5, pagoda: 14, church: 14, harbour: 26, beach: 34, campus: 16, floating: 40, school: 16 };

/**
 * Every group the place's activities can hold, placed once (seeded by the place id) with no overlap: groups at least
 * 1 m apart and within 0.8 r; strollers on loops at 0.9 r (+ 1.2 m a loop). place {id, kind, r?, night?, region?, weekday? (0 = Sunday)}; ok(x, y, rad)
 * (local metres) → false where a group may not stand (a building, water, a carriageway: the 3D world's test), a group
 * whose spot fails is left out. → {place, groups: [{act, g, rank, x, y, phi, ext, slots, loop}]}.
 */
export function planPlace(place, ok = null) {
  const r = place.r ?? PLACE_R[place.kind] ?? 10, rr = rng(hashStr(`life:${place.id}`)), groups = [];
  let loops = 0;
  for (const a of ACTS) {
    if (!a.at.includes(place.kind) || (a.night && !place.night) || (a.regions && !a.regions.includes(place.region)) || (a.weekly && place.weekday == null)) continue;
    const G = place.kind === "street" ? 1 : a.g;
    for (let g = 0; g < G; g++) {
      // who is out (rank) and the group's facing (phi) by the place, activity and group alone, so a view whose ground or
      // radius places the groups differently (the role-play's park polygon, its buildings) still has the same groups
      const rg = rng(hashStr(`life:${place.id}:${a.id}:${g}`)), rank = (g + 0.15 + 0.7 * rg()) / G, phi = rg() * 2 * Math.PI;
      if (a.form === "stroll") {
        // the loop at 0.9 r (+ 1.2 m a loop), else the nearest ring within 6 m that is clear all round (a park's trees stand
        // on the ground record: the path goes between them), never through a standing group
        const clear = (lr) => !(ok && ![...Array(24)].every((_, k) => ok(Math.cos(k * 0.2618) * lr, Math.sin(k * 0.2618) * lr, BODY))) && !groups.some((q) => !q.loop && Math.abs(Math.hypot(q.x, q.y) - lr) < q.ext + BODY + 0.3);
        const lr = [0, -1.5, 1.5, -3, 3, -4.5, 4.5, -6, 6].map((d) => r * 0.9 + 1.2 * loops + d).find((v) => v > 3 && clear(v));
        if (lr === undefined) continue;
        loops++;
        groups.push({ act: a.id, g, rank, x: 0, y: 0, phi, ext: 0, loop: lr, dir: rr() < 0.5 ? 1 : -1, v: 0.9 + 0.4 * rr(), slots: [] });
        continue;
      }
      const { slots, ext } = formOf(a.form, a.n[1], phi);
      for (let k = 0; k < 60; k++) {
        const d = place.kind === "street" ? 0 : Math.sqrt(rr()) * Math.max(0, r * 0.8 - ext), t = rr() * 2 * Math.PI, x = Math.cos(t) * d, y = Math.sin(t) * d;
        if (place.kind !== "street" && groups.some((q) => !q.loop && Math.hypot(q.x - x, q.y - y) < q.ext + ext + 1)) continue; // (a sidewalk spot holds one group at a time: sceneAt)
        if (groups.some((q) => q.loop && Math.abs(Math.hypot(x, y) - q.loop) < ext + BODY + 0.3)) continue; // (off the strollers' loops)
        if (ok && !slots.every((o) => ok(x + o.x, y + o.y, BODY))) continue;
        groups.push({ act: a.id, g, rank, x, y, phi, ext, slots, loop: 0 });
        break;
      }
    }
  }
  return { place, groups };
}

/** Where stroller j of group q (of n) is at ms: into out {x, y, face} (local metres). Spread evenly round the loop, all
 *  at one speed, so they never meet each other. */
export function strollAt(q, j, n, ms, out = {}) {
  const ang = q.phi + (j / n) * 2 * Math.PI + (q.dir * q.v * (ms / 1000)) / q.loop;
  out.x = Math.cos(ang) * q.loop; out.y = Math.sin(ang) * q.loop; out.face = ang + q.dir * Math.PI / 2; out.v = q.v;
  return out;
}

/** How far a standing member mills round its spot (m): a slow sway, out of step with the others; a seated one only
 *  fidgets. Two members' spots are at least 2 × BODY + 2 × MILL apart (formOf), so millers never touch. */
export const MILL = { stand: 0.1, seat: 0.03 };
/** Milling walkers' pace (m/s): the catalog's slowest walker (person motion speed_mps [0.6, 1.6]); a queue's or a
 *  stall's member steps out MILL_OUT m beside the others to walk round them. */
export const MILL_V = 0.6, MILL_OUT = 1.0;
/**
 * Where member j of group q (of n) stands at ms: into out {x, y, face} (the place's local metres). Strollers walk their
 * loop (strollAt); the others mill (the 2D and 3D crowds stood frozen in perfect rings, loop 2D, owner 2026-12-01):
 *   ring    loosened by a fixed draw per member (as much as its neighbours leave room for); every few tens of seconds
 *           the whole ring walks round a few metres together, so no two ever close in
 *   line, stall (its buyers)  a queue that moves up: each cycle the one in front steps out MILL_OUT m, walks back past
 *           the others and joins the end while the rest step up one place
 *   rows, table, pair  stay at their spots (a ceremony, a table, a game)
 * and everyone sways on a small circle at their own pace (seated ones only fidget). Walking at MILL_V, facing the way
 * (out.v: MILL_V while walking, else 0; strollers: q.v).
 */
export function memberAt(q, j, n, ms, out = {}) {
  if (q.loop) return strollAt(q, j, n, ms, out);
  const o = q.slots[j], h = (((q.g + 1) * 73856093) ^ ((j + 1) * 19349663) ^ Math.round(q.rank * 1e6)) >>> 0;
  const s1 = (h % 1009) / 1009, s2 = ((h >>> 10) % 997) / 997, s3 = ((h >>> 20) % 991) / 991;
  const form = ACT[q.act]?.form, t = ms / 1000, gs = (Math.round(q.rank * 1e6) % 997) / 997; // (gs: the group's own draw)
  const C = 12 + 18 * gs, k = Math.floor((t + gs * C) / C), u = t + gs * C - k * C; // (the group's cycle: k, and u s into it)
  let x = o.x, y = o.y, face = o.face, v = 0;
  if (form === "ring" && q.slots.length > 1) {
    const r = Math.hypot(x, y), a = Math.atan2(y, x), chord = 2 * r * Math.sin(Math.PI / q.slots.length);
    const W = 4, D = (W * MILL_V) / r, walk = Math.min(u, W) / W; // (W s of walking a cycle, D radians round)
    const d = (s1 - 0.5) * Math.max(0, chord - 2 * BODY - 2 * MILL.stand) / r + (k + walk) * D * (q.g % 2 ? 1 : -1);
    x = Math.cos(a + d) * r; y = Math.sin(a + d) * r;
    if (walk < 1) { face = a + d + (q.g % 2 ? 1 : -1) * Math.PI / 2; v = MILL_V; }
  } else if ((form === "line" || form === "stall") && n > (form === "stall" ? 2 : 1)) {
    const c0 = form === "stall" ? 1 : 0, m = n - c0;
    if (j >= c0) { // (P: the chain's spots in queue order, front first; dir: beside it, away from the group's middle or the vendor)
      const P = (i) => q.slots[c0 + i], A = P(0), Z = P(m - 1), L = Math.hypot(Z.x - A.x, Z.y - A.y) || 1;
      let ox = -(Z.y - A.y) / L, oy = (Z.x - A.x) / L;
      if (form === "stall" && ox * (A.x - q.slots[0].x) + oy * (A.y - q.slots[0].y) < 0) { ox = -ox; oy = -oy; }
      const T1 = MILL_OUT / MILL_V, Ta = L / MILL_V, Cq = Math.max(C, 2 * T1 + Ta + 1), kq = Math.floor((t + gs * Cq) / Cq), uq = t + gs * Cq - kq * Cq;
      const p = (((j - c0 - kq) % m) + m) % m; // (its place in the queue this cycle)
      const go = (ax, ay, bx, by, f) => { x = ax + (bx - ax) * f; y = ay + (by - ay) * f; if (f > 0 && f < 1) { face = Math.atan2(by - ay, bx - ax); v = MILL_V; } };
      if (p > 0) { const B = P(p), F = P(p - 1), Ts = Math.hypot(F.x - B.x, F.y - B.y) / MILL_V; go(B.x, B.y, F.x, F.y, Math.max(0, Math.min(1, (uq - T1) / Ts))); }
      else if (uq < T1) go(A.x, A.y, A.x + ox * MILL_OUT, A.y + oy * MILL_OUT, uq / T1);
      else if (uq < T1 + Ta) go(A.x + ox * MILL_OUT, A.y + oy * MILL_OUT, Z.x + ox * MILL_OUT, Z.y + oy * MILL_OUT, (uq - T1) / Ta);
      else go(Z.x + ox * MILL_OUT, Z.y + oy * MILL_OUT, Z.x, Z.y, Math.min(1, (uq - T1 - Ta) / T1));
    }
  }
  const w = o.seat ? MILL.seat : MILL.stand, per = 3.5 + 2.5 * s2, ts = (2 * Math.PI * t) / per + 2 * Math.PI * s3;
  out.x = q.x + x + Math.cos(ts) * w; out.y = q.y + y + Math.sin(ts) * w; out.face = face; out.v = v;
  return out;
}

/** The active groups of a plan at ms: [{q (the plan's group), act, level, n (members now), alpha}] for ctx {day (dayOf),
 *  mood (moodOf)}. A group shows when its rank < level, fading over 0.1 of it; its size follows the level. */
export function sceneAt(plan, ms, { day = dayOf(ms), mood = moodOf(null) } = {}) {
  const out = [], lv = new Map();
  for (const q of plan.groups) {
    const a = ACT[q.act];
    let L = lv.get(a);
    if (L === undefined) lv.set(a, (L = levelOf(a, day, mood, plan.place)));
    if (q.rank >= L) continue;
    const n = Math.max(a.n[0], Math.round(a.n[0] + (a.n[1] - a.n[0]) * L));
    out.push({ q, act: a.id, level: L, n: q.loop ? n : Math.min(n, q.slots.length), alpha: clamp01((L - q.rank) / 0.1) });
  }
  if (plan.place.kind === "street" && out.length > 1) { // one group on a sidewalk spot: the busiest activity now
    let best = out[0];
    for (const o of out) if (o.level > best.level) best = o;
    return [best];
  }
  return out;
}

/** Member j's look draw of a group (stable 0..1), for the views' own look or figure pick. */
export const memberSeed = (plan, q, j) => (hashStr(`${plan.place.id}:${q.act}:${q.g}:${j}`) % 100003) / 100003;

/** The catalog archetype of member j of group q (core/entities pick among the activity's participant prefixes, by the
 *  place, its region and land cover, and ctx {month, h, day, mood}), or null (no catalog / no fit: the views' own figure). Stable per member. */
export function memberKind(plan, q, j, ctx) {
  const a = ACT[q.act];
  if (!a.participants) return null;
  return pick(a.who === "animal" ? "animal" : "person", { ...ctx, place: plan.place.kind, region: plan.place.region, landcover: plan.place.landcover ?? ctx?.landcover ?? null, prefixes: a.participants }, memberSeed(plan, q, j));
}
/** The group's props as catalog ids: "?a|b" entries picked among those prefixes (stable per group), the rest as given. */
export function propsOf(plan, q, ctx) {
  return ACT[q.act].props.map((p, k) => (p[0] === "?" ? pick("prop", { ...ctx, place: null, region: plan.place.region, landcover: plan.place.landcover ?? ctx?.landcover ?? null, prefixes: p.slice(1).split("|") }, seedOf(plan.place.id, q.act, q.g, k)) : p)).filter(Boolean);
}
