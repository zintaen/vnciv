// Which models of the vehicle catalogue (assets/game/vehicles/manifest.json) each kind of the traffic (mix.js VEH) is met as,
// how often, and how big each is: one list for the 2D map, the 2.5D map and the role-play. Pure (fleet.test.mjs). What it names has a
// light level for the streets: tools/compose/street.mjs.
import { hash01 } from "../../core/util.js";
import { SERVICES } from "../../core/priority.js";
import { LIVERY_PRESETS, VEH, VI, agentLivery, agentPaint } from "./mix.js";

/** {kind: {model: [how often among its kind, length, width without mirrors (m)]}}.
 *  How often: by the second-hand advertisements of each model on the country's largest market place in December 2026 (motorbikes in hundreds, cars in tens);
 *  a model it does not count by itself is judged beside those it does, within its maker's total. Bicycles, taxis, buses and trucks: 3 for what stands at every
 *  junction, 1 for what is seen every day (judged). Sizes: the makers' (manifest.json dims_m, kept equal by the test).
 *  car_mazda_2, car_hyundai_kona and moto_piaggio_liberty are being built anew and are not met meanwhile: their share lies with others of their size and age.
 *  A courier rides what the others ride; taxi_ev: the electric fleets' (mix.js agentLivery). */
export const FLEET = {
  scooter: { honda_airblade: [65, 1.89, 0.69], honda_sh: [40, 2.09, 0.739], honda_vision: [39, 1.871, 0.686], honda_lead: [24, 1.84, 0.68], honda_vario: [22, 1.93, 0.68], yamaha_nouvo: [10, 1.94, 0.7],
    yamaha_janus: [8, 1.85, 0.7], moto_vespa_sprint: [8, 1.863, 0.695], yamaha_grande: [6, 1.82, 0.68], moto_sym_attila: [4, 1.8, 0.67], yamaha_nvx: [3, 1.98, 0.7],
    yamaha_aerox: [3, 1.98, 0.7] },
  underbone: { honda_wave_alpha: [24, 1.91, 0.7], honda_future: [22, 1.93, 0.71], honda_wave_rs: [17, 1.92, 0.71], yamaha_sirius: [16, 1.89, 0.665], honda_dream_ii: [11, 1.91, 0.69], honda_wave_s: [8, 1.91, 0.7],
    yamaha_jupiter: [5, 1.94, 0.68], honda_blade: [3, 1.92, 0.7] },
  sport: { yamaha_exciter: [34, 1.975, 0.665], honda_winner: [20, 2.01, 0.72], suzuki_sport: [5, 1.96, 0.67] },
  escooter: { moto_vinfast_feliz_s: [20, 1.91, 0.67], moto_vinfast_evo200: [16, 1.8, 0.68], moto_vinfast_klara_s: [5, 1.89, 0.684] },
  bicycle: { bike_thong_nhat_new: [1, 1.74, 0.58], bike_thong_nhat_ld: [1, 1.74, 0.57], bike_trinx: [1, 1.75, 0.64] },
  sedan: { car_toyota_vios: [94, 4.425, 1.73], car_mazda_3: [50, 4.66, 1.795], car_hyundai_accent: [49, 4.535, 1.729], car_toyota_camry: [40, 4.885, 1.84], car_honda_city: [38, 4.58, 1.748], car_honda_civic: [32, 4.678, 1.802],
    car_kia_cerato: [22, 4.64, 1.8], car_kia_k3: [20, 4.64, 1.8], car_merc_c_class: [20, 4.751, 1.82], car_mitsu_attrage: [23, 4.305, 1.67], car_merc_e_class: [12, 4.935, 1.852],
    car_bmw_3: [10, 4.713, 1.827], car_mg_5: [10, 4.675, 1.842], car_chevy_aveo: [10, 4.31, 1.71], car_daewoo_lanos: [8, 4.237, 1.678], car_merc_s_class: [5, 5.289, 1.921] },
  hatch: { car_kia_morning: [57, 3.595, 1.595], car_hyundai_i10: [49, 3.805, 1.68], car_vinfast_vf3: [40, 3.19, 1.679], car_chevy_spark: [25, 3.64, 1.597], car_vinfast_fadil: [20, 3.676, 1.632],
    car_toyota_wigo: [15, 3.76, 1.665], car_vinfast_minio_green: [8, 3.09, 1.496], car_daewoo_matiz: [8, 3.495, 1.495], car_suzuki_swift: [8, 3.84, 1.735] },
  suv: { car_ford_everest: [68, 4.914, 1.923], car_toyota_fortuner: [60, 4.795, 1.855], car_mazda_cx5: [41, 4.59, 1.845], car_vinfast_vf5: [40, 3.967, 1.723], car_hyundai_santafe: [39, 4.83, 1.9],
    car_honda_crv: [33, 4.691, 1.855], car_toyota_corolla_cross: [30, 4.46, 1.825], car_hyundai_tucson: [27, 4.63, 1.865], car_ford_territory: [20, 4.63, 1.935], car_hyundai_creta: [23, 4.315, 1.79],
    car_kia_seltos: [23, 4.365, 1.8], car_kia_sonet: [20, 4.12, 1.79], car_mazda_cx8: [18, 4.9, 1.84], car_kia_sorento: [17, 4.81, 1.9], car_vinfast_vf8: [12, 4.75, 1.934], car_merc_glc: [12, 4.716, 1.89],
    car_mg_zs: [14, 4.323, 1.809], car_peugeot_3008: [10, 4.51, 1.85], car_vinfast_vf6: [10, 4.238, 1.82], car_vinfast_vfe34: [8, 4.3, 1.768], car_toyota_prado: [8, 4.84, 1.885],
    car_vinfast_vf7: [6, 4.545, 1.89], car_peugeot_2008: [7, 4.3, 1.77], car_mazda_cx3: [3, 4.275, 1.765], car_omoda_c5: [2, 4.4, 1.83] },
  mpv: { car_mitsu_xpander: [80, 4.475, 1.75], car_toyota_innova: [70, 4.735, 1.83], car_kia_carnival: [43, 5.155, 1.995], car_hyundai_stargazer: [21, 4.46, 1.815], car_vinfast_limo_green: [20, 4.74, 1.872],
    car_toyota_veloz: [20, 4.475, 1.75], car_kia_carens: [19, 4.54, 1.8], car_suzuki_ertiga: [15, 4.395, 1.735], car_toyota_avanza: [8, 4.395, 1.73] },
  pickup: { car_ford_ranger: [110, 5.305, 1.918], car_toyota_hilux: [20, 5.325, 1.855] },
  taxi: { car_hyundai_accent: [3, 4.535, 1.729], car_toyota_innova: [1, 4.735, 1.83] },
  taxi_ev: { car_vinfast_vf5: [3, 3.967, 1.723], car_vinfast_vfe34: [3, 4.3, 1.768], car_vinfast_limo_green: [1, 4.74, 1.872] },
  bus: { bus_vinfast_eb10: [3, 10.8, 2.5], bus_thaco_city: [1, 9.5, 2.42] },
  coach: { bus_hyundai_universe: [3, 12.05, 2.495] },
  boxtruck: { truck_hyundai_porter: [3, 5.17, 1.74], truck_isuzu_qkr: [3, 5.88, 1.88], car_suzuki_super_carry: [3, 3.24, 1.395], truck_thaco_ollin: [3, 6.95, 2.12],
    truck_kia_frontier: [3, 5.28, 1.78], truck_hino_300: [1, 6.1, 1.96], truck_hyundai_mighty: [1, 6.65, 2.1] },
  container: { truck_howo_container40: [3, 15.2, 2.5], truck_hino_500: [3, 8.4, 2.42] }, // (both keep to the big roads: a middle lorry is too wide for what a box truck finds its way through)
  xichlo: { trike_xichlo: [1, 2.27, 0.92] },
  bagac: { trike_ba_gac: [1, 3.44, 1.35] },
};
FLEET.delivery = FLEET.cargo = FLEET.underbone;
/** What the services drive (core/priority.js), by the class of body where there are two. A police car is white. */
export const SERVICE_FLEET = {
  police: { suv: ["car_toyota_fortuner", "car_vinfast_vf8"], sedan: ["car_toyota_vios"] }, police_moto: ["honda_wave_alpha", "honda_vision"],
  ambulance: ["car_ford_transit_ambulance"], procuracy: ["car_toyota_fortuner"], army: ["car_uaz_hunter"], rescue: ["car_ford_ranger"], fire: ["truck_hino_fire"], funeral: ["bus_isuzu_samco"],
};
/** @type {Map<string, number[]>} */
const SIZES = new Map(/** @type {any} */ (Object.values(FLEET).flatMap((m) => Object.entries(m).map(([id, r]) => [id, r.slice(1)])).concat([["car_ford_transit_ambulance", [5.981, 2.059]], ["car_uaz_hunter", [4.1, 1.785]], ["truck_hino_fire", [8.4, 2.42]], ["bus_isuzu_samco", [8.6, 2.31]]])));

const tables = new Map();
/** [model, its row] of the vehicle number n of a kind: always the same one. */
export function modelOf(kind, n) {
  if (kind === "taxi" && agentLivery(VI.taxi, n)?.key === "ev_cyan") kind = "taxi_ev";
  let t = tables.get(kind);
  if (!t) { let sum = 0; tables.set(kind, (t = Object.entries(FLEET[kind] || {}).map(([id, r]) => [(sum += r[0]), id, r]))); }
  if (!t.length) return null;
  const r = hash01(n | 0, 77) * t.at(-1)[0], q = t.find((x) => r < x[0]) || t.at(-1); return [q[1], q[2]];
}
/** The model number n of a kind is drawn as, or null; svc: the service it drives for, body: the class of its body there. */
export function modelFor(kind, n, svc = null, body = "suv") {
  const s = SERVICE_FLEET[svc], L = Array.isArray(s) ? s : s?.[body];
  return L ? L[Math.abs(n | 0) % L.length] : modelOf(kind, n)?.[0] || null;
}
/** The paints [body, rider's shirt] (hex) of number n of a kind (its index): mix.js agentPaint, and a courier in the firm's shirt. */
export const paintsFor = (kind, n) => { const p = agentPaint(kind, n), s = /** @type {any} */ (agentLivery(kind, n))?.shirt; return s ? [p[0], s] : p; };
const PLAIN = new Set(["scooter", "escooter", "underbone", "sport", "cargo", "bicycle", "xichlo", "sedan", "hatch", "suv", "mpv", "pickup"]); // (the traffic's own names of what wears no livery)
/** The colour of `list` nearest to hex as the eye sees it: hue counts, and how light it is. */
export function nearest(list, hex) {
  const at = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), y = 0.3 * r + 0.59 * g + 0.11 * b; return [y, 1.6 * (r - y), 1.6 * (b - y)]; }, q = at(hex);
  let best = list[0], d0 = Infinity;
  for (const h of list) { const d = Math.hypot(...at(h).map((v, i) => v - q[i])); if (d < d0) d0 = d, best = h; }
  return best;
}
const FIRMS = new Set(Object.values(LIVERY_PRESETS).map((l) => /** @type {any} */ (l).paint));
/** The colour a model's body shows, of those it comes in (colours, the photographed one first: vehicles/paint/paint.json; none: it is as it was photographed, → null): the one nearest to
 *  `paint` (exact: that very one); a taxi wears its firm's paint, a bus and a police car keep their own (variant, livery), and what a service has painted has its paint. */
export function bodyHex(colours, { variant = null, livery = null, paint = null, exactPaint = false } = {}) {
  if (!colours) return null;
  const own = SERVICES[variant]?.paint; if (own) return own;
  if (variant === "taxi" && FIRMS.has(paint)) return paint;
  return livery || !paint || (variant && !PLAIN.has(variant)) ? colours[0] : exactPaint ? paint : nearest(colours, paint);
}
const BOX = "add_box", RED = "#d92b2b", BLUE = "#2478e6";
/** What the far copy of a vehicle carries besides, where and as big as it has it near by (game/chars.js attachVehicleVariant): [[asset, x, y, z (m, in its own frame), its size x, y, z, colour], …].
 *  what: "taxi", "delivery", "cargo" or the service; r: the copy's row in kit.json ({min, size, seat2: the seat behind, up and along}). */
export function addsOf(what, n, r) {
  const top = r.min[1] + r.size[1], at = r.seat2, k = what === "fire" ? 1.8 : 1, lamps = SERVICES[what]?.lamps;
  if (what === "taxi") return [[BOX, 0, top + 0.055, 0.12, 0.46, 0.12, 0.18, agentLivery(VI.taxi, n).key === "ev_cyan" ? "#00a89c" : "#ffd54f"]];
  if (what === "delivery") return [[BOX, 0, at[0] + 0.17, Math.min(-0.56, at[1] - 0.02), 0.41, 0.38, 0.43, agentLivery(VI.delivery, n).key === "courier_orange" ? "#d4691c" : "#26994b"]];
  if (what === "cargo") return [["add_goods", 0, ...at, 1, 1, 1, "#ffffff"]];
  if (what === "police_moto") return [[BOX, -0.075, 1.12, -0.74, 0.14, 0.09, 0.11, RED], [BOX, 0.075, 1.12, -0.74, 0.14, 0.09, 0.11, BLUE]];
  if (!lamps || what === "ambulance") return []; // (built with its own)
  return [[BOX, -0.17 * k, top + 0.045, k > 1 ? 3.1 : 0.12, 0.32 * k, 0.08, 0.16, lamps === "blue" ? BLUE : RED], [BOX, 0.17 * k, top + 0.045, k > 1 ? 3.1 : 0.12, 0.32 * k, 0.08, 0.16, lamps === "red" ? RED : BLUE]];
}
/** What the vehicle number n of a kind is and looks like, on the map as in the street: {model, hex: the colour its body shows (null: as it was photographed), paints: [body, rider's shirt],
 *  adds: what its far copy carries}. info: a model's far copy ("st_" + its id) → its row in kit.json ({colours, min, size, seat2}). */
export function lookOf(kind, n, info, svc = null) {
  const what = svc || kind, model = modelFor(kind, n, svc), row = info(`st_${model}`), p = paintsFor(VI[kind], n), hex = bodyHex(row?.colours, { variant: what, paint: p[0] });
  return { model, hex, paints: [hex || p[0], p[1]], adds: row?.min ? addsOf(what, n, row) : [] };
}
/** [length, width] (m) of a model of these lists. */
export const modelSize = (id) => SIZES.get(id);
/** [length, width] (m) of the vehicle number n of a kind (svc: the service it drives for): its model's own; with a load on as wide as the kind. */
export function sizeOf(kind, n, svc = null) { const s = SIZES.get(modelFor(kind, n, svc)), K = VEH[VI[kind]]; return !s ? [K.lenM, K.wM] : kind === "cargo" && !svc ? [s[0], K.wM] : s; }
/** Half the extent of the largest of them all (m). */
export const REACH = Math.max(...[...SIZES.values(), ...VEH.map((k) => [k.lenM, k.wM])].map(([l, w]) => (l + w) / 2));
/** What stands for a parked one of a class of bodies, by the same shares as on the road (cum: mix.js mixFor): a sedan is a sedan or a small car. */
const LIKE = { scooter: ["scooter", "escooter"], underbone: ["underbone", "sport"], sedan: ["sedan", "hatch"], suv: ["suv", "mpv", "pickup"] };
export function parkedAs(body, n, cum) {
  const L = LIKE[body]; if (!L) return body;
  const w = L.map((k) => cum[VI[k]] - (cum[VI[k] - 1] || 0)); let r = hash01(n | 0, 78) * w.reduce((a, b) => a + b, 0);
  return L[Math.max(0, w.findIndex((x) => (r -= x) < 0))];
}
