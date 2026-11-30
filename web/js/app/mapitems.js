// "Show on the map" as the reader sees it (owner, 2026-11-30: full consolidation, 93 switches → 40 items). Extensions
// still register their own switches (app.ui.addMapToggle, internal ids unchanged); this table groups them into items,
// one switch each that drives all its members, by entity domain and purpose. Pure data: app/api.js createMapToggles
// reads it; ui/lenses.js draws it; tests/test_mapia.py and web/js/app/mapitems.test.mjs check it.
//
// tier: the lowest preset that turns the item on (clean ⊂ lively ⊂ everything). "analysis": a data overlay, shown as a
// theme (THEMES_ON_MAP below), never in the layers list, never touched by presets. "display": a setting, never touched
// by presets. A new kind of thing (an OSM tag, a catalog archetype) joins an existing item through DOMAIN_ITEMS: it
// never becomes a new toggle.

export const TIERS = ["clean", "lively", "everything", "analysis", "display"];
/** The panel's sections, in order: id → English heading (translated with t()). */
export const TOPS = { now: "Happening now", places: "Places to see", infra: "Infrastructure", display: "Display" };

// icon: an icons.js id or emoji; null = the first member's own icon
const I = (id, top, tier, label, icon, members) => ({ id, top, tier, label, icon, members });
export const ITEMS = [
  // --- happening now ---
  I("weather", "now", "lively", "Weather", "🌦", ["weather", "wind", "lightning", "regions-weather"]),
  I("air", "now", "lively", "Air quality now", "😷", ["now-aq"]),
  I("hazards", "now", "lively", "Natural hazards", "🌀", ["now-storms", "now-quakes", "nature-fires"]),
  I("traffic", "now", "lively", "Traffic", "🚗", ["traffic", "flows-roads", "street", "people-commute"]),
  I("boats", "now", "lively", "Boats & ships", "⛴️", ["flows-water", "boats", "flows-ports", "ferries"]),
  I("people", "now", "lively", "People at work & play", "🧑‍🌾", ["people-markets", "people-fields", "people-exercise", "people-night", "people-lamps", "regions-life"]),
  I("animals", "now", "lively", "Animals", "🦜", ["people-birds", "wildlife"]),
  I("today", "now", "lively", "Festivals today", "🏮", ["people-festivals", "worship-days"]),
  // --- places ---
  I("places", "places", "clean", "Place names", null, ["places"]),
  I("wonders", "places", "clean", "Wonders", null, ["wonders"]),
  I("relics", "places", "everything", "Relics & memorials", "🏯", ["relics", "heritage", "battles"]),
  I("religion", "places", "everything", "Religion & belief", "⛩️", ["worship"]),
  I("markets", "places", "everything", "Markets", "🧺", ["markets", "highland-markets"]),
  I("festivals", "places", "everything", "Festival calendar", "🎎", ["festivals"]),
  I("crafts", "places", "everything", "Craft villages", "🏺", ["crafts"]),
  I("food", "places", "lively", "Regional food", "🍜", ["regions-food"]),
  I("architecture", "places", "lively", "Regional architecture", "🛖", ["regions-arch"]),
  I("nature", "places", "everything", "Nature", "⛰️", ["peaks", "passes", "waterfalls", "lakes", "beaches", "reserves", "nature-reefs"]),
  I("crops", "places", "lively", "Seasons & crops", "🌾", ["seasons", "flora-plants", "regions-land", "land-farms"]),
  I("urban", "places", "lively", "Urban streets", "🛣", ["streets"]),
  // --- infrastructure ---
  I("roads", "infra", "clean", "Roads", null, ["roads"]),
  I("rail", "infra", "clean", "Railways", null, ["rail", "metro"]),
  I("rivers", "infra", "clean", "Rivers & canals", null, ["rivers", "waterways"]),
  I("bridges", "infra", "everything", "Major bridges", "🌉", ["bridges"]),
  I("hubs", "infra", "everything", "Ports & airports", null, ["hubs", "trade"]),
  I("gates", "infra", "everything", "Border gates", "🛂", ["gates"]),
  I("energy", "infra", "everything", "Energy", "resources", ["resources", "land-power"]),
  I("parks", "infra", "everything", "Industrial parks", "🏭", ["parks", "land-industry"]),
  I("hospitals", "infra", "everything", "Hospitals", "🏥", ["hospitals"]),
  I("universities", "infra", "everything", "Universities & colleges", "🎓", ["universities"]),
  I("lighthouses", "infra", "everything", "Lighthouses", "🗼", ["lighthouses"]),
  I("communes", "infra", "everything", "Commune borders", null, ["communes"]),
  I("military", "infra", "everything", "Military", null, ["military"]),
  // --- display (settings; presets never touch them) ---
  I("motion", "display", "display", "Effects", "✨", ["motion"]),
  I("effects", "display", "display", "Lively effects", "🌊", ["ambient", "trees", "homes", "land-mist", "land-canopy", "land-water", "sky", "tet", "hexlife"]),
  I("atmos-sound", "display", "display", "Ambient sound", "🔈", ["atmos-sound"]),
  I("daynight", "display", "display", "Day–night", "🌓", ["daynight"]),
  I("bands", "display", "display", "Province colours", "🎨", ["bands"]),
  I("palette", "display", "display", "Colour palette", "👁", ["palette"]),
  I("npc", "display", "display", "Guide badges", "💬", ["npc"]),
];

/** Switches a preset never touches although they are layers (the forts stay as the reader left them). */
export const KEEP = ["military"];

// Data overlays shown as Data themes (ui/lenses.js), at their own resolution: picking one turns its switch on (and the
// province colouring off); one theme at a time. year → the legend's "Data:" line and the freshness rule (a theme
// whose data_year is more than lenses.json freshness.max_age_years old is not offered); timeless: never ages.
const O = (id, toggle, group, name, emoji, res, year, data_year, source, nature, extra = {}) =>
  ({ id, toggle, group, name, emoji, res, year, data_year, source, nature, ...extra });
export const THEMES_ON_MAP = [
  O("commune_density", "communes-density", "people", "Population density by commune", "👥", "Commune", "2025", 2025, "nq_communes_2025", "measured"),
  O("commune_kv", "communes-kv", "people", "Ethnic-minority & mountain communes", "⛰️", "Commune", "2026–2030", 2026, "bdttg_dtts_2026", "measured"),
  O("h3_density", "h3", "people", "Population density (detailed grid)", "👥", "H3 hexagons, finer as you zoom in", "2025", 2025, "h3_worldpop_100m", "modelled", { h3: "density" }),
  O("h3_built", "h3", "land", "Built-up share (detailed grid)", "🏙️", "H3 hexagons, finer as you zoom in", "2020", 2020, "h3_ghsl_built_100m", "measured", { h3: "built" }),
  O("h3_buildings", "h3", "land", "Buildings (detailed grid)", "🏠", "H3 hexagons, finer as you zoom in", "2026", 2026, "h3_ms_buildings", "measured", { h3: "buildings" }),
  O("h3_roads", "h3", "land", "Road density (detailed grid)", "🛣", "H3 hexagons, finer as you zoom in", "2026", 2026, "h3_osm_vietnam", "measured", { h3: "roads" }),
  O("h3_services", "h3", "living", "Schools, health and markets (detailed grid)", "🏫", "H3 hexagons, finer as you zoom in", "2026", 2026, "h3_osm_vietnam", "measured", { h3: "services" }),
  O("night_lights", "nature-lights", "economy", "Night lights from space", "🌃", "Map hex (500 m pixels averaged)", "2024", 2024, "vnl_v2_zenodo", "measured"),
  O("fishing_effort", "fishing", "agriculture", "Fishing effort", "🎣", "0.1° grid (about 11 km)", "2024", 2024, "gfw_fishing_effort", "modelled"),
  O("greenness", "flora-green", "land", "Seasonal greenness", "🌿", "0.05° grid (about 5 km)", "2015–2024", 2024, "gibs_modis_ndvi", "measured"),
  O("sea_level", "sealevel", "environment", "Sea level rise", "🌊", "Map hex", "", null, "etopo", "modelled", { timeless: "Terrain: does not age" }),
  O("pm25_monthly", "nature-air", "environment", "Fine dust PM2.5 by month", "🌫️", "0.25° grid (about 28 km)", "2024", 2024, "satpm_v6gl03_monthly", "modelled"),
];
/** The switches that are data overlays (tier "analysis"); h3-theme is the detailed grid's colouring, set by its themes. */
export const ANALYSIS = [...new Set([...THEMES_ON_MAP.map((x) => x.toggle), "h3-theme"])];

// The entity catalog (web/data/catalog, domain.class.kind) → the item its things show under. "domain.class" wins over
// "domain". Every class in the catalog must land on an item (tests/test_mapia.py), so new kinds need no new switch.
export const DOMAIN_ITEMS = {
  person: "people", "person.vendor": "markets", "person.religious": "today", "person.artisan": "crafts", "person.farm_work": "crops",
  vehicle: "traffic", vessel: "boats", aircraft: "hubs", rail: "rail",
  animal: "animals", flora: "crops", "flora.forest": "nature", "flora.water": "nature", "flora.tree": "urban",
  building: "architecture", "building.heritage": "relics", "building.worship": "religion",
  structure: "places", "structure.landmark": "wonders", "structure.landform": "nature", "structure.aquaculture": "crops",
  prop: "urban", "prop.craft": "crafts", "prop.stall": "markets", "prop.culture": "today",
  fx: "effects",
};
/** The item of a catalog archetype id or {domain, class}. */
export function itemOfEntity(e) {
  const [d, c] = typeof e === "string" ? e.split(".") : [e.domain, e.class];
  return DOMAIN_ITEMS[`${d}.${c}`] || DOMAIN_ITEMS[d] || null;
}
