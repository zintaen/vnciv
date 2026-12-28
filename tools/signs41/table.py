"""The table of every road sign of QCVN 41:2024/BGTVT -> web/data/signs/qcvn41.json and faces-<group>.json.gz.

    python tools/signs41/table.py list.json faces.json z.json   # the extraction's work files

Names, pages and sizes come from the gazette (list.json, zsize.json: read by the scripts beside this one); what a sign orders
or forbids is written here by hand from appendices B-F, each with its page. Vehicles read `rule`; people read `name`.
A rule: act (ban | must | end | lane | zone | endzone | warn | yield | stop | priority | endpriority | place | info), what,
who (WHO), val (the field that holds the value), dir, until (UNTIL). `page` counts the 425 pages of the five parts in order.
"""
import gzip
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "web/data/signs"
SOURCE = {
    "edition": "QCVN 41:2024/BGTVT", "issued": "Thông tư 51/2024/TT-BGTVT ngày 15/11/2024", "in_force": "2025-01-01",
    "gazette": "Công báo số 1359 đến 1368 ngày 19/12/2024 (năm phần, 425 trang)", "url": "https://congbao.chinhphu.vn/",
    "pages": "page đếm liền 425 trang của năm phần: [tên và danh mục, ý nghĩa và hình màu xám, hình vẽ chế tạo ở Phụ lục M]",
    "next": "QCVN 41:2026/BXD đang là dự thảo, không dùng; khi ban hành thì đổi bảng này",
}
WHO = {
    "motor": "xe cơ giới", "nonmotor": "xe thô sơ", "car": "xe ô tô", "smallcar": "xe ô tô con", "truck": "xe ô tô tải", "bus": "xe ô tô khách",
    "citybus": "xe buýt", "taxi": "xe taxi", "moto": "xe máy", "moped": "xe gắn máy", "trike": "xe ba bánh có động cơ", "cyclo": "xích lô, xe lôi đạp",
    "bike": "xe đạp", "cargobike": "xe đạp thồ", "handcart": "xe người kéo, đẩy", "animal": "vật nuôi thồ, kéo xe", "tractor": "máy kéo", "special": "xe máy chuyên dùng",
    "trailer": "xe kéo rơ-moóc", "semi": "xe sơ-mi rơ-moóc", "danger": "xe chở hàng nguy hiểm", "farm": "xe công nông", "ped": "người đi bộ",
    "goods4": "xe chở hàng bốn bánh gắn động cơ", "people4": "xe chở người bốn bánh gắn động cơ",
}
UNTIL = {
    "here": "tại nơi đặt biển", "road": "cả đoạn đường, không có biển hết (khoản 26.3)", "junction": "đến nơi đường giao nhau kế tiếp hoặc biển hết (khoản 26.8)",
    "next": "tại nơi đường giao nhau hay chỗ mở dải phân cách kế tiếp", "plate": "hết khoảng cách ghi ở biển S.501 hoặc đến DP.135 (khoản 26.5)", "end": "đến biển hết tương ứng",
}
# the size of 1 z in millimetres: [expressway or dual out of town, ordinary, narrow, urban]. Table 2 of article 12: prohibition, mandatory and warning
# signs x 2 on an expressway, 1.8 on a dual road out of town, 1.25 on an ordinary road, 1 in a town; guide signs 2, 1.5 and 1. (M, R: 126 and 90 are the dual road's.)
ZMM = {"M": [140, 87.5, 87.5, 70], "X": [90, 62.5, None, 50], "R": [100, 62.5, 62.5, 50], "I": [100, 75, None, 50], "D": [80, 60, None, 40], "S": [90, 62.5, None, 50], "E": [10, 10, 10, 10]}  # (E: appendix P gives expressway signs in cm)
COLOURS = {"red": "#c8102e", "blue": "#0052a5", "yellow": "#ffd200", "black": "#111111", "white": "#ffffff", "orange": "#f08a1d", "darkblue": "#0b2a5b", "green": "#1a9a4b", "brown": "#6b4423"}
ALL = ["motor", "nonmotor"]
CAR3 = ["car", "trike"]
R = {}


def rule(codes, act, what=None, who=None, page=None, **k):
    for c in codes.split():
        R.setdefault(c, []).append({"act": act, **({"what": what} if what else {}), **({"who": who} if who else {}), **k, **({"page": page} if page else {})})


# --- B: what is forbidden ------------------------------------------------------------------------------------------------
rule("P.101", "ban", "enter", ALL, 88, until="road", both=True)
rule("P.102", "ban", "enter", ALL, 88, until="road")
rule("P.103a", "ban", "enter", CAR3, 89, until="road")
rule("P.103b", "ban", "right", CAR3, 89, until="next")
rule("P.103c", "ban", "left", CAR3, 89, until="next")
for _c, _w, _p in (("P.104", ["moto"], 89), ("P.105", ["car", "trike", "moto"], 89), ("P.106a", ["truck", "tractor", "special"], 90), ("P.106c", ["danger"], 90),
                   ("P.107", ["bus", "truck", "tractor", "special"], 90), ("P.107a", ["bus"], 90), ("P.107b", ["taxi"], 91), ("P.108", ["trailer"], 91), ("P.108a", ["semi", "trailer"], 91),
                   ("P.109", ["tractor"], 92), ("P.110a", ["bike"], 92), ("P.110b", ["cargobike"], 92), ("P.111a", ["moped"], 92), ("P.111b", ["trike"], 92), ("P.111c", ["trike"], 92),
                   ("P.111d", ["cyclo"], 92), ("P.112", ["ped"], 93), ("P.113", ["handcart"], 93), ("P.114", ["animal"], 93), ("P.140", ["farm"], 108)):
    rule(_c, "ban", "enter", _w, _p, until="road")
rule("P.106b", "ban", "enter", ["truck", "tractor", "special"], 90, until="road", over="weight", unit="t", of="payload")
for _c, _v, _u, _w, _p in (("P.115", "gross", "t", ALL, 93), ("P.116", "axle", "t", ALL, 94), ("P.117", "height", "m", ALL, 94), ("P.118", "width", "m", ALL, 96),
                           ("P.119", "length", "m", ALL, 96), ("P.120", "length", "m", ["trailer", "semi"], 97)):
    rule(_c, "ban", "enter", _w, _p, until="road", over={"gross": "weight", "axle": "weight"}.get(_v, _v), unit=_u, of=_v, priority_too=True)
rule("P.121", "must", "gap_min", ["car"], 97, val="distance", unit="m", until="plate", priority_too=True)
rule("P.123a", "ban", "left", ALL, 98, until="here")
rule("P.123b", "ban", "right", ALL, 98, until="here")
rule("P.124a", "ban", "uturn", ALL, 98, until="next")
rule("P.124b", "ban", "uturn", CAR3, 98, until="next")
rule("P.124c", "ban", ["left", "uturn"], ALL, 98, until="next")
rule("P.124d", "ban", ["right", "uturn"], ALL, 98, until="next")
rule("P.124e", "ban", ["left", "uturn"], ["car"], 98, until="next")
rule("P.124f", "ban", ["right", "uturn"], ["car"], 98, until="next")
rule("P.125", "ban", "overtake", ["motor"], 99, until="junction", but=["moto", "moped"], priority_too=True)
rule("P.126", "ban", "overtake", ["truck"], 99, until="junction", over_t=3.5, but=["moto", "moped"], priority_too=True)
rule("P.127", "ban", "faster", ["motor"], 100, val="speed", unit="km/h", until="junction")
rule("P.127a", "ban", "faster", ["motor"], 102, val="speed", unit="km/h", hours="hours", until="R.421")
rule("P.127b P.127c", "ban", "faster", ["motor"], 102, val="speed1..", unit="km/h", per="lane", until="junction")
rule("P.128", "ban", "horn", ["motor"], 104, until="plate")
rule("P.129", "must", "stop_check", ["motor"], 104, until="here")
rule("P.130", "ban", ["stop", "park"], ["motor"], 105, until="junction", side=True)
rule("P.131a", "ban", "park", ["motor"], 105, until="junction", side=True)
rule("P.131b", "ban", "park", ["motor"], 105, until="junction", side=True, days="odd")
rule("P.131c", "ban", "park", ["motor"], 105, until="junction", side=True, days="even")
rule("P.132", "yield", "oncoming", ALL, 106, until="here", priority_too=True)
rule("P.136", "ban", "straight", ALL, 107, until="next")
rule("P.137", "ban", ["left", "right"], ALL, 107, until="next")
rule("P.138", "ban", ["straight", "left"], ALL, 108, until="next")
rule("P.139", "ban", ["straight", "right"], ALL, 108, until="next")
rule("DP.127 DP.127a DP.127b DP.127c", "end", ["P.127b", "P.127c"], None, 103)
rule("DP.133", "end", ["P.125", "P.126"], None, 106)
rule("DP.134", "end", ["P.127"], None, 107)
rule("DP.135", "end", ["P.121", "P.125", "P.126", "P.127", "P.127a", "P.127b", "P.127c", "P.128", "P.130", "P.131a", "P.131b", "P.131c", "R.307"], None, 107)
# --- D: what must be done ------------------------------------------------------------------------------------------------
rule("R.122", "stop", None, ALL, 127, until="here", priority_too=True, then="đi khi có tín hiệu cho phép hoặc khi không còn nguy cơ mất an toàn; nhường xe trên đường ưu tiên")
for _c, _d in (("a", ["straight"]), ("b", ["right"]), ("c", ["left"]), ("d", ["right"]), ("e", ["left"]), ("f", ["straight", "right"]), ("g", ["straight", "left", "uturn"]), ("h", ["left", "right", "uturn"])):
    rule("R.301" + _c, "must", "go", ALL, 128, dir=_d, until="junction" if _c == "a" else "next")
rule("R.302a", "must", "pass", ALL, 129, dir=["right"], until="here")
rule("R.302b", "must", "pass", ALL, 129, dir=["left"], until="here")
rule("R.302c", "must", "pass", ALL, 129, dir=["left", "right"], until="here")
rule("R.303", "must", "roundabout", ALL, 130, dir=["anticlockwise"], until="next")
rule("R.304", "must", "only", ["nonmotor", "ped"], 130, until="road", priority_too=True)
rule("R.305", "must", "only", ["ped", "bike"], 130, until="road", priority_too=True)
rule("R.306", "must", "slower_not", ["motor"], 131, val="speed", unit="km/h", until="end")
rule("R.307", "end", ["R.306"], None, 131)
rule("R.308a R.308b", "info", "flyover", None, 132)
rule("R.309", "must", "horn", ["motor"], 132, until="here")
for _c, _d in (("a", ["left"]), ("b", ["straight"]), ("c", ["right"])):
    rule("R.310" + _c, "must", "go", ["danger"], 132, dir=_d, until="next")
ONLY = {"a": ["car"], "b": ["car", "moto"], "c": ["citybus"], "d": ["smallcar"], "e": ["moto"], "f": ["moto", "moped", "bike", "nonmotor"], "g": ["goods4"], "h": ["people4"], "k": ["goods4", "people4"]}
for _c, _w in ONLY.items():
    rule("R.403" + _c, "must", "only", _w, 133, until="R.404" + _c)
    rule("R.404" + _c, "end", ["R.403" + _c], None, 134)
rule("R.411", "lane", "go", ALL, 136, per="lane", with_marking="9.3", until="next")
LANE = {"a": ["bus", "citybus"], "b": ["smallcar"], "c": ["truck"], "d": ["moto", "moped"], "e": ["citybus"], "f": ["car"], "g": ["moto", "moped", "bike", "nonmotor"], "h": ["bike", "nonmotor"]}
for (_c, _w), _e in zip(LANE.items(), "ijklmnop"):
    # the lane is closed to the others; the bus lane is open to them where its line is dashed (p. 136-137); lanes may be changed near a junction
    rule("R.412" + _c, "lane", "only", _w, 137, until="R.412" + _e, **({"open_if_dashed": True} if _c == "e" else {}))
    rule("R.412" + _e, "end", ["R.412" + _c], None, 138)
rule("R.415 R.415a", "lane", "only", None, 139, per="lane", until="R.415b")
rule("R.415b", "end", ["R.415a"], None, 140)
rule("R.420", "zone", "built_up", ALL, 140, until="R.421")
rule("R.421", "endzone", "built_up", None, 141)
for _a, _w, _k in (("a", "park", {}), ("b", "park", {"hours": "hours"}), ("d", "faster", {"val": "speed", "unit": "km/h"})):
    rule("R.E,9" + _a, "ban", _w, ["motor"], 142, area=True, until="R.E,10" + _a, **_k)
rule("R.E,9c", "place", "park", None, 142, area=True, until="R.E,10c")
for _a in "abcd":
    rule("R.E,10" + _a, "end", ["R.E,9" + _a], None, 143)
rule("R.E,11a", "zone", "tunnel", ALL, 143, until="R.E,11b")
rule("R.E,11b", "endzone", "tunnel", None, 143)
# --- C: warnings: slow down as needed, look, be ready (Art. 27); W.208 also orders ---------------------------------------------
rule("W.208", "yield", "main_road", ALL, 113, until="next")
WARN = "W.201 bend W.202 bends W.203 narrows W.204 two_way W.205 junction W.206 roundabout W.207 side_road W.209 lights W.210 rail_gate W.211 rail_open W.212 narrow_bridge W.213 weak_bridge W.214 moving_bridge W.215 drop W.216 ford W.217 ferry W.218 low_passage W.219 downhill W.220 uphill W.221a bumps W.221b hump W.222 slippery W.223 cliff W.224 crossing W.225 children W.226 bike_crossing W.227 works W.228 rockfall W.229 aircraft W.230 cattle W.231 wildlife W.232 crosswind W.233 other W.234 two_way_junction W.235 dual W.236 dual_ends W.237 humpback W.238 motorway W.239a cable W.239b clearance W.240 tunnel W.241 queue W.242 rail W.243 rail W.244 accidents W.245 slow W.246 obstacle W.247 parked".split()
WARN = dict(zip(WARN[::2], WARN[1::2]))
# --- E: places and priority --------------------------------------------------------------------------------------------------
rule("I.401", "priority", "main_road", ALL, 144, until="I.402")
rule("I.402", "endpriority", "main_road", None, 144)
rule("I.405a I.405b I.405c", "info", "dead_end", None, 145)
rule("I.406", "priority", "narrow", ["motor"], 145, until="here", but_yield="xe ngược chiều đã vào đoạn hẹp")
rule("I.407a", "must", "one_way", ALL, 146, dir=["straight"], until="W.204")
rule("I.407b", "must", "one_way", ALL, 146, dir=["right"], until="W.204")
rule("I.407c", "must", "one_way", ALL, 146, dir=["left"], until="W.204")
rule("I.408", "place", "park", None, 146, until="next", stops_before_m=10)
rule("I.408a", "place", "park", None, 146, on="kerb", until="next")
rule("I.409", "place", "uturn", None, 147, until="here")
rule("I.410", "place", "uturn", None, 147, until="here")
rule("I.413a I.413b I.413c", "info", "bus_contraflow_lane", None, 148)
rule("I.423a I.423b", "yield", "pedestrian", ALL, 152, until="here", walker_faces="carriageway")
rule("I.424a I.424b I.424c I.424d", "place", "ped_way", None, 152)
rule("I.434a", "place", "bus_stop", ["citybus"], 157, until="here")
rule("I.446", "place", "park", ["disabled"], 164, until="here")
# --- F: plates that change the sign above them --------------------------------------------------------------------------------------
rule("S.501", "info", "length", None, 166, val="distance", unit="m", modifies="until")
rule("S.502", "info", "ahead", None, 166, val="distance", unit="m", modifies="from")
for _c, _d in (("a", "right"), ("b", "both"), ("c", "left"), ("d", "ends"), ("e", "both"), ("f", "begins")):
    rule("S.503" + _c, "info", "direction", None, 166, dir=[_d], modifies="until")
for _c, _d in (("a", "left"), ("b", "both"), ("c", "right")):
    rule("S.H,3" + _c, "info", "direction", None, 167, dir=[_d], val="distance", unit="m", modifies="until")
rule("S.504", "info", "lane", None, 167, modifies="lane")
rule("S.505a", "info", "vehicle", None, 167, modifies="who")
rule("S.505b S.505c", "info", "bridge_load", None, 168, modifies="over")
rule("S.506a S.506b", "info", "main_road_direction", None, 169, modifies="dir")
rule("S.508a S.508b", "info", "hours", None, 170, val="hours", modifies="hours")
rule("S.H,6", "info", "except", None, 172, modifies="who")

GROUPS = {"P": "Biển báo cấm", "W": "Biển báo nguy hiểm và cảnh báo", "R": "Biển hiệu lệnh", "I": "Biển chỉ dẫn", "S": "Biển phụ, biển viết bằng chữ", "IE": "Biển trên đường cao tốc", "K": "Cột kilômét, cọc H, cọc tiêu"}
NAMES = {  # where chapter 3's list and the appendix that explains the sign disagree, the appendix and its picture decide
    "P.103b": ("Cấm xe ô tô rẽ phải", "danh mục ở trang 23 in là rẽ trái; Phụ lục B (trang 89) và hình vẽ là rẽ phải"),
    "P.103c": ("Cấm xe ô tô rẽ trái", "danh mục ở trang 23 in là rẽ phải; Phụ lục B (trang 89) và hình vẽ là rẽ trái"),
    "W.245a": ("Đi chậm", None),
    "W.245b": ("Đi chậm, có chữ tiếng Anh", "bắt buộc dùng trên tuyến đường đối ngoại (trang 125)"),
}
NOTES = {
    "P.124a2": "cùng mã P.124a: hai hình, chiều mũi tên theo chiều cấm quay đầu (trang 98)", "P.124b2": "cùng mã P.124b: hai hình, chiều mũi tên theo chiều cấm quay đầu (trang 98)",
    "I.444i": "trang 340 in 35 z cho đoạn không hết biển; theo tỉ lệ hình là 37,5 z; mã in nhầm thành I.444l", "I.444j": "trang 341 in 35 z",
    "I.448b": "Phụ lục M in 300 m cho cả ba hình; Phụ lục E là 2 km, 1 km, 500 m", "I.448c": "Phụ lục M in 300 m cho cả ba hình; Phụ lục E là 2 km, 1 km, 500 m",
    "I.448d": "Phụ lục M in 300 m cho cả ba hình; Phụ lục E là 2 km, 1 km, 500 m",
    **{f"IE.{q}": "bảng ở Phụ lục P ghi chữ gt2, hình vẽ in chữ hẹp như gt1: theo bảng" for q in ("455a", "455b", "456a", "456b", "456c", "458", "459a", "459b")},
    "IE.452": "Phụ lục P: bảng ghi biển tốc độ Ø100, kích thước trên hình là 120: theo hình", "IE.454": "ô LỐI RA cao 100 như hình; hình rời ở trang 377 ghi 120",
    "IE.460a": "kích thước theo Hình I.3 (Phụ lục I)", "IE.460b": "kích thước theo Hình I.3 (Phụ lục I)", "IE.460c": "kích thước theo Hình I.3 (Phụ lục I)",
    "DP.127b": "Phụ lục M: rộng 34 z, cao 36 z", "R.412x": "hình ghép ví dụ trong văn bản, Phụ lục M không vẽ", "R.412y": "hình ghép ví dụ trong văn bản, Phụ lục M không vẽ",
}
# how each colour is known: "chữ" (wording of the standard), "độ xám" (grey level of the gazette's picture beside a colour that is
# known), "chọn" (chosen). The shade itself is always chosen: the standard names colours, not values.
ORIGIN = {"P": "chữ: viền đỏ, nền trắng, hình đen (trang 13)", "DP": "độ xám: viền xanh", "W": "chữ: viền đỏ, nền vàng, hình đen (trang 14)", "R": "chữ: nền xanh lam, hình trắng (trang 13, 31)",
          "I": "chữ: nền xanh lam, hình và chữ trắng (trang 14, 34)", "S": "chữ: nền trắng, hình và chữ đen (trang 37)",
          "IE": "chữ: bảng màu của từng biển (trang 42 đến 45, 366 đến 425)", "K": "chữ: Phụ lục I và Điều 53, 56 (trang 69 đến 74, 221 đến 226)"}
# what stands by the road and is no sign: name, page of the text, page of the drawing, note
POSTS = {
    **{f"KM.1{a}": (f"Cột kilômét dạng cột thấp, {r}", 76, 223, "phần đế cao 40 cm chôn trong đất; hình trong Phụ lục không vẽ mặt đất") for a, r in zip("abcd", ("quốc lộ", "đường tỉnh", "đường huyện", "đường chuyên dùng"))},
    **{f"KM.2{a}": (f"Cột kilômét dạng cột cao, {r}", 76, 223, "mép dưới cách mặt đất 1,2 m trên hai ống Ø60") for a, r in zip("abcd", ("quốc lộ", "đường tỉnh", "đường huyện", "đường chuyên dùng"))},
    **{f"KM.3{a}": (f"Cột kilômét dạng tấm chữ nhật, {n} chữ số", 76, 224, "nền xanh lam cho đường không phải cao tốc; phần chữ ở trang 222 ghi rộng 35, cao 70, 100, 130 cm, bảng của Hình I.3 ghi rộng 30, cao 60 cm: theo Hình I.3; hai và ba chữ số cao 94 và 128 cm, là tổng các đoạn của hình") for a, n in zip("abc", ("một", "hai", "ba"))},
    "H.1": ("Cọc H dạng cột", 78, 226, None), "H.2": ("Cọc H dạng tấm", 78, 226, "các đoạn ghi trên hình cộng lại là 50 cm, số tổng in là 60 cm: theo các đoạn"),
    "MLG": ("Cọc mốc lộ giới", 78, 225, "hai mặt bên ghi số hiệu đường và lý trình"), "CT": ("Cọc tiêu", 70, 70, "cạnh 12 cm, cao 70 cm; ở đầu và cuối đường cong có thể thấp dần đến 40 cm"),
    "H.34b1": ("Tiêu phản quang ngược chiều, mũi tên phải", 73, 73, None), "H.34b2": ("Tiêu phản quang ngược chiều, mũi tên trái", 73, 73, None),
}
ORIGIN1 = {"P.106c": "độ xám: ô màu cam", "R.310a": "độ xám: ô màu cam", "R.310b": "độ xám: ô màu cam", "R.310c": "độ xám: ô màu cam", "P.107b": "chọn: ô vàng sau chữ TAXI", "I.442": "chọn: tam giác vàng",
           "I.443": "chọn: tam giác vàng", "I.449": "chữ: nền xanh đậm, chữ trắng (trang 165)", "W.208": "chữ: nền vàng theo nhóm (trang 14)", "W.209": "độ xám: ba đèn đỏ, vàng, xanh",
           "R.122": "độ xám: nền đỏ, chữ trắng", "S.510a": "chữ: nền đỏ, chữ và viền trắng (trang 170)", "S.510b": "chữ: nền đỏ, chữ và viền trắng, hình đen (trang 170)",
           "S.507": "độ xám: nền đỏ, mũi tên trắng", "S.509a": "chữ: nền xanh, chữ trắng (trang 38)", "S.509b": "độ xám: nền xanh, chữ trắng", "I.416": "chọn: nền vàng, hình đen", "I.401": "độ xám: ô vàng, viền đen",
           "I.402": "độ xám: ô vàng, viền đen", "DP.127c": "độ xám: vạch đỏ", **{f"R.404{a}": "chữ: vạch chéo đỏ (trang 31, 135)" for a in "abcdefghk"}}
COLKEY = {"I.449": {"black": "darkblue"}, "W.209": {"tint": "green"}}


def zclass(c):
    if c.startswith(("IE", "KM", "H.", "MLG", "CT")):
        return "E"
    if c.startswith(("W.242", "P.127b", "P.127c", "DP.127")):
        return "X"
    if c.startswith(("I.444", "I.445")):
        return "D"
    if re.match(r"R\.(40[34]|41[125]|E)", c):
        return "R"
    return "I" if c[0] == "I" or c.startswith("R.42") else "S" if c[0] == "S" else "M"


def build(lst, faces, zsize):
    signs, by = {}, {}
    rows = {r[0]: r for r in lst if r[1] in GROUPS.values()}
    for c in ("P.124a2", "P.124b2", "R.412x", "R.412y"):
        rows[c] = rows["P.124a" if c == "P.124a2" else "P.124b" if c == "P.124b2" else "R.412a"][:]
        rows[c][6] = ""
    for c, t in (("IE.469a", "Hướng rẽ phải (tiêu phản quang)"), ("IE.469b", "Hướng rẽ trái (tiêu phản quang)")):  # (figure 28, page 64)
        rows[c] = rows["IE.469"][:2] + [t] + rows["IE.469"][3:]
    rows["R.412x"][2], rows["R.412y"][2] = "Làn đường dành cho xe ô tô khách và xe ô tô con", "Kết thúc làn đường dành cho xe ô tô khách và xe ô tô con"
    for c, (name, a, b, note) in POSTS.items():
        rows[c] = [c, GROUPS["K"], name, None, a, b, note]
    for c, r in rows.items():
        g = "K" if c in POSTS else "IE" if c.startswith("IE") else {"D": "P"}.get(c[0], c[0])
        f, base = faces.get(c), c[:-1] if c.endswith("2") and c[-2].isalpha() else c
        e = {"g": g, "name": NAMES.get(c, (r[2],))[0], "page": [p or None for p in r[3:6]]}
        if f:
            e |= {"shape": f["shape"], "w": round(f["w"] / 100, 2), "h": round(f["h"] / 100, 2), "z": zclass(c), "colour": ORIGIN1.get(c) or ORIGIN["DP" if c[0] == "D" else g if g in ORIGIN else c[0]]}
            e |= {k: f[k] for k in ("ring", "d", "head", "up", "legs") if f.get(k)}  # (the body of a post, cm)
            keys = sorted({t["k"] for t in f["text"] if t and t.get("k")})
            if keys:
                e["fields"] = {k: next(t["t"] for t in f["text"] if t and t.get("k") == k) for k in keys}
            rep = COLKEY.get(c, {})
            col = lambda k, rep=rep: rep.get(k, {"tint": "orange"}.get(k, k))
            by.setdefault(g, {})[c] = {k: v for k, v in {
                "layers": [[col(k), d] for k, d in f["layers"]], "tip": f.get("tip"), "over": [[col(k), d] for k, d in f.get("over") or []] or None,
                "text": [[t["t"], t["f"], t["h"], t.get("s", 1), t["x"], t["y"], col(t["c"]), t.get("k") or 0, t.get("r", 0)] for t in f["text"] if t] or None}.items() if v}
        elif any(k.startswith(c) for k in faces):
            e["of"] = sorted(k for k in faces if k.startswith(c))
        else:
            e["todo"] = "chưa vẽ mặt biển"
        ru = R.get(base) or ([{"act": "warn", "what": WARN.get(c) or WARN.get(c[:5]), "page": r[4]}] if c[0] == "W" else [{"act": "info", **({"page": r[4]} if r[4] else {})}])
        e["rule"] = ru
        n = "; ".join(filter(None, [r[6], NAMES.get(c, ("", ""))[1], NOTES.get(c)]))
        if n:
            e["note"] = n
        signs[c] = e
    lost = set(R) - set(signs)
    assert not lost, lost
    return signs, by


def main(argv):
    lst, faces, zs = (json.loads(Path(p).read_text()) for p in argv)
    signs, by = build(lst, faces, zs)
    OUT.mkdir(parents=True, exist_ok=True)
    doc = {"sources": ["core_qcvn41_2024"], "source": SOURCE, "groups": GROUPS, "who": WHO, "until": UNTIL, "zmm": ZMM, "colours": COLOURS,
           "faces": sorted(by), "lettering": "Chữ theo Phụ lục K: bề rộng và khoảng cách từng chữ lấy từ bảng trang 227 và 231; nét chữ vẽ lại theo hình trong bảng ở những chữ khác thấy rõ (gt1: 7 c u f J Q; gt2: 1 6 7 9 S J Q a c e f r s t u, mọi dấu tiếng Việt), các chữ còn lại lấy nét phông mở DINish (SIL OFL 1.1) theo bề rộng của phụ lục", "signs": signs}
    (OUT / "qcvn41.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")).replace('},"', '},\n"'))
    for g, d in by.items():
        raw = json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode()
        (OUT / f"faces-{g}.json.gz").write_bytes(gzip.compress(raw, 9, mtime=0))
        print(g, len(d), len(raw), (OUT / f"faces-{g}.json.gz").stat().st_size)
    print(len(signs), (OUT / "qcvn41.json").stat().st_size)


if __name__ == "__main__":
    main(sys.argv[1:])
