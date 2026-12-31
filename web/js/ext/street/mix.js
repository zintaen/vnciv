// Who and what is on the road, pure (no DOM; mix.test.mjs checks it in node): the sourced shares of vehicles (the
// classes the catalog's kinds are calibrated to: street/index.js, the shared sim) and the looks of people
// (people/index.js) at close zoom. The vehicles themselves are the catalog's models (data/catalog/vehicle.json); plain
// paints, no brand names, logos or liveries.
//
// The mixes: the share of each kind comes from data where an open source exists (MIX_SOURCES, cited in diversity.json
// and the Almanac), and is a documented illustrative mix where none does (marked "illustrative" below). They follow the
// timeline's year (fewer cars before 2010, no electric scooters before 2018). A mix is the share of vehicles on the road
// drawn by kind, not a traffic count.

import { COLD_C, rainLevel } from "../../core/clock.js";

/** Vehicle kinds. len / wid in "units" (a motorbike's length; buses and trucks drawn shorter than life so they do not
 *  dwarf the map's buildings); speed relative to a motorbike; cls road (bike/car/big); vmax (m/s): the catalog's
 *  motion.speed_mps top (data/catalog/vehicle.json, the archetype with this sticker; core/rules/kinematics.test.mjs keeps
 *  them equal): the shared sim never drives a kind faster (a bicycle at 30 km/h, a motorbike at 77 km/h); lenM, wM (m): the
 *  catalog's true length and width (visual.scale.true_m[2], [0], kept equal likewise): the sim's body, both views' vehicle; major: the
 *  catalog places it by highways only (habitat near highway, no land cover: coaches, container trucks), so the sim
 *  starts it on a trunk or primary road and keeps it on the big roads where it can (kept equal likewise). */
export const VEH = [
  { id: "scooter", label: "Scooter", len: 1, wid: 0.42, speed: 1, cls: "bike", vmax: 14, lenM: 1.86, wM: 0.72 },
  { id: "underbone", label: "Underbone motorbike (xe số)", len: 1, wid: 0.34, speed: 1, cls: "bike", vmax: 14, lenM: 1.82, wM: 0.7 },
  { id: "sport", label: "Manual motorbike", len: 1.1, wid: 0.4, speed: 1.1, cls: "bike", vmax: 14, lenM: 1.96, wM: 0.7 },
  { id: "escooter", label: "Electric scooter", len: 0.95, wid: 0.42, speed: 0.85, cls: "bike", vmax: 14, lenM: 1.88, wM: 0.72 },
  { id: "delivery", label: "Delivery motorbike", len: 1.05, wid: 0.44, speed: 1, cls: "bike", vmax: 14, lenM: 1.82, wM: 0.7 },
  { id: "cargo", label: "Motorbike carrying goods", len: 1.3, wid: 0.9, speed: 0.8, cls: "bike", vmax: 14, lenM: 1.89, wM: 1.06 },
  { id: "bicycle", label: "Bicycle", len: 0.9, wid: 0.2, speed: 0.5, cls: "bike", vmax: 5, lenM: 1.75, wM: 0.56 },
  { id: "xichlo", label: "Cyclo (xích lô)", len: 1.45, wid: 0.62, speed: 0.4, cls: "bike", vmax: 5, lenM: 2.27, wM: 0.92 },
  { id: "sedan", label: "Sedan", len: 2.4, wid: 0.95, speed: 1.15, cls: "car", vmax: 22, lenM: 4.64, wM: 1.99 },
  { id: "hatch", label: "Hatchback", len: 2.0, wid: 0.92, speed: 1.15, cls: "car", vmax: 22, lenM: 3.79, wM: 1.98 },
  { id: "suv", label: "SUV", len: 2.5, wid: 1.05, speed: 1.15, cls: "car", vmax: 22, lenM: 4.58, wM: 2.18 },
  { id: "mpv", label: "Minivan (MPV)", len: 2.5, wid: 1.0, speed: 1.1, cls: "car", vmax: 22, lenM: 4.47, wM: 2.13 },
  { id: "pickup", label: "Pickup truck", len: 2.7, wid: 1.0, speed: 1.1, cls: "car", vmax: 22, lenM: 5.27, wM: 2.11 },
  { id: "taxi", label: "Taxi", len: 2.4, wid: 0.95, speed: 1.15, cls: "car", vmax: 22, lenM: 4.42, wM: 2.02 },
  { id: "bus", label: "City bus", len: 3.4, wid: 1.25, speed: 0.85, cls: "big", vmax: 20, lenM: 9.48, wM: 2.38 },
  { id: "coach", label: "Sleeper coach", len: 3.8, wid: 1.25, speed: 1, cls: "big", vmax: 20, lenM: 12.13, wM: 2.68, major: true },
  { id: "boxtruck", label: "Box truck", len: 2.9, wid: 1.15, speed: 0.9, cls: "big", vmax: 22, lenM: 6.93, wM: 2.09 },
  { id: "container", label: "Container truck", len: 4.2, wid: 1.25, speed: 0.8, cls: "big", vmax: 22, lenM: 15, wM: 2.44, major: true },
];
export const VI = Object.fromEntries(VEH.map((v, i) => [v.id, i]));

// Paints (hex): one shared palette, so a frame's quads batch into a few fills per paint.
export const PAL = [
  "#1f1810", // 0 outline / shadow
  "#e8e4da", "#3a3f48", "#b8322a", "#4a6fa8", "#9aa3ad", "#2d5a3d", "#7a2f2a", "#d9b44a", // 1-8 car paints
  "#d8483a", "#2f6db5", "#e9c547", "#3d9a5b", "#f2efe6", // 9-13 riders' shirts / raincoats
  "#2a2622", // 14 helmet / tyre dark
  "#24303c", // 15 glass
  "#f4f1e8", // 16 white (bus, scooters)
  "#c9c2b0", // 17 light grey plastic
  "#8a5a2e", // 18 wood / cargo bundle
  "#e3cf8a", // 19 straw / sand
  "#ffd85a", // 20 taxi roof sign
  "#2f7f8f", // 21 bus teal
  "#b5452e", // 22 container rust
  "#3c6e9e", // 23 container blue
  "#6f7a3a", // 24 olive tarpaulin
  "#c7d9d2", // 25 e-scooter pastel
  "#5b5f66", // 26 truck cab grey
  "#00a89c", // 27 electric cyan-teal taxi / EV
  "#1d7f46", // 28 emerald fleet taxi
  "#1b4f8a", // 29 urban transit cobalt-blue bus
  "#b92b27", // 30 urban transit crimson-red bus
  "#c4cbd3", // 31 metallic silver
  "#f5f4ef", // 32 pearl white
  "#1d2026", // 33 obsidian black
  "#8e1f24", // 34 metallic ruby red
  "#284b7a", // 35 deep navy blue
  "#4c5159", // 36 titanium graphite grey
  "#2c7858", // 37 courier green
  "#d4a238", // 38 champagne gold
  "#2c8c96", // 39 mint teal e-scooter
  "#9a2e22", // 40 maroon underbone
  "#d4691c", // 41 courier amber-orange
  "#26282d", "#77797c", "#a9aaa6", "#2a3650", "#5d7391", "#a3b7c9", "#b9a688", "#6b5140", "#c49298", "#3f5746", "#7d2b33", "#9db3a4", "#d8cfc0", // 42-54 the street's clothes: black, greys, navy, denim, pale blue, khaki, brown, dusty pink, bottle green, wine, sage, ecru
];
// (a colour as often as it is seen, judged by eye: white, black, grey and navy most, strong ones seldom; not a multiple of three long, agentPaint)
const SHIRTS = [13, 42, 45, 43, 54, 46, 42, 50, 13, 44, 45, 47, 9, 42, 48, 43, 13, 53, 10, 45, 54, 51, 42, 46, 49, 13, 44, 52, 11, 43, 12, 47];

export const VEHICLE_PALETTES = Object.freeze({
  car: [32, 31, 33, 36, 35, 34, 1, 38],
  scooter: [32, 33, 31, 34, 35, 17],
  underbone: [33, 34, 35, 32, 40, 31],
  escooter: [25, 39, 32, 27, 36],
  taxi: [27, 16, 28],
  bus: [21, 30, 29],
  coach: [32, 29, 30, 31],
  delivery: [33, 40, 35, 31],
  bicycle: [3, 4, 6, 32, 33, 17],
  xichlo: [3, 6, 14, 18],
});

export const LIVERY_PRESETS = Object.freeze({
  taxi_ev: { key: "ev_cyan", paint: PAL[27], stripe: "#f4f1e8", stripe2: "#0a4c4b", roofSign: "#72f2e4", scheme: "yellow" },
  taxi_classic: { key: "classic_taxi", paint: PAL[16], stripe: "#1d7f46", stripe2: "#b92b27", roofSign: "#ffd85a", scheme: "yellow" },
  taxi_emerald: { key: "emerald_taxi", paint: PAL[28], stripe: "#f4f1e8", stripe2: "#ffd85a", roofSign: "#ffd85a", scheme: "yellow" },
  bus_teal: { key: "city_bus_teal", paint: PAL[21], stripe: "#f4f1e8", stripe2: "#ffd85a", scheme: "yellow" },
  bus_red: { key: "city_bus_red", paint: PAL[30], stripe: "#f5f4ef", stripe2: "#ffd85a", scheme: "yellow" },
  bus_blue: { key: "city_bus_blue", paint: PAL[29], stripe: "#f5f4ef", stripe2: "#7ec4e8", scheme: "yellow" },
  delivery_green: { key: "courier_green", shirt: PAL[37], box: PAL[37], helmet: PAL[37], scheme: "yellow" },
  delivery_orange: { key: "courier_orange", shirt: PAL[41], box: PAL[41], helmet: PAL[41], scheme: "yellow" },
});

const LIGHT_PAINT_INDICES = new Set([1, 16, 17, 19, 25, 31, 32]);
const TAXI_CYCLE = [LIVERY_PRESETS.taxi_ev, LIVERY_PRESETS.taxi_classic, LIVERY_PRESETS.taxi_emerald];
const BUS_CYCLE = [LIVERY_PRESETS.bus_teal, LIVERY_PRESETS.bus_red, LIVERY_PRESETS.bus_blue];

export { SHIRTS };

/** Deterministic commercial/transit livery preset (generic visual tokens, no brand strings) for an agent. */
export function agentLivery(kind, id = 0) {
  const v = VEH[kind]?.id;
  const idx = Math.abs(Number(id) || 0);
  if (v === "taxi") return TAXI_CYCLE[idx % TAXI_CYCLE.length];
  if (v === "bus") return BUS_CYCLE[idx % BUS_CYCLE.length];
  if (v === "delivery") return idx % 3 === 2 ? LIVERY_PRESETS.delivery_orange : LIVERY_PRESETS.delivery_green;
  return null;
}

/** The paints [body, rider/second] (hex) of a shared-sim agent (core/sim.js kind = VEH index, id): one rule for the
 *  role-play (world.js) and the atlas's 2.5D layer (ext/twofive), so the same vehicle wears the same colours in both. */
export function agentPaint(kind, id) {
  const c = VEH[kind]?.cls, v = VEH[kind]?.id;
  const idx = Math.abs(Number(id) || 0);
  let bodyIdx;
  if (v === "taxi") bodyIdx = VEHICLE_PALETTES.taxi[idx % VEHICLE_PALETTES.taxi.length];
  else if (v === "bus") bodyIdx = VEHICLE_PALETTES.bus[idx % VEHICLE_PALETTES.bus.length];
  else if (v === "coach") bodyIdx = VEHICLE_PALETTES.coach[idx % VEHICLE_PALETTES.coach.length];
  else if (c === "car") bodyIdx = VEHICLE_PALETTES.car[idx % VEHICLE_PALETTES.car.length];
  else if (c === "big") bodyIdx = 16;
  else {
    const bikeTable = VEHICLE_PALETTES[v] || VEHICLE_PALETTES.scooter;
    bodyIdx = bikeTable[idx % bikeTable.length];
  }
  const shirtSlot = (idx * 3) % SHIRTS.length;
  const avoidWhite = c !== "car" && c !== "big" && LIGHT_PAINT_INDICES.has(bodyIdx) && SHIRTS[shirtSlot] === 13;
  const shirtIdx = SHIRTS[(shirtSlot + (avoidWhite ? 1 : 0)) % SHIRTS.length];
  return [PAL[bodyIdx], PAL[shirtIdx]];
}

// --- the mix -----------------------------------------------------------------------------------------------------------
// MIX holds the shares; ext_diversity.py writes the sourced ones into diversity.json (mix), which replaces these
// defaults at load (setMix). The defaults below are the same numbers, so node tests and an offline page agree.
export const MIX = {
  car_share: 0.07829, // registered cars among cars + motorbikes, June 2026 (Traffic Police Department)
  car_share_by_year: [[2004, 0.00137], [2006, 0.00275], [2008, 0.00549], [2010, 0.01785], [2012, 0.02472], [2014, 0.02884],
    [2016, 0.03708], [2018, 0.04532], [2020, 0.06593], [2022, 0.07829], [2026, 0.07829]], // scaled by VHLSS cars / 100 households
  cars_by_region: { all: 5.7, red_river: 7.5, north_mountains: 6.5, central_coast: 5.9, highlands: 8.9, south_east: 4.9, mekong: 1.9 }, // cars per 100 households, VHLSS 2022 table 7.3 (vehmix.json's regions)
  big_share: 0.03, // buses, coaches and trucks among motor vehicles (illustrative: no data found)
  bike_styles: { scooter: 0.4455, underbone: 0.3939, sport: 0.0438, delivery: 0.06, cargo: 0.05 }, // ICCT 2020 sales; delivery/cargo illustrative
  ebike_from: 2018, // electric scooters: share of the two-wheelers on the road = mean of the sales' shares (ICCT, Znews/Nikkei, VOV/MotorcyclesData) over the 14 years one runs; none before
  ebike_by_year: [[2018, 0.0021], [2019, 0.0059], [2020, 0.012], [2021, 0.0191], [2022, 0.0263], [2023, 0.0334], [2024, 0.0406], [2025, 0.0563], [2026, 0.0761]],
  car_bodies: { suv: 0.3805, mpv: 0.1792, sedan: 0.1615, pickup: 0.0787, hatch: 0.13, taxi: 0.07 }, // VAMA 2024 via JETRO; hatch/taxi illustrative
  big_kinds: { bus: 0.25, coach: 0.25, boxtruck: 0.3, container: 0.2 }, // illustrative
  bicycle_by_year: [[1990, 0.85], [2000, 0.4], [2010, 0.12], [2020, 0.05]], // illustrative (no bicycle data found)
};
export function setMix(m) { if (m) for (const k of Object.keys(MIX)) if (m[k] != null) MIX[k] = m[k]; }

const lerpYear = (pairs, y) => {
  if (!pairs?.length) return null;
  if (y <= pairs[0][0]) return pairs[0][1];
  for (let i = 1; i < pairs.length; i++) if (y <= pairs[i][0]) {
    const [y0, v0] = pairs[i - 1], [y1, v1] = pairs[i];
    return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
  }
  return pairs[pairs.length - 1][1];
};

/** Shares by kind for a year (null = now) and place: {tourist: true} adds cyclos; {big: false} leaves out buses and
 *  trucks; region (vehmix.json's): more or fewer cars, as its households own them. Returns a Float32Array of cumulative shares over VEH (last = 1). */
export function mixFor(year, { tourist = false, big = true, region = null } = {}) {
  const y = year ?? new Date().getFullYear();
  const w = new Float32Array(VEH.length);
  const bicycle = lerpYear(MIX.bicycle_by_year, y) ?? 0;
  const all = Math.max(0, lerpYear(MIX.car_share_by_year, y) ?? MIX.car_share), R = MIX.cars_by_region, car = (all * (R[region] ?? R.all)) / R.all;
  const bigS = big ? MIX.big_share * Math.min(1, 0.4 + (0.6 * all) / MIX.car_share) : 0; // fewer trucks and coaches in the years of fewer cars
  const motor = 1 - bicycle, bikes = motor * (1 - car - bigS);
  const e = y >= MIX.ebike_from ? lerpYear(MIX.ebike_by_year, y) ?? 0 : 0;
  // before 2000 nearly every motorbike was an underbone (illustrative); scooters spread in the 2000s
  const old = Math.max(0, Math.min(1, (2008 - y) / 10));
  const st = MIX.bike_styles, stSum = Object.values(st).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(st)) {
    let s = v / stSum;
    if (k === "scooter") s *= 1 - old; else if (k === "underbone") s += (st.scooter / stSum) * old;
    if (k === "delivery") s *= y >= 2016 ? 1 : 0; // app food delivery boxes: illustrative from the mid-2010s
    w[VI[k]] = bikes * (1 - e) * s;
  }
  w[VI.escooter] = bikes * e;
  w[VI.bicycle] = bicycle;
  const cb = MIX.car_bodies, cbSum = Object.values(cb).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(cb)) w[VI[k]] = (motor * car * v) / cbSum;
  const bk = MIX.big_kinds, bkSum = Object.values(bk).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(bk)) w[VI[k]] = (motor * bigS * v) / bkSum;
  if (tourist) w[VI.xichlo] = 0.08; // cyclos in the old quarters (illustrative)
  const tot = w.reduce((a, b) => a + b, 0);
  let c = 0;
  for (let i = 0; i < w.length; i++) { c += w[i] / tot; w[i] = c; }
  w[w.length - 1] = 1;
  return w;
}
/** Kind index for a stable 0..1 draw r from cumulative shares cum. */
export function pick(cum, r) { let i = 0; while (i < cum.length - 1 && r >= cum[i]) i++; return i; }

// --- people ------------------------------------------------------------------------------------------------------------
// A look is a few rects in units of the person's size (centre at 0, 0; head up = −y): [x, y, w, h, paint], paint a PAL
// index into LOOK_PAL (people/index.js appends these colours to its own palette) or "S" for the person's colour.
export const LOOK_PAL = ["#f3e6bf", "#2a2622", "#f6f4ee", "#2c3a5a", "#d8302a", "#ff8a1e", "#f2e23a", "#bdbdb6", "#3d3a36",
  "#5b4636", "#3a4a7a", "#d24a7a", "#2f8f5a", "#e8b84a", "#6a2f8a", "#4a8fd8", "#7a6a58", "#1f3554"];
const NON = 0, HAIR = 1, WSH = 2, NAVY = 3, SCARF = 4, VIS = 5, VISY = 6, GREYH = 7, JACKET = 8, BROWN = 9, INDIGO = 10, PINK = 11,
  GREEN = 12, OCHRE = 13, PURPLE = 14, SKY = 15, KHAKI = 16, DNAVY = 17;
export const LOOKS = {
  // a nón lá over a plain shirt: farmers, vendors
  nonla: { scale: 1, rects: [[-0.28, -0.2, 0.56, 1.0, "S"], [-0.55, -0.42, 1.1, 0.26, NON], [-0.25, -0.62, 0.5, 0.22, NON]] },
  // áo bà ba: a loose plain top and trousers of one colour (the south), nón lá
  baba: { scale: 1, rects: [[-0.3, -0.2, 0.6, 0.55, "S"], [-0.24, 0.35, 0.48, 0.5, "S"], [-0.55, -0.42, 1.1, 0.26, NON], [-0.25, -0.62, 0.5, 0.22, NON]] },
  // áo dài: a long narrow tunic over white trousers, hair
  aodai: { scale: 1, rects: [[-0.24, -0.2, 0.48, 1.05, "S"], [-0.16, 0.85, 0.32, 0.3, WSH], [-0.17, -0.5, 0.34, 0.3, HAIR]] },
  // office: white shirt, dark trousers
  office: { scale: 1, rects: [[-0.27, -0.2, 0.54, 0.5, WSH], [-0.22, 0.3, 0.44, 0.55, NAVY], [-0.17, -0.5, 0.34, 0.3, HAIR]] },
  // worker: high-visibility vest and a hard hat
  worker: { scale: 1, rects: [[-0.28, -0.2, 0.56, 0.9, VIS], [-0.28, 0.12, 0.56, 0.1, VISY], [-0.22, -0.52, 0.44, 0.3, VISY]] },
  // school: a child in a white shirt with a red scarf, dark trousers and a backpack
  school: { scale: 0.68, rects: [[-0.36, -0.12, 0.2, 0.55, "S"], [-0.24, -0.2, 0.48, 0.55, WSH], [-0.1, -0.2, 0.2, 0.16, SCARF], [-0.2, 0.35, 0.4, 0.5, DNAVY], [-0.17, -0.5, 0.34, 0.3, HAIR]] },
  child: { scale: 0.66, rects: [[-0.25, -0.2, 0.5, 0.95, "S"], [-0.17, -0.5, 0.34, 0.3, HAIR]] },
  // older people: grey hair, a little stooped (the head ahead of the body)
  elder: { scale: 0.92, rects: [[-0.26, -0.15, 0.52, 0.95, "S"], [-0.08, -0.48, 0.34, 0.3, GREYH]] },
  // morning exercise: light clothes, grey hair
  exercise: { scale: 0.92, rects: [[-0.26, -0.15, 0.52, 0.5, WSH], [-0.2, 0.35, 0.4, 0.5, "S"], [-0.12, -0.48, 0.34, 0.3, GREYH]] },
  // a raincoat (áo mưa): a wide poncho with a hood, one bright colour
  rain: { scale: 1, rects: [[-0.42, -0.25, 0.84, 1.0, "S"], [-0.2, -0.55, 0.4, 0.34, "S"]] },
  // winter: a dark padded jacket, a scarf, a woolly hat
  winter: { scale: 1, rects: [[-0.33, -0.2, 0.66, 0.72, JACKET], [-0.22, 0.5, 0.44, 0.38, NAVY], [-0.2, -0.24, 0.4, 0.12, "S"], [-0.18, -0.52, 0.36, 0.28, "S"]] },
  // highland market: patterned clothing drawn generically (a dark top with bright woven bands, a head cloth). No
  // particular group's dress is copied and nothing on the map names a group.
  pattern: { scale: 1, rects: [[-0.3, -0.2, 0.6, 1.0, INDIGO], [-0.3, 0.12, 0.6, 0.1, "S"], [-0.3, 0.38, 0.6, 0.1, OCHRE], [-0.3, 0.62, 0.6, 0.12, "S"], [-0.24, -0.55, 0.48, 0.3, "S"]] },
};
export const LOOK_IDS = Object.keys(LOOKS);
/** Colours (LOOK_PAL indices) a look's "S" paint may take. */
export const LOOK_S = {
  nonla: [4, 15, 6, 12, 2], baba: [1, 9, 3, 16, 2], aodai: [2, 2, 4, 15, 13, 11], office: [3], worker: [5], school: [4, 15, 12, 14],
  child: [4, 6, 15, 11, 12], elder: [9, 16, 3, 7, 10], exercise: [4, 3, 12, 15], rain: [15, 6, 12, 4, 14, 11], winter: [4, 13, 12, 7],
  pattern: [4, 11, 12, 6, 14],
};

/** Hours (Vietnam local) when school children are on the way: HCMC's 2025–26 rule (gates 6:30, first period 7:00–8:00,
 *  morning ends from 10:30, afternoon ends 16:00–17:00; VOH, diversity.json), used for the whole country. */
export const schoolTrip = (h) => (h >= 6 && h < 8) || (h >= 15.83 && h < 17.5) || (h >= 10.5 && h < 11.5);
/** Older people's exercise in the parks at first light (illustrative). */
export const exerciseLevel = (h) => (h <= 4.75 || h >= 7.25 ? 0 : h < 5.25 ? (h - 4.75) / 0.5 : h <= 6.5 ? 1 : (7.25 - h) / 0.75);

/**
 * Pick a look for one person: ctx "field" | "market" | "commute" | "festival" | "exercise"; r1, r2 stable 0..1 draws;
 * env {h (local hour), south (bool), highland (bool), city (bool), rain (mm/h or NaN), temp (°C or NaN)}.
 * Returns a LOOK_IDS index. The shares are illustrative (no survey of who wears what); the weather is GFS.
 */
export function lookFor(ctx, r1, r2, env) {
  const id = (s) => LOOK_IDS.indexOf(s);
  if (ctx !== "festival" && rainLevel(env.rain) > 0 && r2 < 0.85) return id("rain");
  const cold = env.temp < COLD_C;
  let k;
  if (ctx === "exercise") k = r1 < 0.8 ? "exercise" : "office";
  else if (ctx === "festival") k = r1 < 0.3 ? "aodai" : r1 < 0.5 ? "child" : r1 < 0.65 ? "elder" : "nonla";
  else if (ctx === "commute") {
    const kids = schoolTrip(env.h) ? 0.32 : 0.04;
    k = r1 < kids ? "school" : r1 < kids + 0.05 && env.city ? "aodai" : r1 < kids + 0.3 ? "office" : r1 < kids + 0.4 ? "worker" : r1 < kids + 0.48 ? "elder" : "nonla";
  } else if (ctx === "market") {
    k = env.highland && r1 < 0.55 ? "pattern" : r1 < 0.2 ? "elder" : r1 < 0.28 ? "child" : env.south && r1 < 0.6 ? "baba" : "nonla";
  } else k = r1 < 0.12 ? "elder" : env.south && r1 < 0.5 ? "baba" : "nonla"; // field
  if (cold && k !== "pattern" && k !== "worker" && r2 < 0.75) k = k === "school" || k === "child" ? "school" : "winter";
  return id(k);
}

/**
 * Weather per map cell from a GFS doc (ext/atmos now.json): {cell, nx, ny, rain: Float32Array, temp: Float32Array}.
 * toLonLat(x, y) → [lon, lat]. Nearest GFS point (0.5°) for each cell of `cell` map units. null without a doc.
 */
export function weatherGrid(doc, width, height, cell, toLonLat) {
  if (!doc?.grid || !doc.t) return null;
  const g = doc.grid, nx = Math.ceil(width / cell), ny = Math.ceil(height / cell);
  const rain = new Float32Array(nx * ny).fill(NaN), temp = new Float32Array(nx * ny).fill(NaN);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [lon, lat] = toLonLat((i + 0.5) * cell, (j + 0.5) * cell);
    const gi = Math.round((lat - g.lat0) / g.step), gj = Math.round((lon - g.lon0) / g.step);
    if (gi < 0 || gj < 0 || gi >= g.nlat || gj >= g.nlon) continue;
    const k = gi * g.nlon + gj;
    rain[j * nx + i] = doc.rain?.[k] ?? NaN; temp[j * nx + i] = doc.t[k] ?? NaN;
  }
  return { cell, nx, ny, rain, temp };
}
/** Weather at map x, y from weatherGrid into out {rain, temp} (NaN where unknown). */
export function weatherAt(wg, x, y, out) {
  out.rain = out.temp = NaN;
  if (!wg) return out;
  const i = Math.floor(x / wg.cell), j = Math.floor(y / wg.cell);
  if (i < 0 || j < 0 || i >= wg.nx || j >= wg.ny) return out;
  out.rain = wg.rain[j * wg.nx + i]; out.temp = wg.temp[j * wg.nx + i];
  return out;
}
