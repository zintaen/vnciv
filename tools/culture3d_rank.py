"""Rank the culture3d models (iconic objects and small structures of the role-play kit) by a published rule.

    python3 tools/culture3d_rank.py            # prints the ranked table (Markdown) used in web/assets/game/ASSETS.md

Rule: an item's score = 3 x drawn (1 when the game already draws the asset id today: world.js and its
systems, ride.js, vehicles_v.js, street/mix.js) + 2 x seen (1 when the sim spawns it or every street / village / water scene shows it: vehmix.json
shares, transit.json modes, livelihood.json kits) + log2(1 + hits), hits = the number of records in
web/data/game/culture.json, regions.json, livelihood.json, transit.json and vehmix.json whose text contains one of
the item's Vietnamese keywords (case-insensitive). Ties keep the list order. Models are made in rank order."""
import json
import math
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ["web/data/game/culture.json", "web/data/regions.json", "web/data/livelihood.json", "web/data/transit.json",
        "web/data/vehmix.json"]
CODE = ["web/js/ext/game/world.js", "web/js/ext/game/ride.js", "web/js/ext/game/vehicles_v.js",
        "web/js/ext/street/mix.js"] + sorted(str(p.relative_to(ROOT)) for p in (ROOT / "web/js/ext/game/systems").glob("*.js"))  # (world.js's systems)
# the kit ids an item replaces (when not its own id); veh_<id> is drawn when world.js lists "<id>" in VEH
KIT = {"pho_stall": ["stools_set", "stool_plastic"], "xe_banh_mi": ["stall_cart"], "market_stall": ["stall_cart"],
       "train_se": [], "metro_car": [], "co": [], "quat": [], "cay_da": ["banyan_landmark"]}
KIT.update({k: [k, k.removeprefix("veh_")] for k in ("veh_underbone", "veh_scooter", "veh_xeom", "veh_xichlo", "veh_bagac",
                                                     "veh_xebo", "veh_congnong", "veh_bus", "veh_taxi")})
# id, what, keywords, seen (sim / every scene)
ITEMS = [
    ("veh_underbone", "xe số (Cub/Dream-style underbone)", ["xe máy", "xe số", "motorbikes", "motorbike"], 1),
    ("veh_scooter", "xe tay ga", ["xe máy", "tay ga", "motorbikes"], 1),
    ("veh_xeom", "xe ôm", ["xe ôm", "xeom"], 1),
    ("veh_xichlo", "xích lô", ["xích lô"], 1),
    ("veh_bagac", "xe ba gác", ["ba gác", "bagac"], 1),
    ("veh_xebo", "xe bò", ["xe bò", "xebo"], 1),
    ("veh_congnong", "xe công nông", ["công nông", "congnong"], 1),
    ("veh_bus", "xe buýt", ["xe buýt", "buýt"], 1),
    ("veh_taxi", "taxi", ["taxi"], 1),
    ("train_se", "tàu Thống Nhất (SE) car", ["tàu hỏa", "tàu hoả", "đường sắt", "rail"], 1),
    ("metro_car", "metro car", ["metro", "đường sắt đô thị"], 1),
    ("cable_gondola", "cable-car gondola", ["cáp treo"], 1),
    ("boat_thung", "thuyền thúng", ["thuyền thúng", "thúng"], 1),
    ("boat_ghe", "ghe chợ nổi", ["chợ nổi", "ghe"], 1),
    ("boat_sampan", "xuồng / sampan", ["xuồng", "đò", "sampan"], 1),
    ("boat_pha", "phà", ["phà", "ferry"], 1),
    ("boat_trawler", "tàu cá with squid lights", ["tàu cá", "đánh cá", "câu mực", "fishing"], 1),
    ("boat_junk", "Hạ Long junk (tàu du lịch buồm nâu)", ["hạ long", "du thuyền"], 0),
    ("ganh_hang_rong", "gánh hàng rong (đòn gánh + quang + thúng)", ["gánh", "hàng rong", "quang gánh", "bán rong"], 1),
    ("xe_banh_mi", "xe bánh mì", ["bánh mì"], 1),
    ("pho_stall", "phở stall with plastic stools", ["phở", "bún", "hủ tiếu", "quán"], 1),
    ("tra_da", "trà đá corner", ["trà đá", "chè", "trà"], 1),
    ("market_stall", "market stall (sạp chợ)", ["chợ", "sạp", "market"], 1),
    ("non_la", "nón lá", ["nón lá", "nón"], 1),
    ("quat", "quạt (hand fan)", ["quạt"], 0),
    ("long_den", "lồng đèn Trung thu", ["trung thu", "lồng đèn", "đèn lồng"], 0),
    ("cay_quat", "cây quất Tết", ["quất", "kumquat"], 0),
    ("cay_dao", "cành / cây đào Tết", ["hoa đào", "cành đào", "peach"], 0),
    ("ban_tho", "bàn thờ gia tiên", ["bàn thờ", "thờ", "gia tiên"], 0),
    ("cau_doi", "câu đối", ["câu đối"], 0),
    ("co", "cờ (flag on a pole)", ["cờ", "flag"], 1),
    ("hang_rao_tre", "hàng rào tre", ["hàng rào", "rào tre", "lũy tre", "luỹ tre", "bamboo"], 1),
    ("gieng_lang", "giếng làng", ["giếng"], 1),
    ("cay_da", "cây đa", ["cây đa", "banyan"], 1),
    ("cong_lang", "cổng làng", ["cổng làng", "cổng"], 1),
    ("ben_nuoc", "bến nước", ["bến", "bến nước", "bến đò"], 1),
    ("chum_vai", "chum / vại", ["chum", "vại", "nước mắm", "jar_row"], 1),
    ("rom_ra", "đống rơm", ["rơm"], 1),
    ("lua_phoi", "lúa phơi", ["phơi lúa", "lúa", "rice"], 1),
    ("sign_street", "street-name plate (QCVN 41)", ["tên đường", "street"], 1),
    ("sign_qcvn", "QCVN 41 sign posts", ["biển báo", "qcvn", "sign"], 1),
]


def main():
    texts = []
    for f in DATA:
        def walk(o):
            if isinstance(o, dict):
                if any(not isinstance(v, (dict, list)) for v in o.values()):
                    texts.append(json.dumps(o, ensure_ascii=False).lower())
                for v in o.values():
                    if isinstance(v, (dict, list)):
                        walk(v)
            elif isinstance(o, list):
                for v in o:
                    walk(v)
        walk(json.loads((ROOT / f).read_text()))
    code = "".join((ROOT / f).read_text() for f in CODE)
    rows = []
    for i, (aid, what, kws, seen) in enumerate(ITEMS):
        pat = re.compile("|".join(rf"(?<!\w){re.escape(k)}(?!\w)" for k in kws))
        hits = sum(1 for t in texts if pat.search(t))
        drawn = 1 if any(f'"{k}"' in code for k in KIT.get(aid, [aid])) else 0
        rows.append((3 * drawn + 2 * seen + math.log2(1 + hits), -i, aid, what, drawn, seen, hits))
    rows.sort(reverse=True)
    print("| rank | id | what | drawn | seen | hits | score |\n|---|---|---|---|---|---|---|")
    for r, (s, _, aid, what, d, se, h) in enumerate(rows, 1):
        print(f"| {r} | `{aid}` | {what} | {d} | {se} | {h} | {s:.1f} |")


if __name__ == "__main__":
    main()
