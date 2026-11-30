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
//   registerKinds / kindsFor    the registry of entity kinds (people looks, vehicles, boats, animals, stalls) with their
//                               regions, months and hours: filled here with the existing kinds; the divassets stream's
//                               model metadata merges in through registerKinds
//
// Every hour window, group size and share here is ILLUSTRATIVE (a typical day, not a survey): both views label the
// figures so. The days come from data (lunar calendar computed by core/moon, seasons.json festivals), the weather from
// GFS (stale = neutral), the places from OpenStreetMap.
import { vnParts, solarToLunar, festivalsOn, rainLevel } from "./clock.js";
import { hashStr, rng } from "./util.js";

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
export const HOT_C = 33, COLD_C = 18, WINDY_KMH = 39; // (39 km/h: Beaufort 6, a strong breeze: small boats stay in)
/** w: {t °C, mm, ws km/h} (core/clock freshWeather) or null (stale: the neutral state) →
 *  {rain 0..1, raincoat (share in rain gear), umbrella (share), hot, cold, windy, wet (sheen)}. */
export function moodOf(w) {
  const rain = w ? rainLevel(w.mm) : 0, t = w?.t ?? 27;
  return { rain, raincoat: rain > 0 ? 0.6 + 0.25 * rain : 0, umbrella: rain > 0 ? 0.3 : t >= HOT_C ? 0.12 : 0,
    hot: t >= HOT_C, cold: t < COLD_C, windy: (w?.ws ?? 0) >= WINDY_KMH, wet: rain > 0 };
}

// --- regions ----------------------------------------------------------------------------------------------------------------
export const REGIONS = ["north", "central", "south", "highlands", "mekong", "coast", "islands"];
const OF_VEH = { red_river: "north", north_mountains: "north", central_coast: "central", highlands: "highlands", south_east: "south", mekong: "mekong" };
/** place {vr (vehmix region id), lat, elev (m), coast, island} → one of REGIONS. Islands and coasts first (a fishing
 *  harbour's life is the sea's), then the northern mountains above 300 m join the highlands. */
export function regionOf({ vr = null, lat = 16, elev = 0, coast = false, island = false } = {}) {
  if (island) return "islands";
  if (coast) return "coast";
  if (vr === "north_mountains" && elev >= 300) return "highlands";
  return OF_VEH[vr] || (lat > 16.2 ? "north" : lat > 11.6 ? "central" : lat < 10.7 ? "mekong" : "south");
}
/** vehmix.json's region of map point (x, y): the nearest former provincial seat's (its rule), or null. */
export function vehRegionAt(doc, x, y) {
  let best = null, bd = Infinity;
  for (const f of doc?.former_provinces || []) { const d = (f.x - x) ** 2 + (f.y - y) ** 2; if (d < bd) { bd = d; best = f.region; } }
  return best;
}

// --- the kinds registry ---------------------------------------------------------------------------------------------------
// id → {cat: person | vehicle | boat | animal | stall, regions (null = everywhere), months (null = all year), hours
// [from, to) (null = all day), when ("tet" | "tetRun" | "trungThu" | "rain"), w (relative weight), asset (role-play kit
// name), sprite (2D atlas id), src ("illustrative" or a source id)}. Filled with what exists today; divassets' model
// metadata (region / season / time suitability) merges in with registerKinds([{id, …}]).
const KINDS = new Map();
export function registerKinds(rows) { for (const r of rows || []) KINDS.set(r.id, { w: 1, regions: null, months: null, hours: null, when: null, src: "illustrative", ...KINDS.get(r.id), ...r }); }
export const kindInfo = (id) => KINDS.get(id) || null;
const A = (cat, rows) => rows.map(([id, regions, w = 1, extra = {}]) => ({ id, cat, regions, w, ...extra }));
registerKinds([
  ...A("boat", [["boat_thung", ["central", "coast"], 3, { sprite: "thung" }], ["boat_trawler", ["coast", "central", "islands", "north"], 2, { sprite: "trawler" }],
    ["boat_ghe", ["mekong", "south", "central"], 2, { sprite: "ghe" }], ["boat_sampan", ["mekong", "south", "north"], 2, { sprite: "sampan" }],
    ["boat_barge", ["north", "mekong"], 1, { sprite: "barge" }], ["boat_ghebau", ["central", "coast"], 1, { sprite: "ghe_bau" }]]),
  ...A("animal", [["buffalo", ["north", "central", "highlands"], 2, { hours: [5, 18.5] }], ["duck", ["mekong", "north", "south"], 3, { hours: [5.5, 18] }], ["chicken", null, 2], ["dog", null, 1],
    ["egret", ["north", "mekong", "central"], 1, { hours: [5.5, 18.5] }], ["swiftlet", ["central", "coast", "islands"], 1, { hours: [17, 19] }], ["horse_pack", ["highlands"], 1, { sprite: "packhorse" }]]),
  ...A("stall", [["market_stall", null, 3], ["stall_cart", null, 2], ["pho_stall", ["north", "central"], 2], ["tra_da", ["north"], 2],
    ["ganh_hang_rong", null, 2], ["cay_dao", ["north", "highlands"], 3, { when: "tetRun" }], ["cay_quat", ["north", "central"], 2, { when: "tetRun" }],
    ["long_den", null, 2, { when: "trungThu" }]]),
  ...A("person", [["nonla", null, 3], ["baba", ["south", "mekong"], 3], ["aodai", null, 1], ["office", ["north", "south", "central"], 2], ["worker", null, 1],
    ["pattern", ["highlands"], 3], ["elder", null, 2], ["school", null, 1, { hours: [6, 18] }], ["rain", null, 0, { when: "rain" }],
    ["winter", ["north", "highlands"], 0, { months: [12, 1, 2] }]]),
  ...A("vehicle", [["congnong", ["north", "central", "highlands"], 1], ["xebo", ["central", "highlands"], 1], ["bagac", ["mekong", "south", "north"], 1],
    ["packhorse", ["highlands"], 1], ["xeom", null, 1], ["ridehail", ["north", "south", "central"], 2], ["courier", null, 1],
    ["moto_tet", null, 1, { when: "tetRun" }], ["rain_bike", null, 0, { when: "rain" }]]),
]);
/** Kinds of a category that suit ctx {region, month, h, day (dayOf), mood (moodOf)}: [{id, w}] (weights > 0). */
export function kindsFor(cat, { region = null, month = 0, h = 12, day = null, mood = null } = {}) {
  const out = [];
  for (const k of KINDS.values()) {
    if (k.cat !== cat || (k.regions && region && !k.regions.includes(region))) continue;
    if (k.months && month && !k.months.includes(month)) continue;
    if (k.hours && !(h >= k.hours[0] && h < k.hours[1])) continue;
    let w = k.w;
    if (k.when === "rain") w = mood?.rain > 0 ? 4 * mood.raincoat : 0;
    else if (k.when) w = day?.[k.when] ? w * 2 : 0;
    if (region === "mekong" && month >= 9 && month <= 11) w *= cat === "boat" ? 2.5 : cat === "vehicle" ? 0.6 : 1; // the flood season: boats instead of bikes (illustrative)
    if (w > 0) out.push({ id: k.id, w });
  }
  return out;
}
/** One kind from kindsFor(cat, ctx) by a stable draw r (0..1), or null. */
export function pickKind(cat, ctx, r) {
  const ks = kindsFor(cat, ctx);
  let s = 0;
  for (const k of ks) s += k.w;
  for (const k of ks) { r -= k.w / s; if (r < 0) return k.id; }
  return ks.length ? ks[ks.length - 1].id : null;
}

// --- activities -------------------------------------------------------------------------------------------------------------
// at: place kinds; hours: [[a, b, c, d, peak]] (trap windows, peak 0..1, default 1), wkHours replacing them at weekends;
// form: how the group stands (FORMS); n: [min, max] people; g: groups at most per place; who: the people (elder adult child
// vendor office student worker fisher); pose: the 3D clip (chars.js: idle talk sit play sell vendor farm; walk for
// strollers); wx: how the weather changes it (out | cover | trade | shade | sea); props: kit models (3D) at the group.
// Day modifiers: wk (weekend), off0 (none on days off: offices, campuses), ram (lunar 1st and 15th), tet, tetRun,
// trungThu (multipliers; 0 = not then; a value on tetRun / trungThu without hours outside = only then).
const W = (a, b, c, d, k = 1) => [a, b, c, d, k];
export const ACTS = [
  // parks and lakes
  { id: "taichi", at: ["park", "lake"], hours: [W(4.75, 5.25, 6.5, 7.25)], form: "ring", n: [6, 12], g: 1, who: "elder", pose: "idle", wx: "out", wk: 1.2, vi: "Tập dưỡng sinh buổi sớm", en: "Dawn exercise" },
  { id: "dance", at: ["park", "lake"], hours: [W(5, 5.5, 6.25, 6.75, 0.8), W(18.5, 19, 20.5, 21)], form: "rows", n: [8, 16], g: 1, who: "adult", pose: "play", wx: "out", wk: 1.4, vi: "Nhảy dân vũ", en: "Line dancing" },
  { id: "badminton", at: ["park"], hours: [W(5, 5.5, 6.75, 7.25), W(16.5, 17, 18.5, 19)], form: "pair", n: [2, 4], g: 3, who: "adult", pose: "play", wx: "out", wk: 1.5, vi: "Đánh cầu lông", en: "Badminton" },
  { id: "dacau", at: ["park", "lake"], hours: [W(5.5, 6, 7, 7.5), W(16, 16.5, 18, 18.5)], form: "ring", n: [4, 6], g: 2, who: "adult", pose: "play", wx: "out", wk: 1.3, vi: "Đá cầu", en: "Shuttlecock kicking (đá cầu)" },
  { id: "kids", at: ["park", "lake"], hours: [W(16.5, 17, 18.75, 19.5)], wkHours: [W(7.5, 8, 10.5, 11), W(16, 16.5, 19, 19.75)], form: "ring", n: [3, 6], g: 2, who: "child", pose: "play", wx: "out", vi: "Trẻ con chơi đùa", en: "Children playing" },
  { id: "shade", at: ["park", "lake", "pagoda"], hours: [W(14, 14.5, 16.5, 17, 0.7)], form: "table", n: [3, 5], g: 2, who: "elder", pose: "sit", wx: "shade", props: ["table_plastic", "stool_plastic"], vi: "Ngồi hóng mát, uống trà", en: "Tea in the shade" },
  { id: "stroll", at: ["park", "lake", "beach"], hours: [W(5, 5.5, 6.5, 7.25, 0.7), W(17.5, 18.5, 21, 22.75)], form: "stroll", n: [4, 12], g: 2, who: "adult", pose: "walk", wx: "out", wk: 1.4, tet: 1.6, vi: "Đi dạo", en: "A walk" },
  { id: "lanterns", at: ["park", "lake", "street"], hours: [W(18.25, 18.75, 21, 21.75)], trungThu: 1, form: "stroll", n: [5, 10], g: 1, who: "child", pose: "walk", wx: "out", vi: "Rước đèn Trung thu", en: "Mid-Autumn lantern walk" },
  { id: "liondance", at: ["park", "street", "market"], hours: [W(18.5, 19, 21, 21.5)], trungThu: 1, form: "ring", n: [6, 10], g: 1, who: "child", pose: "play", wx: "out", vi: "Múa lân", en: "Lion dance" },
  // markets
  { id: "vendors", at: ["market"], hours: [W(4.5, 5.5, 8.5, 11), W(15.5, 16.5, 18, 19.5, 0.5)], form: "stall", n: [2, 4], g: 8, who: "vendor", pose: "sell", wx: "trade", tet: 0.2, tetRun: 1.4, props: ["market_stall"], vi: "Bán hàng, mặc cả", en: "Selling and bargaining" },
  { id: "bargain", at: ["market", "harbour"], hours: [W(5, 6, 8.5, 10.5), W(16, 16.5, 18, 19, 0.5)], form: "ring", n: [2, 3], g: 4, who: "adult", pose: "talk", wx: "trade", tet: 0.2, vi: "Mặc cả", en: "Bargaining" },
  { id: "porters", at: ["market"], hours: [W(4.5, 5, 8, 9.5)], form: "stroll", n: [2, 5], g: 1, who: "vendor", pose: "vendor", wx: "trade", tet: 0, props: ["ganh_hang_rong"], vi: "Gánh hàng", en: "Carrying goods on a shoulder pole" },
  { id: "flowers", at: ["market", "street"], hours: [W(7, 8, 21, 22.5)], tetRun: 1, form: "stall", n: [2, 3], g: 4, who: "vendor", pose: "sell", wx: "trade", props: ["cay_dao", "cay_quat"], vi: "Chợ hoa Tết", en: "Tết flower market" },
  { id: "lanternstall", at: ["market", "street"], hours: [W(16, 17, 21.5, 22.5)], trungThu: 1, form: "stall", n: [2, 3], g: 2, who: "vendor", pose: "sell", wx: "trade", props: ["long_den"], vi: "Hàng đèn lồng Trung thu", en: "Mid-Autumn lantern stall" },
  { id: "nightmarket", at: ["market"], hours: [W(17.5, 18.5, 22, 23)], night: 1, form: "stall", n: [2, 4], g: 6, who: "vendor", pose: "sell", wx: "trade", props: ["stall_cart"], vi: "Chợ đêm", en: "Night market" },
  // the sidewalk
  { id: "breakfast", at: ["street"], hours: [W(5.75, 6.25, 8.25, 9.25)], wkHours: [W(6.25, 7, 9.5, 10.5)], form: "table", n: [3, 6], g: 1, who: "adult", pose: "sit", wx: "cover", tet: 0.4, props: ["table_plastic", "stool_plastic", "pho_stall"], vi: "Ăn sáng vỉa hè", en: "Street breakfast" },
  { id: "coffee", at: ["street", "lake"], hours: [W(6.5, 7, 9, 9.75), W(14, 14.75, 16.5, 17.25, 0.8)], wkHours: [W(7, 8, 11, 12), W(14, 15, 17, 18)], form: "table", n: [2, 5], g: 1, who: "adult", pose: "sit", wx: "cover", wk: 1.4, props: ["table_plastic", "stool_plastic", "tra_da"], vi: "Cà phê, trà đá vỉa hè", en: "Sidewalk coffee and iced tea" },
  { id: "lunch", at: ["street"], hours: [W(10.75, 11.25, 12.5, 13.25)], form: "table", n: [3, 6], g: 1, who: "office", pose: "sit", wx: "cover", off0: 1, props: ["table_plastic", "stool_plastic", "stall_cart"], vi: "Ăn trưa", en: "Lunch break" },
  { id: "nap", at: ["street", "market"], hours: [W(12, 12.25, 13.25, 13.75)], form: "ring", n: [1, 2], g: 1, who: "vendor", pose: "sit", wx: "cover", props: ["stool_plastic"], vi: "Nghỉ trưa", en: "A midday rest" },
  { id: "streetfood", at: ["street"], hours: [W(16.5, 17.5, 22.5, 23.5)], form: "table", n: [3, 6], g: 1, who: "adult", pose: "sit", wx: "cover", wk: 1.3, props: ["table_plastic", "stool_plastic", "stall_cart"], vi: "Ăn tối vỉa hè", en: "Evening street food" },
  { id: "xeom", at: ["street", "market"], hours: [W(6, 7, 19, 21, 0.6)], form: "ring", n: [2, 3], g: 1, who: "adult", pose: "talk", wx: "cover", vi: "Xe ôm chờ khách", en: "Motorbike-taxi riders waiting" },
  // worship (pagodas, temples, communal houses: incense on rằm and mùng 1; churches on Sunday)
  { id: "incense", at: ["pagoda"], hours: [W(5.5, 6, 9, 10.5, 0.25), W(16, 16.5, 19, 20, 0.25)], ram: 4, tet: 4, form: "line", n: [3, 8], g: 2, who: "adult", pose: "idle", wx: "cover", vi: "Thắp hương", en: "Offering incense" },
  { id: "gatevendors", at: ["pagoda"], hours: [W(5.5, 6, 10, 11), W(16, 17, 19.5, 20.5)], ram: 1, tet: 1, onlyDays: 1, form: "stall", n: [2, 3], g: 2, who: "vendor", pose: "sell", wx: "trade", props: ["market_stall"], vi: "Bán hoa, hương trước cổng", en: "Flowers and incense sold at the gate" },
  { id: "mass", at: ["church"], hours: [W(4.75, 5, 6.5, 7), W(16.75, 17, 18.75, 19.25)], sunday: 1, form: "line", n: [6, 14], g: 2, who: "adult", pose: "idle", wx: "cover", vi: "Đi lễ Chủ nhật", en: "Sunday service" },
  // harbours and beaches
  { id: "unload", at: ["harbour"], hours: [W(3.5, 4.5, 7, 8.5)], form: "line", n: [4, 8], g: 2, who: "fisher", pose: "vendor", wx: "sea", props: ["boat_trawler"], vi: "Bốc cá lên bến", en: "Unloading the catch" },
  { id: "nets", at: ["harbour", "beach"], hours: [W(13.5, 14.5, 16.5, 17.5)], form: "ring", n: [2, 4], g: 2, who: "fisher", pose: "farm", wx: "shade", windy: 1.6, vi: "Vá lưới", en: "Mending nets" },
  { id: "swim", at: ["beach"], hours: [W(4.75, 5.25, 6.75, 7.5), W(16, 16.5, 18, 18.75)], form: "ring", n: [4, 10], g: 2, who: "adult", pose: "play", wx: "out", wk: 1.5, windy: 0.2, vi: "Tắm biển", en: "A swim in the sea" },
  // regional character and the calendar (regions: the place's region; months: solar; lunar: [[month, day0, day1]];
  // wd: weekdays; cold / windy: only in that weather; weekly: only on the market's own weekday, livelihood.json)
  { id: "weekly", at: ["market"], hours: [W(5, 6, 11, 13)], weekly: 1, form: "stall", n: [2, 4], g: 10, who: "vendor", pose: "sell", wx: "trade", props: ["market_stall"], vi: "Phiên chợ tuần", en: "Weekly market day" },
  { id: "floating", at: ["floating"], hours: [W(4.5, 5.25, 8, 10)], form: "stall", n: [2, 3], g: 8, who: "vendor", pose: "sell", wx: "trade", props: ["boat_ghe"], vi: "Chợ nổi lúc bình minh", en: "Floating market at dawn" },
  { id: "fishsauce", at: ["harbour"], regions: ["central", "coast", "islands"], hours: [W(6, 7, 10.5, 11.5)], form: "rows", n: [3, 6], g: 1, who: "fisher", pose: "farm", wx: "shade", vi: "Sân phơi, ủ nước mắm", en: "Fish-sauce yard" },
  { id: "typhoonprep", at: ["harbour", "street"], regions: ["central", "coast", "islands", "north"], months: [8, 9, 10, 11], windy: 1, onlyWindy: 1, hours: [W(6, 7, 17, 18.5)], form: "line", n: [3, 6], g: 2, who: "fisher", pose: "farm", wx: "cover", vi: "Chằng chống nhà cửa, kéo thuyền trước bão", en: "Making boats and houses fast before a storm" },
  { id: "brazier", at: ["street", "market"], regions: ["north", "highlands"], cold: 1, hours: [W(5.5, 6, 8, 9, 0.7), W(18, 19, 22, 23)], form: "ring", n: [3, 5], g: 1, who: "adult", pose: "sit", wx: "cover", props: ["stool_plastic"], vi: "Sưởi bên bếp than", en: "Warming hands at a brazier" },
  { id: "hammock", at: ["street"], regions: ["south", "mekong"], hours: [W(10, 11, 15.5, 17)], form: "ring", n: [2, 4], g: 1, who: "adult", pose: "sit", wx: "shade", vi: "Quán cà phê võng", en: "A hammock café" },
  { id: "chess", at: ["street", "park"], hours: [W(8, 8.5, 10.5, 11.5, 0.7), W(14.5, 15, 17, 17.75, 0.7)], form: "table", n: [2, 4], g: 1, who: "elder", pose: "sit", wx: "cover", props: ["table_plastic", "stool_plastic"], vi: "Đánh cờ ở quán nước", en: "Chess at a tea stall" },
  { id: "offering", at: ["street"], hours: [W(6, 6.5, 8, 8.5), W(17, 17.5, 19, 19.5)], onlyDays: 1, form: "ring", n: [1, 2], g: 1, who: "adult", pose: "idle", wx: "cover", vi: "Thắp hương trước cửa hàng ngày rằm, mùng một", en: "Shop offerings on the 1st and 15th" },
  { id: "votive", at: ["street", "pagoda"], lunar: [[7, 14, 15]], hours: [W(15, 16, 20, 21)], form: "ring", n: [2, 4], g: 1, who: "adult", pose: "idle", wx: "cover", vi: "Đốt vàng mã rằm tháng Bảy", en: "Burning votive paper (lunar 7/15)" },
  { id: "wedding", at: ["street"], months: [9, 10, 11, 12, 1], wd: [0, 6], hours: [W(8, 8.5, 10.5, 11, 0.35)], form: "line", n: [8, 14], g: 1, who: "adult", pose: "walk", wx: "out", vi: "Rước dâu", en: "A wedding procession" },
  { id: "drying", at: ["street"], dry: 1, hours: [W(7, 8, 15, 16.5)], form: "rows", n: [2, 4], g: 1, who: "adult", pose: "farm", wx: "out", props: ["lua_phoi"], vi: "Phơi lúa, phơi cà phê bên đường", en: "Drying rice or coffee by the road" },
  { id: "kites", at: ["park", "beach"], months: [5, 6, 7, 8], hours: [W(16, 16.75, 18.25, 18.75)], form: "ring", n: [3, 6], g: 1, who: "child", pose: "play", wx: "out", windy: 1.2, vi: "Thả diều mùa hè", en: "Flying kites in summer" },
  { id: "volley", at: ["park"], hours: [W(16.25, 16.75, 18.25, 18.75)], form: "pair", n: [4, 4], g: 1, who: "adult", pose: "play", wx: "out", vi: "Bóng chuyền buổi chiều", en: "Evening volleyball" },
  { id: "flag", at: ["campus"], wd: [1], hours: [W(6.75, 7, 7.5, 7.75)], off0: 1, form: "rows", n: [10, 20], g: 1, who: "student", pose: "idle", wx: "out", vi: "Chào cờ sáng thứ Hai", en: "Monday flag ceremony" },
  // campuses (OpenStreetMap universities): arriving and leaving
  { id: "campus", at: ["campus"], hours: [W(6.25, 6.75, 7, 7.5), W(11.25, 11.5, 11.75, 12.25), W(16.75, 17, 17.5, 18)], off0: 1, form: "ring", n: [3, 6], g: 3, who: "student", pose: "talk", wx: "cover", vi: "Sinh viên tan học", en: "Students between classes" },
];
export const ACT = Object.fromEntries(ACTS.map((a) => [a.id, a]));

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
const DRY = { north: [6, 10], central: [4, 8], mekong: [3, 7, 11], south: [3, 11], highlands: [11, 12, 1] };
export const dryingNow = (region, m) => !!DRY[region]?.includes(m);

// --- forms: where each member of a group stands (metres, x east / y north; face = the heading in radians) -------------------
export const BODY = 0.35; // a person's footprint radius (m); members stand at least 2 × BODY apart
/** The n member slots of a group of form f, facing direction phi: [{x, y, face, seat}] and its extent (m). */
export function formOf(f, n, phi) {
  const out = [], c = Math.cos(phi), s = Math.sin(phi);
  const put = (u, v, face, seat = false) => out.push({ x: u * c - v * s, y: u * s + v * c, face, seat });
  if (f === "ring") {
    const r = Math.max(0.75, (n * 0.95) / (2 * Math.PI));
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
export const PLACE_R = { park: 28, lake: 34, market: 22, street: 3.5, pagoda: 14, church: 14, harbour: 26, beach: 34, campus: 16, floating: 40 };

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
      const rank = (g + 0.15 + 0.7 * rr()) / G, phi = rr() * 2 * Math.PI;
      if (a.form === "stroll") {
        const lr = r * 0.9 + 1.2 * loops;
        if (ok && ![...Array(24)].every((_, k) => ok(Math.cos(k * 0.2618) * lr, Math.sin(k * 0.2618) * lr, BODY))) continue;
        loops++;
        groups.push({ act: a.id, g, rank, x: 0, y: 0, phi, ext: 0, loop: lr, dir: rr() < 0.5 ? 1 : -1, v: 0.9 + 0.4 * rr(), slots: [] });
        continue;
      }
      const { slots, ext } = formOf(a.form, a.n[1], phi);
      for (let k = 0; k < 30; k++) {
        const d = place.kind === "street" ? 0 : Math.sqrt(rr()) * Math.max(0, r * 0.8 - ext), t = rr() * 2 * Math.PI, x = Math.cos(t) * d, y = Math.sin(t) * d;
        if (place.kind !== "street" && groups.some((q) => !q.loop && Math.hypot(q.x - x, q.y - y) < q.ext + ext + 1)) continue; // (a sidewalk spot holds one group at a time: sceneAt)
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
  out.x = Math.cos(ang) * q.loop; out.y = Math.sin(ang) * q.loop; out.face = ang + q.dir * Math.PI / 2;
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
