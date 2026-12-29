// Role-play quests, achievements and their checks (phase G3), pure: no DOM, no i18n. Kept for the Worker since the 3D
// cut (owner 2026-12-08; the page's play.js is in tag archive/game3d-extras-2026-12). The page (./play.js) and the
// Worker (worker/progress.js, which re-checks every claim before it scores) build the same quests from the same data
// (web/data/game/quests.json, pipeline/build/game_quests.py) and the same clock, so everyone has the same daily and
// weekly set. A quest is {id, kind, scene?, from, to, pts, src: [source ids], ...the facts it shows}.
// Hour windows: markets = the morning market of people/plan.js marketLevel (typical hours, illustrative); dusk =
// sunset at the scene (daynight/sun.js, NOAA's solar calculator) − 45 min … + 60 min (flows.json: the boats leave at
// sunset, illustrative).
import { solarOf, tetTable } from "../../core/clock.js"; // (festival and Tết dates computed: no per-year tables)
const ms0 = (day) => Date.parse(`${day}T12:00:00+07:00`);
import { sunElevation } from "../daynight/sun.js";
import { rngStr as rng } from "../../core/util.js";

export const VN = 7 * 36e5, DAY = 864e5, WEEK = 7 * DAY;
export const PTS = { daily: 20, weekly: 50, trip: 10, stamp: 5 };
export const VND_REWARDS = { daily: 15000, weekly: 40000, stamp: 10000 };
export const questVndReward = (q) => (q?.vnd != null ? q.vnd : VND_REWARDS[q?.set] ?? VND_REWARDS.daily);
export const DWELL_S = 60; // seconds in the scene before a visit quest counts
export const RUN_MS = 14; // m/s: a city scooter (faster than anyone on foot, live.js; vehicles faster); a stamp claim needs the trip from the start at it
export const REACH_M = 300; // slack for the start point (the nearest road to the centre) and the stamp's reach
export const MARKET_H = [5, 10]; // the morning market (people/plan.js marketLevel ≥ 0.5 from about 5:00 to 9:45)
export const TRIPS_N = 5, PROVINCES_N = 3, JOBS_WEEK = 5;
/** Can the player get to another scene in this build? The travel window went with the 3D cut; true once there is a way
 *  again: then every goal is listed again, with whatever progress the save kept. (The Worker still scores the full sets.) */
export const TRAVEL = false;
/** The part of Q a player in scene `city` can reach in this build: quests built from it are all possible. */
export function reach(Q, city, travel = TRAVEL) {
  if (travel || !Q.scenes[city]) return Q;
  return { ...Q, legs: [], scenes: { [city]: { ...Q.scenes[city], kind: "centre" } }, festivals: Q.festivals.filter((f) => f.scene === city), stamps: Q.stamps.filter((x) => x[1] === city) };
}

export const vnDay = (ms) => new Date(ms + VN).toISOString().slice(0, 10);
export const dayStart = (ms) => Math.floor((ms + VN) / DAY) * DAY - VN;
/** Monday 00:00 Vietnam time of the week holding ms. */
export const weekStart = (ms) => { const d0 = dayStart(ms); return d0 - ((new Date(d0 + VN).getUTCDay() + 6) % 7) * DAY; };
/** ISO week key ("2026-W48"), Vietnam time. */
export function weekKey(ms) {
  const mon = weekStart(ms) + VN, thu = new Date(mon + 3 * DAY), y = thu.getUTCFullYear();
  const jan4 = Date.UTC(y, 0, 4), w1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  return `${y}-W${String(1 + Math.round((mon - w1) / WEEK)).padStart(2, "0")}`;
}
/** 00:00 Vietnam time of a "YYYY-MM-DD" date. */
export const at0 = (date) => Date.parse(`${date}T00:00:00+07:00`);


/** Sunset (sun's centre at −0.833°) on the Vietnam day starting d0, at the scene; scanned minute by minute 15:00–21:00. */
export function sunset(sc, d0) {
  for (let m = 15 * 60; m < 21 * 60; m++) if (sunElevation(sc.lat, sc.lon, d0 + m * 6e4) < -0.833) return d0 + m * 6e4;
  return d0 + 18 * 36e5;
}
/** Rice harvest under way this month: [{region, season}] from the crop calendar. */
export function harvests(Q, month) {
  const out = [];
  for (const [region, r] of Object.entries(Q.crop?.regions || {})) for (const s of r.seasons) if (s.harvest.includes(month)) out.push({ region, season: s });
  return out;
}

/** The daily set (3 quests, the same for everyone) of the Vietnam day holding ms. What the week's set already asks of the
 *  same place (its harvest, its festival) is not asked again: one minute there was paid twice. */
export function daily(Q, ms) {
  const day = vnDay(ms), d0 = dayStart(ms), r = rng(`d${day}`), month = +day.slice(5, 7);
  const ids = Object.keys(Q.scenes).sort(), pick = (a) => a[Math.floor(r() * a.length)];
  const centres = ids.filter((id) => Q.scenes[id].kind === "centre");
  const mk = (kind, scene, from, to, extra) => ({ id: `d:${day}:${kind}:${scene}`, set: "daily", kind, scene, from, to, pts: PTS.daily, ...extra });
  const fixed = [], pool = [];
  const fest = Q.festivals.filter((f) => Object.values(solarOf(f, null, null, ms0(day))).includes(day));
  if (fest.length) { const f = pick(fest); fixed.push(mk("festival", f.scene, d0, d0 + DAY, { festival: f.name, state: f.state, lunar: [f.day, f.month], date: day, src: ["wikipedia_vi_festivals", "hnd_amlich"] })); }
  const markets = centres.filter((id) => Q.scenes[id].markets > 0);
  if (markets.length) { const s = pick(markets); pool.push(mk("market", s, d0 + MARKET_H[0] * 36e5, d0 + MARKET_H[1] * 36e5, { n: Q.scenes[s].markets, prov: Q.prov_markets[Q.scenes[s].state], src: ["osm_poi"] })); }
  const coast = ids.filter((id) => Q.scenes[id].harbour);
  if (coast.length) { const s = pick(coast), ss = sunset(Q.scenes[s], d0); pool.push(mk("fish", s, ss - 45 * 6e4, ss + 60 * 6e4, { harbour: Q.scenes[s].harbour, sunset: ss, src: ["osm_fishing"] })); }
  const hv = harvests(Q, month);
  if (hv.length) {
    const h = pick(hv), inR = centres.filter((id) => Q.scenes[id].region === h.region);
    if (inR.length) pool.push(mk("harvest", pick(inR), d0, d0 + DAY, { region: h.region, season: h.season.name, plant: h.season.plant, harvest: h.season.harvest, src: ["usda_ipad_cropcal"] }));
  }
  if (Q.stamps.length) { const [stamp, scene, , , src] = pick(Q.stamps); pool.push(mk("landmark", scene, d0, d0 + DAY, { stamp, src: [src] })); }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const week = weekly(Q, ms);
  return [...fixed, ...pool].filter((q) => !week.some((w) => w.kind === q.kind && w.scene === q.scene && w.festival === q.festival)).slice(0, 3);
}

/** The next Tết (mùng 1, 00:00 Vietnam time) still to come or under way (its first 3 days) at ms, or null. */
export function nextTet(Q, ms) {
  const list = Object.entries(tetTable(null, null, ms)).map(([y, d]) => ({ year: +y, at: at0(d) })).sort((a, b) => a.at - b.at);
  return list.find((x) => ms < x.at + 3 * DAY) || null;
}
export const TET_DAYS = 100; // the countdown (event and the weekly home quest) runs this many days before Tết

/** The weekly set (the same for everyone; the Tết quest's target is each player's own home province). */
export function weekly(Q, ms) {
  const w0 = weekStart(ms), wk = weekKey(ms), r = rng(`w${wk}`), w1 = w0 + WEEK;
  const ids = Object.keys(Q.scenes).sort(), centres = ids.filter((id) => Q.scenes[id].kind === "centre");
  const mk = (kind, extra) => ({ id: `w:${wk}:${kind}${extra.scene ? `:${extra.scene}` : ""}`, set: "weekly", kind, from: w0, to: w1, pts: PTS.weekly, ...extra });
  const out = !Q.legs || Q.legs.length ? [mk("trips", { n: TRIPS_N, src: ["h3_osm_vietnam", "wikipedia_air_routes"] }), mk("provinces", { n: PROVINCES_N, src: ["sapnhap_bando_official"] })] : [];
  const days = Array.from({ length: 7 }, (_, i) => vnDay(w0 + i * DAY + 12 * 36e5));
  const fest = Q.festivals.filter((f) => Object.values(solarOf(f, null, null, ms0(days[0]))).some((d) => days.includes(d)));
  if (fest.length) {
    const f = fest[Math.floor(r() * fest.length)], date = Object.values(solarOf(f, null, null, ms0(days[0]))).find((d) => days.includes(d));
    out.push(mk("festival", { scene: f.scene, festival: f.name, state: f.state, lunar: [f.day, f.month], date, src: ["wikipedia_vi_festivals", "hnd_amlich"] }));
  } else {
    const hv = harvests(Q, +vnDay(w0 + 3 * DAY).slice(5, 7));
    const h = hv[Math.floor(r() * hv.length)], inR = h && centres.filter((id) => Q.scenes[id].region === h.region);
    if (inR?.length) out.push(mk("harvest", { scene: inR[Math.floor(r() * inR.length)], region: h.region, season: h.season.name, plant: h.season.plant, harvest: h.season.harvest, src: ["usda_ipad_cropcal"] }));
  }
  const tet = nextTet(Q, w0);
  if (tet && w1 > tet.at - TET_DAYS * DAY && w0 < tet.at) out.push(mk("home", { tet: tet.at, year: tet.year, src: ["hnd_amlich"] }));
  return out;
}

/** Both sets for ms. */
export const questsAt = (Q, ms) => [...daily(Q, ms), ...weekly(Q, ms)];
/** The quest of the week that street jobs fill, and of a day with nothing else to do in the city: jobs are open in every street, always. Their count is kept under these ids (jobs.js). */
export const jobQuests = (ms) => [`d:${vnDay(ms)}:jobs`, `w:${weekKey(ms)}:jobs`];
/** The page's sets: only what a player in `city` can do in this build. */
export function questsFor(Q, ms, city, travel = TRAVEL) {
  const R = reach(Q, city, travel);
  const sets = { daily: daily(R, ms), weekly: weekly(R, ms).filter((q) => q.kind !== "home" || travel || !Q.scenes[city]) };
  if (!travel && Q.scenes[city]) {
    const [d, w] = jobQuests(ms), d0 = dayStart(ms), w0 = weekStart(ms);
    if (!sets.daily.length) sets.daily.push({ id: d, set: "daily", kind: "jobs", n: 1, from: d0, to: d0 + DAY, pts: PTS.daily, src: [] });
    sets.weekly.push({ id: w, set: "weekly", kind: "jobs", n: JOBS_WEEK, from: w0, to: w0 + WEEK, pts: PTS.weekly, src: [] });
  }
  return sets; // (home for Tết takes a journey)
}
/** achievements() without what this build has no way to: an achievement already done stays. `landmarks`: how many stand in the scene. */
export function possible(list, Q, city, landmarks = 0, travel = TRAVEL) {
  if (travel || !Q.scenes[city]) return list;
  const R = reach(Q, city, travel), s = R.scenes[city];
  const can = { landmarks_3: landmarks >= 3, quests_10: true, quests_50: true, streak_7: s.markets > 0 || !!s.harbour || R.stamps.length > 0, festival: R.festivals.length > 0, dusk: !!s.harbour };
  return list.filter((a) => a.done || can[a.id]);
}

/** Metres from a scene's centre to a stamp (atlas map units × 200 m). */
export function stampDist(Q, stamp) {
  const s = Q.stamps.find((x) => x[0] === stamp), sc = s && Q.scenes[s[1]];
  return sc ? Math.hypot(s[2] - sc.map[0], s[3] - sc.map[1]) * 200 : null;
}
/** The least time (ms) between arriving in the stamp's scene and reaching it: the walk at run speed, less the slack. */
export const walkMs = (Q, stamp) => Math.max(0, (stampDist(Q, stamp) ?? 0) - REACH_M) / RUN_MS * 1000;

/**
 * Is quest q done in situation ctx? ctx = {now, city (scene id), arrived (ms the player got there), home (abbr),
 * trips, provinces (counts this week), cameHome (travelled into the home province this week: living there is no journey), near?: what the player stands at ("market" or a stamp key; the page only —
 * the Worker passes no `near` and checks the walk time instead)}.
 */
export function questMet(Q, q, ctx) {
  const { now } = ctx;
  if (!(now >= q.from && now < q.to)) return false;
  const here = ctx.city === q.scene && ctx.arrived != null && now - ctx.arrived >= DWELL_S * 1000;
  switch (q.kind) {
    case "market": return here && ("nearMarket" in ctx || "near" in ctx ? (!!ctx.nearMarket || ctx.near === "market") : true);
    case "fish": case "harvest": case "festival": return here;
    case "landmark":
      if (ctx.city !== q.scene || ctx.arrived == null) return false;
      return "nearLandmark" in ctx || "near" in ctx
        ? (ctx.nearLandmark === q.stamp || ctx.near === q.stamp)
        : now - ctx.arrived >= walkMs(Q, q.stamp);
    case "home": return !!ctx.cameHome && Q.scenes[ctx.city]?.state === ctx.home && ctx.arrived != null && now - ctx.arrived >= DWELL_S * 1000;
    case "jobs": return (ctx.jobs?.[q.id] | 0) >= q.n;
    case "trips": return (ctx.trips | 0) >= q.n;
    case "provinces": return (ctx.provinces | 0) >= q.n;
    default: return false;
  }
}

// --- local progress: the GameState's done and trips (core/gamestate.js); the server keeps its own count for the leaderboard
/** Trips and distinct provinces reached by travel this week, and if `home` is one of them (local log: [{at, mode, to, state}]). */
export function weekCounts(play, ms, home = null) {
  const w0 = weekStart(ms), list = play.trips.filter((x) => x.at >= w0);
  return { trips: list.length, provinces: new Set(list.map((x) => x.state)).size, cameHome: !!home && list.some((x) => x.state === home) };
}

/** Numeric progress `{ n, of, pct }` for a daily or weekly quest in `ctx` / `save`. */
export function questProgressOf(Q, q, ctx = {}, save = null) {
  if (!q) return { n: 0, of: 1, pct: 0 };
  if (save?.done?.[q.id]) return { n: q.n || 1, of: q.n || 1, pct: 100 };
  if (q.kind === "trips") {
    const n = Math.min(q.n || 1, Math.max(0, ctx.trips | 0));
    return { n, of: q.n || 1, pct: Math.round((n / Math.max(1, q.n || 1)) * 100) };
  }
  if (q.kind === "provinces") {
    const n = Math.min(q.n || 1, Math.max(0, ctx.provinces | 0));
    return { n, of: q.n || 1, pct: Math.round((n / Math.max(1, q.n || 1)) * 100) };
  }
  if (q.kind === "landmark" || q.kind === "market" || q.kind === "fish" || q.kind === "harvest" || q.kind === "festival" || q.kind === "home") {
    const inTarget = q.kind === "home" ? !!ctx.cameHome && Q?.scenes?.[ctx.city]?.state === ctx.home : ctx.city === q.scene;
    if (!inTarget) return { n: 0, of: 1, pct: 0 };
    if (questMet(Q, q, ctx)) return { n: 1, of: 1, pct: 100 };
    const elapsed = ctx.arrived != null ? Math.max(0, (ctx.now || 0) - ctx.arrived) : 0;
    const need = q.kind === "landmark" ? Math.max(1000, walkMs(Q, q.stamp)) : DWELL_S * 1000;
    const pct = Math.max(15, Math.min(95, Math.round((elapsed / Math.max(1, need)) * 100)));
    return { n: 0, of: 1, pct };
  }
  const prog = save?.questProgress?.[q.id] | 0;
  const of = q.n || 1;
  return { n: Math.min(prog, of), of, pct: Math.round((Math.min(prog, of) / Math.max(1, of)) * 100) };
}

/** Achievements from the local save (stamps), the play log and the passport: [{id, n, of, done}]. */
export function achievements(Q, save, play, passport) {
  const st = save?.stamps || {}, keys = Object.keys(st);
  const provs = new Set(keys.filter((k) => k.startsWith("city:")).map((k) => Q.scenes[k.slice(5)]?.state).filter(Boolean));
  const lms = keys.filter((k) => k.startsWith("ps:") || k.startsWith("lm:")).length;
  const done = Object.keys(play.done), modes = new Set(play.trips.map((x) => x.mode));
  const days = [...new Set(done.filter((id) => id.startsWith("d:")).map((id) => id.slice(2, 12)))].sort();
  let streak = 0, run = 0;
  for (let i = 0; i < days.length; i++) { run = i && at0(days[i]) - at0(days[i - 1]) === DAY ? run + 1 : 1; streak = Math.max(streak, run); }
  const nP = passport?.provinces?.length || 34;
  const a = (id, n, of) => ({ id, n: Math.min(n, of), of, done: n >= of });
  return [
    a("first_city", keys.filter((k) => k.startsWith("city:")).length, 1),
    a("provinces_5", provs.size, 5), a("provinces_17", provs.size, 17), a("provinces_all", provs.size, nP),
    a("landmarks_3", lms, 3), a("landmarks_all", lms, Q.stamps.length),
    a("islands", ["hoang-sa", "truong-sa"].filter((id) => st[`city:${id}`]).length, 2),
    a("trips_10", play.trips.length, 10), a("modes_4", modes.size, 4),
    a("quests_10", done.length, 10), a("quests_50", done.length, 50),
    a("streak_7", streak, 7),
    a("festival", done.some((id) => id.includes(":festival:")) ? 1 : 0, 1),
    a("dusk", done.some((id) => id.includes(":fish:")) ? 1 : 0, 1),
  ];
}
