// The small part of models.js the startup layers need (ext/people's highland dress, ext/regions' kinds), so the
// mapping table itself (models.js) loads with the 2.5D layer, not at startup (payload: startup extensions).
// the highland market's dress by where the figure stands: the northern mountains (H'Mông, Dao Đỏ, Thái, Tày) or the
// Central Highlands (Ê Đê, Gia Rai), split at 16° N (the Hải Vân line; no highland market of the north lies south of it)
export const PATTERN_NORTH = ["walker_hmong_f", "walker_dao_f", "walker_thai_f", "walker_tay_f", "walker_hmong_m", "walker_dao_m"];
export const PATTERN_HIGH = ["walker_ede_f", "walker_giarai_f"];
/** The `pattern` sticker's variant for a figure at latitude lat (°N) with a 0..1 draw r. */
export const patternVariant = (lat, r) => (lat >= 16 ? Math.floor(r * PATTERN_NORTH.length) % PATTERN_NORTH.length
  : PATTERN_NORTH.length + (Math.floor(r * PATTERN_HIGH.length) % PATTERN_HIGH.length));

/** sheet "r" (regions): kind → model (models.js MODELS.r). */
export const R_MODELS = {
  khmer: { asset: "khmer_vihara", unit: "h" }, cham: { asset: "cham_tower", unit: "h" },
  stilt: { asset: ["house_stilt", "house_stilt_long"], unit: "h" }, rong: { asset: "house_rong", unit: "h" },
  ruong: { asset: "house_ruong", unit: "h" }, phoco: { asset: ["house_phoco", "house_phoco_hn"], unit: "h" },
  horse: { asset: ["horse", "horse_rider"], unit: "m" }, picker: { asset: "picker_coffee", unit: "m" }, steamer: { asset: ["stall_steamer", "stall_banhmi"], unit: "m" },
};
export const MOTO_M = 1.9; // m: the street unit of the vehicle sheets (a scooter's length)
