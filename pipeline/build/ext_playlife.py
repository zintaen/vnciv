"""game/life.json: the role-play's interiors (C10) and seasonal activities (C11), phase X "playlife".

Each interior type and activity carries one short phrase quoted word for word from its Vietnamese Wikipedia article (the
build fails when the phrase is no longer in the downloaded text) and the article's URL. Positions: the landmark
registry's template (pagoda, dinh, market: the doors are found in the browser from game/landmarks.json), regions.json
(Nhà vườn Huế, Nhà sàn Mai Châu), the scene row of OSM "Bản sao nhà sàn" (Đà Nẵng), the articles' GeoData coordinates
(Bát Tràng; Hội An and Đầm Ô Loan for the basket boats) and the placed pottery villages of game/culture.json (OSM).
Dates are computed in the browser by core/clock.js (lunar calendar; the rice stage from living.json's crop calendar).
"""
from __future__ import annotations

import datetime as dt
import json
import urllib.parse

from ..fetch import RAW
from ..store import WEB, load_web
from .h3grid import to_map

SRC = "playlife_wikipedia_vi"
WIKI = "https://vi.wikipedia.org/wiki/"


def _text(name, source=SRC):
    return (RAW / source / name).read_text(encoding="utf-8")


def _quote(name, phrase, source=SRC):
    """The phrase must be in the article as downloaded (a rewritten article is noticed here)."""
    if phrase not in _text(name, source):
        raise ValueError(f"{name}: quote not found: {phrase!r}")
    return phrase


def _url(title):
    return WIKI + urllib.parse.quote(title.replace(" ", "_"))


def _geo(name):
    out = {}
    for p in json.loads(_text(name))["query"]["pages"]:
        c = (p.get("coordinates") or [None])[0]
        if c:
            x, y = to_map(c["lon"], c["lat"])
            out[p["title"]] = {"lon": round(c["lon"], 5), "lat": round(c["lat"], 5), "map": [round(float(x), 1), round(float(y), 1)]}
    return out


def build():
    regions = {r["id"]: r for r in load_web("regions.json")["items"]}
    culture = load_web("game/culture.json")
    lm = load_web("game/landmarks.json")["landmarks"]
    reg = lambda i: {"name": regions[i]["vi"], "name_en": regions[i]["en"], "map": [regions[i]["x"], regions[i]["y"]],
                     "url": regions[i]["source"]}
    replica = next(r for r in lm if r["id"].startswith("dn:ban-sao-nha-san"))
    bt = _geo("bat_trang_geo.json")["Bát Tràng"]
    thung = _geo("thung_places_geo.json")
    pottery = [{"name": "Làng gốm Bát Tràng", "map": bt["map"], "url": _url("Bát Tràng"), "src": SRC}]
    for c in culture["crafts"]:
        if c["kind"] == "gốm" and c.get("at"):
            pottery.append({"name": c["vi"], "map": [c["at"]["x"], c["at"]["y"]], "url": c["url"], "src": c["src"]})
    arch = "culture_wikipedia_vi"
    out = {
        "version": 1, "built": dt.date.today().isoformat(),
        "sources": [SRC, arch, "usda_ipad_cropcal", "osm_geo", "game_landmarks_wd"],
        "rules": {
            "interiors": "A door prompt shows at a landmark of the scene whose registry template (game/landmarks.json) is "
                         "pagoda or khmer (the main hall of a pagoda), dinh (a communal house) or market (a market hall), and at "
                         "the places listed under each other type. The inside is drawn in one style from the type's "
                         "article (illustrative: not that building's own plan or furnishings). In sacred halls the "
                         "player only walks, and the ambient sound is lowered.",
            "activities": "Trung thu: from 3 days before the 15th day of the 8th lunar month to the end of that day, "
                          "after 17:00 Vietnam time, near a market. Bánh chưng: the 7 days before mùng 1 Tết, near a "
                          "market. Rice: on a rice-paddy cell of the country layer while the month's stage (living.json "
                          "crop calendar, by region) is planting or harvest. Basket boat: within radius_m of a place "
                          "the Thuyền thúng article names, on water. Pottery: within radius_m of a pottery village. "
                          "The windows and steps are the game's own choice (illustrative); the dates are computed "
                          "(core/clock.js, Hồ Ngọc Đức's lunar calendar).",
        },
        "interiors": {
            "pagoda": {"templates": ["pagoda", "khmer"], "sacred": True, "url": _url("Chùa"),
                       "quote": _quote("Chùa.wiki", "được thờ ngay giữa chùa")},
            "dinh": {"templates": ["dinh"], "sacred": True, "url": _url("Đình"),
                     "quote": _quote("arch_Đình.wiki", "Trong đình, gian giữa có bàn thờ, thờ một vị thần của làng gọi là Thành hoàng", arch)},
            "market": {"templates": ["market"], "sacred": False, "url": _url("Chợ"),
                       "quote": _quote("Chợ.wiki", "mỗi khu vực lại có những dãy gồm nhiều [[gian hàng]] khác nhau").replace("[[", "").replace("]]", "")},
            "garden": {"places": [reg("hue_garden")], "sacred": False, "url": _url("Nhà vườn Huế"),
                       "quote": _quote("arch_Nhà_vườn_Huế.wiki", "nằm gọn trong những khu vườn được bố trí hài hòa", arch)},
            "stilt": {"places": [reg("mai_chau"), {"name": replica["name"], "name_en": replica["name_en"], "scene": "dn",
                                                   "x": replica["x"], "y": replica["y"], "url": "https://www.openstreetmap.org/" + replica["osm"]}],
                      "sacred": False, "url": _url("Nhà sàn"),
                      "quote": _quote("arch_Nhà_sàn.wiki", "một kiểu nhà được dựng trên các cột phía trên mặt đất hay mặt nước", arch)},
        },
        "activities": {
            "trungthu": {"kind": "festival", "lunar": [8, 15], "before": 3, "from_h": 17, "url": _url("Tết Trung thu"),
                         "quote": _quote("Tết_Trung_thu.wiki", "trẻ em thì đeo mặt nạ, rước đèn lồng")},
            "banhchung": {"kind": "festival", "before_tet": 7, "url": _url("Bánh chưng"),
                          "quote": _quote("Bánh_chưng.wiki", "Nguyên liệu làm bánh chưng gồm [[gạo nếp]], [[đậu xanh]], [[thịt lợn]], [[lá dong]]").replace("[[", "").replace("]]", "")},
            "rice": {"kind": "view", "cls": 2, "stages": ["plant", "harvest"], "src": "usda_ipad_cropcal"},
            "thung": {"kind": "view", "radius_m": 4000, "url": _url("Thuyền thúng"),
                      "places": [{"name": k, **v} for k, v in thung.items()],
                      "quote": _quote("Thuyền_thúng.wiki", "di chuyển bằng sức người với mái chèo")},
            "pottery": {"kind": "craft", "radius_m": 800, "places": pottery, "url": _url("Bát Tràng"),
                        "quote": _quote("Bát_Tràng.wiki", "Cả hai làng đều là làng nghề gốm truyền thống")},
        },
    }
    (WEB / "game/life.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    print(f"    life.json: {len(out['interiors'])} interiors, {len(out['activities'])} activities, {len(pottery)} pottery villages")
