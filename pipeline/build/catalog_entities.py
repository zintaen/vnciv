"""The entity catalog: web/data/catalog/<domain>.json + index.json, one archetype per kind of living thing or object the
2D atlas (2.5D layer), the 3D role-play and later game modes draw (schema: web/data/catalog/schema.json).

    uv run python -m pipeline.build.catalog_entities        # < 2 s, needs node (reads the 2.5D sticker map)

Built from what the assets already carry, so a new kind = a kit model with its `life` metadata (tools/blender/
vnkit_d*.py) or a chars.json character, plus one TAXONOMY rule if its name fits none:
  web/assets/game/kit.json   models, sizes, tints, `life` (habitat, time, group, share, paints, stickers, sources)
  web/assets/game/lod.json   the LOD levels per model
  web/assets/game/chars/chars.json   the rigged role-play figures (+ their `life`), CHAR_MODEL ties one to its map model
  web/data/wildlife.json     species names, groups and sites (wildlife archetypes)
  web/js/ext/twofive/models.js   which sticker calls each model answers (node prints MODELS)
Kit building modules (nhà ống / mid-rise facade pieces) and the tier-A landmark pieces are parts, not archetypes:
landmarks get one `structure.landmark.<id>` each. Every hour, share and group here is illustrative (provenance says
so); sourced rows (wildlife, ethnic dress) list their sources."""
from __future__ import annotations

import json
import math
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
OUT = WEB / "data" / "catalog"
SCHEMA = OUT / "schema.json"

# asset name → (domain, class, kind). First match wins; {0} = the regex's first group.
TAXONOMY = [
    (r"^lma_(.+)$", "structure", "landmark", "{0}"),
    (r"^(no|mr|tw|co)_", None, None, None),  # facade modules: parts of buildings
    (r"^(?:tree|palm)_.+_s\d$", None, None, None),  # another shape of a species (assets.js shapeName): the same archetype
    (r"^moto_park_", None, None, None),  # art's parked bikes at shop fronts (world/clutter.js places them): parts, not spawned kinds
    (r"^(st|pk|add)_", None, None, None),  # the catalogue's models as they are seen from afar, and what is put on them (street/fleet.js): each kind's archetype is the kind's
    (r"^artisan_(.+)$", "person", "artisan", "{0}"),
    (r"^picker_(.+)$", "person", "farm_work", "picker_{0}"),
    (r"^walker_(monk.*)$", "person", "religious", "{0}"),
    (r"^walker_(school.*|student.*|child.*|teen)$", "person", "young", "{0}"),
    (r"^walker_(elderly|old_man)$", "person", "elder", "{0}"),
    (r"^walker_(fisherman|farmer_hoe|buffalo_herder|nonla|aobaba)$", "person", "rural", "{0}"),
    (r"^walker_(lottery|xeom_driver|vendor_basket|porter|guard|construction|hivis|office)$", "person", "work", "{0}"),
    (r"^walker_(raincoat|umbrella|winter|coat_wool|sunjacket)$", "person", "weather", "{0}"),
    (r"^walker_([a-z]+)_(f|m)$", "person", "ethnic", "{0}_{1}"),
    (r"^walker_(.+)$", "person", "everyday", "{0}"),
    (r"^(duck_herder|worker_salt|beekeeper|fisher_chai|kite_flyers)$", "person", "rural", "{0}"),
    (r"^(xeom_queue)$", "person", "work", "{0}"),
    (r"^vendor_ganh_(.+)$", "person", "vendor", "ganh_{0}"),
    (r"^veh_(bicycle.*|xichlo)$", "vehicle", "pedal", "{0}"),
    (r"^veh_(bagac.*|cargo_trike|xeloi|garbage_cart)$", "vehicle", "three_wheel", "{0}"),
    (r"^veh_(sedan|hatch|suv|mpv|pickup|taxi)$", "vehicle", "car", "{0}"),
    (r"^veh_(bus|coach.*|brt|schoolbus|minibus)$", "vehicle", "bus", "{0}"),
    (r"^veh_(boxtruck|container.*|truck_.+|garbage)$", "vehicle", "truck", "{0}"),
    (r"^veh_(congnong|tractor.*|xebo)$", "vehicle", "farm", "{0}"),
    (r"^veh_(.+)$", "vehicle", "motorbike", "{0}"),
    (r"^cable_(.+)$", "vehicle", "cable", "{0}"),
    (r"^train_(.+)$", "rail", "train", "{0}"),
    (r"^metro_(.+)$", "rail", "metro", "{0}"),
    (r"^ship_(.+)$", "vessel", "cargo", "{0}"),
    (r"^boat_(tug|barge.*)$", "vessel", "cargo", "{0}"),
    (r"^boat_(thung|ghe|ghebau|trawler|squid|fish_.+|net_raft)$", "vessel", "fishing", "{0}"),
    (r"^boat_(.+)$", "vessel", "passenger", "{0}"),
    (r"^horse_pack$", "animal", "land", "horse_pack"),
    (r"^wild_(.+)$", "animal", "wild", "{0}"),  # class refined by wildlife group below
    (r"^(buffalo.*|cow.*|goat.*|pig.*|piglets|dog.*|cat.*|horse.*|chicken.*|duck.*)$", "animal", "land", "{0}"),
    (r"^egret$", "animal", "air", "egret"),
    (r"^(tree_.+|palm_.+|banyan_landmark|blossom_tree|bamboo_.+|mangrove_clump|cay_da|cay_dao|cay_quat)$", "flora", "tree", "{0}"),
    (r"^(forest_.+|plantation_.+)$", "flora", "forest", "{0}"),
    (r"^cover_(.+)$", "flora", "cover", "{0}"),  # ground cover the role-play instances (pack "cover": rice hills, grass, weeds, reeds)
    (r"^(crop_.+|rice_paddy_patch_.+|tea_bush_row|coffee_shrub|rubber_tree_row|sugarcane_clump|banana_plant)$", "flora", "crop", "{0}"),
    (r"^(seagrass_tuft|reef_coral_patch|lotus_pond|water_hyacinth)$", "flora", "water", "{0}"),
    (r"^house_(.+)$", "building", "house", "{0}"),
    (r"^(choi_vit)$", "building", "hut", "{0}"),
    (r"^svc_(.+)$", "building", "service", "{0}"),
    (r"^(pagoda.*|khmer_vihara|cham_tower|dinh_hall|temple_hall|shrine_small|family_hall|assembly_hall|church.*|caodai_temple|mosque_small|hindu_gopuram)$", "building", "worship", "{0}"),
    (r"^(old_house|royal_tomb|flag_tower|martyrs_cemetery|lighthouse|cong_lang)$", "building", "heritage", "{0}"),
    (r"^(karst_.+|terrace_slope|waterfall)$", "structure", "landform", "{0}"),
    (r"^(fish_pond|shrimp_pond|salt_field|fish_cages|lagoon_stakes)$", "structure", "aquaculture", "{0}"),
    (r"^fx_(.+)$", "fx", "effect", "{0}"),
    (r"^stall_(.+)$", "prop", "stall", "{0}"),
    (r"^(pho_stall|market_stall|tra_da|ganh_hang_rong)$", "prop", "stall", "{0}"),
    (r"^(cart_.+|stand_.+|barber_.+|shoeshine_.+|speaker_.+|moto_parking_row|repair_.+|fish_traps|rap_cuoi|san_phoi_lua)$", "prop", "street_trade", "{0}"),
    (r"^sign_(.+)$", "prop", "sign", "{0}"),
    (r"^lx_(house|hut)$", "building", "service", "crossing_{0}"),  # a level crossing's parts (pack "railway")
    (r"^lx_(.+)$", "prop", "street", "crossing_{0}"),
    (r"^rw_(.+)$", "prop", "street", "railworks_{0}"),  # truss bridge and tunnel mouths (pack "railworks")
    (r"^mh_(.+)$", "prop", "street", "drain_{0}"),  # covers, gratings and the covered channel (pack "streetiron")
    (r"^cv_(.+)$", "prop", "street", "culvert_{0}"),  # the heads of culverts (pack "drains")
    (r"^(traffic_light)$", "prop", "street", "{0}"),
    (r"^(workbench|basket_pile|drying_rack|incense_fan|jar_row|kiln|loom|salt_heap|still|stone_block|anvil)$", "prop", "craft", "{0}"),
    (r"^(quat|long_den|cau_doi|ban_tho|co|non_la|chum_vai|lua_phoi|rom_ra|hang_rao_tre|gieng_lang|ben_nuoc)$", "prop", "culture", "{0}"),
    (r"^(.+)$", "prop", "street", "{0}"),
]
# the chars.json figure that stands in for a map model near the camera (role-play)
CHAR_MODEL = {
    "man": "walker_base", "woman": None, "aodai": "walker_aodai", "farmer": "walker_nonla", "vendor": None,
    "office": "walker_office", "worker": "walker_hivis", "elder": "walker_elderly", "farmer_f": "walker_aobaba",
    "office_f": None, "rider": "walker_raincoat", "child": "walker_school",
    "vendor_ganh": "vendor_ganh_fruit", "artisan": "artisan_artisan",
    "monk": "walker_monk", "monk_khmer": "walker_monk_khmer",
    "tay_f": "walker_tay_f", "cham_f": "walker_cham_f",
    "student_aodai": "walker_student_aodai", "school_boy": "walker_school_boy",
    "xeom_driver": "walker_xeom_driver", "hmong_m": "walker_hmong_m", "dao_m": "walker_dao_m",
    "fisherman": "walker_fisherman", "guard": "walker_guard", "porter": "walker_porter",
    "pyjama_f": "walker_pyjama", "shorts_m": "walker_shorts", "sunjacket_f": "walker_sunjacket", "winter_m": "walker_winter",
    "dao_f": "walker_dao_f", "ede_f": "walker_ede_f", "hmong_f": "walker_hmong_f", "thai_f": "walker_thai_f",
    "elder_m": "walker_old_man", "athlete_jogger": "walker_sporty", "univ_student": "walker_teen",
    "police": None, "doctor": None,
}
MOVER = {"person": ("walker", [0.6, 1.6], ["sidewalk", "field", "trail"]), "vehicle": ("driver", [2, 16], ["road"]),
         "vessel": ("sailor", [0.5, 8], ["river", "sea"]), "rail": ("driver", [5, 30], ["rail"]),
         "animal": ("walker", [0.3, 1.5], ["field", "trail"])}
SPEED = {"pedal": [2, 5], "three_wheel": [3, 9], "car": [5, 22], "bus": [4, 20], "truck": [4, 22], "farm": [1.5, 5],
         "motorbike": [3, 14], "cable": [4, 6], "cargo": [2, 7], "fishing": [1, 5], "passenger": [1, 12]}
# How big the 2D map draws a figure: css px per true metre by hex radius (css px), log-log interpolated, clamped at the
# ends (web/js/core/scale.js, kept equal by scale.test.mjs). Every kind is drawn at its true size (visual.scale.true_m)
# times this, so a buffalo stays bigger than a person and a person than a duck, and all grow with the zoom.
# The 2D rows keep a person (1.7 m) about one storey of the city art's tube houses (render/art/city.js tubeRow: a storey
# max(1.5, 0.014 x hex radius) css px; core/scale.js STOREY_PX), never taller: at hex radius 350 (TP.HCM at zoom 14) the old
# rows (9.4 px a metre) stood people as tall as 3-4 storey houses and buffalo bigger than the blocks (owner, 2026-12-03).
# Far out a small floor keeps a figure a few px (a speck people layer draws its own specks below hex radius 8).
SYMBOL_CURVE = [[8, 1.0], [25, 1.2], [50, 1.3], [150, 1.45], [300, 2.5], [1000, 8.3]]  # the 2D zooms (map symbols)
A1_PX_PER_M = 900 / (2 * 90 * math.tan(math.radians(25)))  # the A1 street view's end camera (90 m, fov 50°, 900 css px)
A1_END_RPX = round(A1_PX_PER_M * 5000)  # (true scale: a hex radius is 25 map units of 200 m, so px/m = Rpx / 5000)
BAND_END_RPX = 4000  # the 2.5D atlas's closest zoom (ext/atlas25d MAX_25: 160 css px per map unit × hex radius 25)
# through the band a figure grows with the map, slower than it: px/m ∝ zoom^BAND_POW (owner 2026-12-06, zoom brief: a
# person at zoom 160 clearly bigger than at 40, never shrinking as the world grows; it shrank as 1 / zoom before)
BAND_POW = 0.5


def symbol_px_by_zoom():
    """The law's rows: the 2D symbol curve; then the 2.5D atlas's band (zoom 40 → 160), where a figure grows with the
    map as zoom^BAND_POW (×2 over the band) while its exaggeration over true scale falls; then the A1 descent, fading
    the rest geometrically to 1x at the street view's end (px/m = max(true, symbol))."""
    true = lambda r: r / 5000  # noqa: E731
    r0, p0 = SYMBOL_CURVE[-1]
    rows = [list(r) for r in SYMBOL_CURVE] + [[r, round(p0 * (r / r0) ** BAND_POW, 3)] for r in (1500, 2000, 2500, 3000, BAND_END_RPX)]
    e1 = rows[-1][1] / true(BAND_END_RPX)
    for r in [15000, A1_END_RPX]:
        u = math.log(r / BAND_END_RPX) / math.log(A1_END_RPX / BAND_END_RPX)
        rows.append([r, round(max(true(r), true(r) * e1 ** (1 - u)), 3)])
    return rows


SYMBOL_PX_BY_ZOOM = symbol_px_by_zoom()
SYMBOL_RULE = ("2D figure size: css px per true metre at a hex radius (css px), interpolated log-log between the rows, never "
               "below true scale (hex radius / 5000); a free figure is its true size (visual.scale.true_m) times it, a mover "
               "on a carrier (a vehicle on its lane, a boat on its river) at most 0.8 of the carrier's drawn width. The 2D "
               "rows are map symbols far larger than life; past hex radius 1000 (zoom 40) a figure grows with the map "
               "through the 2.5D atlas's band, slower than it (zoom^0.5: 2x by hex radius 4000), "
               "and the A1 descent fades the rest to true scale at the 3D street view's end. Illustrative.")
# road vehicles allowed on an expressway (cao tốc): cars, buses and trucks only; motorbikes, bicycles, three-wheelers and
# farm vehicles are not (Luật Trật tự, an toàn giao thông đường bộ 2024, art. 26)
EXPRESSWAY = {"car", "bus", "truck"}
CLS_DOMAIN = {"wildlife": "animal"}
# models whose sizes or looks were drawn from photos or memory, not checked against a published source (the part files
# say so next to the numbers): provenance "illustrative" with that note
APPROX = re.compile(r"^(svc_.+|boat_fish_(central|north|south)|wild_ca_linh|wild_fishes|house_(rong|floating|trinh_tuong|phoco_hn|phoco|mekong|cap4|tube_new)"
                    r"|choi_vit|rap_cuoi|san_phoi_lua|cow.*|buffalo_calf|buffalo_graze|buffalo_rider|goat.*|pig.*|piglets|dog_.+|cat.*|horse|horse_rider"
                    r"|chicken_flock|duck_flock|duck_herder|veh_(cargo_trike|xeloi|bagac_.+|garbage.*|tractor.*|truck_flatbed|truck_tanker|moto_.+|bicycle_vendor)"
                    r"|stall_.+|cart_.+|stand_.+|barber_.+|shoeshine_.+|speaker_.+|moto_parking_row|repair_.+|xeom_queue|vendor_ganh_.+|worker_salt"
                    r"|beekeeper|picker_.+|kite_flyers|fish_traps|fisher_chai|artisan_.+|fish_pond|shrimp_pond|lagoon_stakes|fx_.+|crop_.+)$")


def _node_models():
    js = "import('./web/js/ext/twofive/models.js').then(m => console.log(JSON.stringify(m.MODELS)))"
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, check=True,
                                     capture_output=True, text=True).stdout)


def classify(name):
    for rx, dom, cls, kind in TAXONOMY:
        m = re.match(rx, name)
        if m:
            return None if dom is None else (dom, cls, kind.format(*m.groups()))
    return None


def _hours(h):
    if not h:
        return None
    if isinstance(h[0], (int, float)):
        h = [h]
    return [[float(w[0]), float(w[1]), float(w[2]) if len(w) > 2 else 1.0] for w in h]


def _name(note, kind, label=None):  # (label: label_vi of the record, a name written for people)
    vi = label or (note or "").split(":")[0].split(";")[0].strip()
    return {"vi": vi if 0 < len(vi) < 60 else kind.replace("_", " "), "en": kind.replace("_", " ")}


def _slug(s):
    return re.sub(r"[^a-z0-9_]+", "_", s.lower()).strip("_")


def archetype(name, a, lod, stickers, wild):
    t = classify(name)
    if not t:
        return None
    dom, cls, kind = t
    life = a.get("life") or {}
    sp = wild.get(life.get("species") or "")
    if dom == "animal" and cls == "wild":
        cls = {"bird": "air", "fish": "water"}.get(sp["group"] if sp else "", "land")
        if re.search(r"(swallow|swift|kite|stork|heron|egret)", name):
            cls = "air"
        if re.search(r"(fish|turtle|dugong)", name):
            cls = "water"
    lm = a.get("landmark")
    if dom == "structure" and cls == "landmark" and lm:
        kind = _slug(lm.get("key") or kind)
    mover, speed, lanes = MOVER.get(dom, ("static", None, None))
    if cls in ("air",):
        mover, speed, lanes = "flyer", [3, 15], ["air"]
    if cls == "water":
        mover, speed, lanes = "swimmer", [0.2, 2], ["river", "sea"]
    if dom == "person" and cls == "artisan" or dom in ("prop", "building", "flora", "structure", "fx"):
        mover, speed, lanes = "static", None, None
    speed = SPEED.get(cls, speed) if dom in ("vehicle", "vessel") else speed
    if dom == "vehicle" and cls == "cable":  # cable cars hang from their cable: never on a road
        lanes = ["air"]
    if dom == "vehicle" and cls in EXPRESSWAY:
        lanes = [*lanes, "highway"]  # (lane "highway": an expressway)
    srcs = [{"title": s, "url": s} if isinstance(s, str) and s.startswith("http") else
            ({"title": str(s)} if isinstance(s, str) else s) for s in (life.get("source") or life.get("sources") or [])]
    if sp:
        srcs.append({"title": f"wildlife.json species {sp['id']} ({sp['sci']})", "id": "wildlife"})
    rec = {
        "id": f"{dom}.{cls}.{_slug(kind)}",
        "name": ({"vi": a.get("label_vi") or sp["vi"], "en": sp["en"]} if sp else _name(a.get("note"), kind, a.get("label_vi"))),
        "domain": dom, "class": cls, "kind": _slug(kind),
        "visual": {"model": name, "pack": a["pack"], "lods": [l["level"] for l in lod.get(name, {}).get("lods", [])] or [0],
                   "chars": None, "sprite": name, "stickers": stickers.get(name, []),
                   "scale": {"true_m": a["size"], **({"unit": stickers.get(name + "#unit")} if stickers.get(name + "#unit") else {})},
                   "paints": life.get("paints") or [], "tint": a.get("tint", []), "tris": a.get("tris", 0),
                   **({"made_of": a["ref"]} if a.get("ref") else {}), **({"rig": a["rig"]} if a.get("rig") else {})},
        "motion": {"mover": mover, **({"speed_mps": speed} if speed else {}), **({"lanes": lanes} if lanes else {})},
        "habitat": {"regions": life.get("regions"), "landcover": [w for w in life.get("where") or [] if w in LANDCOVER],
                    "near": [w for w in life.get("where") or [] if w in NEAR],
                    **({"elevation_m": life["elev"]} if life.get("elev") else {})},
        "time": {"hours": _hours(life.get("hours")), "months": life.get("months"), **({"bloom_months": life["bloom"]} if life.get("bloom") else {}), **({"stages": life["stages"]} if life.get("stages") else {}),
                 **({"weather": {"rain": 3.0 if life["weather"] == "rain" else 0.5, **({"cold": 3.0} if life["weather"] == "cold" else {}),
                                 **({"heat": 1.5} if life["weather"] == "dry" else {})}} if life.get("weather") else {})},
        "group": {"size": list(life.get("group") or [1, 1])},
        "share": life.get("share"),
        "provenance": {"nature": "illustrative" if APPROX.match(name) or not (sp or srcs) else "modelled", "sources": srcs,
                       "note": "Model original work (tools/blender); habitat, hours, group and share are illustrative picks"
                               + ("; species, sites and months from wildlife.json (sourced)" if sp else "")
                               + ("; sizes and look approximate (from photos, not checked against a published source)" if APPROX.match(name) else "")},
    }
    if sp:
        rec["species"] = sp["id"]
        rec["habitat"]["sites"] = sorted({l["site"] for l in wild["_links"] if l["sp"] == sp["id"] and l.get("site")})
    if life.get("people"):
        rec["people"] = life["people"]
    if dom == "person":
        rec["anim"] = {"clips": {"idle": "idle", "move": "walk"}, "speed_ref_mps": 1.3}
    return rec


LANDCOVER = set(json.loads(SCHEMA.read_text())["$defs"]["landcover"]["enum"]) if SCHEMA.exists() else set()
NEAR = set(json.loads(SCHEMA.read_text())["$defs"]["near"]["enum"]) if SCHEMA.exists() else set()
WHERE_NEAR = {"market": "market", "port": "port", "highway": "highway", "river": "river"}


def char_archetype(cid, c, models):
    life = c.get("life") or {}
    model = CHAR_MODEL.get(cid)
    cls = "ethnic" if life.get("people") else "young" if c.get("role") == "child" else "elder" if "elder" in cid else "everyday"
    return {
        "id": f"person.{cls}.{_slug(cid)}" if not model else None,
        "name": _name(c.get("note"), cid, c.get("label_vi")), "domain": "person", "class": cls, "kind": _slug(cid),
        "visual": {"model": model if model in models else None, "pack": None, "lods": [0, 1, 2], "chars": cid, "sprite": f"char_{cid}",
                   "stickers": [], "scale": {"true_m": [0.5, round(1.66 * c.get("scale", 1), 2), 0.3], "unit": "m"},
                   "paints": [list(c["paints"])] if c.get("paints") else [], "tint": [1, 2], "tris": c.get("tris", 0)},
        "anim": {"clips": {"idle": "idle_old" if "elder" in cid else "idle", "move": "walk_old" if "elder" in cid else "walk_child" if c.get("role") == "child" else "walk"}, "speed_ref_mps": 1.3},
        "motion": {"mover": "walker", "speed_mps": [0.6, 1.6], "lanes": ["sidewalk", "field", "trail"]},
        "habitat": {"regions": life.get("regions"), "landcover": [w for w in life.get("where") or [] if w in LANDCOVER],
                    "near": [w for w in life.get("where") or [] if w in NEAR],
                    **({"elevation_m": life["elev"]} if life.get("elev") else {})},
        "time": {"hours": _hours(life.get("hours")), "months": life.get("months")},
        "group": {"size": list(life.get("group") or [1, 1])}, "share": life.get("share"),
        **({"people": life["people"]} if life.get("people") else {}),
        "provenance": {"nature": "modelled", "sources": [{"title": s, "url": s} for s in life.get("source") or []],
                       "note": "Rigged figure (tools/blender/chars.py, MakeHuman CC0 body); habitat and hours illustrative"},
    }


def build():
    kit = json.loads((WEB / "assets/game/kit.json").read_text())
    lod = json.loads((WEB / "assets/game/lod.json").read_text())["assets"]
    chars = json.loads((WEB / "assets/game/chars/chars.json").read_text())["characters"]
    wl = json.loads((WEB / "data/wildlife.json").read_text())
    wild = {s["id"]: s for s in wl["species"]}
    wild["_links"] = wl["links"]
    stickers, sheets = {}, _node_models()
    for sheet, kinds in sheets.items():
        for k, m in kinds.items():
            for v, n in enumerate([m["asset"]] if isinstance(m["asset"], str) else m["asset"]):
                vs = [v] if not isinstance(m["asset"], str) else [0]
                for vv in vs:
                    stickers.setdefault(n, []).append([sheet, k, vv])
                stickers[n + "#unit"] = m["unit"]
    for n, a in kit["assets"].items():  # (life.sticker: the model's own claim, kept even before models.js maps it)
        s = (a.get("life") or {}).get("sticker")
        if s and s not in stickers.setdefault(n, []):
            stickers[n].append(list(s))
        if s and (m := sheets.get(s[0], {}).get(s[1])) and m.get("fleet"):  # (a traffic kind's own entry: the map draws the street's list there, street/fleet.js)
            stickers.setdefault(n + "#unit", m["unit"])
    recs = [r for n, a in sorted(kit["assets"].items()) if (r := archetype(n, a, lod, stickers, wild))]
    by_model = {r["visual"]["model"]: r for r in recs}
    for cid, c in chars.items():  # rigged figures: on their map model's archetype, else their own
        model = CHAR_MODEL.get(cid) or (c.get("life") or {}).get("model")
        if model in by_model:  # one source: the rigged figure; the kit model is its far LOD (the 3D crowd past the rigged
            # ring, the 2D sprite), drawn at the figure's height (one height per archetype)
            v = by_model[model]["visual"]
            by_model[model]["name"]["vi"] = c.get("label_vi") or by_model[model]["name"]["vi"]
            v["chars"], v["lod_far"], v["model"], v["sprite"] = cid, v["model"], None, f"char_{cid}"
            h0, v["scale"]["true_m"][1] = v["scale"]["true_m"][1], round(1.66 * c.get("scale", 1), 2)
            v["scale"]["lod_k"] = (round(1 / kit["assets"][model].get("ref_scale", 1), 3) if v.get("made_of")  # (made from the figure itself, in mid-step)
                                   else round(v["scale"]["true_m"][1] / h0, 3))  # (the far LOD's scale: its own height → the figure's)
            by_model[model].setdefault("anim", {"clips": {"idle": "idle", "move": "walk"}, "speed_ref_mps": 1.3})
        else:
            r = char_archetype(cid, c, by_model)
            r["id"] = f"person.{r['class']}.{r['kind']}"
            recs.append(r)
    seen = {}
    for r in recs:  # ids are unique: a clash gets the model name as its variant
        if r["id"] in seen:
            r["variant"] = _slug(r["visual"]["model"] or r["visual"]["chars"] or "x")
            r["id"] = f"{r['id']}.{r['variant']}"
        seen[r["id"]] = r
    schema = json.loads(SCHEMA.read_text())
    out, index = {}, {"version": 1, "schema": "schema.json", "sources": ["vnciv"], "domains": {}, "models": {}}
    for r in recs:
        out.setdefault(r["domain"], []).append(r)
    OUT.mkdir(parents=True, exist_ok=True)
    for dom, rows in sorted(out.items()):
        rows.sort(key=lambda r: r["id"])
        srcs = ["vnciv"] + (wl["sources"] if any(r.get("species") for r in rows) else [])
        doc = {"version": 1, "domain": dom, "generated_by": "pipeline/build/catalog_entities.py", "sources": srcs, "archetypes": rows}
        errs = validate(doc, schema)
        if errs:
            raise SystemExit(f"catalog {dom}: " + "; ".join(errs[:8]))
        (OUT / f"{dom}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
        index["domains"][dom] = {"file": f"{dom}.json", "count": len(rows), "classes": sorted({r["class"] for r in rows})}
        for r in rows:
            if m := r["visual"]["model"] or r["visual"].get("lod_far"):  # (a far LOD model maps to its archetype too)
                index["models"][m] = r["id"]
    index["scale"] = {"symbol_px_by_zoom": SYMBOL_PX_BY_ZOOM, "rule": SYMBOL_RULE}
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    print(f"catalog: {len(recs)} archetypes in {len(out)} domains " + ", ".join(f"{d} {len(v)}" for d, v in sorted(out.items())))
    return index


# --- a small JSON Schema check (the subset schema.json uses: $ref, type, const, enum, pattern, required, properties,
# additionalProperties, items, prefixItems, minItems, maxItems, minimum, maximum) ------------------------------------------
_T = {"object": dict, "array": list, "string": str, "integer": int, "number": (int, float), "boolean": bool, "null": type(None)}


def validate(x, s, root=None, path="$"):
    root = root or s
    if "$ref" in s:
        node = root
        for k in s["$ref"].lstrip("#/").split("/"):
            node = node[k]
        return validate(x, node, root, path)
    e = []
    if "type" in s:
        ts = s["type"] if isinstance(s["type"], list) else [s["type"]]
        if not any(isinstance(x, _T[t]) and not (t in ("integer", "number") and isinstance(x, bool)) for t in ts):
            return [f"{path}: {type(x).__name__} not {ts}"]
    if "const" in s and x != s["const"]:
        e.append(f"{path}: != {s['const']}")
    if "enum" in s and x not in s["enum"]:
        e.append(f"{path}: {x!r} not in enum")
    if isinstance(x, str) and "pattern" in s and not re.search(s["pattern"], x):
        e.append(f"{path}: {x!r} !~ {s['pattern']}")
    if isinstance(x, (int, float)) and not isinstance(x, bool):
        if "minimum" in s and x < s["minimum"] or "maximum" in s and x > s["maximum"]:
            e.append(f"{path}: {x} out of range")
    if isinstance(x, dict):
        e += [f"{path}: missing {k}" for k in s.get("required", []) if k not in x]
        props = s.get("properties", {})
        for k, v in x.items():
            if k in props:
                e += validate(v, props[k], root, f"{path}.{k}")
            elif s.get("additionalProperties") is False:
                e.append(f"{path}: unexpected {k}")
            elif isinstance(s.get("additionalProperties"), dict):
                e += validate(v, s["additionalProperties"], root, f"{path}.{k}")
    if isinstance(x, list):
        if len(x) < s.get("minItems", 0) or len(x) > s.get("maxItems", 1 << 30):
            e.append(f"{path}: {len(x)} items")
        pre = s.get("prefixItems", [])
        for i, v in enumerate(x):
            sub = pre[i] if i < len(pre) else s.get("items")
            if sub:
                e += validate(v, sub, root, f"{path}[{i}]")
    return e


if __name__ == "__main__":
    build()
