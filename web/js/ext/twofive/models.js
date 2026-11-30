// Which role-play model stands for a map sticker kind (pure; models.test.mjs). The map's layers keep placing their
// figures as before (ext/people, street, flows, hexlife, regions, the N1–N4 layers); only the drawing changes: a kind
// with a model here is drawn as that model by the 2.5D layer, at the sticker's own on-screen size (a map symbol, not
// life size); a kind without one keeps its sticker. `unit` (how the sheets size a figure, tools/blender/atlas):
// "m" 1 m, "moto" a motorbike's length (road vehicles), "len" the model's own length (boats), "h" the model's height
// (buildings and plants drawn by their size on the map).
// (game/vehicles_v.js's KIND_ASSET / VARIANT_ASSET, copied: that module imports three.js; models.test.mjs keeps them equal)
export const KIND_ASSET = {
  congnong: "veh_congnong", bagac: "veh_bagac", xebo: "veh_xebo", moto_chicken: "veh_moto_chicken", moto_foam: "veh_moto_foam",
  xeom: "veh_xeom", ridehail: "veh_ridehail", courier: "veh_courier",
  rain_bike: "veh_rain_scooter", brt: "veh_brt", schoolbus: "veh_schoolbus", ghe_bau: "boat_ghebau", pha: "boat_pha",
  fast_ferry: "boat_fastferry", cabin: "cable_gondola", cabin_big: "cable_tram", packhorse: "horse_pack",
};
export const VARIANT_ASSET = { moto_tet: ["veh_moto_kumquat", "veh_moto_peach"] };

export const MOTO_M = 1.9; // m: the street unit of the vehicle sheets (a scooter's length)
const P = (asset, paints) => ({ asset, unit: "m", paints });
const V = (asset) => ({ asset, unit: "moto" });
const B = (asset) => ({ asset, unit: "len" });
const SHIRT = { red: ["#b8322a", "#f2efe6"], blue: ["#2f6db5", "#2a2622"], white: ["#f2efe6", "#2a2622"] };

/** sheet "main" (data/sprites.json, street/atlas.js), "v" (sprites-v), "r" (regions), "n" (sprites-n) → kind → model. */
export const MODELS = {
  main: {
    nonla: P("walker_nonla"), aodai: P("walker_aodai", SHIRT.white), aodai_red: P("walker_aodai", SHIRT.red), baba: P("walker_aobaba"),
    school: P("walker_school"), elder: P("walker_elderly"), office: P("walker_office"), vendor: P("walker_base"), worker: P("walker_hivis"),
    rain: P("walker_base", SHIRT.blue), winter: P("walker_base", ["#3b4f74", "#2a2622"]), pattern: P("walker_base"),
    plant: P("walker_nonla"), reap: P("walker_nonla"), carry: P("walker_nonla"),
    scooter: V("veh_scooter"), underbone: V("veh_underbone"), sport: V("veh_sport"), escooter: V("veh_escooter"), delivery: V("veh_delivery"),
    cargo: V("veh_cargo"), bicycle: V("veh_bicycle"), xichlo: V("veh_xichlo"), sedan: V("veh_sedan"), hatch: V("veh_hatch"), suv: V("veh_suv"),
    mpv: V("veh_mpv"), pickup: V("veh_pickup"), taxi: V("veh_taxi"), bus: V("veh_bus"), coach: V("veh_coach"), boxtruck: V("veh_boxtruck"),
    container: V("veh_container"),
    thung: B("boat_thung"), sampan: B("boat_sampan"), ghe: B("boat_ghe"), trawler: B("boat_trawler"), barge: B("boat_barge"), sandbarge: B("boat_barge"),
    buffalo: P("buffalo"), buffalo_graze: P("buffalo"), egret: P("egret"), egret_stand: P("egret"), ducks: P("duck"),
  },
  v: Object.fromEntries([...Object.entries(KIND_ASSET).map(([k, a]) => [k, /^boat_/.test(a) ? B(a) : /^veh_/.test(a) ? V(a) : P(a)]),
    ...Object.entries(VARIANT_ASSET).map(([k, a]) => [k, V(a)])]),
  r: { khmer: { asset: "khmer_vihara", unit: "h" }, cham: { asset: "cham_tower", unit: "h" } },
  n: {
    mangrove: { asset: "mangrove_clump", unit: "h" }, tea: { asset: "tea_bush_row", unit: "h" }, coffee: { asset: "coffee_shrub", unit: "h" },
    sugarcane: { asset: "sugarcane_clump", unit: "h" }, banana: { asset: "banana_plant", unit: "h" }, landmark_tree: { asset: "banyan_landmark", unit: "h" },
    street_tree: { asset: "tree_bang", unit: "h" }, coconut: { asset: "palm_coconut", unit: "h" },
    blossom_white: { asset: "blossom_tree", unit: "h" }, blossom_pink: { asset: "blossom_tree", unit: "h" }, blossom_red: { asset: "blossom_tree", unit: "h" },
    blossom_yellow: { asset: "blossom_tree", unit: "h" }, blossom_purple: { asset: "blossom_tree", unit: "h" },
    pagoda: { asset: "pagoda_gate_hall", unit: "h" }, pagoda_small: { asset: "pagoda_small", unit: "h" }, dinh: { asset: "dinh_hall", unit: "h" },
    temple: { asset: "temple_hall", unit: "h" }, shrine: { asset: "shrine_small", unit: "h" }, family_hall: { asset: "family_hall", unit: "h" },
    assembly_hall: { asset: "assembly_hall", unit: "h" }, church: { asset: "church_parish", unit: "h" }, church_small: { asset: "church_small", unit: "h" },
    caodai: { asset: "caodai_temple", unit: "h" }, mosque: { asset: "mosque_small", unit: "h" }, hindu_temple: { asset: "hindu_gopuram", unit: "h" },
    lighthouse: { asset: "lighthouse", unit: "h" }, waterfall: { asset: "waterfall", unit: "h" }, martyrs_cemetery: { asset: "martyrs_cemetery", unit: "h" },
    royal_tomb: { asset: "royal_tomb", unit: "h" }, flag_tower: { asset: "flag_tower", unit: "h" }, old_house: { asset: "old_house", unit: "h" },
    kiln: { asset: "kiln", unit: "h" }, loom: { asset: "loom", unit: "h" }, well: { asset: "gieng_lang", unit: "h" },
  },
};
// blossom colours: the tree's paint (the kit model's tinted crown)
const BLOOM = { blossom_white: "#f4f1ea", blossom_pink: "#f2a7c3", blossom_red: "#d9483a", blossom_yellow: "#f2c94c", blossom_purple: "#a77bd0" };
for (const [k, c] of Object.entries(BLOOM)) MODELS.n[k].paints = [c, "#5b3a24"];

/** → {asset, unit, paints?} | null. A variant list (moto_tet) picks by v. */
export function modelFor(sheet, kind, v = 0) {
  const m = MODELS[sheet]?.[kind];
  if (!m) return null;
  return Array.isArray(m.asset) ? { ...m, asset: m.asset[((v % m.asset.length) + m.asset.length) % m.asset.length] } : m;
}

/** The sticker art fills its cell with a bold outline and sturdy proportions; a model of the same height reads smaller.
 *  These factors (measured against the sheets at close zoom) give the model the sticker's on-screen size. */
export const BOOST = { m: 1.6, moto: 1.35, len: 1.15, h: 1 };

/** Model metres per sheet unit: what one `unit` of the sticker call is in the model's own metres. size = kit.json
 *  size [x, y, z] (m). */
export function metresPerUnit(m, size) {
  if (m.unit === "moto") return MOTO_M;
  if (m.unit === "len") return Math.max(size?.[0] || 1, size?.[2] || 1);
  if (m.unit === "h") return size?.[1] || 1;
  return 1;
}

/** The sticker's heading (dx, dy in map space, y down; 0, 0 = facing the viewer) → the kit model's yaw (rad about
 *  three's +y; the models face +z, three's south). */
export const yawOf = (dx, dy) => (!dx && !dy ? 0 : Math.atan2(-dy, dx) + Math.PI / 2);
