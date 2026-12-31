"""Stream divassets: LIFE metadata (vnkit_d.py docstring) for the kit models other scripts make (vnkit.py, vnkit_v.py,
vnkit_c_*.py). vnkit_d.py copies it into kit.json assets[name].life; run vnkit_d.py after those scripts. Illustrative
picks (where / when the thing is usually seen), not statistics; vehmix.json carries the sourced vehicle shares."""
ALL, CITY, RURAL = None, ["city", "town"], ["village", "field"]
NORTH, MTN, CEN, HIGH, SE, MEK = "red_river", "north_mountains", "central_coast", "highlands", "south_east", "mekong"


def _l(cls, where, regions=ALL, months=None, hours=None, weather=None, group=(1, 1), share=None, sticker=None, stages=None, elev=None):
    return {"cls": cls, "regions": regions, "where": where, "months": months, "hours": hours,
            "weather": weather, "group": list(group), "share": share, "sticker": sticker,
            **({"stages": stages} if stages else {}), **({"elev": list(elev)} if elev else {})}


LIFE.update({  # noqa: F821 (vnkit_d.py)
    # people (map walkers)
    "walker_base": _l("people", CITY + RURAL, share=0.3, sticker=["main", "vendor", 0]),
    "walker_nonla": _l("people", RURAL + ["market"], share=0.2, sticker=["main", "nonla", 0]),
    "walker_aodai": _l("people", CITY, hours=(6, 18), share=0.04, sticker=["main", "aodai", 0]),
    "walker_aobaba": _l("people", RURAL + ["river", "market"], regions=[MEK, SE, CEN], share=0.15, sticker=["main", "baba", 0]),
    "walker_school": _l("people", CITY + RURAL, months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[[6, 7.5, 1], [11, 12, 0.7], [16.5, 17.5, 1]], group=(1, 4), share=0.08, sticker=["main", "school", 0]),
    "walker_office": _l("people", CITY, hours=(7, 19), share=0.1, sticker=["main", "office", 0]),
    "walker_hivis": _l("people", CITY + ["highway", "port"], hours=(6, 18), share=0.04, sticker=["main", "worker", 0]),
    "walker_elderly": _l("people", CITY + RURAL, hours=(5, 19), share=0.08, sticker=["main", "elder", 0]),
    # road vehicles
    "veh_scooter": _l("vehicle", CITY + ["highway"], share=0.35, sticker=["main", "scooter", 0]),
    "veh_underbone": _l("vehicle", CITY + RURAL + ["highway"], share=0.35, sticker=["main", "underbone", 0]),
    "veh_sport": _l("vehicle", CITY + ["highway"], share=0.04, sticker=["main", "sport", 0]),
    "veh_escooter": _l("vehicle", CITY, share=0.05, sticker=["main", "escooter", 0]),
    "veh_delivery": _l("vehicle", CITY, hours=(8, 22), share=0.04, sticker=["main", "delivery", 0]),
    "veh_cargo": _l("vehicle", CITY + RURAL + ["market"], hours=(4, 19), share=0.04, sticker=["main", "cargo", 0]),
    "veh_bicycle": _l("vehicle", RURAL + CITY, share=0.06, sticker=["main", "bicycle", 0]),
    "veh_xichlo": _l("vehicle", ["city"], regions=[NORTH, CEN, SE], hours=(7, 21), share=0.005, sticker=["main", "xichlo", 0]),
    "veh_sedan": _l("vehicle", CITY + ["highway"], share=0.1, sticker=["main", "sedan", 0]),
    "veh_hatch": _l("vehicle", CITY, share=0.05, sticker=["main", "hatch", 0]),
    "veh_suv": _l("vehicle", CITY + ["highway"], share=0.06, sticker=["main", "suv", 0]),
    "veh_mpv": _l("vehicle", CITY + ["highway"], share=0.05, sticker=["main", "mpv", 0]),
    "veh_pickup": _l("vehicle", RURAL + ["highway"], share=0.03, sticker=["main", "pickup", 0]),
    "veh_taxi": _l("vehicle", CITY, share=0.04, sticker=["main", "taxi", 0]),
    "veh_bus": _l("vehicle", CITY, hours=(5, 22), share=0.01, sticker=["main", "bus", 0]),
    "veh_coach": _l("vehicle", ["highway"], share=0.03, sticker=["main", "coach", 0]),
    "veh_boxtruck": _l("vehicle", CITY + ["highway"], share=0.04, sticker=["main", "boxtruck", 0]),
    "veh_container": _l("vehicle", ["highway", "port"], share=0.03, sticker=["main", "container", 0]),
    "veh_congnong": _l("vehicle", RURAL, regions=[NORTH, CEN, HIGH, MEK], share=0.02, sticker=["v", "congnong", 0]),
    "veh_bagac": _l("vehicle", CITY + ["market"], share=0.02, sticker=["v", "bagac", 0]),
    "veh_xebo": _l("vehicle", RURAL, regions=[HIGH, CEN, SE], hours=(5, 18), share=0.01, sticker=["v", "xebo", 0]),
    "veh_moto_chicken": _l("vehicle", RURAL + ["market"], hours=(3, 10), share=0.01, sticker=["v", "moto_chicken", 0]),
    "veh_moto_foam": _l("vehicle", CITY + ["market"], hours=(3, 12), share=0.01, sticker=["v", "moto_foam", 0]),
    "veh_moto_kumquat": _l("vehicle", CITY, regions=[NORTH], months=[1, 2], share=0.02, sticker=["v", "moto_tet", 0]),
    "veh_moto_peach": _l("vehicle", CITY, regions=[NORTH, MTN], months=[1, 2], share=0.02, sticker=["v", "moto_tet", 1]),
    "veh_xeom": _l("vehicle", CITY, share=0.03, sticker=["v", "xeom", 0]),
    "veh_ridehail": _l("vehicle", ["city"], share=0.05, sticker=["v", "ridehail", 0]),
    "veh_courier": _l("vehicle", ["city"], hours=(8, 22), share=0.03, sticker=["v", "courier", 0]),
    "veh_rain_scooter": _l("vehicle", CITY + RURAL, weather="rain", share=0.5, sticker=["v", "rain_bike", 0]),
    "veh_brt": _l("vehicle", ["city"], regions=[NORTH], hours=(5, 22), share=0.002, sticker=["v", "brt", 0]),
    "veh_schoolbus": _l("vehicle", CITY, months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[[6, 7.5, 1], [16, 17.5, 1]], share=0.005, sticker=["v", "schoolbus", 0]),
    "horse_pack": _l("animal", ["highland", "village", "market"], regions=[MTN], hours=(5, 18), sticker=["v", "packhorse", 0]),
    # boats
    "boat_thung": _l("boat", ["coast", "sea"], regions=[CEN], hours=(3, 10), group=(3, 12), sticker=["main", "thung", 0]),
    "boat_ghe": _l("boat", ["river", "wetland"], regions=[MEK, SE], group=(1, 3), sticker=["main", "ghe", 0]),
    "boat_sampan": _l("boat", ["river", "market"], regions=[MEK, NORTH], group=(1, 6), sticker=["main", "sampan", 0]),
    "boat_trawler": _l("boat", ["sea", "port", "coast"], group=(2, 10), sticker=["main", "trawler", 0]),
    "boat_barge": _l("boat", ["river", "port"], regions=[NORTH, MEK, SE], sticker=["main", "barge", 0]),
    "boat_junk": _l("boat", ["sea", "coast"], regions=[NORTH], hours=(7, 19), group=(1, 5)),
    "boat_ghebau": _l("boat", ["coast", "sea"], regions=[CEN], sticker=["v", "ghe_bau", 0]),
    "boat_pha": _l("boat", ["river", "sea"], regions=[MEK, NORTH, CEN], hours=(5, 21), sticker=["v", "pha", 0]),
    "boat_fastferry": _l("boat", ["sea", "port"], hours=(6, 18), sticker=["v", "fast_ferry", 0]),
    # animals
    "buffalo": _l("animal", RURAL + ["river"], regions=[NORTH, MTN, CEN, MEK], hours=(5, 18), group=(1, 4), sticker=["main", "buffalo", 0]),
    "duck": _l("animal", RURAL + ["river", "wetland"], regions=[NORTH, MEK], hours=(6, 17), group=(5, 40)),
    "egret": _l("animal", ["field", "wetland", "river"], hours=(5, 18), group=(1, 8), sticker=["main", "egret", 0]),
    "dog": _l("animal", CITY + RURAL, group=(1, 2)),
    "chicken": _l("animal", RURAL, hours=(5, 18), group=(2, 8)),
    # plants of the nature / trees packs (the country layer's stands and yards, stream divworld). stages: the rice
    # stage of core/clock.js riceStage a paddy patch shows (plant flooded / transplanted, grow, ripe, harvest, fallow);
    # elev: [min, max] m above the sea where the crop is grown (tea and coffee on hills, rubber below ~800 m)
    "rice_paddy_patch_flooded": _l("plant", ["field"], stages=["plant"], share=0.5),
    "rice_paddy_patch_young": _l("plant", ["field"], stages=["plant", "grow"], share=0.5),
    "rice_paddy_patch_green": _l("plant", ["field"], stages=["grow"], share=1),
    "rice_paddy_patch_ripe": _l("plant", ["field"], stages=["ripe", "harvest"], share=1),
    "rice_paddy_patch_stubble": _l("plant", ["field"], stages=["harvest", "fallow"], share=0.6),
    "tea_bush_row": _l("plant", ["plantation", "highland", "field"], regions=[MTN, HIGH], share=0.3, elev=(80, 1800)),
    "coffee_shrub": _l("plant", ["plantation", "highland"], regions=[HIGH, SE], share=0.5, elev=(200, 1600)),
    "rubber_tree_row": _l("plant", ["plantation", "forest"], regions=[SE, HIGH], share=0.4, elev=(0, 800)),
    "sugarcane_clump": _l("plant", ["field"], regions=[CEN, MEK, SE, HIGH], share=0.15),
    "banana_plant": _l("plant", RURAL, share=0.2),
    "mangrove_clump": _l("plant", ["coast", "wetland"], regions=[MEK, SE, CEN, NORTH], share=1),
    "pole_power": _l("street", CITY, share=0),  # (stands by rule along the wired streets, never drawn by lot)
    "palm_coconut": _l("plant", ["village", "coast"], regions=[MEK, SE, CEN], share=0.4),
    "palm_royal": _l("plant", CITY, share=0.05),
    "tree_bang": _l("plant", CITY + ["village", "coast"], share=0.15),
    "tree_sao": _l("plant", CITY + ["forest"], regions=[SE, MEK, HIGH], share=0.1),
    "tree_dau": _l("plant", CITY + ["forest"], regions=[SE, MEK, HIGH], share=0.1),
    "bamboo_clump": _l("plant", ["village"], share=0.4),
    "cay_da": _l("plant", ["village"], share=0.03),
    # ground cover (pack "cover", vnkit_c_foliage.py): instanced by the role-play (cover.js, spawn.json country.cover),
    # rice by the stage of core/clock.js riceStage, grass and weeds on fallow and verges, reeds at wet edges
    "cover_rice_flooded": _l("plant", ["field"], stages=["plant"], share=0.5),
    "cover_rice_young": _l("plant", ["field"], stages=["plant", "grow"], share=0.5),
    "cover_rice_green": _l("plant", ["field"], stages=["grow"], share=1),
    "cover_rice_ripe": _l("plant", ["field"], stages=["ripe", "harvest"], share=1),
    "cover_rice_stubble": _l("plant", ["field"], stages=["harvest", "fallow"], share=0.6),
    "cover_grass_tuft": _l("plant", ["field", "village", "town", "highland"], share=1),
    "cover_weed_clump": _l("plant", ["field", "village", "town"], share=0.4),
    "cover_reed_clump": _l("plant", ["wetland", "river", "lake", "coast"], share=0.5),
})
