"""Depth stream: speeds of the travel-time map ("Đi được bao xa / How far can I go") → web/data/travel.json.

Every speed is read from the downloaded legal text (nothing typed): Circular 38/2024/TT-BGTVT (Article 6 Tables 1-2,
Article 9) and, for "no motorbikes on expressways", Article 25(3) of Law 36/2024/QH15 (consolidated text 55/VBHN-VPQH).
The law is a PDF; extract its text once with
  uv run --with pypdf python -m pipeline.build.ext_depth_travel parse
which writes data/interim/depth/law36_2024.txt.
"""
from __future__ import annotations

import html
import re
import sys

from ..fetch import RAW, ROOT
from ..sources_depth import LAW36_URL, TT38_URL
from ..store import write_web

TT38 = RAW / "tt38_2024" / "tt38_2024_luatvietnam.html"
LAW_PDF = RAW / "law36_2024" / "55-vbhn-vpqh.pdf"
LAW_TXT = ROOT / "data" / "interim" / "depth" / "law36_2024.txt"  # derived from the raw PDF, not committed
BANDS = [30, 60, 120, 240]  # minutes


def text_of_html(p):
    t = html.unescape(re.sub(r"<[^>]+>", " ", p.read_text(encoding="utf-8", errors="ignore")))
    return re.sub(r"\s+", " ", t).replace("Đang theo dõi ", "")


def parse_law():
    import pypdf
    t = " ".join(pg.extract_text() or "" for pg in pypdf.PdfReader(LAW_PDF).pages)
    LAW_TXT.parent.mkdir(parents=True, exist_ok=True)
    LAW_TXT.write_text(re.sub(r"\s+", " ", t), encoding="utf-8")
    print(f"wrote {LAW_TXT}")


def grab(pat, text, what):
    m = re.search(pat, text)
    assert m, f"{what} not found in the source text"
    return m


def speeds():
    t = text_of_html(TT38)
    exp = grab(r"Tốc độ khai thác tối đa cho phép trên đường cao tốc là (\d+) km/h", t, "Art. 9(2)")
    t1 = grab(r"Các loại xe cơ giới, trừ các xe được quy định tại Điều 7 và Điều 8 Thông tư này (\d+) (\d+)", t, "Table 1")
    car = grab(r"Xe ô tô chở người đến 28 chỗ không kể chỗ của người lái xe \(trừ xe buýt\); ô tô tải có trọng tải "
               r"không lớn hơn 3,5 tấn (\d+) (\d+)", t, "Table 2, cars")
    moto = grab(r"xe mô tô; ô tô chuyên dùng \(trừ ô tô trộn vữa, ô tô trộn bê tông lưu động\) (\d+) (\d+)", t, "Table 2, motorcycles")
    law = LAW_TXT.read_text(encoding="utf-8")
    ban = grab(r"(3\. Xe máy chuyên dùng có tốc độ thiết kế nhỏ hơn tốc độ tối thiểu quy định đối với đường cao tốc, .{0,200}?"
               r"xe mô tô, xe gắn máy, .{0,120}?không được đi trên đường cao tốc)", law, "Law 36 Art. 25(3)").group(1)
    assert "Điều 26. Giao thông trong hầm" in law[law.find(ban):law.find(ban) + 600], "Art. 25(3) is not where expected"
    return {
        # [divided road / one-way 2+ lanes, two-way road] → the map uses the two-way figure (most national roads)
        "car": {"expressway": int(exp[1]), "national": int(car[2]), "local": int(t1[2])},
        "motorbike": {"expressway": None, "national": int(moto[2]), "local": int(t1[2])},
    }, {
        "expressway": exp[0], "local": t1[0], "car_national": car[0], "motorbike_national": moto[0], "no_motorbike": ban,
    }


def build():
    sp, quotes = speeds()
    out = {
        "version": 1,
        "sources": ["tt38_2024", "law36_2024", "osm_roads"],
        "bands": BANDS,
        "speeds": sp,
        "quotes": quotes,
        "links": {"tt38_2024": TT38_URL, "law36_2024": LAW36_URL},
        "rules": {
            "graph": "Hex graph: from a hex you can move to each of its 6 neighbours. Along an infrastructure.json road "
                     "link (OpenStreetMap) the step goes at that road class's speed: expressway (class 0) or national "
                     "road (class 1); between any two neighbouring land hexes of Vietnam it goes at the 'local' speed. "
                     "A step is the distance between hex centres (about 8.7 km). Foreign land is not crossed; water only "
                     "along a road link (a bridge). Shortest times by Dijkstra's algorithm.",
            "speeds": "Legal maximum speeds of Circular 38/2024/TT-BGTVT (in force 1 January 2025): expressway = Article "
                      "9(2), the general expressway maximum (each expressway's signed limit may be lower); national road "
                      "= Table 2 (outside populated areas), the two-way road column, for cars up to 28 seats and for "
                      "motorcycles; local = Table 1 (inside populated areas), two-way road. Motorbikes do not use "
                      "expressways (Law 36/2024/QH15, Article 25(3)).",
            "caveat": "An optimistic estimate: driving at the legal maximum the whole way, with no traffic, stops, "
                      "ferries, towns, mountain bends or lower signed limits, and straight hex-to-hex steps off the main "
                      "roads. Real trips take longer.",
        },
    }
    write_web("travel.json", out)
    print(f"    speeds {sp}")


if __name__ == "__main__" and sys.argv[1:] == ["parse"]:
    parse_law()
