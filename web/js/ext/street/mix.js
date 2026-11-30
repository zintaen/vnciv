// Who and what is on the road, pure (no DOM; mix.test.mjs checks it in node): the variety of vehicles (street/index.js)
// and of people (people/index.js) at close zoom.
//
// Generic shapes only: every vehicle and boat is a few plain top-down quads in plain paints, and every person a few
// rects. No brand names, logos, liveries or trademark-like designs (taxis carry only a plain roof sign; delivery boxes
// plain colours; nothing copies a maker's or a company's look).
//
// The mixes: the share of each kind comes from data where an open source exists (MIX_SOURCES, cited in diversity.json
// and the Almanac), and is a documented illustrative mix where none does (marked "illustrative" below). They follow the
// timeline's year (fewer cars before 2010, no electric scooters before 2018). A mix is the share of vehicles on the road
// drawn by kind, not a traffic count.

/** Vehicle kinds. len / wid in "units" (a motorbike's length; buses and trucks drawn shorter than life so they do not
 *  dwarf the map's buildings); speed relative to a motorbike; cls road (bike/car/big). */
export const VEH = [
  { id: "scooter", label: "Scooter", len: 1, wid: 0.42, speed: 1, cls: "bike" },
  { id: "underbone", label: "Underbone motorbike (xe số)", len: 1, wid: 0.34, speed: 1, cls: "bike" },
  { id: "sport", label: "Manual motorbike", len: 1.1, wid: 0.4, speed: 1.1, cls: "bike" },
  { id: "escooter", label: "Electric scooter", len: 0.95, wid: 0.42, speed: 0.85, cls: "bike" },
  { id: "delivery", label: "Delivery motorbike", len: 1.05, wid: 0.44, speed: 1, cls: "bike" },
  { id: "cargo", label: "Motorbike carrying goods", len: 1.3, wid: 0.9, speed: 0.8, cls: "bike" },
  { id: "bicycle", label: "Bicycle", len: 0.9, wid: 0.2, speed: 0.5, cls: "bike" },
  { id: "xichlo", label: "Cyclo (xích lô)", len: 1.45, wid: 0.62, speed: 0.4, cls: "bike" },
  { id: "sedan", label: "Sedan", len: 2.4, wid: 0.95, speed: 1.15, cls: "car" },
  { id: "hatch", label: "Hatchback", len: 2.0, wid: 0.92, speed: 1.15, cls: "car" },
  { id: "suv", label: "SUV", len: 2.5, wid: 1.05, speed: 1.15, cls: "car" },
  { id: "mpv", label: "Minivan (MPV)", len: 2.5, wid: 1.0, speed: 1.1, cls: "car" },
  { id: "pickup", label: "Pickup truck", len: 2.7, wid: 1.0, speed: 1.1, cls: "car" },
  { id: "taxi", label: "Taxi", len: 2.4, wid: 0.95, speed: 1.15, cls: "car" },
  { id: "bus", label: "City bus", len: 3.4, wid: 1.25, speed: 0.85, cls: "big" },
  { id: "coach", label: "Sleeper coach", len: 3.8, wid: 1.25, speed: 1, cls: "big" },
  { id: "boxtruck", label: "Box truck", len: 2.9, wid: 1.15, speed: 0.9, cls: "big" },
  { id: "container", label: "Container truck", len: 4.2, wid: 1.25, speed: 0.8, cls: "big" },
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
];
const CAR_PAINTS = [1, 1, 1, 2, 2, 5, 3, 4, 6, 7]; // white and dark most common (illustrative)
const BIKE_PAINTS = [2, 14, 3, 16, 4, 5];
const SHIRTS = [9, 10, 11, 12, 13];

// Parts of each kind: [from, to] along the length (−0.5 … 0.5, +x forward), width (fraction of the kind's wid),
// paint (number = PAL index, "B" the vehicle's paint, "S" the rider's shirt), layer (1 body, 2 cabin/detail, 3 top).
// The outline (layer 0) is drawn for every vehicle from len × wid.
const PARTS = {
  scooter: [[-0.45, 0.45, 0.8, "B", 1], [-0.1, 0.25, 1, "S", 2], [0.05, 0.22, 0.7, 14, 3]],
  underbone: [[-0.48, 0.48, 0.55, "B", 1], [-0.12, 0.22, 1, "S", 2], [0.02, 0.2, 0.7, 14, 3]],
  sport: [[-0.48, 0.48, 0.6, "B", 1], [0.1, 0.35, 0.8, 14, 2], [-0.12, 0.18, 1, "S", 2], [-0.02, 0.15, 0.7, 14, 3]],
  escooter: [[-0.45, 0.45, 0.8, "B", 1], [-0.1, 0.25, 1, "S", 2], [0.05, 0.22, 0.7, 16, 3]],
  delivery: [[-0.45, 0.45, 0.75, "B", 1], [-0.48, -0.15, 1, "C", 2], [-0.05, 0.25, 0.95, "S", 2], [0.08, 0.24, 0.65, 14, 3]],
  cargo: [[-0.3, 0.42, 0.35, "B", 1], [-0.5, -0.05, 1, 18, 2], [-0.45, -0.1, 0.6, "C", 3], [0.02, 0.28, 0.45, "S", 2], [0.1, 0.25, 0.32, 14, 3]],
  bicycle: [[-0.5, 0.5, 0.5, 14, 1], [-0.1, 0.2, 2, "S", 2]],
  xichlo: [[-0.5, 0.5, 0.3, 14, 1], [0.05, 0.5, 1, "B", 2], [0.2, 0.48, 0.85, 15, 3], [-0.45, -0.15, 0.6, "S", 2]],
  sedan: [[-0.5, 0.5, 1, "B", 1], [-0.25, 0.2, 0.82, 15, 2], [-0.18, 0.12, 0.7, "B", 3]],
  hatch: [[-0.5, 0.5, 1, "B", 1], [-0.42, 0.18, 0.82, 15, 2], [-0.35, 0.1, 0.7, "B", 3]],
  suv: [[-0.5, 0.5, 1, "B", 1], [-0.4, 0.22, 0.84, 15, 2], [-0.34, 0.15, 0.72, "B", 3]],
  mpv: [[-0.5, 0.5, 1, "B", 1], [-0.46, 0.3, 0.84, 15, 2], [-0.4, 0.22, 0.72, "B", 3]],
  pickup: [[-0.5, 0.5, 1, "B", 1], [-0.08, 0.25, 0.84, 15, 2], [-0.47, -0.12, 0.8, 14, 2], [-0.02, 0.2, 0.72, "B", 3]],
  taxi: [[-0.5, 0.5, 1, "B", 1], [-0.25, 0.2, 0.82, 15, 2], [-0.18, 0.12, 0.7, "B", 3], [-0.04, 0.04, 0.4, 20, 3]],
  bus: [[-0.5, 0.5, 1, "B", 1], [-0.47, 0.47, 0.8, 16, 2], [0.4, 0.49, 0.85, 15, 3]],
  coach: [[-0.5, 0.5, 1, "B", 1], [-0.48, 0.46, 0.84, 15, 2], [-0.46, 0.44, 0.62, 16, 3]],
  boxtruck: [[0.22, 0.5, 0.92, "B", 1], [0.38, 0.48, 0.8, 15, 2], [-0.5, 0.2, 1, 16, 1]],
  container: [[0.33, 0.5, 0.92, "B", 1], [0.42, 0.49, 0.8, 15, 2], [-0.5, 0.3, 1, "C", 1], [-0.48, 0.28, 0.08, 0, 2]],
};
const PAINTS = { bike: BIKE_PAINTS, car: CAR_PAINTS, taxi: [16, 16, 8, 4, 6], bus: [21, 3, 8, 4, 12], coach: [16, 4, 7, 2], boxtruck: [4, 3, 26, 6], container: [26, 4, 3, 16],
  escooter: [16, 25, 5, 3, 2], xichlo: [16, 14, 3], bicycle: [14] };
const CARGO = { delivery: [5, 7, 18, 4, 2], cargo: [11, 12, 24, 3, 10, 19], container: [22, 23, 6, 24, 5] }; // boxes, bundles, containers (plain)

/** A kind compiled for drawing: {len, wid, paints, cargo, parts: [[a0, a1, halfWidth, paint, layer] ...]} in units;
 *  paint ≥ 0 a PAL index, −1 the vehicle's paint, −2 the rider's shirt, −3 its cargo. */
export function compile(v, parts, paints, cargo) {
  return { len: v.len, wid: v.wid, paints, cargo, parts: parts.map(([a0, a1, w, col, layer]) => [a0 * v.len, a1 * v.len, (w * v.wid) / 2,
    col === "B" ? -1 : col === "S" ? -2 : col === "C" ? -3 : col, layer]) };
}
export const KINDS = VEH.map((v) => compile(v, PARTS[v.id], PAINTS[v.id] || PAINTS[v.cls] || CAR_PAINTS, CARGO[v.id] || [5]));
export { SHIRTS };
/** The paints [body, rider/second] (hex) of a shared-sim agent (core/sim.js kind = VEH index, id): one rule for the
 *  role-play (world.js) and the atlas's 2.5D layer (ext/twofive), so the same vehicle wears the same colours in both. */
export function agentPaint(kind, id) {
  const c = VEH[kind]?.cls, v = VEH[kind]?.id, car = [1, 1, 1, 2, 2, 5, 3, 4, 6, 7], bike = [2, 14, 3, 16, 4, 5];
  return [c === "car" ? (v === "taxi" ? "#f4f1e8" : PAL[car[id % car.length]]) : c === "big" ? (v === "bus" ? "#2f7f8f" : "#f4f1e8") : PAL[bike[id % bike.length]],
    PAL[SHIRTS[(id * 3) % SHIRTS.length]]];
}

// --- the mix -----------------------------------------------------------------------------------------------------------
// MIX holds the shares; ext_diversity.py writes the sourced ones into diversity.json (mix), which replaces these
// defaults at load (setMix). The defaults below are the same numbers, so node tests and an offline page agree.
export const MIX = {
  car_share: 0.07829, // registered cars among cars + motorbikes, June 2026 (Traffic Police Department)
  car_share_by_year: [[2004, 0.00137], [2006, 0.00275], [2008, 0.00549], [2010, 0.01785], [2012, 0.02472], [2014, 0.02884],
    [2016, 0.03708], [2018, 0.04532], [2020, 0.06593], [2022, 0.07829], [2026, 0.07829]], // scaled by VHLSS cars / 100 households
  big_share: 0.03, // buses, coaches and trucks among motor vehicles (illustrative: no data found)
  bike_styles: { scooter: 0.4455, underbone: 0.3939, sport: 0.0438, delivery: 0.06, cargo: 0.05 }, // ICCT 2020 sales; delivery/cargo illustrative
  ebike_from: 2018, // electric scooters: share of two-wheeler sales (ICCT, Znews/Nikkei, VOV/MotorcyclesData); none before
  ebike_by_year: [[2018, 0.029], [2019, 0.054], [2020, 0.085], [2021, 0.1], [2024, 0.1], [2025, 0.22], [2026, 0.277]],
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
 *  trucks. Returns a Float32Array of cumulative shares over VEH (last = 1). */
export function mixFor(year, { tourist = false, big = true } = {}) {
  const y = year ?? new Date().getFullYear();
  const w = new Float32Array(VEH.length);
  const bicycle = lerpYear(MIX.bicycle_by_year, y) ?? 0;
  const car = Math.max(0, lerpYear(MIX.car_share_by_year, y) ?? MIX.car_share);
  const bigS = big ? MIX.big_share * Math.min(1, 0.4 + (0.6 * car) / MIX.car_share) : 0; // fewer trucks and coaches with fewer cars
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

const COLD_C = 18, RAIN_MM = 0.5; // GFS 2 m temperature below this → warm clothes; rain rate at least this → raincoats
/**
 * Pick a look for one person: ctx "field" | "market" | "commute" | "festival" | "exercise"; r1, r2 stable 0..1 draws;
 * env {h (local hour), south (bool), highland (bool), city (bool), rain (mm/h or NaN), temp (°C or NaN)}.
 * Returns a LOOK_IDS index. The shares are illustrative (no survey of who wears what); the weather is GFS.
 */
export function lookFor(ctx, r1, r2, env) {
  const id = (s) => LOOK_IDS.indexOf(s);
  if (ctx !== "festival" && env.rain >= RAIN_MM && r2 < 0.85) return id("rain");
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
