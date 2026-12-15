// Which role-play model stands for a map sticker kind (pure; models.test.mjs). The map's layers keep placing their
// figures as before (ext/people, street, flows, hexlife, regions, the N1–N4 layers); only the drawing changes: a kind
// with a model here is drawn as that model by the 2.5D layer, at the sticker's own on-screen size (a map symbol, not
// life size); a kind without one keeps its sticker. `unit` (how the sheets size a figure, tools/blender/atlas):
// "m" 1 m, "moto" a motorbike's length (road vehicles), "len" the model's own length (boats), "h" the model's height
// (buildings and plants drawn by their size on the map), "dim" the model's largest side (flat patches, wildlife).
// `still`: never turned (baked with one heading).
// (game/vehicles_v.js's KIND_ASSET / VARIANT_ASSET, copied: that module imports three.js; models.test.mjs keeps them equal)
export const KIND_ASSET = {
  congnong: "veh_congnong", bagac: "veh_bagac", xebo: "veh_xebo", moto_chicken: "veh_moto_chicken", moto_foam: "veh_moto_foam",
  xeom: "veh_xeom", ridehail: "veh_ridehail", courier: "veh_courier",
  rain_bike: "veh_rain_scooter", brt: "veh_brt", schoolbus: "veh_schoolbus", ghe_bau: "boat_ghebau", pha: "boat_pha",
  fast_ferry: "boat_fastferry", cabin: "cable_gondola", cabin_big: "cable_tram", packhorse: "horse_pack",
};
export const VARIANT_ASSET = { moto_tet: ["veh_moto_kumquat", "veh_moto_peach"] };
// map-only variants beyond the role-play's tables (vehicles3 loads, by the sticker's variant)
const V_MORE = { bagac: ["veh_bagac_furniture", "veh_bagac"], courier: ["veh_courier", "veh_courier", "veh_moto_boxes"] };

import { PATTERN_NORTH, PATTERN_HIGH, R_MODELS } from "./kinds.js";
export { patternVariant } from "./kinds.js";
import { archetypesOf } from "../../core/entities.js";

import { MOTO_M } from "./kinds.js";
export { MOTO_M };
const P = (asset, paints) => ({ asset, unit: "m", paints });
const V = (asset) => ({ asset, unit: "moto" });
const B = (asset) => ({ asset, unit: "len" });
const D = (asset, still = true) => ({ asset, unit: "dim", ...(still ? { still } : {}) });
const SHIRT = { red: ["#b8322a", "#f2efe6"], blue: ["#2f6db5", "#2a2622"], white: ["#f2efe6", "#2a2622"] };

/** sheet "main" (data/sprites.json, street/atlas.js), "v" (sprites-v), "r" (regions), "n" (sprites-n) → kind → model. */
export const MODELS = {
  main: {
    nonla: P("walker_nonla"), aodai: P("walker_aodai", SHIRT.white), aodai_red: P("walker_aodai", SHIRT.red), baba: P("walker_aobaba"),
    school: P("walker_school"), elder: P("walker_elderly"), office: P("walker_office"), worker: P("walker_hivis"),
    rain: P("walker_raincoat"), winter: P("walker_winter"),
    pattern: P([...PATTERN_NORTH, ...PATTERN_HIGH]), // (highland market dress, chars/CHARS.md sources; variant: patternVariant)
    plant: P("walker_nonla"), reap: P("walker_nonla"), carry: P("walker_nonla"),
    scooter: V("veh_scooter"), underbone: V("veh_underbone"), sport: V("veh_sport"), escooter: V("veh_escooter"), delivery: V("veh_delivery"),
    cargo: V("veh_cargo"), bicycle: V("veh_bicycle"), xichlo: V("veh_xichlo"), sedan: V("veh_sedan"), hatch: V("veh_hatch"), suv: V("veh_suv"),
    mpv: V("veh_mpv"), pickup: V("veh_pickup"), taxi: V("veh_taxi"), bus: V("veh_bus"), coach: V("veh_coach"), boxtruck: V("veh_boxtruck"),
    container: V("veh_container"),
    thung: B("boat_thung"), sampan: B("boat_sampan"), ghe: B("boat_ghe"), trawler: B("boat_trawler"), barge: B("boat_barge"), sandbarge: B("boat_barge_loaded"),
    buffalo: P("buffalo"), buffalo_graze: P("buffalo_graze"), egret: P("egret"), egret_stand: P("egret"), ducks: P("duck_flock"),
    stall: P(["market_stall", "stall_fruit", "stall_che"]), vendor: P("vendor_ganh_fruit"),
    motorboat: B("boat_motor"), container_ship: B("ship_container"), tanker: B("ship_tanker"), bulk: B("ship_bulk"),
  },
  v: Object.fromEntries([...Object.entries(KIND_ASSET).map(([k, a]) => [k, /^boat_/.test(a) ? B(a) : /^veh_/.test(a) ? V(a) : P(a)]),
    ...Object.entries(VARIANT_ASSET).map(([k, a]) => [k, V(a)]), ...Object.entries(V_MORE).map(([k, a]) => [k, V(a)])]),
  r: R_MODELS,
  n: {
    mangrove: { asset: "mangrove_clump", unit: "h" }, tea: { asset: "tea_bush_row", unit: "h" }, coffee: { asset: "coffee_shrub", unit: "h" },
    sugarcane: { asset: "sugarcane_clump", unit: "h" }, banana: { asset: "banana_plant", unit: "h" }, landmark_tree: { asset: "banyan_landmark", unit: "h" },
    street_tree: { asset: "tree_bang", unit: "h" }, coconut: { asset: "palm_coconut", unit: "h" },
    blossom_white: { asset: "tree_ban", unit: "h" }, blossom_pink: { asset: "blossom_tree", unit: "h" }, blossom_red: { asset: "tree_phuong", unit: "h" },
    blossom_yellow: { asset: "blossom_tree", unit: "h" }, blossom_purple: { asset: "tree_bang_lang", unit: "h" },
    pagoda: { asset: "pagoda_gate_hall", unit: "h" }, pagoda_small: { asset: "pagoda_small", unit: "h" }, dinh: { asset: "dinh_hall", unit: "h" },
    temple: { asset: "temple_hall", unit: "h" }, shrine: { asset: "shrine_small", unit: "h" }, family_hall: { asset: "family_hall", unit: "h" },
    assembly_hall: { asset: "assembly_hall", unit: "h" }, church: { asset: "church_parish", unit: "h" }, church_small: { asset: "church_small", unit: "h" },
    caodai: { asset: "caodai_temple", unit: "h" }, mosque: { asset: "mosque_small", unit: "h" }, hindu_temple: { asset: "hindu_gopuram", unit: "h" },
    lighthouse: { asset: "lighthouse", unit: "h" }, waterfall: { asset: "waterfall", unit: "h" }, martyrs_cemetery: { asset: "martyrs_cemetery", unit: "h" },
    royal_tomb: { asset: "royal_tomb", unit: "h" }, flag_tower: { asset: "flag_tower", unit: "h" }, old_house: { asset: "old_house", unit: "h" },
    well: { asset: "gieng_lang", unit: "h" },
    rice: D(["rice_paddy_patch_flooded", "rice_paddy_patch_young", "rice_paddy_patch_green", "rice_paddy_patch_ripe", "rice_paddy_patch_stubble"]),
    smoke: { asset: "fx_smoke_column", unit: "h" }, coral: D("reef_coral_patch"), seagrass: D("seagrass_tuft"),
    sign_prohibit: { asset: ["sign_noentry", "sign_prohibit", "sign_prohibit", "sign_prohibit"], unit: "h" }, sign_warn: { asset: "sign_warn", unit: "h" },
    sign_mandatory: { asset: "sign_mandatory", unit: "h" }, sign_indicate: { asset: "sign_indicate", unit: "h" }, sign_street: { asset: "sign_street", unit: "h" },
    sign_ql: { asset: "sign_ql", unit: "h" },
    cassava: D("crop_cassava"), maize: D(["crop_maize", "crop_maize_ripe"]), vegetables: D("crop_vegetables"),
    tropical_fruit: D(["crop_fruit_orchard", "crop_fruit_orchard_red", "crop_fruit_orchard_yellow"]), fields_gold: D("crop_fields_gold"),
    fire: D(["fx_fire_a", "fx_fire_b", "fx_fire_c"]),
    ...Object.fromEntries(["artisan", "carpenter", "cook", "incense", "kiln", "loom", "potter", "smith"].map((k) => [k, D(`artisan_${k}`)])),
  },
  // the wildlife sheet (ext/wildlife/sprites.js drawWild; variants as wildlife.json species[].sprite)
  w: {
    crane: D("wild_sarus_crane", false), crane_fly: D("wild_crane_fly", false), flock: D("wild_flock", false),
    wader: D(["wild_bf_spoonbill", "wild_pelican"], false), hornbill: D("wild_hornbill", false), turtle: D("wild_green_turtle", false),
    croc: D("wild_siamese_croc", false), dugong: D("wild_dugong", false), fishes: D("wild_fishes", false), otter: D("wild_otter", false),
    elephant: D("wild_elephant", false), gaur: D("wild_gaur", false),
    primate: D(["wild_rs_douc", "wild_delacour_langur", "wild_catba_langur", "wild_gibbon", "wild_macaque", "wild_snub_monkey", "wild_hatinh_langur"], false),
  },
};
// blossom colours: the tree's paint (the kit model's tinted crown)
const BLOOM = { blossom_white: "#f4f1ea", blossom_pink: "#f2a7c3", blossom_red: "#d9483a", blossom_yellow: "#f2c94c", blossom_purple: "#a77bd0" };
for (const [k, c] of Object.entries(BLOOM)) MODELS.n[k].paints = [c, "#5b3a24"];

/** → {asset, unit, paints?} | null. A variant list (moto_tet) picks by v. */
export function modelFor(sheet, kind, v = 0) {
  if (sheet === "kit") return { asset: kind, unit: "m" }; // (an entity-catalog archetype's model, placed by core/life: ext/people life2d.js)
  if (sheet === "kith") return { asset: kind, unit: "h", still: true }; // (a catalog structure at its true size: unit, its height on the map; life2d.js street())
  if (sheet === "kitv") return { asset: kind, unit: "moto" }; // (a catalog road vehicle's model, sized like the vehicle sheets: street/atlas.js drawArchetype)
  if (sheet === "char") return { asset: `char_${kind}`, unit: "m", chars: kind }; // (a rigged chars.json figure without a kit far LOD: baked sprite)
  const m = MODELS[sheet]?.[kind];
  if (!m) return null;
  return Array.isArray(m.asset) ? { ...m, asset: m.asset[((v % m.asset.length) + m.asset.length) % m.asset.length] } : m;
}

/** The sticker art fills its cell with a bold outline and sturdy proportions; a model of the same height reads smaller.
 *  These factors (measured against the sheets at close zoom) give the model the sticker's on-screen size. */
export const BOOST = { m: 1.6, moto: 1.35, len: 1.15, h: 1, dim: 1 };

let lodMap = null, lodAt = -1e9;
/** Sync far-LOD height scales (`visual.scale.lod_k`) from registered `"person"` catalog archetypes. */
export function syncPersonScales(rows = archetypesOf("person")) {
  lodMap = new Map();
  for (const a of rows) {
    const v = a.visual, k = v?.scale?.lod_k;
    if (!(k > 0)) continue;
    for (const n of [v.lod_far, v.model].flat()) if (n) lodMap.set(n, k);
    if (!v.lod_far && v.chars) lodMap.set(`char_${v.chars}`, k);
  }
  lodAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  return lodMap;
}
/** Far-LOD height scale (`visual.scale.lod_k ?? 1`) for a person asset so its modelled height matches `true_m[1]`. */
export function personLodK(asset) {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (!lodMap || (!lodMap.size && now - lodAt > 50) || now - lodAt > 2000) syncPersonScales();
  return lodMap.get(asset) ?? 1;
}
/** Per-model scale multiplier (`lod_k` for `unit === "m"` person figures, 1 otherwise). */
export const figScale = (m) => (m?.unit === "m" ? personLodK(m.asset) : 1);

/** Model metres per sheet unit: what one `unit` of the sticker call is in the model's own metres. size = kit.json
 *  size [x, y, z] (m). */
export function metresPerUnit(m, size) {
  if (m.unit === "moto") return MOTO_M;
  if (m.unit === "len") return Math.max(size?.[0] || 1, size?.[2] || 1);
  if (m.unit === "h") return size?.[1] || 1;
  if (m.unit === "dim") return Math.max(...(size || [1]));
  return 1;
}

/** The sticker's heading (dx, dy in map space, y down; 0, 0 = facing the viewer) → the kit model's yaw (rad about
 *  three's +y; the models face +z, three's south). */
export const yawOf = (dx, dy) => (!dx && !dy ? 0 : Math.atan2(-dy, dx) + Math.PI / 2);

// --- motion cues: the kit models are rigid, so a figure's gait is shown by its body (core/util.js motion rules) ---------
// t is the sticker call's clock: a walker's gait clock (s at WALK_V, advancing with the ground covered: its steps keep
// pace with its feet; NaN = standing still), a two-frame pose's frame + 0.5 (plant / reap / graze / peck), a vehicle's
// or boat's own time. → out [lift (model m), pitch (rad, + = nose down), roll (rad)].
const TWO = /^veh_(scooter|underbone|sport|escooter|delivery|cargo|bicycle|xeom|ridehail|courier|rain_scooter|moto_)/;
const TAU = 2 * Math.PI;
export function cueOf(m, id, t, out = [0, 0, 0]) {
  out[0] = out[1] = out[2] = 0;
  if (t !== t) return out; // (standing, parked, moored still)
  const a = m.asset;
  if (id === "plant" || id === "reap") { out[1] = Math.floor(t) % 2 ? 0.45 : 0.25; return out; } // (bent to the work)
  if (id === "buffalo_graze") { out[1] = Math.floor(t) % 2 ? 0 : 0.2; return out; } // (head down to the grass, up to chew)
  if (id === "egret_stand") { out[1] = Math.floor(t) % 2 ? 0.35 : 0; return out; } // (a peck)
  if (id === "egret") return out; // (in flight: the flight path is its motion)
  if (m.unit === "m" || a === "horse_pack") { // a walker: two steps (a bob each) and one side-to-side sway per 1.4 m
    const s = Math.sin(TAU * t);
    out[0] = (/^walker_/.test(a) ? 0.06 : 0.03) * Math.abs(s); out[2] = 0.035 * s;
    return out;
  }
  if (m.unit === "len") { out[0] = 0.12 * (1 + Math.sin(1.3 * t)); out[1] = 0.03 * Math.sin(0.9 * t + 1); out[2] = 0.06 * Math.sin(1.3 * t + 2); return out; } // (afloat)
  if (/^cable_/.test(a)) { out[2] = 0.05 * Math.sin(1.1 * t); return out; } // (a cabin swings on its grip)
  if (TWO.test(a)) { out[2] = 0.06 * Math.sin(0.9 * t) + 0.02 * Math.sin(2.3 * t); return out; } // (a rider's lean, balancing)
  out[0] = 0.02 * Math.abs(Math.sin(2.1 * t)); out[1] = 0.012 * Math.sin(2.1 * t); // (a car's or bus's springs on the road)
  return out;
}
