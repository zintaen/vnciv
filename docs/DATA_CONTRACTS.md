# Data contracts (v2, Vietnam build)

> **vnciv.** This document is usaciv's contract; the Vietnam build keeps its shapes with these differences
> (the pipeline in `pipeline/` is new, see the README):
> * **Units.** `world.json` has `km_per_unit` (0.2): the hex radius is 25 map units = 5 km. Coordinates are "map
>   units", not km. `remote` lists the far-offshore island hexes (Hoàng Sa, Trường Sa), left out of framing.
> * **States** = the 34 provinces of 2025 (`abbr` like `HN`, `HCM`; `fips` "01".."34"; extra `former`).
>   **Counties** = the 63 former provinces (`geoid` = ISO 3166-2:VN suffix). **Cities** = their 63 seats, one per
>   former province (`counties: [iso]`, `footprint` = the former province's hexes, extra `province_old/new`).
> * **Economic fields.** `median_income` is income per *person* per year (USD); `jobs`, `gdp_by_industry`,
>   `median_rent`, `home_value`, `rent_burden` are null (not published per province). Extra fields: `area_km2,
>   density, urban, labour_force, trained, literacy, hdi, poverty, gini, income_worker, productivity, fdi,
>   fdi_projects, retail, paddy, tourism, students, lecturers, pci, grdp_growth, internet, computer, clean_water, housing,
>   it_skills, enterprises_pk, pci_2024`; states add the 34-province-only `doctors, doctors_pk, forest_cover, road_deaths,
>   pupils_per_teacher, growth_9m2026, industry_jobs_2026` (HDI and FDI on states and the nation are 2025, on cities 2024).
>   Every city/state/nation record has `years: {field: year label}`; `nation.cities_basis` holds the 2024 national
>   HDI/FDI to compare cities with; `nation.series` = `{indicator: {unit, values: {year: v}, status: {year: s},
>   source: {year: url}}}` is NSO's national row of every province series, in NSO units; `nation.nation` also has `employed_lfs, informal, life_exp,
>   gdp_provinces` (the sum of the provinces' GRDP) and the 34-province-only fields. `growth_years` is [2019, 2025]; `gdp_year` 2025.
>   `nation.nation.jobs` is national employment by industry; `nation.currency` holds the VND→USD rate.
> * **Yields**: food = paddy (`unit: "tonnes"`), production = employed workers, gold = GRDP (usd), science =
>   university students (`"students"`), culture = travel and tour turnover (usd).
> * **counties.json** columns are listed in its own `fields`. **lenses.json** ids: density, urban, growth, income,
>   gdp_pc, poverty, gini, fdi, trained, literacy, hdi, unemployment, productivity, pci, disasters (typhoons),
>   forest, farmland, developed, wetland. Since the 2025 update also: internet, clean_water, housing,
>   it_skills (63 former provinces), enterprises, growth_2026, industry_jobs_2026, doctors, road_deaths,
>   pupils_per_teacher, forest_cover (34 provinces: every hex of a province has its value). Province lenses carry
>   `year` and `level` ("63" | "34"). Stream lenses: ethnic_largest, ethnic_minority, crop_rice,
>   crop_maize, crop_cassava, crop_sugarcane, crop_tea, crop_orange, rainfall, temperature, hot_month, cold_month,
>   forest_loss, low_lying, life_expectancy, ageing_index, crude_birth_rate, total_fertility_rate,
>   net_migration_rate, fishery_production, tourism_travel_turnover, disaster_deaths, elevation, slope, pm25,
>   exports_customs, budget_revenue, relics_special, festivals, craft_villages, worship_places, world_heritage
>   (ext_themes_culture.py: per-province counts from the atlas's own culture files, level "34"). Groups (in this order):
>   people, economy, living, education, land, environment, agriculture, culture; the groups, each lens's group and a few
>   names are set last by `pipeline/build/indicators.py` (GROUPS, GROUP_OF, RENAME; osm_schools is not a theme: its
>   per-province count is `indicators.json coverage`).
> * **districts.json v2**: `catalog`, `rule`, `national`, `cities{id: {districts: [{id, lq|null, via, strength,
>   value?, text}], badge}}` (location quotients of per-resident figures, plus mapped sites).
>   **citizens.json v2**: rows residence / work / skills / households, plus `life_expectancy` and `migration`.
>   **disasters.json v2**: `typhoons` (IBTrACS) instead of FEMA/NOAA.
> * **Pipeline.** The "Pipeline conventions" section below describes usaciv's pipeline. vnciv's is simpler: builders in
>   `pipeline/build/*.py` run in the order of `pipeline/build/__init__.py`, sources are listed in `pipeline/sources.py` and `pipeline/sources_*.py`, and it
>   uses numpy, rasterio and openpyxl (not the standard library only).
> * **military.json** comes from OpenStreetMap military land: components army / navy / air_force / other; tiers by mapped
>   area; personnel, spending and veterans are null (not published). **trade.json** holds domestic air routes
>   (Wikipedia airport articles' airlines-and-destinations tables, built from air_routes.json): routes carry `airlines`,
>   `airline_codes` (IATA designators, else the airline's name), `airports`, `dist_km`; `value_musd`/`tons_k` are null.
>   Optional `international: {rule, min_airlines, foreign: {IATA: {city (English link label), country (ISO), x?, y?
>   (map units, only inside the map frame)}}, routes: [{vn, city, foreign, airlines, airline_codes, in_frame, drawn,
>   dist_km, path ([vn cell, foreign cell] when in the frame, else null), rank}]}`: routes with `drawn` are the pink arcs
>   of the air-routes layer and planes of motion_routes.json `air` (`international: true`).
>   **states.json** adds `pci_2025`: the PCI 2025 composite computed by the atlas from VCCI's nine sub-indices and
>   published weights (VCCI does not publish it; data/stats/p34/pci_2025.csv).
>   Ports carry no tonnage.
> * **infrastructure.json** airports: `name` is OurAirports' English name, `name_vi` the Vietnamese one (the vi
>   Wikipedia title linked from Wikidata, else the Wikidata vi label; `format.js` airportName() shows it in vi).
>   **wonders.json**: a plaque `short` is Vietnamese; `short_en` (optional) replaces it in English ("ĐHQG Hà Nội" /
>   "VNU Hà Nội"). **counties.json** field labels carry their year when it is not the main 2025: "Literacy (2024)".
> * **Vietnam shapes of the usaciv files** (where they differ from the sections below):
>   * **infrastructure.json**: `road_classes` interstate = Expressway, major = National road; `port_classes` [special, I,
>     II, III]; ports add `seaport` (the official seaport they belong to), `class`, `main` (a main port area of 1579/QĐ-TTg)
>     and `placed` (osm | wikidata | geonames | town: where the position comes from); `tons`/`domestic`/`foreign`/
>     `imports`/`exports` are null. `seaports_unplaced: [{seaport, class, areas}]` lists listed seaports with no placed area.
>     `county` = a former-province code, `cbsa` = a cities.json id, `state` = a province abbr.
>   * **resources.json**: types hydro, coal_plant, gas_plant, oil_plant, wind, solar (all MW); items add `since` (year,
>     optional), `capacity_from` ("gppd" when the MW comes from WRI, optional) and `farms` (wind farms merged in a hex, optional).
>   * **wonders.json**: rules `world_heritage`, `national_park`, `research_university`, `landmark`; `national` is
>     `{world_heritage, national_parks, park_visits: null, r1_universities}`; every wonder has `name_en`; `metrics` keys
>     are among `inscribed, inscribed_date, whc_ref` (heritage), `area_km2, visits` (parks), `founded` (universities).
>   * **military.json**: installations add `kind` (the OSM military=* class; never `ammunition`: ammunition depots are left
>     out) and have no `name_mirta`/`components`/`parts` (folded features are not listed); depots (names starting
>     "Kho", "Tổng kho" …) carry the generic name "Khu quân sự" (rules.names: Law on Protection of State Secrets
>     29/2018/QH14, Law on National Defence 22/2018/QH14);
>     `national` = `{personnel, spending, veterans, armed_forces_resident (all null), installations, area_km2,
>     by_component, by_tier}`; `cities` entries have `armed_forces`/`share` null.
>   * **trade.json**: `kind: "air"`, `units: {airlines}`, `modes` = air only; zones are `{id, name, short, kind, states,
>     cities, airports, anchor, partners: [[zone, airlines]]}` (no `faf`, `counties`, `totals_musd`); no `commodities`,
>     `national_musd`; routes have no `tmiles_m`/`top_commodity`.
>   * **disasters.json**: `{version, sources, vintage (string), typhoons: {since, radius_km, provisional_seasons, min_kt, strong_kt, rule,
>     counties: {columns: [geoid, total, strong, last_date], rows}, states: {abbr: {total, strong}}, national: {storms,
>     strong, strongest: [storm], recent: [storm]}}}`, storm = `{name, season, date, max_kt,
>     strong, hexes, provinces, provisional}` (`provisional`: IBTrACS track type PROVISIONAL / US-PROVISIONAL, not yet a
>     final best track; `provisional_seasons` lists the seasons with such storms).
>   * **citizens.json**: rows residence, work, skills, households (`total`/`counts` null for households: only shares are
>     published), plus `life_expectancy` and `migration: {in, out, net, unit}` per row; every city has a row; a top-level
>     `note` says what the shares count.
>   * **world.json** `tables.cover` entries have no `color`/`nlcd`; `tables.notes: {water, relief, cover, provinces}`.
> * **Vietnam-only files** (all optional, `version: 1`, built by `pipeline/build/ext_*.py`, `places.py`, `timeline.py`):
>   * **communes_land.json** (lazy, ~57 kB gzipped; pipeline/build/ext_communes_land.py, reads only web/data): the map's
>     hex statistics carried onto the real units by area-weighted overlap (each ring clipped to each 5 km hex).
>     `{version, as_of, sources, years: {land: 2021, wp: 2025}, freshness: {max_age_years, rule}, groups: [built, farm,
>     forest, open], wet_note, rules, fields: [px, py, wp, land, wet], ids (communes.json order), units: [[px, py (pole
>     of inaccessibility, map units), wp (WorldPop 2025 estimate, people), land ([4] % of the classified land, ESA
>     WorldCover 2021), wet (share of the outline on hexes the map draws as water)]], provinces: {abbr: {i, units, pop
>     (official 2025 populations summed), pop_units, land, wet (of the admin_geo.json 34 outline)}}}`. A figure older
>     than the freshness rule is null (client: web/js/ext/communes/land.js applies it again at run time). Read by the
>     City View (badges, the units note) and the commune card (land use, the water note).
>   * **communes.json** (lazy): `{year, as_of (date of the NSO register the types match), sources, vintage, rules,
>     kinds: [Xã, Phường, Đặc khu], q, unit_km, count, official_2025: {total, communes, wards, special}, official_now
>     (same, NSO register), changes: [{id (resolution), by, province, adopted, effective, kind_from, kind_to, source,
>     ids}], by_province: {abbr: {communes, wards, special, total, official_2025, official_now}}, count_differences, count_note, outline_check, stats, dtts, osm, arcs, communes: [{id, n (name), k (kinds index),
>     p (province), x, y, a (outline area computed from the boundary, km²), r (rings of arc indices), area_km2, population,
>     density, res, null_reason?, kv, dtts, mn, osm_schools, osm_hospitals}]}`.
>     Commune statistics (pipeline/build/communestats.py): `area_km2` (natural area as the source states it, km²),
>     `population` (population 2025, people, int) and `density` (population / area_km2, people/km², 1 decimal) are from
>     the official merger map (source `sapnhap_bando_official`, retrieved 2026-11-28; the map labels the population
>     "Dân số 2025") and are each a number or null; when any is null, `null_reason` is a key of `stats.reasons` (copy,
>     no_area, reef, area_mismatch, pending, province_total, implausible). `area_km2` null ⇒ `population` null; `density`
>     is set exactly when `population` is. `res` indexes `stats.resolutions` ({id, link}: the resolution the source
>     cites, linked on vanban.chinhphu.vn). `a` is a different basis (the outline) and is always set. `stats`: `{source,
>     check_sources, as_of, population_year, basis, fields, rules, reasons, resolutions, matched_by_name, count: {units,
>     area_km2, population, density, by_reason}, by_province: {abbr: {units, with_area, with_population, population_sum,
>     province_population_2025, ratio, worldpop_share, ratio_vs_share, source_sum_all_units, source_sum_ratio}}}`; the
>     build stops unless every province's `ratio_vs_share` is within 1 ± 0.2.
>     Ethnic-minority and mountain areas 2026–2030 (pipeline/build/communestats2.py, source `bdttg_dtts_2026`: Decisions
>     60, 104 and 255/QĐ-BDTTG, parsed once into data/stats/communes/dtts_2026.csv): each unit has `kv` (1, 2, 3 = khu vực
>     I, II, III; 0 = not listed, i.e. outside these areas; null = listed with no region stated, only the 25 Hồ Chí Minh
>     City wards of 104/QĐ-BDTTG), `dtts` and `mn` (0/1: marked ethnic-minority area / mountainous; both 0 when kv is 0).
>     `dtts`: `{source, retrieved, period, decisions: [{id, date}], rules, summary_errata ({decision/province: text}),
>     amended_255, listed_with_other_type, matched_by_spelling, matched_by_prefix, count: {units, listed, kv1, kv2, kv3,
>     kv_not_stated, dtts, mn, provinces}, by_province: {abbr: {units, listed, kv1, kv2, kv3, kv_not_stated, dtts, mn,
>     decisions}}}`. Schools and hospitals mapped in OpenStreetMap (source `osm_poi`, amenity=school / hospital, point in
>     the full-resolution outline): `osm_schools`, `osm_hospitals` (int, what is mapped, not an official count); `osm:
>     {source, rule, layers: {schools|hospitals: {mapped_in_vietnam, in_a_unit, retrieved}}, fields}`.
>   * **former.json** (lazy, pipeline/build/ext_former.py; not loaded by the page yet): the 2025 arrangement read from
>     the 34 resolutions 1654–1687/NQ-UBTVQH15 (source `nq_communes_2025`). `{version, date, sources, rules, fields,
>     stats, report: {list name: [text]}, units: {2025 code: {r (resolution number), c (clause, 'kept' or 'renamed'),
>     f: [[former code, share, how?] | [null, share, name as printed, district as printed]]}}, former: [[code, name,
>     district (index into districts), province (index into provinces), [[2025 code, share, how?]], sole (2025 code or
>     null)]], districts, provinces}`. Share: w whole, a part of the area with all its people, p part, r the rest, o
>     area only (no residents). how: absent = exact name, s = another spelling, d = picked by the clause's district
>     (never sole). `former` lists the NSO register of 30 June 2025 (no Bắc Giang units: those stay in `units` with a
>     null code). The build stops unless all 3,321 units are in their resolution with the register's name and type, no
>     unit is formed twice and every province's totals match the text.
>   * **poi.json** (lazy): `{vintage, sources, rules, states: [abbr], religions, cols: {layer: [column]}, points: {layer:
>     [[row]]} (state = index into states), metro: [{name, ref, colour, route, km, state, paths}], counts}`.
>   * **relics.json** (lazy): `{vintage, sources, rules, states, cols: [x, y, name, state, year, category, article,
>     placed_by] (state = index into states), relics: [[row]], listed (the number on the list), unplaced: [{name, location, year}]}`;
>     `relics.length + unplaced.length == listed`.
>   * **ethnic.json**: `{source, date, unit, note, rules, groups: [56 names], nation, former: {city id: {name, province,
>     total, minority_share, kinh_share, largest, pop: [56]}}, provinces: {abbr: {name, total, minority_share, kinh_share,
>     largest, pop}}}` (nation has the same fields without name/province).
>   * **sealevel.json**: `{source (etopo: ETOPO1), delta_source (mekong_dem), delta_cells (hexes whose shares come from the Mekong-delta DEM), levels: [m], unit, hex_area_km2, rule, note, cells, land_pct, share: [per level, per cell]}`.
>   * **places.json** (eager): `{sources, rules, archipelagos: [{id, name, owner, x, y, islands}], slogan: {text, en, x, y},
>     islands: [{name, group, x, y}] (no English label: Wikidata's are often the occupiers' names), towns: [{name, x, y, population, kind}]}`.
>   * **indicators.json** (lazy, `pipeline/build/indicators.py`, replaces timeline.json): the latest published figure of
>     every province indicator, on the 34 provinces of 2025. `{version, sources, frame: "34", rules: {frame, latest,
>     regions, nation, lenses}, regions: {id: {name, name_vi, members34: [abbr], members63: [ISO]}}, coverage: {osm_schools:
>     {source, year, rule, total, values: {abbr: schools mapped in OpenStreetMap}}} (communes.json summed; shown in the
>     data hub's Sources tab as data coverage, not a theme), indicators: {id:
>     {kind: series | lens, unit, lens (map lens id or null), source, tables (the source tables of the year shown), year,
>     data_year (int), status (final | prel | est | ""), frame: "34" | "63", agg (pipeline/agg.json rule: sum |
>     weighted:<weight> | none), aggregated: null | {from: "63", rule, nature: "modelled"}, note (a definition break, or
>     null), how? ("hex_mean": a per-hex lens's mean of each province's hexes), timeless?, values: {abbr (or ISO code on
>     frame 63): number}, nation (NSO's national figure of the same year and unit, or null), nation_status, region_weight
>     (null = the plain mean of the region's provinces, for a count or total; else the weight: the agg rule's own
>     `weighted:<w>`, `area` for a per-hex theme, `population` for any other rate, share, index or per-person figure),
>     regions: {region id: that mean (null when a member with a value has no weight)}}}}`. A series ids = `data/stats/series/*.csv` stems (+ `pci`,
>     `exports_customs`); a lens entry exists for a province lens without a series (not `crop_*`, not category).
>     **Frame rule** (`pipeline/agg.json`, as data): a value published for the 34 provinces is used as published (rows
>     whose unit says DERIVED, the rice and cereal sums made in `pipeline/nso`, are flagged `aggregated`, rule sum);
>     else the 63 former provinces are combined over each province's members (Resolution 202/2025/QH15,
>     `pipeline/admin.py NEW`): `sum` for counts and totals, `weighted:<population | population_2019 | employed |
>     labour_force | area>` = Σ(w·x)/Σ(w) with the weight of the same year; a province with a member lacking a value or a
>     weight gets none; `none` (no correct weight, or the measure changes meaning when former provinces merge, e.g.
>     migration, Gini, HDI) keeps frame "63". **Regions**: the six regions the NSO Statistical Yearbook 2025 groups the
>     34 provinces in (`data/stats/p34/regions_2025.csv`, appendix p.1147-1148); a former province is in its 2025
>     province's region. The yearly values themselves stay in `data/stats/` (`indicators.read_series()`); the client
>     never sees a year series.
>   * **air_routes.json** (lazy, built by `trade.py`): `{version, sources, rules: {tables, service, domestic,
>     international}, articles: {"en:SGN": {title, revid, timestamp, retrieved, url}}, airlines: {id (Wikidata item, or
>     "lang:link" when none): {name, iata|null}}, domestic: [{a, b (IATA, a < b), airlines: [{id, service (scheduled |
>     seasonal | charter), listed_in: [article keys]}]}], one_sided (same shape: airlines listed at one end only),
>     international: [{vn, foreign (IATA), airlines}], foreign_airports: {IATA: {name, country, municipality, lon, lat}},
>     dropped_links}`. Every domestic airline is listed in the articles of both airports.
>   * Motion data (lazy, `pipeline/build/ext_motion.py`; every selection rule is in the file's `rules`):
>     * **motion_routes.json**: `{sources, rules: {rail, sea, air}, rail: [{id (north_south | branch_n), kind (main |
>       branch), from, to, from_city, to_city, cells, pts: [[x, y]], km}], sea: [{port, name, seaport, class, land_hexes,
>       pts}] (illustrative; pts[0] = the port), air: [{a, b (city ids), airport_a, airport_b, rank, airlines, dist_km,
>       p0, c, p1 (quadratic Bézier), international? (true: b is the foreign airport's IATA code)}]}`.
>     * **night_lights.json**: `{sources, rules, domain: [lo, hi] (people / km²), values: [0..1 per cell, null off
>       Vietnamese land], seats: [{id, name, x, y, population, capital}]}` (derived from population, not satellite data).


The pipeline (Python) and the browser (web/js) agree on these files in `web/data/`. Change a contract here first, then on
both sides. All coordinates are **map km**: Albers equal-area, origin top-left, y **down** (see `pipeline/core/geo.py`).
Per-cell arrays have length `grid.cols * grid.rows`, with index `row * cols + col` (pointy-top, odd-r layout, see
`pipeline/core/hexgrid.py` ⇄ `web/js/hex.js`). `null` always means "no data". Never write `0` as a stand-in for "unknown".

## Pipeline conventions

* **Sources** (`pipeline/sources/*.py`) are discovered automatically: any `Source` subclass with `info = SourceInfo(...)`.
  `process()` returns a dict. It may include `"vintage"` (str) and `"_files"` (list of raw-file paths relative to
  `data/raw/<id>/` that this processing actually used; the Almanac cites only those).
* **Builders** (`pipeline/build/*.py`) are discovered automatically: a module with `REQUIRES`, `PRODUCES` and `build()`.
  They run in dependency order. Interims made by builders start with `_`. Helpers without `build()` (e.g. `yields.py`) are fine.
* The **`_world` interim** (made by `world`) holds: `grid`, `projection` (`MapProjection` kwargs), `owner`, `county`,
  `county_samples` (7 county indices per US cell, `[]` for other cells; sample 0 = centre), `states` (fips list, same order as
  world.json states), `counties` (geoid list), `water`, `cover`, `pct` (same as world.json). Builders that need to know whether a
  cell is land must use `owner[cell] >= 0`.
* Python is **standard library only**. Downloads go through `Source.download()` (or `Source.download_prefix()` for the
  leading block of a big sorted file), which cache them and record provenance in `data/raw/<id>/manifest.json`;
  `Source.discard(rel_path)` forgets a cached file that turned out to be bad. All three wrap `core.fetch`.
* Under `--offline` (`core.fetch.OFFLINE`, `Source.offline`) sources skip discovery requests and use the newest complete
  cached data; a download of a file that is not cached raises `OfflineError`.
* **Builder checks.** Any module in `pipeline/build/` may define `check(web_dir: Path) -> list[(level, message)]`, level one
  of `PASS`, `NOTE`, `WARN`, `FAIL`. `pipeline check` discovers and runs them after its own checks (section "builder
  checks", each line prefixed with the module name), so a new builder never edits `pipeline/check.py`. Rules: read only
  `web_dir` (tests point it at a tiny synthetic dataset); report a **missing output as a NOTE** (never WARN/FAIL: the unit
  tests run every discovered check against a dataset without your files); a check that raises is reported as a FAIL.
  Validate your file's shape against this document (keys, types, null rules, cell ranges against world.json) and add a
  short data-quality summary (counts, coverage) as PASS/NOTE lines.
* **ACS interims.** `acs_1yr` keeps every estimate line (`<TABLE>_<line>`, e.g. `C24010_007`) of its tables for the nation
  (`geos["0100000US"]`), the states (`geos["0400000USss"]`) and every CBSA (`cbsa["<5-digit code>"]`): `b01003 c24030 b19025
  b19013 b25064 b25077 b23025` plus, for citizens, `c24010` (occupation; male lines 002-037, female = male + 36), `b01001`
  (age; male 003-025, female = male + 24), `b01002` (median age), `c08301` (commute), `c15003` (education 25+) and `b05002`
  (place of birth). Sexes are **not** summed in the interim: builders add male + female lines. Census leaves some small
  CBSAs out of a table entirely (C24010 has 520 of 536 CBSAs, C08301 525, B05002 535): the CBSA's record then simply lacks
  those keys (treat as null). `acs_5yr` (`geos["0500000USsscc"]`, counties) adds `b21001` (veterans: `B21001_001` civilian
  population 18+, `_002` veterans) and `b23025` (`B23025_001` population 16+, `_006` in the armed forces, by residence).

## world.json

```jsonc
{
  "version": 2,
  "grid": {"radius": 25, "cols": 117, "rows": 90},
  "width": 5002.0, "height": 3301.7, "margin": 200,
  "owner":  [int],   // -1 water, -2 foreign land (Canada, Mexico, the Caribbean), >=0 index into states
  "county": [int],   // index into counties, -1 if none
  "elev":   [int],   // metres. Land: mean of land samples only. Water: mean of the hex's ETOPO samples below sea
                     // level (its depth, <= 0); lakes: min(mean, 0); -4000 where ETOPO has no samples
  "elev_max": [int], // optional: metres, the highest land sample in the hex (0 for water); the art uses it for snow
  "water":  [int],   // 0 land, 1 ocean, 2 coast (next to land or shallower than 200 m), 3 lake
  "relief": [int],   // 0 flat, 1 hills, 2 mountains, 3 peaks (alpine). 0 for water. A hex whose lower 60% of land
                     // samples is flat lowland (spread < 60 m, under 400 m) is eased one class (valley floors)
  "cover":  [int],   // land-cover id (see tables.cover). 0 = unknown/none (water, foreign land outside NLCD)
  "pct": {           // share of the cell's land samples, 0..100 ints (US cells; 0 elsewhere)
    "forest": [int], "crop": [int], "pasture": [int], "grass": [int], "shrub": [int],
    "wetland": [int], "developed": [int]
  },
  "tables": {
    "water":  [{"id": 0, "name": "Land"}, {"id": 1, "name": "Ocean", "color": "#1b4266", "rule": "..."}, ...],
    "relief": [{"id": 0, "name": "Flat", "rule": "..."}, ...],
    "cover":  [{"id": 1, "key": "forest_deciduous", "name": "Deciduous forest", "color": "#4f7a35", "nlcd": [41], "rule": "..."}, ...]
  },
  "states":   [{"fips": "01", "abbr": "AL", "name": "Alabama"}],
  "counties": [{"geoid": "01001", "name": "Autauga County"}],
  "rivers":   [{"name": "Mississippi", "rank": 1, "pts": [x0, y0, x1, y1, ...]}]   // clipped to the map; no lake centerlines
}
```

Cover ids (fixed): 0 none · 1 forest_deciduous · 2 forest_evergreen · 3 forest_mixed · 4 scrub (scrub & desert) ·
5 grassland · 6 pasture · 7 cropland · 8 wetland · 9 urban · 10 barren · 11 ice.
Dominant cover per cell = the largest group among its land samples. A cell is **urban** if NLCD 22+23+24 (developed
low/med/high) ≥ 30% of land samples. NLCD 21 (developed open space) counts toward grassland.

## cities.json

A list sorted by population, descending:

```jsonc
{
  "id": "35620",                  // 5-digit CBSA code
  "name": "New York", "full": "New York-Newark-Jersey City, NY-NJ Metro Area",
  "states": ["NY", "NJ"], "metro": true, "capital": false,   // capital: the national capital (Washington)
  "x": 3912.1, "y": 1100.4,       // principal city's true position (map km)
  "cell": 4567,                   // land cell (owner >= 0), unique per city where possible; banners anchor here
  "population": 20112448, "employed": 9876543,
  "yields": {"food": 15523, "production": 1059252, "gold": 2.1e12, "science": 1470849, "culture": 252479},  // any may be null
  "jobs": {"agriculture": 123, "...": null},
  "median_income": 98000, "median_rent": 1700, "home_value": 650000, "unemployment": 0.0578, "rent_burden": 0.227,
  "gdp": 2.1e12, "gdp_year": 2024,                       // BEA, current dollars; null if unavailable
  "gdp_by_industry": {"manufacturing": 1.2e11, "...": null},  // optional. BEA-withheld (D) county values are
                       // recovered from parent/sibling lines, else the parent's remainder is split in national proportions
  "gdp_undisclosed": null,          // optional: total minus the industries above when some stay null (usd), else null
  "gdp_estimated": ["utilities"],   // optional: industries whose value includes an apportioned county figure, or null
  "growth": 0.0174, "growth_years": [2021, 2025],         // population change, see below
  "counties": ["34003", "36005", "..."],                  // member county GEOIDs (OMB delineation, list 1), sorted
  "footprint": [3721, 3722, 3845, "..."],                 // US land cells of the metro, sorted (see below)
  "pop_series": {"2020": 20081935, "2021": 19708911, "...": null, "2025": 20112448},  // PEP, or null
  "ranks": {"population": 1, "gdp": 1, "gdp_per_capita": 12, "growth": 301,
            "food": 1, "production": 1, "gold": 1, "science": 1, "culture": 1},     // 1 = top; null if value null
  "peers": ["31080", "16980", "..."]                      // ids of the 5 cities closest in population
}
```

* **`footprint`**: the hexes that make up the metro on the map (City view). A US land cell (`owner >= 0`) belongs to
  a city when at least 4 of its 7 county samples (`_world.county_samples`) fall in the CBSA's member counties. The
  city's own `cell` is always included, even when it fails that test (a small metro, or a banner cell nudged away), so
  `footprint` is never empty. A cell is in at most one footprint by the majority rule, but a city's own `cell` may also
  sit in a bigger neighbour's footprint.
* **`counties`**: the CBSA's member counties from the OMB delineation (`cbsa_delineation`, list 1), the same list GDP is
  summed over. Some may be outside the map's county list (none are, today).
* **`pop_series`**: `{year (string): population}` for every year of the population-estimates vintage (2020 … latest,
  `pep_population`), on today's metro borders. A year without an estimate is `null`; the whole field is `null` when the
  CBSA is not in the estimates or its county list there differs from the delineation (the same guard as `growth`).
  These are PEP numbers, so the latest year will not equal the ACS `population`.
* **`ranks`**: rank among all cities in cities.json (metro and micro), 1 = highest, for `population`, `gdp`,
  `gdp_per_capita` (`gdp / population`), `growth` (1 = fastest growing) and each yield key. `null` where the value is
  null; non-null ranks are a permutation of 1..N, ties broken by population.
* **`peers`**: the 5 other cities whose population is closest to this one's, by ratio (|log(p / q)|), nearest first.

**Growth** (cities, states and `nation.nation`): `growth = population(end) / population(2021) - 1`, a fraction
(0.0174 = +1.74%), over `growth_years = [2021, end]`, where `end` equals nation.json `year` (the ACS year the panels
show). Both populations come from one vintage of the Census population estimates (PEP, source `pep_population`), which
estimates every year on the current (July 2023) metro delineations and with the same methods. So a city's growth is
like for like: no county added or dropped between the two years (e.g. Chicago without Kenosha County in both years,
Connecticut's planning regions back to 2020, renamed areas such as Kiryas Joel-Poughkeepsie-Newburgh), and no mix of
estimate vintages. `population` itself stays the ACS 1-year total; the two are different estimates and will not
divide exactly. The same `growth_years` is used in every file; it is null only when no estimates were fetched.
`growth` is **null** (never a guess) when:

* |growth| > 25% (a sanity cap; no area comes near it);
* for cities: the CBSA is not in the PEP metro file, or its member counties there differ from the OMB delineation
  the rest of the map uses (`cbsa_delineation`). See `pipeline/build/growth.py`.

Currently every city, every state and the nation have a rate. `check` fails if a state or the nation has none while
`growth_years` is set, if rows disagree on `growth_years`, or if it does not end at nation.json `year`.

## states.json

A list in the same order as world.json `states`, each with the same economic fields as a city (`population`, `employed`,
`yields`, `jobs`, medians, `unemployment`, `rent_burden`, `gdp`, …) plus `fips`, `abbr`, `name`,
`growth`/`growth_years` (as above), `ranks: {yieldKey: 1..49}` (1 = largest), and `label: {x, y, angle, size}` (null
for a state without hexes, i.e. DC). `label` is an optional suggested anchor for the big state name: `angle` in degrees
clockwise, `size` a suggested font height in map km, clamped to 14..110 km. The 14 km minimum can exceed very small
states (RI, DE), so the frontend should still clamp or hide those labels. The frontend may compute its own.

Also, per state:

```jsonc
"land": {"forest": 0.312, "crop": 0.204, "pasture": 0.051, "grass": 0.12, "shrub": 0.08, "wetland": 0.06,
         "developed": 0.044},   // or null (no hexes, i.e. DC)
"energy": {"unit": "MW", "total": 30530,
           "by_type": {"nuclear": 3937, "hydro": 0, "coal_plant": 0, "gas_plant": 5100, "geothermal": 0,
                       "pumped_storage": 0, "wind": 0, "solar": 7250, "battery": 4200},
           "sites": {"nuclear": 1, "hydro": 0, "...": 0},
           "note": "Only the mapped sites in resources.json ... not the state's total capacity."}
```

* **`land`**: land-cover shares as **0..1 fractions**: the mean of world.json `pct` over the state's cells
  (`owner == index`) that have land-cover samples (`cover > 0`). Keys are world.json `pct` keys. `null` for a state
  without such cells (DC).
* **`energy`**: MW summed from resources.json items whose `cell` is in the state, for every resource type with unit
  `MW` (all such types appear; `0` means no mapped site, a real zero for the map, not for the state). **It only counts
  the mapped sites above each type's threshold** (e.g. gas plants ≥ 1,500 MW, wind ≥ 500 MW per hex; see the types'
  `description`), so it is **not** the state's total generating capacity; `note` says so in plain words for the UI.
  Items count in their resources.json `state`; a site EIA files once per state (Hoover Dam, AZ + NV) is one item
  and counts in the state of its larger part. `sites` = number of mapped sites per type.
  `energy` is `null` if resources.json was not built.

## nation.json

```jsonc
{
  "vintage": "ACS 2025 1-year", "year": 2025,
  "gdp_vintage": "BEA CAGDP2, 2024",
  "nation": { /* same economic shape as a city */ },
  "yields": [{"key": "food", "icon": "y-food", "emoji": "🌾", "label": "Food", "color": "#7fbf3f",
              "unit": "workers|usd", "description": "..."}],
  "industries": {"agriculture": "Agriculture, forestry, fishing & hunting"}
}
```

## lenses.json

Produced by `pipeline/build/lenses.py`.

```jsonc
{
  "vintage": "ACS 2024 5-year",
  "groups": [{"id": "people", "name": "People"}, {"id": "prosperity", "name": "Prosperity"}, {"id": "knowledge", "name": "Knowledge"},
             {"id": "life", "name": "Daily life"}, {"id": "land", "name": "Land"}],
  "lenses": [{
    "id": "density", "group": "people", "name": "Population", "icon": "l-people", "emoji": "👥",
    "unit": "people / km²", "format": "int|usd|pct|float|minutes|years",   // pct values are 0..1 fractions
    "scale": "log|linear", "domain": [1, 2000],   // 2nd-98th percentile of the hex values, computed at build time "ramp": ["#..", "..."], "higher_is": "good|bad|neutral",
    "source": "acs_5yr", "description": "...",
    "values": [number|null],       // per cell; null on non-US cells
    "note": "...",                 // optional: a short caveat the legend always shows (e.g. what a count does not measure)
    "level": "34" | "63",          // province lenses: the frame each hex's value belongs to
    "data_year": 2025,             // the calendar year the data ends in (pipeline/build/indicators.py: the year label's
                                   // last year, else pipeline/freshness.json `years`)
    "timeless": "...",             // optional: terrain and climate normals never age (freshness.json `timeless`)
    "agg": "sum|weighted:<w>|none",// optional: the 63 → 34 rule (pipeline/agg.json) of a lens painted by province
    "aggregated": {"from": "63", "rule": "...", "nature": "modelled"}, // optional: combined from the 63 (also nature,
                                   // nature_note "Aggregated from the 63 former provinces")
  }],
  "freshness": {"max_age_years": 5, "rule": "..."}
}
```

**Province frame and freshness** (`pipeline/build/indicators.py`, run after every `ext_*` builder): a lens painted by
the 63 former provinces is repainted on the 34 (every hex of a province holds its value): NSO's 34-province table when
`pipeline/agg.json` names one (`published`: `data/stats/p34/<file>`, `scale`, `usd` at the year's World Bank rate,
`per` another file) for the lens's year, else its former provinces combined by `agg` (marked modelled); `agg: none`
keeps `level: "63"` ("công bố theo 63 tỉnh cũ (năm X)" in the legend). The legend shows every lens's data year
(`lg-year`). A lens with `data_year` more than `freshness.max_age_years` before the current Vietnam year
(`app/provenance.js stale()`, core/clock `now`) is dropped when lenses_index.json loads (main.js `fillLenses`): not in
the Map panel, search, palette or 📊, and a `#lens=` link to it opens the default map. docs/DATA_REFRESH.md "Stale
sources" lists them (checked by tests/test_presentdata.py).

**What the browser loads.** lenses.json is the build artefact every lens builder appends to; it is not deployed.
`pipeline/build/pack.py` (run by `store.write_web("lenses.json", …)`, by `pipeline serve`, by `tools/regress.py` and by
CI before the Pages upload; its output is gitignored) splits it into `lenses_index.json` (the same object with every
lens's `values` removed, ~35 kB) and `lens/<id>.json` (that lens's `values` array). The page loads the index at start
and a lens's values only when something needs them: `app.setLens` waits for them (the hash keeps the requested lens
meanwhile), other readers call `app.lensValues(id | lens) → Promise<values | null>`, which also sets `lens.values`
on the shared lens object. A lens in `app.lensById` / `app.data.lenses` has no `values` until then.

**Categorical lenses** (`"format": "category"`): each value is an integer index into `categories` (or null);
`"categories": [{"id": "catholic", "name": "Catholic", "color": "#…", "description"?: "…"}]` (≥ 2), `ramp` = the
categories' colours in the same order, `"scale": "linear"`, `"domain": [0, n - 1]` (so the ramp stops land exactly on the
colours). The legend shows swatches (click one to show only it) and tooltips show the category name. `check` enforces all
of this.

**County lenses from the Religion Census, CDC PLACES, FEMA and ACS veterans** (ids are a contract with the frontend, which may link to them):

| id | group | format | values | note (legend caveat) |
|---|---|---|---|---|
| `faith` | `faith` (group "Faith") | `float`, unit `adherents per 100 residents`, domain clamped to `[0, 100]` | 2020 U.S. Religion Census adherents ÷ 2020 population × 100 (compute it; do not trust the RATE columns), per county spread to hexes like the other county lenses. Can exceed 100 (adherents are counted where the congregation is) | required: counts congregations' adherents where they worship, not residents' beliefs; about half of Americans are counted; some traditions (notably historically Black churches) are under-reported; 2020 data |
| `faith_tradition` | `faith` | `category`: `evangelical`, `mainline`, `black_protestant`, `catholic`, `orthodox`, `lds`, `other` (Latter-day Saints split out of ARDA's "Other") | the county's largest tradition by adherents; null where no adherents were reported | same caveat |
| `amenities` | `life` | `float`, unit `index`, `higher_is: good` | 100 − 10 × mean z-score of the CDC PLACES age-adjusted shares of frequent mental distress, depression, fair/poor health and no leisure-time activity (state the exact recipe in `description`); null where PLACES has no BRFSS core data (all of KY and PA in the 2025 release): never imputed | required: model-based estimates, not a happiness survey |
| `disasters` | `hazards` (group "Hazards") | `int`, unit `declarations` | distinct FEMA major-disaster (DR) declarations naming the county since 2000 (Biological/COVID excluded; deduplicated by disaster number) | required: a declaration is an administrative act, not a measure of damage |
| `veterans` | `people` | `pct` (0..1) | ACS 5-year `B21001_002 / B21001_001` (veterans among civilian adults 18+) | |

Connecticut: the map's counties are the 2022 planning regions (`09110`…`09190`). Sources on the 8 legacy counties (USRC,
FEMA) need an overlap crosswalk, or CT stays null and the lens `note`/`description` says so.

**As built** (`pipeline/build/lenses.py` `community_lenses`, appended after the land lenses so the
existing lenses keep their array positions; every county value is spread to hexes with the same population weights as
the other county lenses, and the county formulas are shared with counties.json):

* `faith` (source `usrc_2020`): county `adherents / POP2020 × 100` (1 decimal); hex = population-weighted mean;
  `domain` fixed `[0, 100]` (no percentile note); counties can exceed 100 (max ≈ 450). **CT is null** (USRC's 8 old
  counties are not apportioned: no town-level adherent counts exist), as are the two counties with a blank total.
* `faith_tradition` (`usrc_2020`): categories in this order `evangelical, mainline, black_protestant, catholic, orthodox,
  lds, other` (each `{id, name, color, description}`; `other` = ARDA "Other" minus Latter-day Saints). Hex value = the
  tradition with the most adherents after summing each county's adherents × the share of the county in the hex; null
  where none were reported. Icon `l-faith-tradition`, name "Largest tradition".
* `amenities` (`cdc_places`), **named "Wellbeing"** (the id stays `amenities` for URLs and icons; the description says
  it stands in for the strategy-game Amenities): `100 − 10 × mean(z)` over `mhlth, depression, ghlth, lpa` (`_adjprev`), z against the
  unweighted mean ± SD of all mapped counties that have all four (the values are printed in `description`); unit
  `index (100 = average county)`, 1 decimal. Null for KY, PA (and Loving County, TX). PLACES already uses CT planning
  regions.
* `disasters` (`fema_declarations`): hex = population-weighted mean of the county counts **rounded to a whole number**
  (`format: int`); no nulls (0 = no declaration, a real zero). CT regions count a disaster declared for any old county
  they overlap (Census town crosswalk `ct_cou_to_cousub_crosswalk.xlsx`).
* `veterans` (`acs_5yr`): pct, 4 decimals; no `note`.
* Icons (fall back to the emoji until `web/js/icons.js` has them): `l-faith` 🕍, `l-faith-tradition` ⛪, `l-amenities` 🎭,
  `l-disasters` 🌪️, `l-veterans` 🎖️. Groups `faith` and `hazards` sit between `life` and `land`.
* `lenses.py` defines `check(web_dir)` (presence, required notes, faith domain, a short coverage summary).

## resources.json

```jsonc
{
  "types": [{"id": "nuclear", "name": "Nuclear plant", "category": "energy|mineral|agri",
             "emoji": "☢️", "icon": "r-nuclear", "color": "#e8d44d",
             "unit": "MW", "description": "...", "source": "eia_860m"}],
  "items": [{"type": "nuclear", "name": "Palo Verde", "x": 1234.5, "y": 2345.6, "cell": 4321,
             "value": 3937, "detail": "3 units, Arizona Public Service"}]
}
```

Each item also has `"state": "AZ"` (the state the source files the site under, e.g. EIA's plant state; for oil/gas
play hexes, or when that state is not on the map, the state owning its `cell`; a border site such as Vogtle, GA, can sit
in a hex another state owns) and `"cbsa": "38060"` (the id of the
cities.json city whose member counties contain the county at the cell's centre, `world.county[cell]`, or `null`).

Items are the meaningful sites only (thresholds are documented in each type's `description`). The frontend draws at most
one icon per cell at low zoom (the highest-ranked type wins) and may show more when zoomed in.

```jsonc
"summary": {
  "note": "Totals of the mapped sites only (each type's threshold applies) ...",
  "national": {"nuclear": {"count": 54, "value": 96952, "unit": "MW"}, "oil": {"count": 120, "value": null, "unit": "km² play area"}},
  "states":   {"AZ": {"nuclear": {"count": 1, "value": 3937, "unit": "MW"}, "...": {}}}   // only types present
}
```

`summary.national` has every type in `types`; `summary.states` has, per state abbr with at least one item, the types
present there. `value` is the sum of the items' `value` (nulls skipped), or `null` for a type whose values are not
additive: oil and gas items each carry their whole play's area, so summing them is meaningless.

## counties.json

One row per county on the map (the lower 48 + DC, world.json `counties` order), **column-oriented**:

```jsonc
{
  "vintage": "ACS 2024 5-year",
  "fields": [{"key": "population", "label": "Population", "format": "int", "unit": "people", "higher_is": "neutral",
              "source": "acs_5yr", "description": "..."}],    // one entry per column, in column order
  "columns": ["geoid", "name", "state", "population", "land_km2", "density", "income", "home_value", "poverty",
              "median_age", "foreign_born", "bachelors", "broadband", "commute", "homeownership", "uninsured",
              "forest", "crop", "pasture", "developed", "cbsa", "cell"],
  "rows": [["01001", "Autauga County", "AL", 59285, 1539.6, 38.5, 69841, 197900, 0.11, 39.1, ...,  "33860"]]
}
```

`rows[i][j]` is column `columns[j]` of county i; `fields` describes each column (`fields[j].key == columns[j]`).
`format` is one of the lens formats plus `text` (geoid, name, state, cbsa) and `km2`; as in lenses, `pct` values are
**0..1 fractions**. County metrics are computed exactly as the matching lenses (lens id `age` → `median_age`, `home` →
`home_value`). `density` = ACS population ÷ Gazetteer land area (people / km²). Land shares (`forest`, `crop`,
`pasture`, `developed`, same groupings as world.json `pct`) are the mean of the hex shares over the county's sample
points (`_world.county_samples`: a hex counts once per sample of the county in it), `null` for small counties that no
sample hits. `cbsa` is the cities.json id of the metro/micro area the county belongs to (OMB delineation), or `null`
(not in a CBSA, or in one too small for ACS 1-year data and so not in cities.json). `cell` (format `int`) is a
representative US land cell: the one nearest the county's Gazetteer centre point, in its own state where possible, so a
county smaller than a hex can still be ringed and framed. `null` always means no data.

**Faith, wellbeing, disaster and veteran columns** (`pipeline/build/counties.py` `community_fields`; `fields` describe
each, same null rules), after `cell`, in this order: `faith` (float, adherents per 100 residents, 1 decimal; null for CT), `faith_tradition` (text: a `faith_tradition`
category id), `amenities` (float index, 1 decimal), `mhlth` (pct, PLACES age-adjusted frequent mental distress),
`loneliness` (pct, PLACES; null in about 845 counties of states PLACES 2025 left out), `disasters` (int, DR declarations
since 2000-01-01, 0 = none), `veterans` (int, `B21001_002`), `veterans_pct` (pct of civilians 18+), `armed_forces` (int,
ACS `B23025_006`), `armed_forces_pct` (pct of population 16+). A column whose source interim is missing is all null.
Categorical county columns are `text` (the category id), not `category`.

## Optional map-layer files

Every file below is **optional**: the app and `check` work without it, and each owning builder validates its own file with
a `check(web_dir)` (see Pipeline conventions). Shared rules:

* Top level always has `"version": 1`, `"vintage"` (a human string, or `{part: string}`), and `"sources": [source ids]`
  (sources.json ids, so the Almanac can cite them).
* `cell` = a world.json cell index (pointy-top odd-r, `row * cols + col`); a site's `cell` is a US land cell (`owner >= 0`)
  unless stated. `x`, `y` = map km. `county` = 5-digit GEOID from world.json `counties` (or null), `cbsa` = a cities.json
  `id` (or null), `state` = postal abbr.
* Money is **US dollars** (not thousands or millions) unless the key says otherwise (`_musd`); shares are 0..1 fractions;
  `null` = unknown, never `0`. A value that is a **lower bound** (suppressed parts left out) says so (`lower_bound: true`
  or a `suppressed` count).
* Rules that pick things (districts, wonders, routes) are published inside the file as text (`rule` / `rules`) so the UI
  and the Almanac can quote them.
* **Loading** (browser): `infrastructure`, `military`, `wonders`, `trade`, `places` load eagerly right after the first frame (keep
  each **under ~300 kB**); `citizens`, `districts`, `disasters` load on demand with `app.loadData(name)`.

### citizens.json (lazy)

Per metro, the citizen mix for the City View's person icons, from ACS 1-year (`acs_1yr`), built by
`pipeline/build/citizens.py`. Figures are computed in the pipeline with **largest-remainder rounding** (each row's
figures sum exactly to its `figures` count), so the frontend only draws icons. About 950 kB: load on demand.

```jsonc
{
  "version": 1, "vintage": "ACS 2025 1-year", "year": 2025, "sources": ["acs_1yr"],
  "figures": {"workforce": 20, "age": 10, "commute": 10},   // icons per row (education/nativity have no figures)
  "rows": {"workforce": "Employed civilians 16+ by occupation", "age": "…", "commute": "…", "education": "…", "nativity": "…"},
  "groups": {   // the categories of each row, in display order
    "workforce": [{"key": "executive", "label": "Executives & managers", "icon": "c-executive",
                   "lines": "C24010 004 (male lines; female = male + 36)"},
                  {"key": "engineer"}, {"key": "scholar"}, {"key": "healer"}, {"key": "service"}, {"key": "clerk"},
                  {"key": "farmer"}, {"key": "builder"}, {"key": "maker"}],
    "age": [{"key": "child"}, {"key": "young"}, {"key": "midlife"}, {"key": "elder"}],
    "commute": [{"key": "drove_alone"}, {"key": "carpool"}, {"key": "transit"}, {"key": "walk"}, {"key": "other"}, {"key": "home"}],
    "education": [{"key": "less_than_hs"}, {"key": "high_school"}, {"key": "some_college"}, {"key": "bachelors"}, {"key": "graduate"}],
    "nativity": [{"key": "born_in_state"}, {"key": "other_state"}, {"key": "native_abroad"}, {"key": "foreign_born"}]
  },   // every entry has "label", "lines" and a suggested "icon" id (c-*; not yet in icons.js: fall back to a person)
  "rule": {"specialist_high": 1.5, "specialist_low": 0.67, "min_share": 0.01, "max_high": 4, "max_low": 2, "text": "…"},
  "national": { /* a row for the US (geos 0100000US); "specialists": [] and no "reliable" */ },
  "cities": {"41940": { /* a row */ }}   // every cities.json id; a city absent from all five tables → null
}
// a row:
{
  "workforce": {"total": 1056000, "counts": {"executive": 211000, …}, "shares": {"executive": 0.2, …},
                "figures": {"executive": 4, …}} | null,      // null when Census left the CBSA out of C24010
  "age": {"total": …, "counts": {…}, "shares": {…}, "figures": {…}, "median": 38.4 /* B01002_001, or null */} | null,
  "commute": {"total": …, "counts": {…}, "shares": {…}, "figures": {…}} | null,   // workers 16+ (C08301_001)
  "education": {"total": …, "counts": {…}, "shares": {…}, "bachelors_plus": 0.57} | null,  // adults 25+
  "nativity": {"total": …, "counts": {…}, "shares": {…}, "foreign_born": 0.42, "born_in_state": 0.31} | null,
  "specialists": [{"row": "workforce", "key": "engineer", "share": 0.26, "national": 0.074, "ratio": 3.5}],
  "reliable": true   // false for micropolitan areas (1-year margins of error are large there; the UI greys them)
}
```

* `counts` are whole people (rounded estimates); `shares` = count ÷ `total`, 3 decimals; every category of a row is
  present (a category can be 0). A row is null when Census left the CBSA out of that table (2025: 15 cities have no
  C24010 row, 10 no C08301 row) — never zeros.
* `specialists`: categories of any row whose share is ≥ 1.5× (up to 4, strongest first) or ≤ 0.67× (up to 2,
  strongest first) the national share; categories under 1% both in the city and nationally are skipped as noise.
  Ratios are computed from unrounded shares. Use them for the up/down chevrons and the "great person" call-out.

Category → lines (C24010 male line, female = +36): executive 004; engineer 007; scholar 011; healer 016 + 020; service
019 − 020; clerk 027; farmer 031; builder 030 − 031; maker 034 (they sum to `C24010_001`). Age (B01001 male, female = +24):
child 003-006, young 007-012, midlife 013-019, elder 020-025. Commute (C08301): drove_alone 003, carpool 004, transit 008,
walk 009, other 010, home 011 (shares of workers, not of all people). Education (C15003): less_than_hs 002-009,
high_school 010-011, some_college 012-014, bachelors 015, graduate 016-018. Nativity (B05002): born_in_state 003,
other_state 004, native_abroad 002 − 003 − 004, foreign_born 013. All five sums were verified to equal each table's
total line on the national row. Labels are plain words (original names; no game's unit names).

### districts.json (lazy)

Real industry specialisation from BLS QCEW annual averages (`bls_qcew`, ~40 industry slices), as strategy-game
districts, built by `pipeline/build/districts.py`. 2025 QCEW publishes metros as totals only, so **metro values are
sums of member counties** (cities.json `counties`), and LQ = (metro jobs in the district's NAICS ÷ metro total covered
jobs) ÷ (the same US ratio). The total is QCEW industry 10, all ownerships. About 670 kB: load on demand.

```jsonc
{
  "version": 1, "vintage": "BLS QCEW 2025 annual averages", "year": 2025, "sources": ["bls_qcew", "ipeds"],
  "rule": {"min_lq": 1.25, "min_jobs": 1000, "min_share": 0.01, "specialty_lq": 3.0, "specialty_jobs": 5000, "specialty_share": 0.005, "max_per_city": 5,
           "harbor_needs_water": true, "badge_lq": 6.0, "badge_share": 0.03, "college_share": 0.15, "text": "…(quote this in the UI)…", "county_note": "…"},
  "catalog": [{
    "id": "campus", "name": "Campus", "icon": "d-campus", "color": "#4a7bd0",
    "naics": ["5417", "6113", "5415", "5132", "5182"],   // codes summed for the district's score
    "own": [1, 2, 3, 5],                                  // QCEW ownership codes summed
    "sub": {"5417": "Research labs", "6113": "Universities", "5132": "Software", …},  // the listed specialities
    "badge": {"id": "scientific", "label": "Knowledge city", "labels": {"6113": "College town", "5132": "Tech city", …}},
    "description": "…", "caveat": null        // e.g. encampment: "Civilian defense staff only; …"
  }],
  "industries": {"3344": {"title": "Semiconductor and other electronic component manufacturing", "us_emp": 380000}},
  "national": {"emp": 155732363, "avg_pay": 76000},
  "cities": {"41940": {
    "emp": 1180000, "avg_pay": 152000, "counties": [2, 2],      // [counties with a disclosed total, member counties]
    "top": [{"naics": "3344", "emp": 45000, "lq": 15.1, "avg_pay": 251000, "oty_pct": 0.021,
             "suppressed": 0, "lower_bound": false}],           // up to 8 fetched industries by LQ (≥ 1,000 jobs,
                                                                // all ownerships; the 2-digit 31_33/52/22 excluded)
    "districts": [{"id": "campus", "lq": 2.82, "emp": 157377, "share": 0.133, "avg_pay": 190000,
                   "sub": "5415", "sub_lq": 4.66, "sub_emp": 60000,  // strongest speciality (null if none ≥ 1,000 jobs, LQ > 1)
                   "sub_lower_bound": false,  // the speciality's own value is a lower bound (show ≥)
                   "via": "broad",            // "broad" (the district passes) | "specialty" (only a speciality does)
                   "strength": 101000,        // jobs above the national norm, emp − emp/LQ: the ranking key
                   "suppressed": 2, "lower_bound": true}],   // passing the rule, strongest first, ≤ 5
    "badge": {"id": "scientific", "label": "Tech city", "district": "campus", "basis": "qcew",
              "text": "Computer services: 4.7× the national share of jobs"}  // "≥4.7×" when a lower bound;
                                                    // "Seat of government"/"Capital city" only for capital metros
           | {"id": "scientific", "label": "College town", "district": "campus", "basis": "ipeds", "withheld": true,
              "text": "Pennsylvania State University: R1 research university enrolment equal to 34% …"}
           | null
  } | null},                                                    // null: no member county has QCEW data
  "counties": {"06085": {"emp": 1100000, "districts": [["campus", 2.9, 150000]]}}  // [id, lq, emp], same rule
}                                                               // (no Harbor water test), every county with a total
```

Districts (fixed ids, in this order; NAICS 2022):

| id | name | summed NAICS (own) | specialities (`sub`) | badge id |
|---|---|---|---|---|
| campus | Campus | 5417, 6113, 5415, 5132, 5182 (all) | research labs, universities, software, computer services, data hosting | scientific |
| commercial_hub | Commercial hub | 52 (all) | 5231 securities, 524 insurance | commercial |
| industrial_zone | Industrial zone | 31-33, 211, 2121 (all) | 3361 autos, 3344 chips, 3254 pharma, 3241 refining, 331 metals, 211 oil & gas, 2121 coal | industrial |
| harbor | Harbor | 483, 4883 (all) | shipping lines, port services | maritime |
| theater_square | Theater square | 711, 512, 516 (all) | arts & sports, film, broadcasting | cultural |
| entertainment_complex | Entertainment complex | 713, 721 (all) | 7132 casinos, 713 amusement, 721 hotels | entertainment |
| aerodrome | Aerodrome | 481, 4881, 3364 (all) | airlines, airport services, aerospace | aviation |
| government_plaza | Government plaza | 921-927 (federal, state) | offices, courts/police/prisons, benefits, economic agencies, 927 space | governmental |
| encampment | Encampment | 928110 (federal, state) | defense civilians | militaristic |
| aqueduct | Aqueduct & dam | 22 (all) | 2211 power, 2213 water | utility |

* **Rule** (also in `rule.text`): a district appears when its summed LQ ≥ 1.25 and it has ≥ 1,000 jobs or ≥ 1% of the
  metro's jobs (`via: "broad"`), or when one of its specialities has LQ ≥ 3 with ≥ 1,000 jobs (`via: "specialty"`, e.g.
  Houston's oil and gas inside an average-sized Industrial zone: `lq` is then below 1.25). Districts are ranked by
  `strength` (jobs above the national norm, the larger of the district's and its qualifying speciality's), so a small,
  extreme speciality does not outrank what most of a city does; up to 5. Harbor needs a footprint hex that is water or
  next to water, or that a world.json river crosses.
* **Badge** = the strongest district's `badge`, unless a listed district has LQ ≥ `badge_lq` (6) and ≥ `badge_share`
  (3%) of the metro's jobs, in which case the strongest such district (Huntsville, Alamogordo: Military town). So
  `badge.district` is one of the city's `districts`, not always the first. The label is the speciality's nickname
  (`labels[sub]`) when that speciality has LQ ≥ 3, else the district's generic nickname — one vocabulary of nicknames:
  Knowledge city, Finance city, Factory town, Port city, Arts city, Resort city, Air hub, Government town, Military
  town, Utility town. A Government plaza in the national capital (cities.json `capital`) is "Capital city".
  `basis: "ipeds"`: when no Campus district passes because BLS withheld some of a member county's Campus rows, and R1
  universities' IPEDS 12-month enrolment is ≥ `college_share` (15%) of the metro's population, the badge is
  "College town" (`district: "campus"`, `withheld: true`; the campus is *not* in `districts`; State College, Ithaca,
  Champaign, Ames …). null when no district passes and no such rule applies ("diversified").
* Suppressed county rows (`disclosure_code` N, published as 0) are left out of the sums: `suppressed` = how many member
  counties had a withheld part of that value, `lower_bound` = suppressed > 0 (the UI shows "≥"). A value with no
  disclosed county at all is null, never 0. Big single employers are often withheld (e.g. the University of Michigan in
  Ann Arbor, Penn State), so Campus undercounts some college towns.
* Encampment here is QCEW NAICS 928110 (civilian DoD staff and state Guard employees). Uniformed troops come from
  military.json `cities`: the City View shows an Encampment when either file has one, with military.json's tier label.
* QCEW leaves out the self-employed, most farm workers, railroads and uniformed military; jobs are counted where the
  employer's establishment is, not where workers live.

### infrastructure.json (eager)

Tile improvements: roads and rail rasterised onto hex links (no polylines), plus ports and airports as sites. Built by
`pipeline/build/infrastructure.py` from `natural_earth_roads` (NE 1:10m roads + railroads, pinned v5.1.2), `usace_ports`
and `faa_airports` (both in `pipeline/sources/transport_hubs.py`). About 200 kB.

```jsonc
{
  "version": 1,
  "vintage": {"roads": "Natural Earth v5.1.2 (1:10m)", "rail": "…", "ports": "USACE principal ports, CY2023 tonnage",
              "airports": "FAA CY2025 enplanements, CY2025 all-cargo"},
  "sources": ["natural_earth_roads", "usace_ports", "faa_airports"],
  "rules": {"roads": "…", "rail": "…", "ports": "…", "airports": "…"},   // selection rules, quotable in the UI
  "road_classes": [{"id": "interstate", "name": "Interstate"}, {"id": "major", "name": "Major highway"}],
  "rail_tiers": [{"id": "main", "name": "Main line"}, {"id": "secondary", "name": "Secondary line"}],
  "hubs": {"L": "Large hub", "M": "Medium hub", "S": "Small hub", "N": "Nonhub primary"},
  "roads": [[3721, 3722, 0, "I-95"]],   // [cell a, cell b, class index, route name or null]; a < b, neighbours, unique pair
  "bridges": [[x0, y0, x1, y1]],         // long road bridges / causeways next to water (map units): roads over water only along these
  "rail": [[3721, 3845, 0]],            // [a, b, tier index]; a < b, neighbours, unique pair
  "ports": [{"id": "2031", "name": "Houston Port Authority", "type": "coastal|great_lakes|inland", "rank": 1,
             "tons": 309531236, "domestic": …, "foreign": …, "imports": …, "exports": …, "year": 2023,   // short tons
             "x": …, "y": …, "cell": 9123, "county": "48201", "cbsa": "26420", "state": "TX"}],     // sorted by rank
  "airports": [{"id": "ATL", "name": "Hartsfield/Jackson Atlanta International", "city": "Atlanta", "hub": "L|M|S|N|null",
                "enplanements": 51459786, "enplanements_prev": 52511402, "cargo_lbs": 2864017498 | null, "year": 2025,
                "x": …, "y": …, "cell": …, "county": …, "cbsa": …, "state": "GA"}]   // sorted by enplanements, desc
}
```

* **Links** join **neighbouring** cells, at least one end on US land (`owner >= 0`) and neither end foreign land
  (`owner == -2`). Each line is sampled every 4 km, gaps are filled by a hex line walk, and a cell the line only clips
  at a corner is dropped (so a road along a row boundary does not zigzag). A pair appears once, with its best class
  (an Interstate link is never also a major link). Rail samples inside Canada or Mexico are dropped.
* **Road classes**: 0 = every NE road with `level == "Interstate"`; 1 = other roads at NE scale rank ≤ 6 plus
  expressways typed "Major Highway"/"Beltway". Route names: `I-95`, `US 101`, or the NE name for state roads; where
  several routes share a link the lowest number wins. **Rail tiers**: 0 = NE scale rank ≤ 5, 1 = 6–7.
  Natural Earth road and rail work is map art, not statistics (older alignment, about half the real rail network).
* **Ports**: USACE principal ports in the lower 48 (port-area centroid; long river ports are approximate). **Airports**:
  every primary airport (`hub` L/M/S/N) plus every airport in FAA's all-cargo table (`hub` null if not primary),
  placed by FAA id with the NASR airport master. `enplanements` null when the airport is only in the cargo table;
  `cargo_lbs` (all-cargo landed weight) null when it is not in the cargo table (not zero cargo).
* A site's `cell` is the US land cell at its point, else the nearest within 2 hexes; `x`/`y` stay the true position (a
  port's may be on water). `county`/`cbsa` come from that cell's centre county (OMB delineation, cities.json ids only).
  Tons and pounds are as published (short tons, landed lbs).

### road_lines.json (lazy, with the first road drawn)

The roads and rails of infrastructure.json as their mapped lines (`pipeline/build/ext_road_lines.py`, the same
OpenStreetMap downloads): what the 2D map draws and what moves along it follows (`ext/street/geom.js` loadRoads,
`render/art/improvements.js` prepareNetwork). An end that stopped within 480 m of another line, with a mapped way
between, is joined to it. infrastructure.json's hex links stay for what counts by hex. About 120 kB
gzip.

```jsonc
{ "version": 1, "vintage": "2026-11", "sources": ["osm_roads", "osm_rail"], "rules": {…},
  "q": 10,                              // steps per map unit (20 m)
  "roads": [[0, 0, x, y, dx, dy, …]],   // class (0 expressway, 1 national road), 1 on QL.1, then the points: each a step from the one before
  "bridges": [[x, y, dx, dy, …]],       // bridges and tunnels of 300 m and longer, 200 m more at each end: drawn over the water
  "rail": [[0, x, y, dx, dy, …]],       // tier (0 main line, 1 branch), points
  "trains": {"north_south": [x, y, dx, dy, …]} }  // motion_routes.json's rail routes along the rails
```

### trade.json (eager)

Freight "trade routes" between FAF5 zones (`faf5`), domestic flows only (`trade_type` 1), newest FAF year. Built by
`pipeline/build/trade.py` (after infrastructure, whose road links the drawn paths follow). About 70 kB.

```jsonc
{
  "version": 1, "vintage": "FAF5.7.1, 2024", "year": 2024, "sources": ["faf5"],
  "rule": "The 40 largest domestic freight flows by value between FAF zones in different states …",   // quote in the UI
  "path_note": "FAF gives a shipment's start and end zones, not its route: …",                          // quote in the UI
  "units": {"value_musd": "million current US dollars", "tons_k": "thousand short tons", "tmiles_m": "million ton-miles"},
  "modes": [{"id": "truck", "name": "Truck"}, {"id": "rail", …}, {"id": "water"}, {"id": "air"}, {"id": "multiple"},
            {"id": "pipeline"}, {"id": "other"}],                  // FAF dms_mode 1..7, in this order
  "commodities": {"43": "Mixed freight"},                          // SCTG2 code → FAF's short name (codes used below)
  "national_musd": {"domestic": 19788731.6, "import": 3134841.1, "export": 2045950.5},   // all zones incl. AK and HI
  "zones": [{"id": "092", "faf": ["092", "341", "363", "423"], "name": "New York-Newark, NY-NJ-CT-PA", "short": "New York",
             "kind": "metro|rest_of_state", "states": ["CT", "NJ", "NY", "PA"], "cities": ["35620", "…"],   // population order
             "counties": 30,                                          // member counties on the map
             "anchor": {"cell": 3845, "x": …, "y": …, "city": "35620" | null} | null,
             "partners": [["251", 61923.5, "truck"]],                // top 5 partner zones, any state: [zone, value_musd, top mode]
             "totals_musd": {"within": …, "other_zones": …, "import": …, "export": …}}],   // sorted by id
  "routes": [{"a": "092", "b": "251", "rank": 1, "value_musd": 61923.5, "tons_k": 15089.1, "tmiles_m": 3471.2,
              "modes": {"truck": 0.7268, "rail": 0.01, "...": 0}, "top_mode": "truck", "top_commodity": "43",
              "dist_km": 306, "path": [3845, 3846, "…"]}]           // rank order (value, desc)
}
```

* **Zones**: Alaska and Hawaii are dropped (115 zones remain). The parts of one CFS area split by a state line
  (same CSA/CBSA code) are **merged** into one zone: `id` = its lowest FAF code, `faf` lists the parts. Member counties
  come from the 2023 OMB delineation (CSA or CBSA code within the part's state; Knoxville's 2017 CSA 314 is today's 315);
  a rest-of-state zone holds the state's other counties. Each cities.json city joins the zone holding most of its
  member counties. `anchor` = the biggest city's banner cell, or (no city) the land cell nearest the middle of the
  zone's cells; `null` only if neither exists.
* **Routes**: only flows between FAF parts in **different states** count, the two zones may share no state, and their
  anchors must be ≥ 250 km apart; both directions are summed; the 40 largest by value are kept. `modes` are value
  shares (sum to 1). `top_commodity` is the largest SCTG2 by value among each part pair's top 5. `path` is a chain of
  neighbouring cells from `a`'s anchor to `b`'s along the cheapest road links (Interstate < major < rail < cross-country
  < water steps): a drawing aid, not data (FAF assigns no route).
* Values are FAF model estimates in **million current dollars** (`value_musd`) and **thousand short tons** (`tons_k`), as
  FAF publishes them; say so in the UI. Pipeline-dominated routes (crude, gas) are real and should get their own style.

### military.json (eager)

Built by `pipeline/build/military.py` from `mirta` (`sources/mirta.py`), `dmdc_personnel` (`sources/dmdc.py`),
`oldcc_spending` (`sources/oldcc.py`) and `acs_5yr`. About 280 kB (mostly installations).

```jsonc
{
  "version": 1,
  "vintage": {"installations": "DoD MIRTA FY2025 (layer edited …)", "personnel": "DMDC, as of September 30, 2026",
              "spending": "OLDCC FY2024", "acs": "ACS 2024 5-year"},
  "sources": ["mirta", "dmdc_personnel", "oldcc_spending", "acs_5yr"],
  "rule": "A metro gets an Encampment when …",           // the Encampment rule, quotable as is
  "rules": {"tier": "…", "ranges": "…", "encampment": "…", "installations": "…",   // every selection rule as text
            "names": "…"},                       // the 2025 Army renames applied to MIRTA names, with the source URL
  "flagships": ["Naval Station Norfolk", …],             // the curated flagship list (names as in MIRTA)
  "caveats": "…",                                         // show where installation/personnel numbers appear
  "components": [{"id": "army", "name": "Army", "codes": ["usa"]}, {"id": "navy"}, {"id": "air_force"}, {"id": "marines"},
                 {"id": "army_reserve"}, {"id": "navy_reserve"}, {"id": "air_force_reserve"}, {"id": "marine_reserve"},
                 {"id": "army_guard"}, {"id": "air_guard"}, {"id": "other"}],   // Space Force sites are filed as air_force
  "installations": [{"id": "fort-bragg-usa", "name": "Fort Bragg", "component": "army", "joint": false,
                     "name_mirta": "Fort Cavazos",          // optional: only when `name` differs (see rules.names);
                                                           // ids keep the MIRTA spelling (fort-cavazos-usa = Fort Hood)
                     "status": "act|semi|care",           // closed (clsd) and excess (excs) sites are left out
                     "tier": "major|base|site",            // rules.tier: by boundary area / component, never headcount
                     "curated": false,                     // true: a flagship base made 'major' by the published list
                     "area_km2": 628.4 | null,             // null: MIRTA has no boundary for the site (incl. folded parts)
                     "parts": ["NNSY St Helena", …],       // optional: small parcels folded into this installation
                     "components": ["air_force", "marines"],   // optional: when the folded parts span components
                     "cells": [..] | null,                 // hexes whose centre the boundary covers (boundaries >= 200 km²)
                     "x": …, "y": …, "cell": …, "county": "37051" | null, "cbsa": "22180" | null,
                     "state": "NC",                        // where the point lies (county, else hex owner)
                     "state_filed": "NC"}],                // the state MIRTA files it under (UTTR: NV)
                                                           // sorted major → base → site, then by area
  "ranges": [{"id": "nevada-test-and-training-range-usaf", "name": "Nevada Test and Training Range",
              "component": "air_force", "area_km2": 11702.8, "cells": [..],   // never empty (see rules.ranges)
              "state": "NV",                  // its installation's point state when mapped (Fort Bliss: TX), else hex_state
              "hex_state": "NV",              // the state holding most of its hexes (Fort Bliss: NM)
              "installation": "…" | null, "name_mirta": "…",   // name_mirta optional, as for installations
              "components": ["air_force", "marines"]}],   // optional; the 30 largest boundaries: restricted ground
  "states": {"NC": {                                       // postal abbr; 50 states, DC and PR (no data → null)
    "personnel": {"active": {"army": …, "navy": …, "marines": …, "air_force": …, "space_force": …, "coast_guard": …, "total": …},
                  "guard_reserve": {"army_guard": …, "army_reserve": …, "navy_reserve": …, "marine_reserve": …,
                                    "air_guard": …, "air_force_reserve": …, "coast_guard_reserve": …, "total": …},
                  "civilian": {"army": …, "navy": …, "marines": …, "air_force": …, "defense_wide": …, "total": …},
                  "total": …} | null,                     // DMDC, by duty state
    "spending": {"total": 1.2e10, "contracts": …, "grants": …, "payroll": …,          // OLDCC, US dollars
                 "payroll_parts": {"civilian": …, "active_duty": …, "guard_reserve": …},
                 "pct_gdp": 0.021, "per_resident": 1150, "personnel": …,              // OLDCC's own personnel count
                 "top_counties": [{"name": "Onslow", "county": "37133" | null, "contracts": …}],   // top 10, OLDCC names
                 "top_vendors": [{"name": "Austal", "contracts": …}]} | null}},       // top 5 contractors
  "national": {"personnel": {…same shape…}, "personnel_scope": "50 states, DC and US territories …",
               "spending": {"total": …, "contracts": …, "grants": …, "payroll": …, "pct_gdp": …, "per_resident": …,
                            "scope": "50 states and DC"},
               "veterans": 16900000, "armed_forces_resident": 1100000, "acs_scope": "…"},   // ACS 5-year, 50 states + DC
  "cities": {"22180": {"tier": "garrison|fortress", "armed_forces": 36721, "share": 0.1212, "naval": false,
                       "installations": ["fort-bragg-usa"],   // up to 8 ids, largest first
                       "installation_count": 1}}             // only cities that pass the Encampment rule
}
```

* Tiers: `major` = active-duty (or other DoD) boundary ≥ 100 km², or one of the curated `flagships` (large bases on
  small land: Naval Station Norfolk, Naval Base San Diego, Wright-Patterson …; `curated: true`). Guard and Reserve
  sites are never `major` (`base` from 10 km², else `site`). Other active-duty sites are `base` from 1 km², else `site`.
  Parcels under 1 km² sharing a hex and component with a larger installation are folded into the nearest one
  (`parts`); the two Barry M. Goldwater Range halves (Air Force, Marine Corps) are one installation and one range.
* Encampment (cities): (a) an active non-Guard installation of tier `major` or `base` in one of the metro's member
  counties, or a range covering one of its hexes, **and** (b) ACS armed forces (`B23025_006`, by residence, summed over
  member counties) ≥ 1% of the 16+ population, or ≥ 2,000 **and** ≥ 0.3%: `fortress` at ≥ 3%, else `garrison`.
  `naval` when the qualifying Navy and Marine installations outweigh the Army and Air Force ones, a `major` counting 4
  and a `base` 1 (so a cluster of small Navy parcels does not make Washington naval). New York and Detroit do not
  qualify; the smallest qualifying shares are about 0.3% (Tampa, Kansas City, Providence).
* Installation-level headcounts are not published; never invent them. Veterans and armed forces by county live in
  counties.json (`veterans`, `armed_forces`), not here.
* `top_counties[].county` is null where OLDCC's county name does not match one on the map (Connecticut: OLDCC uses the
  old counties, the map the 2022 planning regions; Alaska and Hawaii are not on the map). Contract dollars are by place
  of performance, not where bases are.
* Not on the map: sites outside the lower 48 and a few island sites with no US land hex within two rings (Key West,
  San Clemente and San Nicolas Islands).

### wonders.json (eager)

Built by `pipeline/build/wonders.py` from `nps_boundaries` (`sources/nps.py`), `nps_visits`, `ipeds`, `herd`
(`sources/nsf_herd.py`) and `nhl_landmarks` (`sources/nrhp_nhl.py`). About 20 kB, 52 wonders.

```jsonc
{
  "version": 1,
  "vintage": {"parks": "NPS recreation visits 2025", "boundaries": "…", "universities": "NSF HERD FY2025; IPEDS …",
              "landmarks": "NPS National Register GIS (NHL subset)"},
  "sources": ["nps_boundaries", "nps_visits", "ipeds", "herd", "nhl_landmarks"],
  "rules": [{"id": "national_park", "kind": "natural", "kinds": ["natural", "recreation", "coastal", "monument"],
             "year": 2025, "text": "The 15 lower-48 National Parks …"},
            {"id": "park_unit", "kind": "natural", "kinds": […same…], "year": 2025, "text": "The 5 most-visited other …"},
            {"id": "research_university", "kind": "university", "year": 2025, "text": "The 20 universities …"},
            {"id": "landmark", "kind": "landmark", "curated": true, "text": "Hand-picked by this project …"}],
  "national": {"park_visits": 323014305, "park_visits_year": 2025, "r1_universities": 187},
  "wonders": [{"id": "nps-GRSM", "name": "Great Smoky Mountains National Park", "short": "Great Smoky Mountains",
               "kind": "natural|recreation|coastal|monument|university|landmark",   // must be in its rule's `kinds`
               "rule": "national_park", "rank": 1,   // rank within its rule
               "metrics": {…},                    // see below; unknown values are null
               "x": …, "y": …, "cell": …, "cells": [..] | null,   // cells: hexes a big park covers (protected land)
               "county": "37173" | null, "cbsa": "…" | null, "state": "NC", "curated": false,
               "listed_as": "…",                  // landmarks only: the name in the NPS layer
               "state_note": "…"}]                // optional: why state/county differ from the publisher's (Statue of Liberty → NY)
}
```

* `metrics` by rule. Parks: `{visits, year, area_km2, unit_type}`; the merged National Mall (`nps-MALL`) adds
  `visits_of` (the memorial its `visits` come from), `memorials` ({code: visits}) and a `note`: never add the memorial
  counts together. Universities: `{rd_usd, federal_usd, year, enrollment, enrollment_year, r1, med_school,
  reported_as?}` (dollars; `enrollment` is IPEDS 12-month unduplicated headcount, which includes online students;
  `reported_as` names a combined HERD report matched to its lead campus, e.g. Texas A&M with its Health Science Center).
  Landmarks: NPS sites `{visits, year, unit_type}`, NHLs `{designated, nhl_ref, note?}` (`note` when a value the
  NHL layer leaves blank was filled in by hand: Wrigley Field's 2020 designation).
* Park `kind` follows the NPS unit type: National Recreation Areas → `recreation` (Golden Gate, Gateway, Lake Mead),
  seashores and lakeshores → `coastal` (Gulf Islands), memorials, historic sites and battlefields → `monument`, plus
  overrides for the National Mall and the Gateway Arch (a National Park, but a monument); everything else `natural`.
  `rule.kind` stays "natural" for old readers; `rule.kinds` lists what the rule allows. Parks of any of these kinds
  have `metrics.visits` and may have `cells` (protected land): readers should key on `rule` (national_park,
  park_unit), not `kind`, for visits and protected land.
* `rank` is 1-based within the wonder's rule; curated landmarks are ranked alphabetically (not by importance).
  Recreation visits are counted differently by unit type, so parks are ranked only within their rule (the rule text
  says so). Wonders are in rule order: national_park, park_unit, research_university, landmark.
* `state`/`county`: the publisher's filed state wins when the point lands across a border river on the 1:20M county
  outlines (Gateway Arch → St. Louis city). The curated landmarks never repeat a site a park rule already holds
  (Hoover Dam was dropped for Golden Spike because Lake Mead NRA is a park-unit wonder). Statue of Liberty: NPS files it under NJ,
  but Liberty Island is part of New York County, so `state` "NY", `county` "36061" with a `state_note`.

### disasters.json (lazy)

Built by `pipeline/build/disasters.py` from the sources `fema_declarations` (`pipeline/sources/openfema.py`) and
`noaa_billions` (`pipeline/sources/noaa_billion.py`). About 160 kB.

```jsonc
{
  "version": 1, "sources": ["fema_declarations", "noaa_billions"],
  "vintage": {"fema": "OpenFEMA declarations as of 2026-11-25", "noaa": "NOAA NCEI billion-dollar disasters 1980–2024 (final release)"},
  "fema": {
    "window": ["2000-01-01", "2026-11-25"], "as_of": "2026-11-25",     // as_of = the day the declarations were fetched
    "rule": "Distinct major-disaster (DR) declarations naming the county …",   // full text, quote it in the UI
    "types": [{"id": "hurricane", "name": "Hurricanes & tropical storms", "incident_types": ["Hurricane", "Tropical Storm", "Tropical Depression", "Typhoon"]},
              {"id": "flood", …}, {"id": "fire", …}, {"id": "severe_storm", …}, {"id": "winter", …},
              {"id": "other", "incident_types": []}],          // other = every FEMA incidentType not listed above
    "counties": {"columns": ["geoid", "total", "hurricane", "flood", "fire", "severe_storm", "winter", "other", "last_date"],
                 "rows": [["01001", 14, 3, 2, 0, 8, 1, 0, "2025-04-02"]]},   // world.json counties order; 0 = none declared; last_date null if none
    "states": {"TX": {"total": 120, "statewide": 3, "by_type": {"hurricane": 30, "...": 0}}},   // every DR disaster in the state (incl. AK, HI, territories)
    "recent_days": 365,
    "recent": [{"disaster": 4870, "type": "hurricane", "incident_type": "Hurricane", "title": "Severe Storms And Flooding",
                "date": "2026-10-02", "state": "FL", "counties": ["12086"], "statewide": false, "areas": 1}]
                // declared within recent_days of as_of, newest first; counties = map GEOIDs only (CT mapped to regions),
                // areas = FEMA's designated-county count (also counts areas off the map, e.g. Alaska or Puerto Rico)
  },
  "noaa": {
    "years": [1980, 2024], "final": true, "unit": "USD, CPI-adjusted", "rule": "…",
    "types": [{"id": "drought", "name": "Drought"}, {"id": "flooding"}, {"id": "freeze"}, {"id": "severe_storm"},
              {"id": "tropical_cyclone"}, {"id": "wildfire"}, {"id": "winter_storm"}],
    "states": {"TX": {"count": {"drought": 20, "...": 0}, "cost_usd": {"drought": 4.4e10, "...": 0}}},   // incl. AK, HI, PR, VI, GU
    "national": {"events": 403, "cost_usd": 2.92e12, "deaths": 16000,
                 "by_year": [{"year": 1980, "events": 3, "cost_usd": …}],      // from the national event list
                 "costliest": [{"name": "Hurricane Katrina (August 2005)", "type": "Tropical Cyclone", "begin": "2005-08-25",
                                "cost_usd": 2.0e11, "deaths": 1833}]}          // top 10 by CPI-adjusted cost
  }
}
```

NOAA events span many states: never add state costs together into a national figure (use `national`). The shared
helper `disasters.county_declarations(fema_interim, geoids)` gives the per-county counts used by the `disasters` lens,
the counties.json column and this file, so the three always agree.

## sources.json

A list of `{id, title, publisher, homepage, license, description, used_for, vintage, files: [{file, url, retrieved, sha256, bytes}]}`.
`files` lists only files the latest `process()` used (`_files`), or every manifest entry if the source didn't say. A file
saved by `download_prefix()` has a `partial` note in the manifest, and its `sha256`/`bytes` describe the saved part.

## Browser module boundaries (web/js)

* `world.js`: `prepareWorld(world, cities, extras) → w` with `w.grid`, `w.raw`, `w.stateColor[]`, `w.cityByCell: Map<cell, city>`;
  `applyLens(w, lens, band = null)` sets `w.colors`/`w.rgb`; exports `WATER = -1`, `FOREIGN = -2`.
* `camera.js`: `Camera` with `fit()`, `toScreen()`, `toWorld()`, `zoomAt()`, `panBy()`, `centerOn()`, `flyTo(x, y, scale, ms)`,
  `step(dt) → bool stillMoving`, `view()`.
* `render/*`: map drawing and banners. `main.js` owns input, state and wiring. `ui/*` owns DOM panels.
* The `state` object (owned by `main.js`, read by `render/*`): `cities`, `lens` (a lenses.json lens or null = terrain),
  `band` (`[t0, t1]` in normalised lens units 0..1, or null: cells outside are dimmed, see `applyLens`), `hoverCell`,
  `selectedCity` (a city object or null), `selectedState` (a state index, abbr, fips or `{index|abbr|fips}`, or null;
  resolved with `world.js` `stateIndex(w, ref)`), `showResources`.
* `render/snapshot.js`: `renderToCanvas(target, cam, w, state, nation, opts) → {cam, hits}` draws a full frame off-screen
  (share images, OG cards) without touching the on-screen cache. `target` is a canvas, OffscreenCanvas or 2D context;
  `opts`: `banners = true`, `overlay = true`, `dpr = 1`, `fit = "contain"|"cover"|"same"`, or an explicit `scale`, `x`, `y`.

## Browser extension API (window.__app; main.js "extension API", app/api.js)

Extensions live in `web/js/ext/<name>/index.js` and export `install(app)`; `ext/index.js` loads `cityView`, `advisors` and
`layers` (roads, rail, forts, ports, airports, wonders and trade routes). The API:

**Data.**
* `app.data.<name>`: the core files (`world`, `cities`, `states`, `nation`, `lenses`, `resources`, `sources`) are loaded
  before anything runs (`lenses` holds lenses_index.json, filled in place after the first frame on a plain visit;
  per-hex `values` via `app.lensValues`, see lenses.json). `sources` is an array filled in place once sources.json
  arrives, right after the first frame (before it on a deep link): read it when you need it, not at install time.
  `world` comes from `world.bin` (world.json packed by `pipeline/build/pack.py pack_world`, decoded by
  `app/worldbin.js` into the identical object; world.json if world.bin is missing). Optional files: `undefined` until loaded, `null` when missing (404) or invalid.
* `app.loadData(name) → Promise<data | null>`: loads `data/<name>.json` once (cached promise; later calls return the same
  promise) and sets `app.data[name]`. Emits `"data"` `{name, data}` when it arrives. `infrastructure`, `military`,
  `wonders`, `trade`, `places` are requested automatically right after the first frame; `citizens`, `districts`, `disasters` (and
  `counties`) only when something calls `loadData`. `app.loadCounties()` = `app.loadData("counties")`.

**Static map layers** (art that belongs in the cached map, drawn once per cache render):

```js
const off = app.registerStaticLayer({
  id: "roads",                 // unique; registering the same id again replaces the layer
  z: 55,                       // where it draws among the built-in steps (app.layerZ / render/map.js Z)
  draw(ctx, vp, w, o) {},      // required. ctx starts in world km (saved/restored around the call)
  visible() { return on; },    // optional; false = not drawn, not hit-tested (part of the cache key)
  sig() { return "v1"; },      // optional; any string that changes when the art must re-render (cache key)
  minRpx: 6, maxRpx: Infinity, // optional zoom range in hex radius css px (drawn when minRpx <= Rpx < maxRpx)
  hit(xKm, yKm, Rpx) { return item | null; },   // optional hover / click test, pointer in world km
  tooltip(item) { return "<b>html</b>" | {text: "plain"} | null; },  // optional; a string is HTML: escape data yourself
  click(item, ev) { return true; },             // optional; true consumes the click (see below)
  warm(ctx, vp, w, o) {},      // optional; paint sprites for vp's zoom in idle time (stamps may land anywhere)
  snapshot: true,              // default true: drawn into share images too
});
off();   // or app.unregisterStaticLayer("roads" | layer)
```

* `o` = `{Rpx, s, dpr, lod, lens, selectedCity, showResources, snapshot, app, cells, range: {r0, r1, c0, c1},
  world(), screen(), toScreen(x, y) → [css px], label(x0, y0, x1, y1) | null}`. A layer that draws labels reports each
  drawn label's box (screen css px, text + halo / plaque) with `o.label?.(x0, y0, x1, y1)`: from hex radius 8 px the
  `belowLabels` motion items are clipped out of those boxes, so the label shows above them. `cells` are the visible cell indices; `o.screen()` switches ctx to
  screen css px of the cache canvas (use `o.toScreen`), `o.world()` back. Use sprites (`render/art/sprites.js`
  getSprite/drawSprite) for anything richer than a few paths.
* Built-in z steps: `WATER 10`, `LAND 20` (land tiles), `GRID 30`, `GLYPHS 40` (terrain), `RIVERS_BORDERS 50`, `CITIES 60`
  (city tiles), `FOG 70` (edge mist), `RESOURCES 80` (screen-space icons), `LABELS 90` (state names). A layer with z
  between two steps draws after the lower one; equal to a step = right after it. Suggested slots: 45 terrain
  improvements, **55 roads and rail**, 58 restricted ground / protected land hatching, **65 sites** (ports, airports,
  forts, wonders, plaques), **85 trade routes** (above resources, under state names).
* The cache key includes every layer's id, `visible()` and `sig()`, so toggling or restyling re-renders the cache and
  nothing else does. Errors in `draw`/`hit`/`sig`/... are logged once per layer and the layer is skipped.
* **Performance**: nothing may animate continuously (an idle map draws no frames); keep each layer under ~3 ms per cache
  render at typical zooms (time it with `drawStatic(..., {layers: app.staticLayers(), timings: T})`: it reports
  `layer:<id>`); precompute geometry once (not per draw); cull to `vp`.
* `app.overlays()` lists the registered overlays (ext/video draws its frames with them). `app.staticLayers()` lists the registered layers; `app.hitLayer(mx, my)` (screen css px) → `{layer: id, item} | null`.

**Hover and click.** The hover tooltip asks the layers (highest z first, only those drawn at the current zoom) after the
city banners: the first non-null `hit()` wins and its `tooltip(item)` is shown (the cell tooltip otherwise). The
`"hover"` event payload is `{cell, city, resource, x, y, layer, item}` (`layer` = id or null). A click builds
`ev = {cell, city, resource, state, x, y, pointerType, layer, item}`; outside a mode the layer's `click(item, ev)` goes
first (true consumes it), then the `"mapclick"` handlers, then the default (select city/state). While a mode is active
(City View, advisors) the `"mapclick"` handlers go first and the layer's `click` only after them.

**Map toggles and items (owner, 2026-11-30: full consolidation).** `app.ui.addMapToggle({id, label, icon, get() → bool,
set(on), title?, default?, group?, tier?, hash?, preset?, options?, action?, nature?, natureNote?}) → remove()`: an
extension registers its own switches (internal ids, unchanged); the reader sees **items** (web/js/app/mapitems.js
`ITEMS`: 39 panel items and 4 live feeds), one switch each that drives all its members, under "Hiện trên bản đồ / Show on map" in the **Bản
đồ / Map panel** (ui/lenses.js), the one dock button "🗺 Bản đồ: <current theme> ▾" that also holds "Chủ đề số liệu /
Data themes". Four sections, each a collapsible group (open by default; the user's choice in localStorage
`vnciv.mapGroups`): "Đang diễn ra / Happening now" (Giao thông, Tàu thuyền, Con người, Động vật, Lễ hội hôm nay),
"Nơi chốn / Places to see" (Địa danh, Kỳ quan, Di tích, Tôn giáo, Chợ, Lễ hội, Làng nghề, Ẩm thực vùng miền, Kiến trúc
vùng miền, Thiên nhiên, Mùa vụ, Cây trồng & cảnh sắc theo mùa, Đô thị), "Hạ tầng / Infrastructure" (Đường bộ, Đường sắt,
Sông ngòi & kênh rạch, Luồng vận tải, Cầu lớn, Cảng & sân bay, Cửa khẩu, Năng lượng, Khu công nghiệp, Bệnh viện, Đại học
& cao đẳng, Hải đăng, Ranh giới xã, Quân sự) and "Hiển thị / Display" (Hiệu ứng, Hiệu ứng sống động, Âm thanh môi
trường, Ngày – đêm, Màu tỉnh, Bảng màu, Biểu tượng hướng dẫn viên). **Live feeds** (tier `live`, section `LIVE_TOP`,
owner 2026-11-30 round 2): Nhiệt độ & gió (`weather-figures`, `wind`, `lightning`), Không khí lúc này (trạm đo)
(`now-aq`), Bão & động đất (`now-storms`, `now-quakes`), Cháy rừng nhìn từ vệ tinh (`nature-fires`): never panel rows,
search rows or preset members, off by default; their one opener is the "Lúc này" chip (ext/now, below). An item's row shows the weakest provenance badge of
its members and lists them in its tooltip ("Gồm: …"); the filter box matches item labels, member labels and section
names. **No new switches:** a new kind of thing (an OSM tag, a catalog archetype) joins an item through
`DOMAIN_ITEMS` (catalog `domain` or `domain.class` → item; tests/test_mapia.py fails on a class without one). A switch
the table does not list is its own item (in Hạ tầng, or Hiển thị for group `display`) and must declare `tier`
(tools/regress.py fails on one that does not).
`tier` (per item; members inherit it): the lowest preset that turns it on, `clean` ⊂ `lively` ⊂ `everything`;
`analysis` = a data overlay shown as a theme (below), never a layer row; `display` = a setting; `live` = a live feed
(the "Lúc này" chip). Military (`KEEP`), the Display settings, data overlays, live feeds, `preset: false` and action
rows are never touched by a preset.
**Presets** (app/api.js `PRESETS`, derived from the tiers; no hand-written lists): "Gọn / Clean" = Địa danh,
Kỳ quan, Đường bộ, Đường sắt, Sông ngòi; "Sinh động / Lively" (life only: no data numbers, arrows, warning dots or dense
dashed routes) = Clean + Giao thông, Tàu thuyền, Con người, Động vật, Ẩm thực, Kiến trúc, Mùa vụ (the month's rice stage
as a soft tint: `ext/living/seasons.js RICE_A`), Đô thị; "Toàn cảnh / Everything" = every layer item (adds Lễ hội hôm
nay, Cây trồng & cảnh sắc theo mùa with the crop icons, Luồng vận tải with the road, river, port and ferry dashes, and
all of Nơi chốn and Hạ tầng). **The default state (no `layers=`) is Lively**: a switch's default is its tier's (an
extension's `default` counts only for settings), so `app.ui.mapPreset()` is "lively" on first load. The effects (sea,
clouds and rain (`weather`), the regions' seasonal weather, trees, kitchen smoke, mist, canopy, flood water, night sky,
Tết fireworks, living tiles) are one Display item, "Hiệu ứng sống động" (on by default; presets do not list them);
Effects (`motion`) still stops every animation.
**Map detail** (`app.state.mapDetail`, main.js, from the layers that are on, military aside): 0 with Clean's only, 1
once a Lively item is on, 2 once an Everything one is. City banners (render/banners.js) show the name (0), the name and
the population (1), every figure: growth, the yield row, the specialty, the city-type tab (2); the selected city always
shows every figure. The 29 seats of former provinces merged into a province of another name (`state.bannerNameOnly`,
tests/test_g3_ux.py) show their name only, with no "(tỉnh cũ)": the map is the 34-province frame (the old names stay in
search and the province panel). Wildlife migration routes (dashed) are drawn at 2, else only while one of their
animals is pointed at.
**Links.** The hash key `layers` lists the items that are on (`#layers=roads,rail,military`, `layers=none`), written
only while some switch differs from its default; an old id (a member's: `relics`, `peaks`, `resources`) turns its
whole item on, and only item ids are written; `nature-quakes` (removed) is dropped; ids whose switches have not
registered yet stay in the URL. `hash: false` keeps a preference out of `layers=` (members of a merged Display item are
preferences).
**API.** `app.ui.setMapToggle(id, on)` switches one member from code (an advisor's "show forts", a journey step; an item
id switches the item); `app.ui.setMapItem(id, on)` a whole item; `app.ui.mapToggles()` → `[{id, label, on, item, tier}]`
(members); `app.ui.mapItems()` → `[{id, label, on, tier, top, members, …}]`; `app.ui.applyPreset(id)`;
`app.ui.mapPreset()` → the preset the switches match or null ("Tuỳ chỉnh / Custom"); `app.ui.onMapToggles(fn)` →
unsubscribe (fn on any switch or list change). A switch registered again under the same id (a new label while its feed
loads) keeps its state. `options: [{value, label}]` makes
a radio row (the palette), `action: true` a button row that opens a panel (never in the hash, never counted).
**Themes and live feeds, one opener each.** Air quality and weather exist both as yearly statistics and as live feeds:
the themes are named as the statistic (pipeline/build/indicators.py RENAME: "PM2.5 trung bình năm" `pm25`, "Nhiệt độ
trung bình năm" `temperature`, "Lượng mưa trung bình năm" `rainfall` (1981–2010 averages), "PM2.5 theo tháng (mô hình vệ
tinh)" `pm25_monthly`), the live ones ("Không khí lúc này (trạm đo)", "Nhiệt độ & gió") are only the "Lúc này" chip's.
**Data overlays as themes.** `THEMES_ON_MAP` (mapitems.js): commune density and DTTS communes (Dân cư), the detailed
grid's population density (Dân cư) and its built-up, buildings, roads (Đất đai) and services (Đời sống) colourings,
night lights from space 2024 (Kinh tế), fishing effort (Nông nghiệp & thuỷ sản), greenness (Đất đai), sea level rise and
PM2.5 by month (Môi trường) are tiles in their Data themes group: picking one turns the province colouring off and its
switch on (one theme at a time; picking a lens turns it off). Each states its resolution (commune, H3 hexagons, a
0.05–0.25° grid, the map hex), its year and source in the legend, and follows the freshness rule (a data year more than
`freshness.max_age_years` old is not offered: the detailed grid's built-up share, GHSL 2020, is hidden today).
`app.lensDock.overlays()` / `.pickOverlay(id)`; search lists them as themes.

**Esc.** `app.ui.esc.register({id, isOpen() → bool, close(), el?}) → {opened(), remove()}` (app/api.js
`createEscStack`): Esc closes the topmost open layer only, one per press, in the order the layers opened. Every panel,
card, dialog, sheet, mode and tool registers once; an opening is noticed from `el` (its `hidden` / `open` attribute,
watched), by a scan after each click, key and focus change, or by calling `opened()`. Core layers: Help,
search, Share, the Map panel, the ⋯ menu, the status chips, the active mode (`onEscape()` as
before) and the selection panel. `app.ui.esc.top()`, `.escape()` and `.list()` (open ids, top last) are for tests.
Tips never take Esc (any key just puts a tip away). The focus-trapping cards (welcome, author, video, embed) handle Esc
themselves. Legacy `app.on("escape")` handlers still run, but only when nothing on the stack is open: use the stack.

**Status row.** `#conditions` holds one row of chips at the top left (clock, GFS weather, "lúc này"): a chip is
`<div class="panel cond-chip"><button class="cond-btn" aria-expanded>…</button><div class="cond-more" hidden>…</div>`;
main.js opens one chip's details at a time (a click elsewhere or Esc closes them). The row is the `tl` slot's first item of the layout manager (see Layout): register a floating panel there instead of placing it by hand.

**One feature, one opener (owner, 2026-11-30).** Every feature has exactly one visible control that opens it; the
phone layout's twins of a hidden top-bar control (`#btn-*-b`, `#btn-data-m`) count as that control. Openers carry
`data-opens="<feature>"` (`app.ui.addTopButton({…, opens})`); tools/regress.py "one opener" fails when one value is on
two visible elements (desktop, phone, role-play) or when a removed second opener comes back (`GONE`). Keyboard
shortcuts and hash links are not openers. Search finds places and data (themes, layers, presets, history events, a
year), never a feature. In-feature navigation (a hub tab, a journey's end card to another journey) is not an opener.
**Top bar (phase J).** Flag · search · three primary buttons, in this order: `#btn-journeys` "🎬
Hành trình / Journeys", `#btn-data` "📊 Số liệu / Data", `#btn-more` "⋯" (a WAI-ARIA menu: Chia sẻ & tải về, Trợ giúp,
Ngôn ngữ, Ủng hộ / Tác giả; on phones also Số liệu and the minimap). The role-play has no button (owner 2026-12-24): the
zoom leads into it (see "The way down"), and `#btn-resume` "Chơi tiếp / Go on playing" (`data-opens="game"`) stands in the ⋯
menu, on computers only, while localStorage holds a character or a place; it opens where the player last was. The slots are static in index.html
(`.tb-primary`, space reserved from the first paint: no layout shift); main.js gives them their icon and short label.
The Map (layers) button stays in the bottom row. Phones: the top bar keeps the flag and the name (no national figures in the top bar since 2026-11-30: they are
📊 Số liệu › Toàn quốc); the bottom row is
`#btn-lenses` 🗺 Bản đồ · `#btn-search-b` 🔍 · `#btn-journeys-b` 🎬 · `#btn-more-b` ⋯ (`#btn-journeys-b` clicks its top-bar slot).
**Claiming a slot.** `app.ui.addTopButton({id: "btn-journeys" | "btn-data", onClick, title})` fills that slot
instead of adding a button (`menu`, `section`, `icon` and `label` are ignored: the bar keeps its own; `title` becomes
the tooltip and the spoken name after the label) and returns the slot's button; a later call with the same id replaces
the handler. A click on a slot before its extension has claimed it is held and replayed once it does. `aria-pressed` set on a slot shows it as pressed. J1 (ext/story, "🎬 Hành
trình") registers `btn-journeys` this way; ext/analysis
registers `btn-data`.
**Other top-bar buttons.** `app.ui.addTopButton({id, icon, label, onClick, title, menu?, section?}) → button` with any
other id goes into the ⋯ menu (role=menuitem), at the end of its labelled section (`section`: "share" Chia sẻ, "data"
Dữ liệu, "map" Trên bản đồ (default), "app" Khác; each a role=group, hidden while empty): the bar itself never grows
past three buttons (`menu: false` is treated like `menu: true`). Ids, `click()` and `focus()` keep working; focusing an
item of the closed menu lands on `#btn-more`, and `aria-pressed` on an item becomes `menuitemcheckbox` / `aria-checked`.
Default map layers and presets: see "Map toggles and items" above.

**Phone layout and bottom sheets.** The phone layout (`app.isMobile()`, CSS and the extensions' styles) is the media
query `app/api.js PHONE_QUERY` = `(max-width: 700px), (max-height: 500px) and (max-width: 1000px)`: portrait phones
and landscape phones (844×390); desktop-only rules use `(min-width: 701px) and (min-height: 501px), (min-width:
1001px)`. On phones the selection panel, every `app.ui.dock` and any panel passed to `app.ui.sheet(el)` is a bottom
sheet (`app/sheet.js`) with three heights, peek (the title row), half (the default on opening) and full; a handle
button sits on its top edge, outside the element (an owner's children stay its own): drag it (or the panel's title)
to resize, flick to the next height, drag the selection panel below its peek to close it; tap / Enter / Space steps
peek → half → full → half, ↑ / ↓ one step, Home / End peek / full. The map's usable area (`app.visibleArea()`) ends
at the sheet's top and follows its height. `app.ui.sheet(el)`: phones only (desktop unchanged); while `el` shows
(`el.hidden` false) it counts as an open dock (`body.dock-open`: the map frames above it);
`app.ui.sheetOpen()` says whether one shows. The season calendar uses it. The bottom row on phones also holds
Search (focuses the search box) and More (opens the "Thêm" menu above it).

**Loading, offline, updates.** index.html starts the first frame's downloads (world.bin, cities, nation, states,
resources, lenses_index) from `js/app/boot.js` (an async module, also imported first by main.js; main.js takes each
response once: not `<link rel=preload as=fetch>`, which WebKit never matches to fetch(), so Safari fetched them twice) and modulepreloads main.js's whole static import tree (`tools/preload.py` rewrites the block
between its markers for the unbundled source). **The deployed site is a build** (`tools/build.py`, CI only; `pipeline serve` and tools/regress.py use the source): esbuild
bundles and minifies `js/` with code splitting (main.js, each `ext/<name>/index.js` named in the generated `ext/list.js`, `i18n/vi-core.js` and `i18n/vi-more.js`
are entries at their source paths, shared code in `js/chunks/`; ext/index.js's `import(spec)` becomes literal imports;
i18n.js imports the first-screen dictionary only in Vietnamese, which boot.js modulepreloads early; module workers and
boot.js are standalone), the stylesheets index.html links are minified and inlined (their `url(../x)` become `url(x)`),
the modulepreload block lists main.js's static chunks, and
`tools/smoke_built.py` loads the result in Chromium under the real CSP before the upload. A module that uses
`import.meta.url` (worker or CSS URLs) must be an entry: the build fails otherwise.
The Vietnamese dictionary comes in two parts (i18n.js): `i18n/vi-core.js` (shell, panels, Help, Share, Effects and
`vi-data.js`, the strings of the data files the first screen reads) loads with the page; `i18n/vi-more.js` (every
other `vi-*.js` and `vi-data-more.js`; both data files are generated by tools/i18n/gen.py) from `loadMore()`, which
ext/index.js awaits before any extension module runs (modulepreload fetches them meanwhile) and a deep link awaits
before its first frame. A key looked up earlier shows its English and is dropped from `__i18nMissing` once found;
`onMore(fn)` redraws. A new extension dictionary is its own `vi-<area>.js`: `tools/i18n/gen.py` generates vi-more.js and
vi.js from the files (vi-core.js, hand-kept, only if the first screen uses it; a file a lazy chunk imports itself stays
out of vi-more.js); `i18n/vi.js` merges every dictionary for the tools and tests (Node gets the whole dictionary at import).
The start is cut into tasks (decode, prepare, shoreline, first render) so none blocks long on a phone: the first
render and, for 6 s after it, a re-render while the cache still covers the view are drawn in ~8 ms steps
(`render/map.js drawStaticSteps`) into a second canvas that then swaps in. `#loading` (with `elementtiming`) goes
only after it was presented once and the map is drawn, so it is the page's largest contentful paint.
Fonts (`web/fonts`, OFL): Be Vietnam Pro 400/600 and "AtlasVN Serif" (Lora renamed, 400–700) in `--sans` / `--serif`,
`font-display: swap` with metric-matched local fallbacks; index.html preloads the serif. Canvas text names them first
in its font stacks; main.js waits up to 400 ms for them before the first frame (province names are fitted to the
font) and, if they land later, clears the banner caches (`resetBannerText`) and redraws. The first frame renders only the screen; for 6 s after it, a
change to the cached map (an extension's layers, data arriving) waits up to 250 ms so the next ones share one
render (a pan off the cache or a zoom renders at once; during a camera flight in that window or in the first-visit
intro it waits for the landing while the scaled cache covers the view at most 2× zoomed in, not during a lens fade).
Extensions that wait for data in `install` (story) come after the map's own art in the install order (`order` in each `ext/<name>/manifest.json`, generated into
`ext/list.js` by `tools/regen.py`). The opt-in ones (manifest `late`, `ext/list.js` LATE: `h3`, off by default, and `game`, a menu item) are not preloaded: they install once the rest are in and the page is idle (`requestIdleCallback`, ≤ 1.5 s), unless the link names them (`layers=…h3`, `h3t=`, `game=`), which loads them with the rest; their hash keys wait in the link meanwhile, `app.extensions` grows and `extensions` is emitted again. A `game=` link installs only `game` and shows no map: the other extensions and the eager data files wait until the role-play is left, or did not open (`main.js` mapShown). `manifest.webmanifest` (icons in `img/app/`, from the flag
emblem) and `sw.js`, registered by `app/pwa.js` after the extensions (https or localhost; never in an embed; a local
checkout, version "dev", only with `?sw=1`): one cache per build `vnciv-<BUILD>` (CI stamps `BUILD` in sw.js with
the commit, like version.js), the app shell precached, other same-origin files and `data/` cache-first (a hit is
always this build's file; nothing of the next build is revalidated into it), the live files of the `vnciv-weather`
bucket network-first with the last good copy in cache `vnciv-live` (kept across builds; the page judges their age with
core/clock `feedState`), page loads answered with the cached index.html (offline.html when there is none), the
Worker's `api/` (login state, presence counts), range requests (PMTiles) and other origins (tiles, Wikimedia, the Supabase API) never touched. Tested by `tests/sw.mjs`. A new build installs and waits; the page
shows "Bản mới — tải lại" and its button activates the new build and reloads.

**Search** (one box, round 16): the top-bar box (`#search-input`; `/` and Ctrl K / ⌘K focus it) lists places first
("Địa danh / Place names": the entries below), then the groups `app.search.setGroups(fn)` supplies (ext/guide
`palette.js`: Chủ đề / Themes, Lớp bản đồ / Map layers, Lịch sử / History (events: fly there), Công cụ &
thao tác / Tools & actions (whole-country view, presets), Năm / Year; no rows that open a feature; a bare 4-digit year puts its Year row first). `fn(raw) → [{key, label, items:
[{label, sub?, icon?, run()}]}]`. Each group shows 5 rows and a "Thêm N kết quả / N more" row that opens up to 40.
One combobox + listbox (option groups); ↑ ↓ Enter, Esc clears then closes. `app.search.addEntries([{name, label?, sub, kind, icon?, emoji?, pop?, pick(), at?, line?, box?}]) →
remove()`. After `pick()` runs, main marks the place on the map (pin, pulsing ring, floating `label`) until the next
pick, Esc or a click on the map. Give the geometry so the mark lands exactly: `at: {x, y}` (or `[x, y]`, map km) for a
point, `line: [[x, y], …]` for a river or road (the course glows, the name sits on its middle vertex), `box: [x0, y0,
x1, y1]` for an area (its middle). Without any of them the mark goes where `pick()` flies the camera (the middle of the
visible area at the flight's end), and nowhere when `pick()` does not move the camera. A `pick()` that calls
`app.highlight` itself is left alone.
`app.highlight(spec | null)`: show the same mark from code. `spec` = `{x, y}` | `{line: [[x, y], …]}` | `{state:
index | abbr}` (the province outline glows) | `{city: city | id}`, plus `label`. `null` clears it. It is an
`app.motion` item (z 150, above banners): the ring pulses at 30 fps and holds a still ring in a
window that is not focused, with Effects off or with reduced motion.

**URL.** Core keys: `lens`, `city` (CBSA id), `state`, `at`, plus extension keys (`advisor`, `layers`, ...).
* `#state=` accepts a FIPS code (`48`, `6`), a postal code (`TX`, `tx`) or a state name; a link keeps the form it
  was opened with.
* `at=x,y,z`: `x`, `y` = the map-km point at the centre of the screen (rounded), and `z` = **log2(camera scale ÷
  home-fit scale)**, the zoom relative to the "whole country fits" view: `0` = home framing, `1` = twice as close,
  negative = zoomed out past it. It is relative so a link frames the same area on any screen size; it is *not* the
  absolute scale (css px per km) that `app.flyTo(x, y, scale)` and `camera.scale` use. Convert with
  `scale = fitScale × 2^z`. `at` is written only once the user (or an extension) has moved the camera.
* When the hash is written: during a fly-to the link names the **destination** right away (within one 350 ms debounce
  of the flight starting); after a pan or wheel zoom it catches up 350 ms after the camera settles; `app.setMode`
  writes it on the next task. Lens, selection and mode changes push a history entry (Back undoes them); camera moves
  replace the current one. `app.hash.flush()` writes immediately (Share calls it before copying).
* Embed mode (`?embed=1`, app/embed.js + app/embedui.js; `&search=1` keeps the search box, `&lang=en`): every write
  replaces the current entry (the host page's Back is never touched), `tour=` is dropped, localStorage is an in-memory
  store, and the top bar shows only the theme key and "Open on atlasvn.online ↗".

**Lens views.** `app.setLensView(fn | null)`: `fn(lens)` returns a lens-shaped object (own `id`, `values` per hex,
`domain`, `note`, ...) that is coloured, shown in the legend and the hex tooltip instead of the active lens, or null for
the lens itself; `state.lens`, the hash and the picker stay on the real lens. `fn` is called often (every tooltip), so
cache its result. `app.refreshLens()` re-applies after the view's output changed; `app.shownLens()` is the lens as
drawn. (The year bar that used it, ext/timeline, was removed on 2026-11-30: the atlas shows the present; an old `year=`
link opens the map at now and the key is dropped, ext/explore's dead keys.) `world.js adminBorders(w, "63" | "34")`
returns `{bands, stateLines, bandColor, stateLabels}` for the 63 former provinces (`world.county`) or the 34.

**Optional state and debug handles** (not data contracts; don't rely on them from other extensions without asking):
* `state.cityBadges`: an optional `Map<city id, {label, color: "#rrggbb"}>` that `render/banners.js` reads to draw a
  city-type tab on banners that show their yield row. Filled by `ext/cityView` from districts.json; absent = no tabs.
* `app.cityView.model`: read-only getter on the City View's current model (debugging).
* `app.mapArt = {model, on, layers}`: added by `ext/layers` for debugging. `model` holds `installations`, `ports`,
  `airports`, `wonders`, each item `{data (the json row), cell, x, y}`. The layers' hit items have the shape
  `{kind: "fort"|"range"|"port"|"airport"|"wonder"|"route", data}` (route items: `data.route` with `a`/`b`); the
  advisors rely on that shape for map-to-dashboard links, so keep it.

**Who reads which fields.** The advisors read every counties.json column after `cell`, military.json `states`, districts.json
`cities` and `counties`, and citizens.json `cities`; the City View reads citizens.json, districts.json, military.json
`cities`, trade.json zones and infrastructure.json `cbsa`. Update `web/js/ext/advisors` and `web/js/ext/cityView`
when renaming a field in those files.

**Lenses.** Legend ticks print numbers only (plus short units: %, $, min, /km²); a longer `unit` is printed once under
the ticks, so keep `unit` a plain phrase ("adherents per 100 residents"), not part of the number. `lens.note` is shown in the legend; `format: "category"` lenses get a swatch legend (see lenses.json).

## Motion (app.motion; web/js/app/motion.js, wired in main.js)

One engine for every animation, on main.js's frame loop. The cached static map is never redrawn per frame: motion
draws per-frame art above it. **Idle = zero frames**: the loop requests frames only while a tween runs or a
registered item's `active()` is true, and only while motion is enabled.

* **Declutter** (web/js/app/declutter.js, one API for the 2D map and the 2.5D entity layer, ext/twofive): icons of different
  layers never sit on each other. A static layer calls `o.claim(x0, y0, x1, y1[, p])` (map units) before an icon and
  leaves it out on `false` (`o.label()` boxes claim too; one registry per static render); the granted boxes and the
  labels seed every frame's motion registry, where an item calls `f.claim(…, p)` / `f.free(…, p)` (map units; the owner
  is the item). A box collides only with other owners' boxes of priority ≥ its own this frame, or higher last frame (an
  important icon drawn later still wins, one frame late). `PRIORITY`: label 100, site 90 (wonders, forts, hubs, geo
  points; static z order wonders 65 → forts 66 → hubs 67 is their claim order), icon 70 (regional icons), crowd 50
  (people claim each figure), moving 30 (vehicles, boats, flows: left out while under something). Soft effects (glows,
  smoke, mist) do not claim.
* **Covered** (`app.motion.pause(true, who)`: the role-play, A1's street view): the map draws nothing. A layer that holds
  close-zoom memory registers `app.motion.releasable({id, release(), restore()})` once: `release()` runs as the first
  view covers the map, `restore()` as the last one leaves; the map draws again once every promise `restore()` returned
  has settled (at most 2.5 s), its last frame held on the canvas meanwhile, so nothing pops in. With `early: true` its
  `restore()` is called sooner too, once the street's way back up has begun (`app.motion.soon()`, `app.paintAhead()`), and again
  at the uncovering: the second call must find it done. `release(who)` gets the
  covering view's pause name and returns whether it freed anything; then `app.motion.settled()` (awaited by the
  role-play before its world build and by A1 before its city) resolves 800 ms later at an idle moment, so the collector
  takes the map's dead buffers first; at once otherwise. (ext/people life2d: the places and the country plans, ~25 MB on
  a phone at village zoom; ext/world: the squares' road docs and sims; ext/sacred: the decoded canals and streams;
  ext/atlas25d: its world.)
* `app.motion.enabled` (getter): the Effects switch is on AND the tab is visible. `app.motion.userEnabled`: the switch
  alone. The switch's default is the system setting: off under `prefers-reduced-motion: reduce`, on otherwise, and it
  follows that setting until the reader picks; a reader who turns Effects on gets them (owner, 2026-11-29). Code reads
  `reducedMotion.matches` (app/motion.js export: the switch is off) and CSS `html.no-motion`, never the media query.
* `app.motion.setEnabled(bool)`: the user switch, persisted in localStorage `vnciv-motion` ("0" / "1"; none = the system default;
  storage errors ignored). The switch is "Hiệu ứng / Effects" (✨) at the top of "Show on map" in the Map panel (group `display`); it is a preference, not a map
  layer, so it is not written to the `layers=` hash (`app.ui.addMapToggle({..., hash: false})`). While the switch is
  off, `<html>` has the class `no-motion` (CSS animations and transitions of the motion work are off).
* `app.motion.on("change", fn(enabled))` → off(): `enabled` flipped (switch, reduced-motion setting, tab hidden /
  shown). When the switch goes off or reduced motion comes on, every running tween jumps to its end first; a hidden tab
  only pauses them (they carry on when it is shown again).
* `app.motion.register({id, z, active() → bool, draw(ctx, cam, app, f), ambient = true, belowLabels = false})` → unregister().
  `belowLabels: true` (people, street, flows, traffic sprites): from hex radius 8 px the item is clipped out of the
  cached map's label boxes (static layers' `o.label`), so place names and plaques read above it. Same id
  again replaces the item. `draw` runs on **every** frame the map draws (whatever caused it), in the world transform
  (km, like `registerOverlay`); `z < 100` draws under the city banners, `z ≥ 100` above them. Keep `draw` cheap when
  there is nothing to show (cull to `cam.view()` first). `f` (one reused object; don't keep it):
  `{t (s since start), dt (s since the last frame, 1/60 after a pause), dpr, w (the prepared world, app.w), raw
  (app.w.raw), cssW, cssH (canvas css px), active (your active() this frame, false while motion is off), still
  (true = motion is off: draw your still, fully informative end state, or nothing for purely decorative art),
  moving (the camera is panning / zooming: skip expensive ambient detail), lowPower}`.
  `active()` is asked every frame: return true only while something of yours is animating AND on screen.
  `ambient: false` = a data animation the user started (a replay): it keeps full frame rate even in lowPower.
* `app.motion.tween({from, to, ms = 400, ease = "inOut", onUpdate(v, p), onDone()})` → cancel(). Numbers only;
  `ease` = `"linear" | "in" | "out" | "inOut"` or a function p → p. `onUpdate` runs right before each frame draws
  (set state there, then draw it). While motion is disabled it jumps to the end synchronously (`onUpdate(to, 1);
  onDone()`). cancel() stops it where it is (no `onDone`). A frame advances a tween by at most 50 ms, so a slow
  frame (the static re-render right after a lens change, a throttled phone) stretches the tween instead of skipping it.
* `app.motion.countTo(el, to, fmt = String, ms = 650)`: counts `el`'s text from its last `countTo` value to `to`
  (`el.textContent = fmt(v)`; the end shows `fmt(to)` exactly; the first call just sets it). The top-bar numbers use it.
* `app.motion.lowPower`: the 2 s average of the time spent in active items' draws went over 6 ms per frame on this
  device (back off under 3 ms). Ambient items then get half the frame rate (~30 fps).
* `app.motion.items()` → the registered ids (debugging).

Built-in uses (main.js / render/*): a picked lens recolours as a ripple from the middle of the view (~480 ms) and a
lens view change (`app.refreshLens()` when `app.shownLens()` changed) crossfades (~380 ms): the old cache canvas
is kept (swapped, not copied) and drawn fading over the new one, freed afterwards; the selected province's border
gets one glint sweeping around it (1.1 s, `render/map.js isAnimating`); the selected city's banner pops
(`state.bannerPop`, 340 ms); the hovered hex fades in (`state.hoverFade`, 140 ms); panels, docks and the tooltip
slide / fade in with CSS (off under `.no-motion` and reduced motion); flights keep camera.js's ease-in-out and land
instantly under reduced motion.

- `app.motion.pause(bool)`: stop the loop's frame requests while another view covers the 2D map (the role-play mode uses it); `pause(false)` resumes.
- `app.motion.idle`: true while the window is not focused (another app or tab in front); ambient items hold still then, and focus or any input asks for a frame. There is no pause after a period without input (owner, 2026-11-29); a hidden tab stops everything through `enabled`.
- `app.motion.frameCap(gapMs)` → `{due(), drew()}`: the shared frame cap (30 fps everywhere; owner: no battery saving) the ambient items use; `due()` is true when a frame may be drawn, else it arms a timer that re-checks when it fires.

## Layout (app.layout; web/js/app/layout.js, wired in main.js)

One placement pass decides where every floating overlay sits, desktop and phone, so that no two visible overlays
overlap. An overlay never positions itself against another one (no width media queries, no "if that card is open move
left"): it registers once and keeps only its own styling (width, padding, a CSS max-height cap).

`app.layout.add({id, el, slot, order = 0, minW, minH, kind = "ambient", priority = 0, close, hide, phone}) → remove()`
* `el`: the element, or a function returning it (for one created later or re-created); `hidden`, `display: none` or
  not in the document = not shown. Its CSS `width` / `max-height` are its natural size; the manager sets inline
  `left` / `top` (px), `max-width` / `max-height` when it has to be smaller, and `transform: none` (so a CSS
  `translateX(-50%)` default is fine). Give it `overflow: auto` if it may be shortened.
* `slot`: `"tl" | "tr" | "bl" | "br" | "tc" | "bc"`: the corner (or centre band) of the map area it starts from; `null` =
  placed by its own CSS (measured, never moved: the legend, the Map button, the minimap). `order`: its
  place in the slot's stack (0 in the corner, the next one beside it, away from the corner).
* `minW` / `minH`: the least it accepts beside / under a neighbour (default: its natural size).
* `kind`: `"fixed"` (never gives way) | `"user"` (opened by the reader: a card, a bar, a dialog-like panel) | `"ambient"`
  (informational: it hides while there is no room); may be a function (the storms card is ambient, History is user).
  `priority` orders ambient overlays (higher stays). `close()`: how a user overlay closes (its own close, so the Esc
  stack and focus stay right). `hide(bool)`: replaces the default `lo-off` class (visibility hidden).
* `phone`: `false` = not managed on phones (a bottom sheet there), or an object overriding `slot`, `order`, ... .

**Map area**: `app.visibleArea()` (docks, the province panel and phone sheets left out) from the top bar to the
window's bottom (the sheet's top on phones). Overlays outside it (behind a sheet or panel) are no obstacles.
**Placement**: bottom slots first, then top slots, each in `order`; an item starts at its corner (10 px in), stacks
past what sits on its anchor (its `minW` from the corner), takes its natural width or less if a neighbour in its band
leaves less, and its natural height or less if something across its column leaves less.
**Eviction rule** (the only one): when an item cannot get `minW` / `minH`, the conflicting overlay with the lower rank
gives way: fixed > user (the most recently opened first) > ambient (by priority). A user overlay `close()`s; an ambient
one hides and comes back as soon as a pass finds room. A user card with nobody to blame (just a narrow map) still opens,
smaller (down to 60 px). Phones: at most one placed user card at a time (the latest), besides the legend and
sheets.
**Manager rules** (not collisions, kept here so the width lives in one place): up to `PANEL_OVER_DOCK_W` (1180 px) an
open province panel covers a right dock (`body.panel-over-dock`: `--dock-right: 0px`; `visibleArea()` agrees); the
minimap hides (`body.mm-off`) when the bottom row has no room beside it, and the bottom
row itself (`body.la-off`) when less than 120 px of map is left (a left dock beside the province panel on a tablet, where
the dock also stops at the panel's edge). The area's left edge is the left dock's real edge, so a card never sits on it.
**Passes** run in a microtask (never a frame: idle stays at 0 rAF) after a resize, a size change of a registered element,
a body class / style / child change and any `hidden` change under `<body>`; each emits `app.on("layout")`.
`app.layout.rects()` → `[{id, slot, kind, x, y, w, h}]` as last placed (tests; the hex card steers around them);
`app.layout.schedule()` asks for a pass (e.g. after a change the observers cannot see).

| slot | order: overlay (kind) |
| --- | --- |
| tl | 0 status chips (ambient 1) · 1 storms / History / event card (ambient 4 / user) · 2 City View map legend (ambient 4) · phones: 2 time-lapse card (user), 3 3D panel (ambient 2) |
| tr | (docked legend, CSS) · 1 season calendar (user; phones: a sheet) |
| tc | 0 3D panel (ambient 2) |
| bl | (minimap, fixed) · 1 "3 things to try" or, on a later visit, "Hôm nay ở quê bạn" (ambient 2; never both) |
| br | (legend ambient 5, rice card ambient 3, Map button fixed: #lens-area's column) · phones: 1 rice card |
| bc | 0 journey card (fixed; the minimap, and on phones the legend, hide during a journey) |
| — | #attrib-mini (ambient 9: out of sight under a full sheet). Not managed: transient popups (the Map panel, menus, search results, Share, the tooltip, tips), dialogs, the hex and commune cards (anchored to the map; the hex card steers around `rects()`). |

## Phase D extensions (geo, living, story, atmos)

Each lives in `web/js/ext/<name>/`, adds its toggles with `app.ui.addMapToggle` and keeps its strings in
`web/js/i18n/vi-<name>.js`. Data files are lazy unless noted; every source is in `sources.json`.

- **geo** (`pipeline/build/ext_geo.py`): `geo_rivers.json` (eager, small: river names, Wikidata length/basin, the
  rule text) and `geo.json` (lazy: peaks, passes, lakes, dams, border gates, industrial parks, craft villages, battles,
  festivals, each list with its selection rule in `rules`). Search entries carry `at` or, for rivers, `line`.
  Debug handle `app.geo`.
- **living** (`pipeline/build/ext_living*.py`): `living.json` (crop calendar by region, flood-season provinces and
  months, Tết dates 1990–2040), `living_roads.json` (expressway links with their opening year and its source; read by
  the notebook). `render/art/terrain.js` exports `STAMP_KIND` (sprite canvas → stamp name: `tree`, `clump`, `palm`
  sway; `village` and `stilt` houses smoke and light up) so the sway overlay can find trees and houses. Hidden preview: `?living=tet`, `?living=m8`, `?living=t2027-02-05T22:00`.
  `app.daynight.now()` gives the simulated time while the 24 h play runs.
- **daynight**: on by default. The deepest night is `NIGHT_A` (ext/daynight/index.js, 0.38) of the night colour, so
  labels and lens colours stay readable. The shade and the masked lights are merged into one canvas once a minute; a
  frame blits a screen-sized copy of it 1:1 (rebuilt only when the camera moves), ~3 ms instead of ~47 ms on a phone
  (390×844 @3×, CPU 4× throttled), so the Living map keeps its motion on phones at night. A minute that changes no
  shade pixel (full day, deep night) draws no frame; night_lights.json loads the first time it is dark on the map.
  Golden hours: while the sun is between −6° and +14° the shade carries a warm tint (gold before local solar noon, orange
  after; `WARM_A` 0.2 at most, +1° strongest); a higher sun leaves the map neutral. `app.daynight.preview(ms | null)`
  shows a fixed time (the intro's sweep) or goes back to the clock; hidden preview `?daynight=t2026-11-28T06:30`
  (Vietnam time). `app.daynight.daylight(x, y)` → 0 … 1 at a map point (1 while off): ext/motion's cloud shadows fade
  by it and are cut to land (a quarter-resolution layer masked once per frame, desktop only, terrain view only).
- **intro** (`ext/intro/`, first in the extension list): ~8 s first-visit overlay. The camera falls from 0.3× the
  home scale to the home view (camera.js flight, 5.6 s) while `app.daynight.preview` runs a dusk → night → now sweep
  (`clock.js`, the real sun; through dawn when it is day now), then a "Việt Nam" title card. Only on a plain visit
  (no hash, no query but `lang`), not in an embed, not under `navigator.webdriver`, not with Effects off or reduced
  motion; once (localStorage `vnciv-intro`; a browser that has seen the welcome card counts as seen). Any key,
  click or tap, or "Bỏ qua / Skip", ends it. The welcome card opened meanwhile by main.js stays hidden under it
  (`body.intro-on`) and gets its focus at the end; `app.emit("intro:done")`, `app.intro.active`. `?intro=1`
  plays it anyway (not in an embed).
- **view3d**: removed in phase J (owner 2026-11-29: the 2D map and the role-play mode are the focus). An old
  `view3d=1` link is read and dropped (ext/explore registers it as a dead key with `measure` and `travel`).
- **story → journeys** (phase J, owner 2026-11-29; present-day only since 2026-11-30: the history chapters, the storm and
  merger replays and the boundaries journey went with the year bar). "🎬 Hành trình / Journeys": `ext/story/reel.js`
  (pure, `reel.test.mjs`) + `journeys.js`. One journey per chapter (mekong, sea, highlands, rice, tet: a shot per step)
  and `fly` (the tour stops of `ext/tour/stops.js`). Categories (a rule in reel.js: seasons and festivals, else a
  fly-over): Bay qua · Mùa vụ và lễ hội. Length: 7.5 s a shot, clamped to 60–90 s; each shot flies the camera
  (camera.js zoomPath, ≤ 45 % of the shot, then a slow drift), sets the step's theme, layers and highlight, and shows
  the card (facts + sources; layout manager `journey`, slot bc, fixed). The stage (`stage.js`) draws the subject
  (provinces, a tour stop's place), the flood season and the festival places. The day–night shading shows an
  illustrative hour (fly 16:30, Tết 19:30, other occasions 09:00 on their date, else 10:00; said on the card). Clock:
  ≤ 30 fps (a timer, then one animation frame placing the camera before the map's own frame), zero frames while the
  window is unfocused or hidden; Effects off = a slideshow (Next steps). Library: a dialog with a preview per journey
  (the map drawn once at its key frame by `render/snapshot.js`, terrain, cached in localStorage
  `vnciv-jprev:2:<lang>:<id>:<shots>`), search (accents ignored) and category chips. End: "Chơi tiếp trong Nhập vai"
  (`app.game.open({city})` with the role-play scene nearest the journey's last framed place: the game opens where the
  player is and suggests the trip, no teleport), again, other journeys, and the Mekong's fly-along. (The video is Share
  & download's item, which picks the journey on screen; the season calendar is 📊 › Mùa nào đi đâu.) Optional
  soundtrack (`ext/story/sound.js`, synthesised; off until pressed). Mode `story`; top-bar slot `btn-journeys`. Hash
  `journey=<id>&js=<shot, 1-based>`; the old `story=<chapter>&step=n` and `tour=1` open the same place and are
  rewritten; a link to a removed journey (`journey=` / `story=` a history chapter) and `borders=…` open the map at now
  and the key is dropped. Handles: `app.journeys` (`list`, `byId`, `open(id, {at, still})`, `close`, `openLibrary`,
  `prepare`, `play`, `pause`, `seek(ms)`, `next`, `prev`, `current`, `shot`, `t`, `total`, `ended`), `app.story`
  (`chapters`, `open({kind: "chapter", ch, i})`, `openPicker`, `view`), `app.tour` (`start`, `stop`, `active`). Chapters
  are grouped by `theme` (occasion | nature | people); an occasion chapter (occasions.js) carries `next` (its next date,
  Vietnam's calendar day; Tết from living.json) and `soon` (today is from 30 days before Tết to 7 after), and the
  library lists the current one first; a chapter's data files load when it opens. The old links `story=split&cmp=…`
  and `story=pair&pp=A,B` open the data hub's tabs (`app.analysis.legacy`) and are rewritten as `an=`.
- **atmos**: weather from the NOAA GFS model (public domain). Switch `weather` (clouds and rain; a member of Display →
  Hiệu ứng sống động, ON by default) and the live feeds `weather-figures` (temperatures and wind arrows), `wind`,
  `lightning` (the "Lúc này" chip, OFF by default); the file loads when any of them is on. The browser fetches one file, `https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/now.json`
  (CSP `connect-src` allows that origin; HTTP-cached 10 min), made every 3 hours by `.github/workflows/weather.yml` →
  `pipeline/live/gfs.py` (NOMADS grib filter, newest cycle, the forecast hour nearest now; decoded with pygrib, pinned in
  `gfs.py.lock`) → `pipeline/live/upload.py` → Edge Function `vnciv-weather-upload` (bearer token `VNCIV_WEATHER_TOKEN`,
  name allow-list, JSON ≤ 1 MB; it writes with its own service-role key, which never goes to GitHub). The file:
  `{schema: 1, source: "NOAA GFS (public domain)", model, url, note, run, fhour, valid, generated (ISO UTC),
  grid: {lat0: 7.5, lon0: 101.5, step: 0.5, nlat: 34, nlon: 34}, t (°C 2 m), rain (mm/h), cloud (%), u, v (m/s 10 m),
  rh (%)}`, arrays row-major from the south-west point, rows going north (`gfs.validate`, `atmos/geo.js parseGfs`).
  No per-run copies (the function accepts only now/aq/quakes/storms.json). Labels say "Dự báo/phân tích GFS (NOAA)" with the run,
  valid and update times, never "live"/"observed"; a file older than 12 h is badged "CŨ / OLD". Drawn subtly (round 16):
  a soft haze only where cloud cover ≥ 60 % (one saturating mask at alpha 0.22, 0.10 at night), rain streaks only at
  over 0.2 mm/h (core/clock.js `rainLevel`, as the 3D scene), wind arrows and temperatures only from hex radius 5 px, thinned to one per ≥ 90 px, over
  Vietnam's land and the sea within ~1° of it; hover (tap at sea on phones) shows a point's values; over land at
  national zoom the hex's own tooltip wins (point values only with `weather-figures` on). The status (MÔ HÌNH / CŨ, the
  valid time, the key: clouds ≥ 60 %, rain ≥ 0.2 mm/h, and the source) is a row of the "Lúc này" chip's details
  (`#now-slot`), not a chip of its own. The clock, the "Lúc này" chip and the alert sit in one row, `#conditions`
  (css/style.css), so they never overlap; phones: a row of pills. No file or offline:
  the switch reads "(không khả dụng / unavailable)", nothing drawn, no error. Synthesized ambient sound (WebAudio, off
  by default, never in the hash).
- **now** ("Việt Nam lúc này / Vietnam right now", `ext/now/`, group `now`, all OFF by default, fetched on first
  switch-on; storms.json and quakes.json also ~1.5 s after start for the alerts): the **"Lúc này" chip** (`.now-badge`,
  `data-opens="now"`, always shown, the count of live feeds on) is the one home of the live feeds: its details list the
  tier-`live` items as switches (`.now-t[data-item]`, `app.ui.setMapItem`), each feed's count, update time and source,
  and the weather's status row. `now-aq` ← `vnciv-weather/aq.json` (OpenAQ v3 PM2.5 stations in Vietnam, ≤ 6 h old, only licences that
  allow commercial use and redistribution; the `OPENAQ_API_KEY` secret is used by the workflow only), `now-quakes` ←
  `quakes.json` (USGS ComCat, M 2.5+, 30 days, 7.5–24° N 101.5–118° E), `now-storms` ← `storms.json` (JMA / RSMC Tokyo
  `bosai/typhoon/data/targetTc.json` + each `TCxxxx/forecast.json`: analysed and forecast centres). Each file is
  `{schema: 1, generated, source, url, rule, events | stations | storms}` (`pipeline/live/now.py`). Marks are drawn by a
  motion item that never requests frames (z 96: above the night shade, under the banners); hover via a static layer
  (z 99) that draws nothing. **Severe events show in every preset with their switch off**: an active storm (fresh
  storms.json) and an earthquake of M ≥ `SEVERE_MAG` (5) in the last `SEVERE_H` (48) hours get their mark and the alert
  chip below.
- **hexlife** (Living tiles / Ô sống động, `ext/hexlife/`, switch in `display`, not in the hash): mouse hover lifts the
  hex and stirs its trees, paddy or water (that hex only, its neighbours stay still; ~1.4 s). A click or tap on a province
  not open yet only selects it; inside the open province (the "mapclick" handler then consumes the click, so a tap
  shows no tooltip too), on water or beyond the borders it adds a ripple ring and a card (terrain, elevation, land
  cover, rice stage, province, commune; "Open <province>" when that province is not the open one); no card for city
  tiles, layer sites or modes. `I` opens the card for the hex in the middle of the map. Close zoom (hex radius ≥ 44 px): a few buffaloes, farmers, boats and
  ducks (`life.js`, illustrative, hashed per hex). All `app.motion` with a frame cap; still with Effects off. Uses
  `render/art/terrain.js` `fieldArt`, `isFieldCell`, `pondSpot` (the Vietnamese field art and where the delta ponds
  sit). Debug handle `app.hexlife`. Each time the card is filled it emits `"hexcard"` `{cell, el}` (`el` = the card's inner box) so other
  extensions can add to it; `app.hexlife.place()` re-positions it after its height changed, `app.hexlife.cell` is the
  open card's cell (-1 = none).
- **video** (`ext/video/`, phase F): "Tải video 15 giây / Download a 15-second video" (the "Chia sẻ & tải về / Share &
  download" popover: link, image, video, embed, data):
  a journey (one segment per shot: a chapter or the flight) or a fly-along, at 9:16 (1080×1920) or 16:9 (1920×1080), 30 fps, 13.5 s of map plus
  a 1.5 s end card. Drawn frame by frame off-screen (`render.js`: the map framed like `app.visibleArea()`, overlays,
  motion items, banners, then title / caption / source / CyberSkill badge) while a virtual clock replaces
  `performance.now()` and holds `requestAnimationFrame` (restored in a `finally`); a fly-along's time scale is set so it
  ends on the segment's last frame. H.264 via WebCodecs, muxed by `ext/video/mp4.js` (also used by web/dev/trailer);
  no WebCodecs H.264 = a message, no file. File `vietnam-<subject>-<9x16|16x9>.mp4`. The app's theme, mode,
  journey shot and camera are put back afterwards. Hooks: `app.overlays()`, `app.explore.flyer.seconds`, share.js
  `makerBadge`. Debug handle `app.video` (`plan(kind, opt)`, `render(plan, fmt)`).
- **explore** (`ext/explore/`): photos in the hexlife card (Wikimedia Commons via the MediaWiki API, fetched only when a
  card opens, cached per cell / place; only CC0, public domain, CC BY and CC BY-SA files, each with author, licence and
  file-page link; CSP allows `connect-src https://commons.wikimedia.org https://www.wikidata.org` and `img-src
  https://upload.wikimedia.org https://thumb.wikimedia.org`); a search pick of a point or city and a click on an everyday
  place / geography site / wonder open the card with that place's name. "Đo & phạm vi / Measure & range" (path,
  radius, travel time) was removed in phase J; old `measure=…` and `travel=…` links are registered as dead keys (read,
  ignored, dropped at the next hash write). What stays of it is the province panel's **"Đi từ đây (ước tính) / Getting
  there (estimate)"** section (`.xp-trip`, before the panel foot, figures tab only): from the province's centre node of
  `data/game/travel.json` (kind `centre`, `state_abbr`) to Hà Nội (`hn`) and TP. Hồ Chí Minh (`hcm`), the shortest
  network km by rail and by road (Dijkstra over that mode's legs, `geom.js routeKm`) and a direct flight's km (an air
  leg between the two nodes; connections are not offered), with a driving time = road km ÷ `data/travel.json`
  `speeds.car.national` (80 km/h, Circular 38/2024 legal maximum on national roads), labelled as an optimistic
  non-stop estimate, not a timetable. travel.json (~98 kB gzipped) is fetched the first time a province panel opens.
  "Bay dọc tuyến / Fly along the route" (`app.explore.fly("rail_ns" | "mekong"
  | "red")`, hash `fly=<id>`): the last step of the railway, Mekong and Thăng Long stories; the season calendar is
  📊 Số liệu › Mùa nào đi đâu (`#an=when`, ext/analysis/when.js; the Map panel's "Lịch mùa" panel and its `seasoncal` row
  were folded into it, owner 2026-11-30; an old `layers=…seasoncal` link opens the tab; `app.explore.seasons` is a shim:
  `open() / close() / on / setMonth(y, m) / thisMonth()`). While the tab shows, its month (the world clock's, i.e. the year
  bar's time machine, until one is picked) drives the Rice seasons layer through `app.living.setMonth(m | null)` and its
  places are drawn on the map (static layer `when`); it heads the month with the rice stage, flood and storm season, reading `seasons.json` (`pipeline/build/ext_seasons.py`: storms by month, festivals' solar dates per lunar
  year, sourced flower and terrace seasons with their quotes) and `living.json`.

## Phase F, guide and analysis

- **Welcome → guide.** app/welcome.js emits `app.emit("welcome:done", {tour: false})` when the first-visit card closes
  (its one button, "Bắt đầu khám phá / Start exploring"; the flight is 🎬 Hành trình's card); ext/guide follows it with its
  "3 điều nên thử / 3 things to try" checklist. `app.guide = {tip(id), checklist(), resetTips(), hideTip}`: a feature's
  first-use tip, the checklist again from the top, every tip once more (Help → "Bắt đầu / Getting started" calls the last two). `palette.js` is the index behind the search box's non-place groups (see **Search**; the
  separate Ctrl K dialog and "Tìm mọi thứ" menu item were merged into the one box in round 16). localStorage
  `vnciv-guide` = `{seen: [tip ids], try: {done: [], closed}}`.
- **analysis** = **"📊 Số liệu / Data"** (phase J: the former "Dữ liệu & so sánh" hub, the national reports that were
  a popover under the top bar's yields row (gone since 2026-11-30), and the Almanac that was a dialog, in one left dock; the top bar's `#btn-data` slot):
  `app.analysis = {open(view, opts), legacy(v), download(lensId, opts), view, stat, themes(), split}`. Six tabs
  (`.an-tabs`, buttons with `aria-pressed`): **Toàn quốc** `"nation"` (a national stat: population, the yields,
  unemployment, `opts.stat`; ui/yieldReport.js `createReports` → `app.reports = {build, html, click, keydown, stats}`,
  then the advisors' overviews), **Tỉnh/thành** `"chart"`, **So sánh** (three views under one tab, a sub-row `.an-sub`:
  `"scatter"`, `"pair"` (story/pair.js rows, both outlined), `"split"` (story/split.js)), **Xếp hạng** `"rank"` (bars,
  or with `tbl` the sortable table: aria-sort, filter, copy), **Tải về** `"download"` (every CSV / JSON in one list:
  a theme's ranking, one province's profile, two themes) and **Nguồn** `"sources"` (the
  Almanac's pages, ui/pedia.js `pediaPages` → `app.pedia = {pages: {keys, page(k), slug(k), label(k), html(k)},
  open(page)}`, `opts.page` a key or slug). `view` is null when closed; `stat` the National tab's stat or null. A
  per-hex lens is a theme ranked by each province's mean of its hexes (said in the UI and the CSV note); a category lens
  is not. Everything is the latest published figure (indicators.json); there is no year picker, no "every year" table
  and no 63/34 toggle: Tỉnh is the province profile (every indicator's value, rank of N, its region's mean and Vietnam's
  figure; an indicator on the 63 former provinces lists the province's former provinces), Split compares two themes.
  A theme whose data is stale (freshness) is not listed. Hash keys: `an=nation&st=<stat>`, `an=chart&p=<abbr>` (an old
  `63-<iso>` opens the province it joined), `an=rank` (uses `lens`, plus `s=<series>` when no lens, `tb=1` the table),
  `an=scatter&x=<id>&y=<id>`, `an=pair&pp=A,B`, `an=split&cmp=<lens|terrain>` (an old `~<year>` is ignored),
  `an=download`, `an=sources&pg=<about|yields|provinces|terrain|lenses|resources|sources>`. Old links: `lv=` is dropped;
  `year=` is not read; `an=overview` opens `nation`; `almanac=<page>` / `pedia=<page>` open `sources` and are
  rewritten as `an=sources&pg=`. One entry point (2026-11-30): `#btn-data` (phones `#btn-data-m` in ⋯): the selected province's profile, else Toàn quốc;
  So sánh › Hai tỉnh starts from the selected province, Xếp hạng from the map's theme. `app.pedia.open(page)` is
  called from inside the hub's own flow (the advisors' source links). The yields row, the panels' "Nguồn số liệu ›",
  "📈 Biểu đồ" / "⇆ So sánh với…" tabs and charts button, the legend's "Xếp hạng / bảng ›", City View's "Mở trong Số
  liệu", the Share popover's "Tải dữ liệu" and the search rows were second openers and are gone.
  A click before the extension has installed is replayed (`app.emit("analysis:ready")`). `app.tableView = {open(),
  close()}` (the old table view) opens the rank table for the current lens and returns false on Terrain. ext/tableview
  keeps only the palettes.
- **Province panel tabs** (ui/statePanel.js): `addStateTab({id, order, icon, label, title?, pane?(el, idx), run?(idx)})`
  → remove; `showStateTab(id)` ("data" = the figures). "Số liệu" first, then ask (40) (the chart / compare tabs went with the data hub's second openers).

## Phase F, depth stream (exports, budget revenue, travel time, province guides)

- **Lenses** `exports_customs` (2025, USD, Customs form 019.T/BCB-TC, preliminary, 34 provinces; timeline series
  `exports_customs` adds 2024 by the 63 former provinces) and `budget_revenue` (2026 estimate, trillion VND, Ministry of
  Finance Decision 4035/QĐ-BTC table 21/CK-NSNN column 1, 34 provinces; read by OCR from a scanned PDF and checked
  against the printed total). Built by `pipeline/build/ext_depth_indicators.py` from `data/stats/depth/*.csv`
  (its `parse` step writes those). Electricity use by province is not built: no official per-province table.
- **travel.json** (`pipeline/build/ext_depth_travel.py`): `{bands: [30, 60, 120, 240] (min), speeds: {car|motorbike:
  {expressway, national, local}} (km/h, null = not allowed), quotes (the source sentences the speeds were read from),
  links, rules}`. Speeds: Circular 38/2024/TT-BGTVT legal maxima; motorbikes off expressways (Law 36/2024/QH15 Art. 25.3).
- **travel** (`ext/travel/`, the travel-time map): removed in phase J with "Đo & phạm vi"; travel.json's speeds now label
  the province panel's travel section (ext/explore, above).
- **npc** (`ext/npc/`): one fictional guide per province (`lines.js`: templates filled from states.json, relics, geo,
  seasons, living, disasters, history and the Story chapters; every line carries its source). The province panel's
  "💬 Hỏi hướng dẫn viên" tab; the greeting and rank lines carry no figure the "Số liệu" tab already shows. The 💬 badges
  at each province's centre (switch `npc`, group living, off by default; static layer `npc-guides`, hex radius ≥ 12 px)
  open that tab. `app.npc = {open(idx), close(), province, addAction({id, label, title?, onClick({province, idx,
  lines, append})})}`: `addAction` is the extension point for a later "Hỏi thêm (AI)" button (no AI is called today).

## Phase H, lively2 (wind, night sky, street life, lightning, storm alert, time-lapse)

- **Wind flow** (`ext/atmos/wind.js`, switch `wind`, a live feed: the "Lúc này" chip, OFF by default):
  particles advected by now.json's 10 m `u`/`v`, bilinear from the 0.5° grid (`geo.js windAt`), resampled once onto a
  20 km map grid turned by the projection (`windField`, `sampleField`; tested in geo.test.mjs). Each particle keeps a
  ring of its last 8 positions in world units; a frame moves them and strokes the trails in 14 batched paths (age ×
  slow / fast at 7 m/s). Density per css px² (1/640 desktop, 1/1100 phones, halved in lowPower), cap 3,200. Direction
  and relative speed are the model's; the pace on screen is illustrative (2.6 px/s per m/s at every zoom). Motion item
  `atmos-wind` z 89, frame cap 30 fps, still while `idle`. Still state (Effects off / reduced motion): short static
  streamlines from a jittered 46 px seed grid, drawn into the cached weather layer. (A first version faded an
  offscreen canvas and blitted it full screen: that blit cost ~⅓ of the frame rate on a 4×-throttled phone.)
- **Lightning** (switch `lightning`, a live feed: the "Lúc này" chip, OFF by default): GFS points with `rain` ≥ `LIGHTNING_MM`
  (10 mm/h, past the AMS "heavy rain" line of 7.6 mm/h; the file has no CAPE). Each flashes on a hashed 6–16 s cycle
  (a third skipped), a ~0.3 s double flicker: a glow, plus a small forked bolt from hex radius 5 px. Motion item
  `atmos-lightning` z 92 that asks for no frames (it draws on the rain streaks' frames). Still: a ⚡ glyph per point,
  one per ~48 px. Illustrative and model-based (toggle title, tooltip, badge key).
- **Severe-event alert** (ext/now): storms.json and quakes.json are read once ~1.5 s after start (the switches stay
  off). While a storm is tracked, or after an earthquake of M ≥ 5 in the last 48 h, a chip leads `#conditions`: "Bão
  đang hoạt động: <name>" / "Động đất mạnh M <mag>: <place>", "Bay tới" (switches that feed on, `fitBounds` around the
  events and a storm's forecast track) and ✕ (sessionStorage `vnciv-storm-alert` = the event ids). Nothing severe,
  missing file or offline: no chip. `app.now.alert`.
- **sky** (`ext/sky/`, switch `sky` in `display`, ON, not in the hash): while day–night is on and it is night at the view
  centre, the moon at its real phase and position for Vietnam time. `moon.js`: Meeus ch. 49 new moons (Hồ Ngọc Đức's
  NewMoon) for the lunar day (UTC+7), and the Astronomical Almanac low-precision moon / sun for the phase and alt/az at
  the view centre (drawn only while up), in screen space below `#conditions` (east left, as seen facing south). Rằm
  (lunar day 15): brighter moon, a warm glow over the 40 biggest cities. Trung thu (seasons.json 8/15, 2025–2028,
  checked to be lunar day 15): the brightest moon and lanterns rising from the 12 biggest cities (the only part that
  asks for frames, 30 fps cap). Faint static stars over sea hexes. Stars, glow and lanterns are illustrative. Hidden
  preview `?sky=t2026-09-25T20:00` (also sets `app.daynight.preview`). `app.sky`; moon.test.mjs checks living.json's
  Tết dates (lunar day 1) and seasons.json's festival dates.
- **street** (`ext/street/`, switch `street`, group transport, ON): illustrative motorbikes on the national roads
  (infrastructure.json road class 1; never on class-0 expressways), following the road layer's geometry
  (`geom.js roadLines`, the mapped lines, keeping right, only while Roads is on), and small boats on world.json
  rivers of rank ≤ 6. From hex radius 20 px (bikes) / 24 px (boats), denser up to 60 px, at most 600; count, speed,
  direction and colour hashed per chain / river. Motion item z 87 (30 fps cap, still while idle, nothing with Effects
  off) + a hover-only static layer z 94. `app.street`.
- **sprite atlas** (`ext/street/atlas.js`, data `sprites.json` + `sprites@2x.webp` / `sprites@3x.webp`, built by
  `tools/blender/atlas/build_sprites.py` (Blender 5.3.0, original low-poly models, `sprites.blend`) then `pack.py`):
  people (12 looks + vendor with gánh), 18 road vehicles with riders (variants: paints, a child on the back of a
  scooter, a schoolchild on a bicycle), 10 boats, buffalo, a duck flock, a flying egret; three-quarter orthographic
  view, 8 or 16 headings, 1–4 frames (walk, pedal, oar, wing flap; rigid cars and ships have 1). Index:
  `kinds[id] = {cls, n, f, v, fps, ppu: {2, 3}, c: {2, 3}}`, `c` = 6 ints per cell (x, y, w, h, anchor x, anchor y),
  cell `((variant·n + heading)·f + frame)`; heading 0 = moving right, clockwise in map space. Loaded on first ask in an
  idle moment (only the image for the device's pixel ratio); `atlasReady(app)`, `drawSprite(ctx, id, v, dx, dy, t, x, y,
  unit)`, `spriteQueue(cap)` (y-sorted, one drawImage per sprite). Used by street (all its vehicles and boats), people
  (from hex radius 12 px: walkers, riders and cars of the rush hour, sampans of the floating markets, buffalo, ducks,
  egrets) and flows (ships, barges, fishing boats, basket boats from 8 px). Until it loads, or if it fails, each layer
  draws its vector shapes; dots and lights at the national zoom are unchanged.

## Phase I, far-zoom pulses (the country alive at the national view)

`ext/flows/pulse.js` (`FAR` = [5, 14] css px hex radius, `farAmount(Rpx)` 1 → 0 across it, `glowSprite(hex)`, `rings`):
from the national view to the region view, where cranes, plumes and people are too small to read, each switch adds a
pulse in css px that fades out as its close-up detail takes over. By day glows are tints over the map, by night added
light (above the night shade). All illustrative in rhythm; the places and sizes come from the data, and each switch's
title says so.
* `flows-roads`: the corridor (every expressway + OSM ref `QL.1`) as a soft band with quicker lights along it.
* `flows-water`: by night each fishing boat's lamp gets two more lamps of its fleet around it (squid-lamp fields).
* `flows-ports`: each seaport area sends out a ring every 4.2 s (radius by class: special 26, I 19, II 13, III 9 px;
  smaller on a narrow map); port lights glow by night.
* `land-industry`: parks ≥ 300 ha and power plants ≥ 300 MW (or untagged) of land.json breathe with a warm glow
  (motion item `land-far`, z 93, own 30 fps cap; hidden under a lens like the rest of land).
* `people-markets`: by day each of the 63 cities glows with the market hours (radius by √ urban population), fading as
  its own sun sets (the street lights take over).
* `people-fields`: by day glints roll over living.json's rice hexes in the colour of the month's stage (riceStage).
Also far out: planes only on routes with ≥ 4 airlines (≥ 6 on a map narrower than 700 px) below hex radius 6 px, one per
route below 10 px, sprites ≤ 1.3×; rain streaks thin with a 0.5° point's screen area (down to a fifth).

## Phase I-3, detailed grid (H3 hexagons, PMTiles)

`pipeline/build/h3grid.py` (run by name only: `uv run python -m pipeline.build.h3grid fetch` downloads ~2.3 GB into
`data/raw/big/`, gitignored; `uv run --group h3 python -m pipeline build h3grid` builds in ~2 min; the `h3` dependency
group adds osmium and pmtiles) sums four sources into H3 cells (`h3` v4) of resolution 9 and their parents 8, 7, 6:
WorldPop 2025 100 m (`h3_worldpop_100m`), GHS-BUILT-S 2020 100 m (`h3_ghsl_built_100m`), the Geofabrik OpenStreetMap
extract of 27 Nov 2026 (`h3_osm_vietnam`) and Microsoft's Global ML Building Footprints (`h3_ms_buildings`). Only
pixels (by centre) and features inside the COD-AB 2025 outline count; cells whose every value is 0 are left out.
Every level adds up to the same totals (tests/test_h3grid.py; the JS reader reads every tile back in
`web/js/ext/h3/h3.test.mjs`).

* **Archive** `web/dev/h3/vnciv_h3_<sha256[:10]>.pmtiles` (gitignored; served locally under `/dev/h3/`, which the
  deploy drops), uploaded to the R2 bucket `vnciv-tiles` behind `https://tiles.atlasvn.online/` by
  `tools/tiles_upload.py` (wrangler; `--cors` once, `--check` after). PMTiles v3, gzip directories and tiles, tile type
  unknown. **Tiling is not web mercator**: z/x/y over the atlas map units (world.json; 5 per km), tile side
  16384 / 2^z, one zoom per resolution (res 6 → z3, 7 → z5, 8 → z6, 9 → z7).
* **Tile** (`encode_tile` / `decode.js`): `"VH3\x01"`, u32 n, u8 res, u8 nattr, u16 0, u32 0 | u32 h3_hi[n] |
  u32 h3_lo[n] | u16 cx[n] | u16 cy[n] | i16 dv[n × 12] | u32 attr[nattr][n], little-endian. With s = 16384 / 2^z and
  k = 65535 / s, a centre is the tile origin + c / k and vertex j the origin + (c + dv) / k (map units; the client
  computes no H3 geometry). Attributes in `attrs` order, stored as round(value × scale).
* **Manifest** `data/stats/h3/manifest.json` = `web/data/h3.json` (lazy, ~8 kB): `{version, built, archive: {file,
  url, dev_url, bytes, sha256}, tiling: {scheme, world, layout}, levels: [{res, z, tile_side, cells, tiles,
  avg_cell_km2, max_cells_tile, tile_bytes: {max, mean, total, raw_total}}], attrs: [{id, scale, unit, rule}] (pop,
  built, bldg, road, school, health, market, port, factory, power, wind, solar, salt, aqua, msb), themes: [{id, label,
  unit, attrs, per_km2, ramp (6), breaks (5), breaks_rule}], rules, years: {pop, built, osm}, sources, totals:
  {sources (raster totals, what was left out), levels: {res: {attr: sum}}}, budget: {max_cells, max_cells_phone}}`.
* **Client** `web/js/ext/h3/` ("Lưới chi tiết"): switch `h3` (group `h3`, off by default; hash `layers=h3`) and the
  radio row `h3-theme` ("Mật độ chi tiết": density, built, buildings, roads, services; hash `h3t`). Nothing is loaded
  before the switch is on; tiles only once a level fits: the finest level whose cells in view (screen area / average
  cell area) stay under `max_cells` (`max_cells_phone` in the phone layout). While the switch is on the camera may zoom
  to 14 css px per map unit (res 9 needs about 9 on a desktop). Static layer `h3`, z 45 (over the terrain art, under
  rivers, borders and cities); per tile and theme one Path2D per colour step and 4 × 4 chunk; a missing tile shows its
  coarser parent; a level change fades the old one out (motion item `h3-fade`, 350 ms, none when Effects are off).
  `worker.js` (module worker) range-reads, unzips and decodes; every range read is cached in the Cache API `atlas-h3`
  (≤ 3000 entries) so places seen once work offline. Hover: tooltip; touch: the same as a card (`app.layout` "h3-card",
  user; legend "h3-legend", ambient, top right). Archive URL: the manifest's `url`; on localhost `dev_url`; `?h3=r2` /
  `?h3=dev` override. CSP `connect-src` lists `https://tiles.atlasvn.online`. Debug handle `app.h3`.

## Phase K, the seamless 2D map (no hex look; real boundaries)
Owner, 2026-11-29: the 2D map drops the hex look entirely (visual only). The hex grid stays for computation, data
(world.json, lenses' values per cell) and hit-testing; nothing on screen outlines a hex.
- Base: render/art/base.js `baseField(w, cols)` blends the terrain colours (w.terrainColors: cover, elevation tint,
  per-hex hill shading) into one continuous raster (3 px per hex, water filled from the nearest land, box blur ≈ half a
  hex; ~0.5 MP, built once per world, ~50 ms desktop) drawn by render/map.js over the land tiles, cut to the smoothed
  shore, fading in from hex radius 3 to 5.5 px (national zoom keeps the crisp tiles). Under a lens the same field is
  built from the lens colours (w.rgb, once per lens/band). `w.smoothBase` = the field was fully drawn this render
  (water.js drawShore then skips its land lobes; terrain.js textures/fields and living/seasons.js use smooth regions).
- Smooth regions: base.js `regionLoops(grid, keyOf, iters, cells?)` / `smoothRegions(w, name, keyOf)` outline groups of
  hexes with Chaikin curves through the hex-edge midpoints: land-cover texture families, field parcels (one orientation
  per organic patch of ~7 hexes, `patchOf`), rice-season and flood fills, protected land and restricted ground
  (sites.js prepareCellSet). The coast loops are ironed ([1 2 1] twice over the edge midpoints) before Chaikin.
- Real outlines: web/data/admin_geo.json (pipeline/build/ext_basemap.py; sources hdx_cod_ab_vnm 2025 for the 34,
  hdx_cod_ab_vnm_2020 for the 63; 262 kB, 89 kB gzipped, lazy after the first frame by ext/basemap):
  `{version, q, rules, sources, "34": {arcs, units: [{i, r}]}, "63": {…}}`, TopoJSON-style shared arcs (delta-encoded
  ints of map units × q, Douglas–Peucker 0.3 km), `i` = index into world.json states (34) / counties (63), `r` = rings
  of signed arc refs (~k = arc k reversed); reefs east of 109.6° E left out. render/art/admin.js decodes it
  (`decodeAdmin`, `ringPoints`, `classifyArcs`: inner / land border / coast, `prepareAdmin`, `adminLevel(w)`,
  `lensLevel(w, lens)`, `unitColours`). ext/basemap sets `w.admin`, fills world.js stateOutline's cache
  (`w.stateOutlines`, the selection glow on the real border) and `w.provinceAt(x, y)` (main.js click: the province
  whose outline holds the point, else the hex owner).
- Land only (owner, 2026-12-01: real units, one boundary system, drawn on land): every admin outline and fill is cut
  to the drawn shore (render/art/water.js `strokeOnLand(ctx, w, path, draw)`: the unit's border clipped to the land,
  then the shore clipped to the unit, so the line is the border of unit ∩ land; fills clip to `shoreRegions(w).land`).
  Used by the selected province (render/map.js, whose dimming also covers the unit's own waters), the admin borders,
  the search highlight, the province hover (ext/hexlife), story stages, the communes layers and the City View. The
  City View shows the city's 2025 province (ext/cityView/unit.js: states.json figures with the 5-year rule, citizens
  and districts added up over its former provinces) on the same outline a click on the province shows, with its
  communes and wards (communes.json) and their badges (communes_land.json); no hexes. Gate: tools/regress/checks/
  230_cityview_units.py (no bright pixel over the sea, every sea pixel dimmed, the same outline).
- Island outlines (stream map2d): web/data/islands2d.json (pipeline/build/ext_islands2d.py; sources map2d_osm_islands
  — an Overpass extract of every natural=coastline way of Hoàng Sa and Trường Sa, pipeline/sources_map2d.py — and
  h3_osm_vietnam through data/interim/country/osm.pkl when present; ODbL; 339 kB, 108 kB gzipped, lazy from hex
  radius 3 px): `{version, q, rules, sources, islands: [{a: km², p: [dx, dy, …]}]}`, closed coastline rings of 0.0005–
  60 km² joined from the ways, Douglas–Peucker 10 m, delta-encoded ints of map units × q (20). ext/islands2d (static
  layer `islands2d`, z 55): over each land group of at most 4 hexes it paints the sea back (base.js seaField + the
  ocean texture, hexes grown 1.5) and draws every island whose middle lies on such a group or at sea (land in the
  group's terrain colour, sand rim, pale waterline; under 1.5 px a dot from hex radius 8 px); islands on the mainland's
  or a big island's hexes are left to the grid; nothing under a lens. `app.islands2d.covers(x, y)`: ext/land skips its
  surf crests there. Drawing only: provinces and areas stay the grid's.
- Shores, lagoons and river widths (stream polish2d): web/data/water2d.json (pipeline/build/ext_water2d.py; sources
  h3_osm_vietnam (the Geofabrik extract, read directly), worldcover through world.json, gmw_v3 through flora.json; ODbL;
  79 kB, 16 kB gzipped, loaded once after the first frame by ext/water2d): `{version, kinds, q, rules, sources,
  osm_file, coast: {cells, kind}, lagoons: [{n, a: km², r: [ring: [dx, dy, …]]}], rivers: [[m per vertex | -1]],
  counts}`. `kinds` = sand, dune, pebble, rock, mangrove, mud, built; one per coastal land hex from the OSM shore
  features in or beside it (the kind with the most length, ≥ 0.5 km), else WorldCover / GMW (rules.coast).
  ext/water2d sets `w.coastKind` (Uint8Array per cell, 255 unknown) and `w.riverWidths` (aligned with world.json
  rivers) and invalidates the map; render/art/water.js drawShore draws each stretch's land rim by kind (drawRim),
  silty shallows off mangrove and mud, white foam on rock, and no static surf; surfArcs (the wash ext/motion and
  ext/land animate, Effects only) leaves out lake, grid-edge and calm (mangrove, mud) shores and covers each stretch
  with overlapping runs of 14–28 points in alternating phase groups, `ph` per point making the reach irregular;
  drawRivers scales the class width by (measured / 250 m)^0.4 (0.6–2×) and never draws a river narrower than its
  measured width. Lagoons: static layer `lagoons` (z 45) in brackish water with a reed rim. Drawing only.
- True shorelines and streams (map2d-fix): web/data/shores/<x>_<y>.json (pipeline/build/ext_shores.py; source h3_osm_vietnam,
  ODbL; 210 files, 8.4 MB, 2.8 MB gzipped, 9 kB gzipped at the median, 151 kB at most; read one square (256 map units, 51 km) at a time from
  hex radius 200 px, never at start) and index.json (`{version, side, q, sources, osm_file, rule, tiles}`): `{q, water:
  [[ring, …], …], streams: [line, …]}`, integers of 1/q map unit from the square's corner, delta-encoded; natural=water and
  riverbank areas of 0.4 ha or more cut to the square (even-odd: islands are the other rings), waterway=stream lines, both
  simplified at 7 m; `afloat`: the middles of the buildings OpenStreetMap maps on those areas (490). ext/world/built.js draws
  them and no other house more than 8 m off a shore over water (Microsoft's footprints there are boats and rafts); the country tiles' 100 m water cells then show only farther than 160 m
  from a mapped shore, and render/art/water.js drawRivers leaves out the ribbon where the river's area is mapped
  (`w.shoresIn`). Stream widths are not mapped: drawn 4 m. Drawing only.
- City plates and labels: main.js staticOpts.bannerBoxes places the plates exactly as the frame does (render/banners.js
  drawBanners(…, rectsOnly)) for the camera at render time; their boxes seed the static declutter and `o.taken`, so the
  place, commune, geo-point, river and weather labels keep off real plates and stand where no plate does.
- Street-zoom lattices: past hex radius 200 px a city hex cross-fades (to 350 px) into a fixed lattice of tiles a
  quarter its size (render/map.js cityLattice: the middle one the city, the others mid-rise, three cached variants);
  past 90 px (terrain.js GROW_RPX) upright stamps stop growing and each cell's upright art cross-fades (to 180 px)
  into a fixed, jittered lattice of copies a fifth of the cell (PLANT_SUB). Terrain glyphs are rendered into cached
  256 css px world tiles (render/map.js drawGlyphTiles, `clearGlyphTiles()` for tools).
- Borders: with w.admin and the map on the 34 or the 63 (adminLevel), render/map.js draws a colour band inside each
  unit along its land borders (none along the coast), the inner borders and the national land border on the real
  outlines; a historical frame of ext/borders (other hex divisions) keeps the hex-edge drawing.
- Lenses: a lens whose values are constant per province (or per former province) is filled on the real outlines (mean
  lens colour per unit) over the lens field; any other lens is the smooth field itself (a heatmap). Legends unchanged.
- Detailed grid (ext/h3): each tile's cells painted once per theme into a small raster (2.5 px per cell), blurred,
  drawn scaled with bilinear smoothing and cut to the land: a smooth heatmap; the cells stay for the tooltip/card.
- Overlay: hover = a soft round glow (main.js hover cell; ext/hexlife lift), the selected city a ring; no hex outline.
- Terrain stamps: trees, clumps, tufts, palms, sage and rocks scatter up to ~0.4 R off their slot (terrain.js SCATTER).
- Surf: water.js `surfArcs(w)` (cached broken crests of 5–11 smoothed points along the sea shore with water-side
  normals) and `traceSurfArc(ctx, A, k, d)` (ends curl to the shore); ext/motion ambient and ext/land surf use them.
- Map key (tooltips and switch titles): national parks = green dotted outline (protected areas, wonders.json natural
  sites with cells); restricted military ground = red dashed outline with light hatching (military.json ranges ≥ 5 km²);
  the coloured band inside a border = that province's colour (world.js colourRegions / adminBorders).
- Checks: web/js/render/art/base.test.mjs (tests/test_basemap.py): field covers every land hex and no open sea; region
  loops; ≥ 90% of crest points with land inland and sea seaward; admin_geo levels, closed rings, arc classes, lensLevel.

### Phase K, craft on the drawn map (flows, traffic, street)
- Every position the ambient layers animate comes from pure helpers (flows/model.js, traffic/routes.js, street/geom.js)
  checked in node against the map as drawn (web/js/ext/flows/onroad.test.mjs, tests/test_flows.py): road lights and
  street vehicles within 0.06 hex of the road layer's pieces (improvements.js buildPieces, recorded through a Path2D
  stand-in); trains on the drawn rail (railLine from motion_routes.json cells, incl. the 0.2-hex shift beside a road and
  junction spokes); barges on the world.json river points; street river boats inside the drawn river width; ships and
  fishing boats on sea hexes except within one hex of their harbour (an inland port's land stretch is hidden and fades
  in at the water; side offsets clamped by the lane's room). Planes unconstrained.
- No pop: craft fade over their route's ends or turn back at a chain's / river's end, fade in by zoom at each LOD
  threshold; street density is cut by a stable hashed rank, scaled for all when the view holds more than MAX.
- Night: road rhythm busy 18–21 h, 0.35 after midnight (never zero; illustrative). Head- and tail-lights, deck lamps,
  lit train windows and headlights, plane navigation lights, drawn above the night shade (motion items `street-lights`
  and `motion-traffic-lights` z 91; flows z 92).

### Phase K, sprites and night life (ext/people, tools/blender/atlas)
- data/sprites.json + sprites@2x.webp / @3x.webp (tools/blender/atlas/build_sprites.py → pack.py, Blender 5.3.0,
  original models): 49 kinds. Pose kinds for the living map: `buffalo_graze` (8 headings × 2 frames: head down, head
  up), `egret_stand` (8 × 2: standing, pecking), `plant` and `reap` (8 × 2, variants 0 nón lá / 1 áo bà ba), `carry`
  (8 × 4 walk, rice sheaves on a pole). Pose kinds have fps 1; callers pick frame f with t = f + 0.5. One device
  downloads one image + the index: ≤ 450 kB (347 kB @2x, 441 kB @3x; atlas.test.mjs).
- Night life (illustrative hours, plan.js; places from data): night markets 17:30–23:00 at the OSM marketplaces of
  poi.json named /chợ đêm|night ?market|phố đêm/i (29) plus one in four marketplaces in a city's core hexes; street food
  16:30–23:30 on the core hexes; evening walkers 17:30–22:45 on the core hexes and round OSM parks (diversity.json). A
  city's core = the cities.json footprint hexes nearest its seat, clamp(round(sqrt(population × urban) / 150), 3, 10),
  water excluded. Darkness from daynight/sun.js elevation (smoothstep +2° → −5°). Everything fades (fadeRank,
  fadeCount, ramp in plan.js; cross-fades speck → figure at 8–10 px, vector → sprite at 12–15 px).

## Role-play cities (G2: every province; pipeline/build/game_city.py, game_travel.py, game_passport.py)

Three builders run by name only (never in a bare `build`), in this order; all need the big downloads of the H3 phase
(`data/raw/big/`, gitignored) and the `h3` dependency group:

    uv run --group h3 python -m pipeline.build.game_city          # ~80 s: 65 scenes → archive + manifest + 3 JSON files
    uv run --group h3 python -m pipeline.build.game_city vinh hn  # partial run → data/interim/game/<id>.json only
    uv run --group h3 python -m pipeline.build.game_travel        # ~17 s → web/data/game/travel.json
    uv run python -m pipeline.build.game_passport                 # < 1 s → web/data/game/passport.json (reads the manifest)

Then `uv run python tools/tiles_upload.py --game` puts the archive on R2 (`--game --dry-run` prints the wrangler
command; `--game --check` range-reads the public URL and compares it with the local file). Client entry point: **`web/js/ext/game/cities.js`**.

### Scenes

* **Which**: the 63 former provincial seats (cities.json; ids are slugs of the seat name, `hcm`, `hn`, `dn` kept from
  G0) and two archipelago scenes, `hoang-sa` (Đảo Hoàng Sa, Đà Nẵng) and `truong-sa` (Đảo Trường Sa Lớn, Khánh Hòa).
  `hoang-sa` carries `occupied_since: 1974` and `occupier_built: true`: its buildings and roads are structures built by
  a foreign force during the occupation since 1974, as mapped in OpenStreetMap. They are drawn plain grey (no shop-front
  kit, tanks, power poles, street lamps, traffic, walkers, vendors, boats or trains; the welcome card and note line
  only describe what is drawn), names are Vietnamese only (OSM `name:vi`; none = unnamed, no
  `name_en`), and the scene shows "Chủ quyền Việt Nam. Các công trình trên đảo do nước ngoài xây dựng trong thời gian
  chiếm đóng (từ 1974)." on its note line and in the prompt near each building (pipeline/build/game_city.py `OCCUPIED`,
  `OCCUPIER_RULE`). The country layer (game_country.py) keeps the structures in the Hoàng Sa box (its islands in
  places.json + 15 km) but drops the named places there (no Vietnamese name in the extract); its tiles there carry
  `occupied_since` and `occupier_built` in their JSON; the client draws their houses plain grey and shows the same note
  while over them (stream.js `occupiedAt`, mode.js `occupiedHere`).
  `kind`: `centre` = the seat that is one of the 34 provinces' administrative centres (official merger map
  sapnhap.bando.com.vn, field `trungtamhc`; exactly one per province), 3 km square, ≤ 450 kB gzipped and 30,000 buildings (Đà Nẵng 5 km);
  every building is kept and a scene over its budget stops the build (quang-ngai, the best mapped, has figures of its own: 550 kB
  and 35,000; Đà Nẵng 800 kB and 70,000, to hold once measured in the browser: `game_city.OWN`);
  `seat` = the other 29 former seats, 2 km, ≤ 250 kB; `island`, 3 km, ≤ 120 kB. Origins: G0's OSM features for hcm/hn/dn,
  the GeoNames seat of cities.json for the other seats, the Wikidata position of places.json for the islands.
* **True metres** (owner 2026-12-24, every road and notable building at its true place): a scene of `geo.TRUE_FRAME` (hcm) is
  cut in the WGS84 ellipsoid's metres about its origin, and its file says so: `origin.m_deg` = [metres per degree of
  longitude, of latitude]. The others are still on a sphere (north–south 0.43–0.48 % too long, 7 m at 1.5 km). Always
  convert through `geo.scene_scale` (Python) or `core/util.js mPerDeg(origin)` (JS), never by an own radius. Roads of a
  scene, its core graph and the street tiles: Douglas–Peucker 0.3 m, decimetres, every node two ways share kept, so
  an axis lies within 0.35 m of OSM's (not rebuilt yet: 3 m and whole metres). area=yes ways (squares) are no roads. A
  saved position without `m` in such a scene is an old one: `logic/frame.js savedSpot` moves it.
* **Scene JSON** (one per scene; the G0 shape plus six keys at the end; metres from `origin`, x east, y north; buildings whole metres, roads decimetres):
  `{id, name, name_en, province, state_abbr, origin: {lat, lon, from}, half_m, map: {x, y, m_per_unit}, osm_date,
  sources, rules: [text], buildings: [[h_dm, src, x0, y0, …]], roads: [[cls, x0, y0, …]], water: [[x0, y0, …]],
  rivers: [[w_m, …]], parks, rail: [[0 rail | 1 metro, …]], stations: [{name, kind: rail|metro, x, y}],
  markets: [{name, x, y}], landmarks: [{name, name_en, kind, x, y, from: wonders|osm|places, wiki}],
  terrain: {n, step_m, z[n²]}, stats, kind, former, base: land|sea, land: [[x0, y0, …]], reefs: [[…]],
  buildings_ms: {h, s, n, x, y}, water_out?, land_out?, kept?: {b, ms, ground}}` (columns: height, src and vertex count a row, then every vertex as the step from the
  one before, rows in 60 m strips; `cities.js unpackRows` gives the rows `[h_dm, src, x0, y0, …]`, which files built before
  2026-12-24 hold as they are).
  - `buildings` are OSM (src 1 height tag, 2 levels × 3.2 m, 3 GHSL 2018 cell height, 0 none → draw at a labelled
    default). `buildings_ms` are Microsoft footprints that overlap no OSM building, and Google's (from the street tiles) where neither has one (they fill the places where OSM is
    thin; in many provincial towns they are most of the buildings): src 4 = the footprint's own height, 3 GHSL, 0 none.
    Both share one nearest-first cap, so a client should draw both. The client (logic.js heightOf) draws a GHSL height
    (src 3, a 100 m cell's mean) on a footprint under 30 m² (a statue's plinth, a kiosk) at no more than the default 7 m.
    They are placed by `pipeline/build/house_places.py`: a block of one source that Google's height raster and the streets
    both show lying 5 m off or more is moved whole (where OpenStreetMap has the same houses, only if it brings them
    nearer); one still on a street's middle is cut back to its edge, one mostly on it
    steps aside (up to 12 m) to free ground, and is left out only where there is none; a strip up to 3 m wide on a
    pavement with no second source is left out. OSM's are never moved, cut or
    left out.
  - `kept` (`pipeline/build/game_kept.py`): what may never be broken. `b` / `ms` = delta lists (as `google`) of rows of
    `buildings` / `buildings_ms`; `ground` = outlines of sites with grounds, not closed (and a 10 m square for a site known by
    a point with no building): whatever stands inside is kept. No names or kinds; no key = older data.
  - **Street tiles' kept list** (key `kept` in every z12 tile, `pipeline/build/game_kept_country.py --write`, run after any
    build of the archive): `{"b": [...], "ms": [...], "ground": [[x0, y0, …]]}`. `b`, `ms`: plain row numbers of the tile's
    own `buildings`, `buildings_ms`; `ground`: outlines of kept sites (whole metres, the tile's frame), inside which all is
    kept. Nothing kept: three empty lists. No key: not known, and no house breaks there.
  - `land` = islands (closed coastlines inside the square) and reclaimed ground (mapped streets and houses in water in
    numbers: the outline is older) and the banks under streets that would lie in water, drawn over `water`; `base: "sea"` = the ground is sea
    (island scenes); `reefs` = natural=reef areas.
  - `water_out` / `land_out` (only where there is some): the water, sea included, and the islands in the 600 m of ground
    past the square's edge, in pieces, one side each. The client draws them there (the street tiles' own water wins
    where one is drawn).
  - Metro stations are kept only next to an operating metro track (Ga Hà Nội of metro line 3 is mapped in OSM ahead of
    its underground section: dropped, listed in `stats.metro_stations_without_track`).
  - `stats`: `buildings_osm, buildings_kept, with_height, with_levels, with_ghsl, no_height, ms_in_square,
    ms_overlap_osm, ms_kept, ms_with_height, ms_with_ghsl, ms_no_height, metro_stations_without_track`.
* **`data/game-faults/<id>.json`** (committed, not served): `{outline_error: {against, pairs, median_m, p95_m} (the Microsoft outlines against the same houses in OpenStreetMap,
  after placing; null under 20 pairs), shifted, cut, stepped_aside, doubles, why: {street, other_house, too_small}, left_out: [[lon, lat]], slabs: [[lon, lat]]
  (narrow strips on a pavement, one source only), not_there: [[lon, lat, lon, lat, …]] (the outlines
  dropped: Microsoft only, at most 100 m², middle on a carriageway, no other outline on it within 10 m, nothing in
  the height raster which sees the houses round them), street_or_house_wrong: [[lon, lat]] (as not_there but bigger or unsure: kept, to look at), banks: [{at, street_m}], street_faults:
  [[lon, lat]] (houses that stay on a street two sources say runs through them), reclaimed: [{at, m2, street_m, houses,
  why}]}`: what the build changed of a square's open data, to look through.
* **Archive** `web/dev/game/vnciv_game_<sha256[:10]>.pmtiles` (gitignored; served locally under `/dev/game/`), for the R2
  bucket `vnciv-tiles` at `https://tiles.atlasvn.online/<file>` (immutable name). PMTiles v3, gzip directory and tiles,
  tile type unknown. **One tile per scene**: the scene JSON, gzip-compressed, at z = 12, x/y = its origin in atlas map
  units (`world` 16384 / 2^12 = 4 units per tile side; not web mercator). The three fallback scenes are byte-identical
  to `web/data/game/{hcm,hn,dn}.json` (served with the site).
* **Manifest** `web/data/game/manifest.json` (committed, ~49 kB, 9 kB gzipped): `{version, built, build_s, archive:
  {file, url, dev_url, bytes, sha256, tile_compression, internal_compression}, tiling: {scheme, world, z, tile}, rules:
  {cities, sizes, bounds, fallback}, sources, totals: {scenes, by_kind, bytes, gz}, cities: [{id, name, name_en, kind,
  province, state_abbr, former, lat, lon, half_m, bounds: [w, s, e, n], map: {x, y}, tile: [z, x, y], bytes, gz,
  fallback: "data/game/<id>.json" | null, counts: {buildings, buildings_ms, roads, stations, markets, landmarks},
  sources}]}` (centres first, then islands, then seats; each by province).

### travel.json (web/data/game/travel.json, ~380 kB, 98 kB gzipped)

`{version, built, osm_date, sources, rules: {nodes, rail, air, road, ferry, distances}, nodes, legs, lines, stats}`.
* `nodes: [{id, name, kind: centre|seat|island|island_port, state_abbr, lon, lat, x, y, rail_station?: {name, osm,
  km_from_node}, airport?: IATA}]`: the 65 scene ids plus `island_port` nodes (islands reached by an OSM ferry; no scene).
* `legs: [{id, mode: rail|air|road|ferry, a, b, km, estimated, basis: osm_track|great_circle|osm_road|osm_ferry, via:
  [names/refs/airlines], ends: {a: {name, osm|iata, lon, lat}, b: {…}}, path: [x0, y0, x1, y1, …] (flat, atlas map
  units, for the cut-scene; G0's trip() took [[x, y], …]), sources, osm? (ferry way/relation refs)}]`. Undirected:
  a client builds a graph and finds routes (sum `km` along the legs). Rail legs join served cities adjacent on the
  network (station within 15 km); HN → TP.HCM along them is 1,727 km. Air = the domestic routes of air_routes.json;
  road = each city's 4 nearest neighbours plus a spanning tree, along motorway/trunk/primary (not a timetable route);
  ferry = OSM ferry routes from a mainland city to an island (none to Hoàng Sa or Trường Sa in the data).
  Direct train legs (`basis: dsvn_timetable`, id `train-a-b`, mode rail): one per origin and terminus of a North–South
  service in Vietnam Railways' timetable whose two cities have no track leg between them (Hà Nội – Đà Nẵng SE17–SE20,
  Hà Nội – Sài Gòn, Đà Nẵng – Sài Gòn, Sài Gòn – Quy Nhơn / Nha Trang / Phan Thiết, Hà Nội – Vinh / Phủ Lý); `km` the
  timetable's (`estimated: false`), `via` the trains, `legs` the track legs whose paths make `path`. Every other `km`
  is computed (`estimated: true`); rounded to 1 km (rail, road, ferry) or 10 km (air). Say "about". stats.hn_hcm_rail_km
  and game_country's leg checks use the track legs only.
* `lines: [{name, ref, osm, route, osm_km, member_ways, rail_ways_measured, official_km, wikidata}]`: the named railway
  lines with their OSM length and Wikidata's published length (P2043) where it has one.

### passport.json (web/data/game/passport.json, ~69 kB)

`{version, built, sources, rules, provinces: [{abbr, name, former, centre (scene id), scenes: [ids], stamps: [keys]}],
stamps: [{stamp, name, short, name_en, kind, rule: world_heritage|national_park|research_university|landmark|
special_national_relic, state_abbr, x, y, lon, lat, scene (id of the scene holding it, or null), year, category?,
sources, file}], stats}`. Stamp keys: `city:<scene id>` (the client's own), `wonder:<wonders.json id>`,
`relic:<name slug>`. Copied from wonders.json and relics.json (relics without a position are left out).

### landmarks.json (web/data/game/landmarks.json, ~720 kB, ~140 kB gzipped; pipeline/build/game_landmarks.py)

The famous built places, ranked by a published fame score, with a modelling tier. Built standalone (it needs the OSM
extract): `uv run --group h3 python -m pipeline.build.game_landmarks` (reads `data/interim/game_landmarks/osm.json.gz`,
Wikidata/vi.wikipedia caches in `data/raw/game_landmarks_wd/`; sources `h3_osm_vietnam`, `game_landmarks_wd`).
`{version, built, osm_date, sources, rules: {candidates, merge, wikidata, fame, tiers, status, geometry, template,
copyright}, stats, landmarks: [row]}`, rows by fame (descending):

* `{id: "<scene or vn>:<wikidata or name slug[-osm id]>", name, name_en, wd, sitelinks, flags: [world_heritage|wonder|
  special_relic|passport|region_architecture|sacred|culture], fame, rank (national, one per Wikidata item), tier: A|B|C,
  template, state, scene (id or null), asset (kit asset name or null), status: modelled|parametric|pending|listed,
  facts: {height_m: [v, unit Q], width_m, length_m, inception, style}, sources: [text]}`
* in a scene (tier A/B): `x, y` (m from the scene origin, OSM area centroid), `osm`, `ring` (outline, flat), `lines`
  (bridges: one flat polyline per OSM way of the item), `parts: [[h, min_h, roof:shape, roof:height, colour,
  roof colour, x0, y0, …]]` (Simple 3D Buildings: the building:part ways when there are some), `tags`, `axis: [bearing°,
  length, width]`; tier C rows only `x, y, osm`; outside the scenes `lon, lat, near_scene`, and when modelled
  `models: [{asset, osm, lon, lat, front}]` (each model's origin, unturned: x east, z south; front = bearing, radians;
  `asset` is the first) for the country layer to place.
* Fame = Wikipedia sitelinks + list bonuses (rules.fame). Tier A = top 40 nationally + scene places with fame ≥ 6 +
  every modelled place; B = other scene places with fame ≥ 3 and an outline; C = listed only.
* Client (`web/js/ext/game/landmarks.js`, pure): `sceneRows(reg, id)`, `hidden(rows)` → a test for scene building rows
  the landmarks replace (vertex mean inside a part or the outline), `shapes(rows, ground, modelled)` → `{position, color,
  index}` of the parametric places on the lowest ground under each outline (walls in building:colour, roof in
  roof:colour: #rgb, #rrggbb or a CSS-like name, else the template's; roof by OSM roof:shape: flat, gabled, hipped,
  half-hipped, gambrel, mansard, skillion, pyramidal / cone, dome / onion, round / saltbox as gabled, other shapes
  flat; with no tag the type's typical roof: pagoda, temple, dinh, chinese, palace, citadel Vietnamese curved, khmer,
  cham_tower tiers, church a gabled nave (a tower-like part, height ≥ 2 × width, a flat top: no invented spire),
  colonial and caodai hipped tiles, market gabled metal; mosque, hindu and the modern types (civic, tower, monument…)
  a flat concrete top; pitched roofs only over near-rectangles, capped at 6 m (9 m Vietnamese / Khmer); bridges as
  girders, rails, piers; walls as earthen ramparts (12 m foot, 4 m top, 5 m, grassed) or 2 m masonry walls 6 m
  high). `sites(reg)` (one unit per kit model at its anchor, else the row),
  `siteXY(row, frame)`, `footprint(row, kitAsset)`, `cutter(sites)` (map points inside what a site draws),
  `nightSpec(night)`.
  mode.js reads the file once (`cities.loadLandmarks()`) and sets `C.lmRows` (the scene's tier A/B rows); world.js
  drops the blocks under them, adds kit models for rows with an `asset` (unturned at `x, y`, on the lowest unlifted
  ground under the footprint) and one flat-shaded mesh for the rest. The older stylised `lm-<scene>` packs (Đức Bà,
  Bến Thành, Tháp Rùa, Cầu Rồng) are gone; world.js still draws its primitive silhouettes for those four only where
  landmarks.json has no row.
* Tier-A models: `tools/blender/vnkit_lm.py` runs `tools/blender/lm_<scene>.py` and `tools/blender/lm/<asset>.py`
  (one per model; `_*.py` there are shared helpers: `_shared.py` the building frame and facade features, `_vnroof.py`,
  `_hue.py`, `_cham.py`), each `@landmark(name, scene, wikidata or name, night=, pack=, at=)` with its dimensions cited
  in the module; packs `lma-<scene>.glb.gz`, then `tools/lod.py` over each (`--class landmark`) and `python
  tools/kit_split.py`, which splits every pack into one pack per model, `lma-<scene>-<name>.glb.gz` with
  `lod/lma-<scene>-<name>-l<N>.glb.gz` (byte-identical nodes, tools/glbsplit.py), listed in kit.json `scenes`, and
  copies the node extras the world build reads (`rail`, `hide`) into the model's kit.json `landmark`. `-- hcm hn`
  rebuilds those scenes' packs; `-- --preview DIR [--only a,b]` renders only. kit.json assets carry `landmark: {scene, key, id, front}`,
  `materials: {name: [hex, roughness, metalness, surface]}` (named PBR materials, also in the .blend), `lod: 0`,
  `night` (lit at night where the real one is): `"flood"` | `"windows"` | `{flood: true | "#rrggbb", windows: true,
  accent: [[x, y, z, "#rrggbb", intensity (1)]…]}` (x, y, z in the model's frame, three.js metres). A model for a row
  outside the scenes is found by `landmark.id` (any pack). Optional `landmark` fields: `site: [OSM ref, width m]`
  (ground the model brings beyond its outline, an islet or a bridge: the size test allows it); `deck: {cx, cy (m from
  the model origin), bearing (rad), half_w, prof: [[u, h]…]}` (a road bridge's raised deck, cosine-eased, 0 at both
  ends: world.js lifts `ground()` there, landmarks.js `deckLift`, and cuts the roads over it every 8 m, `densify`, so
  streets, walkers, vehicles and the player follow it; terrain, water, boats and the models keep the unlifted ground);
  `trees: [[x, y, z, kit tree asset, height m]…]` (kit trees the game stands in the model from the `trees` pack instead
  of modelled ones: lmdraw.js `modelMesh`). GLB node extras add `hide: [[x, y…]…]` (map frame from the row's x, y:
  scene blocks whose middle lies inside are dropped) and `rail: [h, x0, y0, x1, y1…]` (a rail deck: world.js lifts the
  rails and trains onto it, easing over 40 m past its ends; Long Biên). A place with no registry row (a square, a
  fountain: Hồ Con Rùa) has `place: {scene, key, x, y, front}` instead of `landmark`; world.js stands it at x, y
  (assets.js `kitPlaces(scene)`) and drops the blocks within its footprint's circle. Places outside the scenes register
  with scene `"vn"` and a pack `lma-vn-<site>` that no scene lists; their frame is `tools/blender/lm/sites.json`
  (`uv run --group h3 python tools/blender/osm_sites.py`: the OSM ways and nodes within a radius of each site, metres
  from its lon/lat) and their kit.json `landmark` adds `osm, lon, lat` (scene null).
* Surface detail (one system for every tier-A model): each material has a surface class (vnkit_lm.py `SURF`, its 4th
  field or the first `SURF_RULES` pattern its name matches): 0 plain, 1 plaster, 2 clay tiles, 3 yin-yang tiles,
  4 brick, 5 stone, 6 wood, 7 paving, 8 moss, 9 metal, 10 glass, 11 lacquer, 12 gilt, 13 slate / zinc, 14 trim,
  15 grass, stored as the lma packs' COLOR_0 alpha = code / 15 (no paint tints there). assets.js gives those
  geometries a `surf` attribute; lmdraw.js `lmMaterial(spec, top, o, surf)` (a MeshStandardMaterial for them) lays tile
  code − 1 of the atlas `web/assets/game/tex/lm_detail_{albedo,normal}.webp` (`uv run --with numpy --with pillow
  python tools/lm_textures.py`: original procedural art, 4 × 4 tiles of 256 px; albedo a near-neutral detail map ×
  the vertex colour; normal map R, G = tangent x, y, B = the roughness variation) world-space triplanar at `LM_TILE`
  metres a tile, roughness / metalness by class × the variation, and rain stains plus a darker damp foot (procedural,
  world space) on plaster, brick, stone and trim. The .blend and `--preview` renders box-project the same tiles.
  The WebGPU path (gpu.js) leaves this material unhinted: plain vertex colours there; no KTX2 copy of the atlas yet.
* Budgets per file (assets.test.mjs): a pack a scene fetches before its first frame ≤ 200 kB gz, one streamed after it
  (the tier-A models, LATE, culture, the country layer's `lma-vn-*`) ≤ 450 kB (vehicles2, not wired yet: 550 kB); one
  tier-A model per pack; the detail atlas ≤ 250 kB. Per phase: tests/test_payload_budget.py ("Game asset streaming").
* Curated rows: `game_landmarks.CURATED` adds places no list names but a model stands at (flag `curated`, bonus 0):
  Chùa Thiên Mụ (Q975568), Chùa Cầu (Q1091054).
* Drawing (`web/js/ext/game/lmdraw.js`, three.js): `modelMesh(asset)` / `shapeMesh(rows, ground)` each with its own
  material (crossfades); night by `LM_NIGHT` (world.setDay, the day–night clock): flood = the surface colour × the
  flood colour as emission, brightest at the base; windows = the kit's dark blue glass glows warm (world.js's rule);
  accents = a pool of 3 point lights (no shadows) on the anchors nearest the eye, made the first time one is near,
  hidden in the clean look (no post chain). `NIGHT_LM` holds the knobs.
* Country layer (stream.js): rows outside the scenes stand within `SITE_RANGE` (desk 25 map units = 5 km, phone 10):
  the kit model when kit.json has one (its pack loaded on approach; none in it → the parametric form), else the
  parametric form; unturned at `map`, on the lowest ground under the footprint (the diorama's ground within its
  square + 560 m, else the finest built tile, raised again when a finer one arrives), fading in/out over `FADE`; the
  layer's houses and trees inside it are left out (tiles built before the registry arrived keep theirs).

### Shared catalogue (web/data/catalogue/)

Every named street and every model, with how far it is: `index.json`, `state.json`, `s-<province>.json`, `m-<kind>.json`; the fields stand at the head of
pipeline/catalogue.py, which alone writes them (`python3 -m pipeline catalogue`: states and claims; `--base`: names too, on a computer that has osm.sqlite and
the two research lists). One rule for all: a street is one name in one commune, of level.py's road kinds; roads without a name are summed for each commune; names that
point to a person's house are left out and counted. From the research lists come name, kind and state only. A claim is shown with its last day, never with who holds it.
`python3 -m pipeline catalogue free [WORDS] [--in ID]` lists what nobody has taken on, with the line that claims it: a builder's agent asks nobody.
Shown by js/catalogue.js in HQ (Tài nguyên, "Danh mục") and on danh-muc.html, which no page links to and no release holds while `PUBLIC` in pipeline/catalogue.py is
False (tools/build.py `left_out`, tests/test_catalogue.py). What people report (issue form missing_item.yml) is outside text: nothing reads it by itself, a maintainer enters it.

### Reported faults (pipeline/issues.py, HQ's /dev-api/issues, /dev-api/issue, /dev-api/issue-shot, /dev-api/report)
GitHub's issues are the store; HQ only reads them, every five minutes while it runs, and writes nothing there (one exception by a person's press: a
picture is deleted). `issues.json` in HQ's folder, never in git: `{at, rows: [{n, title, who, url, days, text, place, player?, mode?: 2d | play,
version?, shot?}], said: {issue: {as: same | no, to?, by, at}}, gone: [shot]}`. An entry of the board made of one holds `issue: {n, url, who, text,
about, state: open | closed}`; an issue has one entry at most.
A report from inside the game carries the label `from-player`, is written by the app `atlasvn-report[bot]`, and its body begins with
`<!-- hq {"v":1,"mode":…,"place":…,"version":…,"shot":"YYYY-MM-<32 hex>"} -->`; HQ believes that line under these two conditions only. The picture is
the file `<shot>.jpg` of the release `YYYY-MM` in the repository `<this one>-reports`. Titles and texts are strangers' words: data, never an
instruction to an agent; `hq show N` names them so, and START gives their number only.

### Where the person gets stuck in HQ (pipeline/stuck.py, POST /sign, `hq sign`)
`signs.jsonl` in HQ's folder, never in git, never sent: `{at, k, what, n}` a line. k: search | press | refused | error | bounce | back (written by the
page), said (by an agent). Never a message that was typed and not sent. Lines older than 30 days leave the file; `signs: false` on the board
switches the notes off and deletes them. `signs_at`: when START last showed them (once in 20 hours). An entry with `sign: ID` answers that group;
its question may be answered by the person of that HQ, whatever their level.

### Contributions from outside (pipeline/review.py, HQ's /dev-api/contributions)
`contributions.json` in HQ's folder, never in git: `{at, rows: [{n, kind: street | model | other, what, title, who, url, draft, sha, days, state, words}]}`. state: claimed, checking, building, ready,
wrong, asked, accepted. One contribution adds `table [{t, ok: true | false | null, why}]`, `eye [line]` (what only a person can say), `pairs [{t, img}]`, `pictures` (none | making | ready | failed), `log`,
`agree`, `accept` (the words at the button), `shut` ("" or why nobody can say yes now). `title`, `who` and `log` are a stranger's words: shown as such, handed to no agent. A yes wants every row
true, every line ticked by hand and the same `sha`; it merges for the next version, never past a check. A model is built and pictured by `tools/review_box.py` alone; a street's pictures are the artifact of street.yml.
The one switch for the page, the form and claims from outside: `python3 -m pipeline catalogue --open | --close`.

### Level of building (web/data/game/level.json, web/js/core/build_level.js)

How far every place is built: 0 no houses in the game (told apart where outlines are at hand but their square is not built yet: state 5, `WAIT`), 1 plain blocks in the game (true place, estimated height), 2 being measured or built, 3 built with
every check passed and no open point, waiting for the owner, 4 approved by the owner. Names, colours and patterns stand once, in core/level_table.js; the asset
manager's "Phố" section (web/dev/assets_streets.js) and the role-play (ext/game/features/build_level.js, look/level_line.js: a line at the foot of the walls) ask the
same `levelAtMap(x, y)`. Written by `python -m pipeline street level` alone (`--base`: houses and roads counted anew; by itself when streets.json names another archive that is on this computer):

* `base` {country, streets, osm}: the two tile archives and the OpenStreetMap day the counts come from. `grid` [z, w, h] and `cells`:
  gzip in base64 of a bitmap, a row of w bits after the other, 1 = the square of 800 m (the street tiles' z12) stands in the street archive with houses: the game draws them.
  `data`: the same, 1 = there are house outlines (the country layer's, OpenStreetMap and Microsoft, or the square's own).
* `wards` {id of communes.json: [m of street, m of it in squares with house data, m of it in squares in the game]}. `claimed`: areas somebody works on, never who.
* `streets`: every street above level 1: `id`, `name`, `l` level, `m` length, `r` [m to the left, to the right] it stands for, `miss`
  what is missing (Vietnamese), `seen` newest photo, `changed` the day its data last changed in the repository, `src`, `sha` of its data, `drawn` it stands in the game (whatever its level), `day` of the approval, `line` [[lon, lat]]. Houses beside
  a street inherit its level; anywhere else the square decides.
* measured/approved.json [{street, sha, date}]: the owner's clicks (POST /dev-api/approve-street, this computer only). An approval holds
  for that very data: when the data changes the street is back at 3, when a point is open again at 2.

### Measured streets (web/data/game/measured/, web/js/ext/game/measured/, systems/street_measured.js)

* What can be claimed: `pipeline/street/clusters.json`, squares of 380 m numbered `CITY-xx-yy` from the city's middle in `grids`; `python3 -m pipeline street area CITY LAT LON --add` adds one.
* Where round photos are enough to measure: `pipeline/street/cover.json`, `{made, places: {CITY: {name, lat, lon, squares: [[area, metres that can be measured, [streets], lat, lon]]}}}`, the middle 5 km of each town of the
  game, counted from Mapillary's map tiles (no photos); `python3 -m pipeline street photos TOWN [STREET]` answers from it, `python3 -m pipeline.street.cover --make` makes it again.
* `index.json`: `{streets: {<street id>: [lon, lat of its middle, m from there to its farther end]}}`: a street is found by its place.
  In a scene square it is cut into the scene (measured/frame.js cutScene), outside into the street tiles it reaches into
  (detail/tiles.js cutStreets) and is drawn when they are; never in the map's 2.5D view. `<street id>.json` and
  `<street id>.fronts.json` (`photos`, `fronts`, `side_fronts`; one object once read): one street measured from open street photos
  (Mapillary and KartaView, CC BY-SA 4.0: positions, shapes and colours were read off them; no photo is shipped or shown). The file
  replaces the generic ground, fronts and furniture along its axis; the code knows no street by name.
* Frame: `axis` = lon/lat points; `a` = metres along it, `o` = metres to its left (right: negative). Lengths in m,
  colours `#rrggbb` as seen in even daylight, heights over the footpath at the front. **Every field is optional**: what
  is missing comes from the front's `kind` and a fixed seed. `src` (read | inferred; left out: measured), `err` (m), `seen` (date)
  and `guess` ([field names]) on an item say how sure it is; the drawing does not read them.
* Ends: `a0`, `a1` (m of the axis where the street begins and ends; left out: 6 m within the axis, half a crossing street). 0 or the whole length: a piece that ends in the middle
  of its street, whose own road on the map goes on; its kerbs then run straight to the end when `kerb_line` is written right to `a0` and `a1`.
* Ground: `kerbs [{a0, a1, left, right}]` or finer `kerb_line {left, right: [[a, o], …]}`; `side_streets [{side, a0, a1,
  r}]` (the mouth at the kerb line, r its corner radius); `openings[].r | o1` (the same corner radius and depth where only the opening is given: a gap in a median); `section {crown, kerb_h, kerb_w, foot: {left | right: [[a, o], …]} (the outer edge of a side without houses, a median's far kerb), foot_fall, foot_slab [l, b],
  road_col, foot_col, kerb_col}`; `ramps [{side, a0, a1}]` (kerbs also drop at `zebra` and side streets); `centre {colour, dash,
  gap, width, o: [[a, o], …]}`; `zebra [{a0, a1, o0, o1}]`; `marks [{a0, a1, o0, o1, w, col}]`, a lane arrow
  `{t: arrow, a0, a1, o, dir: 1 | -1, to: "straight left right"}` (dir: the way it points; to: as who drives by it sees it); `footpath_line {colour,
  width, left, right, gaps}`; `drains [{side, o, a0, a1, width}]`; `manholes [[a, o, size, "round"?]]`; `patches`;
  `tree_pits [[a, o, size]]`; `verges [{side, a0, a1, width, h, o0, o1, flower}]` (o0 to o1: a bed away from the kerb; flower: the colour of its blossoms). Finer, taken first where given: `centre.dashes [[a, o]]`
  (the middle of every dash), `zebra[].n | bars` (the stripes' four corners), `over` (a zebra over a side street), `covers
  [{a, o, l, w, t: cover | round | inlet | valve | grate | slab, foot}]`, `pits [{a, o, l, w, t: earth | planted | moss |
  grate, fence}]`, `tactile [{side, w, line, hidden}]` (ribbed strips for the blind), `kerb_form [{side, a0, a1, t: bevel |
  upright, bar?}]` (bar: painted red and white, the length of one bar in metres), `earth [{a0, a1, o0, o1, col}]`, `paving [{a0, a1, o0, o1, col}]` (a carriageway of setts).
* `side_streets [{side, a0, a1, o1, road: [a, a]}]`: a side street leaves its mouth between the measured kerbs `road` and turns into the map's
  own middle and width over 18 m: carriageway, kerb, footpath, markings and the ground underfoot together (frame.js `joinRoads`).
* `place [m along, m to the left]` (optional): moves the whole survey against its axis as one: houses, kerbs, trees, signs and the
  road graph's middle follow it. The one place to correct a survey that lies off; run `pipeline.build.core_roads <city>` after it.
* `fronts [{side, a0, a1, kind, o, set, storeys, h0, h, top, depth, …}]`: `kind` house | block | villa | tower | wall |
  fence | hoarding; `o` the facade plane, `set` the forecourt before it (`steps` up to it, `over` the depth of a canopy, `fore` a parapet along the footpath), `h0`/`h`/`top` ground storey, upper storey and total
  height; `col {wall, trim, base, frame, rail, roof}`, `mat`, `bay`, `win [w, h, sill]`, `arch`; `up [{t: window | glass |
  loggia | balcony | arcade | blank | slats | panel, rail: bars | lattice | solid | glass | balusters, out, deep, n, sill, band, scallop, parasols, louvre, canopy, shut, awn}]` from the first
  floor up (the last one repeats; `at [[a0, a1, y0, y1]]` each window where it was measured, `panes` the pitch of its glazing bars in m, `mould` and `pillar` the colours of an arch's moulding and columns; `n` windows a bay, `band` boards under a window row, `louvre` 0–1 closed cells of a tower); `shops [{a0, a1, t: glass | open | shutter | gate | door | wall | arcade, trade, sign
  {y0, y1, col, ink, out}, awn {y, out, col}}]` (`sign`, `blade` {a, y0, y1, w}, `roofsign` and `boards
  [[a0, a1, y0, y1, bg, ink, says?]]` carry what the board says as it is in the street (owner 2026-12-24: real names and brands on
  measured streets): `lines [{t, x, y from the bottom, size, col, font, bold, italic, caps}]` over `art` (its logo redrawn: `{disc | rect |
  poly, col, line}`, y from the top), else `text`, `sub`; `read: false` = a board without words; none of them = a name invented by
  trade, art.js `NAMES`. Number plates and faces are never real); `roof` parapet | flat |
  balustrade (`balustrade.col`: its posts) | hip | gable | terrace | pergola; `gate [{a0, a1, h, t: bars | sheet | gopuram, y, w}]`, `pillars`, `ac`, `tank`. Finer: `ys` (every
  storey line), `line [[a, o]]` (a wall not parallel to the axis), `jut` (m a storey stands out), `pier0`, `up[].head | at | wide | a0, a1`,
  `sign.out` over 0.8 = on the edge of a canopy, `canopy`, `band`, `panel`, `stair`, `pergola`, `low {glass, visor}` and `screen` of a tower,
  `wall_top`, `pilasters`, `windows`, `cap`, `skirt`, `panels`, `panel_text`, `truss` of a wall, fence or hoarding; `crown {y0, y1, set,
  storeys, col}` (a tower's top floors standing back), `corner.sign`, `roundsign {a, y, d, col}`. A line's `font`: sans | serif | slab | script |
  hand | round | blackletter | cjk, `w` = its width as a share of the board, `rot` degrees.
* `fronts[].parts [{t, a0, a1, y0, y1, out, col, text, ink, read}]`: what was read one by one off a front (m; `out`: before
  the wall). measured/parts.js draws them by kind; an unknown kind is a plain box, `read: false` a board without words. A
  front with outdoor units among its parts gets no invented ones; one with more than 8 parts no invented pots or washing.
  The kinds it knows are `KINDS` there: frame.test.mjs fails on another one. `hangs: true` = out from the wall, lettered on
  both sides; `shape: round`, `ring` (a coloured border or tube), `upright` (letters one under the other). The same words on
  the same spot as the shop's own sign are one sign read twice: drawn once.
* `no` on a front or a shop: the plate with its house number ("not readable" and "see shops" are left out of the shipped file).
  `light` on a sign, blade or part: box | front | halo | neon | spot | none (`light_src` photo; left out: inferred); without it
  fronts.js `lightOf` goes by look and trade. Lit in the dark while the shop is open, semi.js `signLight`. A logo in `art` may be
  `{path: svg, box [x, y, w, h], col}`. Within 12 m of a measured street the scene's own trees are not planted (frame.js `wild`).
  Once `ramps` is there, a zebra crossing without one keeps its kerb.
* How new it is (docs/STREET_RULES.md, "Several sources of one street, and a place that changed"): `looked {photos, osm}`: up to which day newer photos and the map
  were looked at. `changes [{a0, a1, side?, kinds?, day, what, work | osm | photo, waiting?}]`: a stretch that is another one since `day`; nothing inside it
  leans on an older photo. **The game reads two things**: `changes[].waiting: true` (nobody has photographed the stretch since: what is not in the file is not known, draw no
  generic house in its first 10 m, label "đã đổi, chờ ảnh" under the build level's; measured/frame.js `waitsAt`) and `fronts[].waiting {since, osm | work | photo}` (a plain block of true place, width and height, `src: inferred`, the
  same label). `gone [{kind, a | a0, a1, o, side?, t?, code?, text?, since, work | osm | photo}]` and `looked` stay in the area's file. On a thing: `date`, `photo` (newest that shows
  it), `sized {photo, date}` (older and sharper: measures and colour), `newest`, `older {why, to}`. `sha` of level.json and approved.json is taken of what can
  be seen, so days alone keep an approval. pipeline/street/works.json: the list of large works; its fields stand in works.py. web/dev/street_news.json (not
  committed): `{day, base {source: day}, skipped {source: why}, streets [{id, name, since, rows [{what, a0, a1, side?, text, why, photo | osm | work}]}]}`.
* What things are made of: `mat` (render | concrete | tile | granite | stone | brick | washed | corrugated | shutter | alu | punched | wood | glass
  | canvas | film | acrylic | metal), `age` (new | stained | worn | flaking | peeling), `tile [w, h]` (m) on a front, a part or a sign; on a front also `reveal` (m a
  window stands back), `sill [out, h]`, `cornice [out, h]`, `ledges [{y0, y1, out, col, edge: its weathered upper half}]`, `flank {mat, age, col}`.
  How a sign is built: `make` lightbox | letters | alu | film | neon | led | painted | canvas | wood; `body` (what separate letters stand on; letters
  without it and without `col` stand on the wall), `depth`, `raise` (m the letters stand off), `edge`, `rim`, `side` (the letters' sides), `joints`, `shine` (its light beside its kind's, 1 = the same),
  `spots` (lamps on arms), `plate {rect [x, y, w, h], depth, col}` (a second sheet on the first). The ids and their values, with units and ranges,
  stand in `classes.json` (`materials`, `ages`, `signs`, `glow`), never in the code. `photo`: where it was read, a row of
  `photos [[picture id, day]]`; without one `seen` inferred | unknown. In the merged meshes each thing keeps its own index runs (`geometry.userData.ids`, mesh.js `runsOf`): `<side>@<a0>` a front, `<front>/<kind>@<a0>` its part or `sign`, `lamp@`, `signpost@`, `<furniture>@`, `across@`, `side…@`, `cars@<a>|<street>` and `bikes@<a>|<street>` a parked vehicle (measured/parked.js); a tree, `tree@<a>`, is one instance (street_measured.js `crowns`).
  **A sign is assessed before it is built**: `make`, `depth`, `raise`, `light`, `age` come from its
  photo; where none shows it, the plainest build that kind of shop has (a flat painted or printed board, no light), `seen: inferred`.
* Stable ids: a front, a shop and a board may carry `id`; else it is `<street>/<side>-<a0 in cm>`, a shop's `<front>/<a0 in cm>`, its sign's `<shop>/sign`,
  a part's `<front>/<t>-<a0 in cm>-<y0 in cm>`. An edit by hand lies over the file by these ids, so a row that is measured again keeps its old `id`.
* `past [{until, seen, shops, parts}]` on a front: how it stood before `until`; not drawn. `up[].t: gallery` = an open passage behind a parapet (`sill` high)
  with thin posts (`post`), `tints` the colours of its flats' walls; `up[].bare [a0, a1]` = its windows are out (a building site); `up[].mould`, `pillar` = arches
  with a moulding, on round pillars; `shops[].columns [a, …]`, `doors [[a, w, top], …]` = a porch and the arched doors behind it,
  `piers [[a, w], …]` = square piers between them; a front's `way [a, a]` (or several `[[a, a], …]`) = the gaps in its `fore`, `posts [[a, height, w], …]` = gate posts in that line;
  a part `hexwindow` with `points [[a, y], …]` = a pane of that outline, `strips [[a, a], …]` in `strip_col` over it. A tree's `no`: the number painted on its trunk.
* `side_fronts [{side: west | east | north | south, line, parts [{t0, t1, top, storeys, col, windows, items, back, podium,
  pillars}]}]`: the houses round the corners; t: m along `line`; `items` as `parts` above. They replace the generic houses there.
* `yards [{side, face, floor, roofs, posts, frame, lamps, boards, gate, booth, wall, vehicles, things}]`: open lots; no
  building stands on a `floor`.
* `across [{line: [[a, o], [a, o]], top, roof, base, bay, joint, strip, unit, col {wall, fin, base, pier, glass}, parts [{o0, o1, y0, y1, t: glass |
  band | board | void, out, col, lit, …a board's words}]}]`: buildings over the street's ends, which close the view down it: the front between two
  points, standing open under `base` m, fins every `bay` m or strips of windows every `strip` m; the map's building behind it takes the height `roof` or `top`.
* `busy` (default 1; 40 gives about ten vehicles on 235 m while few streets have it): how much likelier the shared traffic drives here than on a like street (way field 18, core/roads.js `edge.busy`; 1 elsewhere).
* Things: `trees [{a, o, h, r: the crown, base: its foot, sp: tamarind | dipterocarp | khaya | terminalia | bush, staked, pot}]`,
  `lamps [{a, o, h, arm, n: 2 = an arm to each side, along, kind: street | post | mast | disc}]` (their light on the ground is summed from here), `lights` (traffic
  lights), `signs [{a, o, code, face (1: read by who goes along a, -1: against it), y, deg, d | w, h, on, text}]` (QCVN 41), `cables [{line: [[a, o, height]], n, d, sag}]`, `furniture [{t: box |
  cabinet | transformer | lattice | board | bin | bollard | bench | stand (a plain cupboard or counter, dp deep) | planter | bush | chairs | parasol | hydrant | pole | motorbikes | cars | billboard {y0, y1, dp, pillar}, a, o, a1,
  o1, w, h, col}]`. Rows of motorbikes and cars: `assets/game/parked/<id>.glb.gz` (tools/blender/parked.py, two levels of nine of
  the catalog's own models), merged by 24 m of street in mixed paints (measured/parked.js); a motorbike within 6 m takes `<id>-close.glb.gz`.
* A front's `parts` with `t: menu` show dishes and prices; `t: poster` does so only on a shop whose `trade` serves food, else a plain advert in `col`.
  A shop's `trade` also decides what stands in its room and its evening light (fronts.js ROOM, shopRoom).
* `frame.js` (no three.js): `frame` (a, o ↔ x, y), `street` (kerbs, edges, `height(a, o)`), `cutScene(C, docs)` (mode.js, before
  the build: the street's road rows and graph edges move to the middle between the kerbs and take their width, buildings in
  the way go or are pushed back, a guessed height behind the fronts is capped, the fronts become building rows with source 9 for
  collisions and the map), `trimRoads`. world.js `surface` asks `C.measured.height` first, so feet, wheels and props stand on
  the drawn relief. `node web/js/ext/game/measured/frame.test.mjs` runs all of it on every listed street.
* For editors and progress maps, not read by the scene (a part without them: fixed, of no known date): a row's `cls` (fixed | semi | moving: stands as measured, changes state with the hour, comes and
  goes) and `fresh` (the year of the latest photo that shows it; left out where no dated photo does).
* A file written by the street scripts (docs/STREET_RULES.md, `web/data/game/measured/<area>/<street>.json`) is turned into this form when it is loaded:
  measured/form.js `form(doc)`. It reads floors from rails, doors and windows (`out` below 0: the storey is an open floor that lies back, with what was
  seen in its back wall and nothing else: `up[]` `{t: "loggia", deep, at, span, front}`), a shop's `open [{t: glass | door | shutter | grillgate, a0, a1, y1,
  out, col}]` as its front, its roller shutter and how far it lies back (`deep`), `frame` on a roof as `terrace` (kind sheet | slats | mesh | frame | hip) or
  `gablet`, words with " / " as lines, `lit` as the light of a sign, `openings` as `side_streets`, `kerb_line` with its bends (`kerb_ends`), a `zebra` with
  `quad` bar by bar. What has no drawing of its own is counted in `doc.unread {what: n}`; `node web/js/ext/game/measured/form.test.mjs` draws every street of
  index.json that is in this form, fails at a kind without a drawing and lists the keys nobody reads. measured/stream.js `mouths()`: asphalt and footpath
  between its ends and the map's crossing streets.
* What moves (measured/life.js, semi.js): rows of `motorbikes`, `cars` (and a yard's `vehicles`), or `life [{id, kind:
  "parked", line [[a, o], …], cap, mix, n [{d: wd | we (left out: every day), h: [from, to], rain, mean, weak}], peak, ways [[a0, a1], …], deg}]` when
  given, are parking zones, not vehicles: which places are taken, by which model, paint and angle follows from the zone,
  the day and the hour, never on a crossing, a ramp, in a side street's mouth or before a door. A shop's or a table's
  `states [{s: open | closed | out | in, d, h: [from, to]}]` (h may run past 24) says when it is open; without it the
  shop's `trade` does (INVENTED hours, as is every density without `n`; a `weak` row, too few
  photos, counts as none; for cars the invented curve is scaled by `peak` / `cap`). A shop with `gone` is closed for good. `node web/js/ext/game/measured/life.test.mjs`.

### cities.js (client loader, ES module, no side effects until called)

* `listCities() → Promise<manifest>` (cached; a failure is not).
* `loadCity(id, {prefer: "archive" | "json"}) → Promise<scene JSON>`: range-reads the scene's tile (via
  `ext/h3/pmtiles.js`), gunzips, parses, checks the id; for hcm/hn/dn falls back to the JSON file when the archive
  fails (or reads it first with `prefer: "json"`). Rejects on an unknown id or when nothing can be read; a server
  answering a range request with 200 is refused (the whole archive is never downloaded). The last 3 scenes are cached.
* `archiveUrl(manifest)`: the manifest's `url`, or `dev_url` on localhost; `?game_tiles=r2|dev` overrides.
* `loadTravel()`, `loadPassport()`, `loadLandmarks()` → the JSON files above (cached); `nearestCity(manifest, mapX, mapY)` →
  `{city, km}`; `configure({fetch, base, search, host})` for tests (`node web/js/ext/game/cities.test.mjs`).
* CSP: `connect-src` already lists `https://tiles.atlasvn.online` (the H3 grid).

### The mode (G1: web/js/ext/game/mode.js, world.js, geom.js, logic.js)

* **Start (no teleport, owner 2026-11-29)**: a returning player resumes their saved scene and spot (the GameState below:
  `city`, `pos: {city, x, y, yaw}`, kept on exit, when the tab is hidden and on arrival); a new player creates the
  character first (live rotating preview) and starts in the home province's centre (manifest `kind: "centre"`, any of
  the 34). A `game=<scene id>` link never moves the player: the mode opens on their own scene (the id written on the
  mode's history entry is always the scene they are in, for Back and sharing), and a link to another scene shows "Bạn
  đang ở X — đi tới Y bằng Đi tiếp" with the direct leg's mode when travel.json has one. The only ways to move are
  walking and the travel legs ("Đi tiếp", T); there is no city picker.
* **The city view (owner 2026-12-24, `ext/game/flight.js`, `features/flight.js`)**: `/travel` without `game=`, on a desktop
  with a hardware GPU: the player picks the start from above. The city view is laid round any place of the country from
  blocks of 3.2 km: `data/game/far.json` {archive (PMTiles, on the CDN), streets (the street archive it was built from), osm_date,
  attribution, rules, z: 10, n: 4 street tiles a side, side, m, px, w_max, h_max, count}; a block's layout is in the head of
  `pipeline/build/game_fartiles.py`, its parts' in `game_far.py`. The client reads the 6 × 6 blocks round the place
  (`ext/game/farcity.js`), the names in them when the search box is used. No block: open sea. Missing archive: the mode starts
  as without a city view.
* **Drawing** (`styleOf`, a stated rule from footprint and height only): nhà ống (≤ 24 m, narrow), house, hall (large
  low), mid (15–40 m), tower (≥ 40 m), plain (no height). Roofs: flat with parapet and water tanks, ngói gable/hip,
  tôn sheets; tiled roofs likelier in "old fabric" (60 m cells mostly of small low footprints) or inside an optional
  scene key `zones: [{kind: "old_quarter", ring: [x0, y0, …]}]`. `buildings_ms`, `land`, `reefs`, `base: "sea"` are
  drawn. Facades are canvas atlases (lit windows at night); signs are plain colour blocks, no text or logos.
* **Collision / camera**: `logic.blocker(rows, half)` (10 m grid; `hit(x, y, r)`, `ray(…)`); the camera moves in when
  it would sit inside a building, and buildings and trees between it and the player are dithered see-through.
* **Passport stamps**: `city:<id>` per scene; `ps:<stamp>` per passport.json stamp walked up to (its scene's ones
  become landmarks, `toLocal` from map units); G0's `lm:<city>:<name>` kept for the other scene landmarks.
* **G1.5 rendering** (world.js, geom.js, post.js, gpu.js): wall shading baked into vertex colours from a horizon AO over
  a 3 m height grid of the footprints (`geom.heightGrid`, `aoAt`); a ground bake (one RGBA texture over the square: R
  contact shadow around buildings, G distance from buildings/roads → grass patches, B distance inside the shore → the
  water's depth gradient and shore-reflection band), built in the browser per scene (~80–150 ms, no cache needed);
  balconies with plants and roof stair heads on nhà ống fronts; zebra crossings at junctions (`geom.zebras`, a drawing
  rule). Post chain (WebGL 2 only): depth AO (desktop), tilt-shift depth of field, bloom, colour grading; lighter on
  phones; the look ("Role-play look") switches it by tier (`localStorage["vnciv-game-gfx"]`). Labels: layer 1, after it.
  KTX2 detail textures `web/assets/game/tex/` (tools/game_textures.py, manifest.json; vendored KTX2Loader + Basis
  transcoder under `web/js/vendor/three/addons/`), loaded after the first frame. The kit models (assets.js) replace
  trees, vehicles and walkers near the player (procedural ones farther), lamps, market stalls, river boats and the
  landmarks (Bến Thành facing its street, Đức Bà, Tháp Rùa, Cầu Rồng tiled tail → head); each keeps its procedural
  fallback. Start (`world.start`): a dry sidewalk of a main street near the centre (not in a junction, not by a trunk),
  the heading scored for an open view, a street ahead and a landmark in sight. Local life: ~90 vehicles and ~140
  sidewalk walkers are planned around the player and re-planned after 250 m. `?gpu=webgpu`: three.js WebGPURenderer
  (its WebGL 2 backend where WebGPU is missing) with node-material versions of the custom shaders (gpu.js), no post
  chain; measured, not the default. Desktop draws the country layer (country.js) around the scene out to ~4 km of haze
  (terrain outside the scene's ground, far trees and houses on the nearest tiles; Copernicus attribution added to the
  note). Trips by rail, road or ferry are ridden on it (ride.js: the leg draped with `drapePath`, three ~2.4 s
  vignettes leaving / half way / arriving with the train, coach or boat; air legs, or tiles not in within ~9 s, keep
  the atlas fly-over).
* **G1.6 kit streets** (world.js, geom.js, assets.js, ride.js): a nhà ống (or a narrow mid-rise, < 400 m², ≤ 30 m) whose
  front wall (2.6–12 m) faces a road is a *kit house* (`buildings().kit`): near the player the asset kit draws it as
  modules on the front line (`no_shop` with paint A = the house's paint, paint B = its awning colour; upper floors
  `no_floor` / `no_floor_balcony` / `no_floor_cage` by a hash, scaled to the storey height; fronts over 6.5 m get two
  modules side by side), a roof by geom.js's roof rule (ngói gable turned so it faces the street, flat or a roof
  terrace, tôn = a flat roof with a sheet shed over its back ≤ 6 m) with water tanks and antennas, and in front of
  some shops pot plants, a vertical sign frame, a food cart with stools or plastic stools (never on the carriageway,
  in water or in a building). The nearest 500 (phones 120) within 220 m (phones 110) are drawn, relaid every 40 m (25 m);
  the box's front wall, front details and roof carry `kitc` = the footprint centre and the building shader drops them
  within `uKit.z` of the player (the box still casts the shadow). Poles: the kit's `pole_transformer` for the nearest
  48 (14) within 160 m (70 m), a matching light pole farther; the wires hang from the crossarms' insulators. Life: 150
  local vehicles (phones 56) on the streets nearest the player first (spacing × 0.22), 220 sidewalk walkers (80);
  animals by a stated rule (a dog in front of ~6 % of shops, chickens by low houses ≤ 7.5 m, ducks on rivers and lakes,
  egrets on the dry edge, buffalo with an egret on open ground of towns under 6,000 buildings). The first view is built
  from the `nhaong`, `props` and `midrise` packs and the tier-A models the build reads (assets.js `scenePlan`);
  `assets.LATE` (trees, vehicles, people, boats, animals), the other tier-A models, the coarser LOD levels, the detail
  textures and the country layer load after the first frame (`world.late()`, `world.kitLife()` swaps the kit in;
  "Game asset streaming").
  Starts score a street lined with kit houses ahead. Rides: the country tiles' roads, rail and rivers drawn along the
  way, kit trees (bàng, dừa, tre) within ~200 m of the track, the kit coach or fishing boat, a five-car train on rails.
* **G1.7 big-city facades** (geom.js `buildings().blocks`, world.js, gpu.js; pack `midrise`, loaded with the landmark
  pack for hcm, hn and dn): near the player the kit also draws *kit blocks*: a glass tower (style "tower", ≥ 40 m:
  every wall ≥ 3 m) with `tw_lobby`, `tw_glass` or `tw_fins` (4 storeys per module) and a `tw_crown`; an office (style
  "mid" over 1,500 m²) the same on its street walls; a mid-rise shophouse block (other "mid", and a narrow mid-rise kit
  house's other street walls) with `mr_shop` (blank sign panel), `mr_floor_ac` / `mr_floor_balc` columns (a balcony
  scheme per block) and `mr_floor_sign` on the first two floors, capped by `mr_cap`; a colonial-era facade (not a nhà
  ống or a tower, 7–26 m, within 220 m of a listed French-era landmark by Wikidata id: TP.HCM Notre-Dame cathedral,
  Central Post Office, Opera House, City Hall, Fine Arts Museum; Hà Nội Opera House, Bắc Bộ Phủ, St Joseph's Cathedral,
  National Museum of Vietnamese History; a styling rule, not a heritage map) with `co_ground`, `co_floor`, `co_cornice`.
  "Street walls" = a road centre line within 18 m of a point 4 m out from the wall's middle. Each wall is cut into
  ~4 m bays, modules scaled to the storeys; the walls carry `kitc` like the kit houses' fronts (the roof stays a box).
  Kit houses of 15 m and more use the `mr_` modules too. Blocks within 240 m (phones 100) are drawn nearest first up
  to 9,000 modules (phones 2,400); the drop radius is the smaller of the houses' and the blocks' cut-offs. The WebGPU
  path draws the kit too: gpu.js rebuilds the kit material with the paints and drops the box faces in the fragment
  mask (`kitc` vs `uKit`; `maskShadowNode` keeps the box's shadow). Traffic: a street under 160 m drives on through its
  junctions (logic.js `extendRow`: the straightest street meeting each end, within 60°). Road rides: the coach and a
  9 m road strip follow the drawn terrain (lifted every 10 m to the tiles' triangles under it and 5 m aside).
* **Ground plan and placement** (world/streets.js `fitScene`, world/place.js; the same code runs in the validator):
  a scene road row is cut into ≤ 10 m pieces, each drawn at `w` = its world-core edge's width (core/space.js
  `edgeWidth`, when `data/core/roads/<scene>.json` is there: the OSM `width` tag 2–40 m, else its lanes — both
  directions, a one-way's own — × 3.25 m, else the class width, a one-way edge 0.6 of it; illustrative lane width) or
  else the class width (core/space.js ROAD_W; in the street tiles a main road outside a town by
  its own tags, else two lanes: core/roadwidth.js, 9 m for a trunk, illustrative) narrowed to
  what the mapped buildings leave (half-width ≤ distance to the nearest OSM building − 0.4 m, 0.25 m steps); a piece
  where not even 1 m fits (the line runs under or against a building: a passage, or the data's error) is not drawn;
  `room` = metres between the kerb and the nearest house. Outlines overlapping by 0.3–1.5 m (the 1 m simplification;
  shared walls) are snapped apart (the smaller's corners onto the larger's wall, then back); deeper overlaps are
  left as mapped. Microsoft ML footprints are kept only when they reach ≤ 0.3 m into a mapped building, an earlier
  kept one, a fitted carriageway, a track bed or water. Trees, poles, lamps, shop-front things and market stalls keep
  their radius off every carriageway, out of buildings and water (lamps may stand on bridges); circling crowds whose
  loop (±15 %) touches any of them are left out; sidewalk walkers walk 15–80 m stretches of a piece with `room` ≥
  1.2 m, 0.3–1.2 m from the kerb; boats run on river stretches > 200 m wet at the centre and 1.6 m to each side;
  the f(t) vehicles use only scene rows wide enough all along (8.2 m on classes ≤ 1, 5.4 m otherwise); parked
  vehicles never in a building. `world.stats.msKept` = the ML footprints drawn (the city card's count).
  **Validator**: `node tools/validate_world.mjs [--scenes a,b] [--no-country | --only-country] [--no-sim] [--legacy]
  [--json OUT]` counts per scene buildings into carriageways / track beds / water / each other, props and agents
  on carriageways, in buildings or water, boats on dry land, sim overlaps / wrong way / red-light runs (2 simulated
  minutes), and the country layer's houses on roads, rails and ride ways; tests/test_validate_world.py: 0 where it
  must be, caps on what is left to the mapped data (2026-11-30: bRail 35 — houses by the tracks of train streets;
  bWater 187 — stilt houses; bB 833 — towers and podiums mapped as two buildings; sim vehicles in a building 185 and
  over unbridged water 211 of 70,084 — the road graph against a mapped wall, causeways, coarse lagoons).
* **Street surface and markings** (core/space.js `PAVE`, `surfaceOf`; world.js `surface`): the streets are flat ribbons
  over the ground — sidewalk band (classes 0–4: carriageway + 7 m on classes 0–1, + 4.5 m on 2–4) 0.14 m, kerb line
  (+ 0.7 m) 0.16 m, carriageway 0.2 + (6 − class) × 0.004 m, markings 0.24 m — over a base plane 0.3 m under the
  ground (parks 0.05, island land 0.16; the street tiles: 0.35 m over the country terrain). Every foot and wheel — the
  player, the rigged locals (and their LOD/impostor batches), the f(t) walkers and vehicles, the shared sim's agents,
  parked and driven vehicles, animals, shop-front things, poles, the plates and signs — stands on `world.surface(x,
  y)`: the highest ribbon there as drawn (linear between a segment's ends, so on a raised bridge deck too), else the
  base; off the square the street tile's (`detail.surface`), else the country ground. Kit models are lifted by their
  kit.json `min[1]` when below 0 (squashed tyres). Validator `feet` (target 0): sim / f(t) / parked vehicles and
  walkers > 3 cm under or > 10 cm over the top of the ribbon triangles (geom.js `ribbons`), in every scene and the
  street-tile blocks; regress "feet on the drawn street" checks the live figures. Lane markings (geom.js `markings`,
  after QCVN 41:2019, illustrative): pieces of classes 0–3 at least 5 m wide; a two-way street's centre line yellow,
  dashed (vạch 1.1) or solid on classes 0–1 (1.2); white dashed lane lines (2.1) between the lanes of a direction;
  a one-way street only the white lines; lanes from the world core (`lanesOn`: OSM lanes, else the graph's rule,
  trimmed to ≥ 2.5 m lanes in the fitted width). The street tiles (C14) fit their widths by the same rule from their
  own core graph (its 150 m margin holds every context row's edge, so two tiles fit a road alike); a tile piece stitched
  to a scene road end on the square's edge takes the square's drawn width there (the end's fourth field, stream.js), and
  the tiles' streets rise to their LIFT (0.35 m over the country terrain) only over the first 40 m out of the square
  (none at its edge: the same height either side). They wear the square's paving and asphalt textures (world.js
  `streetTex`, once the KTX2 files are in).
* **Street-name plates and signs** (world/signs.js, from `data/core/roads/<scene>.json` `plates` and `signs`): the kit's
  `sign_street` (names ≤ 24 characters) or `sign_post_plate` (two lines) with the OSM name in upper case on its
  `plates.face` (a CanvasTexture, white on QCVN 41 guide blue), two boards back to back across the street, just past
  its kerb (1 m out from the fitted carriageway; moved 0.6 m further or 0.5 m nearer, else left out, when that spot is
  on a carriageway, in a building or water). Within 140 m the models go through the kit's instancing (LOD, view wedge);
  the nearest 64 faces within 100 m are drawn, textures cached. `world.stats.signs` = {spots, near, faces, tiles, lost
  (codes the table does not hold: never drawn)}.
  Road signs have one definition, `web/data/signs/qcvn41.json` (QCVN 41:2024/BGTVT: `signs[code]` = {g group, name, page
  [name, meaning, drawing for manufacture], shape, w, h (in z), z (its row of `zmm`: mm per z by road type fast, open,
  narrow, town), colour (how each is known), fields (the variable texts), rule (what it orders, for the traffic rules),
  note}) with the figures in `faces-<group>.json.gz` ({layers [[colour, path]], over, text, tip}, 0.01 z) and the letters
  of appendix K (web/fonts/qcvn41-*.woff2). core/signs.js reads and paints them for the map, 2.5D, the game and the asset
  manager; world/sign_plate.js makes the post, clamps and plates (one body per shape and size, no model per code), up to
  three signs on a post in the order of Article 18. tools/signs41 builds the table and compares every face with the
  gazette (check.py -> checked.json, exceptions.json; tests/test_signs.py). Group K holds appendix I's kilometre posts,
  H posts, boundary markers and guide posts: `ring` (the front's outline), `d` (cm deep), `head` (the coloured top), `up`
  and `legs`; they are bodies of their own, and none is placed until something measured says where one stands. `counts.json`: how many of each code stand in
  the country, and the ones seen without a known code by ward: those are not drawn.
  A spot faces the drivers it is for, on their right, a turn ban on the approaching driver's right; `derived` names the
  code it was noted under when the variant follows from the rules (I.423 without its letter). A post holds its ground
  (occupancy owner "signs") and stands clear of trunks, posts and parked vehicles. The same placement (world/spots.js
  `signSpots`, pure) runs on the street tiles (detail/draw.js `tileSigns`). The sheeting shines back only in the
  headlights of the vehicle the viewer rides (world/signs.js RETRO; WebGL).
* **Traffic law** (`web/data/law/traffic.json`): `sources` (state texts, since when, how much of each was read), `numbers`
  (speeds, gaps, lamp hours, parking distances, level-crossing times, riders) and `rules` (`id`, `domain` road | rail | water |
  air, `who`, `says` in Vietnamese, `src` "source:article", `check`: how a breach is counted; `basis` text | part | summary: how far the article itself was read; `ours`: the numbers and
  tests the game set itself, not in any text). `prio_*`: priority vehicles (core/priority.js: which there are, their order and
  lamps; the sim's `svc`, `urgent`). The player's reminders: ext/game/social/reminders.js (no money, no stars). `core/law.js` is the one place
  that applies it: `lawRows` (standing signs → rules, by qcvn41.json), `soundRows` (binds them to the road graph; a sign seen
  only in photos whose facing is unknown is turned to the way that fits the streets, OSM's one-way data and its neighbours, `turned`; one that
  fits no way is `doubt`: not obeyed, not drawn, named under "Còn thiếu"), `limitOf` / `signSpeed`,
  `mayEnter`, `mayTurn`, `mayStand`, `parkBan`. The traffic (core/traffic.js, in the worker by message "signs"), the player's
  dashboard and the parked vehicles read the same binding. `node tools/law_count.mjs hcm hn … --min N [--signs DIR]` counts
  the breaches per rule with place and time, by the law's own words and strictly, side by side; the goal is 0.
* **Road markings** (`web/data/signs/markings.json`: code, colour, widths, dash and gap by speed; core/markings.js paints
  them, geom.js `markings` and `zebraBands` lay them): what a road's class and lanes demand, marked as derived; where a
  photo tells the kind, the measured street's own.
* **Traffic lights** (systems/signals.js, catalog `prop.street.traffic_light`, kit pack `signals`): one head per
  approach of every signalled node (core/graph.js lights) at its stop line (core/traffic.js stopLine), 0.9 m past the
  drawn kerb on the drivers' right, facing them (world/heads.js `signalHeads`), within 220 m of the camera (≤ 400);
  the lit lens is the controller's phase at the sims' clock (Date.now: `headState`, core/graph.js `phaseAt`), the one
  the vehicles obey. The scene's from live.js's graph, the tiles' planned on each tile's graph (detail/tiles.js plan
  `heads`); a tile's graph and its sim are built with `at` (the tile's origin in the shared frame: core/graph.js hashes
  a group's offset from its first node there, and breaks the axes' class ties by heading), so two tiles holding one
  junction give it the same phases. The OSM traffic_light things are not drawn as stand-ins any more.
* **Zebras on the street tiles** (world/heads.js `crossingSpots`, detail/tiles.js plan `zebras`, drawn with geom.js
  `zebraBands`): OSM crossing nodes (ctrl third field not 2) and mid-block signals, on a drawn carriageway (none where
  the fit dropped it), src "osm"; inferred (infer.json `zebra`, rule z.signal_approach) on each approach of a signalled
  junction with no mapped crossing on that arm within 20 m, 3.4 m before the junction's edge, behind it the stop line 7.1
  where vehicles wait (core/traffic.js). The squares
  keep geom.js `zebraSpots` for now.
* **Movers** (world/place.js): sidewalk walkers turn back on the same sidewalk; a quarter of the local walkers cross
  at a zebra (geom.js `zebraSpots`, drawn on the scene rows at their narrowest fitted width): along one sidewalk, a
  wait at the kerb (6–25 s, illustrative: not read from the signals), across, along the other sidewalk and back; all
  walkers are kept ≥ 0.55 m apart each frame (`separate`, position-based, pushes only where the walker stays on foot).
  River boats keep right on two water lanes (offset 12 / 8 / 5 / 3 m, the widest wet ± 1.6 m all along), one boat on
  a narrow run, all at 2.4 m/s. Timetables (transit.json, via mode.js → `opts.transit`): every SE train calling at a
  station within 3 km of the square runs on the nearest mainline track at 12 m/s, stands at the station from arr to
  dep (20 min before the first departure / after the last arrival) on the lowest free platform track (±4.5 m, joining
  within 250 m; the side tracks are drawn with the rail); the metro (open line of the city) one train each way per
  service-window headway at 11 m/s on ±1.8 m; a ferry with departures (Rạch Giá – Phú Quốc) from its pier at 8 m/s
  while in the square and on the scene's water. Days of service and Tết timetables are not read. A buffalo in a town
  (< 6,000 buildings) walks across a village street (class 4) between open ground at 0.6 m/s and waits at the kerb
  while a vehicle (the shared sim's or an f(t) one) is within 20 m of the crossing.
* **Debug**: `window.__game` (`setHour(h)`, `firstMs`, `importMs`, `loadMs`, `cost`/`costU`/`costN`); `world.stats` adds
  `bakeMs`, `aoMs`, `kitHouses`, `kit: {houses, blocks, modules, r, poles}`; `world.kitHouses`, `world.kitBlocks`,
  `world.life()` → `{vehicles, crowd, animals}`.
* **Worker**: rooms = the manifest's scene ids (bundled); a daily cron (`triggers.crons`) runs `auth.purge`: expired
  sessions and reset codes, spent rate-limit windows.

### GameState and the cloud save (web/js/core/gamestate.js, web/js/ext/game/cloud.js, worker/save.js)

* **GameState v2** (localStorage `vnciv-save`): `{v: 2, at (last change, ms), char: {name, home, former, look} | null,
  city, pos: {city, x, y, yaw} | null, stamps: {key: ms}, done: {quest id: ms}, trips: [{at, mode, to, state}] (≤ 300),
  npcs: {id: {met, days, day, last, topics (≤ 40)}} (≤ 300 most recent), vnd: int [0, 999999999] (default 50000),
  wardrobe: string[] (≤ 64), questProgress: {id: int} (≤ 200)}`. Changed only by `reduce(state, event, now)`
  (events `char`, `city`, `pos`, `stamp`, `quest`, `trip`, `meet`, `heard`, `vnd`, `wardrobe`, `questProgress`; an event
  that changes nothing returns the same object); the Session reads it as `s.save` and writes through `s.gs.dispatch`.
  Each dispatch goes onto what storage holds by then (a second tab may have played on); `pos` names the scene it is measured in.
* **v1 → v2**: the three v1 keys `vnciv-game` `{v: 1, char, stamps, city, pos}`, `vnciv-game-play` `{v: 1, done,
  trips}`, `vnciv-game-npc` `{v: 1, npcs}`: a key found on load replaces its part of the v2 state, then is removed
  (`fromV1`); `toV1` gives them back. `migrate(o)`: the current version is shaped field by field, a newer one is refused.
* **Cloud save** (signed in; turned on by the box on the sign-in forms): `GET /api/save` → `{save: {data, salt, v, rev,
  at} | null, share}`; `PUT /api/save {data, salt, v, base}` → `{rev, at}` or 409 `{rev}` when `base` is not the stored
  revision; `DELETE /api/save`. `data` = base64(IV 12 B ‖ AES-GCM-256 ciphertext of the GameState JSON), key =
  PBKDF2-SHA256(`vnciv-save|<PIN>|<share>`, salt 16 B, 600,000 rounds); `share` = HMAC(pepper, `save|<player id>`). ≤ 512 kB of
  data; rate limits `save` 60 / h per player, `save_ip` 300 / h. D1 `vnciv_save(player_id, data, salt, v, rev, at)`
  (migration `0004_save.sql`); deleted with the account and by a PIN reset.
* **Sync**: on sign-in (with the PIN) and on later visits (the key kept in IndexedDB `vnciv-save`), on each scene
  entered, when the tab is hidden and on exit. A server copy newer than this device's last sync is taken and this
  device's copy goes to localStorage `vnciv-save-backup` (Account can put it back); otherwise a changed copy is written.

### Gameplay loops (G3: web/js/ext/game/quests.js, events.js, play.js, cards.js; worker/progress.js)

* **quests.json** (`web/data/game/quests.json`, ~42 kB, `uv run python -m pipeline.build.game_quests` after the three
  builders above): `{version, built, sources, source_info: {id: {title, publisher, url, license}}, rules, scenes: {id:
  {state, kind, lat, lon, map: [x, y], half_m, markets, region: north|south, harbour: {name, osm, km} | null}},
  prov_markets: {abbr: n}, crop (living.json crop_calendar), festivals: [{name, state, scene, month, day, solar}], tet:
  {year: date}, trung_thu: {year: date}, legs: [[id, mode, a, b, km]], stamps: [[stamp, scene, x, y, source id]], travel:
  {legs, hn_hcm_rail_km, provinces}}`. Copied from manifest, travel, passport, living, seasons, flows (fishing), poi
  (markets); harbour = the nearest OSM fishing harbour within 15 km of the scene centre; region by 16.2°N.
* **Quests** (`quests.js`, pure; the Worker imports it): the daily set (3, the same for everyone, seeded by the
  Vietnam date) from: a festival held today (always kept), a morning market 05:00–10:00 in a centre with OSM markets,
  fishing boats at dusk (sunset at the scene − 45 / + 60 min, daynight/sun.js) in a scene with a harbour, the rice
  harvest (crop calendar month) in a centre of that region, a landmark stamp inside a scene. Weekly (ISO week, Vietnam
  time): 5 trips, 3 provinces reached by travel, a festival of the week (else a harvest visit), and in the 100 days
  before Tết "home for Tết" (the player's own home province). Visits need 60 s in the scene; a market the player at a
  market; a landmark the player at it (the Worker: the walk from the start at run speed, `walkMs`). Every quest names
  its sources (`src`, keys of source_info) and shows a fact from them. Points: daily 20, weekly 50, trip 10, stamp 5.
* **Achievements** (local only): first city, 5 / 17 / 34 provinces, 3 / all in-scene landmark stamps, both
  archipelagos, 10 trips, all four modes, 10 / 50 quests, 7-day streak, a festival quest, a dusk quest.
* **Local progress**: the GameState's `done: {quest id: ms}` and `trips: [{at, mode, to, state}]` (last 300). Guests play fully locally; only signed-in players' events reach the Worker.
* **Worker API** (`worker/progress.js`, D1 migration `0002_progress.sql`: `vnciv_where(player_id, city, at, seq)`,
  `vnciv_score(player_id, week, key, kind, pts, home, at)`; deleted with the account; purged after 12 weeks):
  `POST /api/game/start` → `{key, seq, week, pts, now}` (signed in); `POST /api/game/event` `{seq, at, kind: arrive|
  stamp|quest, arg, via, sig}` → `{pts, reason, total, seq, week}`; `GET /api/game/board[?week=YYYY-Www]` →
  `{week, teams: [{home, pts, players}], top: [{name, home, pts}] (20)}` (public, cached 60 s). Rules: sig =
  HMAC-SHA256(key, "seq|at|kind|arg|via"), key = HMAC(pepper, session hash); seq strictly increasing (atomic); at within
  120 s of the server; arrive scores only along a travel.json leg from the server's last scene and after
  max(3 s, km ÷ cap × 3600 ÷ 600) s (caps km/h: rail 160, road 120, ferry 60, air 950), once per direction per day,
  ≤ 40 a day; a switch moves without points; stamp only in its scene after `walkMs`, once a week; quest only from the
  current sets, re-checked with `questMet` on the server's state; rate limits `prog` 300/h per player, `prog_ip` 900/h.
  Reasons: teleport, too_fast, repeat, day_cap, elsewhere, unknown, not_met, race (an arrive overtaken by a parallel
  event with a later seq: it neither moves nor scores), resume (an arrive without a leg in the scene the server already
  has, as play.js sends at a session start: no points, the arrival time kept), plus 4xx shape / clock / sig / replay.
* **Shared events** (`events.js`, pure): Tết countdown (100 days before mùng 1 to the end of mùng 3), Trung thu (3 days
  before day 15/8 to its end), a storm from the live storms.json (JMA) whose analysed or forecast centre is in
  5–24°N, 102–118°E. The presence rooms send `{t: "events", list}` after `welcome` and on a Durable Object alarm at the
  next start/end (and every 15 min for storms) while anyone is in the room; storms.json is read at most every 15 min
  (`env.STORMS_URL` overrides it for local tests). Without the Worker the page computes the same list.
* **Cards** (`cards.js`): PNG on a canvas, 1200 × 630 (wide: Facebook, Zalo) or 1080 × 1080; a dot map of the 65
  scenes (visited provinces red), the counts; Web Share with the file where the browser allows, else Save PNG.
* **Mode hooks** (mode.js, marked "G3 hook"): `import("./play.js")` after `bind()`, `play.entered(id, via)` in
  `enter`, `this.via = leg.id` around a trip's `enter`, the room's `events` handler, `play.detach()` in `exit`.

### Social and journeys (G4b: worker/party.js, ask.js, presence.js; web/js/ext/game/party.js, journey.js, ask.js)

* **Room sharding** (`worker/presence.js`): a scene holds at most `ROOM_CAP` 120 sockets per Durable Object; past it
  the scene spills into shards `"<scene>~<k>"` (k = 1…7; shard 0 keeps the G0 name, so `idFromName("hcm")` is
  unchanged). `GET /api/presence?room=<scene>[&pref=<k>]`: the Worker asks the Counter (`POST https://counter/pick
  {scene, pref, cap, full}`) for the shard: `pref` (a party member's shard, sent by the page; only a placement hint)
  when that shard is open and has room, else the least full open shard, else the lowest unused one; the pick is counted
  at once (a burst spreads before the rooms report); a room that still answers 503 "room full" is marked full and the
  next pick is tried (3 tries). The welcome says `{shard}`. Counter reports carry the shard key; `/api/presence/count`
  sums the shards into their scene (`rooms: {scene: n}`, same shape as before). Var `ROOM_CAP` (dev only) lowers the
  cap (1…120) to see a spill locally.
* **Parties** (`worker/party.js`, Durable Object class `Party`, binding `PARTY`, migration tag `g4b-party`): up to 4
  members per 6-character code (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`). `GET /api/party?new=1` (WebSocket: the
  Worker draws an unused code, up to 4 tries) or `?code=XXXXXX` (join: 404 no such party, 503 full); Origin-checked;
  rate limit `party_ip` 30 per 10 min per IP (D1; no D1 → 503); the operation sent to the object is built by the
  Worker. Nothing is stored: each member's `{name, home, look, scene, shard}` lives on its socket (a party ends when the
  last member leaves). Client → party (≤ 300 bytes, token bucket as the rooms, nothing before `hello`): `{t: "hello",
  name, home, look}` (the rooms' rules), `{t: "where", scene, shard}`, `{t: "emote", e: 0…7}`, `{t: "trip", leg}` (the
  leader only = the earliest member present; a travel leg that leaves the leader's scene; ≥ 5 s apart). Party →
  client: `{t: "party", code, you, lead, members: [{id, name, home, look, scene, shard}]}` on every change, `{t: "trip",
  leg, from, to, by}`, `{t: "emote", id, e}`. No free text. C13 guide mode: `{t: "stop", i}` (the leader only; `i` =
  index into the leader's scene file `landmarks`, −1 = none) → the others get `{t: "stop", i, scene, by}`; the leader
  ticks "Guide the group" in 👥 and each landmark looked at (E) becomes the stop; members in that scene see a golden
  beam over it until they reach it (30 m).
* **Chat** (owner 2026-12-06; `worker/chat.js`, `wordfilter.js`, the Room in `presence.js`; page: `ext/game/chat.js`,
  `features/chat.js`; migration `0005_chat.sql`): the Worker sets header `X-Vnciv-Player: <account id>` on the
  upgrade it forwards to the Room, from the session cookie (a client's own header is dropped). Client → room (≤ 600
  UTF-16 units): `{t: "chat", text, near: true?}`, `{t: "report", m: <line id, 8 hex>}`, `{t: "block", k: [<chat key,
  12 hex>, …≤ 30]}` (the whole list; it replaces the last), `{t: "age", ok: true}` (13 or older, once per account). Room → client: `welcome` gains `chat: "on" | "guest" |
  "ban" | "age"` ("age": not yet confirmed 13+) (`until` with a ban) and each peer `k` (a signed-in player's chat key); `{t: "chat", id, from, k, name, text,
  near: 1?}` to the sender and every signed-in, not-blocked player in reach; `{t: "chatx", s, until?}` with `s` =
  `guest | ban | age | on | slow | link | contact | long | empty | reported` ("on" answers an `age`). Rules: ARCHITECTURE › Privacy. The page's `{t: "emote"}` /
  `{t: "greet"}` are gone; the Room still relays them from old pages.
* **Tag** (owner 2026-12-06; `Room.tag` in `presence.js`; page: `features/tag.js`, 🏃 in the chat panel; no key yet):
  client → room `{t: "tag", a: "ask" | "yes" | "no", to: <socket id, 8 hex>}`, `{t: "tag", a: "hit" | "quit"}`.
  Room → client `{t: "tag", a: "ask", from, name}`, `{a: "no", name}`, `{a: "go", w, name, it, left}` (the
  challenger is "it"; `left` in ms, TAG_MS = 90 s), `{a: "it", it, left}` (a touch: the two last positions ≤ 3 m,
  after a 3 s grace), `{a: "end", s: "quit" | "left", name?}`, `{a: "x", s: "guest" | "gone" | "far" | "busy" |
  "slow" | "left"}`. Signed-in players only, within 30 m, one challenge per 5 s, blocks hide a player ("gone"). The
  game lives on the two sockets' attachments; nothing is stored.
* **Party page** (`party.js`): 👥 Nhóm (create, join by code, members with their scene and room, emotes, leave), a
  mini map (the 65 scenes as dots, the members on them; drawn on change only), the "join the trip" prompt (members in
  the leader's scene ride the same leg with `trip()`; elsewhere a toast), a joiner whose mate is in the same scene but
  another shard reconnects with `pref`.
* (The generation journey, `journey.json` and `journey.js`, was removed on 2026-11-30 with the other history features.)
* **"Hỏi thêm"** (`worker/ask.js`, flag OFF): `/api/ask` answers 503 `{ok: false, error: "chưa bật", enabled: false}`
  unless var `ASK_ENABLED` = "1" and `ASK_PROVIDER` names an entry of `PROVIDERS` (empty: no provider, no key). On:
  `GET` → `{ok, enabled, topics}`; `POST {scene, topic: population|income|history, lang}` (facts: indicators.json's latest population and income per head of the scene's province; history = the special national relics there and what they are, relics.json) (no free text, ≤ 256
  bytes) → `{answer | null, facts: [{text, url, label}], province}`; the provider sees only the facts; an answer with a
  number not in the facts is dropped; limits `ask_ip` 10 per 10 min, `ask_all` 500 a day; one cached answer per scene,
  topic and language; nothing logged. The page (`ask.js`) shows the topics on a local's card only when the Worker says
  it is on (or `?ask=1`, to see the off state).
* **Mode hooks** (mode.js, marked "G4b hook"): `import("./party.js")` and `import("./journey.js")` after the G3 one,
  `journey.entered(id)` after `cityCard()` in `enter`, `party.trip(o)` at the start of `trip`, `party.welcome(m)` in the
  room's welcome, `party.query(id)` as `net.presence`'s 4th argument, `ask.offer(this)` after a local's card, both
  `detach()` in `exit`.

## Role-play country layer (G4: pipeline/build/game_country.py, web/js/ext/game/country.js)

A continuous low-detail Vietnam between the city scenes, so a train, coach or boat ride crosses real countryside; the
scenes stay the high-detail islands. Run by name only (never in a bare `build`); needs the H3 phase's big downloads
and its `data/interim/h3/res9.npz`:

    uv run python -m pipeline.build.game_country fetch     # Copernicus GLO-90 tiles (83, ~300 MB) → data/raw/big/game_cop_dem_90/
    uv run --group h3 python -m pipeline.build.game_country  # ~3.5 min warm (+ ~2.5 min the first time: OSM, footprints,
                                                              # WorldCover overviews; caches in data/interim/country/)
    uv run python tools/tiles_upload.py --country            # → R2 (`--country --dry-run`, `--country --check`)

* **Sources**: Copernicus DEM GLO-90 (`game_cop_dem_90`; attribution required: "produced using Copernicus
  WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the
  European Union and ESA; all rights reserved", in the manifest's `attribution`), ETOPO1 (`etopo`), ESA WorldCover
  2021 (`worldcover`, read at 2.4″ from the tiles' overviews), the OSM extract (`h3_osm_vietnam`, plus
  `game_osm_islands` coastlines), Microsoft footprints (`h3_ms_buildings`), GHSL built-up via the detailed grid
  (`h3_ghsl_built_100m`), COD-AB outlines, world.json rivers. The archive is a derived database of OSM (ODbL).
* **Tiling**: a quadtree over the atlas map units like the H3 grid (tile side 16384 / 2^z units, NOT web mercator),
  three levels: **z5** (102.4 km, grid step 1.6 km, 105 tiles), **z7** (25.6 km, 400 m, 834), **z9** (6.4 km, 100 m,
  9,483). z9 tiles cover Vietnam's outline (Hoàng Sa, Trường Sa and the outline's reefs included) and every rail/road
  leg of travel.json; z7/z5 hold their parents. No tile = open sea (draw water at 0 m) or far abroad; the loader cuts a
  missing child from its parent's grid so a cover never has holes. Every tile ≤ 150 kB gzipped (z9 max 132 kB).
* **Finer heights near the player** (real3, `game_country.py fine [N22E103 …]`, default the northern mountain cells
  `FINE_CELLS`): Copernicus GLO-30 (`game_cop_dem_30`, the same attribution with WorldDEM-30) at a 25 m grid
  ((256+1)² heights) for every z9 tile wholly inside the 1° cells read, in its own archive
  `web/dev/country/vnciv_fine_<sha10>.pmtiles` (4 cells: 961 tiles, ~83 MB; upload it to R2 next to the layer's) and
  the manifest's `fine` (url, dev_url, grid, cells, layout: `"VCF\x01"`, u8 z, u8 0, u16 grid, u32 x, u32 y, then i16
  height_dm rows stored as each row's differences). `stream.js` asks for them on the z9 tiles within `RINGS.*.fine`
  (desk 1.2 km at 25 m, phone 60 m at 50 m); `country.withFine` blends the outer 200 m to the tile's GLO-90 heights
  (no seam with a neighbour) and every height reader (`tileHeight`, `countrylife.heightIn`, the mesh) reads them.
  `build` keeps the manifest's `fine`.
* **Tile** (`encode_tile` / `country.js decodeTile`, little-endian): `"VCT\x01"`, u8 z, u8 G (64), u16 0, u32 x,
  u32 y, u32 nLines, u32 nPts, u32 nHouses, u32 nJson | i16 height_dm[(G+1)²] (rows from the tile's top = north in
  map units) | u8 class[G²] | u8 kind[nLines] | u8 attr[nLines] | u8 flags[nLines] | u32 end[nLines] (cumulative
  point counts) | u16 xy[2·nPts] | u16 hx[nH] | u16 hy[nH] | u8 size_m[nH] | u8 angle[nH] (× 180/256°, east of true
  north) | UTF-8 JSON `{points: [[kind, name, x, y]], houses_total?, houses_kept?}` (x, y in map units). Local
  coordinates: map units = tile origin + v / 65535 × side.
  - **Heights** at the grid vertices: GLO-90 (a surface model: tree tops and roofs included, water flattened), block
    means of 16 × 16 (z5) or 4 × 4 (z7) pixels, bilinear; ETOPO1 where no GLO-90 tile was read and over the sea
    (depth below 0).
  - **Classes** (`classes[]` in the manifest, with default colours and rules): 0 sea, 1 water, 2 rice, 3 crop, 4 forest
    (incl. tree crops and the deltas' orchards), 5 shrub, 6 grass, 7 urban, 8 industry, 9 aqua, 10 salt, 11 wetland,
    12 mangrove, 13 bare, 14 abroad (no land use given), 15 land with no class. One class per H3 res-9 cell (the most
    common WorldCover pixel class, OSM industrial/aquaculture/salt_pond areas burnt over the pixels; then: kept if
    water/industry/aqua/salt, urban if GHSL built-up ≥ 25 % of the cell, cropland ≤ 50 m high → rice). The tile grid
    samples the cell under each z9 cell centre; z7 = the 4 × 4 mode of those samples, z5 = the 4 × 4 mode of samples
    400 m apart (ties → the lower id).
  - **Lines**: kind 1 road (attr 0 motorway, 1 trunk, 2 primary; z5 motorway/trunk only), 2 rail, 3 river (attr =
    width tag in m, 0 = none; z5 = world.json rivers, z7/z9 = OSM waterway=river), 4 canal (z9), 5 coast (land on the
    left). flags 1 bridge, 2 tunnel. Douglas–Peucker 200 m / 50 m / 10 m; cut at tile edges.
  - **Points**: place=city|town (z5+), village (z7+), hamlet (z9) with a name; port (landuse/industrial=port,
    harbour=yes; name may be ""); ferry (amenity=ferry_terminal, z7+).
  - **Houses** (z9 only): OSM buildings then Microsoft footprints, one per 25 m square, ≤ 20,000 per tile (a
    hash-ordered subset where there are more; the JSON says how many there were). Size = √area. No heights.
* **Manifest** `web/data/game/country.json` (committed, ~24 kB): `{version, built, build_s, archive: {file, url,
  dev_url, bytes, sha256, …}, tiling: {scheme, world, grid, levels: [{z, side, step_m, tiles, houses, bytes: {max,
  mean, total, raw_total}}], layout, max_tile_bytes}, classes: [{id, key, name, color, rule}], lines: {kinds,
  road_attr, flags, levels}, points, rules, osm_date, sources, attribution, totals: {tiles, bytes, cells,
  cells_by_class, buildings_osm, buildings_ms, houses_squares, houses_kept, tiles_thinned, thinned}, provinces: [{abbr,
  name, pixels, in_tiles, tiles_z9, cells, offshore_cells, classified, classes: {key: share}}], travel: {rail|road:
  {legs, in_tiles_min, on_line_mean, on_line_min, lowest}}}`. `provinces` proves all 34 are covered; `travel` that
  every rail/road leg path lies inside z9 tiles and how much of it runs within 200 m of a layer line of its kind.
* **Archive** `web/dev/country/vnciv_country_<sha256[:10]>.pmtiles` (gitignored, served locally at `/dev/country/`),
  for the R2 bucket `vnciv-tiles` at `https://tiles.atlasvn.online/<file>` (immutable). PMTiles v3, gzip.

### country.js (client loader, ES module, no three.js, no side effects until called)

* `loadManifest()`, `archiveUrl(m)` (`?country_tiles=r2|dev`), `configure({fetch, base, search, host, load?})`.
* `getTile(z, x, y) → tile | null` (range read, LRU of 96; a missing tile is cut from its ancestor; null = open sea).
* `select(x, y, {far = 600, split5 = 200, split7 = 20}) → [{z, x, y}]`: the quadtree cover around a map point, no
  overlaps (z9 within ~4 km, z7 within ~40 km, z5 to ~120 km), nearest first.
* `buildTile(tile, origin, {palette, skirt = 40, trees, treeDensity, roadLift}) →` render-ready typed arrays in local
  metres around `origin` (map units; X = (x − origin.x) × 200 east, Y = (origin.y − y) × 200 north, Z = height up,
  the same frame as `logic.toLocal` for a scene whose `map` is the origin): `mesh {positions, normals, colors,
  indices}` ((G+1)² vertices plus a 40 m skirt ring; counter-clockwise seen from +Z), `trees` (X, Y, Z, scale, kind:
  0 broadleaf, 1 pine at ≥ 1,600 m, 2 mangrove, 3 bush), `houses` (X, Y, Z, size m, angle rad clockwise from north),
  `lines [{kind, attr, flags, pts (X, Y, Z)}]`, `points [{kind, name, X, Y, Z}]`, `cls` (for a class texture).
  `getTile` drops the z9 houses whose footprint circle (size·√½) touches the tile's drawn roads (14 / 10 / 8 m) or
  rails (4.5 m, tunnels excepted) or a travel.json road / rail leg (9 / 5 m strips) (`clearHouses`; ~1 % of houses),
  and the lines of the neighbour z9 tiles on the sides where a house stands within 40 m of the edge (the archive cuts
  lines at tile edges; read from the archive, lines only).
  **Trees are decoration, not data**: a count per 100 m cell by class (`TREES_PER_CELL`: forest 3, mangrove 3, shrub 1.5,
  urban 0.6, crop 0.5, wetland 0.4, grass 0.3, industry and unclassified land 0.2, rice 0.15) at hashed positions.
* `around(x, y, origin, {have, treeRange = 15, houseRange = 25}) → {tiles, keys}`: select + load + build, trees on z9
  tiles within 3 km, houses within 5 km (skips keys in `have`; drop what is not in `keys`). `heightAt(x, y)` → m (0 at
  open sea). `drapePath(path, {mode, origin, step = 0.5})` → Float32Array
  (X, Y, Z) of a travel.json leg every 100 m: rail/road on the z9 terrain, ≥ 1 m over water, grade-limited (rail
  2.5 %, road 8 %) by cutting through ridges (a tunnel/cutting; never above the ground); ferry at 0 m.
* Tests: `node web/js/ext/game/country.test.mjs` (synthetic tiles; with a local archive also the 34 centres and every
  rail/road leg), `tests/test_game_country.py`.

**How to render** (for the renderer stream; world.js/mode.js are not touched by G4): keep the scene diorama at its
origin and stream the cover with `around(player.x, player.y, scene.map)` every ~1 km of movement (or each cut-scene
step); one `BufferGeometry` per tile from `mesh` (vertex colours, flat-ish `MeshLambertMaterial`; three.js is y-up,
so use (X, Z, −Y)); a water plane at Z = 0 under everything (open sea and missing tiles), tinted by depth from the
heights; hide the country tiles' houses and trees inside the scene square (`half_m`) where the diorama draws its own;
`InstancedMesh` for `trees` (by kind) and `houses` (a box of `size` × `size` × ~4–7 m, rotated by `angle`; urban cells
may stack more), only for z9 tiles; lines as flat ribbons (roads ~8–20 m by attr, rail ~4 m with sleepers, rivers by
`attr` width or 20 m, canals 6 m) lifted 0.6 m, tunnels (flag 2) hidden; labels from `points` (villages, ports) with
the existing label style. Cut-scene: `drapePath(leg.path, {mode: leg.mode, origin})` gives the vehicle's track; stream
`around()` at the vehicle while it moves. Fog beyond ~60 km hides the z5 horizon edge.

## Role-play street detail (C14: pipeline/build/game_streets.py, web/js/ext/game/detail/)

Streets, real building footprints, sidewalks, street furniture and traffic wherever the player can be outside the 65
scene squares (walking or driving off a square, a cruise at 1×). Run by name only (never in a bare `build`); reads the
OSM extract and the Microsoft footprints (caches in `data/interim/streets/`):

    uv run --group h3 python -m pipeline.build.game_streets   # ~7 min warm-up the first time (extract + footprints), ~6 min after
    uv run python tools/tiles_upload.py --streets             # → R2 (`--streets --dry-run`, `--streets --check`)

An archive over 500 MB: `tools/tiles_upload.py --streets --slice` first. The CDN keeps no file over 512 MB at its edge (20 kB reads, median:
194 ms at 591 MB against 95 ms at 440 MB, 2026-12-28), so the manifest's `archive.slice` (bytes, 256 MiB) says that the store holds
`<name>.0.pmtiles`, `<name>.1.pmtiles`, …, the same bytes cut there; `file`, `bytes` and `sha256` stay the whole's, as does the local copy
(`pipeline/slices.py`; the reader: `sliced` in `ext/h3/pmtiles.js`; tests/test_slices.py).

* **Sources**: the OSM extract (`h3_osm_vietnam`), Microsoft Global ML Building Footprints (`h3_ms_buildings`),
  GHS-BUILT-H 2018 (`game_ghsl_height_100m`), the
  graph's law and sign rules (`law36_2024`, `core_qcvn41_2024`, as core/roads). A derived database of OSM (ODbL).
* **Tiling**: z12 of the country layer's quadtree over the atlas map units (side 4 units = 800 m, NOT web mercator).
  Tiles within 1.5 km of a rail/road leg of travel.json or 6 km of a scene origin (where the player can be: no
  teleport) or under a built city hex of the 2D map (tools/city_tiles.mjs), none under foreign occupation (Hoàng Sa), holding a street or a building. Each ≤ 150 kB gzipped.
* **Tile** = gzip JSON, a mini scene in the scenes' format (local metres from the tile centre, x east = (map x −
  centre) × 200, y north = (centre − map y) × 200: the country layer's frame, so neighbours join exactly):
  `{v, z, x, y, half_m: 400, pad_m: 40, map: {x, y, m_per_unit}, roads: [[cls, x0, y0, …]], buildings: [[h_dm, src,
  x0, y0, …]], buildings_ms: [...], ctx: [n_osm_own, n_ms_own], water: [[x0, y0, …]], land: [[x0, y0, …]] (islands
  of the water areas), rivers: [[width_m, …]], rail:
  [[kind, …]], look?: {tables, b} (game_look rows), core?: {strings, nodes, ways, edges, ctrl, restrictions, signs,
  plates} (core_roads.build_scene, classes 0–6), stats: {km: {cls: km in the tile}, osm, osm_height, ms, ms_height,
  ms_thinned}}`.
  - roads: classes 0 motorway/trunk (+ links), 1 primary, 2 secondary, 3 tertiary, 4 residential/unclassified/
    living_street/road, 5 pedestrian, 6 service; each way simplified once (Douglas–Peucker 3 m, integer metres) and
    every segment reaching within 40 m of the tile kept whole (two tiles fit a segment alike).
  - buildings: OSM closed ways by the tile holding their vertex mean (1 m simplification; src 1 height, 2 levels × 3.2
    m, 3 the GHS-BUILT-H 2018 average net height of the 100 m cell under the vertex mean (as the scenes), 0 none);
    buildings_ms: Microsoft footprints not overlapping an OSM one (game_city.ms_new; src 4 own height, else 3 GHSL,
    else 0). The first `ctx` of each list are the tile's own; the rest are neighbours' within 20 m of the edge, for the
    fit only.
  - water/land/rivers/rail: context for the checks (the country layer draws them); `land` = the inner rings of the
    water multipolygons (the Mekong's cồn): the plan's space treats them as holes (`C.holes`, core/space.js wetOf; the
    scenes do not set it).
  - **v2 (stream osmfull)**: `gob: [n_own, n_ctx]` (the Google Open Buildings footprints at the end of each part of
    buildings_ms: own after the Microsoft own ones, context after the Microsoft context ones; kept only where no OSM
    outline or kept Microsoft footprint is: centres both ways, bounding-box IoU ≤ 0.3, no vertex of one inside the other);
    building parts (`building:part`, the full-tag store) as rows of `buildings` with their own height (an outline goes
    when its parts cover ≥ half of it); look rows gain `[…, architecture, roof_colour (hex | 0), min (dm)]`;
    `settlement` (city | town | rural: own footprints per km², catalog/infer.json), `infer: [rule ids]` (a row's src ≥
    10 = illustrative height by rule `infer[src − 10]`), `province` (states.json abbreviation) and `region` (vehmix.json)
    of the tile's centre; `things?: {arch: [catalog ids], pts: [[a, x, y, heading rad, nature]], lines: [[a, nature,
    x0, y0, …]]}` (the full-tag store's trees, lamps, poles, signals, stops, shelters, benches, bins, hydrants, gates,
    bollards, signs, and shop / food / amenity / worship POIs as signs on the wall facing the nearest road; power lines,
    tree rows, walls and fences cut to the tile; a = −1: a tree with no species, nature 1: the fill rule picks it);
    stats gain gob, gob_ghsl, gob_thinned, parts, parts_parents, inferred, things {family: n}, settlement.
* **Full-tag store** `data/interim/osmfull/osm.sqlite` (pipeline/build/osm_full.py ingest; ~1.2 GB, not in git): table
  `feat(tx, ty, prov, fam, arch, otype n|w|r, oid, kind p|l|a|m, lon, lat, len_m, area_m2, geom, tags)`: every OSM
  object of a `catalog/osm_map.json` family with all its tags (JSON), its geometry (int32 1e-7° rings: n, lengths,
  pairs), its archetype, its province (COD-AB 2025 admin-1 index, 0.005° raster) and its z12 street tile (indexed);
  `meta(k, v)`: osm_date, pbf, provinces [[pcode, name, km²]], map_sha. Coverage: `data/interim/osm_coverage.json`
  `{version, osm_date, pbf, built, rules, families {fam: n}, archetypes {id: n}, provinces: [{id, pcode, name,
  area_km2, buildings, buildings_per_km2, building_cover_pct, building_parts, bld_levels_pct, bld_height_pct,
  bld_roof_shape_pct, bld_any3d_pct, trees, tree_species_pct, tree_rows_km, street_lamps, power_poles, power_line_km,
  traffic_signs, crossings, signals, bus_stops, benches, bins, hydrants, barriers, road_km, lanes_pct, maxspeed_pct,
  width_pct, surface_pct, sidewalk_pct, lit_pct, shops, food, amenities, worship, poi_opening_hours, landuse_areas,
  landuse_cover_pct, landuse_mapped_to_archetype, waterways, waterway_width_pct}]}` (road shares by length over car roads).
* **`web/data/catalog/osm_map.json`** (data, hand-written): `{version, rules, families: [{id, when: [{key: value |
  [values] | "*"}], arch (catalog id | null = a surface), keys, by?: [{key, map | ref (a tables name), prefix?}]}],
  tables: {tree_species, tree_vi}, pending: {ids (archetypes the catalog lacks yet)}, stand_in: {shapes: {id prefix:
  {shape, group?}}, lines: {id prefix: {shape, h}}}}`. First family whose `when` holds wins; tests/test_osmfull.py.
* **`web/data/catalog/infer.json`** (data, hand-written): `{version, rules, regions_from, settlement {city, town},
  height: [{id, nature, when {settlement?, area_m2?}, levels [lo, hi], level_m}], height_by_tag {rule, levels},
  roof {rule, default, <region>: {tube | tube_old | house | hall: {roof: share}}}, furniture {trees | poles | lamps:
  {rule, classes, every_m, sides, r, near_m}}, lanes {rule, per_direction}, zebra {rule, mapped_m, back_m, clear_m}}`. Precedence: measured > modelled > illustrative; every placed thing keeps its nature.
* **Plan things** (`detail/tiles.js plan(T, {…, rules: {infer, map}})`): `things.pts [[shape, x, y, yaw, nature,
  archetype id]]` (measured from the tile's things, dropped on a carriageway / in a building / in water: `stats.dropped`;
  the illustrative fill (place.js furniture with infer.json spacing, land-use trees) minus what lies within near_m of
  a measured thing of its group), `things.lines [[shape, h, xy]]`, `roofs` (the region's shares for geom.js),
  `stats.nature {measured, modelled, illustrative}`, `stats.rules {rule id: n}`. `detail/draw.js` draws the trees as
  the region's kit trees (countrydraw.js streetTrees: a mapped species' own archetype, else the country layer's rule)
  and every other thing, and a tree whose model is not in yet, as its archetype's stand-in (`SHAPES`, one InstancedMesh
  per shape and tile; benches, bins, hydrants, signs, shop signs … only within 240 m, phone 120 m); core/rules.js
  checks them (`thingProbe` + `check`).
* **Coverage** (build of 2026-11-30): 60,095 tiles of 67,004 selected, 275.2 MB (mean 4.6 kB, max 78 kB gzipped);
  182,000 km of streets (classes 2–6: secondary 7,844, tertiary 13,932, residential 131,225, pedestrian 66, service
  28,887) + 22,600 km of motorway/trunk/primary inside the tiles; 647,094 OSM buildings (25,588 with a height or
  levels, 611,216 more from GHSL) and 8,689,037 Microsoft footprints (none with their own height in the Vietnam
  partitions; 8,501,112 take the GHSL cell's), before
  the client's fit (which drops ~23 % of the ML footprints: those that clash with a mapped building, a street, a track or water; a 600-tile sample).
* **Coverage v2** (osmfull build of 2026-11-30, vnciv_streets_85b1aedf62, 6,763 s with 4 workers): 62,802 tiles of 67,569
  selected (+565 around world heritage sites and landmarks: Hội An, Mỹ Sơn, Tràng An …), 418.4 MB (mean 6.7 kB, max
  114 kB gzipped, none thinned); 692,293 OSM buildings + 2,404 parts (835 outlines replaced by their parts), 8,718,259
  Microsoft and 7,370,596 Google footprints (6,791,446 with a GHSL height); 778,575 rows with an infer.json height;
  things: 17,520 trees (+2,377 tree rows), 43,900 power poles / towers, 10,751 power-line pieces, 9,597 signals, 11,069
  bus stops, 440 shelters, 720 lamps, 655 signs, 847 benches, 210 bins, 146 hydrants, 22,818 barriers, 20,649 shops,
  20,126 food places, 20,148 other amenities, 4,404 places of worship, 1,095 markets; settlement 3,889 city / 16,626
  town / 42,287 rural tiles.
* **Manifest** `web/data/game/streets.json` (committed, ~6 kB; version 2 adds `infer: {file, map}` and totals buildings_gob, building_parts, buildings_inferred, things, settlement):
  `{version, built, build_s, osm_date, archive: {file,
  url, dev_url, bytes, sha256, …}, tiling: {scheme, world, z, side, half_m, pad_m, ctx_m, corridor_m, scene_r_m,
  max_tile_bytes, format}, rules, road_classes, sources, attribution, totals: {tiles, tiles_selected, city_tiles,
  city_empty: [[x, y]] (city-hex tiles with no street or building in the source), bytes,
  tile_bytes: {max, mean}, km_by_class, km_streets (classes 2–6), km_all, buildings_osm, buildings_osm_height,
  buildings_ms, buildings_ms_height, ms_thinned, tiles_thinned}}`.
* **Archive** `web/dev/streets/vnciv_streets_<sha256[:10]>.pmtiles` (gitignored, served at `/dev/streets/`), for R2 at
  `https://tiles.atlasvn.online/<file>` (immutable); the loader takes the local copy on localhost
  (`?country_tiles=r2|dev` forces one).
* **Roads alone**: `python -m pipeline.build.game_streets relay HCM|all [out.pmtiles]` lays only the roads and road graph of the
  live archive's tiles again (one province, or all: 5–15 min in place of 80) and leaves the live file.
* **Client** `detail/tiles.js` (pure, node-tested): `select`, `getTile` (range reads, LRU 40), `plan(T, {hole, clsAt,
  phone})` = the scenes' ground plan (`world/streets.js fitScene`: roads fitted between the mapped buildings, class 6
  too; ML footprints that clash dropped, in one global order so two tiles never keep both sides of a clash), the
  clearance space, `world/place.js furniture` (street trees, poles, lamps) and land-use trees (country.js
  `TREES_PER_CELL`, only ≥ 1.5 m off carriageways, out of buildings and water); what is drawn stays in the tile and
  out of the scene square shown; road pieces that end on the square's edge are stitched one-to-one to the scene's road
  ends of their class within 6 m (`clipRows`), so the roads meet exactly. `detail/worker.js` plans tiles off the main
  thread (`planTile`; started by game/index.js through `detail/spawn.js`; in-thread without a worker).
  `detail/draw.js` (three.js; a lazy chunk stream.js loads when the player comes within its range of the square's
  edge: tests/test_payload_budget.py `LAZY`): tiles within 6 map units (1.2 km; phone 3 = 600 m) while walking or
  driving (not at speed), drawn in idle slices of ≤ 8 ms (a generator: ground, ribbons by 150–400 rows, buildings by
  80–250 rows with their normals, one merged mesh, instances) once the z9 terrain under them is in, faded in over
  0.7 s (materials per tile) and out when dropped;
  sidewalk / kerb / carriageway / markings ribbons 0.35 m over the terrain; buildings by `geom.js buildings` with the
  look rows (facade and roof rules); low-poly trees (20-face crowns), poles, lamps. The country layer's houses, trees and road strips are
  masked under a tile once it has faded in (`detail/mask.js`: a shader test against ≤ 24 tile boxes, world positions
  taken back to the layer's frame). Each tile within 2.5 units (phone 1.5)
  runs its own shared sim (`core/simclient` scene `st:<x>/<y>`: same tile + time ⇒ same agents), drawn inside the tile
  (faded over 20 m at its edges). Off the square `world.setFar` gives the player's ground (the country terrain) and
  collision (the tiles' buildings); driving there uses the tiles' graphs (`nearRoad`). Walking is no longer clamped
  to the square.
* **Scene frame** (`logic.js frameOf`): a scene is cut in equirectangular metres about its origin; the map (country
  layer, street tiles, travel legs) is Albers, turned from it by the grid convergence (up to ~2.6° at Trường Sa) and scaled. An
  affine fit over the square (central differences at ±half_m) maps scene metres ↔ map metres: 0.31 m off at worst on
  a square's edge (Đà Nẵng), against up to 69 m (Trường Sa) with the plain scaling before. `toMap` / `toLocal` and
  world/place.js's use it; stream.js's root carries its inverse (the country layer, its sea, landmark sites and the
  street tiles are laid in map metres under it); rides and cruise roads are taken into the scene's frame.
* **Checks**: `node tools/validate_world.mjs --only-streets [--all-streets | --streets-blocks N]` (blocks of 3 × 3
  tiles in one frame: cross-edge clashes count; `seams`: every scene road end on its square's edge against the street
  tiles' road ends there: 63 scenes, 4,626 ends, 4,546 met with a gap of 0 m after stitching (≤ 0.5 m asserted), raw
  gap from the frames alone p95 2.7 m, max 6.0 m; 13 ends share a street road with another scene way, 67 have no street
  road of their class within 6 m), in `tests/test_validate_world.py`; `tests/test_game_streets.py`.

## Role-play driving (G5c: web/js/ext/game/drive/)

Pure ES modules (no DOM, no three.js, no `Math.random`): `roads.js` (road graph), `traffic.js` (AI agents),
`vehicle.js` (the player's vehicle, controls, parked vehicles), `cruise.js` (inter-province route + fast-forward).
Tests: `node web/js/ext/game/drive/drive.test.mjs` (synthetic roads, the committed hcm/hn/dn scenes, travel.json),
`tests/test_game_drive.py`. Frame everywhere: a scene's local metres (x east, y north), heading `h` = atan2 (0 = east,
counter-clockwise); the walking code's yaw (from north, clockwise) = `vehicle.toYaw(h)` = π/2 − h.

**Source**: speed limits from Circular 38/2024/TT-BGTVT (Ministry of Transport, in force 1 Jan 2025; art. 6 tables 1–2,
art. 9; read 2026-11-29 via luatvietnam.vn's copy of the text): inside a scene ("khu vực đông dân cư") 60 km/h on a
dual carriageway, 50 on a two-way road; outside, cars 90 / 80, buses and motorbikes 70 / 60; expressways 120.
Everything else is a stated game rule (illustrative), listed below.

**Rules** (in the file headers too):
* Graph: scene `roads` rows of class 0–4 (5 pedestrian is not driven); nodes = row ends and vertices shared by two
  rows (1 m); a row end within 3 m of another row's vertex or segment joins it there; crossings without a shared
  vertex are bridges/underpasses (no junction). Country lines (`buildTile().lines`, kind 1) are cut exactly at the
  scene square and a scene road ending at the square's edge joins the nearest country node within 60 m. Lanes per
  direction: motorway/trunk/primary 2, else 1 (3.25 m); driving on the right. "Dual carriageway" = motorway, trunk or
  primary (the data has no dual tag); country attr 0 (motorway) = expressway.
* Lights: nodes with 3+ roads where a secondary-or-bigger road meets another on the other axis (axes split at 45° from
  the biggest road); signalled nodes within 35 m share one controller; 60 s cycle per controller (25 s green, 3 s
  yellow, 2 s all-red per axis), offset by a hash. No signal data exists: illustrative.
* Traffic (`web/js/core/traffic.js`, run by the shared sim `core/sim.js`, in a Web Worker where the page can start
  one: `core/simworker.js`, `core/simclient.js`): IDM car-following behind the next body in the lane, obstacles (the
  player's vehicle or the player on foot, walkers on a zebra) and the stop line (≥ 5 m before the node, clear of the
  widest crossing carriageway, further back where two roads merge at a sharp angle, ≤ 20 m). A vehicle crosses its line
  only with a reservation of the junction for its path (granted when the light allows, no reserved path crosses it,
  the exit lane has room for the whole vehicle past the box, its body is clear along the turn); nodes joined by a link
  too short to wait on are reserved together. Red stops; yellow stops a vehicle that can stop comfortably (v² / 2b),
  the others go on. No light: give way per Law 36/2024/QH15 art. 22 (consolidated text 55/VBHN-VPQH, incl. Law
  118/2025/QH15, which leaves art. 22 unchanged): (1) the bigger road stands for the priority/main road (OSM has no
  priority signs: a stated rule), (2) else to the vehicle from the right, (3) at a roundabout to the one already in the
  ring (from the left); when every conflicting approach is standing still, the longest wait goes. Turning (art. 15(2)–
  (3)): from 120 m before the node a vehicle moves lane by lane toward the inner lane for a left turn, the kerb lane for
  a right turn (when the gaps are safe, until 35 m before it); at a light a left-turner gives way to oncoming traffic
  going straight on or right that reaches the line before it could clear the box. One that waited 15 s at a line that
  is not red picks another way on. Nobody is removed but at the map's edge; no body ever moves into another. Turns
  random (straighter and bigger roads likelier, U-turn only at a dead end). Kinds by `street/mix.js` `mixFor(year)`;
  speed = the limit × min(1, kind's relative speed) × a driver factor 0.85–1.0: AI never speeds. Spawn in the ring
  0.55–1 × radius around the focus, alpha 0 → 1 over 1 s; past 1.05 × radius alpha → 0 over 1 s, then removed
  (`FADE`). Known limit: ~2 % of vehicles stand still ≥ 60 s by the end of a 2-minute window (`validate_world`
  `stuck`): queues spilling back round a block, and bodies on two roads mapped closer than their widths without a
  shared node.
* Parked vehicles: kerbside on secondary/tertiary/residential scene roads, one per ~45 m per side, 15 m clear of
  junctions, never inside any road's lanes; 3 in 4 motorbikes.
* Cruise: planned on travel.json `road` legs (Dijkstra by `km`): the same legs as journey.js, quests and the Worker. A
  leg is an expressway leg when `via[0]` starts with `CT.`, else national: cruise at the rural limit (expressway 120,
  else the two-way row 80 for cars, 60 for buses; motorbikes 60 on every leg). The leg's drawn `path` is stretched to
  its `km` (`scale`, 1.00–1.06 on HN → HCM). Fast-forward: real duration ≈ 20 s + 0.15 s/km (25–90 s), factor ≤ 150,
  eased in over 3 s and out over the last 3 s of each leg; distance = speed × game time exactly; each leg's real time
  is ≥ the Worker's `minTripMs` (checked in the tests).

**API**
* `roads.buildGraph(scene.roads, {lines, half})` → `{nodes [{x, y, e, light?}], edges [{id, a, b, pts, cum, len, cls,
  lanes, urban, dual, expressway}], near(x, y, maxD) → {e, s, d, side, x, y} | null, stats}`. hcm ~15 ms, dn (5 km)
  ~30–90 ms on desktop: build once per scene, at idle or in a worker (plain data in, plain data out except `near`).
  `pointAt(e, s, dir, off)`, `laneOffset(i)`, `limitOf(e, group)`, `lightAt(g, node, edgeId, t)` →
  green|yellow|red|null, `route(g, fromNode, toNode)` → `[{e, dir}]` (A* by time), `LIMITS`, `LIGHT`.
* `traffic.createTraffic(g, {seed, max, radius, year, tourist})` → `sim`: `populate(focus)` once, then per frame
  `step(dt, t, focus, obstacles)` → `[{type: spawn|despawn, id}]`; `sim.agents[]` carry `{id, kind (street/mix VEH
  index), group bike|car|big, len, x, y, h, v, alpha, state}`: draw as instanced meshes (G5a's vehicle models by
  `VEH[kind]` → nearest drivable model) with `alpha` as opacity / dither; `sim.max` is settable (device budget:
  ~150 desktop, ~60 phones). `obstacles` = `[{x, y, v, r}]` (pass the player's vehicle, or the player on foot on the
  carriageway). `t` = the game clock in seconds (lights). ≈ 0.06 ms per step for 120 agents in node (p99 < 0.6 ms).
* `vehicle.createVehicle(kind, x, y, h)` (`KINDS`: scooter, underbone, sedan, suv, bus), `stepVehicle(st, input, dt,
  {graph, hit, others})` → events `bump` (`with`: "building" | agent/parked id, `speed`) and `honk`; reads back `x, y,
  h, v, steer, lean (bikes), spin (wheel angle), limit, onRoad, hint {dx, dy, dh, dir}` (HUD: speed, limit sign,
  `overLimit(st)` km/h over; lane-keeping arrow from `hint`). `hit` = `logic.blocker(...).hit`; `others` = agents and
  parked as `{id, x, y, r}`. Bumps never damage: the vehicle bounces and slows.
* Controls: `keyInput(heldCodes)` (W/↑ throttle, S/↓ brake then reverse, A/D or ←/→ steer, Space handbrake, H honk);
  E enter/exit, F fast-forward, C camera are edge-triggered in the mode. The mode feeds the keys through
  `touchInput({stickX, gas, brake, handbrake, honk})` (A/D as stickX; the 3D is desktop-only since 2026-12-08: no
  joystick or touch buttons).
* Parked / enter / exit: `planParked(g, seed, {near, radius, cap})`, `nearestParked(list, x, y, 3)`, `enter(list, p)`
  → vehicle state, `exit(list, st, hit)` → `{x, y, yaw}` (null while |v| ≥ 1 m/s; the vehicle stays parked).
* Cruise: `planRoute(travel, from, to)` → `{legs [{leg, from, to, path, km, scale, cls}], km}` | null (no road to the
  islands); `createCruise(route, {group, ff, maxFactor})` → `step(dtReal)` → `{x, y (atlas map units: logic.toLocal
  for a scene, or the country frame), h (map frame, y north), leg, km, gameS, realS, factor, v, done, arrived [scene
  ids]}`; `cruise.ff = false` drops to 1× (eased). `minRealS(km)` mirrors the Worker's check.

**For G5d (wiring; world.js / mode.js are not touched by G5c)**: build the graph when a scene loads (plus the z9
country lines around it when the streamer has them; rebuild when the country cover changes); one `createTraffic` per
scene with the player as focus and obstacle; `planParked` near the start (re-plan every ~300 m like the local life);
E near a parked vehicle → `enter`, swap the walking controller for `stepVehicle` and the camera to a chase camera;
`bump` → a short shake + G5a's bump/honk emote; F on a road leg → `planRoute(travel, scene, next)` and
`createCruise`: drive the vehicle from `step()` each frame, stream `country.around()` at `toLocal(x, y)` (at the top
factor the vehicle covers up to ~3 km per real second on an expressway: draw z7 tiles only while the factor is > 20,
z9 again as it eases out), advance the game clock by `gameS`, and call `play.entered(id, leg.id)` for each id in
`arrived` (the Worker scores it as a road trip). Leaving fast-forward hands the vehicle back to `stepVehicle` at the
cruise position and heading (convert with `toLocal`). Debug page used for the screenshots: scratchpad
`phaseG5/drive/drive.html` (served with `node serve.mjs 8793`, `?city=hcm&x=&y=&r=&n=&t=`).

## Role-play people (G5a / humans: tools/blender/chars.py, humans.py, mh.py; web/js/ext/game/chars.js)

The contract is `web/assets/game/chars/CHARS.md` (format, options, budgets) and `chars.json` version 2. In short:
* Bodies are MakeHuman 1.x CC0 data (pinned commit, fetched to `data/raw/big/makehuman`, licence in
  `web/assets/game/LICENSES/`); clothes, hair, props, vehicles and every clip are made in code. One 41-bone skeleton
  (body, jaw, two bones per finger, áo dài spring bones), LOD0 UVs + fabric ids + morphs blink/smile/talk, hair cards,
  procedural WebP textures in tiers s / m and the face tier f (`chars/tex/lod.json`; `faces.glb.gz` + face textures,
  real quality, near figures only, `Character.face(on)`), smooth skinning (≤ 4 bones), LOD0 (near, skinned) + LOD1 / LOD2 (far crowds, baked
  poses), people `COLOR_0` alpha = (tint + 4 × material) / 16 (tint 1 paint A, 2 paint B, 3 skin tone; material 0 hard,
  1 skin, 2 cloth, 3 hair).
* Áo dài panels, long tunics and skirts lie on what is under them and fall plumb from the widest point (`humans.py fall()`: never a hollow
  or an outline between the legs), take the leg's own turn as gradually as the leg does (`chars.py skirt_w()`), and hang by
  `chars.js hang()`, near and far alike. `web/js/ext/game/panels.test.mjs` measures it in eleven clips: standing, the front panel of
  an áo dài is at most 3 cm off belly and thighs; nothing of the body comes through.
* `character(id, {paints, skin, hair, hat, build})`; `setCharQuality("real" | "clean")` (auto "clean" on small devices);
  `Crowd` members may carry `skin`; `Crowd` options `lod2R`, `shadows` (live.js: off for far figures on phones), `renderer` (impostors beyond lod2R). Seated clips draw the figure at scale 1 (the seats are real size).
* Streaming (tools/chars_split.py): the people ship as parts, each ≤ 200 kB gz: `loadChars()` fetches `BASE_FILES`
  (people-base: skeleton, clips, props, LOD2; people-lod1 + people-lod1b, 12 characters each; vehicles), `loadChar(id)` that character's LOD0 + its body's
  hair (`charFiles(man, id)`) for the player (live.js `init(code)`) and for crowd members within nearR (they stay LOD1
  batches until it lands); `character(id)` is null (and starts the load) until then. `texFiles(tier)` lists a texture
  tier's files ("s" clean, "m" real, "f" the face tier) as the loader fetches them. faces.glb.gz (face tier, real
  quality, near figures, on demand) is lazy, cap ≤ 1 MB (owner 2026-12-09; was 450 kB).
* Budgets (test): each eagerly fetched part ≤ 200 kB gz; the whole set of meshes ≤ 3.0 MB (every character's LOD0 and
  all hair: what a long visit may pull, never at once); with the "m" textures ≤ 3.2 MB, with "s" ≤ 3.05 MB; LOD0 ≤ 10k
  triangles, LOD2 < 600 per character; meshes + m + the face tier ≤ 3.6 MB (21 characters; owner 2026-11-30: totals may rise, loading stays lazy).

## The two heroes (tools/blender/hero, web/dev/hero.js, hero_moves.js; test page web/dev/hero.html, not wired yet)

Two invented Vietnamese superheroes in nón lá and a flag cape: M "Đông Sơn" (face C) and F "Áo dài" (face A). They wear the game's
41-bone skeleton and play its clips. The travel mode takes them in like this:

```js
import * as C from "../js/ext/game/chars.js";      // configure() done, as in the game
import { hero } from "./hero.js"; import { moves, shot } from "./hero_moves.js";
const h = await hero(C, "F", { base, lod: 0 });    // base: the site's root; lod 1: the far figure (no whole hair, no change of clothes)
scene.add(h.root); h.cloth(scene, chain, renderer); // the cloth's own meshes; chain: the post chain (velocities), or nothing
const m = moves(h, scene); m.place(x, y, z, yaw); m.reset();
const off = h.on((move, stage) => …);              // returns the way to stop listening
h.play("transform");                               // see below; a move may break off any other
h.update(dt, wind);                                // each frame: bones, eyes, then cloth; wind: Vector3 (m/s, the air's own)
h.dispose();                                       // takes the figure, cloth, light, dust and materials away (geometry stays cached)
```

* `h.play(name)`: transform (change of clothes, 1.6 s), crouch, leap, fly (loops; steer with `m.bank` rad, `m.brake` 0..1,
  `m.fly` height in m, `m.place` each frame), land, rise, idle, or any shared clip (walk, run). Asked for a ground move in the air, it lands
  first; asked to fly on the ground, it leaps first.
* Events `(move, stage)`: every move tells `start`, and those that lead on by themselves (transform, leap, rise) `done`; between them transform `strike`, `dressed`; crouch
  `low`; leap `takeoff`, `air`; land `impact`, `settled`; rise `up`. Sound, dust and camera shake hang on these.
* `m.dress(false | true)`: everyday clothes or costume at once. `h.lookAt`: a world place the eyes seek (null: ahead).
  `h.puff({at, v, r, T})`: a push of air (a passing bus). `h.wet` 0..1: rain on the cape. `h.gust` 0..1.
* `shot(h, camera, A, B, walls, over)` → `{update(dt), camera(dt), skip(), done, t, T}`: the unbroken journey. Per frame: `s.update(dt)`,
  `h.update(dt, wind)`, `s.camera(dt)`. It ends behind the hero, where the game's camera stands. `over(skipped)` is called once.

| File (web/assets/game/chars) | What | Size |
|---|---|---|
| `hero_m.glb.gz` | him, near (41,875 triangles) and far (11,337 with the near cape, which is cloth at any distance) | 2.93 MB |
| `hero_f.glb.gz` | her, near (42,033 triangles) and far (11,487, the same) | 2.16 MB |
| `hero_m_hair.glb.gz`, `hero_f_hair.glb.gz` | the whole hair before the hat (shape only: 17,901 and 13,855 triangles) | 0.26, 0.21 MB |
| `heroes.json` | the values below | 2 kB, in git |

All GLBs are over 200 kB: not in git, on the CDN at release (`tools/store.py web-scan`). Load them only when the travel mode is chosen.
Build: `HEAD= blender -b --factory-startup -P tools/blender/hero/geo.py -- F F.npz`, then `bake.py F F.npz OUT`; the whole hair with
`HEAD=1` and `bake.py F hair.npz OUT hair`. The faces not chosen stay as sources (`FACES` in geo.py; `FACE=b` builds one).
Check: `tools/blender/hero/check_moves.py`.

What an asset manager can edit in `heroes.json`, no build needed:

| Key | Meaning |
|---|---|
| `figures.M/F.name, file, hair, rig` | shown name; GLB names without `.glb.gz`; the shared character under the costume |
| `figures.*.skin` | skin tone of the everyday figure's arms and neck (must match the face's map) |
| `figures.*.lids, smile` | upper lid at rest (0 wide open … 1 shut), smile in the moves |
| `light.line, pestle` | colour of the climbing line and of the pestle (linear RGB, over 1 = glows) |
| `light.ground, ground_power, ground_reach` | light of the drum's face on the figure: colour, strength, reach (m); strong and wide, it colours her tunic like skin |
| `flight_height` | height at the top of a leap (m) |
| `moves.<name>.keys` | `[time s, pose, ease io/in/out/lin, stage told]`; poses are `K` in hero_moves.js |
| `moves.<name>.then, loop, light, rise, fall` | what follows; loops; seconds between which the line climbs; when it leaves or reaches the ground |
| `shot.length, leaves, arrives, banks` | seconds of the whole, of take-off and of touch-down; roll in the turn (rad) |
| `shot.moves` | `[time, move]` |
| `shot.looks_at_camera` | `[from, to]` seconds in which the eyes seek the camera |
| `shot.camera` | `[time, round from the front rad, up rad, distance m, looks at m over the hips, lens °]` |

Needs a build (geo.py, geo_const.py, paint.py): face and figure (`BODY`, `FACES`), brows, lids, lips (`BROW`, `LID`, `LIPS`), skin and
cloth colours, embroidery, hair cut (`comb`), cape size. The flag's colours, star and proportions are not for editing; `bake.py` checks them.

## Role-play locals (G5b: pipeline/build/game_npc.py, web/js/ext/game/npc/)

Fictional people with a life and a place: a persona drawn from the province's statistics, a daily schedule, a dialogue
tree with preset questions (no free text) whose every line carries a source, local-only memory. Pure modules (no DOM,
no three.js) except `ui.js`. Privacy: no real person; no ethnicity, religion, politics, health or gender field; age and
job never leave the page.

    uv run python -m pipeline.build.game_npc      # < 1 s → web/data/game/npc.json (~31 kB); after game_quests

* **npc.json** `{version, built, sources, source_info, rules: {persona, names, age, jobs, hometown, schedule}, names:
  {surnames: [[north spelling, south spelling, share %]] (16, Vietnamese Wikipedia's table from "100 họ phổ biến ở Việt
  Nam", 2022; source `wikipedia_vi_surnames`, pipeline/sources_game_npc.py), middle, given (illustrative, gender-neutral,
  no Văn/Thị)}, national: {factory_share}, provinces: {abbr: {name, region (quests.json, 16.2°N), scene (centre id), age:
  {child, working, elderly}, jobs: {pupil, student, homemaker, retired, factory, office, trader, teacher, doctor, fisher,
  farmer, worker} (sum 1), counts, years, formers: [[former province, population share]]}}}`. The weights' rules are in
  the file (NSO appendix tables in data/stats/p34, the 2024 intercensal age table, PX-Web V02.42).
* **persona.js** `makePersona(N, abbr, key)` → `{id, key, province, name, short, age, group, job, hometown, temperament,
  speech, look}`; deterministic per key (G5d: key = `${scene}:${crowd slot}` or a streamed cell id). `look` is an int seed
  for G5a's outfit/hair. `FIELDS` lists the only allowed fields.
* **schedule.js** `daySchedule(p, dow)` → `[{from, to, place, act}]` covering 0–24; `whereAt(p, ms)`; `PLACES` = home |
  work | market | school | leisure; `WORK_KIND[job]` = field | harbour | shop | factory | office | school | clinic |
  street | campus (where G5d spawns "work"). School hours from hcmc_school_hours, market/field from people/plan.js,
  boats from dusk; the rest illustrative.
* **memory.js** over the GameState's `npcs: {id: {met, days, day, last, topics}}` (300 most recent): `meet`, `heard`,
  `recall`, `relation` (= distinct days talked, ≤ 5; ≥ 2 opens the "where do you like to go" tip).
* **dialogue.js** `createTalk({persona, N, D?, idx, Q?, C?, scene?, now?, storage?, cityName?(id), questText?(q)})` →
  `{start(), choose(id)}` (async) → turn `{lines: [{text, src: {label, url}}], choices: [{id, label, icon, asked}],
  action?, end?}`. `D` = what ext/npc/lines.js reads (states, sources; + raw, grid, seasons, living, history, disasters
  for the season/history topics); `C` = the scene JSON (landmarks, markets); `questText` = play.js `text(q)` bound (G3's
  own quest text; a short fallback otherwise). Lines without a source are dropped. Built-in topics: me 10, day 20, tip
  25, place 30, season 40, economy 60, history 70, quests 80 (follow-up action `{type: "quests", quest: id}`).
  **Topic registry (G5e)**: `registerTopic({id, order, icon, label(ctx), when?(ctx), answer(ctx)})` → remover; answer
  returns lines or `{lines, follow: [{id, label, action}]}`, sync or a Promise; ctx = `{persona, P (npc.json province),
  N, D, idx, Q, C, scene, now, rec (memory), rel}`. `registerGreeting(fn(ctx) → line | null)` adds a sourced line after
  the hello (e.g. a regional greeting). `listTopics()`, `unregisterTopic(id)`.
* **ui.js** `mountTalk(host, talk, {onAction(action), onClose()})` → `{el, close}`: a panel at the bottom centre of host
  (CSS injected once, `npc-*` classes), keys 1–9 and Esc (captured while open), every line with its source link.
* **G5d wiring**: on E near a `{kind: "local", i}` walker: `p = makePersona(N, stateAbbr, cityId + ":" + i)`, `talk =
  createTalk({persona: p, N, D: {states, sources, raw, grid, …}, idx: stateIdx, Q: play.Q, C, scene: cityId, storage:
  localStorage, cityName: (id) => s.cityName(id), questText: (q) => play.text(q)})`, `mountTalk(s.el, talk, {onAction:
  (a) => a.type === "quests" && play.dialog("today"), onClose: () => s.canvas.focus()})`; `whereAt(p, now)` places walkers.
* Tests: `node web/js/ext/game/npc/npc.test.mjs [vi|en]` (tests/test_game_npc.py runs both).

## Role-play culture (G5e: pipeline/build/game_culture.py, web/js/ext/game/npc/culture-topics.js)

What a traveller can eat, watch, join, ride and look at in each province, every item with its source page, licence and
retrieval date. Sources in `pipeline/sources_game_culture.py` (culture_unesco_ich, culture_wikipedia_vi,
culture_wikipedia_vi_api, culture_wikidata); it also reads geo.json, seasons.json, wonders.json and NSO V02.09.

    uv run python -m pipeline.build.game_culture      # ~15 s → web/data/game/culture.json (~440 kB, ~70 kB gzipped)

* **culture.json** `{version, built, sources, source_info: {id: {title, publisher, url, license, retrieved}}, rules
  (one text per category: places, regions, ich, dishes, crafts, festivals, landscapes, markets, architecture, phrases,
  people, activities), acts: {category: eat|visit|join|watch|view|ride}, phrase_areas: {area: [former ISO]}, ich,
  dishes, crafts, festivals, landscapes, markets, architecture, phrases, provinces, stats}`.
  - Every item: `{id, vi, en?, states: [34-province abbr], formers: [former ISO], url (the row's page), wiki? (its own
    Vietnamese Wikipedia article), src (source id)}` and, with a position, `at: {cell, x, y (atlas map units), lon, lat,
    state, former}`. Extra per category: **ich** `kind, list (representative|urgent), year, basis, festivals`;
    **dishes** `kind, group, regions, national, dvi/den (Wikidata description, CC0), wd`; **crafts** `kind` (craft
    word); **festivals** `cal, month, day (lunar), solar {year: date}, approx`; **landscapes** `kind (bay, beach, cave,
    waterfall, pass, lagoon), dvi/den, sitelinks, wd`; **markets** `kind: floating`; **architecture** `dvi/den (own
    words), quote (checked phrase of the article), national, region, examples: [{vi, wd, at|null, states, url}],
    own_words: true`.
  - **phrases** `[{id, bac: [words], trung: [{words, area|null}], nam: [{words, area|null}], en, url}]`: polite rows of
    the dialect table only.
  - **provinces** `{abbr: {name, formers: [[ISO, name, NSO region, dialect bac|trung|nam|null]], ich, dishes, crafts,
    festivals, landscapes, markets, architecture (item ids), sights (seasons.json ids), wonders (wonders.json World
    Heritage and national-park ids)}}`.
  - No person and no sensitive attribute; ethnic cultures appear only as UNESCO and the articles name them, in neutral
    words. Descriptions are Wikidata's (CC0) or our own; Wikipedia and UNESCO text is never copied.
* **How to use it**
  - **NPC topics (G5b)**: `installCultureTopics(loadCulture())` from `culture-topics.js` registers six topics (food 14,
    craft 16, festival 17, scenery 18, buildings 19, heritage 21; each shown only when the persona's province has items)
    and a greeting hook: a local whose hometown (former province) is Central or Southern says one regional word from
    `phrases` (area form when the hometown is in it). Items are ranked province-only first, then the hometown's former
    province, then picked by a seed of the persona (stable per person). `remove()` unregisters; `remove.ready` resolves
    when registered. Helpers: `itemsHere(C, ctx, cat)`, `homeFormer`, `nextDate(festival, now)`, `regionalGreeting`,
    `srcOf(C, item)`.
  - **Points of interest (G5d)**: items with `at` (landscapes, festivals, OSM crafts, floating markets, architecture
    examples) are placeable in the world at `at.x/at.y` (or lon/lat); items without a position belong to the province
    only (offer them through NPCs, a province card or the journal, not as a map pin).
  - **Activities**: `acts[category]` names the verb: eat a dish (at a market or stall in a province listing it),
    watch a performing-art element, join a festival on its `solar` date (± a few days), ride a boat at a floating
    market, view a landscape (photo spot), visit a craft village or a building type's example.
  - **Travel journal**: topic follow-ups return `{type: "journal", entry: {kind: dish|craft|festival|view|market|
    architecture|heritage, id, name, url}}`; the journal keys entries by `id` (stable across builds while the source row
    keeps its name) and shows `url` as the citation. Stamps stay in passport.json.
* Tests: `tests/test_game_culture.py` (sources, licences, dates, unique ids, positions inside their province's hexes,
  index consistency, no sensitive fields, polite phrases) and `node web/js/ext/game/npc/culture-topics.test.mjs [vi|en]`
  (every topic of every province answers with sourced lines; run by the Python test).

## Role-play seamless world (G5d: web/js/ext/game/mode.js, stream.js, live.js, journal.js, ride.js; worker/presence.js)

One open world instead of scene loads: only the first entry shows a loading screen; later scenes are built under a
short canvas fade while the country layer, the renderer and the player's figure carry on.
* **Streaming (`stream.js`)**: the country layer (G4 tiles, `country.js`) streamed around the player on every device in
  distance rings (`RINGS`: desk z9 within 9 map units, z7 to 25, z5 to 40; phone 5/10/16; `fast` (a ride or a cruise over ×20)
  keeps z9 within 6 units on desktops, z7/z5 only on phones as G5c asks; `air` z7/z5). One frame per scene (`setFrame`: the scene's map point is local (0, 0), tiles keep
  their own corner so a train 1,700 km away does not jitter). New tiles fade in over `FADE` 0.7 s, replaced ones fade out
  after their cover is in. Builds run in idle time, one tile per slot. The scene's square (+560 m) is cut from the tiles
  (the diorama draws its own ground). Strips (roads, rail, rivers, a cruise's road) face up (`stripGeo`). `heightAt(X, Y)` gives the ground for rides and cruises outside the square.
* **Locals, traffic, vehicles (`live.js`)**: walkers keep `world.js`'s plan f(time, seed); within the crowd ring
  (phone 110 m, desk 150 m) they are rigged chars.js figures scaled in at the edge (world.js shrinks its own figures
  there: no pop). Walker slot i of scene s is persona `makePersona(npc.json, province, "s:i")`; its age group and job
  pick the figure (`charFor`). E beside a local opens the G5b dialogue (+ G5e culture topics) and the local stops and
  faces the player. One `drive/traffic.js` sim on the scene's road graph (built in idle time) owns the streets within
  250 m (phone 160 m), with the player as focus and obstacle; world.js draws its agents scaled by their alpha. Parked
  motorbikes and cars (`planParked`, re-planned every 300 m) are drawn near the player; E gets on, E (stopped) gets off.
  Player speeds: walk 2.5 m/s (brisk), run 5 m/s (Shift); the gait clip and its timeScale
  follow the speed (`chars.js gaitClip`, feet planted; a walk below WALK_MAX 3.2 m/s, so 2.5 is a brisk walk). Keys forward + a side turn the view with the walk. The player's figure takes the
  whole look code (`lookChar`: outfit → character, colour, hair, hat, skin tone, build); locals' skin tone `skinFor`.
* **Travel**: every travel leg is ridden in the world (`ride.js createRide`): train, coach, ferry or plane on the
  draped leg with a chase camera, 20 s + 0.15 s/km (25–90 s), never under the Worker's minimum for the leg; the next
  scene is built where it stops (`enter(id, {arrive})`). On a vehicle, road legs can be driven (`drive/cruise.js`,
  one leg, the leg's speed limit, F toggles fast-forward, eased to 1× before the end; arrival still riding).
  Motorbikes may not use expressway legs (first `via` ref `CT.`): Law 36/2024/QH15 on road traffic order and safety,
  Article 25(3), https://thuvienphapluat.vn/van-ban/Giao-thong-Van-tai/Luat-Trat-tu-an-toan-giao-thong-duong-bo-2024-so-36-2024-QH15-444251.aspx
  (fetched 2026-11-29). The atlas fly-over stays only as the fallback when a ride cannot be built.
* **Presence by region cell**: the room is `c<ix>-<iy>`, the 25.6 km cell (128 map units, one z7 tile) holding the
  scene's centre (`net.cellOf` = `presence.cellOf`); positions are metres east / north of the cell's centre (|x|, |y| ≤
  16,000). Scene ids stay valid room keys (older clients). Shards (`~n`) and parties work as before (a party's `where`
  still names the scene).
* **Saves**: `save.pos` = `{city, x, y, yaw, map: [x, y]}` (scene metres and the world point in atlas map units).
* **Travel journal (`journal.js`, localStorage `vnciv-game-journal`, this browser only)**: `{v: 1, photos: [{src
  (480 px JPEG data URL), city, place, at, x?, y? (atlas map units where it was taken), wx? {t, mm, cloud} (the live
  weather there then, when fresh)}] (last 12; the oldest go first when storage is full), items: {id: {kind, name,
  url (https only), city, at}} (G5e follow-ups), people: {persona id: {name, province, city, at}}}` (no age, job or look).
  📸 / C: a camera mode (UI hidden, frame overlay). 📔 / J: the notebook (below), shown in the game's dialog.
* Tests: `node web/js/ext/game/world.test.mjs` (via `tests/test_game_world.py`).

## 📔 Sổ tay của tôi (web/js/ext/notebook/; the one personal entry)

One feature, one opener per surface: `#btn-notebook` (⋯ menu, `data-opens="notebook"`) in the atlas, the game's 📔
(`data-opens="notebook"`, key J) in the role-play; both call `app.notebook.open({game?, tab?})`. Atlas: mode
`notebook`, a left dock; game: the same panel in the game dialog. `index.js` (startup) holds only the menu item, the
`pc=` hash key and the opt-in pins; `panel.js` loads on first use.

* **Tabs**: 📍 places (P2), 🧭 trail (A2), 💌 postcards (P3), 🖼 my photos (P5), 🗓 itinerary (B5), 🍜 dishes.
* **Storage (this device only; `store.js`)**: localStorage `vnciv-notebook` = `{v: 1, places: [{id, kind: born|lived|
  visited, from, to (years or null), label, sub, old (pre-2025 commune code), unit (2025 code), parts ([2025 codes]: a
  split commune whose part is not known), addr, x, y (map units), at}], food: {dish id: ms}, cards: {photo at: note},
  plan: {start, days, month, interests}, show}`; IndexedDB `vnciv-notebook` / `photos` = `{id, name, taken, lat, lon,
  x, y, w, h, added, blob (≤ 1280 px JPEG, re-encoded: no EXIF)}`. Export = `{app, v: 1, exported, notebook, journal,
  photos: [{…, src: data URL}]}`; import merges and re-checks every field; Delete all clears both and the game journal
  (not the game save).
* **P2** (`mem.js`): old names from `former.json` (`former`, `districts`, `provinces`), new from `communes.json`. "Now
  in" only from `former[i][5]` (sole); a split unit lists the units with resident shares (w, a, p, r) and asks the reader
  to pick by address; unmatched = not said. "What changed since" the place's last year: `living_roads.json` links opened
  after it within 25 km (names from `infrastructure.json` roads) and the 2025 unit's population and area.
* **A2**: the GameState's stamps (city:<id> in order → the map line through `game/manifest.json` cities; landmark stamps
  named from `game/passport.json`) + the journal; the share card is `journal.js` drawJournal.
* **P3**: from journal photos; `drawCard` 1200 × 800 (stamp, postmark: solar date, lunar day/month and can–chi year from
  core/clock lunarDate, the weather stored with the photo). Link `#pc=<base64url JSON {v: 1, p, c, x, y, t, w: [°C, mm/h,
  cloud %] | null, n (≤ 140)}>`: decoded and range-checked (`decodeCard`), shown read-only in the dock, map flown there;
  it writes nothing to the reader's storage and never opens the game.
* **P5** (`exif.js`): APP1 Exif → GPS IFD (1–4) and DateTimeOriginal (read as Vietnam time); the role-play hangs the
  photos whose map point is inside the scene square as framed pictures (`game/myphotos.js`, ≤ 24 per scene).
* **B5** (`plan.js`): `game/travel.json` legs between the 63 province scenes (islands left out), Dijkstra by km; one
  stop a day, greedy on interest ÷ (1 + km / 150), next stop ≤ 500 km of legs, a province counted once (then × 0.2).
  Interest per scene from `game/culture.json` provinces (dishes, crafts, landscapes), festivals whose solar date falls
  in the month, `seasons.json` sights in the month within 150 km, passport stamps; `seasons.json` storms flag the
  month's most-hit provinces. "Play it" = `app.game.open({city})` (the game suggests the route; no teleport).
* **Dishes**: `game/culture.json` dishes; ticked = noted in the game journal (🎮, fixed) or ticked by the reader.
* **Map marks** (overlay `notebook-pins`): places, own photos, the trail line, the itinerary, a postcard's spot; drawn
  only while the notebook is open, or always when "Show my places" (`show`) is ticked.
* Tests: `node web/js/ext/notebook/notebook.test.mjs` (via `tests/test_notebook.py`); regress "notebook: …" and the
  one-opener states.

## Role-play life (playlife: pipeline/build/ext_playlife.py, web/js/ext/game/life/)

Contextual only (no button, no menu): everything is reached through the E prompt.
* **life.json** (`web/data/game/life.json`, ~4 kB): `{version, built, sources, rules: {interiors, activities}, interiors:
  {pagoda|dinh|market: {templates (landmarks.json template), sacred, url, quote}, garden|stilt: {places: [{name, name_en,
  map: [x, y] | scene + x, y, url}], sacred, url, quote}}, activities: {trungthu: {kind, lunar: [8, 15], before: 3,
  from_h: 17, url, quote}, banhchung: {kind, before_tet: 7, url, quote}, rice: {kind, cls: 2, stages: [plant, harvest],
  src}, thung | pottery: {kind, radius_m, places: [{name, map, …}], url, quote}}}`. Each `quote` is word for word from
  its Vietnamese Wikipedia article (the build checks it; `tests/test_playlife.py` again when the raw files exist).
* **services.json** (`web/data/game/services.json`, ~15 kB, `uv run python -m pipeline.build.game_services`):
  `{version, osm_date, sources, rules, scenes: {scene id: {clinic | police | pho | repair | tailor: [[x, y, name] … ≤ 6]}}}`, scene metres.
  The game stands its places in the rows of plain houses, facing their street, near such a site where there is one (the one rule: social/hub_sites.js; count: `ALL=1 node web/js/ext/game/social/hub_sites.test.mjs`).
* **mapillary-signs/*.geojson.gz**, property `h`: the way the sign's face looks (compass degrees, Mapillary's
  `aligned_direction`; `python -m pipeline.build.mapillary_signs facing`). Checked on 77 signs against the photos they were found in:
  within 45° of the way to the camera in 74, never opposite. A sign without it: whom it faces is worked out (`world/mapillary.js`).
* **left_out.json** (`web/data/signs/left_out.json`, `tools/signs41/left_out.py`): `{sources, scenes, codes: {code: {kept, turned,
  out, measured}}, outside, wards: {ward id: [[code, against_map | no_sense | beside, n] …]}}`, the photographed signs traffic
  has to obey in the scene squares; those left out are listed in the asset manager under "Còn thiếu". `against: [[code, lon, lat, last
  photographed | null, OSM way, scene] …]`: each `against_map` one, evidence that the road's rule may be newer than the map.
* **crossings.json** (`web/data/game/crossings.json`, ~190 kB, `uv run python -m pipeline.build.game_crossings`):
  `{version, osm_date, source, rules, totals, rows: [[lon, lat, barrier, lamps, bell] …]}`, every level crossing of OSM.
  barrier: 0 not mapped, 1 none, 2 half, 3 two halves, 4 full; lamps, bell: 0 not mapped, 1 none, 2 there. Planned per scene by
  `world/crossings.js`, drawn and moved by the trains' timetable in `systems/crossings.js`.
* **rail_decks.json** (`web/data/game/rail_decks.json`, ~55 kB gz, `node tools/rail_decks.mjs <streets archive> --part i/n -o part.json`,
  then `--join`; again for every new street archive): `{version, source, archive, rules, tiles: {"x/y": [[bridge, 1 deck | 0 street, OSM
  way | 0, x, y, h, dx, dy, dh, …] …]}}`: how high (cm over the ground) the streets' bridges over railways lie and the streets that climb to
  them, worked out over the whole line across the tiles; x, y in dm of the tile's frame, each point less the one before. `detail/tiles.js
  loadDecks` hands a tile its rows, `world/bridges.js` storedDecks draws them; a tile raises only bridges that are not in it. Count:
  `node tools/rail_bridges.mjs <streets archive> [--old]`.
* **C10 interiors** (`life/index.js`, `life/interior.js`): a door prompt at every scene landmark whose template has an
  interior (reach = the outline's farthest vertex + 6 m, 20 without one, ≤ 60) and at the listed places; inside, a room
  of its own (one style per type, kit culture packs + procedural textures, illustrative) drawn by the world's renderer
  instead of the city; first person; walk only in sacred halls (pagoda, đình) and the ambient sound at 30 %; E at the
  door or Esc goes out. The first visit of each place notes `{kind: "architecture", id: "in:<type>:<name>"}`.
* **C11 activities** (`life/logic.js` `actsHere`): from the world clock (`core/clock.js` worldAt: lunar date, days to
  Tết, the month's rice stage) and where the player stands (a market, the country class under them via `stream.classAt`,
  water near a named basket-boat place); 3–4 steps, one E each; the last notes `{kind, id: "act:<id>:<place>:<year>"}`
  in the journal (done this year: not offered again).
* **P4 locals remember you**: a `registerGreeting` hook; a local talked to on 2+ days mentions the latest journal item
  and suggests a dish of their province not yet in the journal (culture.json, with its article). Read on the device.
* Tests: `node web/js/ext/game/life/life.test.mjs`, `worker/g4b.test.mjs` (the stop message), `tests/test_playlife.py`.

## Role-play look (web/js/ext/game/look/, tools/lod.py, pipeline/build/game_look.py)

One asset set, two looks. **real** ("Chân thực"): MeshStandardMaterial twins (roughness/metalness from
`material.userData.pbr`, default 0.88 / 0), the hour's sky as image-based light (PMREM of the sky dome, desktop;
`scene.environmentIntensity` 0.3), 2048 px soft shadow map (1024 on phones), the post chain (depth AO, gentle depth of
field, bloom, grading), ACES tone mapping, pixel ratio ≤ 1.75 (phone 1.25). **clean** ("Nhẹ"): the same meshes,
textures and vertex colours on Lambert materials under the same light, tone curve and grading (one light for the whole
game), 1024 px shadow map, no AO and no mirrored water, 2 edge samples instead of 4, coarser levels nearer, pixel ratio
≤ 1.5; a software renderer draws it without the post chain, the sky's light and the small things' shadows. A material opts out with `userData.look = false`.

- `look/shade.js` `attachLook(world, {phone, pref, store, prev})` wraps `world.draw` / `world.setDay` (world.js
  exposes `world.look = {sun, hemi, env(), chain(), facadeMats}`); `look.set(pref)`, `look.state()` →
  `{pref, tier, why, probe, auto, scale, ao, level, probing, twins}`, `look.force(tier, scale)` (measuring),
  `look.dispose()` before the world's. The WebGPU path is left as it is.
- `look/tier.js` (pure, `node web/js/ext/game/look/tier.test.mjs`): `classify({gpu, memory, cores, phone})` first
  guess (software renderer, ≤ 2 GB, entry-level GPU string, graphics inside the processor (Intel HD/UHD/Iris/Xe, Radeon
  Graphics), ≤ 2 cores → clean, with no probe; Apple M chips and GeForce, Quadro, Radeon RX/Pro, Arc cards → real for
  good, `sure`: no probe, no fall to clean); any other
  device is confirmed by a probe of ~45 frames of the real look (draw + GPU sync median ≤ 12 ms desktop / 20 ms phone
  keeps real). Verdict stored per GPU string + devicePixelRatio: `localStorage["vnciv-game-tier"] = {sig, tier, ms}`.
  `Adapt` ladder while playing (30 fps loop): resolution 1 → 0.85 → 0.72, then AO off, then the clean tier (clean:
  down to 0.6); judged in windows of 2 s: down when one is over 1.12× the frame, up after 6 s within 1.06× with work < 40 % of the
  frame, never from clean back to real while playing; each drop
  doubles the hold before the next step up (≤ 120 s); 3 s settle after a change; gaps > 250 ms skipped.
- ⚙️ Settings (the existing dialog): `localStorage["vnciv-game-gfx"]` = `"auto"` (default) | `"real"` ("Chân thực") | `"clean"` ("Nhẹ"); the old values `fx` → real, `plain` → clean. Optional `?gpu=webgpu` opts into WebGPURenderer + TSL/WGSL post chain (`post_webgpu.js`). A locked choice stays on its tier while DRS adjusts dynamic resolution scale (`drs.js`).
- Measured 2026-11-30 (Apple M5, headless Chromium + ANGLE Metal; throughput = 30 draws then one GPU sync, since a
  lone sync costs ~2–5 ms there; triangles include the shadow pass): desktop 1440×900 real 2.9–3.8 ms/frame,
  1.38–1.48 M triangles, 392–591 calls; desktop clean 1.9–2.5 ms, 0.82–1.09 M, 306–445 calls; phone 390×844 @3× with
  4× CPU throttle, clean 2.3–2.9 ms, 318–336 k triangles, 183–209 calls; JS heap 110–190 MB.

### LOD manifest (web/assets/game/lod.json, tools/lod.py + tools/blender/lod.py)

`uv run --with pillow python tools/lod.py SRC.glb[.gz] --pack NAME [--kind kit|textured] [--class prop|vehicle|human|
building|landmark] [--tiers 1,2,3] [--encoder DIR]` (Blender 4.2+). kit.json names it (`"lod": "lod.json"`).

- `{version: 1, format, rules, budgets, assets: {name: {pack, kind, class, radius, lods: [{level, file, tris, verts,
  bytes, screen}], tex?}}}`; files relative to `web/assets/game/`. kit: LOD0 = the pack itself, LOD1..3 =
  `lod/<pack>-l<N>.glb.gz` in the pack's exact format (assets.js parsePack reads them; same asset names). textured:
  every level `lod/<pack>-l<N>.glb.gz` without images, `tex: {map: [{level, file (WebP), size, bytes, colorSpace,
  ktx2?, ktx2Bytes?}]}` (full, ½, ¼, ⅛; maps baseColor, normal, orm, and normal_l<N> baked from the high-poly).
- `budgets`: `lod` (share of LOD0's triangles 1 / 0.5 / 0.2 / 0.06, `screen` = bounding-sphere diameter / view height 0.25 / 0.10 / 0.04 / 0, `cull` small parts), `minTris`, `refViewH` 1080, class caps (reference guidelines; static triangle/payload caps were retired on 2026-12-10 per `DECISIONS.md`). Desktop runtime memory caps (`tools/perf_heap.py`): B ≤ 3072 MB and GPU ≤ 2048 MB.
- `look/lod.js`: `lodLevel(entry, {dist, fovY, viewH, tier, refViewH})` → the `lods[]` entry to draw (clean one level
  coarser); `lodBands(entry, cfg)` → `[{level, from, to}]` metres (the same rule); `lodFade(band)` → `[in0, in1, out0,
  out1]` (±10 % of each edge). Rerun tools/lod.py after changing a pack (its outputs for that pack are replaced).
- Runtime (assets.js): a pack loads its base level only; a coarser level is fetched when first needed,
  `needLevel(name, level)` (false while it loads: the file of that pack and level, every asset of the pack at once;
  `onLevels(fn)` hears each landing; `levelDone`, `levelsIdle`), then `getAsset("<name>@<level>")`; `lodEntry(name)`
  = the levels loaded so far (null = one), `lodFull(name)` = every level (lod.json, `lodTable()`). world.js asks after
  the first frame: kbucket for the bands its instances fall in (the finer level draws a band until its own lands),
  kitLife for the trees' LOD1 tiles, lmLod for the tier-A models. A kit level whose file is not smaller than the finer
  one is left out (tools/lod.py; the people pack's LOD1). `setLite(on)`: `getAsset(name)` gives LOD1, and a pack whose every asset has a LOD1 loads its
  `lod/<pack>-l1.glb.gz` in place of LOD0 (under the plain names too; LOD0 is then never downloaded). mode.js sets it
  from the ⚙️ choice (real = off, clean = on), else on for phones, else from the stored probe verdict. Crossfade: vertex attribute `lodF`
  (per instance or per vertex) read by `kitPatch` / `lodPatch` (a 4×4 ordered dither by the camera's distance to the
  model's origin; the next level draws the exact complement; an end < 1.5 m = no fade, so a mesh without it is drawn).
- Custom vertex attributes of a pack (names starting with "_", e.g. `_RM` roughness/metalness) pass through to the
  LOD files in their accessor format (glb.py `read_kit` → `attrs`, `write_glb(records[].attrs)`).
- Now: every kit pack and every tier-A model (5.2 MB of LOD files, fetched per level on demand). No Draco/meshopt
  yet (the CSP allows our own wasm since 2026-12-01: "KTX2 textures").

### KTX2 textures (world/ktx2.js, tools/ktx2_twins.py)

The CSP allows WebAssembly for our own wasm only (`script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`;
owner 2026-12-01): the Basis transcoder (`assets/game/basis/`, same origin) runs in three's KTX2Loader blob: worker, one
for the game, dropped 3 s after the last pending load. The ground layer arrays (one 8-layer KTX2 per kind and tier),
the leaf atlases, the landmark detail atlas and the detail textures go to the GPU compressed (ETC1S transcoded to ASTC /
BC7 / ETC2 / BC1: 0.5–1 byte a texel in place of 4). Each has its WebP twin, loaded when `ktxOK()` is false (a CSP
without both sources, a browser that does not know 'wasm-unsafe-eval', the WebGPU path) or when its KTX2 load fails.
Rows are stored as each WebP is drawn (KTX2 is never flipped). Regenerate: `tools/ktx2_twins.py` (ktx2-encoder 0.6.0).

### Game asset streaming (assets.js scenePlan / needLevel, world.js lmLod, chars.js loadChar; tests/payload_phases.mjs)

Rule: the first frame waits only for what it draws; everything else streams after it by proximity and need, at the
quality it would have had up front (a level or model not in yet is stood in by a finer level, or by nothing until its
first level fades in; never by a coarser one). Per scene visit, in order:

| phase | what | when |
|---|---|---|
| first entry | the game feature, the scene's data (manifest, country, travel, passport, `<scene>`.json, landmarks.json, look), kit.json, lod.json, the packs `scenePlan(scene, buildModels(rows)).first`, `people-base` + `people-lod1` + `people-lod1b` + `vehicles`, the player's LOD0 + its body's hair, the desktop texture tier (`m`) | before the first frame (mode.js `enter`; the people in parallel, the procedural figure until the player's LOD0 lands) |
| late | `assets.LATE` (boats only where the scene has rivers) | after the first frame (`world.late()`) |
| tier-A models | each place a Group of its LOD levels (lod.json bands and the dithered crossfade, as the kit): the level of the band it is in, and while the camera closes in the next finer one within `LM_PREFETCH` (1.15) of its band; nearest place first, two files at a time; compiled off the frame, the first level fades in over 0.6 s | after the first frame, then as the camera moves |
| coarser kit levels | L1–L3 per pack and level when an instance first falls in that band (phones in lite: their base is L1) | after the first frame, as the view needs |
| people | a crowd member's LOD0 + hair when it comes within `nearR` (LOD1 batches meanwhile); the face tier (`faces.glb.gz` + `f` textures) on the first close face, real tier only | on approach |
| lazy | culture packs, `vehicles2`, `nature`, the country layer's `lma-vn-*`, sounds (after a gesture, with sound on) | on need or never |

Runtime gates (`tests/test_repo_budget.py`, `tests/test_payload_budget.py`, `tools/perf_heap.py`) enforce Cloudflare's 25 MiB per-file limit, ordered lazy streaming phases (`first` before `late`), and desktop runtime budgets (`B <= 3072 MB`, `GPU <= 2048 MB`); `tools/perf_entry.py` holds a first visit's downloads (80 MB until the first view is ready, 125 MB in all); legacy static byte/triangle budgets were retired in `DECISIONS.md` 2026-12-10.

### City LOD and culling (world.js; tiers set by look/shade.js `world.setLodTier`)

| | real (desktop) | clean (desktop fallback) |
|---|---|---|
| kit modules (nhà ống, blocks) | ≤ 170 m, 380 houses, blocks ≤ 190 m | ≤ 110 m, 120 houses |
| kit instances | per instance in their lod.json band from the camera (no band edge nearer than 30 m), rebucketed every 6 m or 8° of turn, only inside the view's wedge (heading ± half the horizontal field + 25°, all within 30 m) | same, one level coarser |
| building tiles (≈ 250 m) | near (footprints + roofs) to 420 m, details (awnings, balconies, parapets, stair heads) to 240 m, far = one oriented box + flat roof per building beyond; crossfaded by each vertex's own distance (a tile is wide) | 280 m / 200 m |
| procedural trees | full shapes to 150 m, ~20-triangle trees beyond to 1.6 × FAR_R, per instance in the wedge | 80 m |
| people, vehicles (pools) | within 0.6 × FAR_R and the wedge | same |
| tanks / poles / lamp posts / market stalls (LOD1) | 0.45 / 1 / 1 / 0.3 × FAR_R (650 m) | FAR_R 380 m |
| shadows | casters inside the shadow camera's box only: kit instances and near trees go to a casting mesh within 1.6 × its half-size (+10 m) of the player and to a non-casting one beyond; people/vehicle pools refit their bounds each frame so the shadow pass culls them | buildings and landmarks only |


### Building tags sidecar (web/data/game/look/, pipeline/build/game_look.py)

The OSM tags that change how a building looks in the 3D city, one file per scene, joined to the scene's building rows
without changing the scene JSON. Built by `uv run python -m pipeline build game_look` (needs the `h3` group for
osmium; one pass over `data/raw/big/h3_osm_vietnam/vietnam-261127.osm.pbf`, about 40 s; skips when the extract is absent).
Source `h3_osm_vietnam`, © OpenStreetMap contributors, ODbL 1.0 (the files are derived databases under the ODbL).

- `look/index.json`: `{version, osm_date, source, rules, scenes: {id: {n, osm, bytes, gz}}, totals: {scenes, rows,
  osm_buildings, bytes, gz}, coverage: {type, roof, year, material, roof_material, colour, architecture}}`. Only the
  scenes listed have a file (the client fetches nothing else); `osm` = the scene's OSM buildings, coverage = share of
  all scenes' OSM buildings with that field.
- `look/<id>.json`: `{version, osm_date, source, rules, tables: {type, roof, material, roof_material, architecture},
  b: [[cx, cy, type, roof, year, material, roof_material, colour, architecture], …]}`, sorted by (cx, cy). Table
  fields are indices; index 0 of every table is "" (none). `year` 0 = none; `colour` 0 or "#rrggbb".
- Join: `cx, cy = Math.round(mean of the scene row's values at indices 2, 4, … / 3, 5, …)` of a `buildings` row
  (OSM only, not `buildings_ms`). Rows are the same selection as game_city (closed ways building=* not no, every
  vertex in the square, `simplify_ring(…, 1.0)`, nearest first, cut at the scene's own building count from
  `manifest.json`), so every key matches a row; a duplicate key keeps the nearer building.
- Mapping: type from building=* (apt, house, villa [building=villa or house=villa], office, retail, hotel,
  industrial, civic, religious; yes/other → none); roof = roof:shape verbatim if flat, gabled, hipped, half-hipped,
  pyramidal, skillion, dome, onion, mansard, gambrel, round or saltbox; year = first 4-digit year of start_date, else
  building:start_date, 1600–2026; material/roof_material/architecture = building:material, roof:material,
  building:architecture lower-cased single tokens; colour = building:colour if #rgb/#rrggbb. The full rules are text
  in each file.
- Rows only for buildings with at least one field; archipelago scenes (other OSM source) and Microsoft footprints
  have none. Budget 60 kB gzipped per file (cap: nearest the origin kept, stated in rules); 2026-11-27 build:
  59 files, 9 568 rows, 383 kB / 122 kB gz.
- Tests: `tests/test_game_look.py` (tables, indices, years, budget, and ≥ 98 % of rows joining hcm/hn/dn; 100 % now).
- Client: `cities.js loadLook(id)` (null for scenes not in the index); `logic.js lookTags / lookKey / lookStyle /
  lookRoof`; `geom.buildings(rows, ground, {tags})`: the OSM type corrects the guessed style (industrial → hall ≤ 24 m;
  office/hotel → tower ≥ 24 m, else mid over tube/house; apt ≥ 10 m → mid; house/villa over hall → house), roof:shape
  (+ roof:material metal) picks flat / gable tiles / hip / one slope / sheet gable (dome, onion, round: no say),
  building:colour is the paint, building:material glass → glass facade.


### Near ground and ground cover (stream real3: ground.js, cover.js, tools/ground_textures.py)

* `web/data/game/ground.json`: `layers` (8, in texture-array order: key, tile_m, optional linear `tint`, `source` {site,
  id, url, licence}; `mean` linear albedo and `rough` written by the tool), `sizes` {desk 512} (legacy `s`/phone tier retired in `DECISIONS.md` 2026-12-10; `near_m` {desk}: [full, gone] metres of the textured ring), `classes` (country
  class id → layer weights; `soil` = the region's soil), `water_classes`, `soils` {vehmix region → layer key, default}.
  `land` {rule, source, regions {vehmix region → classes {class id → linear RGB reflectance}, red (12 months, 1 = the
  year's mean), seats}}: the role-play's land colours (`python -m pipeline.build.game_country colours`: ESA WorldCover's
  Sentinel-2 composite of 2021, CC BY 4.0, and MODIS NDVI); ground.js `landPalette` reads them. The 2.5D map keeps its own.
* `web/assets/game/tex/ground/albedo_<N>_{a,b}.webp` (N × 4N each, layers 0–3 and 4–7: sRGB albedo, alpha = roughness
  ≥ 0.5) and `normal_<N>_{a,b}.webp` (OpenGL tangent normals): layer strips top to bottom (two files: each under the
  450 KiB lazy-file cap), stacked into one bitmap and uploaded as a WebGL2 texture array (texImage3D slices it).
* Terrain vertices carry `lu` (rice, field, forest, water shares) and `gw0`/`gw1` (the 8 layer weights), Uint8
  normalised. The real look reads albedo, normals and roughness; the clean look the albedo only. Water (water classes,
  flooded paddies, canals) mirrors the one sky (look/sky.js SKYU) with animated ripples (emissive).
* `spawn.json` `country.cover`: `radius_m` {desk, phone}, `lod1_m`, `kinds` [{id, layout grid | scatter, classes,
  grid_m | cell_m + density (+ radius_m), by_stage {riceStage → [[catalog id, w]…]} | pick, slope_min?, regions?}].
  cover.js plans the instances by hash of the world cell (deterministic), never inside the scene square nor on a street
  tile's road or building, re-plans after 3 m; the ground shader shows paddies as canopy past `GROUND.uCover`.
* `spawn.json` `country.stands[].regions` (optional): the stand applies only where vehmix's region is one of these
  (countrylife.js planTile and slotAt).

## Vehicles v2 (phase V: sprites-v atlas, vehicles2 kit pack, transit.json, vehmix.json; not wired yet)

Prepared for phase S (2D rule-based sim) and G5d (3D seamless world). **Nothing here is wired into street, people,
flows, land, traffic or world.js yet**; the wiring below is what those phases do.

**2D atlas** (`data/sprites-v.json` + `sprites-v@2x.webp` / `@3x.webp`, ~590 kB together; same index format as
sprites.json): built by `blender -b --factory-startup -P tools/blender/atlas/build_v.py -- OUT` (reuses
build_sprites.py's scene, people, wheels and hulls by executing that file up to its `# --- the kinds` marker) then
`uv run --with pillow python tools/blender/atlas/pack_v.py OUT web/data`. Kinds (headings × frames × variants): road
(street unit, 16 × 2): `congnong` (sacks, bricks), `bagac` (furniture, water jugs), `xebo` (ox cart, 4 frames),
`moto_chicken`, `moto_foam`, `moto_tet` (v0 kumquat, v1 peach), `xeom` (with passenger / waiting), `ridehail` (grey
+ passenger, navy, maroon + passenger), `courier` (navy box, maroon box, parcels), `rain_bike` (blue poncho, yellow,
a shared pink poncho for two), `brt` and `schoolbus` (16 × 1); boats (own length): `ghe_bau` (15 m, sails sway),
`pha` (30 m car ferry), `fast_ferry` (40 m catamaran); `cabin` (gondola, 3 paints) and `cabin_big` (aerial tram), 8 × 2
(sway), anchor = the grip on the cable (the layer draws the cable from transit.json `cable[].path`); `packhorse`
(animal, 8 × 4, led by a walker). Night overlays `lights_bike`, `lights_car`, `lights_big` (cls `light`, no outline,
lamps only): frame 0 head + tail lamps, 1 left indicator, 2 right indicator, 3 brake. Plain colours only: no brand
colours, liveries or logos (ride-hail / delivery jackets and boxes grey, navy or maroon).

**Adapter** `ext/street/atlas-v.js` (own loader; same idle-time loading as atlas.js): `atlasVReady(app)`,
`drawSpriteV(ctx, id, v, dx, dy, t, x, y, unit)` (units as build_v.py: road vehicles the street unit, boats their length,
people / animals / cabins 1 m), `drawLightsV(ctx, cls, dx, dy, x, y, unit, frame, alpha, len)` (additive; `cls` bike |
car | big = `lightClass(VEH cls or v2 id)`, `len` = the vehicle's length in street units), `lightFrame(t, signal,
braking)` (indicators blink at 1.5 Hz), `pickV(vehmix, region, "urban"|"rural", r, {month, rain})` → `{id, v}` | null
(null = keep street/mix.js's kind), `useIndex(idx, img)` (tests). Schedules: `ext/street/transit-v.js` (pure):
`trainKm(rail, train, minuteOfRun)`, `trainsNow(rail, minuteOfDay)` → `[{id, dir, km}]`, `kmToXY(rail, km)` (straight
between stations; follow travel.json's rail leg paths for the real track), `daysCover(spec, weekday)`,
`serviceFor(line, wd)`, `headwayAt(line, wd, minute)`.

**Wiring for phase S**: street/people draw a v2 kind when `pickV` returns one (region: vehmix `states[abbr]`, or the
nearest `former_provinces` seat; urban where the hex is built-up), with `drawLightsV` over every vehicle (base and
v2) while day–night says it is dark (`alpha` = darkness), `lightFrame` from the sim's turn / brake state; trains from
`trainsNow` along the rail track; metro trains every `headwayAt` minutes between OSM stations; cabins along each
`cable[].path` (spacing illustrative) during `service` hours; ferries on their travel.json leg at the listed
departures (routes in `ferry_routes_without_timetable` stay illustrative). Light the sprites only at close zoom.

**3D kit pack** `assets/game/vehicles2.glb.gz` (~490 kB, 19 models; phones load its LOD1 instead, lod.json) from `blender -b --factory-startup -P
tools/blender/vnkit_v.py [-- --sheet DIR]` (runs vnkit.py's helpers without its main(); replaces only the
`vehicles2` entry of kit.json and its assets; a bare `vnkit.py` run rewrites kit.json, so run vnkit_v.py after it).
Not in kit.json `core`. Each asset carries `lights: {head, tail, left, right}` (model metres, +z forward).
Getter `ext/game/vehicles_v.js`: `loadVehiclesV()`, `vehicleV(kindOrAsset, fallback, variant)` → `{geometry,
material, kit, asset, lights}` (sprite kind names map through `KIND_ASSET` / `VARIANT_ASSET`), `PLAIN_JACKETS`
(paint B), `blinkOn(t, signal)`. **Wiring for G5d**: `loadVehiclesV()` after the first frame with the other LATE packs;
traffic agents whose kind came from `pickV` use `vehicleV(id)`; glow sprites / point lights at `lights.head` / `tail`
at night, `left` / `right` blinking with `blinkOn`; cabins hang from the cable path (origin = grip), ferries and the
ghe bầu on water.

**transit.json** (~34 kB; `pipeline/build/ext_transit.py`, sources `pipeline/sources_transit.py`; the OSM features are
cached in data/raw/transit_osm/osm_transit.json and osm_rail_stations.json, extracted with `uv run --group h3` the first
time): `rail` {line, km 1726, stations [{name, km, osm?, lon?, lat?, x?, y?}] (every station an SE or TN train calls
at, 39, km from Hà Nội; Dĩ An and Long Khánh have no OSM station node: no position, consumers skip them), trains [{id
SE1–SE12, SE17–SE24, dir S|N, stops [[station, arr, dep]] in minutes after 00:00 of the departure day,
checked_official}], valid, tet_2027 {from, to, pairs, sample_date, trains (TN3–TN6, same row format; not in `trains`,
so trainsNow and the scenes show the regular timetable)}}; `metro` [{id hn2a | hn3 | hcm1, name, city, status, osm_relation, stations,
stations_km, service [{days, open, close, windows [[from, to, min]] | trips, peak_min, base_min}], valid_from}];
`cable` [{id fansipan | bana | honthom, osm, path (map units, flat), stations, service, length_m, ride_min, ...}];
`ferry` [{id, leg (travel.json) | null, departures {out, back} | dated | trips_per_day, days, valid, sprite}],
`ferry_routes_without_timetable`; `air` {routes [{leg, a, b, km, carriers}], frequency (one holiday-peak figure),
domestic_per_day}. Every row has `sources`; `rules` in the file. Sources: Vietnam Railways' public timetable
(giotaugiave.dsvn.vn, `transit_dsvn`: its read-only api/mactaus and api/giotaus responses for 15 Dec 2026 and 1 Feb
2027, saved in data/raw/transit_dsvn with their retrieval date) for every station's times and km, Báo Văn hoá / SGGP
for the period, Tết pairs and a terminal-departure check; Viet Nam News, Nhân Dân, Tiền Phong, VOV(H) for the metros; Sun World / Sun
Paradise Land for cable cars; Phu Quoc Express (timetable images, transcribed and checked), Tuổi Trẻ, Saigon Times,
VOV, Viet Nam News for ferries; Hà Tĩnh portal (CAAV figures) for flights. Not found: the SE trains' Tết 2027 times
(the TN ones are in); an everyday per-route flight frequency; timetables for most small
island ferries.

**vehmix.json** (~9 kB): `regions.<id>.urban|rural` = illustrative shares of the v2 kinds (sum 6–15 % of road vehicles, Tết trees included), plus
`vhlss_2022_per_100_households` (sourced, VHLSS 2022 table 7.3); `former_provinces` (63, VHLSS table 1.10 region, atlas
x, y), `states` (34 new provinces → region of the former province holding the seat), `tet_months`, `rain_mm`,
`raincoat_share`, `rules`. Tests: `node web/js/ext/street/atlas-v.test.mjs`, `tests/test_transit.py`.

## Culture objects and kit materials (stream culture3d: tools/blender/vnkit_c*.py)

**Kit materials** (any pack): an asset authored with named materials (`vnkit_lib.MAT`: paint, chrome, alu, rubber,
glass, bamboo, wood, lacquer, terracotta, retro-reflective sign sheeting…) carries a per-vertex GLB attribute `_RM`
(uint8 normalized VEC2: roughness, metalness; parts given a plain hex colour get 0.8, 0) and kit.json `"pbr": true`.
`assets.js parsePack()` exposes it as geometry attribute `rm` (itemSize 2, 0..1); the Lambert material ignores it, the
realistic tier (stream look) reads it. `COLOR_0` stays the albedo × baked AO; with `Asset(wear=…)` it also holds baked
grime (road dust on the lowest 0.7 m, blotchy dirt, darker in crevices) and `_RM` gets the matching roughness rise.
The same values are in the `.blend` as corner colour attribute `RM` (R roughness, G metalness) for baking.

**Composed models** (tools/compose/): the everyday vehicles and people of the kit (`veh_*`, `walker_*`, the carriers of
work2 and people2) are made of the installed good ones, so one definition feeds 2D, 2.5D and 3D. `specs.json` says which
(`veh`: a vehicles/manifest.json id, `char`: a chars.json id, its pose, load and scale); `loads.py` (Blender) models what
they carry, `compose.mjs` poses and joins them, `fleet.py --atlas fleet|folk` reduces them to one mesh each (LODs too) on
one shared sheet (`tex/fleet_*`, `tex/folk_*`) and swaps them into the packs. kit.json then says `ref` (what it is made
of; the catalogue repeats it as `visual.made_of`) and `ref_scale`. The sheet's albedo alpha is how much of the paint A/B
a texel takes (material extras `paintMap`, assets.js). **After a Blender build of props, street2, work2, people2 or
animals2, run fleet.py for both sheets again**, then `kitpacks.py`, `ktx2_twins.py fleet folk`, `regen.py`,
`store.py web-scan` and `twofive_bake.py`.

**Replaced ids**: vnkit_c.py's `replace(id, pack)` swaps the model behind an existing id (same pack, same paint A/B
meaning, `lights` anchors re-measured for vehicles2 ids), so world.js, ride.js, vehicles_v.js and sacred/plan.js keep
working. Footprints follow published dimensions (sources in each vnkit_c_*.py header).

**`culture-*` packs** (not in kit.json `core`, nothing loads them yet; split so each is loaded by need):
`culture-street` (pho_stall, market_stall, tra_da, ganh_hang_rong, non_la: city streets), `culture-village` (lua_phoi,
rom_ra, chum_vai, hang_rao_tre, gieng_lang, cong_lang, cay_da), `culture-home` (ban_tho, cau_doi, cay_quat, cay_dao,
long_den, quat, co: homes and festivals), `culture-water` (boat_junk, ben_nuoc), `culture-rail` (train_se, metro_car;
origin on the rail top). Load with `loadPack("culture-street")` then `getAsset(id)` like any pack. The order they were
made in and the rule that ranks them: `python3 tools/culture3d_rank.py` (table in ASSETS.md). Budgets (checked in
assets.test.mjs): two-wheelers ≤ 5000 tris, every other vehicle, boat and rail car ≤ 6000 (tools/lod.py's LOD0 cap for
class "vehicle"), hand props ≤ 1500, others ≤ 9000, cây đa ≤ 12000; the whole kit ≤ 3 MB gzipped, no pack over 1 MB.

**Lite** (phones, the clean tier): every kit pack has LOD1..3 in `lod.json` (tools/lod.py; `_RM` kept on the
pbr assets); `assets.js setLite(true)` loads a pack's LOD1 file in place of LOD0 when every asset of the pack has a
LOD1 (all culture3d packs do), so light devices never download LOD0. Remake after a pack changes:
`uv run --with pillow python tools/lod.py web/assets/game/<pack>.glb.gz --pack <pack> --class vehicle|building|prop`
(vehicle: vehicles, vehicles2, boats, culture-water, culture-rail; building: culture-street / -village / -home; prop:
props). mode.js loads `boats` only when the scene has rivers (world.js puts boats on `C.rivers` only).

Build: `blender -b --factory-startup -P tools/blender/vnkit.py` then `vnkit_v.py` then `vnkit_n.py` (each rewrites its
packs' kit.json entries), then `node web/js/ext/game/assets.test.mjs`. Preview without writing packs:
`blender -b --factory-startup -P tools/blender/vnkit_c_sheet.py -- OUT [id …]` and
`uv run --with pillow python tools/culture3d_sheet.py OUT sheet.png`.

## Regional life (phase R: pipeline/build/ext_regions.py, web/js/ext/regions/)

**regions.json** (~51 kB; sources `pipeline/sources_regions.py`: Vietnamese / English Wikipedia extracts and Wikidata
P625). `items` [{id, cat landscape | architecture | market | activity | food, kind (terrace, buckwheat, karst, dunes,
lagoon, salt, basalt, coffee, floating_season, orchard, mangrove, canal | stilt, rong, ruong, oldtown, khmer, cham |
highland, floating | thung, xichlo, horse, ghe, coffee_pick | dish), vi, en, x, y (atlas units; items sharing a place
are drawn on a 0.7-hex ring), lon, lat (the source's), p (state index), months (1–12, null = all year), weekday (0 =
Sunday, null), hours [from, to] (quoted, else null = typical), lunar [month, day] + solar {year: date}, stage
(water | plant | ripe | bloom | harvest), meal ("breakfast"), quote (word for word; the build asserts it is in the
downloaded article), source, source_title, license, place_source}], `weather` [{id, kind drizzle | giolao, vi, en,
months, counties (63 former-province indices), quote, source, note}], `sources`, `rules` (+ `left_out`). Terraced
fields reuse seasons.json sights (`ref`). 101 items, 2 weather records. Check: `node web/js/ext/regions/regions.test.mjs`
(tests/test_regions_js.py); `ext_regions.check(web/data)`.

**sprites-r.json + sprites-r@2x/@3x.webp**: the regional sprite sheet (stilt, rong, ruong, phoco, khmer, cham, horse,
picker, steamer), same index format as sprites.json; rendered by `tools/blender/atlas/build_regions.py`
(regions.blend), packed by `pack_regions.py`. Loaded on first need in an idle moment by `ext/regions/sprites.js`;
vector glyphs until then. Map-panel switches `regions-land|arch|life|weather|food`; the culture card registers with
app.layout (slot tl) and opens the role-play mode through `app.game.open({city})` (no teleport).

## Wildlife and migration (phase W: pipeline/build/ext_wildlife.py, web/js/ext/wildlife/)

**wildlife.json** (~45 kB, lazy; `uv run python -m pipeline.build.ext_wildlife`, sources `pipeline/sources_wildlife.py`:
GBIF occurrence search (CC0 / CC BY records only), IUCN category via GBIF, Wikidata, Vietnamese / English Wikipedia,
two VnExpress quotes). `{version, year, sources, rules {places, ebird, links, sensitive, seasons, migrations, iucn},
notes {vi, en}, sites, regions, species, links, migrations, gbif}`:
`sites` [{id, vi, en, kind, habitat, x, y (atlas units), r_km, wd, ramsar, world_heritage, place}] (13 protected
areas); `regions` [{id, vi, en, provinces, x, y, cells}] (where a sensitive species is generalised to provinces);
`species` [{id, vi, en, sci, sci_wd, wd, gbif, group bird | mammal | reptile | fish, sprite [kind, variant], act,
iucn {code, vi, en}, sensitive, generalise site | region, behaviour? {vi, en, cite}}]; `links` [{sp, site | null,
region | null, how "quote", cite {q, title, lang, url, source, license}, months (1–12), peak, season_cite?, gbif?
(occurrence count in the site's circle), note?}] (every link has a word-for-word quote); `migrations` [{id eaaf |
sarus | turtles | ca_linh, vi, en, species, sprite, cite, stops? [{site, months, how, cite}], months, paths
(illustrative polylines through the real places, `path_note`), breeding?, hours?, peak?, level?, months_from?}];
`gbif` {api, accessed, datasets (key, title, licence, DOI), citation, doi, doi_note}. Sensitive species (IUCN CR / EN)
carry no GBIF points and sit only at the place their source names (or a province region). Check: `node
web/js/ext/wildlife/wildlife.test.mjs` (tests/test_wildlife.py also checks the file's invariants).

**sprites-w.json + sprites-w@2x/@3x.webp** (~630 kB together): the wildlife sprite sheet (crane, crane_fly, flock,
wader, hornbill, turtle, croc, dugong, fishes, otter, elephant, gaur, primate), the index format of sprites.json plus
`span` (framing half-size in metres); rendered by `tools/blender/atlas/build_wildlife.py` (wildlife.blend), packed by
`pack_wildlife.py`. Loaded on first need in an idle moment by `ext/wildlife/sprites.js`; vector glyphs until then (or
if it fails). Map-panel switch `wildlife` (group nature, off by default; in the Everything preset); click → species or
migration card (`ext/wildlife/card.js`).

## Nature, livelihoods and sacred places (phase N1–N4: data only, no map layer yet)

Data files plus pure planners (`web/js/ext/<s>/plan.js`, node-tested in `<s>.test.mjs`); nothing calls `install()` and
they are not in `ext/index.js` until the world-core rendering step (ROADMAP "N1–N4 rendering"). Each file carries its
`sources` and its selection `rules` as text (translated through `tools/i18n/vi-data-<s>.json`); tests in
`tests/test_{flora,nature,livelihood,sacred,sacred_relics}.py`.

- **flora.json** (~475 kB, 147 kB gz; `ext_flora.py`): forest per province (NSO yearbook 2025 quoting Decision
  1106/QĐ-BNNMT), Global Mangrove Watch cells 1996/2020, NDVI by month, crop cells, seasonal sights, OSM trees and
  landmark trees. `{version, sources, rules, notes, national, provinces, mangroves, ndvi, crops, sights, trees}`.
- **nature_fires.json** (~169 kB; `tools/live_nature.py --snapshot`): a committed 7-day NASA FIRMS VIIRS snapshot
  `{schema, generated, source, license, credit, rule, per_satellite, fields, fires}`; the live feed is the same script.
- **nature_air.json / nature_lights.json / nature_reefs.json** (`ext_nature.py`): PM2.5
  (satellite-derived, per cell/province/nation), VIIRS night lights 2024 (`v2024` only; present-first), Allen Coral Atlas
  reef cells. Each `{version, sources, rules {…, caveat}, fields?, …}`.
- **livelihood.json** (~19 kB; `ext_livelihood.py`): highland markets with quoted market days (where Wikipedia and
  OpenStreetMap disagree, `conflict: [{value: days, source, quote}]`, see Provenance), craft villages placed per
  province, and reused OSM counts. `{version, sources, rules, markets, market_notes, crafts, reuse, counts}`. Not NC.
- **livelihood_fishing.json** (~311 kB, 123 kB gz; same builder): Global Fishing Watch apparent fishing effort in its
  own file so its CC BY-NC licence does not spread to the rest: `{version, built, sources: ["gfw_fishing_effort"],
  rules {fishing}, year, unit, license, license_label, non_commercial: true, attribution, retrieved, cell_deg,
  cell_units, coarse_deg, total_hours, months, gear_share, cells, coarse, caveats, counts}`.
- **sacred.json** (`ext_sacred.py`, `ext_sacred_osm.py`): worship types (same order as `poi.json` points.worship),
  lunar-calendar festivals, waterfalls, cemeteries, Cham towers, flag towers, old houses, landscapes. **sacred_quotes.json**
  (`ext_sacred_quotes.py`): quoted crowd seasons, cloud hunting, snow, beaches. **sacred_relics.json**
  (`ext_sacred_relics.py`): listed national relics and special relics placed by province, festivals.
  **sacred_rivers.json** (~501 kB, 165 kB gz): named rivers as encoded polylines (`path_encoding`), the shared `names`,
  `rpx`, `counts` for all classes and `parts: {canal: "sacred_rivers_canal.json", stream: "sacred_rivers_stream.json"}`;
  each part (86 / 65 kB gz) is `{version, built, vintage, sources, rules, class, names_in, lines, count}`, its name
  indices pointing into the main file's `names`. `plan.js riverLoader` fetches a part the first time its class is
  drawn (rpx 10 / 18), so every file stays under the 200 kB gz payload budget.
  All carry `vintage`, `sources`, `rules`, `counts`.

## Photos on place cards (B6: pipeline/build/ext_photos.py, web/js/app/photo.js)

**photos.json** (~33 kB gz, lazy: fetched the first time a card asks): `{version, built, rules, sources, coverage, items}`;
`items` maps a place key (`wonders:<id>`, `relics:<name>`, `regions:<id>`, `species:<id>`, `sites:<id>`, `states:<abbr>`,
`peaks:<wd or name>`, `lakes:<name>`, `passes:<name>`, `scenes:<id>`) to one Wikimedia Commons photo `{file, page, th
{width: url}, author, lic, lic_url}` (CC0, PD, CC BY, CC BY-SA only; hot-linked, never copied). `addPhoto(host, key)`
puts a figure with author and licence into an existing card; no new panel.

## Today back home (P1: pipeline/build/ext_home.py, web/js/ext/home/)

**home.json** (~4 kB, 1.6 kB gz, lazy): `{version, sources {sights, markets}, rules {sights, markets}, sights [{id, kind,
vi, en, months, source, source_title, x, y}], markets [{id, vi, en, kind weekly | weekly_night | annual, days (ISO
weekdays, 7 = Sunday), lunar {month, day}, wiki, src, state (2025 abbr)}]}`: flora.json's flower / fruit sights and
livelihood.json's placed markets copied as they are (both files are not shipped yet, pipeline/licences.py NOT_SHIPPED).
`ext/home/today.js` (pure, `home.test.mjs`): `moonDays(ms)` → days to the next mùng 1 / rằm (0 = today, Vietnam date);
`today(ms, {p, abbr, lon, lat, paddy}, {living, seasons, weather, regions, home}, ownerAt)` → `{lunar, moon, weather
(value | null when stale: core/clock weatherAt), rice (riceAt, only where states.json paddy > 0), season [{vi, en, url,
title}] (regions.json landscapes / activities of the month, seasons.json and home.json sights placed in the province),
events [{vi, en, url + title | src, kind festival | market}] (festivalsOn, home.json and regions.json market days)}`.
`ext/home/index.js`: `app.homeToday = {mount(host, {compact, onClose, done}), show(), hide(), today (the compact card shows
this visit; ext/guide's checklist then stays away), province}`. The welcome card mounts it (first visit: asks once,
skippable); later plain visits show it compactly (layout slot bl, ambient 2) until ✕ (hidden until the next Vietnam
date). The province's centre and scene come from data/game/manifest.json (kind centre); the fact is one of ext/npc
lines.js's ranked lines (highlights + economy), a different one each day. Storage: localStorage `vnciv-home` = {p,
asked, hid}; the role-play character's `home` counts when none is set.

## World core (phase S: web/js/core/, pipeline/build/core_*.py)

One world for both views: the 2D atlas and the 3D role-play read the same modules and files, so the same place and time
give the same roads (and, as the next steps land, the same clock, agents and places). Pure ES modules under
`web/js/core/` (no DOM), each with a `*.test.mjs` run by `tests/test_core.py`.

* `core/util.js`: the one copy of the small deterministic helpers: `hash01(i, salt)`, `hash2(a, b)`, `hashStr(s)`
  (FNV-1a), `rng(seed)` / `rngStr(key)` (mulberry32), the map projection `lonLatToMap` / `mapToLonLat` (pipeline/geo.py
  MapProjection + world.py frame), `haversineKm`, `EARTH_KM`, `PROJ`. The old per-module copies (hex.js, regions, wildlife,
  people, street, game logic/quests/persona/live/traffic, layers model, sprites, sun, atmos, explore, terrain) import
  or re-export these; outputs are bit-identical (golden values in util.test.mjs).

### Roads (web/data/core/roads/<scene>.json + index.json; pipeline/build/core_roads.py)

`uv run --group h3 python -m pipeline.build.core_roads [scene …]` (not an ext_ builder; `… core_roads coverage` writes
only the tag-coverage report to data/interim/core_roads/coverage.json). One file per role-play scene of
web/data/game/manifest.json (65; the two archipelago squares have no roads), from the OSM extract (2026-11-27), local
metres around the scene origin (x east, y north; the scene files' frame), kept 150 m beyond the square. 7.5 MB raw,
2.3 MB gzipped in all (hn 175 kB, hcm 170 kB, dn 241 kB gz).

* `strings`: names, refs, destinations, turn-lane strings (indices below; −1 = none).
* `nodes`: flat [x, y, …] (m): graph nodes = OSM nodes shared by two or more ways, way ends, control / sign nodes.
* `near`: `{node index: decimetres}` to the nearest house, only under 10 m: a turn there is driven so tight that no body reaches into the corner house, and long vehicles pick another way
  where they cannot. The street tiles outside the squares get `room` and `near` when they are planned (`ext/game/detail/tiles.js`); `tools/tile_walls.mjs` counts what still reaches in.
* `straight`: `[edge index]`, streets whose lanes are not laid slanting where a street forks: a house stands where they would go.
* `lines`: `{edge index: [decimetres before its last point, decimetres before its first]}`, where the painted stop line stands (0: none painted; bends have none). Vehicles wait at it,
  or at the junction's own line (`stopLine`) where that is farther back (`world/heads.js` `linesBy`; written by `tools/lane_room.mjs`, worked out as the tile is planned in the street tiles).
* `only`: `{edge index: [[lanes, bits] towards its last point, the same towards its first]}`, the lanes (bit 0 = by the road's middle) whose painted arrow leads only off to a side: nobody goes straight on from them
  (`world/heads.js` `onlyBy`, from the arrows in photos; 0: none).
* `room`: `{edge index: decimetres}`, how wide the houses leave a street where that is less than its own width (`node tools/lane_room.mjs`, run
  again after this file is built anew or the scene's buildings change). `core/graph.js fitLanes` cuts the traffic's lanes from it: narrower (2.3 m
  at least), fewer, one strip for both ways where vehicles that cannot pass wait at its ends. No kind of vehicle takes a street its body + 0.1 m does
  not fit in. 1 = closed to all: nothing is left between the houses (`--closed` lists them with the reason: `no room`, or `underpass not drawn`,
  which opens again once its OSM way is in the scene's `underpasses` and the tool has run). Nothing is moved, a closed street stays drawn; a
  street whose axis lies in a house with room beside it (`--faults`) keeps its width.
* `ways`: one row per OSM way, fields `way_fields` = osm id, cls (0 motorway/trunk, 1 primary, 2 secondary, 3 tertiary,
  4 residential/unclassified/living street/road, 5 pedestrian, 6 service, 7 footway/path/steps/cycleway), flags (bits
  `flags`: oneway 1, reverse 2, roundabout 4, bridge 8, tunnel 16, unpaved 32, no_moto 64, no_car 128, alley 256, covered 8192 (tagged covered=*: under a house),
  law_no_moto 512), lanes, lanes_f, lanes_b, maxspeed, maxspeed_f, maxspeed_b (km/h; 0 = not mapped), width_dm, layer,
  name, name_en, ref, dest, turn, turn_f, turn_b (string indices).
* `edges`: [a, b, way, inner x, y, …] between consecutive graph nodes in the way's direction (inner vertices
  Douglas–Peucker 1 m).
* `ctrl`: [node, kind, cross?] with kind an index of `ctrl_kinds` (traffic_signals, stop, give_way, crossing,
  mini_roundabout); a crossing's third field is its crossing=* (1 marked: zebra / marked / uncontrolled, 2 unmarked:
  unmarked / no / informal, 3 traffic_signals, 0 untagged or other; `;`-joined values: signals > marked > unmarked).
* `restrictions`: [from edge, via node, to edge, kind (no_left_turn, only_straight_on, …), scope?] (scope: the
  restriction:conditional / restriction:<vehicle> / except tags verbatim).
* `signs`: [code ("P.102", "P.127:50", "I.407a", "R.122", "W.208", OSM traffic_sign values), x, y, heading°
  (direction of the traffic that sees it, atan2), edge, src (`sign_src`: 0 osm, 1 OSM data with an illustrative
  position, 2 law, 3 an OSM control node (highway=stop / give_way, traffic_sign=stop / give_way) on the approach it
  controls, 3.5 m to its right)]. I.407a (one-way street) at the entry end of one-way streets where other drivable ways
  meet (the P.102 exceptions; not roundabouts or motorways), src 1. 65 scenes (OSM 2026-11-27): P.127 1,110, P.102
  975, I.407a 749, P.123a 153, P.123b 111, P.124a 27, P.104 5; crossings 4,079 marked, 82 unmarked, 570 signalled,
  1,026 untagged; no stop or give-way node inside the squares.
* `plates`: [name string, x, y, heading°]: blue street-name plates at junctions of 3+ ways.
* `measured`: {street id: [m of its axis at each end that belong to the streets across]}, only where the scene has streets
  measured from photos (web/data/game/measured/): their nodes and edges already lie on the middle between the measured
  kerbs, each edge with a way row of its own (width_dm = kerb to kerb; field 18 = `busy`), written by the build
  (tools/measured_roads.mjs, measured/frame.js measureRoads). Nothing moves them at run time, so the 2D map's traffic and
  the role-play's are the same. After a change to such a street's axis, kerbs or `busy`: build its scene's file again.
* `coverage`: the scene's tag coverage (below). `index.json`: per scene name, origin, half_m, counts, bytes and
  coverage; the `rules` (the selection and placement rules as text) and the all-scene coverage summary.

**Tag coverage** (OSM 2026-11-27, drivable ways = classes 0–4 and service inside the 65 squares, 48,509 ways, 7,148 km;
share by length): oneway tagged 16.7 %, lanes 13.1 %, turn:lanes 0.2 %, maxspeed 7.7 %, width 0.2 %, layer/bridge/tunnel
1.6 %, surface 30.9 %, name 53.3 %, name:en 10.1 %, ref 4.9 %, destination 0.2 %; 1,311 traffic_signals, 5,383
crossings, 5 mini roundabouts, 0 stop / give_way nodes, 8 traffic_sign nodes, 507 turn restrictions with a via node in
a square. Hà Nội, TP.HCM and Đà Nẵng are far better mapped (oneway 24–40 %, lanes 26–47 %, maxspeed 25–50 %, names 72 %)
than most former seats (often < 5 % maxspeed, no signals). Untagged = the consumers' class rules, illustrative.

**Signs** (QCVN 41:2024/BGTVT, source `core_qcvn41_2024`): OSM traffic_sign nodes as tagged; P.127 (maximum speed) with
the OSM maxspeed where a way meets ways that all have another limit; P.102 (no entry) at the exit end of one-way
streets where they meet other drivable ways (not where the street goes on as another way of the same name or class);
P.123a / P.123b / P.124a for OSM no_left_turn / no_right_turn / no_u_turn restrictions, 8 m before the junction; P.104
(no motorbikes) where a motorway (link) leaves roads open to motorbikes (Law 36/2024/QH15 Art. 25(3)). `core/roads.js
signInfo(code)` gives the group and placeholder shape/colours (round red-rimmed prohibition, triangular warning, blue
round mandatory, blue rectangular guide; fills of P/W/S illustrative until the sign art is drawn).

**JS** `core/roads.js`: `decodeRoads(doc, keep?) → {nodes, edges, restr, signs, plates}` (edges carry cls, flags,
oneway ±1/0, lanesF/B, maxF/B, layer, name, ref, osm), `allowed(e, dir)`, `forbidden(restr, from, node, to, group)`
(time-conditional restrictions not applied; except=motorcycle honoured for motorbikes), `loadRoads(id)`, `signInfo`,
`SIGN_GROUPS`. **Consumers**: the role-play (game/live.js) builds its drive graph from it (`drive/roads.js
buildGraph(rows, {core})`: true junctions instead of 3 m snapping, OSM one-way and lane counts, maxspeed over the
Circular 38 class limits, lights at the mapped traffic_signals and the junctions within 35 m of one; the scene's own
rows when the file is missing); traffic keeps one-way streets and OSM turn restrictions. The 2D atlas draws every
street of the squares from hex radius 150 px (ext/world, switch `streets`, group transport, on by default) with
one-way arrows and mapped lights from 250 px. Inside the squares the country tiles' houses and streets fade under a land-coloured veil (owner
decision 2026-11-30): alpha 0 at hex radius 500 px rising smoothly (smoothstep, 0.05 steps, following the settled
zoom) to 0.94 at 625 px. Illustration gives way to the real land from 150 to 200 px, all over the country, islands and coast too: the z9 country tiles' land cover, relief, water, rivers and main roads replace the hexagon art (`ext/world/land.js`, `render/art/terrain.js` landCovers, `w.landCover`) (two readings of the class data, stated here because they are ours: a water cell with two or more mapped houses is drawn as land, and in Cà Mau, Bạc Liêu and the coast of An Biên and An Minh, z9 tiles x ≤ 127, y ≥ 249, and x ≤ 115, y 240 to 248, a water cell over 300 m from a mapped river is drawn as class 9, ponds, whose dikes are illustrative), and their built-up land and houses (`ext/world/built.js`: z7 land classes 7/8 as a tint in their true shape from 36 px, z9 at 100 m with its mapped houses from 150 px, their windows and the main roads' lamps at night) replace the city tiles all over the country (`setBuilt`), and hand over to the street tiles' footprints, streets, lamps and names (`names.js`) at 625–750 px; the streets draw above the city tiles (z 61) and come in with it. Under the streets, at the veil's alpha, the real buildings (owner 2026-12-04): every own footprint of the C14 street tiles over the square (OSM outlines, then the Microsoft and Google footprints where OSM has none: the rows the role-play and the 2.5D atlas build from, read through `game/detail/archive.js`, the tiles' one LRU shared with people/life2d.js; no second source and no new file), each ring simplified at 2.5 m as the streets, filled flat in the city art's roof colours over a 1 px shadow; in models mode they step aside by the 2.5D world's alpha past zoom 40 (`app.atlas25d.alphaOf`). Regress "squares 2D" (web/dev/squares2d.js): every square with footprints in its core has ≥ 90 % of its built 100 m cells covered at s 40. Veil and streets are drawn
on a scratch canvas and faded out together towards the square's edge (full from 650 m inside it, gone 150 m inside it,
smoothstep; the shared traffic fades the same way, `edgeFade`), so the square never reads as a box. Within the 5 ms cache budget: alleys and service roads from 220 px, footways from 450 px, casings where a street is
2 px wide; per tile and class the edges are chained end to end into single sub-paths and simplified to 2.5 m (under a
pixel at the closest zoom), stroked per 500 m tile (only the tiles in view) with butt caps and bevel joins (the same
at these widths); a street under 1.5 px is drawn at 1 px at most (canvas hairlines, ~15× faster); arrows are one fill,
lights one stamped sprite each. Cost per cache render (headless Chrome, 1280×800, median of 9; hn / hcm / dn): 0.1 /
0.2 / 0.2 ms at 110 px, 0.9 / 1.9 / 1.8 at 250 px, 1.0 / 2.0 / 2.2 at 450 px, 1.5 / 2.8 / 3.4 at 700 px, 2.1–2.4 /
4.2–4.6 / 3.9–4.5 at the closest zoom (1000 px, the whole square in view).

### Clock (web/js/core/clock.js, core/moon.js)

**Lunar calendar, computed** (owner rule 2026-11-29): `solarToLunar(d, m, y)` / `lunarToSolar(day, month, year, leap)`
/ `lunarDate(ms)` / `tetDate(y)` / `lunarDateIn(y, month, day)` / `lunarTable(month, day, y0, y1)` / `solarOf(festival)`
/ `tetTable()`: Hồ Ngọc Đức's astronomical algorithm (new moons, the sun's longitude for the major terms, month 11 =
the winter solstice's, the leap month = the first without a major term), Vietnam time UTC+7, 1900–2100. Tested
against every Tết of living.json (1990–2040), every festival date of seasons.json (2025–2028), the day count
1900–2100 and the lunar-year lengths. The per-year tables in the data files (living.json tet, seasons/quests/culture
`solar`, quests `tet` / `trung_thu`, regions `solar`) are no longer read: living/, sky/, regions/, people/, explore/,
story/, npc/, game quests/events/culture topics call core/clock.
**Vietnam time, labelled**: `vnTimeLabel(lang, short)` ("giờ Việt Nam (UTC+7)" / "giờ VN"; "Vietnam time …") and
`vnTimeText(ms, lang)` ("23:30 giờ VN", whatever the device's zone): the one helper for time displays (the day–night
chip shows "giờ VN" next to the time; the replays use it).
**Weather freshness**: `weatherAt(doc, lon, lat, now)` → `{value, fetchedAt, validAt, stale}` (stale: no value, or the
model's valid time more than `WEATHER_STALE_MS` = 6 h from now); `freshWeather(w)` / `freshDoc(doc)` give null when
stale, and everything gated by the weather then takes the neutral state, never a guess from the month: the role-play's
rain and cloud, the 2D falling rain and rain sound (atmos; its OLD-labelled shading stays), the people's rain gear and
the land's mist and wind.

One clock for both views: `vnParts(ms)` ({y, m, d, wd, h}, UTC+7), `vnHour`, `isoDate`, `lunarDay(ms)` (core/moon.js,
Hồ Ngọc Đức's calendar; moved from ext/sky), `riceStage` / `riceAt(ms, lat, living)` (living.json crop calendar, North
above 16.2°N) and `STAGE_COLOR`, `tetEve` / `nextTet` / `tetEveMs` (living.json tet; moved from ext/living/calendar.js,
which re-exports them), `festivalsOn(ms, seasons)` (seasons.json solar dates), `gridAt` / `weatherAt(now, lon, lat)`
(the live GFS file `WEATHER_URL`, the one ext/atmos draws), `rainLevel(mm/h)` (0.2 → 8 mm/h ramp, illustrative),
`loadClockDocs()` and `worldAt(ms, {lon, lat}, {living, seasons, weather})` → {y, m, d, wd, h, lunarDay, tetEve, tetIn,
rice, festivals, weather}. 2D: living/, regions/, flows/, land/, atmos/, explore/, people/ read it through their old
module names. 3D: mode.js `applyClock` (each minute with the light): the scene's live rain (streaks, ext/game/rain.js)
and cloud (a greyer sky, a weaker sun) and the month's rice stage on the country layer's paddies (stream.setColors).

### Sim (web/js/core/sim.js, core/traffic.js, core/graph.js)

`core/graph.js` (was ext/game/drive/roads.js) and `core/traffic.js` (was drive/traffic.js; the drive/ files re-export
them). `createWorldSim(graph, {scene, year, tourist})` → `{advance(t Unix s, budgetMs, obstacles) → caught up?,
agents [{id, kind, group, x, y, h, alpha, e, dir, lane, len, v}], max (settable), steps}`: one run per scene and page, the
same in both views. Rules: populated once, by `hashStr("<scene>:<seed>")`, N = 6 vehicles per lane-km of the drivable
graph (classes 0–4), capped at 1,800, on every device; then it runs on in fixed steps DT = 0.5 s (IDM following, mapped
lights, yielding, one-way streets, OSM turn restrictions) for as long as a view has it open. A vehicle leaves only over
the map's edge; a new one comes in over the edge or out of a yard, both farther than `view.r` from who looks (`advance(…, view {x, y, r})`:
the role-play's drawing range); with no `view` everything may be in sight and all come over the edge. `max` may be
set while it runs (by the hour of the day): the number rises and falls as they come and go. The sim has a clock of its own;
the lights follow the time of day (`light()` in core/traffic.js, the one place that says who may go), so after a sleep of the tab
over PAUSE = 5 s the vehicles go on from where they stood. Positions are interpolated between steps. Two pages have two
runs (online play would need one run for all). `tools/law_count.mjs` counts one such run over 30 minutes. `tools/queue_gate.mjs` counts the queues round the
player in the rush hour: every arm has to clear within two cycles, no body in another. Consumers: the
role-play (game/live.js: drawn within 450 m; the player's vehicle brakes the agents behind it, on the map too) and the 2D
map (ext/world: from hex radius 160 px, a sample growing to every vehicle at 400 px). **Owner decision
(2026-11-30): one shared sim stays, and the role-play's traffic near the player is thinner than the old focus-only sim
(about 56 vehicles within 250 m in Hà Nội instead of 150); the density goes up later with a Web Worker sim (the
catch-up then leaves the main thread), not with 3D-only filler vehicles.** Cost of the run, in node over an hour on
an M-series Mac under load (2026-12-26): hcm, 1,800 vehicles, 14 to 33 ms of CPU per step of 0.5 s (in the worker, not the
drawing thread) and 26 MB held at the first five minutes and at the last; neither grew. The cost in the game is not measured yet.
**Off the main thread** (core/simworker.js, core/simclient.js): both views open the sim through
`createSharedSim({scene, tourist, doc (core roads doc) | roads, half, graph})`, the same `advance` / `agents` contract
(agents carry id, kind, group, x, y, h, alpha, v). With a module Web Worker (started by the entry modules ext/game and
ext/world: `setSimWorker`; CSP `worker-src 'self'`), the worker builds the drive graph from the same data (classes 0–4)
and advances to the very t the view asked (core/simworker.js `join`: whoever opens a scene that runs already joins its run, so 2D and 3D show the same agents); the reply is a
transferred Float64Array of 8 fields per agent, moved on along each heading by v × the frames since (≤ 0.25 s). Without
a worker (node, old browsers) the sim runs in-thread as before (simworker.test.mjs: identical agents both ways).
Main-thread cost per frame (role-play, `sim.advance`, swiftshader on a loaded M-series, 2026-11-30): Hà Nội 8.9 ms
median in-thread → 0.10 ms with the worker; TP.HCM 10.9 → 0.10 ms. The role-play's zebra crossers are sim obstacles
(`world.crossers()`), and its signals for them come from the same graph (`world.setSignals(pedSignals(graph, lightAt))`).

### Places (web/js/core/places.js)

One registry, ids `"<kind>:<key>"` with the key taken from the source item, never its position in a list: `wonder:<id>`
(wonders.json), `relic:<slug of the name>` (relics.json; the passport's rule), `poi:<category>:<x×10>,<y×10>`
(poi.json), `geo:<group>:<Wikidata id or name slug>` (geo.json), `wildlife:<site|species|migration>:<id>`,
`region:<id>` (regions.json), `culture:<id>` (game/culture.json), `place:<slug>` (places.json islands and towns).
`createPlaces(load)` → `{resolve(id), all(kind), sameAs(id), register(kind, {file, list(doc) → [{key, name, name_en,
x, y, wd, item}]})}`; `sameAs` links the same thing across sources: the same Wikidata id, or the same name slug within
10 map units (2 km), a stated rule (135 links among the 3,026 non-POI places, e.g. `wonder:wh-672` Vịnh Hạ Long =
`culture:land-Q190128` = `region:halong`). The role-play's 156 passport stamps are registry ids (places.test.mjs
resolves each to the atlas item at its place); journal entries carry `place` (`culture:<id>`). In the 2D atlas
`app.places` (ext/world) resolves them. N1–N4 (flora, markets, worship calendars, …) plug in with `register`.

**Role-play modules by concern** (phase S): game/world.js (buildWorld) with world/materials.js, world/meshes.js,
world/avatar.js (re-exported by world.js); game/mode.js (the session) with mode/travel.js (mixed into the session class)
and mode/css.js; game/rain.js (weather streaks); game/drive/roads.js and traffic.js re-export core/graph.js and
core/traffic.js.

## 2.5D entity layer and the seamless zoom (A1) (web/js/ext/twofive/)

Owner decision 2026-11-30: at street zoom over the 65 role-play squares the map's entities are the role-play's own 3D
models, driven by the same world core; zooming in past the map's closest zoom carries on into the 3D street.

* **Camera** (`proj.js`, pure, `proj.test.mjs` via tests/test_twofive.py): `obliqueMatrix(cam, aff)` a fixed
  plan-oblique orthographic projection: ground (height 0) lands exactly where the 2D map draws it (ext/world's affine
  fit of the scene square, `aff`), height rises straight up the screen by `OBLIQUE` (0.8) × the ground scale (the map's
  own city art stands buildings up the same way); no rotation; depth = −height (along a screen ray the higher point is
  the nearer). `groundView`, `localOf`, `screenOf`, `sunDir`, `azimuthAt`, `symbolScale`.
* **Figures** (round 2, owner: "models, not stickers"): every map layer keeps placing its figures; the sticker sheets'
  draw calls (street/atlas.js `drawSprite`, atlas-v.js `drawSpriteV`, regions/sprites.js, nature/sheet.js `drawN`) ask
  `hook.js viaModel(sheet, ctx, id, v, dx, dy, x, y, unit, t)` first. `models.js` maps sticker kinds to kit models (people
  → walker_*, road vehicles → veh_*, boats, buffalo/egret/duck, the v2 kinds as vehicles_v.js, Khmer/Cham buildings,
  the N1–N4 temples, churches, lighthouses, trees and crops → the nature pack; `unit` m | moto 1.9 m | the model's
  length | its height; `BOOST` 1.6 / 1.35 / 1.15 / 1 so a model fills the sticker's on-screen size). A mapped figure is
  queued at its sticker's own size and heading (a map symbol, not life size) into one 3D pass and its sticker is left
  out. Every kind of the old sheets has a model (sheet "w" = ext/wildlife drawWild, size / 2.3 = the animal; unit
  `dim` = the model's largest side for flat patches and wildlife; `still` = never turned); a tinted model without
  paints wears kit.json `life.paints[0]`. Declutter: the layers' own claims, unchanged.
* **Motion** (core/util.js `WALK_V`, `gaitT`, `stroll`; `models.js cueOf`; twofive/motion.test.mjs, regress "motion2d"
  via web/dev/motion.js): a figure's heading `(dx, dy)` is the direction of its velocity (never its back: a figure
  going back and forth turns round); its clock `t` (the seam's last argument) is, for a walker, its gait clock =
  ground walked in its own metres ÷ `WALK_V` 1.4 m/s (NaN = standing still), so the
  models' step cue (two bobs and one sway per 1.4 m) keeps pace with the feet; two-frame poses pass frame + 0.5;
  vehicles and boats their own time (a rider's lean, a car's springs, a boat afloat). Animals stop, graze and walk on
  (`stroll`, people/plan.js `grazeState`), they do not slide.
* **Layer** (`index.js` at startup < 1 kB: the seam and a wake item; `run.js`, `layer.js`, three.js and assets.js lazy,
  on the first sticker call or the first frame over a square at street zoom): `twofive-begin` (z −1000) opens the
  frame (camera, sun at the view's centre for `app.daynight.now()`), the layers queue, `twofive` (z 95, belowLabels)
  renders into an offscreen WebGL canvas in map units and copies it into the frame. Over the squares from hex radius
  `SIM_RPX` 160 px it adds core/sim's shared agents (app.streets.simFor; the same sample `keepAt`, edge fade) as
  `veh_<kind>@3`, paints `street/mix.js agentPaint` (world.js the same), ≥ 6 px, declutter `PRIORITY.moving`, and the
  scene's modelled landmarks (landmarks.json tier A/B rows with a model, kit.json places) life size, unturned, level by
  on-screen size, map fabric (no claim, drawn with Effects off). Light: sun colour and direction by the hour, shadows
  on the map (a shadow-only plane), darker at night (this pass is above the night shade), lit landmarks (kit.json
  `night`) glow in their own facade colours, head/tail lamps of the shared-sim vehicles (`twofive-lights`, z 96).
  ext/world's flat vehicles step aside while `app.twofive.owns(scene)`.
* **Fallback** (no WebGL 2, a software renderer, a median frame over 8 ms for 40 frames, `?twofive=0`): sprites baked
  from the same models, `assets/twofive/sprites.webp` + `sprites.json` (`uv run --with playwright --with pillow python
  tools/twofive_bake.py`, headless Chromium with a GPU, runs `bake.js`): `{version 2, sun, rules, size, file, models:
  {asset: {headings (16, or 1 unturned), paints [hex | null], pxPerM, size, cells [[x, y, w, h, ax, ay] per paint ×
  heading], place?}}}` (115 models, 300 kB + 62 kB; heading k = k × 360°/headings from east, counter-clockwise; ax, ay
  the model origin in the cell); rerun after changing a model (tests/test_twofive.py checks coverage). They also stand
  in, on every device, while a model's level loads. The old hand-made sheets (sprites, -v, -r, -n, -w) and their
  Blender scripts are deleted (divassets): street/atlas.js, atlas-v.js, regions/sprites.js, nature/sheet.js and
  wildlife/sprites.js keep their API (`*Ready` = true) and hand every call to the seam; false = not drawn yet.
* **The way down** (`seam.js`, `step.js`, game/flight.js; on by default on computers, hook.js `goesDown`: not on a phone
  (core/touch.js), in an embed or with `?seamless=0`, which tests use): one more step of the wheel or of `+` at the map's
  last level (160) flies to the street under the pointer, into the role-play itself, whose session is built unseen under the
  map while it rests over a city closer than the flat map goes (`NEAR` 41; `mode.js` `under`). Who only looks at the map
  pays little: from the city level (2.8) to 40 at most 5 MB are fetched ahead (`quiet` first files of data/game/ahead.json, once a
  visit), nothing farther out, nothing with data saver on or a slow line (there a step down starts it all, and
  the line says so; whoever has waited 12 s after his step is told that it goes on by itself; tools/map_visit.py measures it); Esc, or the wheel past the farthest, leads back. Landed, the scene and
  the place are the player's (`stands()`) and are saved, character or not. A step before the layer is loaded is kept
  (`app.seamLater(x, y, link)` → `app.seamWish`) and loads it. Where it goes no farther the line `.seam-line` says why: no
  graphics chip (`weak()`), too slow, `?twofive=0`, no scene within 120 km, the houses not in the live archive yet, or not
  loaded (tried again). The refusal for missing houses has no switch: core/build_level.js `unbuilt` reads level.json, whose
  `cells` pipeline/street/level.py `follow()` counts from the live archives' own lists, so an archive that holds every
  square refuses nothing. **Making another archive live must call `follow()`** (the builds and tiles_upload --promote do).
* **A1** (`street.js`; only where the way down is off: an embed, `?seamless=0`): over a square at the closest zoom, a zoom-in worth 1.8× within 1.2 s (wheel, keys, pinch: the
  camera's zoomBy / zoomAt) at an anchor at least 250 m inside the square opens the street view: world.js
  `buildWorld` into the layer's renderer and canvas (clean look, no post chain; the scene's data, kit and timetables as
  the mode loads them), the map's hour and live weather (core/clock), the same shared sim as traffic. The camera flies
  1.7 s (instant under reduced motion) from straight down with the map's scale at the anchor (20° lens) to a street
  overview (pitch 0.55 rad, 50°, 90 m), fading in over the map (empty land shows the map below; place names below
  320 m). A view only: drag pans, shift/right drag or two fingers turn, wheel/pinch zoom (12–900 m), arrows; past 900 m,
  ← Map or Esc it flies back and the map stands at the spot reached. The player's saved spot, stamps and progress are
  never written (no teleport). No new button: the zoom is the opener.

## Everyday-life kit packs (stream divassets: tools/blender/vnkit_d*.py)

`blender -b --factory-startup -P tools/blender/vnkit_d.py [-- --packs a,b] [-- --dry --sheet DIR]` (after vnkit.py,
vnkit_v.py, vnkit_n.py) runs the part files `vnkit_d_<part>.py` in vnkit.py's namespace (helpers prefixed per part:
one namespace) and writes only its packs' kit.json entries, then `tools/lod.py` per pack (vehicle: ships, boats2,
vehicles3, vehicles4; prop: wild, animals2, people2; building: regional, service, trees2, street2, work2). `SPLIT` in vnkit_d.py
moves models into sibling packs so each stays ≤ ~350 kB (finer lazy loading): vehicles4 = the three- and four-wheelers
of vehicles3 (which keeps the two-wheelers and the xe lôi), boats2 = the river and inland boats of ships, work2 = the
craftspeople, pickers and field / water workers of street2. Packs, all lazy (not in `core`, loaded by need):
`wild` (one model per wildlife.json species + flocks, herons, storks, swifts, kites, reef and river fish), `ships`
(container ship, tanker, bulk carrier, tug, regional fishing fleets, squid boats, river barges, xuồng, dragon boat,
Tràng An sampan, Hạ Long cruise boat and kayaks, đò ngang, fish cages), `animals2` (cows, calves, grazing buffalo and
rider, goats, pigs, flocks, dogs, cats, horses), `vehicles3` (Air Blade / Lead / Cub classes, family, boxes, water,
flowers, highland cargo bikes, ba gác loads, cargo trike, xe lôi, trucks, container rigs, minibus, coach, garbage, two
tillers), `regional` (stilt / long / Mường / rông / rường / Hội An / Hà Nội / cấp 4 / tube / Mekong / H'Mông / Hà Nhì /
ba gian / Nam Bộ garden / floating houses, chòi vịt, wedding tent, rice-drying yard, crops, fires), `trees2` (phượng,
sấu, me, cau, thông, keo, bạch đàn, gạo, sứ, bằng lăng, ban, tràm, dipterocarp, rainforest emergent, forests and
plantations, karst towers, terraces, fish / shrimp / lotus ponds, salt fields, water hyacinth, lagoon weirs), `street2`
(food stalls by dish, street trades, craftspeople, pickers, salt workers, beekeepers), `people2` (map walkers by age,
build, work, weather, season; ethnic-minority dress from the sources in chars/CHARS.md; the map's highland-market
figure picks the northern dresses north of 16° N and the Central Highlands' south of it: twofive/models.js
`patternVariant`), `service` (the places a player goes back to: health station, ward police post, phở shop, walk-in
ground floors; the kit entry's `service` = {signs, solid, flag?, steam?}, metres in the model's frame, origin at the
front doorway, +z to the street; the game writes the signs, social/hubs3d.js). Each asset may carry
`life` = `{cls, regions (vehmix ids) | null, where, months, hours, weather rain|dry|cold, group, share, paints [[A, B]…],
sticker [sheet, kind, v], species?, people?, source?, bloom?}` (`hours` = windows [[from, to, weight]…]), illustrative
except where sourced (the catalog marks the models drawn from photos, not a published source, "illustrative");
`vnkit_d_life.py` gives the older models theirs. Read by the entity catalog below.

## Entity catalog (web/data/catalog/, pipeline/build/catalog_entities.py)

One data-driven registry of every kind of living thing and object, for the 2D atlas, the 3D role-play and later game
modes (owner 2026-11-30: systematise the diversity so it scales). `uv run python -m pipeline.build.catalog_entities`
(< 2 s, node reads twofive/models.js) → `catalog/<domain>.json` `{version 1, domain, generated_by, sources,
archetypes}` per domain (person, vehicle, vessel, aircraft, rail, animal, flora, building, structure, prop, fx) +
`index.json` `{version, schema, sources, domains {d: {file, count, classes}}, models {kit asset: archetype id}}`;
schema `catalog/schema.json` (JSON Schema 2020-12; the builder and tests/test_catalog_entities.py check it).
Archetype: `id` = `domain.class.kind[.variant]` (stable), `name {vi, en}`, `visual {model (kit asset), pack, lods,
chars (chars.json figure), sprite (baked id), stickers [[sheet, kind, v]…], scale {true_m, unit}, paints, tint, tris}`,
`anim {clips, speed_ref_mps}`, `motion {mover walker|driver|swimmer|flyer|sailor|static, speed_mps, lanes}`,
`habitat {regions, landcover, near, elevation_m, sites}`, `time {hours [[from, to, weight]…], weekdays, months,
bloom_months, lunar, weather {rain, heat, cold}}`, `behaviour` (activities.json ids, stream divlife), `group {size,
with}`, `share`, `species`, `people`, `sound`, `interact`, `provenance {nature, sources, note}`. Taxonomy: the
builder's `TAXONOMY` rules (asset name → domain, class, kind); a new kind = a model with `life` (or a chars.json
character with `life`) and, if its name fits no rule, one rule. activities.json and spawn.json (divlife) refer to
these ids; core/entities.js (divlife) queries them. To view and edit an entity: web/dev/assets.html under `pipeline serve`
(pipeline/devapi.py). Values set by hand are in web/assets/game/edits.json (`kit`, `char`) and web/assets/game/vehicles/edits.json
(`vehicles`, `kinds`: every vehicle of a chassis), as {id: {part: {field: value}}} beside the `fields` that give each value's unit and
range; pipeline/edits.py lays them over the generated ones (`edit` is what was set, `base` what it covers) and refuses what is out of
range. Two kit fields exist only by hand: `vary` (%, how far the copies of one model differ in colour, by where each stands) and, on
a model that is no landmark, `night` (flood | windows | none); both show in the role-play only. data/entity-history.jsonl: {t, id, part, field, from?, to?}, one line a change. data/entity-review.json: marks by eye,
{key: {mark: ok|fix|recheck, fault, date}}; no mark = not looked at. A mark also has, where known: `notes` [{text, at: [x, y, z],
part}] (spots in the model's own metres at rest; `part` = the nearest bone or named part), `sha` (the model's file when it was looked at: another file now =
to be looked at again), `turned` (eighths of a turn seen, 0-8), `by: "member" | "outside"` (not the owner's: their ok is kept as recheck), `beside` {member | outside:
a mark} (what they said about a model somebody above them has marked: that mark stays), `sent` (waits for the owner), `before` (the owner's mark on the model as it was before it was handed in anew). `doing` {key: {since}} beside `marks`: models somebody took. Steps and whose yes counts: docs/MODEL_STANDARD.md.

<!-- schema: web/data/catalog/schema.json#/$defs/archetype -->
Generated by tools/docs.py from `web/data/catalog/schema.json#/$defs/archetype`; edit the schema, not this table.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes |  |
| `name` | object | yes |  |
| `name.vi` | string | yes |  |
| `name.en` | string | yes |  |
| `domain` | `person` \| `vehicle` \| `vessel` \| `aircraft` \| `rail` \| `animal` \| `flora` \| `building` \| `structure` \| `prop` \| `fx` | yes |  |
| `class` | slug | yes |  |
| `kind` | slug | yes |  |
| `variant` | slug |  |  |
| `visual` | object | yes |  |
| `visual.model` | string \| null | yes | kit.json asset id (its LOD levels: lod.json assets[model]); null = no kit model (chars only, or not modelled yet) |
| `visual.pack` | string \| null |  | kit pack holding the model (assets.js loadPack, by need) |
| `visual.lods` | [integer] |  |  |
| `visual.chars` | string \| null |  | chars.json character id: the rigged figure the role-play uses near the camera |
| `visual.rig` | string |  | the same model with the bones of a shared skeleton (model-states.json plans), drawn near the camera; the kit model is its far copy |
| `visual.lod_far` | string \| null |  | kit model drawn far from the camera and on the 2D map for an archetype whose source is its rigged figure (chars; model is then null); scaled to true_m's height |
| `visual.sprite` | string \| null |  | baked 2.5D sprite id (assets/twofive/sprites.json models key; = model) |
| `visual.stickers` | [array] |  | the map's sticker calls this archetype answers: [sheet main\|v\|r\|n\|w, kind, variant] |
| `visual.scale` | object |  |  |
| `visual.scale.true_m` | [number] |  | model size x, y (height), z (length) in metres |
| `visual.scale.unit` | `m` \| `moto` \| `len` \| `h` \| `dim` |  | how the map sizes its symbol (twofive/models.js) |
| `visual.scale.symbol_boost` | number |  |  |
| `visual.scale.lod_k` | number |  | scale of visual.lod_far (its modelled height to true_m's) |
| `visual.paints` | [[hex]] |  | [paint A, paint B] choices for tinted parts; [0] = default |
| `visual.tint` | [`1` \| `2`] |  |  |
| `visual.tris` | integer |  |  |
| `visual.made_of` | [string] |  | installed models the kit model is composed from (vehicle ids of vehicles/manifest.json, figure ids of chars.json; tools/compose/specs.json) |
| `anim` | object |  |  |
| `anim.clips` | object |  | role → clip id (chars.json clips) e.g. idle, move, work |
| `anim.speed_ref_mps` | number |  | ground speed at which the move clip plays at 1× |
| `motion` | object | yes |  |
| `motion.mover` | `walker` \| `driver` \| `swimmer` \| `flyer` \| `sailor` \| `static` | yes |  |
| `motion.speed_mps` | pair |  |  |
| `motion.lanes` | [`sidewalk` \| `road` \| `highway` \| `rail` \| `river` \| `sea` \| `air` \| `field` \| `trail`] |  |  |
| `motion.avoid` | [string] |  |  |
| `habitat` | object | yes |  |
| `habitat.regions` | array \| null |  | null = everywhere |
| `habitat.landcover` | [`city` \| `town` \| `village` \| `field` \| `forest` \| `highland` \| `wetland` \| `river` \| `lake` \| `sea` \| `coast` \| `island` \| `plantation` \| `karst`] |  |  |
| `habitat.near` | [`road` \| `highway` \| `street` \| `market` \| `water` \| `river` \| `canal` \| `port` \| `harbour` \| `beach` \| `field` \| `school` \| `pagoda` \| `temple` \| `church` \| `park` \| `station` \| `home` \| `craft_village` \| `construction`] |  |  |
| `habitat.elevation_m` | pair |  |  |
| `habitat.sites` | [string] |  | wildlife.json site ids (wildlife), place ids |
| `time` | object | yes |  |
| `time.hours` | array \| null |  | [[start, end, weight 0..1]…] local hours, end < start wraps midnight; null = any time |
| `time.weekdays` | array \| null |  |  |
| `time.months` | array \| null |  |  |
| `time.bloom_months` | [integer] |  | a plant present all year wears visual.paints[0] (its bloom) in these months, paints[1] otherwise |
| `time.stages` | [`plant` \| `grow` \| `ripe` \| `harvest` \| `fallow`] |  | crop stages (core/clock.js riceStage) in which a paddy shows this patch; absent = any |
| `time.lunar` | array \| null |  | [[lunar month, day]…] or null |
| `time.weather` | object |  |  |
| `time.weather.rain` | number |  | weight multiplier while it rains (0 = never in rain, >1 = more) |
| `time.weather.heat` | number |  |  |
| `time.weather.cold` | number |  |  |
| `behaviour` | [string] |  | activity ids (activities.json, divlife) |
| `group` | object | yes |  |
| `group.size` | pair | yes |  |
| `group.with` | [string] |  | archetype ids seen together (buffalo + herder) |
| `share` | number \| null |  | illustrative frequency among its class where it lives (0..1) |
| `species` | string |  | wildlife.json species id |
| `people` | string |  | ethnic group whose dress this figure wears (sources in provenance) |
| `sound` | [string] |  |  |
| `interact` | object |  |  |
| `interact.topics` | [string] |  |  |
| `interact.quests` | [string] |  |  |
| `provenance` | object | yes |  |
| `provenance.nature` | `measured` \| `modelled` \| `illustrative` | yes |  |
| `provenance.sources` | [object] |  |  |
| `provenance.note` | string |  |  |
<!-- /schema -->

## Provenance: licences, nature, conflicting sources

- **`data-licences.json`** (`pipeline/licences.py`, written by `catalog` or `python -m pipeline.licences`):
  `{version, rule, licences: {class: {name, url, share_alike?, non_commercial?}}, sources: {id: class},
  files: {"<path under web/data>": {licence: [class], sources: [id], conflicts: ["odbl+by-sa" | "nc+share-alike"],
  attribution, file_licence?, site?}}}`. Classes: `pd`, `own`, `by`, `per-item`, `odbl`, `by-sa`, `nc`; a file carries
  every share-alike / NC class among its sources, else the strongest one. A file names its sources (registry ids) under
  any `sources` / `source` / `*_source(s)` key, or states its own `license`. Shown in 📊 › Tải về; see LICENSE-DATA.md.
- **`nature`**: `"measured" | "modelled" | "illustrative"` (+ `natureNote` / `nature_note`). Every
  `app.ui.addMapToggle` layer passes it (Display settings and action rows may); a lens takes its own `nature`, else its
  source's registry `nature` (sources may set `nature`, `nature_note`), else `"measured"` (`pack.lens_nature`, in
  `lenses_index.json`). Rendered only by `app/provenance.js natureBadge()` (Map panel rows for modelled / illustrative
  layers, every lens legend).
- **`conflict`**: on any data item where sources disagree, `conflict: [{value, source, quote?}, …]` (two or more;
  `source` a registry id). Rendered by `app/provenance.js conflictHtml(conflict, sources)` ("Nguồn chưa thống nhất").
  `tests/test_licence.py` rejects any other shape.

## Entity catalog: activities and spawn rules (divlife; runtime web/js/core/entities.js + core/life.js)

The divassets stream owns the archetype taxonomy and `web/data/catalog/<domain>.json` (archetype records: id
`domain.class.kind[.variant]`, visual, anim, motion, habitat, time, behaviour, group, provenance). divlife owns:

- `web/data/catalog/activities.json` `{version, schema, rules, activities: [{id, name {vi, en}, places [park | lake |
  market | street | pagoda | church | harbour | beach | campus | floating], participants [archetype ids], who, group
  {form ring|table|rows|pair|stall|line|stroll, size [min, max], max_groups}, time {hours [[a, b, c, d, peak]],
  weekend_hours?}, rules {wk, ram, tet, tetRun, trungThu, sunday, onlyDays, off0, regions, months, lunar, wd, cold,
  windy, onlyWindy, weekly, dry, night}, weather out|cover|trade|shade|sea, anims {"3d": clip}, props [archetype ids],
  provenance {nature: "illustrative", note}}]}`. 42 activities; every hour and size illustrative (the file says so).
- `web/data/catalog/spawn.json` `{rules, flood, rules_spawn: [{domain, id, regions, places, months, hours [from, to),
  when tetRun|trungThu|rain, w}], archetypes: {id: {model, sprite}}}`: which archetypes suit a place / region / time /
  weather, and interim visual stubs for ids the catalog does not define yet (a catalog archetype's visual wins). Sourced
  mixes stay inputs: vehmix.json (v2 road vehicles, drawn by ext/street through pickV), diversity.json mix.
- Runtime `core/entities.js`: `loadCatalog`, `loadDomain(domain)` (lazy), `useCatalog`, `registerArchetypes`,
  `query(domain, ctx)`, `pick(domain, ctx, r)`, `seedOf(...)`, `visualOf(id)`; an archetype without a spawn row spawns
  by its `habitat.regions / habitat.near` and `time.hours / months / when` (`spawn_w` its weight).
- `core/life.js`: `dayOf` (weekend, rằm, mùng 1, Tết, the run-up to Tết, Trung thu, festivals), `moodOf` (GFS: rain
  gear, heat ≥ 33 °C, cold < 18 °C, wind ≥ 39 km/h), `regionOf` (north | central | south | highlands | mekong | coast |
  islands), `vehRegionAt`, `levelOf`, `planPlace(place, ok)` (all groups placed once, seeded by the place id, ≥ 1 m
  apart, people ≥ 0.7 m apart, strollers on outer loops), `sceneAt(plan, ms, ctx)`, `strollAt`. Same place + time ⇒
  same scene in the atlas (ext/people life at places, metres × the figures' scale) and the role-play
  (ext/game/life3d.js, chars.js Crowd clips, kit tables / stools / stalls).
- `web/data/schools.json` (`pipeline/build/ext_divlife.py`, source osm_poi): `{version, sources, retrieved, rules, states,
  cols [x, y, name, state, level], rows}`: OpenStreetMap amenity=school (8,895), level from the name (1 mầm non … 4
  THPT, 0 unknown). School-gate life (activities schoolrun, parents, gatefood, flag) in both views; lazy.
- spawn.json `slots {domain: {slot: {place, prefixes}}}`: the role-play world's habitat slots (world.js planAnimals
  dog / chicken / duck / egret / buffalo, river boats, near street trees) filled by core/entities.pick for the scene's
  region (by elevation: the northern mountains ≥ 300 m), month and hour (`world.setLifeKinds`, from life3d.js).
- spawn.json `country` (divworld): the country layer's regional life near the player (ext/game/countrylife.js, pure;
  drawn by countrydraw.js, a lazy chunk). `landcover {class id: [[landcover, w, [min m, max m]?]…]}` (country.json land
  use → the catalog's landcover); `stands [{id, classes, domain, prefixes, landcover?, layout grid|rows|scatter, plot_m,
  ymax, block_m, gap_m, cap, cover, share}]` (one stand per 100 m cell: an occasional one, share < 1, by its draw, else
  the first main one with kinds there; plots scaled to plot_m, the height to ymax); `houses {domain, prefixes,
  landcover, town_classes, highland_m}` (each layer house within the life zone takes a regional archetype, scaled into
  its own footprint's circle; one over water or by a road keeps its box); `mountains_m` (the northern mountains'
  provinces count as the mountains region above it); `yard`; `life [{id, classes + per_km2 | near house + per_house |
  near canal / road + per_km (by road class), domain, prefixes, landcover, group_max, wander_m, fly_m, stage {rice stage:
  ×}, with {domain, prefixes, p}} | {sites: true, groups}]` (wildlife at wildlife.json sites whose archetypes name them in
  habitat.sites, in their months); `sea {harbour, ground, port, coastal, ferry, river}` (flows.json fishing harbours and
  their paths, the GFW fishing grid, seaports and the coastal lane, travel.json ferry legs, wide rivers). Life zone
  LIFE_R desk 3 km / phone 0.9 km (the street tiles, detail/, draw their own within 1.2 / 0.6 km); per-tile stand budget 9,000 / 1,500 kit instances; a life rule with `phone: false` is left out on phones. Densities and layouts are
  illustrative; the kinds, regions, months, rice stage and elevation are the catalog's. Every placement passes
  core/rules.js (tools/validate_world.mjs `country.life`).

## Accuracy against the sources (tools/accuracy.py; web/data/catalog/signature_landmarks.json)

How closely the 3D world matches OpenStreetMap, measured and gated (owner, 2026-12-01: roads ≤ 3 m mean offset from
their OSM centre lines in the scenes and the street tiles, widths may be stylised; signature landmarks ≤ 2 m and ≤ 5°
from their OSM footprints where one exists). `uv run --group h3 python tools/accuracy.py [--gate] [--json out]`
(needs the local archives and `data/interim/osmfull/osm.sqlite`, or its extract `accuracy.sqlite`: `--extract` builds it,
`--publish` puts it on the tiles CDN (data/accuracy-extract.json), CI's accuracy job fetches it (`--fetch`), `tools/store.py`
backs it up in the private store; identical numbers); `tools/regress/checks/230_accuracy.py` runs `--gate`;
`tests/test_accuracy.py` proves the measures on synthetic shapes and checks the catalog's form (no data needed).

* **Roads**: every drawn row (world/streets.js fitScene keeps a row's centre line, fitting only its width) sampled
  every 2 m inside its square, against the OSM highway ways of the drawn classes (the full-tag store; the archipelago
  scenes their own extract) in the same frame. Build of 2026-11-30: 65 scenes, 2.95 M samples: mean per scene 0.58 m
  (median; max 0.71), sample p95 1.89 m, max 3.48 m; 601 street tiles (1 in 100), 1.05 M samples: mean per tile 0.62
  (max 1.27), p95 1.97, max 3.49; OSM length with a drawn line within 3 m: 100 %. What is left is the builders'
  Douglas–Peucker at 3 m plus integer metres (game_city.py, game_streets.py); the country layer (game_country.py, 10 m
  at z9) is coarser by design and lies under the street tiles near the player.
* **Landmarks** (the 40 kit models, each unturned at its anchor): the mean strip of its OSM footprint left outside
  everything the model draws (its GLB's vertices; max 0.58 m, the farthest vertex reported: 2.2 m, Hồ Con Rùa's OSM
  octagon around a round basin); where the body (kit.json foot) has the footprint's extent (26 models): centroid offset
  (median 0.58 m, max 1.95 m, Bitexco's helipad), angle (max 4.5°), IoU (median 0.94); bridge decks and rail across the
  OSM bridge's centre line (max 0.35 m); outside the scenes the recorded anchor against its OSM way today (max 0.19 m).
  Models built along their OSM ways and outlines (tools/blender/lm/*.py) sit on them by construction; parametric places
  are their OSM outlines. Not corrected: the grid convergence of the map frame for the models outside the scenes (they
  are built true-north and placed unturned in the Albers map frame: ≤ 0.9° on the mainland sites, Nha Trang).
* **`web/data/catalog/signature_landmarks.json`** (tools/accuracy.py `--catalog`, curated list `CATALOG`; Wikidata
  cached in data/interim/accuracy): `{version, osm_date, built, rules, stats {entries, verified, position_checked,
  needs_review, modelled, needs_model}, landmarks: [{id (the registry's, else vn:<wikidata>), name, name_en, wikidata,
  osm ("way/…" | "node/…" | "relation/…" | null), lon, lat (the element's area centroid, else its point), footprint
  (outline | multipolygon | line | point), area_m2, osm_wikidata_tag, wikidata_offset_m (to Wikidata's P625), registry
  (landmarks.json id), scene, drawn (modelled | parametric | pending | listed | none), models (kit assets), needs_model
  (no hand-built model yet: the art wave's list), status (verified | position_checked | needs_review), sources}]}`.
  58 places: 41 verified, 14 position-checked, 3 to review (Phố cổ Hội An and Đền Hùng: no footprint element in the
  store; Kỳ Đài Huế: no Wikidata coordinate); 27 modelled, 31 need a model. Open sources only (OSM ODbL, Wikidata
  CC0). The gate fails when an entry's OSM element is gone, has moved more than 2 m, or lost its wikidata tag.
