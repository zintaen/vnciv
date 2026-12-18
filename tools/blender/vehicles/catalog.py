"""Complete verbatim catalog of genuine historical-to-modern Vietnamese road vehicles
listed in the 7-page reference PDF (Sections 1.1, 1.2, 1.3, 2.1, 2.2, 3.1, 3.2).

Organizes ~464 vehicles into 20 compact GLB packs (keeping every pack well under Cloudflare's 24 MiB cap)
for Blender articulation + Admin Dashboard ("Phương tiện PDF") inspection prior to runtime wiring.
"""
from __future__ import annotations

import json
import os

_REF_INDEX_PATH = os.environ.get("VNCIV_VEHICLE_REFS_INDEX") or os.path.join(
    os.path.expanduser("~"),
    ".gemini",
    "antigravity",
    "brain",
    "3920aacf-42d7-453b-9ad5-d55974bfcd3a",
    "vehicle_refs",
    "refs_index.json",
)


_REF_BASENAMES = {
    "bike_thong_nhat": "bike_thong_nhat_6view_1797376413856.jpg",
    "bike_peugeot": "bike_peugeot_6view_1797376514227.jpg",
    "bike_giant": "bike_giant_6view_v2_1797376532564.jpg",
    "moto_cub81": "moto_cub81_6view_1797376408925.jpg",
    "moto_wave_alpha": "moto_wave_alpha_6view_1797376404688.jpg",
    "moto_sirius": "moto_sirius_6view_1797376479151.jpg",
    "moto_exciter155": "moto_exciter155_6view_v2_1797376504370.jpg",
    "moto_vision": "moto_vision_6view_1797376416128.jpg",
    "moto_sh160i": "moto_sh160i_6view_1797376411982.jpg",
    "moto_vespa_sprint": "moto_vespa_sprint_6view_1797376425004.jpg",
    "moto_klara_s": "moto_klara_s_6view_v2_1797376441679.jpg",
    "car_vf3": "car_vf3_6view_1797376427305.jpg",
    "car_i10": "car_i10_6view_1797376475338.jpg",
    "car_vios": "car_vios_6view_solidroof_1797376460769.jpg",
    "car_mazda3": "car_mazda3_6view_1797376501670.jpg",
    "car_vfe34": "car_vfe34_6view_v2_1797376458068.jpg",
    "car_fortuner": "car_fortuner_6view_1797376457524.jpg",
    "car_vf8": "car_vf8_6view_1797376454860.jpg",
    "car_xpander": "car_xpander_6view_1797376499581.jpg",
    "car_ranger": "car_ranger_6view_1797376456332.jpg",
    "trike_xichlo": "trike_xichlo_6view_v2_1797376542559.jpg",
    "trike_xelam": "trike_xelam_6view_v2_1797376522568.jpg",
    "trike_bagac": "trike_bagac_6view_1797376502464.jpg",
    "bus_vinbus_thaco": "bus_vinbus_thaco_6view_v2_1797376485386.jpg",
    "truck_hino_isuzu": "truck_hino_isuzu_6view_1797376455612.jpg",
}


def _load_refs():
    out = dict(_REF_BASENAMES)
    try:
        with open(_REF_INDEX_PATH, encoding="utf-8") as f:
            raw = json.load(f)
        if isinstance(raw, dict):
            for k, v in raw.items():
                if isinstance(v, str) and v:
                    out[k] = os.path.basename(v)
    except OSError:
        pass
    return out


_REFS = _load_refs()


def _ref_for(vid, fallback=None):
    val = _REFS.get(vid) or (_REFS.get(fallback) if fallback else None)
    return os.path.basename(val) if isinstance(val, str) and val else None


def _archetype_ref_key(sp):
    vid = sp["id"]
    builder = sp["builder"]
    brand = sp.get("brand", "")
    era = sp.get("era", "")
    dims = sp.get("dims_m", [0.0, 0.0, 0.0])
    st = sp.get("style") or {}
    body = st.get("body", "")
    if builder == "bicycle_stepthrough":
        return "bike_thong_nhat"
    if builder == "bicycle_mtb_ebike":
        return "bike_giant"
    if builder == "bicycle_diamond":
        return "bike_peugeot" if any(k in era for k in ("19", "Trước", "Bao cấp")) else "bike_giant"
    if builder == "moped_vintage":
        return "moto_cub81"
    if builder == "underbone_cub_wave":
        if st.get("hyper_underbone") or any(k in vid for k in ("exciter", "winner", "raider", "satria", "sonic", "fx125", "rgv", "sport")):
            return "moto_exciter155"
        if st.get("retro_cub") or any(k in vid for k in ("cub", "dream", "dame", "dd_do")):
            return "moto_cub81"
        if brand == "Yamaha":
            return "moto_sirius"
        return "moto_wave_alpha"
    if builder == "scooter_classic_steel":
        if brand in ("Vespa (Piaggio)", "Piaggio", "Lambretta (Innocenti)") or st.get("lambretta") or st.get("spare_rear"):
            return "moto_vespa_sprint"
        if st.get("ev") or any(k in vid for k in ("vinfast", "klara", "feliz", "evo", "theon", "icon_e", "cuv_e", "uc3", "yadea", "dat_bike", "pega", "dkbike")):
            return "moto_klara_s"
        if dims[0] >= 1.98 or st.get("maxi") or st.get("sh_grille"):
            return "moto_sh160i"
        return "moto_vision"
    if builder in ("moto_standard_retro", "moto_sport_adv"):
        return "moto_exciter155"
    if builder == "trike_xichlo":
        return "trike_xichlo"
    if builder == "trike_xe_lam":
        return "trike_xelam"
    if builder == "trike_ba_gac":
        return "trike_bagac"
    if builder == "car_monocoque":
        if body == "mini_suv":
            return "car_vf3"
        if body == "hatch":
            return "car_i10"
        if body in ("coupe", "supercar", "roadster"):
            return "car_mazda3"
        if body in ("sedan", "wagon"):
            return "car_mazda3" if st.get("fastback") else "car_vios"
        if body == "pickup":
            return "car_ranger"
        if body == "cabover_truck":
            return "truck_hino_isuzu"
        if body in ("mpv", "van"):
            return "car_xpander"
        if body == "crossover":
            return "car_vfe34" if dims[0] < 4.50 else "car_vf8"
        if body in ("suv", "jeep_open"):
            if dims[0] < 4.45:
                return "car_vfe34"
            if dims[0] < 4.78 or st.get("coupe_suv") or st.get("aero_ev"):
                return "car_vf8"
            return "car_fortuner"
    if builder.startswith("bus_"):
        return "bus_vinbus_thaco"
    if builder.startswith("truck_"):
        return "truck_hino_isuzu"
    raise KeyError(f"No archetype ref sheet for {vid!r} ({builder}, {body})")


CATALOG = []


def _w2(pack, vid, name, brand, country, era, sec, builder, dims, wb, wr, seat_h, seats, colors, ref=None, **style):
    CATALOG.append({
        "pack": pack,
        "id": vid,
        "name": name,
        "brand": brand,
        "country": country,
        "era": era,
        "pdf_section": sec,
        "category": "bicycle" if builder.startswith("bicycle_") else "ebike" if "ebike" in vid else "moto",
        "builder": builder,
        "chassis": style.get("chassis", "bicycle" if builder.startswith("bicycle_") else "moto"),
        "clip": style.get("clip", "pedal" if builder.startswith("bicycle_") or "ebike" in vid else "ride"),
        "dims_m": list(dims),
        "wheelbase_m": wb,
        "wheel_r": wr,
        "seat_h": seat_h,
        "seats": seats,
        "kickstand": True,
        "colors": list(colors),
        "ref_sheet": _ref_for(vid, ref),
        "style": style,
    })


def _w3(pack, vid, name, brand, country, era, sec, builder, dims, wb, wr, seats, colors, ref=None, **style):
    CATALOG.append({
        "pack": pack,
        "id": vid,
        "name": name,
        "brand": brand,
        "country": country,
        "era": era,
        "pdf_section": sec,
        "category": "trike",
        "builder": builder,
        "chassis": "trike",
        "clip": style.get("clip", "ride"),
        "dims_m": list(dims),
        "wheelbase_m": wb,
        "wheel_r": wr,
        "seats": seats,
        "kickstand": False,
        "colors": list(colors),
        "ref_sheet": _ref_for(vid, ref),
        "style": style,
    })


def _car(pack, vid, name, brand, country, era, sec, body, dims, wb, cl, wr, colors, seats=4, ref=None, **style):
    CATALOG.append({
        "pack": pack,
        "id": vid,
        "name": name,
        "brand": brand,
        "country": country,
        "era": era,
        "pdf_section": sec,
        "category": "car",
        "builder": "car_monocoque",
        "chassis": body,
        "clip": "drive",
        "dims_m": list(dims),
        "wheelbase_m": wb,
        "clearance_m": cl,
        "wheel_r": wr,
        "seats": seats,
        "kickstand": False,
        "colors": list(colors),
        "ref_sheet": _ref_for(vid, ref),
        "style": {"body": body, **style},
    })


def _heavy(pack, vid, name, brand, country, era, sec, builder, dims, wb, wr, seats, colors, ref=None, **style):
    CATALOG.append({
        "pack": pack,
        "id": vid,
        "name": name,
        "brand": brand,
        "country": country,
        "era": era,
        "pdf_section": sec,
        "category": "bus" if builder.startswith("bus") else "truck",
        "builder": builder,
        "chassis": builder,
        "clip": "drive",
        "dims_m": list(dims),
        "wheelbase_m": wb,
        "clearance_m": style.get("clearance_m", 0.28),
        "wheel_r": wr,
        "seats": seats,
        "kickstand": False,
        "colors": list(colors),
        "ref_sheet": _ref_for(vid, ref),
        "style": style,
    })


# ===================================================================================================
# PACK 01: 1.1 Xe đạp (thô sơ) + 1.2 Xe đạp điện (36 models)
# ===================================================================================================
P1 = "veh_01_bicycles"
_C_CLASSIC_BIKE = ("#1e5e46", "#253e6b", "#9e2b2b", "#d8d6ce")
_C_GOLD_BIKE = ("#d49a28", "#2d5a42", "#eae6da")
_C_ROAD_BIKE = ("#1f6fb2", "#c8382c", "#262b33", "#e8ebe6")
_C_MTB_BIKE = ("#2f3640", "#d45a28", "#2d6e4e", "#205a94")

_w2(P1, "bike_peugeot_ca_vang", "Peugeot Cá Vàng (huyền thoại)", "Peugeot", "Pháp", "Trước 1975", "1.1 Xe đạp (Pháp)", "bicycle_diamond", (1.78, 0.56, 1.04), 1.14, 0.34, 0.80, 1, _C_GOLD_BIKE, ref="bike_peugeot", wheel="bicycle_road", lamp="chrome_round", rack=True, dynamo=True, mudguard=True, bell=True)
_w2(P1, "bike_peugeot_tho", "Peugeot Thồ", "Peugeot", "Pháp", "Trước 1975", "1.1 Xe đạp (Pháp)", "bicycle_diamond", (1.82, 0.58, 1.05), 1.16, 0.34, 0.79, 1, _C_CLASSIC_BIKE, ref="bike_peugeot", wheel="bicycle_city", rack=True, pannier_bars=True, double_top_tube=True, mudguard=True)
_w2(P1, "bike_peugeot_nu", "Peugeot Nữ (Mixte)", "Peugeot", "Pháp", "Trước 1975", "1.1 Xe đạp (Pháp)", "bicycle_stepthrough", (1.75, 0.57, 1.04), 1.11, 0.33, 0.77, 1, ("#e8e2d0", "#2f6b58", "#9a2a2e"), ref="bike_peugeot", wheel="bicycle_city", basket=True, mudguard=True, mixte=True)
_w2(P1, "bike_gr", "Xe đạp GR (1930–1960)", "GR", "Pháp", "1930–1960", "1.1 Xe đạp (Pháp)", "bicycle_diamond", (1.78, 0.56, 1.05), 1.14, 0.34, 0.79, 1, ("#243b2e", "#2d2f34", "#6e2b26"), wheel="bicycle_city", mudguard=True, lamp="chrome_round")
_w2(P1, "bike_aviac", "Aviac (nhôm cao cấp)", "Aviac", "Pháp", "1940–1960", "1.1 Xe đạp (Pháp)", "bicycle_diamond", (1.77, 0.55, 1.03), 1.13, 0.34, 0.79, 1, ("#c8ced4", "#a8b2ba", "#3a4a5a"), wheel="bicycle_road", mudguard=True, alloy_lug=True)
_w2(P1, "bike_follis_lyon", "Follis Lyon", "Follis", "Pháp", "1950–1965", "1.1 Xe đạp (Pháp)", "bicycle_diamond", (1.77, 0.55, 1.04), 1.13, 0.34, 0.79, 1, ("#234d6a", "#8e2d29", "#d8cfb8"), wheel="bicycle_road", mudguard=True, rack=True, dropbar=True)

_w2(P1, "bike_thong_nhat_ld", "Thống Nhất LD (xe nữ)", "Thống Nhất", "Việt Nam", "Bao cấp / Từ 1960", "1.1 Xe đạp (Việt Nam)", "bicycle_stepthrough", (1.74, 0.57, 1.05), 1.12, 0.33, 0.78, 1, _C_CLASSIC_BIKE, ref="bike_thong_nhat", wheel="bicycle_city", basket=True, rack=True, mudguard=True, bell=True)
_w2(P1, "bike_thong_nhat_219", "Thống Nhất 219", "Thống Nhất", "Việt Nam", "Bao cấp", "1.1 Xe đạp (Việt Nam)", "bicycle_diamond", (1.76, 0.56, 1.05), 1.13, 0.33, 0.78, 1, _C_CLASSIC_BIKE, ref="bike_thong_nhat", wheel="bicycle_city", rack=True, mudguard=True, chain_guard=True)
_w2(P1, "bike_thong_nhat_new", "Thống Nhất New (đô thị)", "Thống Nhất", "Việt Nam", "Hiện đại", "1.1 Xe đạp (Việt Nam)", "bicycle_stepthrough", (1.74, 0.58, 1.03), 1.10, 0.33, 0.78, 1, ("#e8e4da", "#2b6fa0", "#d45548", "#2d6a58"), ref="bike_thong_nhat", wheel="bicycle_city", basket=True, rack=True, mudguard=True)
_w2(P1, "bike_thong_nhat_mtb", "Thống Nhất MTB", "Thống Nhất", "Việt Nam", "Hiện đại", "1.1 Xe đạp (Việt Nam)", "bicycle_mtb_ebike", (1.76, 0.64, 1.03), 1.09, 0.34, 0.84, 1, _C_MTB_BIKE, wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_thong_nhat_tho", "Xe thồ Thống Nhất (Trường Sơn)", "Thống Nhất", "Việt Nam", "1960–1975", "1.1 Xe đạp (Việt Nam)", "bicycle_diamond", (1.84, 0.62, 1.06), 1.16, 0.34, 0.79, 1, ("#384c32", "#4c563a", "#2e3528"), wheel="bicycle_city", rack=True, pannier_bars=True, double_top_tube=True, cargo_bamboo=True)

_w2(P1, "bike_phuong_hoang", "Xe đạp Phượng Hoàng", "Phượng Hoàng (Phoenix)", "Trung Quốc", "Bao cấp", "1.1 Xe đạp (Trung Quốc)", "bicycle_diamond", (1.78, 0.57, 1.06), 1.15, 0.34, 0.80, 1, ("#1c2321", "#1e4b3a", "#7a2323"), wheel="bicycle_city", double_top_tube=True, rack=True, chain_guard=True, mudguard=True, lamp="chrome_round")
_w2(P1, "bike_vinh_cuu", "Xe đạp Vĩnh Cửu (Yongjiu)", "Vĩnh Cửu", "Trung Quốc", "1960–1985", "1.1 Xe đạp (Trung Quốc)", "bicycle_diamond", (1.80, 0.59, 1.06), 1.16, 0.34, 0.79, 1, ("#2b332c", "#2d4c3b", "#1e2024"), wheel="bicycle_city", double_top_tube=True, rack=True, pannier_bars=True, mudguard=True)
_w2(P1, "bike_con_en", "Xe đạp Liên Xô Con Én", "Kharkov / Liên Xô", "Liên Xô", "1960–1970", "1.1 Xe đạp (LX / Tiệp Khắc)", "bicycle_diamond", (1.77, 0.56, 1.04), 1.13, 0.34, 0.79, 1, ("#2b5d88", "#9a2c2c", "#265a44"), wheel="bicycle_city", rack=True, mudguard=True, lamp="chrome_round")
_w2(P1, "bike_favorit", "Favorit (Tiệp Khắc)", "Favorit", "Tiệp Khắc", "1965–1985", "1.1 Xe đạp (LX / Tiệp Khắc)", "bicycle_diamond", (1.76, 0.48, 1.00), 1.08, 0.34, 0.85, 1, ("#c8382c", "#2e6fb8", "#eae6dc"), wheel="bicycle_road", dropbar=True)
_w2(P1, "bike_maruishi", "Maruishi (Xe mini Nhật)", "Maruishi", "Nhật Bản", "1980–1995", "1.1 Xe đạp (Nhật)", "bicycle_stepthrough", (1.70, 0.56, 1.02), 1.08, 0.31, 0.76, 1, ("#d8c2a6", "#c43b42", "#2f6a82", "#eae6de"), wheel="bicycle_city", basket=True, rack=True, chain_guard=True, mudguard=True)

_w2(P1, "bike_giant_tcr", "Giant TCR (Road)", "Giant", "Đài Loan", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.72, 0.44, 0.98), 0.99, 0.34, 0.87, 1, _C_ROAD_BIKE, wheel="bicycle_road", dropbar=True, aero_tube=True)
_w2(P1, "bike_giant_contend", "Giant Contend (Road)", "Giant", "Đài Loan", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.74, 0.45, 0.99), 1.01, 0.34, 0.86, 1, _C_ROAD_BIKE, wheel="bicycle_road", dropbar=True)
_w2(P1, "bike_giant_escape", "Giant Escape (Touring)", "Giant", "Đài Loan", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.75, 0.62, 1.02), 1.075, 0.35, 0.86, 1, _C_MTB_BIKE, ref="bike_giant", wheel="bicycle_road", flatbar=True)
_w2(P1, "bike_giant_atx", "Giant ATX (MTB)", "Giant", "Đài Loan", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_mtb_ebike", (1.76, 0.66, 1.03), 1.09, 0.345, 0.85, 1, _C_MTB_BIKE, ref="bike_giant", wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_trek", "Trek (FX / Domane / Marlin)", "Trek", "Mỹ", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_mtb_ebike", (1.76, 0.65, 1.02), 1.08, 0.345, 0.85, 1, ("#b82a2a", "#1e232a", "#265fa8", "#e8e8e2"), wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_specialized", "Specialized (Allez / Rockhopper)", "Specialized", "Mỹ", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.73, 0.44, 0.98), 1.00, 0.34, 0.86, 1, ("#d4332a", "#23272e", "#f0efe8"), wheel="bicycle_road", dropbar=True, aero_tube=True)
_w2(P1, "bike_cannondale", "Cannondale (CAAD / Trail)", "Cannondale", "Mỹ", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.74, 0.45, 0.99), 1.01, 0.34, 0.86, 1, ("#2b8e58", "#1e2026", "#e4e6e8"), wheel="bicycle_road", dropbar=True)
_w2(P1, "bike_scott", "Scott (Speedster / Scale)", "Scott", "Thụy Sĩ", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_mtb_ebike", (1.76, 0.66, 1.03), 1.09, 0.345, 0.85, 1, ("#d89a28", "#23272e", "#e8ebe6"), wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_bianchi", "Bianchi (Celeste)", "Bianchi", "Ý", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.72, 0.44, 0.98), 0.99, 0.34, 0.87, 1, ("#64c8b6", "#1e2228", "#f0efe8"), wheel="bicycle_road", dropbar=True, aero_tube=True)
_w2(P1, "bike_cervelo", "Cervélo (Aero Road)", "Cervélo", "Canada", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.71, 0.43, 0.97), 0.985, 0.34, 0.87, 1, ("#1f2328", "#c82d2d", "#f0efe8"), wheel="bicycle_road", dropbar=True, aero_tube=True)
_w2(P1, "bike_trinx", "Trinx", "Trinx", "Trung Quốc", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_mtb_ebike", (1.75, 0.64, 1.02), 1.08, 0.335, 0.84, 1, ("#232730", "#1f6fb2", "#c8382c"), wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_califa", "Califa", "Califa", "Việt Nam / QT", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_diamond", (1.75, 0.60, 1.02), 1.07, 0.34, 0.84, 1, ("#26689c", "#d64836", "#d8dad4"), wheel="bicycle_road", flatbar=True)
_w2(P1, "bike_dtfly", "DTFly", "DTFly", "Việt Nam / TQ", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_mtb_ebike", (1.75, 0.64, 1.02), 1.08, 0.335, 0.84, 1, ("#1f242c", "#d66828", "#f0efe8"), wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_rockrider", "Rockrider (Decathlon)", "Rockrider", "Pháp", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_mtb_ebike", (1.77, 0.67, 1.04), 1.10, 0.35, 0.85, 1, ("#2b333a", "#c8462c", "#2d6f9e"), wheel="bicycle_mtb", susp_fork=True)
_w2(P1, "bike_btwin", "BTWIN (Decathlon)", "BTWIN", "Pháp", "Hiện đại", "1.1 Xe đạp (Hiện đại)", "bicycle_stepthrough", (1.72, 0.60, 1.02), 1.06, 0.33, 0.80, 1, ("#2c729e", "#eae6dc", "#2a3038"), wheel="bicycle_city", mudguard=True, rack=True, basket=True)

_w2(P1, "ebike_vinfast", "VinFast Xe đạp điện (DrgnFly)", "VinFast", "Việt Nam", "Hiện đại", "1.2 Xe đạp điện", "bicycle_mtb_ebike", (1.76, 0.68, 1.04), 1.11, 0.30, 0.80, 1, ("#1c2026", "#d8d6ce", "#00a89c", "#b8362a"), ebike=True, wheel="bicycle_mtb", battery_pack=True, fat_tire=True, lamp="led")
_w2(P1, "ebike_btwin", "BTWIN Đạp điện", "BTWIN", "Pháp", "Hiện đại", "1.2 Xe đạp điện", "bicycle_stepthrough", (1.75, 0.61, 1.04), 1.09, 0.33, 0.80, 1, ("#2a5a8a", "#e8ebe6", "#3a4048"), ebike=True, wheel="bicycle_city", battery_pack=True, rack=True, mudguard=True, lamp="led")
_w2(P1, "ebike_rockrider", "Rockrider Đạp điện (E-EXPL)", "Rockrider", "Pháp", "Hiện đại", "1.2 Xe đạp điện", "bicycle_mtb_ebike", (1.80, 0.68, 1.05), 1.12, 0.35, 0.86, 1, ("#2b333a", "#d4a628", "#2d6e58"), ebike=True, wheel="bicycle_mtb", susp_fork=True, battery_pack=True, lamp="led")
_w2(P1, "ebike_giant", "Giant Đạp điện (Explore E+)", "Giant", "Đài Loan", "Hiện đại", "1.2 Xe đạp điện", "bicycle_mtb_ebike", (1.78, 0.64, 1.04), 1.10, 0.34, 0.84, 1, ("#2f3640", "#1f6fb2", "#d8dce2"), ebike=True, wheel="bicycle_mtb", susp_fork=True, battery_pack=True, rack=True, mudguard=True, lamp="led")
_w2(P1, "ebike_trek", "Trek Đạp điện (Dual Sport+ / Rail)", "Trek", "Mỹ", "Hiện đại", "1.2 Xe đạp điện", "bicycle_mtb_ebike", (1.78, 0.66, 1.04), 1.11, 0.345, 0.85, 1, ("#232730", "#9e2b2b", "#2c6ea8"), ebike=True, wheel="bicycle_mtb", susp_fork=True, battery_pack=True, lamp="led")


# ===================================================================================================
# PACK 02: 1.3 Xe máy trước năm 1975 (Miền Nam – Sài Gòn xưa) (38 models)
# ===================================================================================================
P2 = "veh_02_moto_pre1975"
_C_RETRO_VESPA = ("#dce2d6", "#78a6a0", "#d49a3a", "#3a5a82", "#8e2d28")
_C_LAM = ("#d8e2dc", "#2d746b", "#c95b38", "#3d5e88")
_C_MOPED = ("#d9942a", "#8e342b", "#3a6288", "#eae4d2")

_w2(P2, "moto_mobylette_av3", "Mobylette AV3", "Motobécane", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.74, 0.64, 0.98), 1.14, 0.28, 0.76, 1, ("#4b4e54", "#6e5a44", "#2e343c"), pedals=True, wheel="wire", front_tank=False, under_tank=True)
_w2(P2, "moto_mobylette_av7", "Mobylette AV7", "Motobécane", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.76, 0.65, 0.99), 1.15, 0.28, 0.76, 1, ("#6ea2b4", "#e8dfc6", "#3d4650"), pedals=True, wheel="wire")
_w2(P2, "moto_mobylette_av89", "Mobylette AV89 (Cá Xanh / Đỏ)", "Motobécane", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.78, 0.66, 1.00), 1.16, 0.275, 0.77, 1, ("#b85828", "#8e2d24", "#e6c67a"), pedals=True, wheel="wire", twin_seat=False)
_w2(P2, "moto_velosolex_330", "VéloSolex 330", "VéloSolex", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.72, 0.60, 0.98), 1.11, 0.29, 0.78, 1, ("#1c1e22", "#34383e"), pedals=True, wheel="bicycle_city", front_wheel_engine=True)
_w2(P2, "moto_velosolex_380", "VéloSolex 380 / 3800", "VéloSolex", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.74, 0.61, 0.99), 1.12, 0.29, 0.78, 1, ("#1c1e22", "#9e2d28", "#2d5a8a"), pedals=True, wheel="bicycle_city", front_wheel_engine=True)
_w2(P2, "moto_velosolex_460", "VéloSolex 460 / 4600", "VéloSolex", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.74, 0.61, 0.99), 1.12, 0.29, 0.78, 1, ("#d4a628", "#eae4d2", "#1c1e22"), pedals=True, wheel="bicycle_city", front_wheel_engine=True)
_w2(P2, "moto_peugeot_moped", "Peugeot 103 Moped", "Peugeot", "Pháp", "Trước 1975", "1.3 Xe máy (Pháp pre-75)", "moped_vintage", (1.76, 0.64, 0.98), 1.15, 0.27, 0.76, 1, ("#e89c30", "#f0efe8", "#2c6ea8"), pedals=True, wheel="wire")

_w2(P2, "moto_vespa_acma", "Vespa ACMA (đèn dưới)", "Vespa (Piaggio)", "Ý / Pháp", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.74, 0.68, 1.06), 1.21, 0.22, 0.76, 2, _C_RETRO_VESPA, ref="moto_vespa_sprint", wheel="steel_cap", fender_lamp=True, spare_rear=True)
_w2(P2, "moto_vespa_standard150", "Vespa Standard 150 (VBA/VBB)", "Vespa (Piaggio)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.75, 0.68, 1.06), 1.21, 0.22, 0.77, 2, _C_RETRO_VESPA, ref="moto_vespa_sprint", wheel="steel_cap", round_head=True, spare_rear=True)
_w2(P2, "moto_vespa_super150", "Vespa Super 150", "Vespa (Piaggio)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.76, 0.68, 1.07), 1.22, 0.225, 0.77, 2, _C_RETRO_VESPA, ref="moto_vespa_sprint", wheel="steel_cap", round_head=True)
_w2(P2, "moto_vespa_sprint_co", "Vespa Sprint cổ (đèn vuông)", "Vespa (Piaggio)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.77, 0.68, 1.08), 1.23, 0.23, 0.78, 2, _C_RETRO_VESPA, ref="moto_vespa_sprint", wheel="steel_cap", trap_head=True)
_w2(P2, "moto_vespa_rally", "Vespa Rally 180/200", "Vespa (Piaggio)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.79, 0.69, 1.08), 1.24, 0.23, 0.78, 2, ("#d45a28", "#e8e4da", "#d4a628"), ref="moto_vespa_sprint", wheel="steel_cap", round_head=True)

_w2(P2, "moto_lambretta_li1", "Lambretta LI Series 1", "Lambretta (Innocenti)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.79, 0.68, 1.06), 1.28, 0.23, 0.77, 2, _C_LAM, wheel="steel_cap", lambretta=True)
_w2(P2, "moto_lambretta_li2", "Lambretta LI Series 2 (Lam bầu)", "Lambretta (Innocenti)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.80, 0.69, 1.07), 1.28, 0.23, 0.77, 2, _C_LAM, wheel="steel_cap", lambretta=True, plump=True)
_w2(P2, "moto_lambretta_li3", "Lambretta LI Series 3", "Lambretta (Innocenti)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.81, 0.68, 1.06), 1.29, 0.23, 0.77, 2, _C_LAM, wheel="steel_cap", lambretta=True)
_w2(P2, "moto_lambretta_special", "Lambretta Special", "Lambretta (Innocenti)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.81, 0.68, 1.06), 1.29, 0.23, 0.77, 2, ("#c89e48", "#d8e0d8", "#2d688a"), wheel="steel_cap", lambretta=True)
_w2(P2, "moto_lambretta_sport", "Lambretta Sport (SX200)", "Lambretta (Innocenti)", "Ý", "Trước 1975", "1.3 Xe máy (Ý pre-75)", "scooter_classic_steel", (1.82, 0.68, 1.06), 1.29, 0.23, 0.77, 2, ("#eae6de", "#c8382c", "#2c689c"), wheel="steel_cap", lambretta=True)

_w2(P2, "moto_honda_dame_c50", "Honda Dame (C50)", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "underbone_cub_wave", (1.76, 0.68, 1.04), 1.18, 0.275, 0.74, 2, ("#7ea8c4", "#f0efe8", "#2d6a58", "#8e2d28"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True)
_w2(P2, "moto_honda_67", "Honda SS50 (Honda 67)", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.81, 0.67, 1.03), 1.19, 0.275, 0.76, 2, ("#1c2026", "#9a2428", "#2a588a"), wheel="wire", chrome_tank=True, flat_seat=True)
_w2(P2, "moto_honda_cub_c70", "Honda Super Cub C70/C90", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "underbone_cub_wave", (1.78, 0.69, 1.05), 1.19, 0.275, 0.74, 2, ("#2b5d52", "#4e7c96", "#ece8dc"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True)
_w2(P2, "moto_honda_cl50", "Honda CL50 (Scrambler 68)", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.83, 0.71, 1.04), 1.20, 0.28, 0.77, 2, ("#c8382c", "#22252b", "#d8d6ce"), wheel="wire", high_exhaust=True)
_w2(P2, "moto_honda_cl70", "Honda CL70", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.84, 0.72, 1.04), 1.21, 0.285, 0.77, 2, ("#e88e28", "#23262e", "#2d689c"), wheel="wire", high_exhaust=True)
_w2(P2, "moto_honda_pc50", "Honda PC50 (có bàn đạp)", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moped_vintage", (1.74, 0.64, 0.98), 1.14, 0.27, 0.75, 1, ("#e8b830", "#c8382c", "#eae6dc"), pedals=True, wheel="wire")
_w2(P2, "moto_honda_z50", "Honda Z50 (Monkey)", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.38, 0.62, 0.86), 0.90, 0.19, 0.66, 1, ("#c83228", "#e8b82e", "#eae6dc"), wheel="steel_cap", mini=True, high_exhaust=True)
_w2(P2, "moto_honda_ct70", "Honda CT70 (Dax)", "Honda", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.54, 0.65, 0.94), 1.05, 0.21, 0.73, 2, ("#2b6e9e", "#c8462c", "#d4a628"), wheel="steel_cap", t_frame=True, high_exhaust=True)

_w2(P2, "moto_suzuki_dame", "Suzuki Dame", "Suzuki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "underbone_cub_wave", (1.76, 0.68, 1.03), 1.18, 0.275, 0.74, 2, ("#3a729e", "#eae4d2", "#8e2d28"), wheel="wire", retro_cub=True, legshield=True)
_w2(P2, "moto_suzuki_as50", "Suzuki AS50 Maverick", "Suzuki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.82, 0.69, 1.03), 1.20, 0.28, 0.76, 2, ("#c8382c", "#1e2228", "#3a6fb0"), wheel="wire", chrome_tank=True)
_w2(P2, "moto_suzuki_cady", "Suzuki Mini Cady", "Suzuki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moped_vintage", (1.68, 0.63, 0.96), 1.10, 0.25, 0.74, 1, ("#f0d038", "#c8462c", "#eae6dc"), wheel="wire")
_w2(P2, "moto_suzuki_m12", "Suzuki M12", "Suzuki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.79, 0.67, 1.02), 1.18, 0.275, 0.75, 2, ("#26588c", "#1d2026", "#9a2a2a"), wheel="wire", flat_seat=True)
_w2(P2, "moto_suzuki_m15", "Suzuki M15", "Suzuki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.80, 0.67, 1.02), 1.18, 0.275, 0.75, 2, ("#b83028", "#23262e", "#e8e4da"), wheel="wire", flat_seat=True)
_w2(P2, "moto_suzuki_m31", "Suzuki M31", "Suzuki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moped_vintage", (1.76, 0.65, 1.00), 1.16, 0.27, 0.75, 1, ("#2d688a", "#e8e4da", "#8e2d28"), wheel="wire")

_w2(P2, "moto_yamaha_dame", "Yamaha Dame (U5/MF1)", "Yamaha", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "underbone_cub_wave", (1.76, 0.68, 1.03), 1.18, 0.275, 0.74, 2, ("#7aa6b8", "#e8e4da", "#9a282c"), wheel="wire", retro_cub=True, legshield=True)
_w2(P2, "moto_yamaha_yf5", "Yamaha YF5 / YG1", "Yamaha", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.82, 0.68, 1.03), 1.20, 0.28, 0.76, 2, ("#23262e", "#9e2b2b", "#d8d6ce"), wheel="wire", chrome_tank=True)
_w2(P2, "moto_yamaha_moped50", "Yamaha Moped 50cc (YB50)", "Yamaha", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moped_vintage", (1.76, 0.65, 0.99), 1.15, 0.27, 0.75, 1, _C_MOPED, wheel="wire")
_w2(P2, "moto_kawasaki_moped", "Kawasaki Moped (M5/G3)", "Kawasaki", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.80, 0.68, 1.02), 1.18, 0.275, 0.76, 2, ("#2d6e46", "#1d2026", "#c8382c"), wheel="wire")
_w2(P2, "moto_bridgestone_moped", "Bridgestone Moped (BS50/90)", "Bridgestone", "Nhật Bản", "Trước 1975", "1.3 Xe máy (Nhật pre-75)", "moto_standard_retro", (1.78, 0.66, 1.01), 1.17, 0.275, 0.75, 2, ("#c83228", "#e8e4da", "#22252b"), wheel="wire")

_w2(P2, "moto_puch", "Puch Maxi (Áo)", "Puch", "Áo", "Trước 1975", "1.3 Xe máy (Châu Âu pre-75)", "moped_vintage", (1.74, 0.64, 0.98), 1.14, 0.27, 0.75, 1, ("#e89a2a", "#eae6dc", "#2d688a"), pedals=True, wheel="wire")
_w2(P2, "moto_sachs_goebel", "Sachs / Goebel Moped", "Sachs", "Đức", "Trước 1975", "1.3 Xe máy (Châu Âu pre-75)", "moped_vintage", (1.76, 0.64, 0.99), 1.15, 0.28, 0.76, 1, ("#2e4e6e", "#7a2c2c", "#262b30"), pedals=True, wheel="wire")


# ===================================================================================================
# PACK 03: Bao cấp (1980–1990) + SYM + Piaggio/Vespa/Aprilia/MotoGuzzi + Kawasaki + Daelim + VinFast (38)
# ===================================================================================================
P3 = "veh_03_moto_baocap_misc"
_w2(P3, "moto_simson_s51", "Simson SS51 (Simson Kích)", "Simson", "Đông Đức", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "moto_standard_retro", (1.88, 0.71, 1.06), 1.21, 0.285, 0.79, 2, ("#b85228", "#2d6a44", "#d8a428"), wheel="wire", high_exhaust=True, flat_seat=True)
_w2(P3, "moto_minsk_125", "Minsk 125 (Min-khờ)", "Minsk", "Liên Xô cũ", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "moto_standard_retro", (2.02, 0.76, 1.11), 1.27, 0.305, 0.80, 2, ("#2a5c3c", "#1e3a6d", "#8e2d28"), wheel="wire", rack_rear=True, flat_seat=True)
_w2(P3, "moto_babetta_50", "Babetta 50", "Babetta (Jawa)", "Tiệp Khắc", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "moped_vintage", (1.73, 0.64, 0.99), 1.14, 0.27, 0.75, 1, ("#d86828", "#e8c42a", "#eae4d2"), pedals=True, wheel="wire")
_w2(P3, "moto_babetta_125", "Babetta 125 (Mustang / Jawa)", "Babetta (Jawa)", "Tiệp Khắc", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "moto_standard_retro", (1.80, 0.67, 1.02), 1.18, 0.28, 0.76, 2, ("#b82a2a", "#26588c", "#eae4d2"), wheel="wire")
_w2(P3, "moto_cub_78", "Honda Cub 78", "Honda", "Nhật Bản", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "underbone_cub_wave", (1.76, 0.69, 1.04), 1.18, 0.275, 0.735, 2, ("#4b7f9e", "#e8e4da", "#2e6f5e"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True)
_w2(P3, "moto_cub_79", "Honda Cub 79 (Cánh én)", "Honda", "Nhật Bản", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "underbone_cub_wave", (1.76, 0.71, 1.05), 1.18, 0.275, 0.735, 2, ("#3a7268", "#4f84a6", "#e8e4da"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True, winged_bar=True)
_w2(P3, "moto_cub_81", "Honda Cub 81 (Kim vàng giọt lệ)", "Honda", "Nhật Bản", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "underbone_cub_wave", (1.72, 0.70, 1.05), 1.19, 0.275, 0.735, 2, ("#2e6f5e", "#4b7f9e", "#9e2d29", "#d8cfb8"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True)
_w2(P3, "moto_cub_82", "Honda Cub 82 (Đèn vuông)", "Honda", "Nhật Bản", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "underbone_cub_wave", (1.80, 0.69, 1.05), 1.20, 0.275, 0.74, 2, ("#1f3a60", "#2d6a54", "#eae6dc"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True, sq_head=True)
_w2(P3, "moto_honda_dd_do", "Honda DD Đỏ (70)", "Honda", "Nhật Bản", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "underbone_cub_wave", (1.81, 0.68, 1.04), 1.20, 0.275, 0.74, 2, ("#b82424", "#d4332a"), ref="moto_cub81", wheel="wire", retro_cub=True, legshield=True, sq_head=True)
_w2(P3, "moto_honda_cd90", "Honda CD90 Benly (Hoàng tử đen)", "Honda", "Nhật Bản", "Bao cấp (1980s)", "1.3 Xe máy (Bao cấp)", "moto_standard_retro", (1.89, 0.72, 1.05), 1.22, 0.285, 0.77, 2, ("#1b1e23", "#2b3038"), wheel="wire", chrome_tank=True, twin_pipe=True)

_w2(P3, "moto_sym_bonus", "SYM Bonus 125", "SYM", "Đài Loan", "Công nghiệp hóa", "1.3 SYM", "moto_standard_retro", (1.94, 0.74, 1.06), 1.26, 0.285, 0.77, 2, ("#1e2128", "#9a2428", "#2d5284"), wheel="wire")
_w2(P3, "moto_sym_husky", "SYM Husky 125", "SYM", "Đài Loan", "Công nghiệp hóa", "1.3 SYM", "moto_standard_retro", (1.98, 0.76, 1.08), 1.28, 0.29, 0.76, 2, ("#22262e", "#7a3028", "#e8e4da"), wheel="wire", cruiser=True)
_w2(P3, "moto_sym_star", "SYM Star (SR / StarX)", "SYM", "Đài Loan", "Công nghiệp hóa", "1.3 SYM", "underbone_cub_wave", (1.92, 0.68, 1.08), 1.24, 0.285, 0.77, 2, ("#b42828", "#1e2228", "#1f4e8c"), wheel="alloy5")
_w2(P3, "moto_sym_attila", "SYM Attila (Elizabeth / Victoria)", "SYM", "Đài Loan", "Công nghiệp hóa", "1.3 SYM", "scooter_classic_steel", (1.80, 0.67, 1.12), 1.25, 0.245, 0.76, 2, ("#f2efe6", "#9a222a", "#d4b48a", "#1e2228"), wheel="alloy5")
_w2(P3, "moto_sym_shark", "SYM Shark", "SYM", "Đài Loan", "Công nghiệp hóa", "1.3 SYM", "scooter_classic_steel", (2.06, 0.73, 1.13), 1.35, 0.285, 0.79, 2, ("#1e2128", "#f0efe8", "#565c64"), wheel="alloy5twin", modern_sc=True)
_w2(P3, "moto_sym_naga", "SYM Naga 150", "SYM", "Đài Loan", "Hiện đại", "1.3 SYM", "scooter_classic_steel", (1.96, 0.72, 1.12), 1.32, 0.27, 0.78, 2, ("#252a32", "#2d6e58", "#d66828"), wheel="alloy5twin", modern_sc=True)
_w2(P3, "moto_sym_priti", "SYM Priti 125", "SYM", "Đài Loan", "Hiện đại", "1.3 SYM", "scooter_classic_steel", (1.78, 0.63, 1.06), 1.24, 0.24, 0.75, 2, ("#f2efe6", "#4f7fa8", "#a8c6c2"), wheel="alloy5", modern_sc=True)
_w2(P3, "moto_sym_tuscany", "SYM Tuscany 150", "SYM", "Đài Loan", "Hiện đại", "1.3 SYM", "scooter_classic_steel", (1.85, 0.67, 1.12), 1.30, 0.25, 0.78, 2, ("#f0efe8", "#8e2d28", "#2d5a46"), wheel="alloy5")
_w2(P3, "moto_sym_angela", "SYM Angela 50", "SYM", "Đài Loan", "Hiện đại", "1.3 SYM", "underbone_cub_wave", (1.88, 0.68, 1.07), 1.22, 0.275, 0.76, 2, ("#e8a8b8", "#f0efe8", "#3a6fa8"), wheel="wire")

_w2(P3, "moto_vespa_heritage", "Vespa Cổ (PX / Vintage)", "Vespa (Piaggio)", "Ý", "Sưu tầm", "1.3 Piaggio / Vespa / Aprilia", "scooter_classic_steel", (1.78, 0.69, 1.08), 1.23, 0.23, 0.78, 2, _C_RETRO_VESPA, ref="moto_vespa_sprint", wheel="steel_cap", round_head=True, spare_rear=True)
_w2(P3, "moto_vespa_sprint", "Vespa Hiện đại (Sprint / Primavera)", "Vespa (Piaggio)", "Ý", "Hiện đại", "1.3 Piaggio / Vespa / Aprilia", "scooter_classic_steel", (1.863, 0.695, 1.145), 1.34, 0.25, 0.785, 2, ("#e6a82e", "#e8e6de", "#2d323a", "#c8322a", "#3f7a72"), ref="moto_vespa_sprint", wheel="alloy6", modern_sc=True, hex_head=True)
_w2(P3, "moto_piaggio_x9", "Piaggio X9 (Maxi-Scooter)", "Piaggio", "Ý", "2000s", "1.3 Piaggio / Vespa / Aprilia", "scooter_classic_steel", (2.13, 0.91, 1.35), 1.50, 0.28, 0.78, 2, ("#323842", "#c6cbd2", "#1c2026"), wheel="alloy5twin", modern_sc=True, windscreen=True)
_w2(P3, "moto_piaggio_liberty", "Piaggio Liberty", "Piaggio", "Ý", "Hiện đại", "1.3 Piaggio / Vespa / Aprilia", "scooter_classic_steel", (1.94, 0.69, 1.14), 1.34, 0.28, 0.78, 2, ("#f2f0e8", "#1d222a", "#264e82", "#8e2428"), wheel="alloy10", modern_sc=True)
_w2(P3, "moto_piaggio_fly", "Piaggio Fly", "Piaggio", "Ý", "2006–2016", "1.3 Piaggio / Vespa / Aprilia", "scooter_classic_steel", (1.85, 0.70, 1.12), 1.30, 0.25, 0.76, 2, ("#f2f0e8", "#1e2128", "#b42828"), wheel="alloy5", modern_sc=True)
_w2(P3, "moto_piaggio_beverly", "Piaggio Beverly", "Piaggio", "Ý", "Hiện đại", "1.3 Piaggio / Vespa / Aprilia", "scooter_classic_steel", (2.12, 0.80, 1.24), 1.54, 0.29, 0.80, 2, ("#4b525c", "#1d2026", "#f0efe8"), wheel="alloy10", modern_sc=True, windscreen=True)
_w2(P3, "moto_aprilia", "Aprilia (SR GT / RS)", "Aprilia", "Ý", "Hiện đại", "1.3 Piaggio / Vespa / Aprilia", "moto_sport_adv", (1.99, 0.74, 1.14), 1.37, 0.295, 0.81, 2, ("#1d2026", "#c82d2d", "#4c545e"), wheel="sport", dual_head=True)
_w2(P3, "moto_moto_guzzi", "Moto Guzzi (V7)", "Moto Guzzi", "Ý", "Hiện đại", "1.3 Piaggio / Vespa / Aprilia", "moto_standard_retro", (2.16, 0.80, 1.11), 1.45, 0.31, 0.78, 2, ("#22262e", "#1e4c8c", "#a83228"), wheel="wire", v_twin_trans=True, twin_pipe=True)

_w2(P3, "moto_kawasaki_max", "Kawasaki Max (Kaze / Max II)", "Kawasaki", "Nhật Bản", "1998–2005", "1.3 Kawasaki", "underbone_cub_wave", (1.90, 0.69, 1.07), 1.24, 0.285, 0.77, 2, ("#2c7844", "#23262e", "#8e2d28"), wheel="wire")
_w2(P3, "moto_kawasaki_ksr", "Kawasaki KSR 110", "Kawasaki", "Nhật Bản", "2005–2015", "1.3 Kawasaki", "moto_sport_adv", (1.72, 0.72, 1.02), 1.16, 0.24, 0.75, 1, ("#4aa638", "#1d2026", "#f0efe8"), wheel="alloy5", naked=True, mini=True)
_w2(P3, "moto_kawasaki_ninja", "Kawasaki Ninja (400 / ZX-6R)", "Kawasaki", "Nhật Bản", "Hiện đại", "1.3 Kawasaki", "moto_sport_adv", (2.02, 0.73, 1.13), 1.39, 0.30, 0.79, 2, ("#32a644", "#1d2026", "#f0efe8"), wheel="sport", fairing=True, dual_head=True)
_w2(P3, "moto_kawasaki_z", "Kawasaki Z (Z400 / Z900 / Z1000)", "Kawasaki", "Nhật Bản", "Hiện đại", "1.3 Kawasaki", "moto_sport_adv", (2.07, 0.82, 1.08), 1.44, 0.305, 0.80, 2, ("#2a9c40", "#1e2026", "#464c54"), wheel="sport", naked=True, streetfighter=True)
_w2(P3, "moto_kawasaki_versys", "Kawasaki Versys (X-300 / 650)", "Kawasaki", "Nhật Bản", "Hiện đại", "1.3 Kawasaki", "moto_sport_adv", (2.16, 0.84, 1.38), 1.43, 0.32, 0.82, 2, ("#2f8e46", "#232730", "#d8dad4"), wheel="alloy5twin", adv=True, windscreen=True, beak=True)

_w2(P3, "moto_daelim_citi", "Daelim Citi 100", "Daelim", "Hàn Quốc", "1995–2005", "1.3 Daelim", "underbone_cub_wave", (1.89, 0.69, 1.06), 1.22, 0.28, 0.76, 2, ("#8e2428", "#233c68", "#d6d4cc"), wheel="wire", retro_cub=True, legshield=True)
_w2(P3, "moto_daelim_scooter", "Daelim Xe tay ga (Beso / S3)", "Daelim", "Hàn Quốc", "2000s", "1.3 Daelim", "scooter_classic_steel", (1.92, 0.70, 1.13), 1.32, 0.255, 0.76, 2, ("#e8e4da", "#2a2f38", "#b42c2c"), wheel="alloy5", modern_sc=True)

_w2(P3, "moto_vinfast_klara_s", "VinFast Klara S", "VinFast", "Việt Nam", "Hiện đại", "1.3 VinFast (Xe máy điện)", "scooter_classic_steel", (1.89, 0.684, 1.125), 1.321, 0.245, 0.76, 2, ("#f4f2ea", "#2c7c88", "#1d2228", "#9a2328", "#2d4c7a"), ref="moto_klara_s", wheel="alloy6", modern_sc=True, ev=True, v_drl=True)
_w2(P3, "moto_vinfast_feliz_s", "VinFast Feliz S", "VinFast", "Việt Nam", "Hiện đại", "1.3 VinFast (Xe máy điện)", "scooter_classic_steel", (1.91, 0.67, 1.11), 1.32, 0.26, 0.77, 2, ("#f4f2ea", "#2b5c42", "#1d2228", "#b42828"), ref="moto_klara_s", wheel="alloy5twin", modern_sc=True, ev=True, v_drl=True)
_w2(P3, "moto_vinfast_evo200", "VinFast Evo 200", "VinFast", "Việt Nam", "Hiện đại", "1.3 VinFast (Xe máy điện)", "scooter_classic_steel", (1.80, 0.68, 1.09), 1.27, 0.23, 0.75, 2, ("#f4f2ea", "#e8c838", "#1d2228", "#2a6e9e"), wheel="alloy5", modern_sc=True, ev=True, round_head=True)
_w2(P3, "moto_vinfast_theon_s", "VinFast Theon S", "VinFast", "Việt Nam", "Hiện đại", "1.3 VinFast (Xe máy điện)", "scooter_classic_steel", (2.00, 0.73, 1.19), 1.38, 0.285, 0.78, 2, ("#f4f2ea", "#1d2228", "#9a2328"), wheel="alloy5twin", modern_sc=True, ev=True, windscreen=True, dual_head=True)


# ===================================================================================================
# PACK 04a: Honda Việt Nam (29 models)
# ===================================================================================================
P4A = "veh_04a_moto_honda"
_w2(P4A, "honda_dream_ii", "Honda Dream II", "Honda", "Nhật Bản", "1992–nay", "1.3 Honda VN (Xe số)", "underbone_cub_wave", (1.91, 0.69, 1.07), 1.22, 0.28, 0.76, 2, ("#4a2322", "#1e2126", "#eae4d8"), wheel="wire", retro_cub=True, sq_head=True, legshield=True)
_w2(P4A, "honda_win100", "Honda Win 100", "Honda", "Nhật Bản", "1990–2005", "1.3 Honda VN (Xe số)", "moto_standard_retro", (1.92, 0.74, 1.06), 1.25, 0.285, 0.76, 2, ("#1f2328", "#8e2424", "#284c7c"), wheel="wire", sq_head=True, flat_seat=True)
_w2(P4A, "honda_wave_alpha", "Honda Wave Alpha 110", "Honda", "Nhật Bản", "2002–nay", "1.3 Honda VN (Xe số)", "underbone_cub_wave", (1.91, 0.70, 1.07), 1.234, 0.285, 0.768, 2, ("#1f242c", "#b42424", "#1f4b8c", "#eceae2"), ref="moto_wave_alpha", wheel="wire")
_w2(P4A, "honda_wave_s", "Honda Wave S 110", "Honda", "Nhật Bản", "2006–2016", "1.3 Honda VN (Xe số)", "underbone_cub_wave", (1.91, 0.70, 1.07), 1.235, 0.285, 0.77, 2, ("#9a2428", "#1f242c", "#2d588a"), ref="moto_wave_alpha", wheel="alloy5")
_w2(P4A, "honda_wave_rs", "Honda Wave RS / RSX", "Honda", "Nhật Bản", "2008–nay", "1.3 Honda VN (Xe số)", "underbone_cub_wave", (1.92, 0.71, 1.08), 1.24, 0.285, 0.77, 2, ("#c62b28", "#2d6ea8", "#f0efe8", "#1e2026"), ref="moto_wave_alpha", wheel="alloy5", sporty_cowl=True)
_w2(P4A, "honda_future", "Honda Future 125 FI", "Honda", "Nhật Bản", "1999–nay", "1.3 Honda VN (Xe số)", "underbone_cub_wave", (1.93, 0.71, 1.09), 1.255, 0.285, 0.77, 2, ("#1f3a60", "#8e1f24", "#eae6dc", "#23262e"), wheel="alloy5", fat_apron=True)
_w2(P4A, "honda_blade", "Honda Blade 110", "Honda", "Nhật Bản", "2014–nay", "1.3 Honda VN (Xe số)", "underbone_cub_wave", (1.92, 0.70, 1.07), 1.235, 0.285, 0.77, 2, ("#c82e28", "#1f242c", "#245494"), ref="moto_wave_alpha", wheel="alloy5", sporty_cowl=True)
_w2(P4A, "honda_cd", "Honda CD125 Benly", "Honda", "Nhật Bản", "1985–2003", "1.3 Honda VN (Xe số)", "moto_standard_retro", (1.96, 0.75, 1.07), 1.29, 0.29, 0.76, 2, ("#1b1e24", "#284c7a"), wheel="wire", chrome_tank=True, twin_pipe=True)
_w2(P4A, "honda_cg", "Honda CG125", "Honda", "Nhật Bản", "1985–nay", "1.3 Honda VN (Xe số)", "moto_standard_retro", (1.92, 0.73, 1.06), 1.26, 0.29, 0.77, 2, ("#9e2828", "#1f2228", "#eae4d2"), wheel="wire", flat_seat=True)

_w2(P4A, "honda_spacy", "Honda Spacy 125", "Honda", "Nhật Bản", "1996–2009", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.79, 0.66, 1.11), 1.24, 0.24, 0.75, 2, ("#e8dfc8", "#8e2d28", "#1e2228"), wheel="alloy5")
_w2(P4A, "honda_at", "Honda @ 150", "Honda", "Nhật Bản", "2000–2007", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.99, 0.72, 1.15), 1.36, 0.265, 0.78, 2, ("#eae6de", "#2b5e8c", "#505660"), wheel="alloy5twin", modern_sc=True)
_w2(P4A, "honda_dylan", "Honda Dylan 150", "Honda", "Nhật Bản", "2002–2008", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.98, 0.71, 1.15), 1.35, 0.265, 0.78, 2, ("#9a1e24", "#2a2f38", "#e8e4da"), wheel="alloy5twin", modern_sc=True)
_w2(P4A, "honda_lead", "Honda Lead 125", "Honda", "Nhật Bản", "2009–nay", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.84, 0.68, 1.13), 1.27, 0.245, 0.76, 2, ("#f2efe8", "#9a2228", "#1f3a60", "#22262e"), wheel="alloy5", modern_sc=True, plump=True)
_w2(P4A, "honda_airblade", "Honda Air Blade 125/160", "Honda", "Nhật Bản", "2007–nay", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.89, 0.69, 1.11), 1.29, 0.26, 0.77, 2, ("#1e2128", "#b82424", "#234a84", "#eceae2"), wheel="alloy6", modern_sc=True, dual_head=True, backbone_tunnel=True)
_w2(P4A, "honda_vision", "Honda Vision 110", "Honda", "Nhật Bản", "2011–nay", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.871, 0.686, 1.101), 1.255, 0.255, 0.761, 2, ("#f2efe6", "#232730", "#1e3a6d", "#8d1d24", "#d6ccb8"), ref="moto_vision", wheel="alloy6", modern_sc=True)
_w2(P4A, "honda_sh", "Honda SH 160i", "Honda", "Nhật Bản", "2005–nay", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (2.09, 0.739, 1.129), 1.353, 0.295, 0.799, 2, ("#f5f4ef", "#1e2026", "#9a1d24", "#464c54"), ref="moto_sh160i", wheel="alloy5twin", modern_sc=True, sh_grille=True)
_w2(P4A, "honda_pcx", "Honda PCX 160", "Honda", "Nhật Bản", "2010–nay", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.94, 0.74, 1.11), 1.31, 0.26, 0.76, 2, ("#1f232a", "#f2efe8", "#9a2228"), wheel="alloy5twin", modern_sc=True, maxi=True, windscreen=True)
_w2(P4A, "honda_vario", "Honda Vario 160", "Honda", "Nhật Bản", "2015–nay", "1.3 Honda VN (Xe tay ga)", "scooter_classic_steel", (1.93, 0.68, 1.09), 1.28, 0.255, 0.77, 2, ("#22262e", "#b42828", "#224d8c", "#f2efe8"), wheel="alloy5twin", modern_sc=True, dual_head=True)

_w2(P4A, "honda_nsr", "Honda NSR 150SP (2 thì)", "Honda", "Nhật Bản", "1995–2002", "1.3 Honda VN (Mô tô)", "moto_sport_adv", (1.97, 0.67, 1.08), 1.33, 0.285, 0.78, 2, ("#e87828", "#245494", "#f0efe8"), wheel="alloy6", fairing=True)
_w2(P4A, "honda_vt250", "Honda VT250 (Spada / VTR)", "Honda", "Nhật Bản", "1988–1998", "1.3 Honda VN (Mô tô)", "moto_sport_adv", (2.04, 0.72, 1.08), 1.38, 0.295, 0.78, 2, ("#9e2228", "#1f2328", "#f0efe8"), wheel="alloy5", naked=True, round_head=True)
_w2(P4A, "honda_cb", "Honda CB (CB150R / CB400 / CB650R)", "Honda", "Nhật Bản", "Hiện đại", "1.3 Honda VN (Mô tô)", "moto_sport_adv", (2.12, 0.78, 1.08), 1.44, 0.305, 0.80, 2, ("#8e1f24", "#22262e", "#1e3a6d"), wheel="alloy10", naked=True, round_head=True, four_pipe=True)
_w2(P4A, "honda_cbr", "Honda CBR (150R / 650R / 1000RR)", "Honda", "Nhật Bản", "Hiện đại", "1.3 Honda VN (Mô tô)", "moto_sport_adv", (2.04, 0.72, 1.14), 1.39, 0.30, 0.79, 2, ("#c82424", "#1f4b8c", "#1e2026"), wheel="alloy5twin", fairing=True, dual_head=True)
_w2(P4A, "honda_winner", "Honda Winner X 150", "Honda", "Nhật Bản", "2016–nay", "1.3 Honda VN (Mô tô)", "underbone_cub_wave", (2.01, 0.72, 1.10), 1.278, 0.295, 0.79, 2, ("#c82626", "#1d2026", "#205498", "#f0efe8"), wheel="alloy5twin", hyper_underbone=True, dual_head=True)
_w2(P4A, "honda_rebel", "Honda Rebel (300 / 500)", "Honda", "Nhật Bản", "Hiện đại", "1.3 Honda VN (Mô tô)", "moto_standard_retro", (2.20, 0.82, 1.09), 1.49, 0.30, 0.70, 2, ("#1f2328", "#50565c", "#7c2828"), wheel="alloy10", cruiser=True, low_seat=True)
_w2(P4A, "honda_adv350", "Honda ADV350", "Honda", "Nhật Bản", "Hiện đại", "1.3 Honda VN (Mô tô)", "moto_sport_adv", (2.20, 0.89, 1.43), 1.52, 0.31, 0.80, 2, ("#565c62", "#9e2428", "#1e2128"), wheel="alloy6", adv=True, maxi=True, windscreen=True, beak=True)
_w2(P4A, "honda_ct125", "Honda CT125 Hunter Cub", "Honda", "Nhật Bản", "Hiện đại", "1.3 Honda VN (Mô tô)", "underbone_cub_wave", (1.96, 0.80, 1.08), 1.255, 0.285, 0.79, 2, ("#b82b24", "#7a6648", "#3e5e46"), ref="moto_cub81", wheel="wire", retro_cub=True, high_exhaust=True, rack_rear=True)

_w2(P4A, "honda_icon_e", "Honda ICON e:", "Honda", "Nhật Bản", "2025", "1.3 Honda VN (Xe máy điện)", "scooter_classic_steel", (1.79, 0.68, 1.08), 1.26, 0.23, 0.74, 2, ("#f2f0e8", "#527a96", "#c85848"), wheel="alloy5", modern_sc=True, ev=True)
_w2(P4A, "honda_cuv_e", "Honda CUV e:", "Honda", "Nhật Bản", "2025", "1.3 Honda VN (Xe máy điện)", "scooter_classic_steel", (1.89, 0.66, 1.10), 1.31, 0.25, 0.76, 2, ("#f4f2ec", "#1f2228", "#c82d2d"), wheel="alloy5twin", modern_sc=True, ev=True)
_w2(P4A, "honda_uc3", "Honda UC3 EV", "Honda", "Nhật Bản", "Hiện đại", "1.3 Honda VN (Xe máy điện)", "scooter_classic_steel", (1.86, 0.68, 1.11), 1.29, 0.25, 0.76, 2, ("#f2f2ee", "#2e689c", "#252a32"), wheel="alloy5", modern_sc=True, ev=True)


# ===================================================================================================
# PACK 04b: Yamaha Việt Nam + Suzuki Việt Nam (31 models)
# ===================================================================================================
P4B = "veh_04b_moto_yamaha_suzuki"
_w2(P4B, "yamaha_sirius", "Yamaha Sirius", "Yamaha", "Nhật Bản", "1999–nay", "1.3 Yamaha VN (Xe số)", "underbone_cub_wave", (1.89, 0.665, 1.035), 1.235, 0.28, 0.775, 2, ("#c6332c", "#20232a", "#d9d8d2", "#265699"), ref="moto_sirius", wheel="alloy5")
_w2(P4B, "yamaha_jupiter", "Yamaha Jupiter (Gravita / Finn)", "Yamaha", "Nhật Bản", "2001–nay", "1.3 Yamaha VN (Xe số)", "underbone_cub_wave", (1.94, 0.68, 1.07), 1.24, 0.285, 0.775, 2, ("#20242c", "#b82828", "#1f4e8c", "#e8e4da"), ref="moto_sirius", wheel="alloy5twin", sporty_cowl=True)
_w2(P4B, "yamaha_exciter", "Yamaha Exciter 155 VVA", "Yamaha", "Nhật Bản", "2005–nay", "1.3 Yamaha VN (Xe số/côn tay)", "underbone_cub_wave", (1.975, 0.665, 1.085), 1.29, 0.295, 0.795, 2, ("#1e4ca3", "#1d2026", "#c42b2b", "#f0efe8"), ref="moto_exciter155", wheel="alloy5twin", hyper_underbone=True)
_w2(P4B, "yamaha_yb", "Yamaha YB125SP", "Yamaha", "Nhật Bản", "Hiện đại", "1.3 Yamaha VN (Xe số)", "moto_standard_retro", (1.95, 0.74, 1.07), 1.28, 0.29, 0.77, 2, ("#1e2128", "#8e2228", "#f0efe8"), wheel="wire", chrome_tank=True)
_w2(P4B, "yamaha_crypton", "Yamaha Crypton", "Yamaha", "Nhật Bản", "1998–2008", "1.3 Yamaha VN (Xe số)", "underbone_cub_wave", (1.89, 0.67, 1.05), 1.23, 0.28, 0.76, 2, ("#8e2828", "#245494", "#22262e"), wheel="wire")

_w2(P4B, "yamaha_nouvo", "Yamaha Nouvo", "Yamaha", "Nhật Bản", "2002–2016", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.94, 0.70, 1.08), 1.29, 0.28, 0.77, 2, ("#1e2128", "#c82d2d", "#eae6dc", "#265699"), wheel="alloy5", modern_sc=True, backbone_tunnel=True)
_w2(P4B, "yamaha_mio", "Yamaha Mio", "Yamaha", "Nhật Bản", "2004–2015", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.82, 0.67, 1.05), 1.24, 0.235, 0.745, 2, ("#f0efe8", "#c84672", "#265699"), wheel="alloy5", modern_sc=True)
_w2(P4B, "yamaha_janus", "Yamaha Janus", "Yamaha", "Nhật Bản", "2016–nay", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.85, 0.70, 1.12), 1.26, 0.245, 0.77, 2, ("#f2efe8", "#1e2228", "#8e2d28", "#4e7c96"), wheel="alloy5", modern_sc=True, round_head=True)
_w2(P4B, "yamaha_grande", "Yamaha Grande", "Yamaha", "Nhật Bản", "2014–nay", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.82, 0.68, 1.15), 1.28, 0.245, 0.785, 2, ("#f4f2ea", "#9a1d24", "#234a84", "#c8b89a"), wheel="alloy6", modern_sc=True)
_w2(P4B, "yamaha_nvx", "Yamaha NVX 155", "Yamaha", "Nhật Bản", "2016–nay", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.98, 0.70, 1.15), 1.35, 0.275, 0.79, 2, ("#1e4ca3", "#1d2026", "#c42b2b"), wheel="alloy5twin", modern_sc=True, dual_head=True, backbone_tunnel=True)
_w2(P4B, "yamaha_aerox", "Yamaha Aerox 155", "Yamaha", "Nhật Bản", "Hiện đại", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.98, 0.70, 1.15), 1.35, 0.275, 0.79, 2, ("#1e4ca3", "#e8c42a", "#1e2026"), wheel="alloy5twin", modern_sc=True, dual_head=True, backbone_tunnel=True)
_w2(P4B, "yamaha_freego", "Yamaha FreeGo", "Yamaha", "Nhật Bản", "2019–nay", "1.3 Yamaha VN (Xe tay ga)", "scooter_classic_steel", (1.90, 0.69, 1.11), 1.275, 0.245, 0.78, 2, ("#22262e", "#2d689c", "#b42828", "#e8e4da"), wheel="alloy5", modern_sc=True)

_w2(P4B, "yamaha_tzm", "Yamaha TZM 150 (2 thì)", "Yamaha", "Nhật Bản", "1995–2002", "1.3 Yamaha VN (Mô tô)", "moto_sport_adv", (1.99, 0.68, 1.10), 1.34, 0.285, 0.78, 2, ("#f0efe8", "#1e4ca3", "#c82d2d"), wheel="alloy5", fairing=True)
_w2(P4B, "yamaha_rxk", "Yamaha RX-K 135", "Yamaha", "Nhật Bản", "1985–2005", "1.3 Yamaha VN (Mô tô)", "moto_standard_retro", (1.97, 0.74, 1.07), 1.27, 0.29, 0.77, 2, ("#1f2328", "#b82828", "#2d5e8c"), wheel="wire", sq_head=True, flat_seat=True)
_w2(P4B, "yamaha_r15", "Yamaha YZF-R15", "Yamaha", "Nhật Bản", "Hiện đại", "1.3 Yamaha VN (Mô tô)", "moto_sport_adv", (1.99, 0.72, 1.13), 1.325, 0.295, 0.81, 2, ("#1e4ca3", "#1e2026", "#e8c830"), wheel="sport", fairing=True, m1_duct=True)
_w2(P4B, "yamaha_mt15", "Yamaha MT-15", "Yamaha", "Nhật Bản", "Hiện đại", "1.3 Yamaha VN (Mô tô)", "moto_sport_adv", (1.96, 0.80, 1.06), 1.335, 0.295, 0.81, 2, ("#232730", "#265699", "#e8682a"), wheel="sport", naked=True, streetfighter=True)
_w2(P4B, "yamaha_xsr", "Yamaha XSR 155", "Yamaha", "Nhật Bản", "Hiện đại", "1.3 Yamaha VN (Mô tô)", "moto_standard_retro", (2.00, 0.80, 1.08), 1.33, 0.295, 0.81, 2, ("#565c62", "#1e2128", "#e8e4da"), wheel="alloy10", round_head=True)

_w2(P4B, "suzuki_viva", "Suzuki Viva 110", "Suzuki", "Nhật Bản", "1996–2015", "1.3 Suzuki VN (Xe số)", "underbone_cub_wave", (1.91, 0.68, 1.06), 1.23, 0.285, 0.77, 2, ("#26588c", "#8e2428", "#1f2328"), wheel="alloy5")
_w2(P4B, "suzuki_fx125", "Suzuki FX 125", "Suzuki", "Nhật Bản", "1999–2004", "1.3 Suzuki VN (Xe số)", "underbone_cub_wave", (1.94, 0.67, 1.07), 1.27, 0.29, 0.78, 2, ("#2b5ea8", "#c82d2d", "#c6cbd2"), wheel="alloy5twin", hyper_underbone=True)
_w2(P4B, "suzuki_gn125", "Suzuki GN125", "Suzuki", "Nhật Bản", "1995–nay", "1.3 Suzuki VN (Xe số)", "moto_standard_retro", (1.94, 0.81, 1.11), 1.28, 0.29, 0.74, 2, ("#8e2228", "#1d2026", "#265699"), wheel="wire", cruiser=True, chrome_tank=True)
_w2(P4B, "suzuki_gd110", "Suzuki GD110", "Suzuki", "Nhật Bản", "2017–nay", "1.3 Suzuki VN (Xe số)", "moto_standard_retro", (1.90, 0.75, 1.05), 1.215, 0.28, 0.76, 2, ("#1e2128", "#9a2228", "#4e545c"), wheel="wire", flat_seat=True)
_w2(P4B, "suzuki_sport", "Suzuki Sport (Satria/Raider)", "Suzuki", "Nhật Bản", "1998–nay", "1.3 Suzuki VN (Xe số)", "underbone_cub_wave", (1.96, 0.67, 1.02), 1.28, 0.29, 0.76, 2, ("#1f58a8", "#c82d2d", "#1e2026"), wheel="alloy5twin", hyper_underbone=True)
_w2(P4B, "suzuki_smash", "Suzuki Smash", "Suzuki", "Nhật Bản", "2003–2015", "1.3 Suzuki VN (Xe số)", "underbone_cub_wave", (1.91, 0.68, 1.06), 1.235, 0.285, 0.76, 2, ("#1f4b8c", "#c6332c", "#20232a"), wheel="wire")
_w2(P4B, "suzuki_axelo", "Suzuki Axelo 125", "Suzuki", "Nhật Bản", "2013–2019", "1.3 Suzuki VN (Xe số)", "underbone_cub_wave", (1.90, 0.68, 1.07), 1.22, 0.285, 0.76, 2, ("#1f58a8", "#c82d2d", "#1e2228"), wheel="alloy5")
_w2(P4B, "suzuki_rgv_xipo", "Suzuki RGV 120 (Xì-po)", "Suzuki", "Nhật Bản", "1997–2002", "1.3 Suzuki VN (Xe 2 thì)", "underbone_cub_wave", (1.94, 0.67, 1.02), 1.24, 0.285, 0.75, 2, ("#b82424", "#1f58a8", "#2d6a4e", "#e8c42a"), wheel="alloy5", hyper_underbone=True)
_w2(P4B, "suzuki_avenis", "Suzuki Avenis 125", "Suzuki", "Nhật Bản", "Hiện đại", "1.3 Suzuki VN (Xe tay ga)", "scooter_classic_steel", (1.94, 0.69, 1.15), 1.28, 0.24, 0.77, 2, ("#eae6de", "#265699", "#22262e"), wheel="alloy5", modern_sc=True)
_w2(P4B, "suzuki_address", "Suzuki Address 110", "Suzuki", "Nhật Bản", "Hiện đại", "1.3 Suzuki VN (Xe tay ga)", "scooter_classic_steel", (1.84, 0.66, 1.09), 1.26, 0.255, 0.755, 2, ("#f2efe8", "#1e2128", "#b42424"), wheel="alloy5", modern_sc=True)
_w2(P4B, "suzuki_burgman", "Suzuki Burgman Street 125", "Suzuki", "Nhật Bản", "Hiện đại", "1.3 Suzuki VN (Xe tay ga)", "scooter_classic_steel", (1.88, 0.70, 1.14), 1.29, 0.245, 0.78, 2, ("#eae6de", "#232730", "#8e2428"), wheel="alloy5", modern_sc=True, maxi=True, windscreen=True)
_w2(P4B, "suzuki_gz150", "Suzuki GZ150-A (Cruiser)", "Suzuki", "Nhật Bản", "Hiện đại", "1.3 Suzuki VN (Mô tô)", "moto_standard_retro", (2.25, 0.90, 1.16), 1.45, 0.30, 0.71, 2, ("#1d2026", "#7a1f24"), wheel="alloy5", cruiser=True, windscreen=True, saddlebags=True)
_w2(P4B, "suzuki_bandit", "Suzuki GSX-S150 Bandit", "Suzuki", "Nhật Bản", "Hiện đại", "1.3 Suzuki VN (Mô tô)", "moto_sport_adv", (2.00, 0.74, 1.03), 1.30, 0.295, 0.79, 2, ("#1e2128", "#c82d2d", "#265699"), wheel="sport", naked=True)
_w2(P4B, "suzuki_hayabusa", "Suzuki Hayabusa (GSX1300R)", "Suzuki", "Nhật Bản", "Hiện đại", "1.3 Suzuki VN (Mô tô)", "moto_sport_adv", (2.18, 0.735, 1.165), 1.48, 0.31, 0.80, 2, ("#1e2128", "#eae6de", "#d46624"), wheel="sport", fairing=True, hayabusa=True, twin_pipe=True)


# ===================================================================================================
# PACK 05: Phần 2 - Phương tiện 3 bánh (7 models)
# ===================================================================================================
P5 = "veh_05_trikes"
_w3(P5, "trike_triporteur_peugeot", "Triporteur Peugeot (3 bánh Pháp)", "Peugeot", "Pháp", "Trước 1975", "1.1 / 2.1 Xe 3 bánh cổ", "trike_xichlo", (2.18, 0.95, 1.24), 1.42, 0.33, 1, ("#2b5e46", "#3d4650", "#8e2d28"), ref="trike_xichlo", clip="pedal", pedals=True, canopy=False, box_cargo=True)
_w3(P5, "trike_xichlo", "Xích lô đạp Việt Nam", "Việt Nam", "Việt Nam", "1930s–nay", "2.1 Xích lô (sức người)", "trike_xichlo", (2.25, 0.96, 1.38), 1.48, 0.33, 2, ("#265c42", "#8e2d28", "#2d4c7a"), ref="trike_xichlo", clip="pedal", pedals=True, canopy=True)
_w3(P5, "trike_xichlo_may", "Xích lô máy", "Việt Nam", "Việt Nam", "1950s–1980s", "2.1 Xích lô máy", "trike_xichlo", (2.30, 0.98, 1.38), 1.50, 0.32, 2, ("#2d5e8c", "#265c42", "#7a3028"), ref="trike_xichlo", clip="ride", pedals=False, canopy=True, engine=True)
_w3(P5, "trike_xe_lam_lambretta", "Xe Lam Lambretta (Saigon xưa)", "Lambretta (Innocenti)", "Ý", "Trước 1975–1990s", "2.2 Xe Lam (Innocenti)", "trike_xe_lam", (2.75, 1.32, 1.62), 1.90, 0.22, 3, ("#2d746b", "#c9b88c", "#2d5e8c", "#8e342b"), ref="trike_xelam", clip="drive", doors=("door_fl", "door_fr"), trunk="tailgate")
_w3(P5, "trike_vespa_ape", "Vespa Apé (Piaggio)", "Piaggio", "Ý", "Trước 1975–nay", "2.2 Xe Lam (Vespa Apé)", "trike_xe_lam", (2.68, 1.30, 1.58), 1.85, 0.21, 2, ("#3a7268", "#d49a2a", "#eae6dc", "#b42e28"), ref="trike_xelam", clip="drive", doors=("door_fl", "door_fr"), trunk="tailgate", flat_bed=True)
_w3(P5, "trike_ba_gac", "Xe ba gác máy", "Cơ khí VN", "Việt Nam", "Hiện đại", "2.2 Xe ba gác động cơ", "trike_ba_gac", (3.05, 1.30, 1.38), 2.10, 0.27, 2, ("#1e5fa8", "#b42e28", "#355c3c"), ref="trike_bagac", clip="ride", trunk="tailgate")
_w3(P5, "trike_tuktuk_ev", "Xe Tuk-Tuk / 3 bánh điện du lịch", "Bajaj / EV", "Ấn Độ / TQ", "Hiện đại", "2.2 Tuk-Tuk / 3 bánh điện", "trike_xe_lam", (2.65, 1.30, 1.72), 2.00, 0.21, 3, ("#e8b82e", "#2d8e46", "#1e5fa8", "#eae6dc"), ref="trike_xelam", clip="drive", doors=(), canopy=True, open_cab=True)


# ===================================================================================================
# PACK 06: 3.1 Việt Nam sản xuất (17 models)
# ===================================================================================================
P6 = "veh_06_cars_vn"
_C_VF = ("#f4f2ec", "#1d222a", "#00a89c", "#23426c", "#961e26")

_car(P6, "car_chien_thang", "Chiến Thắng (1958–1960)", "Chiến Thắng", "Việt Nam", "1958–1960", "3.1 VN (Lịch sử)", "sedan", (4.70, 1.72, 1.54), 2.80, 0.17, 0.33, ("#4b6b5c", "#384b68", "#23262e", "#c9c0a8"), grille="vintage_chrome", lamps="round", wheel="steel_cap", whitewall=True, chrome_bumper=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P6, "car_la_dalat", "Citroën La Dalat (1970–1975)", "La Dalat (Citroën VN)", "Việt Nam", "1970–1975", "3.1 VN (Lịch sử)", "jeep_open", (3.56, 1.53, 1.54), 2.40, 0.21, 0.29, ("#6d7e58", "#d4b66a", "#3a688c", "#eae4d2"), grille="corrugated_flat", lamps="round_pod", wheel="steel_cap", corrugated=True, canvas_top=True, doors=("fl", "fr"), trunk="tailgate")
_car(P6, "truck_vinaxuki", "Vinaxuki Xe tải nhẹ", "Vinaxuki", "Việt Nam", "2004–2015", "3.1 VN (Vinaxuki)", "pickup", (4.35, 1.62, 1.88), 2.40, 0.20, 0.30, ("#2b5c9e", "#eae6dc", "#2d6a44"), grille="truck_slat", lamps="rect", wheel="steel_cap", cabover_mini=True, doors=("fl", "fr"), trunk="tailgate")
_car(P6, "car_vinfast_fadil", "VinFast Fadil", "VinFast", "Việt Nam", "2019–2022", "3.1 VinFast (Xe xăng)", "hatch", (3.676, 1.632, 1.495), 2.385, 0.15, 0.29, ("#b82428", "#eae8e2", "#22262e", "#e87828"), ref="car_i10", grille="vf_v", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_lux_a20", "VinFast Lux A2.0", "VinFast", "Việt Nam", "2019–2022", "3.1 VinFast (Xe xăng)", "sedan", (4.973, 1.900, 1.500), 2.968, 0.15, 0.34, ("#1d2026", "#9a1e24", "#f2f0e8", "#3a4c68"), grille="vf_v", lamps="split_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P6, "car_vinfast_lux_sa20", "VinFast Lux SA2.0", "VinFast", "Việt Nam", "2019–2022", "3.1 VinFast (Xe xăng)", "suv", (4.940, 1.960, 1.773), 2.933, 0.192, 0.37, ("#1d2026", "#f2f0e8", "#9a1e24", "#284c7a"), ref="car_vf8", grille="vf_v", lamps="split_drl", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_president", "VinFast President V8", "VinFast", "Việt Nam", "2020–2022", "3.1 VinFast (Xe xăng)", "suv", (5.146, 1.987, 1.760), 3.133, 0.192, 0.38, ("#1d2026", "#58346e", "#b8963e", "#f4f2ec"), grille="vf_v", lamps="split_drl", wheel="alloy10", hood_scoop=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_vf3", "VinFast VF 3", "VinFast", "Việt Nam", "2024–nay", "3.1 VinFast (Xe điện)", "mini_suv", (3.190, 1.679, 1.652), 2.075, 0.191, 0.30, ("#e6bf32", "#4aa69d", "#e39ca6", "#f2f0e8", "#3d557a"), ref="car_vf3", grille="vf_v", lamps="vf3_block", wheel="alloy5", doors=("fl", "fr"), trunk="hatch")
_car(P6, "car_vinfast_vf5", "VinFast VF 5", "VinFast", "Việt Nam", "2023–nay", "3.1 VinFast (Xe điện)", "hatch", (3.967, 1.723, 1.578), 2.514, 0.168, 0.31, ("#d86828", "#f4f2ec", "#1f6fb2", "#c82d2d"), grille="vf_v", lamps="split_drl", wheel="alloy5", roof_two_tone=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_vf6", "VinFast VF 6", "VinFast", "Việt Nam", "2023–nay", "3.1 VinFast (Xe điện)", "suv", (4.238, 1.820, 1.594), 2.730, 0.170, 0.33, _C_VF, grille="vf_v", lamps="vf_wing", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_vf7", "VinFast VF 7", "VinFast", "Việt Nam", "2024–nay", "3.1 VinFast (Xe điện)", "suv", (4.545, 1.890, 1.635), 2.840, 0.190, 0.35, ("#46585c", "#1d222a", "#f4f2ec", "#961e26"), grille="vf_v", lamps="vf_wing", wheel="alloy5twin", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_vf8", "VinFast VF 8", "VinFast", "Việt Nam", "2022–nay", "3.1 VinFast (Xe điện)", "suv", (4.750, 1.934, 1.667), 2.950, 0.175, 0.37, _C_VF, ref="car_vf8", grille="vf_v", lamps="vf_wing", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_vf9", "VinFast VF 9", "VinFast", "Việt Nam", "2023–nay", "3.1 VinFast (Xe điện)", "suv", (5.118, 2.254, 1.696), 3.150, 0.197, 0.39, _C_VF, grille="vf_v", lamps="vf_wing", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_vfe34", "VinFast VF e34", "VinFast", "Việt Nam", "2021–nay", "3.1 VinFast (Xe điện)", "crossover", (4.300, 1.768, 1.613), 2.611, 0.180, 0.33, _C_VF, ref="car_vfe34", grille="vf_v", lamps="vf_wing", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_ec_van", "VinFast EC Van", "VinFast", "Việt Nam", "2025", "3.1 VinFast (Xe điện)", "van", (3.767, 1.680, 1.790), 2.520, 0.165, 0.28, ("#f2f0e8", "#00a89c", "#d8c438"), seats=2, grille="vf_v", lamps="angular", wheel="steel_cap", panel_van=True, doors=("fl", "fr"), trunk="barn")
_car(P6, "car_vinfast_limo_green", "VinFast Limo Green (MPV 7 chỗ)", "VinFast", "Việt Nam", "2025", "3.1 VinFast (Xe điện)", "mpv", (4.740, 1.872, 1.728), 2.840, 0.170, 0.34, ("#00a89c", "#1d2228", "#f4f2ec"), seats=4, grille="vf_v", lamps="vf_wing", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P6, "car_vinfast_minio_green", "VinFast Minio Green (Micro EV)", "VinFast", "Việt Nam", "2025", "3.1 VinFast (Xe điện)", "hatch", (3.090, 1.496, 1.625), 2.065, 0.155, 0.25, ("#00a89c", "#f2f0e8", "#e8c438", "#b42828"), seats=4, grille="vf_v", lamps="round", wheel="steel_cap", doors=("fl", "fr"), trunk="hatch")


# ===================================================================================================
# PACK 07: Toyota + Honda (Nhật Bản) (24 models)
# ===================================================================================================
P7 = "veh_07_cars_toyota_honda"
_C_TOY = ("#f5f4ef", "#c4cbd3", "#1d2026", "#9a2428")

_car(P7, "car_toyota_vios", "Toyota Vios", "Toyota", "Nhật Bản", "2003–nay", "3.1 Nhật Bản (Toyota)", "sedan", (4.425, 1.730, 1.475), 2.550, 0.135, 0.305, _C_TOY + ("#d4a848",), ref="car_vios", grille="trapezoid", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P7, "car_toyota_corolla_altis", "Toyota Corolla Altis", "Toyota", "Nhật Bản", "2001–nay", "3.1 Nhật Bản (Toyota)", "sedan", (4.630, 1.780, 1.435), 2.700, 0.130, 0.315, _C_TOY, grille="trapezoid", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P7, "car_toyota_camry", "Toyota Camry", "Toyota", "Nhật Bản", "1998–nay", "3.1 Nhật Bản (Toyota)", "sedan", (4.885, 1.840, 1.445), 2.825, 0.140, 0.335, ("#1d2026", "#f5f4ef", "#c2c8cf"), grille="wide_slat", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P7, "car_toyota_innova", "Toyota Innova", "Toyota", "Nhật Bản", "2006–nay", "3.1 Nhật Bản (Toyota)", "mpv", (4.735, 1.830, 1.795), 2.750, 0.178, 0.34, _C_TOY, grille="hex_bar", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_fortuner", "Toyota Fortuner", "Toyota", "Nhật Bản", "2009–nay", "3.1 Nhật Bản (Toyota)", "suv", (4.795, 1.855, 1.835), 2.745, 0.250, 0.38, ("#f5f4ef", "#1d2026", "#c2c8cf", "#5c5348"), ref="car_fortuner", grille="hex_bar", lamps="sharp", wheel="alloy6", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_corolla_cross", "Toyota Corolla Cross", "Toyota", "Nhật Bản", "2020–nay", "3.1 Nhật Bản (Toyota)", "suv", (4.460, 1.825, 1.620), 2.640, 0.161, 0.33, ("#f5f4ef", "#1e4a7a", "#9a2428", "#1d2026"), grille="trapezoid", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_hilux", "Toyota Hilux", "Toyota", "Nhật Bản", "2009–nay", "3.1 Nhật Bản (Toyota)", "pickup", (5.325, 1.855, 1.815), 3.085, 0.286, 0.39, ("#f5f4ef", "#1d2026", "#c45a28", "#c2c8cf"), grille="hex_bar", lamps="angular", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P7, "car_toyota_land_cruiser", "Toyota Land Cruiser (LC300)", "Toyota", "Nhật Bản", "1990s–nay", "3.1 Nhật Bản (Toyota)", "suv", (4.965, 1.980, 1.945), 2.850, 0.235, 0.40, ("#1d2026", "#f5f4ef", "#c2c8cf"), grille="wide_slat", lamps="rect", wheel="offroad", roof_rails=True, side_step=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_prado", "Toyota Land Cruiser Prado", "Toyota", "Nhật Bản", "2003–nay", "3.1 Nhật Bản (Toyota)", "suv", (4.840, 1.885, 1.845), 2.790, 0.215, 0.39, ("#1d2026", "#f5f4ef", "#c2c8cf"), grille="vert_slat", lamps="rect", wheel="alloy6", roof_rails=True, side_step=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_wigo", "Toyota Wigo", "Toyota", "Nhật Bản", "2018–nay", "3.1 Nhật Bản (Toyota)", "hatch", (3.760, 1.665, 1.515), 2.525, 0.160, 0.285, ("#d86828", "#c82d2d", "#f5f4ef", "#c2c8cf"), grille="trapezoid", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_avanza", "Toyota Avanza Premio", "Toyota", "Nhật Bản", "2018–nay", "3.1 Nhật Bản (Toyota)", "mpv", (4.395, 1.730, 1.700), 2.750, 0.205, 0.32, _C_TOY, grille="trapezoid", lamps="sharp", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_rush", "Toyota Rush", "Toyota", "Nhật Bản", "2018–2023", "3.1 Nhật Bản (Toyota)", "suv", (4.435, 1.695, 1.705), 2.685, 0.220, 0.335, ("#f5f4ef", "#9a2428", "#1d2026"), grille="wide_slat", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_yaris", "Toyota Yaris Hatchback", "Toyota", "Nhật Bản", "2006–nay", "3.1 Nhật Bản (Toyota)", "hatch", (4.145, 1.730, 1.500), 2.550, 0.135, 0.30, ("#c82e28", "#f5f4ef", "#c2c8cf", "#e8c428"), ref="car_i10", grille="trapezoid", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_toyota_granvia", "Toyota Granvia", "Toyota", "Nhật Bản", "2019–nay", "3.1 Nhật Bản (Toyota)", "mpv", (5.265, 1.950, 1.990), 3.210, 0.175, 0.36, ("#1d2026", "#f5f4ef", "#c2c8cf"), grille="chrome_shield", lamps="rect", wheel="alloy10", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P7, "car_toyota_hiace", "Toyota Hiace (Cá mập)", "Toyota", "Nhật Bản", "1995–nay", "3.1 Nhật Bản (Toyota)", "van", (5.265, 1.950, 1.990), 3.210, 0.185, 0.35, ("#f5f4ef", "#c6cbd2"), grille="wide_slat", lamps="rect", wheel="steel_cap", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P7, "car_toyota_alphard", "Toyota Alphard (Chuyên cơ)", "Toyota", "Nhật Bản", "2017–nay", "3.1 Nhật Bản (Toyota)", "mpv", (5.010, 1.850, 1.950), 3.000, 0.160, 0.36, ("#f5f4ef", "#1d2026"), grille="chrome_shield", lamps="sharp", wheel="alloy10", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P7, "car_toyota_veloz", "Toyota Veloz Cross", "Toyota", "Nhật Bản", "2022–nay", "3.1 Nhật Bản (Toyota)", "mpv", (4.475, 1.750, 1.700), 2.750, 0.205, 0.33, ("#f5f4ef", "#9a2428", "#2d3c52"), ref="car_xpander", grille="hex_bar", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P7, "car_honda_brio", "Honda Brio", "Honda", "Nhật Bản", "2019–2023", "3.1 Nhật Bản (Honda)", "hatch", (3.817, 1.682, 1.487), 2.405, 0.154, 0.285, ("#e8c82e", "#e87828", "#f4f3ee", "#b82424"), ref="car_i10", grille="honda_wing", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_honda_city", "Honda City", "Honda", "Nhật Bản", "2013–nay", "3.1 Nhật Bản (Honda)", "sedan", (4.580, 1.748, 1.467), 2.600, 0.134, 0.305, _C_TOY, ref="car_vios", grille="honda_wing", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P7, "car_honda_jazz", "Honda Jazz", "Honda", "Nhật Bản", "2017–2020", "3.1 Nhật Bản (Honda)", "hatch", (4.034, 1.694, 1.524), 2.530, 0.137, 0.295, ("#d86828", "#f4f3ee", "#b82424", "#c2c8cf"), grille="honda_wing", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_honda_civic", "Honda Civic (Type R / RS)", "Honda", "Nhật Bản", "2006–nay", "3.1 Nhật Bản (Honda)", "sedan", (4.678, 1.802, 1.415), 2.735, 0.134, 0.325, ("#b82424", "#f4f3ee", "#1d2026", "#234a84"), grille="honda_wing", lamps="sharp", wheel="sport", spoiler=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P7, "car_honda_hrv", "Honda HR-V", "Honda", "Nhật Bản", "2018–nay", "3.1 Nhật Bản (Honda)", "suv", (4.385, 1.790, 1.590), 2.610, 0.181, 0.34, ("#9a1e24", "#f4f3ee", "#1d2026", "#4b515c"), grille="honda_wing", lamps="sharp", wheel="alloy5twin", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_honda_crv", "Honda CR-V", "Honda", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Honda)", "suv", (4.691, 1.866, 1.681), 2.701, 0.198, 0.365, ("#f4f3ee", "#1d2026", "#284c7a", "#9a2428"), grille="honda_wing", lamps="sharp", wheel="alloy6", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P7, "car_honda_accord", "Honda Accord", "Honda", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Honda)", "sedan", (4.901, 1.862, 1.450), 2.830, 0.131, 0.335, ("#1d2026", "#f4f3ee", "#c2c8cf"), grille="honda_wing", lamps="sharp", wheel="alloy10", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")


# ===================================================================================================
# PACK 08a: Mitsubishi + Suzuki + Mazda (Nhật Bản) (24 models)
# ===================================================================================================
P8A = "veh_08a_cars_mitsu_suz_maz"
_car(P8A, "car_mitsu_xpander", "Mitsubishi Xpander", "Mitsubishi", "Nhật Bản", "2018–nay", "3.1 Nhật Bản (Mitsubishi)", "mpv", (4.475, 1.750, 1.730), 2.775, 0.205, 0.335, ("#f4f3ed", "#c6cbd2", "#20232a", "#5f4c42"), ref="car_xpander", grille="dynamic_shield", lamps="split_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_mitsu_pajero", "Mitsubishi Pajero (Ngân hàng)", "Mitsubishi", "Nhật Bản", "1995–2018", "3.1 Nhật Bản (Mitsubishi)", "suv", (4.900, 1.875, 1.900), 2.780, 0.235, 0.385, ("#1d2026", "#f4f3ed", "#2b5240"), grille="wide_slat", lamps="rect", wheel="offroad", spare_tail=True, boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="side_swing")
_car(P8A, "car_mitsu_pajero_sport", "Mitsubishi Pajero Sport", "Mitsubishi", "Nhật Bản", "2011–nay", "3.1 Nhật Bản (Mitsubishi)", "suv", (4.825, 1.815, 1.835), 2.800, 0.218, 0.37, ("#1d2026", "#f4f3ed", "#5c4a3e"), ref="car_fortuner", grille="dynamic_shield", lamps="split_drl", wheel="alloy6", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_mitsu_triton", "Mitsubishi Triton", "Mitsubishi", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Mitsubishi)", "pickup", (5.320, 1.865, 1.795), 3.130, 0.228, 0.38, ("#e87828", "#f4f3ed", "#1d2026", "#464c54"), ref="car_ranger", grille="dynamic_shield", lamps="split_drl", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P8A, "car_mitsu_delica", "Mitsubishi Delica (Van/MPV)", "Mitsubishi", "Nhật Bản", "1994–nay", "3.1 Nhật Bản (Mitsubishi)", "mpv", (4.790, 1.795, 1.870), 2.850, 0.185, 0.34, ("#c6cbd2", "#2d6a4e", "#20232a"), grille="dynamic_shield", lamps="split_drl", wheel="offroad", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P8A, "truck_mitsu_canter_31", "Mitsubishi Canter (Tải nhẹ/Trung)", "Mitsubishi", "Nhật Bản", "1995–nay", "3.1 Nhật Bản (Mitsubishi)", "cabover_truck", (4.750, 1.750, 2.080), 2.500, 0.210, 0.34, ("#f2f3f0", "#22559c", "#2d7e58"), seats=3, grille="truck_slat", lamps="rect", wheel="steel_cap", cabover_mini=True, doors=("fl", "fr"), trunk="tailgate")
_car(P8A, "car_mitsu_lancer", "Mitsubishi Lancer (Gala / Evolution)", "Mitsubishi", "Nhật Bản", "2003–2016", "3.1 Nhật Bản (Mitsubishi)", "sedan", (4.570, 1.760, 1.490), 2.635, 0.150, 0.31, ("#b82424", "#eae8e2", "#1d2026", "#1f4e8c"), grille="trapezoid", lamps="sharp", wheel="sport", spoiler=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8A, "car_mitsu_mirage", "Mitsubishi Mirage", "Mitsubishi", "Nhật Bản", "2013–2020", "3.1 Nhật Bản (Mitsubishi)", "hatch", (3.795, 1.665, 1.510), 2.450, 0.160, 0.28, ("#9a1e24", "#e87828", "#f4f3ed", "#c6cbd2"), grille="dynamic_shield", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_mitsu_attrage", "Mitsubishi Attrage", "Mitsubishi", "Nhật Bản", "2014–nay", "3.1 Nhật Bản (Mitsubishi)", "sedan", (4.305, 1.670, 1.515), 2.550, 0.170, 0.295, ("#f4f3ed", "#464c54", "#9a2428"), grille="dynamic_shield", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")

_car(P8A, "car_suzuki_swift", "Suzuki Swift", "Suzuki", "Nhật Bản", "2012–nay", "3.1 Nhật Bản (Suzuki)", "hatch", (3.840, 1.735, 1.495), 2.450, 0.120, 0.295, ("#1f58a8", "#c82d2d", "#f4f3ed", "#c2c8cf"), grille="hex_bar", lamps="round", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_suzuki_ertiga", "Suzuki Ertiga Hybrid", "Suzuki", "Nhật Bản", "2014–nay", "3.1 Nhật Bản (Suzuki)", "mpv", (4.395, 1.735, 1.690), 2.740, 0.180, 0.32, ("#f4f3ed", "#9a2428", "#20232a", "#4b515c"), grille="wide_slat", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_suzuki_grand_vitara", "Suzuki Grand Vitara", "Suzuki", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Suzuki)", "suv", (4.345, 1.795, 1.645), 2.600, 0.210, 0.35, ("#1f4b8c", "#f4f3ed", "#1d2026"), grille="wide_slat", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_suzuki_vitara", "Suzuki Vitara", "Suzuki", "Nhật Bản", "1998–2021", "3.1 Nhật Bản (Suzuki)", "suv", (4.175, 1.775, 1.610), 2.500, 0.185, 0.335, ("#2b8a9c", "#e87828", "#f4f3ed"), grille="vert_slat", lamps="angular", wheel="alloy5", roof_two_tone=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_suzuki_super_carry", "Suzuki Super Carry (Su cóc / Tải 5 tạ)", "Suzuki", "Nhật Bản", "1996–nay", "3.1 Nhật Bản (Suzuki)", "pickup", (3.240, 1.415, 1.765), 1.840, 0.165, 0.25, ("#f2f2ee", "#234a8c", "#2d6a46"), seats=2, grille="truck_slat", lamps="rect", wheel="steel_cap", cabover_mini=True, doors=("fl", "fr"), trunk="tailgate")
_car(P8A, "car_suzuki_celerio", "Suzuki Celerio", "Suzuki", "Nhật Bản", "2018–2020", "3.1 Nhật Bản (Suzuki)", "hatch", (3.600, 1.600, 1.540), 2.425, 0.145, 0.275, ("#2a5fa8", "#c82d2d", "#f4f3ed"), grille="wide_slat", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_suzuki_alto", "Suzuki Alto", "Suzuki", "Nhật Bản", "2009–2015", "3.1 Nhật Bản (Suzuki)", "hatch", (3.500, 1.600, 1.470), 2.360, 0.150, 0.27, ("#d85868", "#f4f3ed", "#5a9a7a"), grille="round", lamps="round", wheel="steel_cap", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_suzuki_sx4", "Suzuki SX4 / S-Cross", "Suzuki", "Nhật Bản", "2008–2016", "3.1 Nhật Bản (Suzuki)", "hatch", (4.140, 1.755, 1.605), 2.500, 0.175, 0.32, ("#c6cbd2", "#9a2428", "#20232a"), grille="wide_slat", lamps="angular", wheel="alloy5", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P8A, "car_mazda_2", "Mazda 2", "Mazda", "Nhật Bản", "2011–nay", "3.1 Nhật Bản (Mazda)", "sedan", (4.340, 1.695, 1.470), 2.570, 0.140, 0.30, ("#9e1820", "#f4f3ee", "#1c1f26", "#c2c8cf"), grille="kodo", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8A, "car_mazda_3", "Mazda 3 Sedan (Soul Red)", "Mazda", "Nhật Bản", "2010–nay", "3.1 Nhật Bản (Mazda)", "sedan", (4.660, 1.795, 1.445), 2.725, 0.135, 0.315, ("#9e1820", "#f4f3ee", "#4b515c", "#1c1f26"), ref="car_mazda3", grille="kodo", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8A, "car_mazda_6", "Mazda 6", "Mazda", "Nhật Bản", "2003–nay", "3.1 Nhật Bản (Mazda)", "sedan", (4.865, 1.840, 1.450), 2.830, 0.165, 0.34, ("#9e1820", "#f4f3ee", "#1c1f26", "#2c384a"), grille="kodo", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8A, "car_mazda_cx3", "Mazda CX-3", "Mazda", "Nhật Bản", "2021–nay", "3.1 Nhật Bản (Mazda)", "suv", (4.275, 1.765, 1.535), 2.570, 0.155, 0.325, ("#9e1820", "#f4f3ee", "#4b515c"), grille="kodo", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_mazda_cx5", "Mazda CX-5", "Mazda", "Nhật Bản", "2012–nay", "3.1 Nhật Bản (Mazda)", "suv", (4.590, 1.845, 1.680), 2.700, 0.200, 0.36, ("#9e1820", "#f4f3ee", "#234a7c", "#1c1f26"), grille="kodo", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_mazda_cx8", "Mazda CX-8", "Mazda", "Nhật Bản", "2019–nay", "3.1 Nhật Bản (Mazda)", "suv", (4.900, 1.840, 1.730), 2.930, 0.200, 0.365, ("#9e1820", "#f4f3ee", "#1c1f26", "#2e4868"), grille="kodo", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8A, "car_mazda_bt50", "Mazda BT-50", "Mazda", "Nhật Bản", "2012–nay", "3.1 Nhật Bản (Mazda)", "pickup", (5.280, 1.870, 1.790), 3.125, 0.240, 0.385, ("#9e1820", "#f4f3ee", "#2c4c7a", "#4b515c"), ref="car_ranger", grille="kodo", lamps="sharp", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")


# ===================================================================================================
# PACK 08b: Daihatsu + Isuzu + Nissan + Subaru (Nhật Bản) (14 models)
# ===================================================================================================
P8B = "veh_08b_cars_nis_sub_isu"
_car(P8B, "car_daihatsu_terios", "Daihatsu Terios", "Daihatsu", "Nhật Bản", "2003–2008", "3.1 Nhật Bản (Daihatsu)", "suv", (3.845, 1.555, 1.715), 2.420, 0.195, 0.31, ("#2b6e58", "#c82d2d", "#eae6dc", "#2c4c7a"), grille="wide_slat", lamps="rect", wheel="alloy5", spare_tail=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="side_swing")
_car(P8B, "car_isuzu_dmax", "Isuzu D-Max", "Isuzu", "Nhật Bản", "2005–nay", "3.1 Nhật Bản (Isuzu)", "pickup", (5.265, 1.870, 1.790), 3.125, 0.240, 0.385, ("#e87828", "#f4f3ed", "#20232a", "#1f4b8c"), grille="trapezoid", lamps="sharp", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P8B, "car_isuzu_mux", "Isuzu mu-X", "Isuzu", "Nhật Bản", "2016–nay", "3.1 Nhật Bản (Isuzu)", "suv", (4.850, 1.870, 1.875), 2.855, 0.235, 0.38, ("#f4f3ed", "#1d2026", "#5c4a3e", "#9a2428"), grille="trapezoid", lamps="sharp", wheel="alloy6", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8B, "car_nissan_sunny", "Nissan Sunny", "Nissan", "Nhật Bản", "2013–2020", "3.1 Nhật Bản (Nissan)", "sedan", (4.425, 1.695, 1.500), 2.590, 0.150, 0.295, ("#c6cbd2", "#f4f3ed", "#1d2026", "#6e5244"), grille="v_motion", lamps="round", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8B, "car_nissan_teana", "Nissan Teana", "Nissan", "Nhật Bản", "2009–2019", "3.1 Nhật Bản (Nissan)", "sedan", (4.863, 1.830, 1.488), 2.775, 0.145, 0.33, ("#1d2026", "#f4f3ed", "#4e5662"), grille="v_motion", lamps="angular", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8B, "car_nissan_xtrail", "Nissan X-Trail", "Nissan", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Nissan)", "suv", (4.640, 1.820, 1.715), 2.705, 0.210, 0.355, ("#2b6e58", "#1d2026", "#f4f3ed", "#d46624"), grille="v_motion", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8B, "car_nissan_navara", "Nissan Navara", "Nissan", "Nhật Bản", "2010–nay", "3.1 Nhật Bản (Nissan)", "pickup", (5.260, 1.850, 1.860), 3.150, 0.220, 0.38, ("#d46624", "#1d2026", "#f4f3ed", "#9a2428"), ref="car_ranger", grille="v_motion", lamps="rect", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P8B, "car_nissan_almera", "Nissan Almera", "Nissan", "Nhật Bản", "2021–nay", "3.1 Nhật Bản (Nissan)", "sedan", (4.495, 1.740, 1.460), 2.620, 0.135, 0.305, ("#b82424", "#f4f3ed", "#1d2026", "#4b515c"), grille="v_motion", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8B, "car_nissan_terra", "Nissan Terra", "Nissan", "Nhật Bản", "2018–2021", "3.1 Nhật Bản (Nissan)", "suv", (4.885, 1.865, 1.835), 2.850, 0.225, 0.38, ("#5c4a3e", "#f4f3ed", "#1d2026"), grille="v_motion", lamps="angular", wheel="alloy6", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8B, "car_subaru_forester", "Subaru Forester", "Subaru", "Nhật Bản", "2010–nay", "3.1 Nhật Bản (Subaru)", "suv", (4.640, 1.815, 1.730), 2.670, 0.220, 0.355, ("#2b5e42", "#234a7c", "#f4f3ed", "#1d2026"), grille="hex_bar", lamps="c_clamp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8B, "car_subaru_outback", "Subaru Outback", "Subaru", "Nhật Bản", "2012–nay", "3.1 Nhật Bản (Subaru)", "wagon", (4.870, 1.875, 1.675), 2.745, 0.213, 0.36, ("#3a5640", "#f4f3ed", "#1e3a6d", "#4b515c"), grille="hex_bar", lamps="c_clamp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8B, "car_subaru_xv", "Subaru XV / Crosstrek", "Subaru", "Nhật Bản", "2014–nay", "3.1 Nhật Bản (Subaru)", "suv", (4.480, 1.800, 1.615), 2.670, 0.220, 0.34, ("#d86828", "#3a6ea8", "#f4f3ed"), grille="hex_bar", lamps="c_clamp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P8B, "car_subaru_impreza", "Subaru Impreza", "Subaru", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Subaru)", "sedan", (4.625, 1.775, 1.455), 2.670, 0.130, 0.31, ("#204e9e", "#f4f3ed", "#c2c8cf"), grille="hex_bar", lamps="c_clamp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P8B, "car_subaru_wrx", "Subaru WRX STI", "Subaru", "Nhật Bản", "2008–nay", "3.1 Nhật Bản (Subaru)", "sedan", (4.670, 1.825, 1.465), 2.675, 0.135, 0.32, ("#1f54a8", "#eae8e2", "#e86828"), grille="hex_bar", lamps="c_clamp", wheel="sport", hood_scoop=True, spoiler=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")


# ===================================================================================================
# PACK 09a: Hyundai (Hàn Quốc) (14 models)
# ===================================================================================================
P9A = "veh_09a_cars_hyundai"
_C_HYU = ("#f2f2ee", "#c6cbd2", "#b82c2c", "#1d2026")
_car(P9A, "car_hyundai_i10", "Hyundai Grand i10", "Hyundai", "Hàn Quốc", "2013–nay", "3.1 Hàn Quốc (Hyundai)", "hatch", (3.805, 1.680, 1.520), 2.450, 0.167, 0.29, _C_HYU, ref="car_i10", grille="cascading", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_accent", "Hyundai Accent", "Hyundai", "Hàn Quốc", "2011–nay", "3.1 Hàn Quốc (Hyundai)", "sedan", (4.535, 1.765, 1.485), 2.670, 0.165, 0.31, _C_HYU, ref="car_vios", grille="cascading", lamps="lightbar_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9A, "car_hyundai_elantra", "Hyundai Elantra", "Hyundai", "Hàn Quốc", "2012–nay", "3.1 Hàn Quốc (Hyundai)", "sedan", (4.675, 1.825, 1.440), 2.720, 0.150, 0.32, ("#c82d2d", "#f2f2ee", "#1d2026", "#464c54"), grille="cascading", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9A, "car_hyundai_sonata", "Hyundai Sonata", "Hyundai", "Hàn Quốc", "2009–2019", "3.1 Hàn Quốc (Hyundai)", "sedan", (4.900, 1.860, 1.445), 2.840, 0.135, 0.33, ("#f2f2ee", "#1d2026", "#c6cbd2"), grille="cascading", lamps="sharp", wheel="alloy10", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9A, "car_hyundai_creta", "Hyundai Creta", "Hyundai", "Hàn Quốc", "2015–nay", "3.1 Hàn Quốc (Hyundai)", "suv", (4.315, 1.790, 1.660), 2.610, 0.200, 0.335, ("#b82c2c", "#f2f2ee", "#1d2026", "#4b515c"), grille="cascading", lamps="split_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_tucson", "Hyundai Tucson", "Hyundai", "Hàn Quốc", "2009–nay", "3.1 Hàn Quốc (Hyundai)", "suv", (4.630, 1.865, 1.665), 2.755, 0.181, 0.36, ("#1d2026", "#f2f2ee", "#9a2228", "#2d4e78"), grille="param_jewel", lamps="param_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_santafe", "Hyundai SantaFe", "Hyundai", "Hàn Quốc", "2007–nay", "3.1 Hàn Quốc (Hyundai)", "suv", (4.830, 1.900, 1.770), 2.815, 0.177, 0.37, ("#1d2026", "#f2f2ee", "#2b5c48", "#8e4a28"), grille="wide_slat", lamps="rect", wheel="alloy10", boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_palisade", "Hyundai Palisade", "Hyundai", "Hàn Quốc", "2023–nay", "3.1 Hàn Quốc (Hyundai)", "suv", (4.995, 1.975, 1.785), 2.900, 0.203, 0.39, ("#1d2026", "#f2f2ee", "#2b425c", "#3a4c3c"), grille="param_jewel", lamps="split_drl", wheel="alloy10", roof_rails=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_starex", "Hyundai Starex (Tiền / H-1)", "Hyundai", "Hàn Quốc", "2004–2021", "3.1 Hàn Quốc (Hyundai)", "van", (5.150, 1.920, 1.925), 3.200, 0.190, 0.34, ("#f2f2ee", "#c6cbd2", "#265699"), grille="wide_slat", lamps="rect", wheel="steel_cap", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P9A, "car_hyundai_stargazer", "Hyundai Stargazer", "Hyundai", "Hàn Quốc", "2022–nay", "3.1 Hàn Quốc (Hyundai)", "mpv", (4.460, 1.780, 1.695), 2.780, 0.185, 0.32, ("#f2f2ee", "#1d2026", "#b82c2c"), grille="cascading", lamps="lightbar_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_venue", "Hyundai Venue", "Hyundai", "Hàn Quốc", "2023–nay", "3.1 Hàn Quốc (Hyundai)", "suv", (3.995, 1.770, 1.645), 2.500, 0.195, 0.315, ("#26689c", "#b82c2c", "#f2f2ee"), grille="cascading", lamps="split_drl", wheel="alloy5", roof_two_tone=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_kona", "Hyundai Kona", "Hyundai", "Hàn Quốc", "2018–2022", "3.1 Hàn Quốc (Hyundai)", "suv", (4.165, 1.800, 1.565), 2.600, 0.170, 0.33, ("#d86828", "#e8c42a", "#f2f2ee", "#1d2026"), grille="cascading", lamps="split_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_ioniq5", "Hyundai Ioniq 5", "Hyundai", "Hàn Quốc", "2023–nay", "3.1 Hàn Quốc (Hyundai)", "hatch", (4.635, 1.890, 1.605), 3.000, 0.160, 0.365, ("#d8dcd8", "#1d2026", "#587278", "#2d6a82"), grille="ev_pixel", lamps="pixel_rect", wheel="alloy10", aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9A, "car_hyundai_ioniq6", "Hyundai Ioniq 6", "Hyundai", "Hàn Quốc", "2024–nay", "3.1 Hàn Quốc (Hyundai)", "sedan", (4.855, 1.880, 1.495), 2.950, 0.141, 0.35, ("#e8ebe6", "#1d2026", "#465868", "#2e6a8a"), grille="ev_pixel", lamps="pixel_rect", wheel="alloy10", fastback=True, spoiler=True, aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")


# ===================================================================================================
# PACK 09b: Kia + SsangYong + Daewoo (Hàn Quốc) (24 models)
# ===================================================================================================
P9B = "veh_09b_cars_kia_ss_daewoo"
_car(P9B, "car_kia_morning", "Kia Morning (Taxi/Đô thị)", "Kia", "Hàn Quốc", "2007–nay", "3.1 Hàn Quốc (Kia)", "hatch", (3.595, 1.595, 1.495), 2.400, 0.151, 0.28, ("#f2f2ee", "#e8b82e", "#2d7e52", "#c82d2d"), ref="car_i10", grille="tiger_nose", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_picanto", "Kia Picanto", "Kia", "Hàn Quốc", "2012–2016", "3.1 Hàn Quốc (Kia)", "hatch", (3.595, 1.595, 1.480), 2.385, 0.152, 0.275, ("#c82d2d", "#f2f2ee", "#464c54"), ref="car_i10", grille="tiger_nose", lamps="round", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_cerato", "Kia Cerato", "Kia", "Hàn Quốc", "2016–2021", "3.1 Hàn Quốc (Kia)", "sedan", (4.640, 1.800, 1.450), 2.700, 0.150, 0.315, ("#b82424", "#f2f2ee", "#234e8c", "#1d2026"), grille="tiger_nose", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_kia_k3", "Kia K3", "Kia", "Hàn Quốc", "2013–nay", "3.1 Hàn Quốc (Kia)", "sedan", (4.640, 1.800, 1.450), 2.700, 0.150, 0.315, ("#f2f2ee", "#1d2026", "#b82424", "#464c54"), grille="tiger_nose", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_kia_k5", "Kia K5 (Optima)", "Kia", "Hàn Quốc", "2011–nay", "3.1 Hàn Quốc (Kia)", "sedan", (4.905, 1.860, 1.465), 2.850, 0.135, 0.34, ("#1d2026", "#f2f2ee", "#204e8c", "#9a2228"), grille="tiger_nose", lamps="z_drl", wheel="alloy5twin", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_kia_sportage", "Kia Sportage", "Kia", "Hàn Quốc", "2011–nay", "3.1 Hàn Quốc (Kia)", "suv", (4.660, 1.865, 1.665), 2.755, 0.190, 0.36, ("#2b5c48", "#f2f2ee", "#1d2026", "#9a2228"), grille="tiger_nose", lamps="boomerang", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_seltos", "Kia Seltos", "Kia", "Hàn Quốc", "2020–nay", "3.1 Hàn Quốc (Kia)", "suv", (4.365, 1.800, 1.645), 2.610, 0.190, 0.335, ("#f2f2ee", "#e87828", "#b82424", "#1d2026"), grille="tiger_nose", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_sorento", "Kia Sorento", "Kia", "Hàn Quốc", "2011–nay", "3.1 Hàn Quốc (Kia)", "suv", (4.810, 1.900, 1.700), 2.815, 0.176, 0.37, ("#1d2026", "#f2f2ee", "#284c7c", "#9a2228"), grille="tiger_nose", lamps="sharp", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_carnival", "Kia Carnival (Sedona)", "Kia", "Hàn Quốc", "2015–nay", "3.1 Hàn Quốc (Kia)", "mpv", (5.155, 1.995, 1.775), 3.090, 0.172, 0.365, ("#f2f2ee", "#1d2026", "#2c4c7a", "#464c54"), grille="tiger_nose", lamps="sharp", wheel="alloy10", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P9B, "car_kia_carens", "Kia Carens / Rondo", "Kia", "Hàn Quốc", "2007–nay", "3.1 Hàn Quốc (Kia)", "mpv", (4.540, 1.800, 1.700), 2.780, 0.190, 0.33, ("#f2f2ee", "#c6cbd2", "#265699", "#9a2228"), grille="tiger_nose", lamps="split_drl", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_sonet", "Kia Sonet", "Kia", "Hàn Quốc", "2021–nay", "3.1 Hàn Quốc (Kia)", "suv", (4.120, 1.790, 1.642), 2.500, 0.205, 0.315, ("#e8c42a", "#b82424", "#f2f2ee", "#265699"), grille="tiger_nose", lamps="sharp", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_ev6", "Kia EV6", "Kia", "Hàn Quốc", "Hiện đại", "3.1 Hàn Quốc (Kia)", "crossover", (4.695, 1.890, 1.550), 2.900, 0.160, 0.365, ("#b82424", "#50565c", "#f2f2ee", "#1f4e8c"), grille="tiger_nose", lamps="sharp", wheel="alloy5twin", coupe_suv=True, aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_kia_ev9", "Kia EV9", "Kia", "Hàn Quốc", "Hiện đại", "3.1 Hàn Quốc (Kia)", "suv", (5.015, 1.980, 1.780), 3.100, 0.177, 0.39, ("#2b5e7a", "#f2f2ee", "#2e483c", "#1d2026"), grille="ev_pixel", lamps="split_drl", wheel="alloy10", boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P9B, "car_ssangyong_musso", "SsangYong Musso", "SsangYong", "Hàn Quốc", "1998–2005 / 2018+", "3.1 Hàn Quốc (SsangYong)", "pickup", (5.095, 1.950, 1.840), 3.100, 0.215, 0.37, ("#2b5240", "#1d2026", "#f2f2ee"), grille="wide_slat", lamps="rect", wheel="alloy5", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P9B, "car_ssangyong_korando", "SsangYong Korando (Xe ngân hàng)", "SsangYong", "Hàn Quốc", "1998–nay", "3.1 Hàn Quốc (SsangYong)", "suv", (4.450, 1.870, 1.620), 2.675, 0.182, 0.35, ("#1d2026", "#f2f2ee", "#2b5e46"), grille="wide_slat", lamps="round", wheel="alloy5", jeep_fender=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_ssangyong_rexton", "SsangYong Rexton", "SsangYong", "Hàn Quốc", "2004–nay", "3.1 Hàn Quốc (SsangYong)", "suv", (4.850, 1.960, 1.825), 2.865, 0.224, 0.38, ("#1d2026", "#f2f2ee", "#4b515c"), grille="wide_slat", lamps="angular", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_ssangyong_actyon", "SsangYong Actyon", "SsangYong", "Hàn Quốc", "2006–2013", "3.1 Hàn Quốc (SsangYong)", "suv", (4.455, 1.880, 1.740), 2.740, 0.195, 0.35, ("#4b515c", "#b82424", "#1d2026"), grille="wide_slat", lamps="angular", wheel="alloy5", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_ssangyong_stavic", "SsangYong Stavic (Turismo)", "SsangYong", "Hàn Quốc", "2006–2018", "3.1 Hàn Quốc (SsangYong)", "mpv", (5.130, 1.915, 1.850), 3.000, 0.185, 0.34, ("#1d2026", "#c6cbd2", "#f2f2ee"), grille="wide_slat", lamps="rect", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P9B, "car_daewoo_matiz", "Daewoo Matiz", "Daewoo", "Hàn Quốc", "1998–2010", "3.1 Hàn Quốc (Daewoo)", "hatch", (3.495, 1.495, 1.485), 2.340, 0.150, 0.26, ("#3a8c58", "#c82d2d", "#e8c42a", "#f2f2ee"), grille="round", lamps="round", wheel="steel_cap", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P9B, "car_daewoo_cielo", "Daewoo Cielo (Nexia)", "Daewoo", "Hàn Quốc", "1995–2000", "3.1 Hàn Quốc (Daewoo)", "sedan", (4.482, 1.662, 1.393), 2.520, 0.150, 0.28, ("#f2f2ee", "#2b5e8c", "#7a2a2e"), grille="wide_slat", lamps="rect", wheel="steel_cap", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_daewoo_lanos", "Daewoo Lanos", "Daewoo", "Hàn Quốc", "1997–2006", "3.1 Hàn Quốc (Daewoo)", "sedan", (4.237, 1.678, 1.432), 2.520, 0.155, 0.285, ("#f2f2ee", "#c6cbd2", "#285080"), grille="three_slot", lamps="round", wheel="steel_cap", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_daewoo_nubira", "Daewoo Nubira", "Daewoo", "Hàn Quốc", "1998–2004", "3.1 Hàn Quốc (Daewoo)", "sedan", (4.495, 1.700, 1.430), 2.570, 0.150, 0.295, ("#f2f2ee", "#1d2026", "#c6cbd2"), grille="three_slot", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_daewoo_leganza", "Daewoo Leganza", "Daewoo", "Hàn Quốc", "1998–2003", "3.1 Hàn Quốc (Daewoo)", "sedan", (4.671, 1.779, 1.437), 2.670, 0.150, 0.31, ("#1d2026", "#c6cbd2", "#2d5242"), grille="three_slot", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P9B, "car_daewoo_rezzo", "Daewoo Rezzo (Tacuma)", "Daewoo", "Hàn Quốc", "2000–2008", "3.1 Hàn Quốc (Daewoo)", "mpv", (4.350, 1.755, 1.580), 2.600, 0.155, 0.30, ("#c6cbd2", "#285080", "#f2f2ee"), grille="three_slot", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")


# ===================================================================================================
# PACK 10: Ford + Chevrolet (Mỹ) (20 models)
# ===================================================================================================
P10 = "veh_10_cars_usa"
_car(P10, "car_ford_fiesta", "Ford Fiesta", "Ford", "Mỹ", "2011–2018", "3.1 Mỹ (Ford)", "hatch", (3.982, 1.722, 1.495), 2.489, 0.145, 0.30, ("#b82424", "#26589c", "#f4f3ed", "#c2c8cf"), grille="aston_oval", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_ford_focus", "Ford Focus", "Ford", "Mỹ", "2005–2019", "3.1 Mỹ (Ford)", "hatch", (4.360, 1.823, 1.469), 2.648, 0.140, 0.32, ("#f4f3ed", "#b82424", "#26589c", "#1d2026"), grille="aston_oval", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_ford_mondeo", "Ford Mondeo", "Ford", "Mỹ", "2003–2013", "3.1 Mỹ (Ford)", "sedan", (4.844, 1.886, 1.500), 2.850, 0.145, 0.335, ("#1d2026", "#c6cbd2", "#2e4868"), grille="wide_slat", lamps="angular", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P10, "car_ford_escape", "Ford Escape", "Ford", "Mỹ", "2001–2013", "3.1 Mỹ (Ford)", "suv", (4.470, 1.825, 1.770), 2.620, 0.210, 0.35, ("#1d2026", "#c6cbd2", "#8e2d28"), grille="ford_c", lamps="rect", wheel="alloy5", boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_ford_kuga", "Ford Kuga", "Ford", "Mỹ", "2010–2018", "3.1 Mỹ (Ford)", "suv", (4.524, 1.838, 1.701), 2.690, 0.190, 0.35, ("#26589c", "#f4f3ed", "#1d2026"), grille="aston_oval", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_ford_everest", "Ford Everest", "Ford", "Mỹ", "2003–nay", "3.1 Mỹ (Ford)", "suv", (4.914, 1.923, 1.842), 2.900, 0.200, 0.39, ("#f4f3ed", "#1d2026", "#274a7a", "#b84428"), ref="car_fortuner", grille="ford_c", lamps="c_clamp", wheel="alloy6", roof_rails=True, side_step=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_ford_ranger", "Ford Ranger (Next-Gen / Raptor)", "Ford", "Mỹ", "2001–nay", "3.1 Mỹ (Ford)", "pickup", (5.305, 1.918, 1.884), 3.270, 0.235, 0.39, ("#d46624", "#274a7a", "#f4f3ed", "#464c54", "#1d2026"), ref="car_ranger", grille="ford_c", lamps="c_clamp", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P10, "car_ford_transit", "Ford Transit (16 chỗ)", "Ford", "Mỹ", "1997–nay", "3.1 Mỹ (Ford)", "van", (5.981, 2.059, 2.489), 3.750, 0.165, 0.34, ("#f4f3ed", "#c6cbd2", "#274a7a", "#8e2d28"), grille="aston_oval", lamps="rect", wheel="steel_cap", boxy=True, high_roof=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="barn")
_car(P10, "car_ford_explorer", "Ford Explorer", "Ford", "Mỹ", "2017–nay", "3.1 Mỹ (Ford)", "suv", (5.049, 2.004, 1.778), 3.025, 0.200, 0.39, ("#f4f3ed", "#1d2026", "#274a7a", "#8e2428"), grille="ford_c", lamps="rect", wheel="alloy10", roof_rails=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_ford_mustang", "Ford Mustang", "Ford", "Mỹ", "2015–nay", "3.1 Mỹ (Ford)", "coupe", (4.789, 1.916, 1.381), 2.720, 0.135, 0.34, ("#c82424", "#26589c", "#e8b828", "#1d2026"), seats=2, grille="mustang", lamps="tri_bar", wheel="sport", fastback=True, spoiler=True, doors=("fl", "fr"), trunk="decklid")
_car(P10, "car_ford_territory", "Ford Territory", "Ford", "Mỹ", "2022–nay", "3.1 Mỹ (Ford)", "suv", (4.630, 1.935, 1.706), 2.726, 0.190, 0.36, ("#f4f3ed", "#1d2026", "#8e2428", "#c87e58"), grille="ford_c", lamps="split_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P10, "car_chevy_spark", "Chevrolet Spark", "Chevrolet", "Mỹ", "2009–2018", "3.1 Mỹ (Chevrolet)", "hatch", (3.640, 1.597, 1.522), 2.375, 0.160, 0.275, ("#f4f3ed", "#2e8e5a", "#c82d2d", "#26589c"), grille="chevy_split", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_chevy_aveo", "Chevrolet Aveo (Gentra)", "Chevrolet", "Mỹ", "2011–2018", "3.1 Mỹ (Chevrolet)", "sedan", (4.310, 1.710, 1.505), 2.480, 0.155, 0.29, ("#f4f3ed", "#c6cbd2", "#b82424", "#1d2026"), grille="chevy_split", lamps="round", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P10, "car_chevy_cruze", "Chevrolet Cruze", "Chevrolet", "Mỹ", "2010–2018", "3.1 Mỹ (Chevrolet)", "sedan", (4.640, 1.797, 1.478), 2.685, 0.160, 0.315, ("#f4f3ed", "#1d2026", "#b82424", "#464c54"), grille="chevy_split", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P10, "car_chevy_orlando", "Chevrolet Orlando", "Chevrolet", "Mỹ", "2011–2018", "3.1 Mỹ (Chevrolet)", "mpv", (4.652, 1.836, 1.633), 2.760, 0.165, 0.33, ("#f4f3ed", "#1d2026", "#c6cbd2"), grille="chevy_split", lamps="rect", wheel="alloy5", boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_chevy_captiva", "Chevrolet Captiva", "Chevrolet", "Mỹ", "2007–2018", "3.1 Mỹ (Chevrolet)", "suv", (4.673, 1.868, 1.756), 2.707, 0.165, 0.355, ("#1d2026", "#f4f3ed", "#c6cbd2"), grille="chevy_split", lamps="angular", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_chevy_trailblazer", "Chevrolet Trailblazer", "Chevrolet", "Mỹ", "2018–2020", "3.1 Mỹ (Chevrolet)", "suv", (4.887, 1.902, 1.852), 2.845, 0.221, 0.375, ("#b82424", "#1d2026", "#f4f3ed"), grille="chevy_split", lamps="rect", wheel="alloy6", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P10, "car_chevy_colorado", "Chevrolet Colorado", "Chevrolet", "Mỹ", "2013–2020", "3.1 Mỹ (Chevrolet)", "pickup", (5.408, 1.874, 1.858), 3.096, 0.219, 0.38, ("#26589c", "#d46624", "#f4f3ed", "#1d2026"), ref="car_ranger", grille="chevy_split", lamps="rect", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P10, "car_chevy_camaro", "Chevrolet Camaro (Bumblebee)", "Chevrolet", "Mỹ", "2010–nay", "3.1 Mỹ (Chevrolet)", "coupe", (4.783, 1.897, 1.348), 2.812, 0.130, 0.345, ("#e8b824", "#c82424", "#1d2026", "#26589c"), seats=2, grille="camaro", lamps="sharp", wheel="sport", spoiler=True, doors=("fl", "fr"), trunk="decklid")
_car(P10, "car_chevy_impala", "Chevrolet Impala (Cổ / Hiện đại)", "Chevrolet", "Mỹ", "1960s / Hiện đại", "3.1 Mỹ (Chevrolet)", "sedan", (5.113, 1.854, 1.496), 2.855, 0.145, 0.335, ("#2b5e7a", "#eae6dc", "#8e2428", "#1d2026"), grille="vintage_chrome", lamps="quad_round", wheel="steel_cap", whitewall=True, chrome_bumper=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")


# ===================================================================================================
# PACK 11a: Mercedes-Benz (14 passenger models)
# ===================================================================================================
P11A = "veh_11a_cars_mercedes"
_C_MB = ("#1d2026", "#f4f3ee", "#c6cbd2", "#203a60", "#464c54")
_car(P11A, "car_merc_a_class", "Mercedes-Benz A-Class", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "sedan", (4.549, 1.796, 1.446), 2.729, 0.130, 0.32, _C_MB, grille="merc_star", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11A, "car_merc_b_class", "Mercedes-Benz B-Class", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "mpv", (4.419, 1.796, 1.562), 2.729, 0.140, 0.315, _C_MB, grille="merc_star", lamps="sharp", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11A, "car_merc_c_class", "Mercedes-Benz C-Class", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "sedan", (4.751, 1.820, 1.438), 2.865, 0.125, 0.33, _C_MB + ("#8e1f24",), grille="merc_star", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11A, "car_merc_e_class", "Mercedes-Benz E-Class", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "sedan", (4.935, 1.852, 1.460), 2.939, 0.130, 0.34, _C_MB, grille="merc_classic", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11A, "car_merc_s_class", "Mercedes-Benz S-Class", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "sedan", (5.289, 1.921, 1.503), 3.216, 0.130, 0.35, ("#1d2026", "#f4f3ee", "#2e4664"), grille="merc_classic", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11A, "car_merc_gla", "Mercedes-Benz GLA", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "suv", (4.410, 1.834, 1.611), 2.729, 0.165, 0.335, _C_MB, grille="merc_star", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11A, "car_merc_glb", "Mercedes-Benz GLB", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "suv", (4.634, 1.834, 1.658), 2.829, 0.180, 0.345, _C_MB, grille="merc_star", lamps="rect", wheel="alloy5twin", boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11A, "car_merc_glc", "Mercedes-Benz GLC", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "suv", (4.716, 1.890, 1.640), 2.888, 0.175, 0.365, _C_MB, grille="merc_star", lamps="sharp", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11A, "car_merc_gle", "Mercedes-Benz GLE", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "suv", (4.924, 1.947, 1.772), 2.995, 0.195, 0.385, _C_MB, grille="merc_star", lamps="sharp", wheel="alloy10", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11A, "car_merc_gls", "Mercedes-Benz GLS", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "suv", (5.207, 1.956, 1.823), 3.135, 0.200, 0.395, _C_MB, grille="merc_star", lamps="rect", wheel="alloy10", roof_rails=True, side_step=True, boxy=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11A, "car_merc_g_class", "Mercedes-Benz G-Class (G63 AMG)", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "suv", (4.873, 1.984, 1.969), 2.890, 0.241, 0.395, ("#1d2026", "#f4f3ee", "#2f5240", "#9a2428"), grille="merc_g", lamps="round", wheel="sport", boxy=True, g_wagon=True, spare_tail=True, doors=("fl", "fr", "rl", "rr"), trunk="side_swing")
_car(P11A, "car_merc_v_class", "Mercedes-Benz V-Class", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "mpv", (5.140, 1.928, 1.880), 3.200, 0.160, 0.34, _C_MB, grille="merc_star", lamps="sharp", wheel="alloy10", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P11A, "car_merc_amg_gt", "Mercedes-AMG GT", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "coupe", (4.544, 1.939, 1.288), 2.630, 0.120, 0.34, ("#d4a628", "#4b515c", "#1d2026", "#b82424"), seats=2, grille="panamericana", lamps="sharp", wheel="sport", long_hood=True, spoiler=True, doors=("fl", "fr"), trunk="hatch")
_car(P11A, "car_merc_maybach", "Mercedes-Maybach S680", "Mercedes-Benz", "Đức", "Hiện đại", "3.1 Châu Âu (Mercedes)", "sedan", (5.469, 1.921, 1.510), 3.396, 0.130, 0.35, ("#1d2026", "#eae6dc", "#5a2428", "#203454"), grille="maybach_vert", lamps="sharp", wheel="alloy10", two_tone_upper=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")


# ===================================================================================================
# PACK 11b: BMW (1-8 Series, X1-X7, Z4, i3, i4, iX, M) + MINI (21 models)
# ===================================================================================================
P11B = "veh_11b_cars_bmw_mini"
_C_BMW = ("#f4f3ee", "#1d2026", "#234a84", "#4b515c", "#9a2228")
_car(P11B, "car_bmw_1", "BMW 1 Series", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "hatch", (4.319, 1.799, 1.434), 2.670, 0.135, 0.32, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_2", "BMW 2 Series (Gran Coupe)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (4.526, 1.800, 1.420), 2.670, 0.135, 0.325, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11B, "car_bmw_3", "BMW 3 Series (320i / 330i)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (4.713, 1.827, 1.440), 2.851, 0.135, 0.33, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11B, "car_bmw_4", "BMW 4 Series (Gran Coupe)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (4.783, 1.852, 1.442), 2.856, 0.130, 0.335, _C_BMW, grille="bmw_tall_kidney", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_5", "BMW 5 Series (520i / 530i)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (5.060, 1.900, 1.515), 2.995, 0.145, 0.345, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11B, "car_bmw_6", "BMW 6 Series GT", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (5.091, 1.902, 1.538), 3.070, 0.138, 0.345, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy10", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_7", "BMW 7 Series (740i / 760i)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (5.391, 1.950, 1.544), 3.215, 0.136, 0.355, _C_BMW, grille="bmw_tall_kidney", lamps="split_drl", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11B, "car_bmw_8", "BMW 8 Series (Gran Coupe)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (5.082, 1.932, 1.407), 3.023, 0.128, 0.345, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11B, "car_bmw_x1", "BMW X1", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.500, 1.845, 1.642), 2.692, 0.205, 0.345, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_x2", "BMW X2", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.554, 1.845, 1.590), 2.692, 0.207, 0.35, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy5twin", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_x3", "BMW X3", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.708, 1.891, 1.676), 2.864, 0.204, 0.365, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_x4", "BMW X4", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.752, 1.918, 1.621), 2.864, 0.204, 0.365, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="sport", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_x5", "BMW X5", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.922, 2.004, 1.745), 2.975, 0.214, 0.385, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="alloy10", roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_x6", "BMW X6", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.935, 2.004, 1.696), 2.975, 0.216, 0.385, _C_BMW, grille="bmw_kidney", lamps="sharp", wheel="sport", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_x7", "BMW X7", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (5.181, 2.000, 1.835), 3.105, 0.221, 0.40, _C_BMW, grille="bmw_tall_kidney", lamps="split_drl", wheel="alloy10", boxy=True, roof_rails=True, side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_z4", "BMW Z4 Roadster", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "roadster", (4.324, 1.864, 1.304), 2.470, 0.117, 0.335, ("#b82424", "#234a84", "#f4f3ee", "#1d2026"), seats=2, grille="bmw_kidney", lamps="sharp", wheel="sport", open_top=True, long_hood=True, doors=("fl", "fr"), trunk="decklid")
_car(P11B, "car_bmw_i3", "BMW i3", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "hatch", (4.011, 1.775, 1.598), 2.570, 0.139, 0.34, ("#f4f3ee", "#e87828", "#234a84", "#1d2026"), grille="bmw_kidney", lamps="sharp", wheel="alloy5twin", two_tone_upper=True, doors=("fl", "fr", "rl_coach", "rr_coach"), trunk="hatch")
_car(P11B, "car_bmw_i4", "BMW i4", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (4.783, 1.852, 1.448), 2.856, 0.125, 0.34, ("#1f549e", "#f4f3ee", "#4b515c"), grille="bmw_tall_kidney", lamps="sharp", wheel="alloy5twin", fastback=True, aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_ix", "BMW iX", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "suv", (4.953, 1.967, 1.696), 3.000, 0.203, 0.38, ("#9a2228", "#4b515c", "#f4f3ee", "#1d2026"), grille="bmw_tall_kidney", lamps="sharp", wheel="alloy10", aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11B, "car_bmw_m3", "BMW M3 / M4 (Dòng M)", "BMW", "Đức", "Hiện đại", "3.1 Châu Âu (BMW)", "sedan", (4.794, 1.903, 1.433), 2.857, 0.120, 0.34, ("#2b6e44", "#e8c428", "#234a84", "#b82424"), grille="bmw_tall_kidney", lamps="sharp", wheel="sport", spoiler=True, quad_exhaust=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11B, "car_mini_cooper", "MINI Cooper (3 / 5 cửa)", "MINI (BMW)", "Anh / Đức", "Hiện đại", "3.1 Châu Âu (BMW/MINI)", "hatch", (3.876, 1.727, 1.414), 2.495, 0.143, 0.295, ("#2b6e44", "#c82d2d", "#e8c42a", "#26589c"), grille="mini_oval", lamps="round", wheel="alloy6", roof_two_tone=True, boxy=True, doors=("fl", "fr"), trunk="hatch")


# ===================================================================================================
# PACK 11c: Audi (15 models)
# ===================================================================================================
P11C = "veh_11c_cars_audi"
_C_AUDI = ("#f4f3ee", "#1d2026", "#4b515c", "#234a84", "#9a2228")
_car(P11C, "car_audi_a1", "Audi A1", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "hatch", (4.029, 1.740, 1.409), 2.563, 0.130, 0.30, ("#e8c42a", "#b82424", "#f4f3ee"), grille="audi_single", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_a3", "Audi A3", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "sedan", (4.495, 1.816, 1.425), 2.636, 0.135, 0.315, _C_AUDI, grille="audi_single", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11C, "car_audi_a4", "Audi A4", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "sedan", (4.762, 1.847, 1.428), 2.820, 0.130, 0.33, _C_AUDI, grille="audi_single", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11C, "car_audi_a5", "Audi A5 Sportback", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "sedan", (4.757, 1.843, 1.386), 2.824, 0.130, 0.335, _C_AUDI, grille="audi_single", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_a6", "Audi A6", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "sedan", (4.939, 1.886, 1.457), 2.924, 0.135, 0.34, _C_AUDI, grille="audi_single", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11C, "car_audi_a7", "Audi A7 Sportback", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "sedan", (4.969, 1.908, 1.422), 2.926, 0.130, 0.345, _C_AUDI, grille="audi_single", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_a8", "Audi A8L", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "sedan", (5.302, 1.945, 1.488), 3.128, 0.135, 0.35, ("#1d2026", "#f4f3ee", "#4b515c"), grille="audi_single", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P11C, "car_audi_q2", "Audi Q2", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "suv", (4.208, 1.794, 1.508), 2.601, 0.150, 0.325, ("#d86828", "#e8c42a", "#f4f3ee", "#4b515c"), grille="audi_single", lamps="sharp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_q3", "Audi Q3", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "suv", (4.484, 1.849, 1.585), 2.680, 0.170, 0.35, _C_AUDI, grille="audi_single", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_q5", "Audi Q5", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "suv", (4.682, 1.893, 1.662), 2.819, 0.185, 0.365, _C_AUDI, grille="audi_single", lamps="sharp", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_q7", "Audi Q7", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "suv", (5.063, 1.970, 1.741), 2.994, 0.210, 0.39, _C_AUDI, grille="audi_single", lamps="sharp", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_q8", "Audi Q8", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "suv", (4.986, 1.995, 1.705), 2.995, 0.220, 0.39, _C_AUDI, grille="audi_single", lamps="sharp", wheel="sport", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P11C, "car_audi_tt", "Audi TT Coupe", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "coupe", (4.191, 1.832, 1.353), 2.505, 0.125, 0.33, ("#b82424", "#e8c42a", "#f4f3ee", "#1d2026"), seats=2, grille="audi_single", lamps="sharp", wheel="sport", fastback=True, doors=("fl", "fr"), trunk="hatch")
_car(P11C, "car_audi_r8", "Audi R8 V10", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "supercar", (4.429, 1.940, 1.240), 2.650, 0.110, 0.34, ("#26589c", "#f4f3ee", "#b82424", "#e8c42a"), seats=2, grille="audi_single", lamps="sharp", wheel="sport", mid_engine=True, side_blade=True, spoiler=True, doors=("fl", "fr"), trunk="decklid")
_car(P11C, "car_audi_etron", "Audi e-tron (Q8 e-tron)", "Audi", "Đức", "Hiện đại", "3.1 Châu Âu (Audi)", "suv", (4.915, 1.937, 1.633), 2.928, 0.172, 0.38, ("#2b6e9e", "#4b515c", "#f4f3ee", "#1d2026"), grille="audi_single", lamps="sharp", wheel="alloy10", aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")


# ===================================================================================================
# PACK 12a: Peugeot + Citroën + Renault (Pháp) (27 models)
# ===================================================================================================
P12A = "veh_12a_cars_fr"
_C_FR = ("#d85828", "#f4f3ee", "#234e8c", "#4b515c", "#1d2026")
_car(P12A, "car_peugeot_2008", "Peugeot 2008", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "suv", (4.300, 1.770, 1.550), 2.605, 0.175, 0.325, _C_FR, grille="peugeot_fang", lamps="fang_drl", wheel="alloy5twin", roof_two_tone=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_3008", "Peugeot 3008", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "suv", (4.510, 1.850, 1.662), 2.730, 0.165, 0.35, _C_FR, grille="peugeot_fang", lamps="fang_drl", wheel="alloy5twin", roof_two_tone=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_4008", "Peugeot 4008", "Peugeot", "Pháp", "2012–2017", "3.1 Châu Âu (Peugeot)", "suv", (4.340, 1.800, 1.630), 2.670, 0.180, 0.34, ("#f4f3ee", "#4b515c", "#1d2026"), grille="trapezoid", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_5008", "Peugeot 5008", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "suv", (4.670, 1.855, 1.655), 2.840, 0.165, 0.36, ("#2b6e58", "#f4f3ee", "#1d2026", "#9a2228"), grille="peugeot_fang", lamps="fang_drl", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_408", "Peugeot 408 (Fastback)", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "crossover", (4.687, 1.859, 1.486), 2.787, 0.189, 0.35, ("#2d7488", "#9a2228", "#f4f3ee", "#1d2026"), grille="peugeot_fang", lamps="fang_drl", wheel="sport", fastback=True, coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_508", "Peugeot 508", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "sedan", (4.750, 1.859, 1.403), 2.793, 0.135, 0.335, ("#9a2228", "#234e8c", "#f4f3ee", "#1d2026"), grille="peugeot_fang", lamps="fang_drl", wheel="alloy10", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_206", "Peugeot 206", "Peugeot", "Pháp", "2000s", "3.1 Châu Âu (Peugeot)", "hatch", (3.835, 1.652, 1.432), 2.442, 0.130, 0.28, ("#b82424", "#26589c", "#c6cbd2"), grille="peugeot_smile", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_207", "Peugeot 207", "Peugeot", "Pháp", "2006–2013", "3.1 Châu Âu (Peugeot)", "hatch", (4.030, 1.720, 1.472), 2.540, 0.135, 0.295, ("#b82424", "#c6cbd2", "#1d2026"), grille="peugeot_smile", lamps="sharp", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_307", "Peugeot 307", "Peugeot", "Pháp", "2002–2008", "3.1 Châu Âu (Peugeot)", "hatch", (4.202, 1.746, 1.510), 2.608, 0.135, 0.305, ("#4b515c", "#f4f3ee", "#9a2228"), grille="peugeot_smile", lamps="sharp", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_308", "Peugeot 308", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "hatch", (4.367, 1.852, 1.441), 2.675, 0.140, 0.32, ("#2b6e58", "#234e8c", "#f4f3ee"), grille="peugeot_fang", lamps="fang_drl", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_peugeot_407", "Peugeot 407", "Peugeot", "Pháp", "2004–2011", "3.1 Châu Âu (Peugeot)", "sedan", (4.676, 1.811, 1.445), 2.725, 0.130, 0.315, ("#4b515c", "#1d2026", "#c6cbd2"), grille="peugeot_smile", lamps="sharp", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12A, "car_peugeot_partner", "Peugeot Partner", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "van", (4.403, 1.848, 1.800), 2.785, 0.160, 0.31, ("#f4f3ee", "#c6cbd2", "#26589c"), grille="trapezoid", lamps="rect", wheel="steel_cap", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="barn")
_car(P12A, "car_peugeot_expert", "Peugeot Expert", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "van", (4.959, 1.920, 1.895), 3.275, 0.155, 0.325, ("#f4f3ee", "#c6cbd2", "#4b515c"), grille="trapezoid", lamps="angular", wheel="alloy5", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="barn")
_car(P12A, "car_peugeot_traveller", "Peugeot Traveller (MPV 7 chỗ)", "Peugeot", "Pháp", "Hiện đại", "3.1 Châu Âu (Peugeot)", "mpv", (5.308, 1.920, 1.890), 3.275, 0.175, 0.335, ("#1d2026", "#f4f3ee", "#4b515c"), grille="trapezoid", lamps="angular", wheel="alloy5twin", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")

_car(P12A, "car_citroen_ds3", "Citroën DS3", "Citroën", "Pháp", "2010–2016", "3.1 Châu Âu (Citroën)", "hatch", (3.948, 1.715, 1.483), 2.464, 0.135, 0.30, ("#e8c42a", "#9a2228", "#f4f3ee"), grille="citroen_chev", lamps="angular", wheel="alloy5twin", roof_two_tone=True, doors=("fl", "fr"), trunk="hatch")
_car(P12A, "car_citroen_c4", "Citroën C4", "Citroën", "Pháp", "2010–2018", "3.1 Châu Âu (Citroën)", "hatch", (4.329, 1.789, 1.489), 2.608, 0.140, 0.31, ("#f4f3ee", "#4b515c", "#8e2d28"), grille="citroen_chev", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_citroen_c5", "Citroën C5", "Citroën", "Pháp", "2008–2017", "3.1 Châu Âu (Citroën)", "sedan", (4.779, 1.860, 1.451), 2.815, 0.140, 0.33, ("#1d2026", "#f4f3ee", "#c6cbd2"), grille="citroen_chev", lamps="sharp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12A, "car_citroen_celysee", "Citroën C-Elysée", "Citroën", "Pháp", "2013–2018", "3.1 Châu Âu (Citroën)", "sedan", (4.427, 1.748, 1.466), 2.652, 0.145, 0.30, ("#f4f3ee", "#c6cbd2", "#2e4868"), grille="citroen_chev", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12A, "car_citroen_c3", "Citroën C3", "Citroën", "Pháp", "2010–2018", "3.1 Châu Âu (Citroën)", "hatch", (3.996, 1.749, 1.474), 2.540, 0.135, 0.29, ("#f4f3ee", "#b82424", "#58a8c2"), grille="citroen_chev", lamps="split_drl", wheel="alloy5", roof_two_tone=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_citroen_c4_picasso", "Citroën C4 Picasso", "Citroën", "Pháp", "2013–2018", "3.1 Châu Âu (Citroën)", "mpv", (4.438, 1.826, 1.625), 2.785, 0.145, 0.32, ("#3a72a8", "#f4f3ee", "#c6cbd2"), grille="citroen_chev", lamps="split_drl", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P12A, "car_renault_clio", "Renault Clio", "Renault", "Pháp", "2014–2018", "3.1 Châu Âu (Renault)", "hatch", (4.062, 1.732, 1.448), 2.589, 0.130, 0.30, ("#b82424", "#e8c42a", "#f4f3ee"), grille="renault_dia", lamps="c_clamp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_renault_megane", "Renault Megane", "Renault", "Pháp", "2010–2018", "3.1 Châu Âu (Renault)", "hatch", (4.359, 1.814, 1.447), 2.669, 0.140, 0.315, ("#26589c", "#f4f3ee", "#1d2026"), grille="renault_dia", lamps="c_clamp", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_renault_fluence", "Renault Fluence", "Renault", "Pháp", "2011–2016", "3.1 Châu Âu (Renault)", "sedan", (4.622, 1.809, 1.479), 2.702, 0.145, 0.315, ("#f4f3ee", "#4b515c", "#1d2026"), grille="renault_dia", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12A, "car_renault_koleos", "Renault Koleos", "Renault", "Pháp", "2011–2020", "3.1 Châu Âu (Renault)", "suv", (4.673, 1.843, 1.678), 2.705, 0.210, 0.365, ("#584c72", "#f4f3ee", "#1d2026"), grille="renault_dia", lamps="c_clamp", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_renault_talisman", "Renault Talisman", "Renault", "Pháp", "2016–2019", "3.1 Châu Âu (Renault)", "sedan", (4.848, 1.869, 1.463), 2.808, 0.145, 0.335, ("#1d2026", "#234a84", "#c6cbd2"), grille="renault_dia", lamps="c_clamp", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12A, "car_renault_kaptur", "Renault Kaptur", "Renault", "Pháp", "2018–2021", "3.1 Châu Âu (Renault)", "suv", (4.333, 1.813, 1.613), 2.674, 0.205, 0.34, ("#d85828", "#f4f3ee", "#234e8c"), grille="renault_dia", lamps="c_clamp", wheel="alloy5twin", roof_two_tone=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12A, "car_renault_arkana", "Renault Arkana", "Renault", "Pháp", "2020–2022", "3.1 Châu Âu (Renault)", "suv", (4.568, 1.821, 1.576), 2.720, 0.200, 0.35, ("#b82424", "#d85828", "#f4f3ee"), grille="renault_dia", lamps="c_clamp", wheel="alloy5twin", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")


# ===================================================================================================
# PACK 12b: Škoda + Fiat + VW + Porsche + Siêu xe / Siêu sang (30 models)
# ===================================================================================================
P12B = "veh_12b_cars_eu_exotic"
_car(P12B, "car_skoda_karoq", "Škoda Karoq", "Škoda", "CH Séc", "2023–nay", "3.1 Châu Âu (Škoda)", "suv", (4.390, 1.841, 1.603), 2.638, 0.164, 0.345, ("#2b7a98", "#f4f3ee", "#4b515c", "#9a2228"), grille="skoda_vert", lamps="split_drl", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_skoda_kodiaq", "Škoda Kodiaq", "Škoda", "CH Séc", "2023–nay", "3.1 Châu Âu (Škoda)", "suv", (4.697, 1.882, 1.681), 2.791, 0.192, 0.37, ("#204e8c", "#f4f3ee", "#1d2026", "#9a2228"), grille="skoda_vert", lamps="split_drl", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_skoda_slavia", "Škoda Slavia", "Škoda", "CH Séc", "2024–nay", "3.1 Châu Âu (Škoda)", "sedan", (4.541, 1.752, 1.487), 2.651, 0.179, 0.315, ("#26589c", "#b82424", "#f4f3ee"), grille="skoda_vert", lamps="angular", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12B, "car_skoda_kushaq", "Škoda Kushaq", "Škoda", "CH Séc", "2024–nay", "3.1 Châu Âu (Škoda)", "suv", (4.225, 1.760, 1.612), 2.651, 0.188, 0.33, ("#d86828", "#9a2228", "#f4f3ee"), grille="skoda_vert", lamps="angular", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P12B, "car_fiat_siena", "Fiat Siena", "Fiat", "Ý", "2001–2007", "3.1 Châu Âu (Fiat)", "sedan", (4.155, 1.626, 1.445), 2.374, 0.155, 0.285, ("#f4f3ee", "#2b5e8c", "#2d6a46", "#8e2d28"), grille="wide_slat", lamps="rect", wheel="steel_cap", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12B, "car_fiat_albea", "Fiat Albea", "Fiat", "Ý", "2003–2008", "3.1 Châu Âu (Fiat)", "sedan", (4.186, 1.703, 1.490), 2.439, 0.155, 0.29, ("#c6cbd2", "#f4f3ee", "#26589c"), grille="wide_slat", lamps="angular", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12B, "car_fiat_doblo", "Fiat Doblo", "Fiat", "Ý", "2004–2012", "3.1 Châu Âu (Fiat)", "van", (4.390, 1.832, 1.845), 2.755, 0.165, 0.305, ("#f4f3ee", "#26589c", "#d86828"), grille="wide_slat", lamps="rect", wheel="steel_cap", boxy=True, doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="barn")
_car(P12B, "car_fiat_500", "Fiat 500 (Cinquecento)", "Fiat", "Ý", "2009–2012", "3.1 Châu Âu (Fiat)", "hatch", (3.571, 1.627, 1.488), 2.300, 0.130, 0.28, ("#f4f3ee", "#e8c42a", "#9cd2d0", "#c82d2d"), seats=4, grille="mini_oval", lamps="round", wheel="alloy6", round_bug=True, doors=("fl", "fr"), trunk="hatch")

_car(P12B, "car_vw_polo", "Volkswagen Polo", "Volkswagen", "Đức", "2014–nay", "3.1 Châu Âu (VW)", "hatch", (4.053, 1.751, 1.446), 2.552, 0.145, 0.295, ("#b82424", "#f4f3ee", "#26589c"), grille="vw_bar", lamps="rect", wheel="alloy5twin", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_vw_golf", "Volkswagen Golf (GTI / R)", "Volkswagen", "Đức", "2010–nay", "3.1 Châu Âu (VW)", "hatch", (4.284, 1.789, 1.456), 2.636, 0.140, 0.315, ("#b82424", "#f4f3ee", "#1f4e8c", "#1d2026"), grille="vw_bar", lamps="rect", wheel="sport", spoiler=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_vw_jetta", "Volkswagen Jetta", "Volkswagen", "Đức", "2012–2018", "3.1 Châu Âu (VW)", "sedan", (4.659, 1.778, 1.453), 2.651, 0.140, 0.31, ("#f4f3ee", "#1d2026", "#4b515c"), grille="vw_bar", lamps="rect", wheel="alloy5", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12B, "car_vw_passat", "Volkswagen Passat", "Volkswagen", "Đức", "2016–2021", "3.1 Châu Âu (VW)", "sedan", (4.767, 1.832, 1.456), 2.791, 0.145, 0.33, ("#1d2026", "#f4f3ee", "#284c7c"), grille="vw_bar", lamps="rect", wheel="alloy10", doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P12B, "car_vw_tiguan", "Volkswagen Tiguan Allspace", "Volkswagen", "Đức", "2018–nay", "3.1 Châu Âu (VW)", "suv", (4.701, 1.839, 1.674), 2.790, 0.200, 0.36, ("#f4f3ee", "#1d2026", "#234e8c", "#b82424"), grille="vw_bar", lamps="rect", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_vw_touareg", "Volkswagen Touareg", "Volkswagen", "Đức", "2011–nay", "3.1 Châu Âu (VW)", "suv", (4.878, 1.984, 1.717), 2.904, 0.215, 0.385, ("#1d2026", "#f4f3ee", "#4b515c"), grille="vw_bar", lamps="rect", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_vw_sharan", "Volkswagen Sharan", "Volkswagen", "Đức", "2015–2019", "3.1 Châu Âu (VW)", "mpv", (4.854, 1.904, 1.720), 2.919, 0.160, 0.335, ("#f4f3ee", "#4b515c", "#1d2026"), grille="vw_bar", lamps="rect", wheel="alloy5", doors=("fl", "fr", "rl_slide", "rr_slide"), trunk="hatch")
_car(P12B, "car_vw_amarok", "Volkswagen Amarok", "Volkswagen", "Đức", "2014–nay", "3.1 Châu Âu (VW)", "pickup", (5.350, 1.910, 1.884), 3.270, 0.235, 0.385, ("#26589c", "#f4f3ee", "#1d2026"), ref="car_ranger", grille="vw_bar", lamps="rect", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P12B, "car_vw_teramont", "Volkswagen Teramont (X / Atlas)", "Volkswagen", "Đức", "2021–nay", "3.1 Châu Âu (VW)", "suv", (5.097, 1.990, 1.777), 2.980, 0.203, 0.39, ("#f4f3ee", "#1d2026", "#234a7c", "#9a2228"), grille="vw_bar", lamps="rect", wheel="alloy10", boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")

_car(P12B, "car_porsche_911", "Porsche 911 (Carrera / GT3)", "Porsche", "Đức", "Hiện đại", "3.1 Châu Âu (Porsche)", "coupe", (4.519, 1.852, 1.300), 2.450, 0.115, 0.345, ("#d4332a", "#e8c42a", "#26589c", "#eae8e2", "#1d2026"), seats=2, grille="porsche_low", lamps="round_frog", wheel="sport", spoiler=True, doors=("fl", "fr"), trunk="decklid")
_car(P12B, "car_porsche_cayenne", "Porsche Cayenne", "Porsche", "Đức", "2007–nay", "3.1 Châu Âu (Porsche)", "suv", (4.930, 1.983, 1.698), 2.895, 0.210, 0.39, ("#1d2026", "#f4f3ee", "#2e4868", "#9a2228"), grille="porsche_low", lamps="porsche_oval", wheel="sport", doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_porsche_macan", "Porsche Macan", "Porsche", "Đức", "2014–nay", "3.1 Châu Âu (Porsche)", "suv", (4.726, 1.927, 1.621), 2.807, 0.198, 0.37, ("#26589c", "#f4f3ee", "#9a2228", "#e87828"), grille="porsche_low", lamps="porsche_oval", wheel="sport", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_porsche_panamera", "Porsche Panamera", "Porsche", "Đức", "2010–nay", "3.1 Châu Âu (Porsche)", "sedan", (5.052, 1.937, 1.423), 2.950, 0.132, 0.35, ("#1d2026", "#f4f3ee", "#234a84", "#9a2228"), grille="porsche_low", lamps="porsche_oval", wheel="sport", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P12B, "car_porsche_cayman", "Porsche 718 Cayman", "Porsche", "Đức", "Hiện đại", "3.1 Châu Âu (Porsche)", "coupe", (4.379, 1.801, 1.295), 2.475, 0.115, 0.335, ("#e8c42a", "#c82d2d", "#26589c", "#f4f3ee"), seats=2, grille="porsche_low", lamps="porsche_oval", wheel="sport", mid_engine=True, doors=("fl", "fr"), trunk="hatch")
_car(P12B, "car_porsche_boxster", "Porsche 718 Boxster", "Porsche", "Đức", "Hiện đại", "3.1 Châu Âu (Porsche)", "roadster", (4.379, 1.801, 1.281), 2.475, 0.115, 0.335, ("#c82d2d", "#f4f3ee", "#26589c", "#1d2026"), seats=2, grille="porsche_low", lamps="porsche_oval", wheel="sport", open_top=True, mid_engine=True, doors=("fl", "fr"), trunk="decklid")
_car(P12B, "car_porsche_taycan", "Porsche Taycan", "Porsche", "Đức", "Hiện đại", "3.1 Châu Âu (Porsche)", "sedan", (4.963, 1.966, 1.379), 2.900, 0.128, 0.355, ("#82a8c4", "#f4f3ee", "#b82424", "#1d2026"), grille="porsche_low", lamps="sharp", wheel="sport", fastback=True, aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")

_car(P12B, "car_bentley_continental", "Bentley Continental GT / Flying Spur", "Bentley", "Anh", "Hiện đại", "3.1 Siêu sang & Siêu xe", "coupe", (4.850, 1.966, 1.405), 2.851, 0.135, 0.36, ("#1d2026", "#234a3c", "#f4f3ee", "#2e4868"), seats=4, grille="bentley_mesh", lamps="quad_round", wheel="alloy10", doors=("fl", "fr"), trunk="decklid")
_car(P12B, "car_rollsroyce_phantom", "Rolls-Royce Phantom", "Rolls-Royce", "Anh", "Hiện đại", "3.1 Siêu sang & Siêu xe", "sedan", (5.762, 2.018, 1.646), 3.552, 0.155, 0.38, ("#1d2026", "#eae6dc", "#5a2428", "#203454"), grille="rr_pantheon", lamps="rect", wheel="alloy10", boxy=True, two_tone_upper=True, doors=("fl", "fr", "rl_coach", "rr_coach"), trunk="decklid")
_car(P12B, "car_lamborghini_huracan", "Lamborghini Huracán (Siêu xe)", "Lamborghini", "Ý", "Hiện đại", "3.1 Siêu sang & Siêu xe", "supercar", (4.520, 1.933, 1.165), 2.620, 0.110, 0.34, ("#e8b824", "#e86820", "#32a644", "#f4f3ee", "#1d2026"), seats=2, grille="lambo_y", lamps="sharp", wheel="sport", wedge=True, mid_engine=True, spoiler=True, doors=("fl_scissor", "fr_scissor"), trunk="decklid")
_car(P12B, "car_ferrari_488", "Ferrari 488 GTB / SF90", "Ferrari", "Ý", "Hiện đại", "3.1 Siêu sang & Siêu xe", "supercar", (4.568, 1.952, 1.213), 2.650, 0.110, 0.34, ("#d41c1c", "#e8c428", "#f4f3ee", "#1d2026"), seats=2, grille="ferrari_wide", lamps="sharp", wheel="sport", mid_engine=True, spoiler=True, doors=("fl", "fr"), trunk="decklid")
_car(P12B, "car_aston_martin_db11", "Aston Martin DB11 / Vantage", "Aston Martin", "Anh", "Hiện đại", "3.1 Siêu sang & Siêu xe", "coupe", (4.739, 1.940, 1.279), 2.805, 0.120, 0.345, ("#2b5c48", "#c6cbd2", "#1d2026", "#234a84"), seats=2, grille="aston_oval", lamps="sharp", wheel="sport", long_hood=True, doors=("fl", "fr"), trunk="decklid")
_car(P12B, "car_maserati_quattroporte", "Maserati Quattroporte / Ghibli", "Maserati", "Ý", "Hiện đại", "3.1 Siêu sang & Siêu xe", "sedan", (5.262, 1.948, 1.481), 3.171, 0.130, 0.345, ("#203a68", "#f4f3ee", "#1d2026", "#9a2228"), grille="maserati_trident", lamps="sharp", wheel="sport", doors=("fl", "fr", "rl", "rr"), trunk="decklid")


# ===================================================================================================
# PACK 13: Trung Quốc & Nga (UAZ, Bắc Kinh, BYD, MG, Haval, Omoda, Jetour, Foton) (12 models)
# ===================================================================================================
P13 = "veh_13_cars_cn_ru"
_car(P13, "car_uaz_hunter", "UAZ Hunter (469B)", "UAZ", "Nga", "1972–2015", "3.1 Nga (UAZ)", "jeep_open", (4.100, 1.730, 1.920), 2.380, 0.210, 0.38, ("#4e5b3c", "#6a7456", "#3d4638"), grille="uaz_slat", lamps="round", wheel="offroad", boxy=True, jeep_fender=True, spare_tail=True, canvas_top=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P13, "car_uaz_pickup", "UAZ Pickup", "UAZ", "Nga", "2010–2020", "3.1 Nga (UAZ)", "pickup", (5.125, 1.915, 1.915), 3.000, 0.210, 0.385, ("#4e5b3c", "#1d2026", "#f4f3ee"), grille="wide_slat", lamps="angular", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P13, "car_uaz_patriot", "UAZ Patriot", "UAZ", "Nga", "2005–2020", "3.1 Nga (UAZ)", "suv", (4.750, 1.900, 1.910), 2.760, 0.210, 0.385, ("#4e5b3c", "#c6cbd2", "#1d2026"), grille="wide_slat", lamps="angular", wheel="offroad", spare_tail=True, boxy=True, roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="side_swing")
_car(P13, "car_bac_kinh_bj212", "Xe Bắc Kinh BJ212 (Công vụ 1980s)", "BAW / Bắc Kinh", "Trung Quốc", "1980–1995", "3.1 Trung Quốc (Bắc Kinh)", "jeep_open", (4.080, 1.840, 1.870), 2.300, 0.215, 0.37, ("#4b5838", "#3e4c32", "#c8b88a"), grille="uaz_slat", lamps="round", wheel="offroad", boxy=True, jeep_fender=True, spare_tail=True, canvas_top=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")
_car(P13, "car_byd_atto3", "BYD Atto 3", "BYD", "Trung Quốc", "2024–nay", "3.1 Trung Quốc (BYD)", "suv", (4.455, 1.875, 1.615), 2.720, 0.175, 0.35, ("#26589c", "#f4f3ee", "#9a2228", "#2d8e58"), grille="byd_bar", lamps="sharp", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P13, "car_byd_seal", "BYD Seal", "BYD", "Trung Quốc", "2024–nay", "3.1 Trung Quốc (BYD)", "sedan", (4.800, 1.875, 1.460), 2.920, 0.145, 0.345, ("#6ea8c2", "#1d2026", "#f4f3ee", "#4b515c"), grille="porsche_low", lamps="sharp", wheel="alloy10", fastback=True, aero_ev=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P13, "car_mg_5", "MG5", "MG (SAIC)", "Trung Quốc / Anh", "2022–nay", "3.1 Trung Quốc (MG)", "sedan", (4.675, 1.842, 1.480), 2.680, 0.140, 0.32, ("#e8c42a", "#b82424", "#f4f3ee", "#1d2026"), grille="wide_slat", lamps="sharp", wheel="alloy5twin", fastback=True, doors=("fl", "fr", "rl", "rr"), trunk="decklid")
_car(P13, "car_mg_zs", "MG ZS", "MG (SAIC)", "Trung Quốc / Anh", "2020–nay", "3.1 Trung Quốc (MG)", "suv", (4.323, 1.809, 1.653), 2.585, 0.177, 0.34, ("#b82424", "#f4f3ee", "#1d2026", "#234a84"), grille="hex_bar", lamps="angular", wheel="alloy5twin", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P13, "car_haval_h6", "Haval H6 Hybrid", "Haval", "Trung Quốc", "2023–nay", "3.1 Trung Quốc (Haval)", "suv", (4.683, 1.886, 1.730), 2.738, 0.175, 0.365, ("#26589c", "#f4f3ee", "#1d2026", "#4b515c"), grille="param_jewel", lamps="sharp", wheel="alloy10", roof_rails=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P13, "car_omoda_c5", "Omoda C5", "Omoda (Chery)", "Trung Quốc", "2024–nay", "3.1 Trung Quốc (Omoda)", "suv", (4.400, 1.830, 1.588), 2.630, 0.190, 0.345, ("#f4f3ee", "#1d2026", "#b82424", "#4b515c"), grille="param_jewel", lamps="split_drl", wheel="sport", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P13, "car_jetour_dashing", "Jetour Dashing", "Jetour", "Trung Quốc", "2024–nay", "3.1 Trung Quốc (Jetour)", "suv", (4.590, 1.900, 1.685), 2.720, 0.175, 0.365, ("#4b515c", "#f4f3ee", "#1d2026"), grille="param_jewel", lamps="split_drl", wheel="sport", coupe_suv=True, doors=("fl", "fr", "rl", "rr"), trunk="hatch")
_car(P13, "car_foton_tunland", "Foton Tunland (Bán tải)", "Foton", "Trung Quốc", "2018–nay", "3.1 Trung Quốc (Foton)", "pickup", (5.340, 1.940, 1.870), 3.110, 0.220, 0.39, ("#26589c", "#f4f3ee", "#b82424"), ref="car_ranger", grille="ford_c", lamps="rect", wheel="offroad", side_step=True, doors=("fl", "fr", "rl", "rr"), trunk="tailgate")


# ===================================================================================================
# PACK 14: 3.1 Buýt điện VinFast + 3.2 Xe tải, xe đầu kéo, xe buýt, xe chuyên dụng (27 models)
# ===================================================================================================
P14 = "veh_14_heavy_bus_truck"
_heavy(P14, "bus_vinfast_eb6", "VinBus EB6 (Buýt điện 6m)", "VinFast", "Việt Nam", "2024–nay", "3.1 VinFast (Xe buýt điện)", "bus_city", (6.20, 2.20, 2.95), 3.30, 0.42, 4, ("#2d8e46", "#00a89c", "#f4f2ec"), ref="bus_vinbus_thaco", ev=True, v_drl=True, ac_pod=True, doors=("door_f",))
_heavy(P14, "bus_vinfast_eb8", "VinBus EB8 (Buýt điện 8m)", "VinFast", "Việt Nam", "2024–nay", "3.1 VinFast (Xe buýt điện)", "bus_city", (8.60, 2.35, 3.15), 4.30, 0.46, 4, ("#2d8e46", "#00a89c", "#f4f2ec"), ref="bus_vinbus_thaco", ev=True, v_drl=True, ac_pod=True, doors=("door_f", "door_m"))
_heavy(P14, "bus_vinfast_eb10", "VinBus EB10 (Buýt điện 10m)", "VinFast", "Việt Nam", "2021–nay", "3.1 VinFast (Xe buýt điện)", "bus_city", (10.80, 2.50, 3.25), 5.80, 0.50, 4, ("#2d8e46", "#00a89c", "#f4f2ec"), ref="bus_vinbus_thaco", ev=True, v_drl=True, ac_pod=True, doors=("door_f", "door_m"))
_heavy(P14, "bus_vinfast_eb12", "VinBus EB12 (Buýt điện 12m)", "VinFast", "Việt Nam", "Hiện đại", "3.1 VinFast (Xe buýt điện)", "bus_city", (12.00, 2.55, 3.30), 6.10, 0.50, 4, ("#2d8e46", "#00a89c", "#f4f2ec"), ref="bus_vinbus_thaco", ev=True, v_drl=True, ac_pod=True, doors=("door_f", "door_m"))
_heavy(P14, "bus_thaco_city", "Thaco City Bus (TB85CT / B95)", "Thaco Bus", "Việt Nam", "Hiện đại", "3.2 Thaco Bus", "bus_city", (9.50, 2.42, 3.18), 4.70, 0.48, 4, ("#1b4f8a", "#b92b27", "#2f7f8f", "#2d8e46"), ref="bus_vinbus_thaco", ac_pod=True, doors=("door_f", "door_m"))
_heavy(P14, "bus_thaco_mobihome", "Thaco Mobihome (Giường nằm 45 chỗ)", "Thaco Bus", "Việt Nam", "Hiện đại", "3.2 Thaco Bus (Xe khách)", "bus_coach", (12.18, 2.50, 3.70), 6.00, 0.52, 4, ("#c82d2d", "#1b4f8a", "#2d7e52", "#f4f3ee"), coach=True, doors=("door_f",))
_heavy(P14, "bus_mercedes_oh", "Mercedes-Benz Bus (OH1525 / MB800)", "Mercedes-Benz", "Đức / VN", "1995–nay", "3.1 / 3.2 Mercedes-Benz Bus", "bus_coach", (11.50, 2.50, 3.45), 5.60, 0.50, 4, ("#f4f3ee", "#1b4f8a", "#b92b27"), coach=True, doors=("door_f",))
_heavy(P14, "bus_hyundai_universe", "Hyundai Universe / County", "Hyundai", "Hàn Quốc", "2008–nay", "3.2 Hyundai Bus", "bus_coach", (12.05, 2.495, 3.56), 6.12, 0.52, 4, ("#f4f3ee", "#9a2228", "#204e8c"), coach=True, doors=("door_f",))
_heavy(P14, "bus_hino_rk", "Hino Bus (RK8 / AK8)", "Hino", "Nhật Bản", "Hiện đại", "3.1 / 3.2 Hino Bus", "bus_city", (10.50, 2.45, 3.20), 5.40, 0.50, 4, ("#1b4f8a", "#2d8e46", "#e8c42a"), ac_pod=True, doors=("door_f", "door_m"))
_heavy(P14, "bus_isuzu_samco", "Isuzu Bus (Samco Felix / City)", "Isuzu", "Nhật Bản / VN", "Hiện đại", "3.1 / 3.2 Isuzu Bus", "bus_city", (8.60, 2.34, 3.12), 4.17, 0.45, 4, ("#2f7f8f", "#1b4f8a", "#b92b27"), ac_pod=True, doors=("door_f", "door_m"))

_heavy(P14, "truck_hino_300", "Hino 300 Series (Thùng kín)", "Hino", "Nhật Bản", "Hiện đại", "3.2 Xe tải Hino", "truck_box", (6.10, 1.96, 2.86), 3.36, 0.40, 2, ("#f2f3f0", "#22559c", "#d6dce2"), ref="truck_hino_isuzu", body_type="box", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_hino_500", "Hino 500 Series (Tải trung / Nặng)", "Hino", "Nhật Bản", "Hiện đại", "3.2 Xe tải Hino", "truck_box", (8.40, 2.42, 3.35), 4.85, 0.48, 2, ("#f2f3f0", "#22559c", "#2d6a4e"), ref="truck_hino_isuzu", body_type="tarpaulin", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_isuzu_qkr", "Isuzu QKR (Thùng kín đô thị)", "Isuzu", "Nhật Bản", "Hiện đại", "3.2 Xe tải Isuzu", "truck_box", (5.88, 1.88, 2.75), 3.36, 0.38, 2, ("#f2f3f0", "#d6dce2", "#22559c"), ref="truck_hino_isuzu", body_type="box", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_isuzu_f_reefer", "Isuzu F-Series Xe đông lạnh", "Isuzu", "Nhật Bản", "Hiện đại", "3.2 Xe đông lạnh", "truck_box", (7.80, 2.38, 3.28), 4.50, 0.46, 2, ("#f4f5f6", "#26689c"), body_type="reefer", reefer_unit=True, doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_fuso_canter", "Mitsubishi Fuso Canter", "Mitsubishi Fuso", "Nhật Bản", "Hiện đại", "3.2 Mitsubishi Fuso", "truck_box", (6.05, 1.98, 2.82), 3.40, 0.39, 2, ("#f2f3f0", "#22559c", "#b82424"), body_type="box", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_hyundai_porter", "Hyundai Porter H150 (1.5 tấn)", "Hyundai", "Hàn Quốc", "Hiện đại", "3.2 Xe tải nhẹ Hyundai", "truck_box", (5.17, 1.74, 2.62), 2.64, 0.34, 2, ("#f2f3f0", "#22559c"), body_type="box", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_hyundai_mighty", "Hyundai New Mighty (Tải trung)", "Hyundai", "Hàn Quốc", "Hiện đại", "3.2 Xe tải Hyundai", "truck_box", (6.65, 2.10, 2.98), 3.73, 0.42, 2, ("#f2f3f0", "#22559c", "#2d6e58"), body_type="tarpaulin", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_kia_frontier", "Kia Frontier K200/K250", "Kia", "Hàn Quốc / VN", "Hiện đại", "3.2 Kia Frontier", "truck_box", (5.28, 1.78, 2.55), 2.81, 0.35, 2, ("#f2f3f0", "#22559c", "#2d6e46"), body_type="tarpaulin", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "van_iveco_daily", "Iveco Daily Plus (Minibus/Van)", "Iveco", "Ý", "Hiện đại", "3.2 Iveco", "bus_city", (6.08, 2.17, 2.75), 3.52, 0.38, 4, ("#f4f3ee", "#1d4a84", "#4b515c"), nose_cab=True, doors=("door_fl", "door_f"), trunk="barn")
_heavy(P14, "truck_thaco_ollin", "Thaco Ollin", "Thaco Truck", "Việt Nam", "Hiện đại", "3.2 Thaco Truck", "truck_box", (6.95, 2.12, 3.05), 3.80, 0.42, 2, ("#22559c", "#f2f3f0", "#2d6a46"), body_type="box", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_faw_flatbed", "FAW Xe tải mui bạt", "FAW", "Trung Quốc", "Hiện đại", "3.2 FAW", "truck_box", (8.80, 2.45, 3.45), 5.00, 0.48, 2, ("#26589c", "#f2f3f0", "#8e2428"), body_type="tarpaulin", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_foton_auman", "Foton Auman C160/C240", "Foton", "Trung Quốc", "Hiện đại", "3.2 Foton", "truck_box", (9.20, 2.48, 3.55), 5.20, 0.50, 2, ("#c82d2d", "#22559c", "#f2f3f0"), body_type="tarpaulin", doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_howo_container40", "Đầu kéo Howo Sitrak + Sơ-mi rơ-móc 40ft", "Howo / Sinotruk", "Trung Quốc", "Hiện đại", "3.2 Đầu kéo Container", "truck_container", (15.20, 2.50, 3.88), 3.60, 0.52, 2, ("#c8302a", "#26589c", "#e8e4da", "#2a5a44"), doors=("door_fl", "door_fr"), trunk="cargo_double")
_heavy(P14, "truck_howo_dump", "Howo 4 chân (Xe ben)", "Howo / Sinotruk", "Trung Quốc", "Hiện đại", "3.2 Xe ben nặng", "truck_dump", (8.90, 2.50, 3.35), 4.60, 0.52, 2, ("#2d7846", "#d46624", "#b82424", "#26589c"), doors=("door_fl", "door_fr"))
_heavy(P14, "truck_sinotruk_mixer", "Sinotruk Howo Xe bồn trộn bê tông", "Sinotruk / Howo", "Trung Quốc", "Hiện đại", "3.2 Xe bồn trộn bê tông", "truck_mixer", (9.10, 2.50, 3.72), 4.50, 0.52, 2, ("#f2f3f0", "#d46624", "#22559c", "#c82d2d"), doors=("door_fl", "door_fr"))
_heavy(P14, "truck_hino_garbage", "Hino Xe ép chở rác đô thị", "Hino", "Nhật Bản", "Hiện đại", "3.2 Xe ép rác", "truck_garbage", (6.80, 2.25, 2.88), 3.85, 0.44, 2, ("#2d8e46", "#d88a2a", "#f2f3f0"), doors=("door_fl", "door_fr"))
_heavy(P14, "truck_hyundai_crane", "Hyundai / Hino Xe cẩu tự hành", "Hyundai / Hino", "Hàn / Nhật", "Hiện đại", "3.2 Xe cẩu tự hành", "truck_crane", (8.20, 2.40, 3.25), 4.50, 0.46, 2, ("#e8b824", "#f2f3f0", "#22559c"), doors=("door_fl", "door_fr"))


from .oem_paints import paints_for, vn_law_for

# Build lookup maps & pack groupings
PACK_ORDER = []
PACKS = {}
BY_ID = {}
BRANDS = []
_seen_brands = set()

_EXACT_CAR_REFS = frozenset({
    "car_vinfast_vf3",
    "car_hyundai_i10",
    "car_toyota_vios",
    "car_mazda_3",
    "car_vinfast_vfe34",
    "car_toyota_fortuner",
    "car_vinfast_vf8",
    "car_mitsu_xpander",
    "car_ford_ranger",
})

# Exact dedicated 6-view turnaround sheets generated for Wave 2 (20) & Wave 3 (15).
# Kept mirrored with pipeline/devapi.py without importing pipeline so standalone Blender stays decoupled.
_EXACT_VEHICLE_REFS: dict[str, str] = {
    "moto_piaggio_liberty": "piaggio_liberty_bianco_innocenza_6view_1797514060484.jpg",
    "moto_vinfast_evo200": "vinfast_evo200_white_turnaround_1797514058872.jpg",
    "honda_dream_ii": "honda_dream_ii_6view_turnaround_1797514058832.jpg",
    "honda_lead": "honda_lead_125_orthographic_turnaround_1797514057858.jpg",
    "honda_winner": "honda_winner_x_150_6view_turnaround_v3_1797514136769.jpg",
    "yamaha_grande": "yamaha_grande_orthographic_turnaround_1797514060397.jpg",
    "car_vinfast_lux_a20": "vinfast_lux_a20_orthographic_turnaround_1797514188590.jpg",
    "car_vinfast_vf5": "vinfast_vf5_orthographic_turnaround_v2_1797514081733.jpg",
    "car_vinfast_vf9": "vinfast_vf9_orthographic_turnaround_1797514066797.jpg",
    "car_toyota_camry": "toyota_camry_attitude_black_6view_orthographic_1797514122138.jpg",
    "car_toyota_innova": "toyota_innova_blueprint_6view_1797514114446.jpg",
    "car_honda_crv": "honda_crv_blueprint_6view_1797514128964.jpg",
    "car_hyundai_accent": "hyundai_accent_atlas_white_turnaround_v2_1797514132412.jpg",
    "car_kia_morning": "kia_morning_turnaround_6view_tinted_1797514149327.jpg",
    "car_ford_transit": "ford_transit_white_orthographic_6view_clean_1797514151334.jpg",
    "bus_thaco_mobihome": "thaco_mobihome_turnaround_sheet_1797514118178.jpg",
    "bus_hyundai_universe": "hyundai_universe_atlas_white_turnaround_v2_1797514178128.jpg",
    "truck_kia_frontier": "kia_frontier_k200_k250_orthographic_6view_1797514129085.jpg",
    "truck_thaco_ollin": "thaco_ollin_6view_turnaround_1797514133642.jpg",
    "truck_howo_dump": "howo_8x4_blueprint_sheet_v2_1797514183396.jpg",
    "honda_airblade": "honda_air_blade_turnaround_6view_1797545203173.jpg",
    "honda_future": "honda_future_125_fi_turnaround_1797545205586.jpg",
    "honda_vario": "honda_vario_160_6view_turnaround_1797545204686.jpg",
    "honda_pcx": "honda_pcx_160_orthographic_6view_v2_1797545224267.jpg",
    "yamaha_nvx": "yamaha_nvx_155_vva_turnaround_v2_1797545228583.jpg",
    "car_mazda_cx5": "mazda_cx5_2024_6view_orthographic_1797545204835.jpg",
    "car_hyundai_tucson": "tucson_nx4_6view_orthographic_1797545204316.jpg",
    "car_hyundai_santafe": "hyundai_santa_fe_mx5_6view_turnaround_final_1797545242374.jpg",
    "car_kia_seltos": "kia_seltos_2024_orthographic_6view_1797545224566.jpg",
    "car_toyota_corolla_cross": "corolla_cross_2024_orthographic_6view_v3_1797545266997.jpg",
    "car_ford_everest": "ford_everest_titanium_6view_turnaround_v3_1797545254340.jpg",
    "car_mitsu_triton": "triton_2024_athlete_6view_turnaround_1797545221879.jpg",
    "bus_vinfast_eb12": "vinbus_eb12_orthographic_turnaround_v2_1797545244684.jpg",
    "truck_isuzu_qkr": "isuzu_qkr270_orthographic_turnaround_1797545225645.jpg",
    "car_la_dalat": "citroen_la_dalat_turnaround_v2_1797545252419.jpg",
}

for _sp in CATALOG:
    _paints = paints_for(_sp)
    _sp["paints"] = _paints
    _sp["colors"] = [_pt["hex"] for _pt in _paints]
    _law_cls, _law_sub = vn_law_for(_sp)
    _sp["vn_law_class"] = _law_cls
    _sp["vn_law_sub"] = _law_sub
    _exact_sheet = _EXACT_VEHICLE_REFS.get(_sp["id"])
    if _exact_sheet:
        _sp["ref_sheet"] = _exact_sheet
        _sp["ref_exact"] = True
    else:
        _has_explicit_ref = bool(_sp.get("ref_sheet"))
        if not _has_explicit_ref:
            _sp["ref_sheet"] = _REFS[_archetype_ref_key(_sp)]
        if _sp["category"] == "car":
            _sp["ref_exact"] = _sp["id"] in _EXACT_CAR_REFS
        elif _sp["id"] == "bus_thaco_city":
            _sp["ref_exact"] = False
        else:
            _sp["ref_exact"] = _has_explicit_ref
    assert isinstance(_sp["ref_sheet"], str) and _sp["ref_sheet"] and "/" not in _sp["ref_sheet"] and "\\" not in _sp["ref_sheet"], f"bad ref_sheet for {_sp['id']}"
    _p = _sp["pack"]
    if _p not in PACKS:
        PACKS[_p] = []
        PACK_ORDER.append(_p)
    PACKS[_p].append(_sp)
    BY_ID[_sp["id"]] = _sp
    if _sp["brand"] and _sp["brand"] not in _seen_brands:
        _seen_brands.add(_sp["brand"])
        BRANDS.append(_sp["brand"])


def by_id(vid):
    return BY_ID.get(vid)


def pack_of(vid):
    sp = BY_ID.get(vid)
    return sp["pack"] if sp else None
